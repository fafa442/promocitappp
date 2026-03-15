/**
 * APLICAÇÃO PRINCIPAL - PROMOCITY
 * Inicialização e controle de fluxo da aplicação
 * VERSÃO FINAL - Com upgrade/downgrade de tipo de usuário
 */

const app = {
    // Estado global
    state: {
        isLoading: false,
        currentScreen: 'login',
        stories: [],
        promotions: [],
        favorites: [],
        deliveryRequestPromo: null,
        deliveryRequestLat: null,
        deliveryRequestLng: null,
        currentDeliveryId: null,
        deliveryItems: [],           // [{name, qty, unitPrice, isMain, promoId}]
        merchantOtherPromos: [],     // outras promoções do mesmo comerciante
        deliveryLocationWatchId: null,
        notificationsUnsub: null,
        deferredInstallPrompt: null
    },

    /**
     * Inicialização da aplicação
     */
    async init() {
        console.log('🚀 Iniciando PROMOCITY...');
        
        ui.init();
        ui.showLoading(true);
        
        try {
            const isConnected = await window.checkSupabaseConnection();
            if (!isConnected) {
                throw new Error('Não foi possível conectar ao Supabase. Verifique sua conexão.');
            }

            const hasSession = await auth.init();

            this.setupEventListeners();
            this.setupAuthListener();
            this.setupNotificationsRealtime();
            this.setupFeedRealtime();
            
            if (hasSession) {
                console.log('✅ Usuário autenticado:', auth.currentUser?.email);
                await this.loadInitialData();
                ui.navigateTo('main');
                this.updateHeaderAvatar();
                await this.refreshNotificationsBadge();
                if (this._notificationsResubscribe) await this._notificationsResubscribe();
                if (this._feedResubscribe) await this._feedResubscribe();
                await this.initPushNotifications();
            } else {
                console.log('ℹ️ Nenhuma sessão ativa');
                ui.navigateTo('login');
            }
            
        } catch (error) {
            console.error('❌ Erro na inicialização:', error);
            ui.showToast('Erro ao iniciar: ' + error.message, 'error', 5000);
            ui.navigateTo('login');
        } finally {
            ui.showLoading(false);
        }
    },

    // ==================== NOTIFICAÇÕES (IN-APP) ====================

    async loadNotifications() {
        try {
            const list = await db.getNotifications(50);
            ui.renderNotifications(list);
        } catch (e) {
            ui.showToast(e.message || 'Erro ao carregar notificações', 'error');
        }
    },

    async refreshNotificationsBadge() {
        if (!auth.isAuthenticated()) {
            ui.updateNotificationsBadge(0);
            return;
        }
        try {
            const count = await db.getUnreadNotificationsCount();
            ui.updateNotificationsBadge(count);
        } catch (_) {}
    },

    async openNotification(notificationId) {
        try {
            ui.markNotificationAsReadInList(notificationId);
            await db.markNotificationRead(notificationId);
            await this.refreshNotificationsBadge();
            await this.loadNotifications();
        } catch (_) {}
    },

    async openNotificationAction(notificationId, url) {
        await this.openNotification(notificationId);
        if (!url) return;
        if (String(url).startsWith('promocity://')) {
            ui.closeNotificationsModal();
            this.handlePromocityNavigation(url);
            return;
        }
        try { window.open(url, '_blank'); } catch (_) {}
    },

    async handlePromocityNavigation(url) {
        const u = String(url).trim();
        if (u.startsWith('promocity://story/')) {
            const authorId = u.replace('promocity://story/', '').split('/')[0];
            ui.navigateTo('main');
            if (!this.state.stories || this.state.stories.length === 0) await this.loadInitialData();
            setTimeout(() => this.viewAuthorStories(authorId), 150);
        } else if (u.startsWith('promocity://promo/')) {
            const promoId = u.replace('promocity://promo/', '').split('/')[0];
            ui.navigateTo('main');
            if (!this.state.promotions || this.state.promotions.length === 0) await this.loadInitialData();
            setTimeout(() => {
                const card = document.querySelector('.promo-card[data-id="' + promoId + '"]');
                if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 300);
        } else if (u === 'promocity://merchant-orders') {
            this.openMerchantOrders();
        }
    },

    setupNotificationsRealtime() {
        const resubscribe = async () => {
            if (this.state.notificationsUnsub) {
                try { this.state.notificationsUnsub(); } catch (_) {}
                this.state.notificationsUnsub = null;
            }
            if (!auth.isAuthenticated()) {
                ui.updateNotificationsBadge(0);
                return;
            }
            await this.refreshNotificationsBadge();

            const userId = auth.currentUser?.id;
            if (!userId) return;

            const channel = supabaseClient
                .channel('notifications-' + userId)
                .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + userId }, async (payload) => {
                    await this.refreshNotificationsBadge();
                    const open = !document.getElementById('notifications-modal')?.classList.contains('hidden');
                    if (open) await this.loadNotifications();
                    // Mostra popup automático com os dados da nova notificação
                    if (payload?.new) ui.showNotificationPopup(payload.new);
                })
                .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + userId }, async () => {
                    await this.refreshNotificationsBadge();
                    const open = !document.getElementById('notifications-modal')?.classList.contains('hidden');
                    if (open) await this.loadNotifications();
                })
                .subscribe();

            this.state.notificationsUnsub = () => supabaseClient.removeChannel(channel);
        };

        this._notificationsResubscribe = resubscribe;
    },

    // ==================== REALTIME DO FEED ====================

    setupFeedRealtime() {
        const resubscribe = async () => {
            if (this.state.feedUnsub) {
                try { this.state.feedUnsub(); } catch (_) {}
                this.state.feedUnsub = null;
            }
            if (!auth.isAuthenticated()) return;

            const channel = supabaseClient
                .channel('feed-realtime')
                // Nova promoção publicada por outro usuário
                .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'promotions' }, (payload) => {
                    if (payload.new?.author_id === auth.currentUser?.id) return; // ignora os próprios posts
                    this._pendingNewPromos = (this._pendingNewPromos || 0) + 1;
                    this._showFeedNewContentBanner();
                })
                // Promoção removida → some do feed na hora
                .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'promotions' }, (payload) => {
                    const id = payload.old?.id;
                    if (!id) return;
                    this.state.promotions = (this.state.promotions || []).filter(p => p.id !== id);
                    const card = document.querySelector(`.promo-card[data-id="${id}"]`);
                    if (card) {
                        card.style.transition = 'opacity 0.3s';
                        card.style.opacity = '0';
                        setTimeout(() => card.remove(), 300);
                    }
                })
                // Promoção atualizada (ex: expirada) → remove do feed
                .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'promotions' }, (payload) => {
                    const updated = payload.new;
                    if (!updated) return;
                    // Se a promoção expirou, remove do feed visualmente
                    if (updated.expires_at && new Date(updated.expires_at) < new Date()) {
                        const card = document.querySelector(`.promo-card[data-id="${updated.id}"]`);
                        if (card) {
                            card.style.transition = 'opacity 0.3s';
                            card.style.opacity = '0';
                            setTimeout(() => card.remove(), 300);
                        }
                    }
                })
                // Novo story → atualiza barra silenciosamente
                .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'stories' }, async () => {
                    try {
                        const stories = await db.getActiveStories();
                        this.state.stories = stories;
                        ui.renderStories(stories);
                    } catch (_) {}
                })
                .subscribe();

            this.state.feedUnsub = () => supabaseClient.removeChannel(channel);
        };

        this._feedResubscribe = resubscribe;
    },

    _showFeedNewContentBanner() {
        let banner = document.getElementById('feed-new-content-banner');
        if (!banner) {
            banner = document.createElement('button');
            banner.id = 'feed-new-content-banner';
            banner.className = 'feed-new-content-banner';
            banner.innerHTML = '<i class="fas fa-arrow-up"></i> <span></span>';
            banner.addEventListener('click', () => {
                this._pendingNewPromos = 0;
                banner.classList.add('hiding');
                setTimeout(() => { banner.classList.remove('hiding'); banner.classList.add('hidden'); }, 300);
                this.loadInitialData();
                window.scrollTo({ top: 0, behavior: 'smooth' });
                document.querySelector('.feed-container')?.scrollTo({ top: 0, behavior: 'smooth' });
            });
            document.body.appendChild(banner);
        }
        const count = this._pendingNewPromos || 1;
        banner.querySelector('span').textContent = count === 1
            ? 'Nova promoção publicada!'
            : `${count} novas promoções!`;
        banner.classList.remove('hidden', 'hiding');
    },

    // ==================== PUSH (OneSignal) ====================
    async initPushNotifications() {
        // Defina em `window.ONESIGNAL_APP_ID = '...'` antes de iniciar o app (ou substitua aqui).
        const ONESIGNAL_APP_ID = window.ONESIGNAL_APP_ID || '';
        if (!ONESIGNAL_APP_ID || !window.OneSignal || !auth.isAuthenticated()) return;

        try {
            await window.OneSignal.init({
                appId: ONESIGNAL_APP_ID,
                allowLocalhostAsSecureOrigin: true
            });

            const perm = await window.OneSignal.Notifications.permission;
            if (perm !== true) {
                await window.OneSignal.Notifications.requestPermission();
            }

            const token = await window.OneSignal.User.PushSubscription.id;
            if (token) {
                await db.upsertPushToken('onesignal', token, {
                    ua: navigator.userAgent,
                    platform: navigator.platform
                });
            }
        } catch (e) {
            console.warn('Push init falhou:', e?.message || e);
        }
    },

    /**
     * Carrega dados iniciais (feed e stories)
     */
    async loadInitialData() {
        try {
            const [stories, promotions] = await Promise.all([
                db.getActiveStories(),
                db.getPromotions({ limit: 20 })
            ]);

            this.state.stories = stories;
            this.state.promotions = promotions;

            const promoIds = (promotions || []).map(p => p.id);
            let commentCounts = {};
            try {
                if (promoIds.length) commentCounts = await db.getCommentCounts(promoIds);
            } catch (e) {
                console.warn('Contagem de comentários indisponível (tabela comments pode não existir ainda):', e?.message || e);
            }
            promotions.forEach(p => { p.comments_count = commentCounts[p.id] ?? 0; });

            ui.renderStories(stories);
            ui.renderFeed(promotions);
            
        } catch (error) {
            console.error('Erro ao carregar dados:', error);
            ui.showToast('Erro ao carregar feed', 'error');
        }
    },

    /**
     * Configura listeners de eventos
     */
    setupEventListeners() {
        console.log('🔧 Configurando listeners...');

        // Navegação do bottom nav
        document.querySelectorAll('.nav-item:not(.nav-item-center)').forEach(item => {
            item.addEventListener('click', (e) => {
                const screen = e.currentTarget.dataset.screen;
                if (screen) {
                    const targetScreen = screen.replace('-screen', '');
                    ui.navigateTo(targetScreen);
                    
                    if (targetScreen === 'profile') {
                        this.loadProfile();
                    } else if (targetScreen === 'favorites') {
                        this.loadFavorites();
                    } else if (targetScreen === 'map') {
                        setTimeout(() => {
                            mapManager.init();
                            this.loadMapPromotions();
                        }, 200);
                    }
                }
            });
        });

        // Header: campo de busca leva para tela de busca
        const headerSearchTrigger = document.getElementById('header-search-trigger');
        if (headerSearchTrigger) {
            headerSearchTrigger.addEventListener('click', () => {
                ui.navigateTo('search');
                const searchInput = document.getElementById('search-input');
                if (searchInput) setTimeout(() => searchInput.focus(), 100);
            });
        }

        // Header: avatar abre perfil
        const btnHeaderProfile = document.getElementById('btn-header-profile');
        if (btnHeaderProfile) {
            btnHeaderProfile.addEventListener('click', () => {
                ui.navigateTo('profile');
                this.loadProfile();
            });
        }

        // Botão central
        const addMenuBtn = document.getElementById('btn-add-menu');
        const addMenu = document.getElementById('add-menu');
        const addStoryBtn = document.getElementById('add-story-btn');
        const addPromoBtn = document.getElementById('add-promo-btn');

        if (addMenuBtn && addMenu) {
            const newAddMenuBtn = addMenuBtn.cloneNode(true);
            addMenuBtn.parentNode.replaceChild(newAddMenuBtn, addMenuBtn);
            
            newAddMenuBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                console.log('🎯 Botão central clicado!');
                addMenu.classList.toggle('hidden');
            });

            document.addEventListener('click', (e) => {
                if (addMenu && !addMenu.classList.contains('hidden')) {
                    if (!addMenu.contains(e.target) && e.target.id !== 'btn-add-menu') {
                        addMenu.classList.add('hidden');
                    }
                }
            });

            addMenu.addEventListener('click', (e) => {
                e.stopPropagation();
            });
        }

        // Controle de visibilidade do botão central
        const updateAddButtonVisibility = () => {
            const addMenuBtn = document.getElementById('btn-add-menu');
            if (!addMenuBtn) return;
            
            if (auth.isAuthenticated() && auth.isMerchant()) {
                addMenuBtn.style.display = 'flex';
            } else {
                addMenuBtn.style.display = 'none';
            }
        };
        updateAddButtonVisibility();

        if (addStoryBtn) {
            const newAddStoryBtn = addStoryBtn.cloneNode(true);
            addStoryBtn.parentNode.replaceChild(newAddStoryBtn, addStoryBtn);
            
            newAddStoryBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                
                if (addMenu) addMenu.classList.add('hidden');
                
                if (!auth.isAuthenticated()) {
                    ui.showToast('Faça login primeiro', 'warning');
                    ui.navigateTo('login');
                    return;
                }
                
                ui.navigateTo('story-publish');
            });
        }

        if (addPromoBtn) {
            const newAddPromoBtn = addPromoBtn.cloneNode(true);
            addPromoBtn.parentNode.replaceChild(newAddPromoBtn, addPromoBtn);
            
            newAddPromoBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                
                if (addMenu) addMenu.classList.add('hidden');
                
                if (!auth.isAuthenticated()) {
                    ui.showToast('Faça login primeiro', 'warning');
                    ui.navigateTo('login');
                    return;
                }
                
                if (!auth.isMerchant()) {
                    ui.showToast('Apenas comerciantes podem publicar promoções', 'warning');
                    return;
                }
                
                ui.navigateTo('publish');
            });
        }

        // Botões de voltar (respeita data-target quando existir; ignora os que têm handler próprio)
        document.querySelectorAll('.back-btn').forEach(btn => {
            if (['delivery-request-back', 'delivery-tracking-back', 'delivery-detail-back'].includes(btn.id)) return;
            btn.addEventListener('click', () => {
                const target = (btn.dataset.target || 'main').replace('-screen', '');
                ui.navigateTo(target);
            });
        });

        // Login
        const loginForm = document.getElementById('login-form');
        loginForm?.addEventListener('submit', async (e) => {
            e.preventDefault();
            await this.handleLogin();
        });

        // Botão para instalar o app (PWA)
        const installBtn = document.getElementById('install-app-btn');
        if (installBtn) {
            installBtn.addEventListener('click', async () => {
                const promptEvent = this.state.deferredInstallPrompt;
                if (!promptEvent) {
                    ui.showToast('Instalação não disponível neste navegador.', 'info');
                    return;
                }
                promptEvent.prompt();
                const choice = await promptEvent.userChoice;
                if (choice.outcome === 'accepted') {
                    ui.showToast('App instalado com sucesso!', 'success');
                }
                installBtn.classList.add('hidden');
                this.state.deferredInstallPrompt = null;
            });
        }

        // Esqueci a senha
        document.getElementById('show-recover')?.addEventListener('click', async (e) => {
            e.preventDefault();
            const email = window.prompt('Digite seu e-mail para receber o link de redefinição de senha:');
            if (!email) return;
            try {
                ui.showLoading(true);
                await auth.resetPassword(email.trim());
                ui.showToast('Link de redefinição enviado! Verifique seu e-mail.', 'success');
            } catch (err) {
                ui.showToast(err.message || 'Erro ao enviar e-mail de recuperação', 'error');
            } finally {
                ui.showLoading(false);
            }
        });

        // Atualizar mapa
        document.getElementById('btn-refresh-map')?.addEventListener('click', () => {
            this.loadMapPromotions();
        });

        // Cadastro
        document.getElementById('register-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            await this.handleRegister();
        });

        // Sino de notificações
        document.getElementById('btn-notifications')?.addEventListener('click', async () => {
            if (!auth.isAuthenticated()) {
                ui.showToast('Faça login para ver notificações', 'warning');
                ui.navigateTo('login');
                return;
            }
            ui.openNotificationsModal();
            await this.loadNotifications();
        });
        document.getElementById('notifications-close')?.addEventListener('click', () => ui.closeNotificationsModal());
        document.getElementById('notifications-refresh')?.addEventListener('click', () => this.loadNotifications());
        document.getElementById('comments-modal-close')?.addEventListener('click', () => ui.showCommentsModal(false));
        document.getElementById('comment-submit')?.addEventListener('click', () => this.submitComment());
        const commentInput = document.getElementById('comment-input');
        if (commentInput) {
            commentInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    this.submitComment();
                }
            });
        }
        document.getElementById('notifications-mark-all-read')?.addEventListener('click', async () => {
            try {
                await db.markAllNotificationsRead();
                await this.refreshNotificationsBadge();
                await this.loadNotifications();
            } catch (e) {
                ui.showToast(e.message || 'Erro ao marcar como lidas', 'error');
            }
        });

        // Links de navegação auth
        document.getElementById('show-register')?.addEventListener('click', (e) => {
            e.preventDefault();
            ui.navigateTo('register');
        });

        document.getElementById('show-login')?.addEventListener('click', (e) => {
            e.preventDefault();
            ui.navigateTo('login');
        });

        // Upload de imagem preview
        const imageUpload = document.getElementById('image-upload-area');
        const fileInput = document.getElementById('promo-image');
        const preview = document.getElementById('image-preview');

        if (imageUpload && fileInput) {
            imageUpload.addEventListener('click', () => fileInput.click());
        }
        
        if (fileInput && preview) {
            fileInput.addEventListener('change', async (e) => {
                const file = e.target.files[0];
                if (file) {
                    const reader = new FileReader();
                    reader.onload = (event) => {
                        preview.src = event.target.result;
                        preview.classList.remove('hidden');
                    };
                    reader.readAsDataURL(file);
                }
            });
        }

        // Publicar promoção
        const publishForm = document.getElementById('publish-form');
        if (publishForm) {
            publishForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                await this.handlePublish();
            });
        }

        // Busca
        const searchInput = document.getElementById('search-input');
        if (searchInput) {
            searchInput.addEventListener('input', utils.debounce(async (e) => {
                const term = e.target.value;
                if (term.length > 2) {
                    const results = await db.getPromotions({ search: term, limit: 20 });
                    const ids = (results || []).map(p => p.id);
                    let counts = {};
                    try { if (ids.length) counts = await db.getCommentCounts(ids); } catch (_) {}
                    results.forEach(p => { p.comments_count = counts[p.id] ?? 0; });
                    ui.renderFeed(results, ui.elements.searchResults);
                } else if (term.length === 0) {
                    ui.elements.searchResults.innerHTML = '';
                }
            }, 500));
        }

        // Categorias
        document.querySelectorAll('.category-card').forEach(card => {
            card.addEventListener('click', async () => {
                const category = card.dataset.category;
                const results = await db.getPromotions({ category, limit: 20 });
                const ids = (results || []).map(p => p.id);
                let counts = {};
                try { if (ids.length) counts = await db.getCommentCounts(ids); } catch (_) {}
                results.forEach(p => { p.comments_count = counts[p.id] ?? 0; });
                ui.renderFeed(results, ui.elements.searchResults);
            });
        });

        // Fechar story
        document.getElementById('close-story')?.addEventListener('click', () => {
            ui.closeStoryViewer();
        });

        // Editar perfil
        const editProfileBtn = document.getElementById('btn-edit-profile');
        if (editProfileBtn) {
            editProfileBtn.addEventListener('click', () => {
                this.editProfile();
            });
        }

        // Salvar perfil
        const saveProfileBtn = document.getElementById('btn-save-profile');
        if (saveProfileBtn) {
            saveProfileBtn.addEventListener('click', async (e) => {
                e.preventDefault();

                const updatedData = {
                    name: document.getElementById('edit-name')?.value || '',
                    phone: document.getElementById('edit-phone')?.value || '',
                };

                if (auth.currentUser?.profile?.user_type === 'merchant') {
                    updatedData.business_name = document.getElementById('edit-business-name')?.value || '';
                    updatedData.business_address = document.getElementById('edit-business-address')?.value || '';
                    updatedData.business_category = document.getElementById('edit-business-category')?.value || '';
                    updatedData.business_store_link = document.getElementById('edit-business-store-link')?.value || '';
                    
                    const latField = document.getElementById('edit-business-latitude');
                    const lngField = document.getElementById('edit-business-longitude');
                    
                    if (latField) updatedData.latitude = latField.value ? parseFloat(latField.value) : null;
                    if (lngField) updatedData.longitude = lngField.value ? parseFloat(lngField.value) : null;
                }

                await this.saveProfile(updatedData);
            });
        }

        // Upload de avatar
        const editAvatarInput = document.getElementById('edit-avatar-input');
        const editAvatarArea = document.getElementById('edit-avatar-area');
        if (editAvatarArea && editAvatarInput) {
            editAvatarArea.addEventListener('click', () => {
                editAvatarInput.click();
            });
        }
        if (editAvatarInput) {
            editAvatarInput.addEventListener('change', async (e) => {
                const file = e.target.files[0];
                if (!file) return;

                ui.showLoading(true);
                try {
                    const result = await auth.updateAvatar(file);
                    if (result.success) {
                        ui.showToast('Foto atualizada!', 'success');
                        document.getElementById('edit-avatar-preview').src = result.url;
                    } else {
                        ui.showToast(result.error, 'error');
                    }
                } catch (error) {
                    ui.showToast('Erro ao atualizar foto: ' + error.message, 'error');
                } finally {
                    ui.showLoading(false);
                }
            });
        }

        // Upload de story
        const storyImageUpload = document.getElementById('story-image-upload-area');
        const storyFileInput = document.getElementById('story-image');
        const storyPreview = document.getElementById('story-image-preview');

        if (storyImageUpload && storyFileInput) {
            storyImageUpload.addEventListener('click', () => storyFileInput.click());
        }

        if (storyFileInput && storyPreview) {
            storyFileInput.addEventListener('change', async (e) => {
                const file = e.target.files[0];
                if (file) {
                    const reader = new FileReader();
                    reader.onload = (event) => {
                        storyPreview.src = event.target.result;
                        storyPreview.classList.remove('hidden');
                    };
                    reader.readAsDataURL(file);
                }
            });
        }

        // Publicar story
        const storyPublishForm = document.getElementById('story-publish-form');
        if (storyPublishForm) {
            storyPublishForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                await this.handlePublishStory();
            });
        }

        // Pedido com entrega: voltar
        document.getElementById('delivery-request-back')?.addEventListener('click', () => {
            this.state.deliveryRequestPromo = null;
            this.state.deliveryItems = [];
            ui.navigateTo('main');
        });
        // Pedido com entrega: formulário
        document.getElementById('delivery-request-form')?.addEventListener('submit', (e) => {
            e.preventDefault();
            this.confirmDeliveryRequest();
        });
        // Usar minha localização (pedido entrega)
        document.getElementById('delivery-use-my-location')?.addEventListener('click', () => {
            if (!navigator.geolocation) {
                ui.showToast('Geolocalização não disponível', 'error');
                return;
            }
            ui.showToast('Obtendo localização...', 'info');
            navigator.geolocation.getCurrentPosition(
                (pos) => {
                    this.state.deliveryRequestLat = pos.coords.latitude;
                    this.state.deliveryRequestLng = pos.coords.longitude;
                    const addr = document.getElementById('delivery-address');
                    if (addr && !addr.value) addr.value = 'Lat: ' + pos.coords.latitude.toFixed(5) + ', Lng: ' + pos.coords.longitude.toFixed(5);
                    this.recalcDeliveryFee();
                    ui.showToast('Localização definida', 'success');
                },
                () => ui.showToast('Não foi possível obter localização', 'error')
            );
        });
        // Recalcular taxa ao ter coordenadas (ex.: após usar minha localização já chama recalc)
        const deliveryAddressInput = document.getElementById('delivery-address');
        if (deliveryAddressInput) {
            deliveryAddressInput.addEventListener('blur', () => {
                if (this.state.deliveryRequestLat != null) this.recalcDeliveryFee();
            });
        }

        // Forma de pagamento: mostrar/esconder campo de troco
        document.querySelectorAll('input[name="payment_method"]').forEach(radio => {
            radio.addEventListener('change', () => {
                const trocoGroup = document.getElementById('troco-group');
                if (trocoGroup) trocoGroup.classList.toggle('hidden', radio.value !== 'dinheiro');
            });
        });

        // Modal motoboy: escolher veículo
        document.querySelectorAll('.btn-vehicle').forEach(btn => {
            btn.addEventListener('click', () => this.confirmMotoboyActivation(btn.dataset.vehicle));
        });
        document.getElementById('motoboy-vehicle-cancel')?.addEventListener('click', () => {
            document.getElementById('motoboy-vehicle-modal')?.classList.add('hidden');
        });

        // Abas dashboard motoboy
        document.querySelectorAll('.motoboy-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                document.querySelectorAll('.motoboy-tab').forEach(t => t.classList.remove('active'));
                document.querySelectorAll('.motoboy-tab-content').forEach(c => c.classList.add('hidden'));
                tab.classList.add('active');
                const tabName = tab.dataset.tab;
                const contentId = tabName === 'available' ? 'motoboy-available-list' : tabName === 'in_progress' ? 'motoboy-in-progress-list' : 'motoboy-history-list';
                document.getElementById(contentId)?.classList.remove('hidden');
            });
        });

        // Rastreio: voltar
        document.getElementById('delivery-tracking-back')?.addEventListener('click', () => {
            ui.navigateTo(this.state.currentDeliveryId ? 'profile' : 'main');
        });
        // Detalhe entrega motoboy: voltar
        document.getElementById('delivery-detail-back')?.addEventListener('click', () => {
            this.openMotoboyDashboard();
        });
    },

    /**
     * Listener de mudanças de autenticação
     */
    setupAuthListener() {
        auth.onAuthStateChange((event, user) => {
            if (event === 'SIGNED_IN') {
                this.loadInitialData();
                ui.navigateTo('main');
                ui.showToast('Bem-vindo de volta!', 'success');
                this.updateHeaderAvatar();
                
                const addMenuBtn = document.getElementById('btn-add-menu');
                if (addMenuBtn) {
                    addMenuBtn.style.display = auth.isMerchant() ? 'flex' : 'none';
                }

                this.refreshNotificationsBadge();
                if (this._notificationsResubscribe) this._notificationsResubscribe();
                if (this._feedResubscribe) this._feedResubscribe();
                this.initPushNotifications();
                
            } else if (event === 'SIGNED_OUT') {
                if (this.state.notificationsUnsub) {
                    try { this.state.notificationsUnsub(); } catch (_) {}
                    this.state.notificationsUnsub = null;
                }
                if (this.state.feedUnsub) {
                    try { this.state.feedUnsub(); } catch (_) {}
                    this.state.feedUnsub = null;
                }
                document.getElementById('feed-new-content-banner')?.remove();
                ui.navigateTo('login');
                ui.showToast('Você saiu da conta', 'info');
                this.updateHeaderAvatar();
                
                const addMenuBtn = document.getElementById('btn-add-menu');
                if (addMenuBtn) {
                    addMenuBtn.style.display = 'none';
                }

                ui.updateNotificationsBadge(0);
            }
        });
    },

    async handleLogin() {
        const email = document.getElementById('login-email')?.value || '';
        const password = document.getElementById('login-password')?.value || '';

        ui.showLoading(true);
        let result;
        try {
            result = await auth.login(email, password);
        } catch (err) {
            ui.showLoading(false);
            ui.showToast(err?.message || 'Erro ao fazer login', 'error');
            return;
        }
        ui.showLoading(false);

        if (result.success) {
            ui.showToast('Login realizado com sucesso!', 'success');
        } else {
            ui.showToast(result.error, 'error');
        }
    },

    async handleRegister() {
        const userData = {
            name: document.getElementById('register-name')?.value || '',
            email: document.getElementById('register-email')?.value || '',
            password: document.getElementById('register-password')?.value || '',
            phone: document.getElementById('register-phone')?.value || '',
            userType: 'consumer'
        };

        try {
            ui.showLoading(true);
            const result = await auth.register(userData);
            if (result.success) {
                ui.showToast('Conta criada! Verifique seu email.', 'success');
                ui.navigateTo('login');
            } else {
                ui.showToast(result.error, 'error');
            }
        } catch (err) {
            ui.showToast(err.message || 'Erro ao criar conta. Tente novamente.', 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    async handlePublishStory() {
        const fileInput = document.getElementById('story-image');
        const whatsappInput = document.getElementById('story-whatsapp');
        const captionInput = document.getElementById('story-caption');
        const expiresInput = document.getElementById('story-expires');

        if (!fileInput || !whatsappInput || !captionInput || !expiresInput) {
            ui.showToast('Erro interno: formulário não carregado', 'error');
            return;
        }

        const file = fileInput.files[0];
        if (!file) {
            ui.showToast('Selecione uma imagem para o story', 'warning');
            return;
        }

        const whatsapp = whatsappInput.value.trim();
        const caption = captionInput.value.trim();
        const expiresAt = expiresInput.value;

        if (!expiresAt) {
            ui.showToast('Defina a validade do story', 'warning');
            return;
        }

        ui.showLoading(true);

        try {
            let fileToUpload = file;
            try {
                fileToUpload = await utils.compressImage(file, 1200, 0.8);
            } catch (compressErr) {
                fileToUpload = file;
            }
            const imageUrl = await db.uploadImage(fileToUpload, 'stories', auth.currentUser.id);
            await db.createStory(imageUrl, whatsapp || null, caption || null, new Date(expiresAt).toISOString());

            const authorName = auth.currentUser?.profile?.business_name || auth.currentUser?.profile?.name || 'Um comerciante';
            db.notifyUsersAboutNewStory(auth.currentUser.id, authorName).catch(() => {});

            ui.showToast('Story publicado com sucesso!', 'success');

            document.getElementById('story-publish-form')?.reset();
            const storyPreview = document.getElementById('story-image-preview');
            if (storyPreview) storyPreview.classList.add('hidden');

            const stories = await db.getActiveStories();
            this.state.stories = stories;
            ui.renderStories(stories);

            ui.navigateTo('main');

        } catch (error) {
            console.error('❌ Erro ao publicar story:', error);
            const msg = (error && error.message) ? error.message : String(error);
            ui.showToast('Erro ao publicar story: ' + msg, 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    navigateToPublish() {
        ui.navigateTo('publish');
        const publishForm = document.getElementById('publish-form');
        if (publishForm) {
            publishForm.dataset.mode = '';
            publishForm.dataset.promoId = '';
            const submitBtn = publishForm.querySelector('button[type="submit"]');
            if (submitBtn) {
                submitBtn.innerHTML = '<i class="fas fa-paper-plane"></i> Publicar Promoção';
            }
            const preview = document.getElementById('image-preview');
            if (preview) preview.classList.add('hidden');
            publishForm.reset();
            // Valor padrão para validade (mobile: datetime-local pode vir vazio)
            const expiresInput = document.getElementById('promo-expires');
            if (expiresInput) {
                const d = new Date();
                d.setDate(d.getDate() + 7);
                expiresInput.value = d.toISOString().slice(0, 16);
            }
        }
    },

    async editPromo(promoId) {
        console.log('✏️ editPromo chamado com ID:', promoId);
        
        let promo = this.state.promotions.find(p => p.id === promoId);
        
        if (!promo) {
            console.log('🔄 Buscando promoção no banco de dados...');
            try {
                const { data, error } = await supabaseClient
                    .from('promotions')
                    .select('*')
                    .eq('id', promoId)
                    .maybeSingle();
                
                if (error) throw error;
                if (!data) {
                    ui.showToast('Promoção não encontrada', 'error');
                    return;
                }
                promo = data;
            } catch (error) {
                console.error('❌ Erro ao buscar promoção:', error);
                ui.showToast('Erro ao carregar dados da promoção', 'error');
                return;
            }
        }

        try {
            document.getElementById('promo-title').value = promo.title || '';
            document.getElementById('promo-description').value = promo.description || '';
            document.getElementById('promo-old-price').value = promo.old_price || '';
            document.getElementById('promo-new-price').value = promo.new_price || '';
            document.getElementById('promo-hot').checked = promo.is_hot || false;
            document.getElementById('promo-category').value = promo.category || '';

            if (promo.expires_at) {
                const expiresDate = new Date(promo.expires_at).toISOString().slice(0, 16);
                document.getElementById('promo-expires').value = expiresDate;
            }

            const preview = document.getElementById('image-preview');
            if (promo.image_url) {
                preview.src = promo.image_url;
                preview.classList.remove('hidden');
            } else {
                preview.classList.add('hidden');
            }

            const oldHidden = document.getElementById('promo-current-image');
            if (oldHidden) oldHidden.remove();

            const hiddenInput = document.createElement('input');
            hiddenInput.type = 'hidden';
            hiddenInput.id = 'promo-current-image';
            hiddenInput.value = promo.image_url || '';
            document.getElementById('publish-form').appendChild(hiddenInput);

            const publishForm = document.getElementById('publish-form');
            publishForm.dataset.mode = 'edit';
            publishForm.dataset.promoId = promoId;

            const submitBtn = publishForm.querySelector('button[type="submit"]');
            if (submitBtn) {
                submitBtn.innerHTML = '<i class="fas fa-save"></i> Atualizar Promoção';
            }

            console.log('✅ Formulário preenchido');
            ui.navigateTo('publish');
            
        } catch (error) {
            console.error('❌ Erro ao preencher formulário:', error);
            ui.showToast('Erro ao preparar edição', 'error');
        }
    },

    confirmDeletePromo(promoId) {
        console.log('🗑️ confirmDeletePromo chamado com ID:', promoId);
        if (confirm('Tem certeza que deseja excluir esta promoção?')) {
            this.deletePromo(promoId);
        }
    },

    async deletePromo(promoId) {
        console.log('❌ deletePromo chamado com ID:', promoId);
        ui.showLoading(true);
        
        try {
            await db.deletePromotion(promoId);
            ui.showToast('Promoção excluída!', 'success');
            await this.loadInitialData();
            
        } catch (error) {
            console.error('❌ Erro ao excluir:', error);
            ui.showToast('Erro ao excluir: ' + error.message, 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    async deleteStory(storyId) {
        console.log('❌ deleteStory chamado com ID:', storyId);
        if (!confirm('Excluir este story?')) return;

        ui.showLoading(true);
        try {
            await db.deleteStory(storyId);
            ui.showToast('Story excluído!', 'success');

            const stories = await db.getActiveStories();
            this.state.stories = stories;
            ui.renderStories(stories);

            ui.closeStoryViewer();
        } catch (error) {
            console.error('Erro ao excluir story:', error);
            ui.showToast('Erro ao excluir story', 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    async handlePublish() {
        const publishForm = document.getElementById('publish-form');
        const isEditing = publishForm.dataset.mode === 'edit';
        const promoId = publishForm.dataset.promoId;

        const fileInput = document.getElementById('promo-image');
        const file = fileInput?.files[0];

        let imageUrl;
        if (isEditing && !file) {
            imageUrl = document.getElementById('promo-current-image')?.value;
            if (!imageUrl) {
                ui.showToast('Erro: imagem atual não encontrada', 'error');
                return;
            }
        } else {
            if (!file) {
                ui.showToast('Adicione uma imagem', 'warning');
                return;
            }
            ui.showLoading(true);

            try {
                let fileToUpload = file;
                try {
                    fileToUpload = await utils.compressImage(file, 1200, 0.8);
                } catch (compressErr) {
                    fileToUpload = file;
                }
                imageUrl = await db.uploadImage(fileToUpload, 'promotions', auth.currentUser.id);
            } catch (uploadError) {
                console.error('Erro no upload:', uploadError);
                const msg = (uploadError && uploadError.message) ? uploadError.message : String(uploadError);
                ui.showToast('Erro ao fazer upload da imagem: ' + msg, 'error');
                ui.showLoading(false);
                return;
            }
        }

        const promoData = {
            imageUrl: imageUrl,
            title: document.getElementById('promo-title')?.value || '',
            description: document.getElementById('promo-description')?.value || '',
            oldPrice: parseFloat(document.getElementById('promo-old-price')?.value) || null,
            newPrice: parseFloat(document.getElementById('promo-new-price')?.value) || 0,
            isHot: document.getElementById('promo-hot')?.checked || false,
            expiresAt: document.getElementById('promo-expires')?.value || '',
            category: document.getElementById('promo-category')?.value || auth.currentUser?.profile?.business_category || ''
        };

        if (!promoData.title || !promoData.description || !promoData.newPrice || !promoData.expiresAt || !promoData.category) {
            ui.showToast('Preencha todos os campos obrigatórios', 'warning');
            ui.showLoading(false);
            return;
        }

        ui.showLoading(true);

        try {
            if (isEditing) {
                await db.updatePromotion(promoId, promoData);
                ui.showToast('Promoção atualizada!', 'success');
            } else {
                const created = await db.createPromotion(promoData);
                const authorName = auth.currentUser?.profile?.business_name || auth.currentUser?.profile?.name || 'Uma loja';
                db.notifyUsersAboutNewPromotion(auth.currentUser.id, authorName, promoData.title, created?.id).catch(() => {});
                ui.showToast('Promoção publicada!', 'success');
            }

            publishForm.dataset.mode = '';
            publishForm.dataset.promoId = '';
            const submitBtn = publishForm.querySelector('button[type="submit"]');
            submitBtn.innerHTML = '<i class="fas fa-paper-plane"></i> Publicar Promoção';
            publishForm.reset();
            const preview = document.getElementById('image-preview');
            if (preview) preview.classList.add('hidden');

            const hiddenField = document.getElementById('promo-current-image');
            if (hiddenField) hiddenField.remove();

            ui.navigateTo('main');
            await this.loadInitialData();

        } catch (error) {
            console.error('❌ Erro ao publicar/atualizar promoção:', error);
            ui.showToast('Erro ao publicar: ' + error.message, 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    async likePromo(promoId) {
        if (!auth.isAuthenticated()) {
            ui.showToast('Faça login para curtir', 'warning');
            return;
        }

        // UI otimista: atualiza na hora e reverte se a requisição falhar
        const card = document.querySelector(`[data-id="${promoId}"]`);
        let prevCount = 0;
        let prevLiked = false;
        if (card) {
            const btn = card.querySelector('.action-group .action-btn:first-child');
            if (btn) {
                const span = btn.querySelector('span');
                prevCount = parseInt(span?.textContent || '0', 10) || 0;
                prevLiked = btn.classList.contains('active');
                const newLiked = !prevLiked;
                const newCount = prevLiked ? Math.max(0, prevCount - 1) : prevCount + 1;
                ui.updateLikeCount(promoId, newCount, newLiked);
            }
        }

        try {
            const result = await db.toggleLike(promoId);
            ui.updateLikeCount(promoId, result.likes_count, result.liked);
        } catch (error) {
            console.error('Erro ao curtir:', error);
            ui.updateLikeCount(promoId, prevCount, prevLiked);
            ui.showToast('Erro ao curtir', 'error');
        }
    },

    async openComments(promoId) {
        if (!auth.isAuthenticated()) {
            ui.showToast('Faça login para comentar', 'warning');
            return;
        }
        const modal = document.getElementById('comments-modal');
        if (modal) modal.dataset.promoId = String(promoId);
        try {
            const comments = await db.getComments(promoId);
            ui.renderComments(comments);
            ui.showCommentsModal(true);
            setTimeout(() => ui.elements.commentInput?.focus(), 100);
        } catch (error) {
            console.error('Erro ao carregar comentários:', error);
            ui.showToast('Erro ao carregar comentários', 'error');
        }
    },

    async submitComment() {
        const modal = document.getElementById('comments-modal');
        const promoId = modal?.dataset?.promoId;
        if (!promoId) return;
        if (!auth.isAuthenticated()) {
            ui.showToast('Faça login para comentar', 'warning');
            return;
        }
        const input = ui.elements.commentInput;
        const text = input?.value?.trim();
        if (!text) return;
        try {
            await db.addComment(promoId, text);
            input.value = '';
            const comments = await db.getComments(promoId);
            ui.renderComments(comments);
            const newCount = comments.length;
            ui.updateCommentCountOnCard(promoId, newCount);
            const promo = this.state.promotions?.find(p => String(p.id) === String(promoId));
            if (promo) promo.comments_count = newCount;
        } catch (error) {
            console.error('Erro ao enviar comentário:', error);
            ui.showToast(error?.message || 'Erro ao enviar comentário', 'error');
        }
    },

    async toggleFavorite(promoId) {
        try {
            const result = await db.toggleFavorite(promoId);
            ui.updateFavoriteState(promoId, result.isFavorited);
            ui.showToast(result.isFavorited ? 'Adicionado aos favoritos' : 'Removido dos favoritos', 'success', 1500);
            // Se removeu e está na tela de favoritos, atualiza a lista (remove o card)
            const favoritesScreen = ui.elements.screens && ui.elements.screens.favorites;
            if (!result.isFavorited && ui.elements.favorites && favoritesScreen && !favoritesScreen.classList.contains('hidden')) {
                const card = ui.elements.favorites.querySelector(`[data-id="${promoId}"]`);
                if (card) card.remove();
                if (ui.elements.favorites.children.length === 0) {
                    ui.elements.favorites.innerHTML = `
                        <div class="empty-state">
                            <i class="fas fa-heart"></i>
                            <p>Nenhum favorito ainda</p>
                            <small>Toque no ícone de favorito nas promoções para adicionar aqui.</small>
                        </div>
                    `;
                }
            }
        } catch (error) {
            ui.showToast('Erro ao atualizar favoritos', 'error');
        }
    },

    async sharePromo(promoId) {
        console.log('🔗 sharePromo chamado com ID:', promoId);
        
        let promo = this.state.promotions.find(p => p.id === promoId);
        
        if (!promo) {
            try {
                const { data, error } = await supabaseClient
                    .from('promotions')
                    .select('*')
                    .eq('id', promoId)
                    .maybeSingle();
                    
                if (error || !data) {
                    ui.showToast('Promoção não encontrada', 'error');
                    return;
                }
                promo = data;
            } catch (error) {
                ui.showToast('Erro ao carregar promoção', 'error');
                return;
            }
        }

        const shareText = `${promo.title} - ${promo.description} por apenas ${utils.formatCurrency(promo.new_price)} no PROMOCITY!`;
        const shareUrl = `${window.location.origin}/promo/${promoId}`;

        if (navigator.share) {
            try {
                await navigator.share({
                    title: promo.title,
                    text: shareText,
                    url: shareUrl
                });
                return;
            } catch (error) {
                if (error.name !== 'AbortError') {
                    console.error('Erro no compartilhamento nativo:', error);
                }
            }
        }

        this.showShareMenu(shareText, shareUrl, promo.image_url);
    },

    showShareMenu(text, url, imageUrl) {
        const menu = document.getElementById('share-menu');
        if (!menu) return;

        const newMenu = menu.cloneNode(true);
        menu.parentNode.replaceChild(newMenu, menu);
        newMenu.id = 'share-menu';

        const encodedText = encodeURIComponent(text);
        const encodedUrl = encodeURIComponent(url);

        const networks = {
            whatsapp: `https://wa.me/?text=${encodedText}%20${encodedUrl}`,
            facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
            twitter: `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`,
            telegram: `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`,
            copy: () => {
                this.copyToClipboard(url);
                ui.showToast('Link copiado!', 'success');
                newMenu.classList.add('hidden');
            }
        };

        newMenu.querySelectorAll('.share-menu-item').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const network = btn.dataset.network;
                if (network === 'copy') {
                    networks.copy();
                } else if (networks[network]) {
                    window.open(networks[network], '_blank', 'width=600,height=400');
                    newMenu.classList.add('hidden');
                }
            });
        });

        const closeMenu = (e) => {
            if (!newMenu.contains(e.target)) {
                newMenu.classList.add('hidden');
                document.removeEventListener('click', closeMenu);
            }
        };
        setTimeout(() => {
            document.addEventListener('click', closeMenu);
        }, 100);

        newMenu.classList.remove('hidden');
    },

    copyToClipboard(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text);
        } else {
            const textarea = document.createElement('textarea');
            textarea.value = text;
            document.body.appendChild(textarea);
            textarea.select();
            document.execCommand('copy');
            document.body.removeChild(textarea);
        }
    },

    async viewAuthorStories(authorId) {
        const authorStories = this.state.stories.filter(s => String(s.author?.id) === String(authorId));
        if (authorStories.length > 0) {
            // Monta lista de grupos para navegação entre vitrines
            const grouped = ui.groupStoriesByAuthor(this.state.stories);
            const currentGroupIndex = grouped.findIndex(g => String(g.author.id) === String(authorId));

            let onNextGroup = null;
            let onPrevGroup = null;

            if (currentGroupIndex < grouped.length - 1) {
                onNextGroup = () => {
                    this.viewAuthorStories(grouped[currentGroupIndex + 1].author.id);
                };
            }

            if (currentGroupIndex > 0) {
                onPrevGroup = () => {
                    this.viewAuthorStories(grouped[currentGroupIndex - 1].author.id);
                };
            }

            ui.renderStorySequence(authorStories, onNextGroup, onPrevGroup);
        } else {
            console.warn('Nenhum story encontrado para o autor', authorId);
        }
    },

    async logout() {
        ui.showLoading(true);
        const result = await auth.logout();
        ui.showLoading(false);

        if (result.success) {
            ui.navigateTo('login');
        } else {
            ui.showToast(result.error, 'error');
        }
    },

    async loadFavorites() {
        try {
            const favorites = await db.getFavorites();
            const ids = (favorites || []).map(p => p.id);
            let counts = {};
            try { if (ids.length) counts = await db.getCommentCounts(ids); } catch (_) {}
            favorites.forEach(p => { p.comments_count = counts[p.id] ?? 0; });
            ui.renderFeed(favorites, ui.elements.favorites);
        } catch (error) {
            ui.showToast('Erro ao carregar favoritos', 'error');
        }
    },

    async loadProfile() {
        if (auth.currentUser) {
            await auth.loadUser();
            ui.renderProfile(auth.currentUser);
        }
        this.updateHeaderAvatar();
    },

    /**
     * Atualiza a foto do perfil no header da tela principal
     */
    updateHeaderAvatar() {
        const img = document.getElementById('header-avatar-img');
        if (!img) return;
        const avatarUrl = auth.currentUser?.profile?.avatar_url;
        if (avatarUrl) {
            img.src = avatarUrl;
            img.alt = 'Perfil';
            img.classList.remove('hidden');
        } else {
            img.removeAttribute('src');
            img.classList.add('hidden');
        }
    },

    async editProfile() {
        if (!auth.currentUser) return;

        await auth.loadUser();
        const user = auth.currentUser;

        ui.renderEditProfile(user);
        ui.navigateTo('editProfile');
    },

    async saveProfile(updatedData) {
        if (!auth.currentUser) return;

        ui.showLoading(true);

        try {
            if (auth.currentUser.profile.user_type === 'merchant' && updatedData.business_address) {
                const oldAddress = auth.currentUser.profile.business_address;
                
                if (oldAddress !== updatedData.business_address) {
                    ui.showToast('Obtendo coordenadas do endereço...', 'info', 2000);
                    
                    console.log('📍 Geocodificando endereço:', updatedData.business_address);
                    
                    const coords = await utils.geocodeAddress(updatedData.business_address);
                    
                    if (coords) {
                        updatedData.latitude = coords.lat;
                        updatedData.longitude = coords.lon;
                        console.log('✅ Coordenadas obtidas:', coords);
                        ui.showToast('Localização encontrada!', 'success', 1500);
                    } else {
                        console.warn('⚠️ Falha na geocodificação para:', updatedData.business_address);
                        ui.showToast('Não foi possível encontrar o endereço no mapa. Verifique se está completo.', 'warning');
                    }
                } else {
                    console.log('ℹ️ Endereço não alterado, mantendo coordenadas existentes');
                }
            }

            await db.updateUserProfile(auth.currentUser.id, updatedData);
            await auth.loadUser();

            ui.showToast('Perfil atualizado com sucesso!', 'success');
            this.updateHeaderAvatar();
            ui.navigateTo('profile');
            this.loadProfile();

        } catch (error) {
            console.error('❌ Erro ao salvar perfil:', error);
            ui.showToast('Erro ao salvar: ' + error.message, 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    async loadProfileByAuthor(authorId) {
        ui.showLoading(true);
        try {
            const authorData = await auth.loadProfileByAuthor(authorId);
            if (authorData) {
                const tempUser = {
                    id: authorData.id,
                    profile: authorData
                };
                ui.renderProfile(tempUser);
                ui.navigateTo('profile');
            } else {
                ui.showToast('Perfil não encontrado', 'error');
            }
        } catch (error) {
            console.error('Erro ao carregar perfil do autor:', error);
            ui.showToast('Erro ao carregar perfil', 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    // ==================== FUNÇÃO: TORNAR-SE COMERCIANTE ====================
    async upgradeToMerchant() {
        if (!auth.isAuthenticated()) {
            ui.showToast('Faça login primeiro', 'warning');
            return;
        }

        if (auth.isMerchant()) {
            ui.showToast('Você já é um comerciante', 'info');
            return;
        }

        if (!confirm('Deseja se tornar um comerciante? Você poderá publicar promoções e stories.')) {
            return;
        }

        ui.showLoading(true);

        try {
            const { error } = await supabaseClient
                .from('users')
                .update({ user_type: 'merchant' })
                .eq('id', auth.currentUser.id);

            if (error) throw error;

            await auth.loadUser();
            ui.showToast('Agora você é um comerciante!', 'success');
            
            const addMenuBtn = document.getElementById('btn-add-menu');
            if (addMenuBtn) {
                addMenuBtn.style.display = 'flex';
            }
            
            ui.navigateTo('profile');
            this.loadProfile();

        } catch (error) {
            console.error('❌ Erro ao atualizar para comerciante:', error);
            ui.showToast('Erro ao atualizar perfil', 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    // ==================== FUNÇÃO: VOLTAR A SER CONSUMIDOR ====================
    async downgradeToConsumer() {
        if (!auth.isAuthenticated()) {
            ui.showToast('Faça login primeiro', 'warning');
            return;
        }

        if (!auth.isMerchant()) {
            ui.showToast('Você já é um consumidor', 'info');
            return;
        }

        if (!confirm('Tem certeza que deseja voltar a ser consumidor? Você perderá acesso às funções de publicação e seus anúncios serão desativados.')) {
            return;
        }

        ui.showLoading(true);

        try {
            const { error } = await supabaseClient
                .from('users')
                .update({ user_type: 'consumer' })
                .eq('id', auth.currentUser.id);

            if (error) throw error;

            await auth.loadUser();
            ui.showToast('Agora você é um consumidor', 'success');
            
            const addMenuBtn = document.getElementById('btn-add-menu');
            if (addMenuBtn) {
                addMenuBtn.style.display = 'none';
            }
            
            ui.navigateTo('profile');
            this.loadProfile();

        } catch (error) {
            console.error('❌ Erro ao voltar para consumidor:', error);
            ui.showToast('Erro ao atualizar perfil', 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    // ==================== ENTREGAS E MOTOBOYS ====================

    async loadMerchantOtherPromos(merchantId, excludePromoId) {
        try {
            const now = new Date().toISOString();
            const { data, error } = await supabaseClient
                .from('promotions')
                .select('id, title, new_price, old_price, image_url')
                .eq('author_id', merchantId)
                .neq('id', excludePromoId)
                .gt('expires_at', now)
                .order('created_at', { ascending: false });
            if (error || !data) return;
            this.state.merchantOtherPromos = data;
            ui.renderMerchantOtherPromos(data, this.state.deliveryItems);
        } catch (_) {}
    },

    // Inicializa a lista de itens com o produto principal
    initDeliveryItems(promo) {
        this.state.deliveryItems = [{
            name: promo.title,
            qty: 1,
            unitPrice: parseFloat(promo.new_price) || 0,
            isMain: true
        }];
        ui.renderOrderItemsList(this.state.deliveryItems, (idx) => this.removeDeliveryItem(idx));
        this.recalcDeliveryFee();
    },

    addExtraDeliveryItem(promo) {
        // Verifica se já está na lista
        const alreadyIdx = this.state.deliveryItems.findIndex(i => i.promoId === promo.id);
        if (alreadyIdx !== -1) {
            // Já existe: incrementa quantidade
            this.state.deliveryItems[alreadyIdx].qty += 1;
        } else {
            this.state.deliveryItems.push({
                name: promo.title,
                qty: 1,
                unitPrice: parseFloat(promo.new_price) || 0,
                isMain: false,
                promoId: promo.id
            });
        }
        ui.renderOrderItemsList(this.state.deliveryItems, (idx) => this.removeDeliveryItem(idx));
        ui.renderMerchantOtherPromos(this.state.merchantOtherPromos, this.state.deliveryItems);
        this.recalcDeliveryFee();
    },

    updateMainItemQty(qty) {
        if (!this.state.deliveryItems.length) return;
        this.state.deliveryItems[0].qty = Math.max(1, parseInt(qty) || 1);
        ui.renderOrderItemsList(this.state.deliveryItems, (idx) => this.removeDeliveryItem(idx));
        this.recalcDeliveryFee();
    },

    removeDeliveryItem(index) {
        if (index === 0) return; // item principal não pode ser removido
        this.state.deliveryItems.splice(index, 1);
        ui.renderOrderItemsList(this.state.deliveryItems, (idx) => this.removeDeliveryItem(idx));
        ui.renderMerchantOtherPromos(this.state.merchantOtherPromos, this.state.deliveryItems);
        this.recalcDeliveryFee();
    },

    removeOneExtraDeliveryItem(promoId) {
        const idx = this.state.deliveryItems.findIndex(i => String(i.promoId) === String(promoId));
        if (idx === -1) return;
        this.state.deliveryItems[idx].qty -= 1;
        if (this.state.deliveryItems[idx].qty <= 0) {
            this.state.deliveryItems.splice(idx, 1);
        }
        ui.renderOrderItemsList(this.state.deliveryItems, (i) => this.removeDeliveryItem(i));
        ui.renderMerchantOtherPromos(this.state.merchantOtherPromos, this.state.deliveryItems);
        this.recalcDeliveryFee();
    },

    getDeliveryItemsTotal() {
        return this.state.deliveryItems.reduce((sum, item) => sum + (item.qty * item.unitPrice), 0);
    },

    buildItemsNotesPrefix() {
        if (this.state.deliveryItems.length <= 1 && this.state.deliveryItems[0]?.qty === 1) return '';
        const lines = this.state.deliveryItems.map(item =>
            `${item.qty}x ${item.name} (${utils.formatCurrency(item.qty * item.unitPrice)})`
        );
        return `--- Itens do pedido ---\n${lines.join('\n')}\n-----------------------\n`;
    },

    async openDeliveryRequest(promoId) {
        if (!auth.isAuthenticated()) {
            ui.showToast('Faça login para pedir com entrega', 'warning');
            ui.navigateTo('login');
            return;
        }
        let promo = this.state.promotions.find(p => String(p.id) === String(promoId));
        if (!promo) {
            ui.showLoading(true);
            try {
                const { data, error } = await supabaseClient
                    .from('promotions')
                    .select(`
                        *,
                        author:users(id, name, business_name, phone, business_address, latitude, longitude)
                    `)
                    .eq('id', promoId)
                    .maybeSingle();
                if (error) throw error;
                if (!data) {
                    ui.showToast('Promoção não encontrada', 'error');
                    return;
                }
                promo = data;
            } catch (e) {
                ui.showToast('Erro ao carregar promoção', 'error');
                return;
            } finally {
                ui.showLoading(false);
            }
        }
        if (auth.currentUser.id === promo.author?.id) {
            ui.showToast('Você não pode pedir entrega da sua própria promoção', 'warning');
            return;
        }
        this.state.deliveryRequestPromo = promo;
        this.state.deliveryRequestLat = null;
        this.state.deliveryRequestLng = null;
        this.state.merchantOtherPromos = [];
        ui.renderDeliveryRequestScreen(promo, promo.author);
        ui.navigateTo('delivery-request');
        this.initDeliveryItems(promo);
        // Busca outras promoções ativas do mesmo comerciante em background
        this.loadMerchantOtherPromos(promo.author_id, promo.id);
    },

    async confirmDeliveryRequest() {
        const promo = this.state.deliveryRequestPromo;
        if (!promo) return;
        const address = document.getElementById('delivery-address')?.value?.trim();
        const clientName = document.getElementById('delivery-client-name')?.value?.trim();
        const clientPhone = document.getElementById('delivery-client-phone')?.value?.trim();
        const paymentMethod = document.querySelector('input[name="payment_method"]:checked')?.value || null;
        const changeForRaw = document.getElementById('delivery-change-for')?.value;
        const changeFor = paymentMethod === 'dinheiro' && changeForRaw ? parseFloat(changeForRaw) : null;
        if (!address || !clientName || !clientPhone) {
            ui.showToast('Preencha endereço, nome e telefone', 'warning');
            return;
        }
        if (!paymentMethod) {
            ui.showToast('Selecione a forma de pagamento', 'warning');
            return;
        }
        const pickupLat = promo.author?.latitude || null;
        const pickupLng = promo.author?.longitude || null;
        const deliveryLat = this.state.deliveryRequestLat;
        const deliveryLng = this.state.deliveryRequestLng;
        const km = (pickupLat != null && pickupLng != null && deliveryLat != null && deliveryLng != null)
            ? utils.getDistanceKm(pickupLat, pickupLng, deliveryLat, deliveryLng)
            : 3;
        const promoTotal = this.getDeliveryItemsTotal();
        const deliveryFee = utils.calculateDeliveryFee(km);
        const totalWithFee = promoTotal + deliveryFee;

        // Monta prefixo com lista de itens para o campo de observações
        const itemsPrefix = this.buildItemsNotesPrefix();
        const userNotes = document.getElementById('delivery-notes')?.value?.trim() || '';
        const fullNotes = itemsPrefix ? (itemsPrefix + (userNotes ? userNotes : '')).trim() : (userNotes || null);

        ui.showLoading(true);
        try {
            await db.createDelivery({
                promotionId: promo.id,
                merchantId: promo.author_id,
                pickupAddress: promo.author?.business_address || 'Retirar no estabelecimento',
                pickupLat, pickupLng,
                deliveryAddress: address,
                deliveryLat, deliveryLng,
                deliveryFee,
                promoTotal,
                total: totalWithFee,
                clientPhone,
                clientName,
                notes: fullNotes,
                paymentMethod,
                changeFor
            });

            // Notifica o comerciante sobre o novo pedido
            db.notifyMerchantAboutNewDelivery(promo.author_id, clientName, promo.title);

            ui.showToast('Pedido enviado! O comerciante irá responder.', 'success');
            this.state.deliveryRequestPromo = null;
            this.state.deliveryRequestLat = null;
            this.state.deliveryRequestLng = null;
            ui.navigateTo('main');
        } catch (e) {
            ui.showToast(e.message || 'Erro ao criar pedido', 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    recalcDeliveryFee() {
        const promo = this.state.deliveryRequestPromo;
        if (!promo) return;
        const pickupLat = promo.author?.latitude || null;
        const pickupLng = promo.author?.longitude || null;
        const deliveryLat = this.state.deliveryRequestLat;
        const deliveryLng = this.state.deliveryRequestLng;
        const hasCoords = pickupLat != null && pickupLng != null && deliveryLat != null && deliveryLng != null;
        const km = hasCoords
            ? utils.getDistanceKm(pickupLat, pickupLng, deliveryLat, deliveryLng)
            : null;
        const itemsTotal = this.getDeliveryItemsTotal();
        const deliveryFee = utils.calculateDeliveryFee(km ?? 3);
        const total = itemsTotal + deliveryFee;
        ui.updateDeliveryFeeSummary(itemsTotal, deliveryFee, total, km);
    },

    openMotoboyVehicleModal() {
        document.getElementById('motoboy-vehicle-modal')?.classList.remove('hidden');
    },

    async confirmMotoboyActivation(vehicle) {
        document.getElementById('motoboy-vehicle-modal')?.classList.add('hidden');
        if (!vehicle) return;
        ui.showLoading(true);
        try {
            await db.updateUserProfile(auth.currentUser.id, {
                is_motoboy: true,
                motoboy_vehicle: vehicle,
                motoboy_available: false
            });
            await auth.loadUser();
            ui.showToast('Agora você é motoboy! Ative "Disponível para entregas" no perfil.', 'success');
            ui.navigateTo('profile');
            this.loadProfile();
        } catch (e) {
            ui.showToast(e.message || 'Erro ao ativar', 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    async deactivateMotoboy() {
        if (!confirm('Parar de ser motoboy? Você não receberá mais entregas.')) return;
        ui.showLoading(true);
        try {
            await db.updateUserProfile(auth.currentUser.id, {
                is_motoboy: false,
                motoboy_vehicle: null,
                motoboy_available: false,
                motoboy_lat: null,
                motoboy_lng: null
            });
            await auth.loadUser();
            ui.showToast('Você não é mais motoboy', 'success');
            ui.navigateTo('profile');
            this.loadProfile();
        } catch (e) {
            ui.showToast(e.message || 'Erro', 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    async toggleMotoboyAvailable(checked) {
        try {
            await db.updateUserProfile(auth.currentUser.id, { motoboy_available: !!checked });
            await auth.loadUser();
        } catch (e) {
            ui.showToast(e.message || 'Erro ao atualizar', 'error');
        }
    },

    async openMotoboyDashboard() {
        ui.navigateTo('motoboy-dashboard');
        await this.loadMotoboyDashboard();
    },

    async loadMotoboyDashboard() {
        ui.showLoading(true);
        try {
            const { inProgress, history, all } = await db.getDeliveriesForMotoboy();
            const available = await db.getDeliveriesAvailableForMotoboy();
            ui.renderMotoboyAvailable(available);
            ui.renderMotoboyInProgress(inProgress);
            ui.renderMotoboyHistory(history);
        } catch (e) {
            ui.showToast(e.message || 'Erro ao carregar entregas', 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    openMyDeliveries() {
        ui.navigateTo('my-deliveries');
        this.loadMyDeliveries();
    },

    async loadMyDeliveries() {
        ui.showLoading(true);
        try {
            const list = await db.getDeliveriesForClient();
            ui.renderMyDeliveries(list);
        } catch (e) {
            ui.showToast(e.message || 'Erro ao carregar pedidos', 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    openMerchantOrders() {
        ui.navigateTo('merchant-orders');
        this.loadMerchantOrders();
    },

    async loadMerchantOrders() {
        ui.showLoading(true);
        try {
            const list = await db.getDeliveriesForMerchant();
            ui.renderMerchantOrders(list);
        } catch (e) {
            ui.showToast(e.message || 'Erro ao carregar pedidos', 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    async acceptDeliveryAsMotoboy(deliveryId) {
        ui.showLoading(true);
        try {
            const updated = await db.assignMotoboyToDelivery(deliveryId);
            ui.showToast('Entrega aceita! Vá até o comerciante.', 'success');
            try {
                const full = await db.getDeliveryById(updated.id);
                const feeStr = utils.formatCurrency(parseFloat(full?.delivery_fee || 0));
                if (full?.merchant_id) {
                    await db.insertNotificationRpc(full.merchant_id, {
                        title: 'Motoboy aceitou a entrega',
                        message: `Um motoboy aceitou o pedido. Taxa de entrega: ${feeStr}.`,
                        actionUrl: '',
                        actionLabel: ''
                    });
                }
                if (full?.client_id) {
                    await db.insertNotificationRpc(full.client_id, {
                        title: '🛵 Motoboy a caminho!',
                        message: `Seu pedido foi aceito. Taxa de entrega: ${feeStr}. Acompanhe pelo app.`,
                        actionUrl: '',
                        actionLabel: ''
                    });
                }
            } catch (_) {}
            this.state.currentDeliveryId = deliveryId;
            await this.loadMotoboyDashboard();
            this.openDeliveryDetail(deliveryId);
        } catch (e) {
            ui.showToast(e.message || 'Erro ao aceitar', 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    async merchantAcceptDelivery(deliveryId) {
        ui.showLoading(true);
        try {
            const updated = await db.updateDeliveryMerchantDecision(deliveryId, true);
            ui.showToast('Pedido aceito. Aguardando motoboy.', 'success');
            // Notifica cliente (in-app)
            try {
                if (updated?.client_id) {
                    await db.insertNotificationRpc(updated.client_id, {
                        title: 'Pedido aceito',
                        message: 'O comerciante aceitou seu pedido. Aguardando motoboy.',
                        actionUrl: '',
                        actionLabel: ''
                    });
                }
            } catch (_) {}
            this.loadMerchantOrders();
        } catch (e) {
            ui.showToast(e.message || 'Erro', 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    async merchantRejectDelivery(deliveryId) {
        ui.showLoading(true);
        try {
            const updated = await db.updateDeliveryMerchantDecision(deliveryId, false);
            ui.showToast('Pedido recusado.', 'info');
            // Notifica cliente (in-app)
            try {
                if (updated?.client_id) {
                    await db.insertNotificationRpc(updated.client_id, {
                        title: 'Pedido recusado',
                        message: 'O comerciante recusou seu pedido de entrega.',
                        actionUrl: '',
                        actionLabel: ''
                    });
                }
            } catch (_) {}
            this.loadMerchantOrders();
        } catch (e) {
            ui.showToast(e.message || 'Erro', 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    openDeliveryTracking(deliveryId) {
        this.state.currentDeliveryId = deliveryId;
        ui.navigateTo('delivery-tracking');
        this.loadDeliveryTracking(deliveryId);
    },

    async loadDeliveryTracking(deliveryId) {
        try {
            const delivery = await db.getDeliveryById(deliveryId);
            const locations = await db.getDeliveryLocations(deliveryId);
            ui.renderDeliveryTracking(delivery, locations);
            if (window.mapManager && document.getElementById('delivery-tracking-map')) {
                mapManager.initDeliveryTrackingMap(delivery, locations);
            }
        } catch (e) {
            ui.showToast(e.message || 'Erro ao carregar', 'error');
        }
    },

    async openDeliveryDetail(deliveryId) {
        this.state.currentDeliveryId = deliveryId;
        ui.navigateTo('delivery-detail');
        try {
            const delivery = await db.getDeliveryById(deliveryId);
            ui.renderDeliveryDetail(delivery);
            const btnShare = document.getElementById('btn-share-location');
            if (btnShare) {
                btnShare.onclick = () => this.startDeliveryLocationShare();
            }
        } catch (e) {
            ui.showToast(e.message || 'Erro ao carregar', 'error');
        }
    },

    async updateDeliveryStatusAndRefresh(status) {
        const id = this.state.currentDeliveryId;
        if (!id) return;
        ui.showLoading(true);
        try {
            await db.updateDeliveryStatus(id, status);
            ui.showToast('Status atualizado', 'success');
            const delivery = await db.getDeliveryById(id);
            ui.renderDeliveryDetail(delivery);
            // Notifica cliente e comerciante (in-app) sobre status
            try {
                const statusMsg = {
                    picked_up: 'Motoboy saiu para entrega.',
                    in_delivery: 'Motoboy está a caminho do cliente.',
                    delivered: 'Pedido entregue!'
                }[status] || ('Status atualizado: ' + status);
                if (delivery?.client_id) {
                    await db.insertNotificationRpc(delivery.client_id, {
                        title: 'Atualização do pedido',
                        message: statusMsg,
                        actionUrl: '',
                        actionLabel: ''
                    });
                }
                if (delivery?.merchant_id) {
                    await db.insertNotificationRpc(delivery.merchant_id, {
                        title: 'Atualização da entrega',
                        message: statusMsg,
                        actionUrl: '',
                        actionLabel: ''
                    });
                }
            } catch (_) {}
            if (status === 'delivered') {
                this.state.currentDeliveryId = null;
                this.stopDeliveryLocationShare();
                setTimeout(() => {
                    ui.navigateTo('motoboy-dashboard');
                    this.loadMotoboyDashboard();
                }, 1500);
            }
        } catch (e) {
            ui.showToast(e.message || 'Erro', 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    startDeliveryLocationShare() {
        if (!navigator.geolocation) {
            ui.showToast('Geolocalização não disponível', 'error');
            return;
        }
        const deliveryId = this.state.currentDeliveryId;
        if (!deliveryId) return;
        this.stopDeliveryLocationShare();
        this.state.deliveryLocationWatchId = navigator.geolocation.watchPosition(
            async (pos) => {
                const lat = pos.coords.latitude;
                const lng = pos.coords.longitude;
                try {
                    await db.insertDeliveryLocation(deliveryId, lat, lng);
                    await db.updateMotoboyLocation(lat, lng);
                } catch (_) {}
            },
            () => {},
            { enableHighAccuracy: true, maximumAge: 10000 }
        );
        ui.showToast('Compartilhando localização...', 'success');
    },

    stopDeliveryLocationShare() {
        if (this.state.deliveryLocationWatchId != null) {
            navigator.geolocation.clearWatch(this.state.deliveryLocationWatchId);
            this.state.deliveryLocationWatchId = null;
        }
    },

    // ==================== FUNÇÕES DO MAPA ====================
    openMap() {
        ui.navigateTo('map');
        
        setTimeout(() => {
            mapManager.init();
            this.loadMapPromotions();
        }, 200);
    },

    async loadMapPromotions() {
        try {
            ui.showLoading(true);
            const promotions = await db.getPromotionsForMap({ limit: 50 });
            console.log('🗺️ Promoções carregadas para o mapa:', promotions.length);
            mapManager.addPromotionMarkers(promotions);
        } catch (error) {
            console.error('❌ Erro ao carregar promoções para o mapa:', error);
            ui.showToast('Erro ao carregar promoções no mapa', 'error');
        } finally {
            ui.showLoading(false);
        }
    },

    openWhatsApp(phone, promoTitle) {
        if (!phone) {
            ui.showToast('Número de WhatsApp não disponível', 'warning');
            return;
        }
        
        let cleanNumber = phone.replace(/\D/g, '');
        
        if (cleanNumber.length === 10 || cleanNumber.length === 11) {
            cleanNumber = '55' + cleanNumber;
        }
        
        const message = encodeURIComponent(`Olá! Vi sua promoção "${promoTitle}" no PROMOCITY e me interessei. Ainda está disponível?`);
        const whatsappUrl = `https://wa.me/${cleanNumber}?text=${message}`;
        
        window.open(whatsappUrl, '_blank');
    },

    openPromoFromMap(promoId) {
        ui.navigateTo('main');
        
        setTimeout(() => {
            const promoElement = document.querySelector(`[data-id="${promoId}"]`);
            if (promoElement) {
                promoElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
                promoElement.style.backgroundColor = '#f0f7ff';
                promoElement.style.transition = 'background-color 0.5s';
                setTimeout(() => {
                    promoElement.style.backgroundColor = '';
                }, 2000);
            } else {
                ui.showToast('Promoção não encontrada no feed', 'warning');
            }
        }, 300);
    }
};

window.app = app;

document.addEventListener('DOMContentLoaded', () => {
    // Registro do Service Worker (PWA)
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').catch((err) => {
            console.warn('Falha ao registrar service worker:', err);
        });
    }

    // Captura do evento de instalação (PWA)
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        app.state.deferredInstallPrompt = e;
        const btn = document.getElementById('install-app-btn');
        if (btn) btn.classList.remove('hidden');
    });

    window.addEventListener('appinstalled', () => {
        const btn = document.getElementById('install-app-btn');
        if (btn) btn.classList.add('hidden');
        app.state.deferredInstallPrompt = null;
    });

    app.init();
});

// ==========================================
// CHATBOT DE SUPORTE - PROMOCITY
// ==========================================
function criarChat() {
    if (document.getElementById('chatWindow')) return;
    
    const chatHTML = `
        <div class="chat-window hidden" id="chatWindow">
            <div class="chat-header">
                <span><i class="fas fa-headset"></i> Suporte PROMOCITY</span>
                <button onclick="fecharChat()"><i class="fas fa-times"></i></button>
            </div>
            <div class="chat-messages" id="chatMessages">
                <div class="message bot">
                    <i class="fas fa-headset"></i>
                    <span>Olá! Sou o assistente virtual do PROMOCITY. Como posso ajudar?</span>
                </div>
            </div>
            <div class="chat-options" id="chatOptions">
                <button onclick="mostrarMenuConsumidor()">👤 Sou Consumidor</button>
                <button onclick="mostrarMenuComerciante()">🏪 Sou Comerciante</button>
                <button onclick="mostrarMenuMapa()">🗺️ Mapa e Localização</button>
                <button onclick="mostrarMenuGeral()">💬 Suporte Geral</button>
            </div>
        </div>
    `;
    
    document.body.insertAdjacentHTML('beforeend', chatHTML);
}

function abrirChat() {
    criarChat();
    document.getElementById('chatWindow').classList.remove('hidden');
}

function fecharChat() {
    document.getElementById('chatWindow').classList.add('hidden');
}

function mostrarMenuConsumidor() {
    const chatMessages = document.getElementById('chatMessages');
    const chatOptions = document.getElementById('chatOptions');
    
    chatMessages.innerHTML += `
        <div class="message user">
            <i class="fas fa-user"></i>
            <span>👤 Sou Consumidor</span>
        </div>
        <div class="message bot">
            <i class="fas fa-headset"></i>
            <span>Selecione sua dúvida:</span>
        </div>
    `;
    
    chatOptions.innerHTML = `
        <button onclick="responder('consumidor1')">📱 Como criar conta?</button>
        <button onclick="responder('consumidor2')">🔑 Esqueci minha senha</button>
        <button onclick="responder('consumidor3')">❤️ Como favoritar?</button>
        <button onclick="responder('consumidor4')">📋 Onde vejo favoritos?</button>
        <button onclick="responder('consumidor5')">💬 Falar no WhatsApp</button>
        <button onclick="responder('consumidor6')">📸 O que são stories?</button>
        <button onclick="responder('consumidor7')">👀 Como ver stories?</button>
        <button onclick="responder('consumidor8')">🔍 Como buscar promoções?</button>
        <button onclick="responder('consumidor9')">🔥 O que é HOT?</button>
        <button onclick="responder('consumidor10')">⏰ Validade da promoção</button>
        <button onclick="voltarInicio()">↩️ Voltar ao início</button>
    `;
    
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

function mostrarMenuComerciante() {
    const chatMessages = document.getElementById('chatMessages');
    const chatOptions = document.getElementById('chatOptions');
    
    chatMessages.innerHTML += `
        <div class="message user">
            <i class="fas fa-user"></i>
            <span>🏪 Sou Comerciante</span>
        </div>
        <div class="message bot">
            <i class="fas fa-headset"></i>
            <span>Selecione sua dúvida:</span>
        </div>
    `;
    
    chatOptions.innerHTML = `
        <button onclick="responder('comerciante1')">📝 Como me cadastrar como comerciante?</button>
        <button onclick="responder('comerciante2')">📢 Como publicar promoção?</button>
        <button onclick="responder('comerciante3')">✏️ Como editar promoção?</button>
        <button onclick="responder('comerciante4')">🗑️ Como excluir promoção?</button>
        <button onclick="responder('comerciante5')">📍 Colocar endereço no mapa</button>
        <button onclick="responder('comerciante6')">⚠️ Endereço não aparece</button>
        <button onclick="responder('comerciante7')">📸 Como publicar story?</button>
        <button onclick="responder('comerciante8')">⏱️ Duração dos stories</button>
        <button onclick="responder('comerciante9')">❤️ Ver curtidas</button>
        <button onclick="responder('comerciante10')">🔗 Link da loja virtual</button>
        <button onclick="voltarInicio()">↩️ Voltar ao início</button>
    `;
    
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

function mostrarMenuMapa() {
    const chatMessages = document.getElementById('chatMessages');
    const chatOptions = document.getElementById('chatOptions');
    
    chatMessages.innerHTML += `
        <div class="message user">
            <i class="fas fa-user"></i>
            <span>🗺️ Mapa e Localização</span>
        </div>
        <div class="message bot">
            <i class="fas fa-headset"></i>
            <span>Selecione sua dúvida:</span>
        </div>
    `;
    
    chatOptions.innerHTML = `
        <button onclick="responder('mapa1')">📍 Ver promoções perto de mim</button>
        <button onclick="responder('mapa2')">❌ Mapa não carrega</button>
        <button onclick="responder('mapa3')">🧭 Traçar rota</button>
        <button onclick="responder('mapa4')">📱 Ativar localização</button>
        <button onclick="voltarInicio()">↩️ Voltar ao início</button>
    `;
    
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

function mostrarMenuGeral() {
    const chatMessages = document.getElementById('chatMessages');
    const chatOptions = document.getElementById('chatOptions');
    
    chatMessages.innerHTML += `
        <div class="message user">
            <i class="fas fa-user"></i>
            <span>💬 Suporte Geral</span>
        </div>
        <div class="message bot">
            <i class="fas fa-headset"></i>
            <span>Selecione sua dúvida:</span>
        </div>
    `;
    
    chatOptions.innerHTML = `
        <button onclick="responder('geral1')">💰 App é gratuito?</button>
        <button onclick="responder('geral2')">👤 Preciso criar conta?</button>
        <button onclick="responder('geral3')">🐛 Reportar problema</button>
        <button onclick="responder('geral4')">🔒 Segurança dos dados</button>
        <button onclick="responder('geral5')">📞 Contato suporte</button>
        <button onclick="responder('geral6')">🤝 Convidar amigos</button>
        <button onclick="voltarInicio()">↩️ Voltar ao início</button>
    `;
    
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

function responder(perguntaId) {
    const chatMessages = document.getElementById('chatMessages');
    const chatOptions = document.getElementById('chatOptions');
    
    let pergunta = "";
    let resposta = "";
    
    // Respostas para Consumidores
    if (perguntaId === 'consumidor1') {
        pergunta = "📱 Como criar conta?";
        resposta = "Na tela inicial, clique em 'Criar conta'. Preencha seu nome, email, senha e WhatsApp. Você receberá um email de confirmação.";
    }
    else if (perguntaId === 'consumidor2') {
        pergunta = "🔑 Esqueci minha senha";
        resposta = "Na tela de login, clique em 'Esqueci a senha'. Digite seu email e enviaremos um link para criar uma nova senha. Verifique sua caixa de entrada e spam.";
    }
    else if (perguntaId === 'consumidor3') {
        pergunta = "❤️ Como favoritar?";
        resposta = "Nos cards das promoções, clique no ícone de coração ❤️. A promoção será salva automaticamente na sua lista de favoritos.";
    }
    else if (perguntaId === 'consumidor4') {
        pergunta = "📋 Onde vejo favoritos?";
        resposta = "No menu inferior do app, clique no ícone de coração ❤️ 'Favoritos'. Lá estarão todas as promoções que você salvou.";
    }
    else if (perguntaId === 'consumidor5') {
        pergunta = "💬 Falar no WhatsApp";
        resposta = "Nos cards das promoções, clique no botão verde do WhatsApp 💬. Você será direcionado para conversar diretamente com o comerciante.";
    }
    else if (perguntaId === 'consumidor6') {
        pergunta = "📸 O que são stories?";
        resposta = "Stories são fotos ou vídeos rápidos que os comerciantes publicam e que desaparecem em 24 horas. Ficam na parte superior do app.";
    }
    else if (perguntaId === 'consumidor7') {
        pergunta = "👀 Como ver stories?";
        resposta = "Clique no círculo com a foto do comerciante na parte superior da tela. Os stories serão reproduzidos em sequência.";
    }
    else if (perguntaId === 'consumidor8') {
        pergunta = "🔍 Como buscar promoções?";
        resposta = "Use a lupa 🔍 no menu inferior. Digite o nome da promoção ou produto. Você também pode filtrar por categorias como Alimentação, Vestuário, etc.";
    }
    else if (perguntaId === 'consumidor9') {
        pergunta = "🔥 O que é HOT?";
        resposta = "O selo 🔥 HOT indica promoções em destaque! São ofertas especiais que os comerciantes querem destacar.";
    }
    else if (perguntaId === 'consumidor10') {
        pergunta = "⏰ Validade da promoção";
        resposta = "No card da promoção aparece a data de validade. Promoções vencidas não aparecem mais no feed.";
    }
    
    // Respostas para Comerciantes
    else if (perguntaId === 'comerciante1') {
        pergunta = "📝 Como me cadastrar como comerciante?";
        resposta = "Ao criar sua conta, você é cadastrado como consumidor. Depois, no seu perfil, clique em 'Quero anunciar meu negócio' e preencha os dados do seu comércio.";
    }
    else if (perguntaId === 'comerciante2') {
        pergunta = "📢 Como publicar promoção?";
        resposta = "Clique no botão '+' no menu inferior e escolha 'Nova Promoção'. Preencha título, descrição, categoria, preços, validade e adicione uma foto. Clique em 'Publicar'.";
    }
    else if (perguntaId === 'comerciante3') {
        pergunta = "✏️ Como editar promoção?";
        resposta = "Vá até a promoção no feed ou no seu perfil e clique no ícone de lápis ✏️. Faça as alterações e clique em 'Atualizar Promoção'.";
    }
    else if (perguntaId === 'comerciante4') {
        pergunta = "🗑️ Como excluir promoção?";
        resposta = "No card da sua promoção, clique no ícone da lixeira 🗑️ e confirme a exclusão.";
    }
    else if (perguntaId === 'comerciante5') {
        pergunta = "📍 Colocar endereço no mapa";
        resposta = "No seu perfil, clique em editar ✏️. No campo 'Endereço', digite seu endereço completo. Ao salvar, o app converte para coordenadas e sua localização aparece no mapa.";
    }
    else if (perguntaId === 'comerciante6') {
        pergunta = "⚠️ Endereço não aparece";
        resposta = "Verifique se o endereço está completo (rua, número, bairro, cidade). Ex: 'Rua XV de Novembro, 100, Centro, Ivaí - PR'. Se ainda assim não funcionar, contate o suporte.";
    }
    else if (perguntaId === 'comerciante7') {
        pergunta = "📸 Como publicar story?";
        resposta = "Clique no botão '+' no menu inferior e escolha 'Novo Story'. Selecione uma imagem, adicione WhatsApp e legenda (opcionais) e defina a validade. Clique em 'Publicar Story'.";
    }
    else if (perguntaId === 'comerciante8') {
        pergunta = "⏱️ Duração dos stories";
        resposta = "Os stories duram 24 horas a partir da publicação. Depois disso, somem automaticamente.";
    }
    else if (perguntaId === 'comerciante9') {
        pergunta = "❤️ Ver curtidas";
        resposta = "Nos cards das suas promoções, o número de curtidas aparece ao lado do ícone de coração.";
    }
    else if (perguntaId === 'comerciante10') {
        pergunta = "🔗 Link da loja virtual";
        resposta = "Sim! No seu perfil, ao editar, há o campo 'Link da loja virtual'. Coloque o endereço do seu site, Instagram ou Facebook.";
    }
    
    // Respostas para Mapa
    else if (perguntaId === 'mapa1') {
        pergunta = "📍 Ver promoções perto de mim";
        resposta = "Clique no botão do mapa 🗺️ flutuante no canto inferior direito. Ative a localização do celular para ver as promoções mais próximas.";
    }
    else if (perguntaId === 'mapa2') {
        pergunta = "❌ Mapa não carrega";
        resposta = "Verifique sua conexão com a internet. Tente fechar e abrir o mapa novamente. Se o problema persistir, atualize a página.";
    }
    else if (perguntaId === 'mapa3') {
        pergunta = "🧭 Traçar rota";
        resposta = "No mapa, clique no marcador da promoção. No popup, clique no botão 'Rota' 🗺️. Você será direcionado ao Google Maps com o destino já preenchido.";
    }
    else if (perguntaId === 'mapa4') {
        pergunta = "📱 Ativar localização";
        resposta = "O app pedirá permissão na primeira vez que você abrir o mapa. Você pode permitir ou negar. Para melhores resultados, recomendamos permitir.";
    }
    
    // Respostas para Geral
    else if (perguntaId === 'geral1') {
        pergunta = "💰 App é gratuito?";
        resposta = "Sim! O PROMOCITY é 100% gratuito tanto para consumidores quanto para comerciantes.";
    }
    else if (perguntaId === 'geral2') {
        pergunta = "👤 Preciso criar conta?";
        resposta = "Não! Você pode ver todas as promoções sem criar conta. Mas para favoritar, curtir ou publicar, precisará fazer login.";
    }
    else if (perguntaId === 'geral3') {
        pergunta = "🐛 Reportar problema";
        resposta = "Use este chat de suporte ou envie um email para [coloque aqui o email de suporte]. Toda sugestão é bem-vinda!";
    }
    else if (perguntaId === 'geral4') {
        pergunta = "🔒 Segurança dos dados";
        resposta = "Totalmente! Usamos o Supabase, uma plataforma segura e confiável. Seus dados são protegidos e não compartilhamos com terceiros.";
    }
    else if (perguntaId === 'geral5') {
        pergunta = "📞 Contato suporte";
        resposta = "Você já está no canal certo! Use este chat ou nos chame no Instagram @promocity ou email suporte@promocity.com";
    }
    else if (perguntaId === 'geral6') {
        pergunta = "🤝 Convidar amigos";
        resposta = "Compartilhe qualquer promoção clicando no ícone de compartilhar 🔗. Escolha WhatsApp, Facebook ou copie o link.";
    }
    
    chatMessages.innerHTML += `
        <div class="message user">
            <i class="fas fa-user"></i>
            <span>${pergunta}</span>
        </div>
        <div class="message bot">
            <i class="fas fa-headset"></i>
            <span>${resposta}</span>
        </div>
    `;
    
    chatMessages.scrollTop = chatMessages.scrollHeight;
    
    setTimeout(() => {
        if (perguntaId.startsWith('consumidor')) mostrarMenuConsumidor();
        else if (perguntaId.startsWith('comerciante')) mostrarMenuComerciante();
        else if (perguntaId.startsWith('mapa')) mostrarMenuMapa();
        else if (perguntaId.startsWith('geral')) mostrarMenuGeral();
    }, 3000);
}

function voltarInicio() {
    const chatMessages = document.getElementById('chatMessages');
    const chatOptions = document.getElementById('chatOptions');
    
    chatMessages.innerHTML += `
        <div class="message bot">
            <i class="fas fa-headset"></i>
            <span>Precisa de mais ajuda? Escolha uma opção:</span>
        </div>
    `;
    
    chatOptions.innerHTML = `
        <button onclick="mostrarMenuConsumidor()">👤 Sou Consumidor</button>
        <button onclick="mostrarMenuComerciante()">🏪 Sou Comerciante</button>
        <button onclick="mostrarMenuMapa()">🗺️ Mapa e Localização</button>
        <button onclick="mostrarMenuGeral()">💬 Suporte Geral</button>
    `;
    
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

document.addEventListener('DOMContentLoaded', function() {
    const btnChat = document.getElementById('btn-chat');
    if (btnChat) {
        btnChat.addEventListener('click', abrirChat);
    }
});