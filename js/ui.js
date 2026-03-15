/**
 * INTERFACE DO USUÁRIO - PROMOCITY
 * Renderização dinâmica e manipulação de DOM
 * VERSÃO FINAL - Com botões de upgrade/downgrade e suporte a latitude/longitude
 * CORREÇÃO: Botão WhatsApp nos stories normalizado (espaços removidos dos URLs)
 */

const ui = {
    // Elementos cacheados
    elements: {},

    /**
     * Inicializa referências de elementos DOM
     */
    init() {
        // Telas
        this.elements.screens = {
            login: document.getElementById('login-screen'),
            register: document.getElementById('register-screen'),
            main: document.getElementById('main-screen'),
            profile: document.getElementById('profile-screen'),
            favorites: document.getElementById('favorites-screen'),
            publish: document.getElementById('publish-screen'),
            search: document.getElementById('search-screen'),
            story: document.getElementById('story-viewer'),
            editProfile: document.getElementById('edit-profile-screen'),
            'story-publish': document.getElementById('story-publish-screen'),
            map: document.getElementById('map-screen'),
            'delivery-request': document.getElementById('delivery-request-screen'),
            'motoboy-dashboard': document.getElementById('motoboy-dashboard-screen'),
            'merchant-orders': document.getElementById('merchant-orders-screen'),
            'delivery-tracking': document.getElementById('delivery-tracking-screen'),
            'delivery-detail': document.getElementById('delivery-detail-screen'),
            'my-deliveries': document.getElementById('my-deliveries-screen')
        };

        // Containers
        this.elements.feed = document.getElementById('feed-list');
        this.elements.stories = document.getElementById('stories-list');
        this.elements.favorites = document.getElementById('favorites-list');
        this.elements.profile = document.getElementById('profile-content');
        this.elements.searchResults = document.getElementById('search-results');
        this.elements.toastContainer = document.getElementById('toast-container');
        this.elements.loading = document.getElementById('loading-overlay');
        this.elements.bottomNav = document.getElementById('bottom-nav');
        this.elements.mapList = document.getElementById('map-promo-list');
        this.elements.notificationsBadge = document.getElementById('notifications-badge');
        this.elements.floatingMapBtn = document.getElementById('floating-map-btn');
        this.elements.commentsModal = document.getElementById('comments-modal');
        this.elements.commentsList = document.getElementById('comments-list');
        this.elements.commentInput = document.getElementById('comment-input');
        this.elements.commentSubmit = document.getElementById('comment-submit');
    },

    /**
     * Navegação entre telas
     */
    navigateTo(screenName) {
        Object.values(this.elements.screens).forEach(screen => {
            if (screen) screen.classList.add('hidden');
        });

        const target = this.elements.screens[screenName];
        if (target) {
            target.classList.remove('hidden');
            window.scrollTo(0, 0);
        }

        // Mostrar/esconder bottom nav
        if (screenName === 'main' || screenName === 'search' || screenName === 'favorites' || screenName === 'profile' || screenName === 'map') {
            this.elements.bottomNav.classList.remove('hidden');
            this.updateNavActive(screenName);
        } else {
            this.elements.bottomNav.classList.add('hidden');
        }

        // Botão flutuante do mapa: só nas telas de feed/promoções (main, mapa, busca, favoritos)
        const showFloatingMapBtn = ['main', 'map', 'search', 'favorites'].includes(screenName);
        if (this.elements.floatingMapBtn) {
            this.elements.floatingMapBtn.classList.toggle('hidden', !showFloatingMapBtn);
        }
    },

    /**
     * Atualiza item ativo na navegação
     */
    updateNavActive(screenName) {
        const map = {
            'main': 'main-screen',
            'search': 'search-screen',
            'favorites': 'favorites-screen',
            'profile': 'profile-screen',
            'map': 'map-screen'
        };

        document.querySelectorAll('.nav-item').forEach(item => {
            item.classList.remove('active');
            if (item.dataset.screen === map[screenName]) {
                item.classList.add('active');
            }
        });
    },

    /**
     * Mostra/esconde loading
     */
    showLoading(show = true) {
        this.elements.loading.classList.toggle('hidden', !show);
    },

    /**
     * Toast notifications
     */
    showToast(message, type = 'info', duration = 3000) {
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        
        const icons = {
            success: 'check-circle',
            error: 'exclamation-circle',
            warning: 'exclamation-triangle',
            info: 'info-circle'
        };

        toast.innerHTML = `
            <i class="fas fa-${icons[type]}"></i>
            <span class="toast-message">${message}</span>
            <button class="toast-close" onclick="this.parentElement.remove()">
                <i class="fas fa-times"></i>
            </button>
        `;

        this.elements.toastContainer.appendChild(toast);

        if (duration > 0) {
            setTimeout(() => {
                toast.style.opacity = '0';
                toast.style.transform = 'translateY(-20px)';
                setTimeout(() => toast.remove(), 300);
            }, duration);
        }
    },

    /**
     * Exibe um popup de notificação in-app com título, mensagem e botão de ação opcional.
     * Aparece automaticamente ao chegar nova notificação via realtime.
     */
    showNotificationPopup(notification, duration = 7000) {
        if (!this.elements.toastContainer) return;
        const title = notification.title || 'Nova notificação';
        const message = notification.message || '';
        const actionUrl = notification.action_url || '';
        const actionLabel = notification.action_label || 'Abrir';
        const notifId = notification.id || '';

        const popup = document.createElement('div');
        popup.className = 'notification-popup';

        const actionHtml = actionUrl
            ? `<div class="notification-popup-action">
                <button class="btn btn-primary" id="npopup-action-${notifId}">
                    ${utils.sanitizeInput(actionLabel)}
                </button>
               </div>`
            : '';

        popup.innerHTML = `
            <div class="notification-popup-header">
                <div class="notification-popup-title">
                    <i class="fas fa-bell"></i>
                    ${utils.sanitizeInput(title)}
                </div>
                <button class="notification-popup-close" aria-label="Fechar">
                    <i class="fas fa-times"></i>
                </button>
            </div>
            ${message ? `<div class="notification-popup-message">${utils.sanitizeInput(message)}</div>` : ''}
            ${actionHtml}
        `;

        // Fechar manual
        popup.querySelector('.notification-popup-close').addEventListener('click', (e) => {
            e.stopPropagation();
            this._dismissNotificationPopup(popup);
        });

        // Clique no botão de ação
        if (actionUrl && notifId) {
            const actionBtn = popup.querySelector(`#npopup-action-${notifId}`);
            if (actionBtn) {
                actionBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this._dismissNotificationPopup(popup);
                    if (typeof app !== 'undefined') app.openNotificationAction(notifId, actionUrl);
                });
            }
        }

        // Clique no corpo do popup também dispara a ação
        popup.addEventListener('click', () => {
            this._dismissNotificationPopup(popup);
            if (actionUrl && notifId && typeof app !== 'undefined') {
                app.openNotificationAction(notifId, actionUrl);
            }
        });

        this.elements.toastContainer.appendChild(popup);

        if (duration > 0) {
            setTimeout(() => this._dismissNotificationPopup(popup), duration);
        }
    },

    _dismissNotificationPopup(popup) {
        if (!popup || !popup.parentElement) return;
        popup.style.opacity = '0';
        popup.style.transform = 'translateY(-20px)';
        popup.style.transition = 'opacity 0.3s, transform 0.3s';
        setTimeout(() => popup.remove(), 300);
    },

    /**
     * Agrupa stories por autor
     */
    groupStoriesByAuthor(stories) {
        const grouped = {};
        stories.forEach(story => {
            const authorId = story.author.id;
            if (!grouped[authorId]) {
                grouped[authorId] = {
                    author: story.author,
                    stories: []
                };
            }
            grouped[authorId].stories.push(story);
        });
        return Object.values(grouped).map(group => {
            group.stories.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
            return group;
        });
    },

    /**
     * Renderiza lista de stories (agrupados por autor)
     */
    renderStories(stories) {
        let html = '';

        // Botão de adicionar apenas para comerciantes logados
        if (auth.isAuthenticated() && auth.isMerchant()) {
            html += `
                <div class="story-item" id="add-story-btn">
                    <div class="story-avatar story-avatar-add">
                        <i class="fas fa-plus" aria-hidden="true"></i>
                    </div>
                    <span>Adicionar</span>
                </div>
            `;
        }

        if (!stories || stories.length === 0) {
            if (!auth.isAuthenticated()) {
                html += `
                    <div class="story-item">
                        <div class="story-avatar" style="background: var(--bg-tertiary); display: flex; align-items: center; justify-content: center;">
                            <i class="fas fa-camera" style="color: var(--text-muted); font-size: 2rem;"></i>
                        </div>
                        <span>Sem stories</span>
                    </div>
                `;
            }
            this.elements.stories.innerHTML = html;
            this.attachStoryListeners();
            return;
        }

        const grouped = this.groupStoriesByAuthor(stories);

        grouped.forEach(group => {
            const latestStory = group.stories[0];
            const storyCount = group.stories.length;
            
            const avatarClass = storyCount > 1 ? 'story-avatar multiple' : 'story-avatar';
            
            const storyImageUrl = latestStory.image_url || '';
            
            html += `
                <div class="story-item" data-author-id="${group.author.id}" data-story-ids='${JSON.stringify(group.stories.map(s => s.id))}'>
                    <div class="${avatarClass}">
                        <img src="${storyImageUrl}" alt="${group.author.business_name || ''}" loading="lazy" onerror="this.src='data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'72\' height=\'72\' viewBox=\'0 0 72 72\'%3E%3Crect width=\'72\' height=\'72\' fill=\'%23333\'/%3E%3Ctext x=\'50%25\' y=\'50%25\' text-anchor=\'middle\' dy=\'.3em\' fill=\'%23aaa\' font-size=\'24\' font-family=\'Arial\'%3E📷%3C/text%3E%3C/svg%3E'">
                    </div>
                    <span>${group.author.business_name || ''}</span>
                </div>
            `;
        });

        this.elements.stories.innerHTML = html;

        this.attachStoryListeners();
    },

    /**
     * Anexa listeners aos stories e ao botão de adicionar
     */
    attachStoryListeners() {
        document.querySelectorAll('.story-item[data-author-id]').forEach(item => {
            item.addEventListener('click', (e) => {
                const authorId = item.dataset.authorId;
                const storyIds = JSON.parse(item.dataset.storyIds || '[]');
                if (authorId && storyIds.length > 0) {
                    app.viewAuthorStories(authorId, storyIds);
                }
            });
        });

        const addBtn = document.getElementById('add-story-btn');
        if (addBtn) {
            addBtn.addEventListener('click', () => {
                if (!auth.isAuthenticated()) {
                    ui.showToast('Faça login para publicar stories', 'warning');
                    ui.navigateTo('login');
                    return;
                }
                ui.navigateTo('story-publish');
                const expiresInput = document.getElementById('story-expires');
                if (expiresInput) {
                    const now = new Date();
                    now.setHours(now.getHours() + 24);
                    const year = now.getFullYear();
                    const month = String(now.getMonth() + 1).padStart(2, '0');
                    const day = String(now.getDate()).padStart(2, '0');
                    const hours = String(now.getHours()).padStart(2, '0');
                    const minutes = String(now.getMinutes()).padStart(2, '0');
                    expiresInput.value = `${year}-${month}-${day}T${hours}:${minutes}`;
                }
            });
        }
    },

    /**
     * Renderiza sequência de stories de um autor
     * VERSÃO CORRIGIDA - Botão WhatsApp com URL sem espaços
     */
    renderStorySequence(stories, onNextGroup = null, onPrevGroup = null) {
        if (!stories || stories.length === 0) return;

        const STORY_DURATION = 5000;
        let currentIndex = 0;
        let isPaused = false;
        let storyTimer = null;
        let remainingTime = STORY_DURATION;
        let storyStartTime = null;

        const viewer = this.elements.screens.story;
        const content = document.getElementById('story-content');
        const progress = document.getElementById('story-progress');
        const closeBtn = document.getElementById('close-story');

        if (closeBtn && closeBtn.parentNode) {
            const newCloseBtn = closeBtn.cloneNode(true);
            closeBtn.parentNode.replaceChild(newCloseBtn, closeBtn);
        }

        // Remove ícone de pausa anterior se existir
        const oldPauseIcon = viewer.querySelector('.story-pause-icon');
        if (oldPauseIcon) oldPauseIcon.remove();

        // Cria ícone de pausa
        const pauseIcon = document.createElement('div');
        pauseIcon.className = 'story-pause-icon hidden';
        pauseIcon.innerHTML = '<i class="fas fa-pause"></i>';
        viewer.appendChild(pauseIcon);

        const closeClean = () => {
            clearTimeout(storyTimer);
            this.closeStoryViewer();
        };

        const advance = () => {
            if (currentIndex < stories.length - 1) {
                currentIndex++;
                startStory(currentIndex);
            } else if (onNextGroup) {
                closeClean();
                onNextGroup();
            } else {
                closeClean();
            }
        };

        const startProgress = (duration) => {
            progress.style.transition = 'none';
            progress.style.width = '0%';
            progress.offsetHeight;
            setTimeout(() => {
                progress.style.transition = `width ${duration / 1000}s linear`;
                progress.style.width = '100%';
            }, 50);
        };

        const freezeProgress = () => {
            const frozen = getComputedStyle(progress).width;
            progress.style.transition = 'none';
            progress.style.width = frozen;
        };

        const resumeProgress = (duration) => {
            progress.style.transition = `width ${duration / 1000}s linear`;
            progress.style.width = '100%';
        };

        const startStory = (index) => {
            isPaused = false;
            remainingTime = STORY_DURATION;
            storyStartTime = Date.now();
            clearTimeout(storyTimer);
            pauseIcon.classList.add('hidden');

            const story = stories[index];

            const rawPhone = story.whatsapp || story.author?.phone || '';
            const whatsappNumber = utils.normalizeWhatsAppNumber(rawPhone);
            let whatsappButtonHtml = '';
            if (whatsappNumber) {
                const defaultMessage = 'Olá! Vi seu story no PROMOCITY e me interessei. Poderia me dar mais informações?';
                const encodedMessage = encodeURIComponent(defaultMessage);
                const whatsappUrl = `https://wa.me/${whatsappNumber}?text=${encodedMessage}`;
                whatsappButtonHtml = `
                    <a 
                        href="${whatsappUrl}"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="story-whatsapp-btn"
                        data-story-whatsapp-url="${whatsappUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"
                    >
                        <i class="fab fa-whatsapp"></i> Contato
                    </a>
                `;
            }

            const captionHtml = story.caption ? `<p class="story-caption">${story.caption}</p>` : '';
            const authorName = story.author?.business_name || '';
            const isAuthor = auth.currentUser && auth.currentUser.id === story.author?.id;

            content.innerHTML = `
                <img src="${story.image_url}" alt="Story" onerror="this.src='data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'400\' height=\'800\' viewBox=\'0 0 400 800\'%3E%3Crect width=\'400\' height=\'800\' fill=\'%23333\'/%3E%3Ctext x=\'50%25\' y=\'50%25\' text-anchor=\'middle\' dy=\'.3em\' fill=\'%23aaa\' font-size=\'24\' font-family=\'Arial\'%3EImagem não disponível%3C/text%3E%3C/svg%3E'">
                <div class="story-info">
                    ${authorName ? `<span class="story-viewer-business-name">${authorName}</span>` : ''}
                    ${captionHtml}
                    ${whatsappButtonHtml}
                    ${isAuthor ? `
                        <button class="story-delete-btn" onclick="app.deleteStory('${story.id}')">
                            <i class="fas fa-trash"></i> Excluir
                        </button>
                    ` : ''}
                </div>
            `;

            const waBtn = content.querySelector('.story-whatsapp-btn');
            if (waBtn) {
                waBtn.addEventListener('click', function (e) {
                    e.preventDefault();
                    e.stopPropagation();
                    const url = this.getAttribute('data-story-whatsapp-url') || this.getAttribute('href');
                    if (url) {
                        const w = window.open(url, '_blank', 'noopener,noreferrer');
                        if (!w || w.closed) window.location.href = url;
                    }
                });
            }

            startProgress(STORY_DURATION);
            storyTimer = setTimeout(advance, STORY_DURATION);
        };

        const pauseStory = () => {
            if (isPaused) return;
            isPaused = true;
            const elapsed = Date.now() - storyStartTime;
            remainingTime = Math.max(STORY_DURATION - elapsed, 200);
            clearTimeout(storyTimer);
            freezeProgress();
            pauseIcon.classList.remove('hidden');
        };

        const resumeStory = () => {
            if (!isPaused) return;
            isPaused = false;
            storyStartTime = Date.now();
            storyTimer = setTimeout(advance, remainingTime);
            resumeProgress(remainingTime);
            pauseIcon.classList.add('hidden');
        };

        // Remove listener anterior para não acumular entre vitrines
        if (content._storyClickHandler) {
            content.removeEventListener('click', content._storyClickHandler);
        }
        // Clique no centro da tela alterna pausa/play
        const storyClickHandler = (e) => {
            if (e.target.closest('.story-whatsapp-btn, .story-delete-btn')) return;
            if (isPaused) resumeStory();
            else pauseStory();
        };
        content._storyClickHandler = storyClickHandler;
        content.addEventListener('click', storyClickHandler);

        // Botões de navegação (next/prev)
        const oldNext = document.getElementById('next-story');
        if (oldNext) oldNext.remove();
        const oldPrev = document.getElementById('prev-story');
        if (oldPrev) oldPrev.remove();

        if (stories.length > 1 || onNextGroup) {
            const nextButton = document.createElement('button');
            nextButton.id = 'next-story';
            nextButton.className = 'story-nav next';
            nextButton.innerHTML = '<i class="fas fa-chevron-right"></i>';
            nextButton.addEventListener('click', (e) => {
                e.stopPropagation();
                if (isPaused) resumeStory();
                if (currentIndex < stories.length - 1) {
                    currentIndex++;
                    startStory(currentIndex);
                } else if (onNextGroup) {
                    closeClean();
                    onNextGroup();
                } else {
                    closeClean();
                }
            });
            viewer.appendChild(nextButton);
        }

        if (stories.length > 1 || onPrevGroup) {
            const prevButton = document.createElement('button');
            prevButton.id = 'prev-story';
            prevButton.className = 'story-nav prev';
            prevButton.innerHTML = '<i class="fas fa-chevron-left"></i>';
            prevButton.addEventListener('click', (e) => {
                e.stopPropagation();
                if (isPaused) resumeStory();
                if (currentIndex > 0) {
                    currentIndex--;
                    startStory(currentIndex);
                } else if (onPrevGroup) {
                    closeClean();
                    onPrevGroup();
                }
            });
            viewer.appendChild(prevButton);
        }

        viewer.classList.remove('hidden');
        startStory(0);

        const newCloseBtn = document.getElementById('close-story');
        if (newCloseBtn) {
            newCloseBtn.onclick = () => closeClean();
        }
    },

    /**
     * Fecha o visualizador de stories
     */
    closeStoryViewer() {
        const viewer = this.elements.screens.story;
        viewer.classList.add('hidden');
        const next = document.getElementById('next-story');
        if (next) next.remove();
        const prev = document.getElementById('prev-story');
        if (prev) prev.remove();
        const pauseIcon = viewer.querySelector('.story-pause-icon');
        if (pauseIcon) pauseIcon.remove();
        const content = document.getElementById('story-content');
        if (content && content._storyClickHandler) {
            content.removeEventListener('click', content._storyClickHandler);
            content._storyClickHandler = null;
        }
    },

    /**
     * Renderiza feed de promoções
     */
    renderFeed(promotions, container = this.elements.feed) {
        if (!promotions || promotions.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <i class="fas fa-inbox"></i>
                    <p>Nenhuma promoção encontrada</p>
                </div>
            `;
            return;
        }

        const html = promotions.map(promo => this.createPromoCard(promo)).join('');
        container.innerHTML = html;
    },

    /**
     * Cria card de promoção - com botão WhatsApp e perfil clicável
     */
    createPromoCard(promo) {
        const isHot = promo.is_hot;
        const discount = promo.old_price ? 
            Math.round(((promo.old_price - promo.new_price) / promo.old_price) * 100) : 0;

        const avatarUrl = promo.author.avatar_url 
            ? promo.author.avatar_url 
            : 'data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'40\' height=\'40\' viewBox=\'0 0 40 40\'%3E%3Crect width=\'40\' height=\'40\' fill=\'%23333\'/%3E%3C/svg%3E';

        const placeholderImage = 'data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'400\' height=\'300\' viewBox=\'0 0 400 300\'%3E%3Crect width=\'400\' height=\'300\' fill=\'%23cccccc\'/%3E%3Ctext x=\'50%25\' y=\'50%25\' text-anchor=\'middle\' dy=\'.3em\' fill=\'%23999\' font-size=\'24\' font-family=\'Arial\'%3EImagem não disponível%3C/text%3E%3C/svg%3E';

        const isAuthor = auth.currentUser && auth.currentUser.id === promo.author.id;

        // Botão WhatsApp para a promoção
        const whatsappNumber = utils.normalizeWhatsAppNumber(promo.author?.phone || '');
        let whatsappLink = '';
        if (whatsappNumber) {
            const message = encodeURIComponent(`Olá! Vi sua promoção "${promo.title}" no PROMOCITY e me interessei. Ainda está disponível?`);
            whatsappLink = `https://wa.me/${whatsappNumber}?text=${message}`;
        }

        return `
            <article class="promo-card" data-id="${promo.id}">
                <div class="promo-header">
                    <div class="promo-author" onclick="app.loadProfileByAuthor('${promo.author.id}')" style="cursor: pointer;">
                        <img src="${avatarUrl}" 
                             alt="${promo.author.business_name || promo.author.name}" class="author-avatar"
                             onerror="this.src='data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'40\' height=\'40\' viewBox=\'0 0 40 40\'%3E%3Crect width=\'40\' height=\'40\' fill=\'%23333\'/%3E%3C/svg%3E'">
                        <div class="author-info">
                            <h4>${promo.author.business_name || promo.author.name}</h4>
                            <span>${utils.formatRelativeTime(promo.created_at)}</span>
                        </div>
                    </div>
                    ${isHot ? '<span class="promo-badge hot">HOT 🔥</span>' : '<span class="promo-badge new">NOVO</span>'}
                </div>
                
                <img src="${promo.image_url || placeholderImage}" 
                     alt="${promo.title}" 
                     class="promo-image" 
                     loading="lazy"
                     onerror="this.src='${placeholderImage}'">
                
                <div class="promo-content">
                    <h3 class="promo-title">${promo.title}</h3>
                    <p class="promo-description">${promo.description}</p>
                    
                    <div class="promo-prices">
                        ${promo.old_price ? `<span class="old-price">${utils.formatCurrency(promo.old_price)}</span>` : ''}
                        <span class="new-price">${utils.formatCurrency(promo.new_price)}</span>
                        ${discount > 0 ? `<span class="discount-badge">-${discount}%</span>` : ''}
                    </div>
                    
                    <div class="promo-actions">
                        <div class="action-group">
                            <button class="action-btn ${promo.isLiked ? 'active' : ''}" onclick="app.likePromo('${promo.id}')">
                                <i class="${promo.isLiked ? 'fas' : 'far'} fa-heart"></i>
                                <span>${promo.likes_count || 0}</span>
                            </button>
                            <button class="action-btn" onclick="app.openComments('${promo.id}')" title="Comentários">
                                <i class="far fa-comment"></i>
                                <span>${promo.comments_count ?? 0}</span>
                            </button>
                            <button class="action-btn" onclick="app.sharePromo('${promo.id}')">
                                <i class="fas fa-share-alt"></i>
                            </button>
                            ${whatsappLink ? `
                                <button class="action-btn action-btn-whatsapp" onclick="window.open('${whatsappLink}', '_blank')">
                                    <i class="fab fa-whatsapp"></i>
                                </button>
                            ` : ''}
                        </div>
                        <div style="display: flex; gap: var(--spacing-sm);">
                            ${isAuthor ? `
                                <button class="action-btn" onclick="app.editPromo('${promo.id}')" title="Editar">
                                    <i class="fas fa-edit"></i>
                                </button>
                                <button class="action-btn" onclick="app.confirmDeletePromo('${promo.id}')" title="Excluir">
                                    <i class="fas fa-trash-alt" style="color: var(--error);"></i>
                                </button>
                            ` : ''}
                            <button class="action-btn ${promo.isFavorited ? 'active' : ''}" onclick="app.toggleFavorite('${promo.id}')">
                                <i class="${promo.isFavorited ? 'fas' : 'far'} fa-bookmark"></i>
                            </button>
                        </div>
                        ${!isAuthor && auth.currentUser ? `
                            <button type="button" class="btn btn-delivery" onclick="app.openDeliveryRequest('${promo.id}')">
                                <i class="fas fa-motorcycle"></i> Pedir com entrega
                            </button>
                        ` : ''}
                    </div>
                </div>
            </article>
        `;
    },

    /**
     * Renderiza lista de comentários no modal
     */
    renderComments(comments) {
        const list = this.elements.commentsList;
        if (!list) return;

        if (!comments || comments.length === 0) {
            list.innerHTML = '<p class="comments-empty">Nenhum comentário ainda. Seja o primeiro!</p>';
            return;
        }

        const defaultAvatar = 'data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'36\' height=\'36\' viewBox=\'0 0 36 36\'%3E%3Crect width=\'36\' height=\'36\' fill=\'%23333\'/%3E%3C/svg%3E';
        list.innerHTML = comments.map(c => {
            const author = c.author || {};
            const name = author.business_name || author.name || 'Usuário';
            const avatar = author.avatar_url || defaultAvatar;
            return `
                <div class="comment-item" data-comment-id="${c.id}">
                    <img src="${avatar}" alt="${name}" class="comment-avatar" loading="lazy" onerror="this.src='${defaultAvatar}'">
                    <div class="comment-body">
                        <div class="comment-author">${name}</div>
                        <div class="comment-text">${(c.text || '').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>
                        <div class="comment-time">${utils.formatRelativeTime(c.created_at)}</div>
                    </div>
                </div>
            `;
        }).join('');
    },

    showCommentsModal(show = true) {
        const modal = this.elements.commentsModal;
        if (!modal) return;
        modal.classList.toggle('hidden', !show);
        if (show && this.elements.commentInput) this.elements.commentInput.value = '';
    },

    updateCommentCountOnCard(promoId, count) {
        const card = document.querySelector(`.promo-card[data-id="${promoId}"]`);
        if (!card) return;
        const btn = card.querySelector('.action-btn .fa-comment')?.closest('.action-btn');
        if (btn) {
            const span = btn.querySelector('span');
            if (span) span.textContent = count;
        }
    },

    /**
     * Renderiza perfil do usuário
     * AGORA DIFERENCIA: dono do perfil vs visitante
     */
    renderProfile(user) {
        
        if (!user) {
            console.error('❌ Erro: user é null ou undefined');
            this.elements.profile.innerHTML = '<div class="error-state">Erro: dados de usuário não encontrados</div>';
            return;
        }

        if (!user.profile) {
            console.error('❌ Erro: user.profile não existe');
            this.elements.profile.innerHTML = '<div class="error-state">Erro: perfil não encontrado</div>';
            return;
        }

        try {
            const profile = user.profile;
            const isMerchant = profile.user_type === 'merchant';
            
            // ===== NOVO: Verifica se é o dono do perfil =====
            const isOwner = auth.currentUser && auth.currentUser.id === user.id;

            const stats = isMerchant ? [
                { label: 'Promoções', value: profile.promotions_count || 0 },
                { label: 'Seguidores', value: profile.followers_count || 0 },
                { label: 'Curtidas', value: profile.total_likes || 0 }
            ] : [
                { label: 'Favoritos', value: profile.favorites?.length || 0 },
                { label: 'Seguindo', value: profile.following_count || 0 }
            ];

            const avatarUrl = profile.avatar_url 
                ? profile.avatar_url 
                : 'data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'120\' height=\'120\' viewBox=\'0 0 120 120\'%3E%3Crect width=\'120\' height=\'120\' fill=\'%23333\'/%3E%3C/svg%3E';

            const name = isMerchant ? (profile.business_name || profile.name) : profile.name;

            // Botão WhatsApp do perfil
            const whatsappNumber = utils.normalizeWhatsAppNumber(profile.phone || '');
            let whatsappLink = '';
            if (whatsappNumber) {
                const message = encodeURIComponent('Olá! Vi seu perfil no PROMOCITY e gostaria de mais informações.');
                whatsappLink = `https://wa.me/${whatsappNumber}?text=${message}`;
            }

            // Link da loja virtual
            const storeLink = profile.business_store_link;

            let html = `
                <div class="profile-header">
                    <img src="${avatarUrl}" alt="${name}" class="profile-avatar"
                         onerror="this.src='data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'120\' height=\'120\' viewBox=\'0 0 120 120\'%3E%3Crect width=\'120\' height=\'120\' fill=\'%23333\'/%3E%3C/svg%3E'">
                    <h2 class="profile-name">${name}</h2>
                    <span class="profile-type">
                        <i class="fas fa-${isMerchant ? 'store' : 'user'}"></i>
                        ${isMerchant ? 'Comerciante' : 'Consumidor'}
                    </span>
                    
                    <div class="profile-stats">
                        ${stats.map(stat => `
                            <div class="stat">
                                <span class="stat-value">${stat.value}</span>
                                <span class="stat-label">${stat.label}</span>
                            </div>
                        `).join('')}
                    </div>
                </div>

                <div class="profile-info">
                    <div class="info-item">
                        <i class="fas fa-user"></i>
                        <div class="info-content">
                            <span class="info-label">Nome</span>
                            <span class="info-value">${profile.name || ''}</span>
                        </div>
                    </div>
                    
                    <div class="info-item">
                        <i class="fas fa-envelope"></i>
                        <div class="info-content">
                            <span class="info-label">Email</span>
                            <span class="info-value">${profile.email || ''}</span>
                        </div>
                    </div>
                    
                    <div class="info-item">
                        <i class="fas fa-phone"></i>
                        <div class="info-content">
                            <span class="info-label">WhatsApp</span>
                            <span class="info-value">${profile.phone || ''}</span>
                        </div>
                    </div>

                    ${isMerchant ? `
                        <div class="info-item">
                            <i class="fas fa-map-marker-alt"></i>
                            <div class="info-content">
                                <span class="info-label">Endereço</span>
                                <span class="info-value">${profile.business_address || 'Não informado'}</span>
                            </div>
                        </div>
                        <div class="info-item">
                            <i class="fas fa-tag"></i>
                            <div class="info-content">
                                <span class="info-label">Categoria</span>
                                <span class="info-value">${profile.business_category || 'Não informada'}</span>
                            </div>
                        </div>
                        ${storeLink ? `
                            <div class="info-item">
                                <i class="fas fa-store"></i>
                                <div class="info-content">
                                    <span class="info-label">Loja Virtual</span>
                                    <a href="${storeLink}" target="_blank" class="info-value store-link">${storeLink}</a>
                                </div>
                            </div>
                        ` : ''}
                    ` : ''}
                </div>

                ${whatsappLink ? `
                    <a href="${whatsappLink}" target="_blank" class="btn btn-primary btn-block profile-whatsapp-cta">
                        <i class="fab fa-whatsapp"></i> Conversar no WhatsApp
                    </a>
                ` : ''}
            `;

            // ===== MENU DO PERFIL (dono): lista em estilo app profissional =====
            if (isOwner) {
                html += `<div class="profile-menu">`;

                // Grupo: Conta
                html += `
                    <div class="profile-menu-group">
                        <div class="profile-menu-group-title">Conta</div>
                        <button type="button" class="profile-menu-item" onclick="app.editProfile()">
                            <span class="profile-menu-item-icon"><i class="fas fa-edit"></i></span>
                            <span class="profile-menu-item-label">Editar perfil</span>
                            <i class="fas fa-chevron-right profile-menu-item-arrow"></i>
                        </button>
                `;

                // Grupo: Negócio (comerciante)
                if (isMerchant) {
                    html += `
                        <div class="profile-menu-group-title">Negócio</div>
                        <button type="button" class="profile-menu-item" onclick="app.navigateToPublish()">
                            <span class="profile-menu-item-icon"><i class="fas fa-plus-circle"></i></span>
                            <span class="profile-menu-item-label">Publicar promoção</span>
                            <i class="fas fa-chevron-right profile-menu-item-arrow"></i>
                        </button>
                        <button type="button" class="profile-menu-item" onclick="app.openMerchantOrders()">
                            <span class="profile-menu-item-icon"><i class="fas fa-shopping-bag"></i></span>
                            <span class="profile-menu-item-label">Pedidos de entrega</span>
                            <i class="fas fa-chevron-right profile-menu-item-arrow"></i>
                        </button>
                        <button type="button" class="profile-menu-item profile-menu-item-secondary" onclick="app.downgradeToConsumer()">
                            <span class="profile-menu-item-icon"><i class="fas fa-user"></i></span>
                            <span class="profile-menu-item-label">Ser apenas consumidor</span>
                            <i class="fas fa-chevron-right profile-menu-item-arrow"></i>
                        </button>
                    `;
                }

                // Grupo: Consumidor (anunciar negócio)
                if (!isMerchant) {
                    html += `
                        <div class="profile-menu-group-title">Negócio</div>
                        <button type="button" class="profile-menu-item profile-menu-item-accent" onclick="app.upgradeToMerchant()">
                            <span class="profile-menu-item-icon"><i class="fas fa-store"></i></span>
                            <span class="profile-menu-item-label">Anunciar meu negócio</span>
                            <i class="fas fa-chevron-right profile-menu-item-arrow"></i>
                        </button>
                    `;
                }

                // Grupo: Entregas (motoboy ou opção de ser motoboy)
                const isMotoboy = profile.is_motoboy === true;
                if (isMotoboy) {
                    const vehicleLabel = { moto: 'Moto', bike: 'Bike', carro: 'Carro' }[profile.motoboy_vehicle] || 'Motoboy';
                    const available = profile.motoboy_available === true;
                    html += `
                        <div class="profile-menu-group-title">Entregas</div>
                        <div class="profile-motoboy-inline">
                            <span class="profile-motoboy-badge"><i class="fas fa-motorcycle"></i> ${vehicleLabel}</span>
                            <label class="checkbox-label">
                                <input type="checkbox" id="profile-motoboy-available" ${available ? 'checked' : ''} onchange="app.toggleMotoboyAvailable(this.checked)">
                                <span class="checkmark"></span> Disponível para entregas
                            </label>
                        </div>
                        <button type="button" class="profile-menu-item" onclick="app.openMotoboyDashboard()">
                            <span class="profile-menu-item-icon"><i class="fas fa-box"></i></span>
                            <span class="profile-menu-item-label">Ver entregas</span>
                            <i class="fas fa-chevron-right profile-menu-item-arrow"></i>
                        </button>
                        <button type="button" class="profile-menu-item profile-menu-item-secondary" onclick="app.deactivateMotoboy()">
                            <span class="profile-menu-item-icon"><i class="fas fa-user"></i></span>
                            <span class="profile-menu-item-label">Parar de ser motoboy</span>
                            <i class="fas fa-chevron-right profile-menu-item-arrow"></i>
                        </button>
                    `;
                } else if (isOwner && !isMerchant) {
                    html += `
                        <div class="profile-menu-group-title">Entregas</div>
                        <button type="button" class="profile-menu-item" onclick="app.openMyDeliveries()">
                            <span class="profile-menu-item-icon"><i class="fas fa-shopping-bag"></i></span>
                            <span class="profile-menu-item-label">Meus pedidos com entrega</span>
                            <i class="fas fa-chevron-right profile-menu-item-arrow"></i>
                        </button>
                        <button type="button" class="profile-menu-item profile-menu-item-accent" onclick="app.openMotoboyVehicleModal()">
                            <span class="profile-menu-item-icon"><i class="fas fa-motorcycle"></i></span>
                            <span class="profile-menu-item-label">Quero ser motoboy</span>
                            <i class="fas fa-chevron-right profile-menu-item-arrow"></i>
                        </button>
                    `;
                }

                // Sair da conta (grupo Conta, item de destaque)
                html += `
                        <div class="profile-menu-group-title">Sessão</div>
                        <button type="button" class="profile-menu-item profile-menu-item-danger" onclick="app.logout()">
                            <span class="profile-menu-item-icon"><i class="fas fa-sign-out-alt"></i></span>
                            <span class="profile-menu-item-label">Sair da conta</span>
                            <i class="fas fa-chevron-right profile-menu-item-arrow"></i>
                        </button>
                    </div>
                </div>
                `;
            } else {
                // ===== VISITANTE: não vê nenhum botão de ação, só uma mensagem sutil =====
                html += `
                    <div style="text-align: center; margin-top: 20px; padding: 15px; background: #f5f5f5; border-radius: 10px; color: #666;">
                        <i class="fas fa-eye"></i> Você está visualizando o perfil de ${name}
                    </div>
                `;
            }

            this.elements.profile.innerHTML = html;

        } catch (error) {
            console.error('❌ Erro em renderProfile:', error);
            this.elements.profile.innerHTML = `<div class="error-state">Erro ao renderizar perfil: ${error.message}</div>`;
        }
    },

    /**
     * Renderiza a tela de edição de perfil
     * AGORA COM SUPORTE A LATITUDE/LONGITUDE
     */
    renderEditProfile(user) {
        if (!user || !user.profile) return;

        const profile = user.profile;
        const isMerchant = profile.user_type === 'merchant';

        const avatarPreview = document.getElementById('edit-avatar-preview');
        if (avatarPreview) {
            avatarPreview.src = profile.avatar_url || 'data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'120\' height=\'120\' viewBox=\'0 0 120 120\'%3E%3Crect width=\'120\' height=\'120\' fill=\'%23333\'/%3E%3C/svg%3E';
        }

        document.getElementById('edit-name').value = profile.name || '';
        document.getElementById('edit-email').value = profile.email || '';
        document.getElementById('edit-phone').value = profile.phone || '';

        const merchantFields = document.getElementById('edit-merchant-fields');
        if (isMerchant) {
            merchantFields.classList.remove('hidden');
            
            document.getElementById('edit-business-name').value = profile.business_name || '';
            document.getElementById('edit-business-address').value = profile.business_address || '';
            document.getElementById('edit-business-category').value = profile.business_category || '';
            document.getElementById('edit-business-store-link').value = profile.business_store_link || '';
            
            // ========== NOVO: Campos hidden para latitude/longitude ==========
            // Verifica se já existem, se não, cria e insere no formulário
            let latField = document.getElementById('edit-business-latitude');
            let lngField = document.getElementById('edit-business-longitude');
            
            if (!latField) {
                latField = document.createElement('input');
                latField.type = 'hidden';
                latField.id = 'edit-business-latitude';
                latField.name = 'latitude';
                document.getElementById('edit-profile-form').appendChild(latField);
            }
            if (!lngField) {
                lngField = document.createElement('input');
                lngField.type = 'hidden';
                lngField.id = 'edit-business-longitude';
                lngField.name = 'longitude';
                document.getElementById('edit-profile-form').appendChild(lngField);
            }
            
            // Preenche com os valores atuais (se houver)
            latField.value = profile.latitude || '';
            lngField.value = profile.longitude || '';
            // =================================================================
            
        } else {
            merchantFields.classList.add('hidden');
        }
    },

    /**
     * Renderiza visualizador de story
     */
    renderStoryViewer(story) {
        this.renderStorySequence([story]);
    },

    /**
     * Atualiza contador de curtidas na UI
     */
    updateLikeCount(promoId, count, isLiked) {
        const card = document.querySelector(`[data-id="${promoId}"]`);
        if (!card) return;

        const btn = card.querySelector('.action-group .action-btn:first-child');
        if (!btn) return;
        const icon = btn.querySelector('i');
        const span = btn.querySelector('span');

        btn.classList.toggle('active', isLiked);
        icon.className = isLiked ? 'fas fa-heart' : 'far fa-heart';
        span.textContent = count;
    },

    /**
     * Atualiza estado de favorito na UI
     */
    updateFavoriteState(promoId, isFavorited) {
        const card = document.querySelector(`[data-id="${promoId}"]`);
        if (!card) return;

        const btns = card.querySelectorAll('.action-group + div .action-btn');
        const btn = btns.length ? btns[btns.length - 1] : null;
        if (!btn) return;
        const icon = btn.querySelector('i');
        if (!icon) return;

        btn.classList.toggle('active', isFavorited);
        icon.className = isFavorited ? 'fas fa-bookmark' : 'far fa-bookmark';
    },

    // ==================== FUNÇÕES PARA O MAPA ====================

    /**
     * Renderiza a lista de promoções no mapa
     */
    renderMapPromoList(promotions) {
        const container = this.elements.mapList;
        if (!container) return;

        if (!promotions || promotions.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <i class="fas fa-map-marked-alt"></i>
                    <p>Nenhuma promoção com localização encontrada</p>
                </div>
            `;
            return;
        }

        let html = '<h3>Promoções próximas</h3>';
        
        promotions.forEach(promo => {
            const imageUrl = promo.image_url || '';
            const storeName = promo.author?.business_name || promo.author?.name || 'Comerciante';
            const price = utils.formatCurrency(promo.new_price);
            
            html += `
                <div class="map-promo-item" data-promo-id="${promo.id}" onclick="app.openPromoFromMap('${promo.id}')">
                    <img src="${imageUrl}" 
                         alt="${promo.title}" 
                         class="map-promo-image" 
                         onerror="this.src='data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'70\' height=\'70\' viewBox=\'0 0 70 70\'%3E%3Crect width=\'70\' height=\'70\' fill=\'%23cccccc\'/%3E%3Ctext x=\'35\' y=\'35\' text-anchor=\'middle\' dy=\'.3em\' fill=\'%23999\' font-size=\'12\' font-family=\'Arial\'%3E📷%3C/text%3E%3C/svg%3E'">
                    <div class="map-promo-info">
                        <h4>${promo.title}</h4>
                        <div class="map-promo-store">${storeName}</div>
                        <div class="map-promo-price">${price}</div>
                    </div>
                </div>
            `;
        });

        container.innerHTML = html;
    },

    // ==================== ENTREGAS ====================

    renderDeliveryRequestScreen(promo, merchant) {
        const summaryEl = document.getElementById('delivery-request-promo-summary');
        const feeEl = document.getElementById('delivery-fee-summary');
        if (!summaryEl || !feeEl) return;

        // Limpa campos do pedido anterior
        const addressInput = document.getElementById('delivery-address');
        const notesInput = document.getElementById('delivery-notes');
        const changeForInput = document.getElementById('delivery-change-for');
        const trocoGroup = document.getElementById('troco-group');
        if (addressInput) addressInput.value = '';
        if (notesInput) notesInput.value = '';
        if (changeForInput) changeForInput.value = '';
        if (trocoGroup) trocoGroup.classList.add('hidden');
        document.querySelectorAll('input[name="payment_method"]').forEach(r => r.checked = false);

        const price = utils.formatCurrency(promo.new_price);
        summaryEl.innerHTML = `
            <div class="delivery-promo-summary">
                <img src="${promo.image_url || ''}" alt="${promo.title}" onerror="this.style.display='none'">
                <div>
                    <strong>${promo.title}</strong>
                    <p>${price}</p>
                </div>
            </div>
        `;
        feeEl.innerHTML = '<p class="delivery-fee-note">Preencha o endereço para ver a taxa de entrega.</p>';
        const phoneInput = document.getElementById('delivery-client-phone');
        const nameInput = document.getElementById('delivery-client-name');
        if (auth.currentUser && auth.currentUser.profile) {
            if (nameInput) nameInput.value = auth.currentUser.profile.name || '';
            if (phoneInput) phoneInput.value = auth.currentUser.profile.phone || '';
        }
    },

    renderMerchantOtherPromos(promos, currentItems) {
        const section = document.getElementById('merchant-other-promos-section');
        const el = document.getElementById('merchant-other-promos-list');
        if (!section || !el) return;
        if (!promos || promos.length === 0) {
            section.classList.add('hidden');
            return;
        }
        section.classList.remove('hidden');
        // IDs já adicionados (exceto item principal)
        const addedIds = new Set(currentItems.filter(i => !i.isMain).map(i => String(i.promoId)));
        el.innerHTML = promos.map(p => {
            const inCart = addedIds.has(String(p.id));
            const qty = currentItems.find(i => String(i.promoId) === String(p.id))?.qty || 0;
            const promoJson = JSON.stringify(p).replace(/"/g, '&quot;');
            const imgHtml = p.image_url
                ? `<img src="${p.image_url}" alt="${utils.sanitizeInput(p.title)}" onerror="this.style.display='none'">`
                : `<div class="other-promo-no-img"><i class="fas fa-tag"></i></div>`;
            const addControl = inCart
                ? `<div class="other-promo-qty-ctrl">
                       <button type="button" class="other-qty-btn minus" onclick="event.stopPropagation(); app.removeOneExtraDeliveryItem('${p.id}')">
                           <i class="fas fa-minus"></i>
                       </button>
                       <span class="other-promo-qty-val">${qty}</span>
                       <button type="button" class="other-qty-btn plus" onclick="event.stopPropagation(); app.addExtraDeliveryItem(${promoJson})">
                           <i class="fas fa-plus"></i>
                       </button>
                   </div>`
                : `<span class="other-promo-plus"><i class="fas fa-plus"></i></span>`;
            return `
                <div class="other-promo-card ${inCart ? 'in-cart' : ''}" onclick="app.addExtraDeliveryItem(${promoJson})">
                    <div class="other-promo-img">${imgHtml}</div>
                    <div class="other-promo-info">
                        <span class="other-promo-name">${utils.sanitizeInput(p.title)}</span>
                        <span class="other-promo-price">${utils.formatCurrency(parseFloat(p.new_price))}</span>
                    </div>
                    <div class="other-promo-add">${addControl}</div>
                </div>
            `;
        }).join('');
    },

    renderOrderItemsList(items, onRemove) {
        const el = document.getElementById('order-items-list');
        if (!el) return;
        el.innerHTML = items.map((item, idx) => {
            const lineTotal = utils.formatCurrency(item.qty * item.unitPrice);
            const qtyControls = item.isMain
                ? `<div class="item-qty-ctrl">
                       <button type="button" class="qty-btn" onclick="app.updateMainItemQty(${item.qty - 1})"><i class="fas fa-minus"></i></button>
                       <span class="qty-val">${item.qty}</span>
                       <button type="button" class="qty-btn" onclick="app.updateMainItemQty(${item.qty + 1})"><i class="fas fa-plus"></i></button>
                   </div>`
                : `<button type="button" class="item-remove-btn" onclick="app.removeDeliveryItem(${idx})"><i class="fas fa-trash"></i></button>`;
            return `
                <div class="order-item-row ${item.isMain ? 'main-item' : ''}">
                    <div class="order-item-info">
                        <span class="order-item-name">${utils.sanitizeInput(item.name)}</span>
                        <span class="order-item-price">${utils.formatCurrency(item.unitPrice)} un. · <strong>${lineTotal}</strong></span>
                    </div>
                    ${qtyControls}
                </div>
            `;
        }).join('');
    },

    updateDeliveryFeeSummary(promoTotal, deliveryFee, total, km) {
        const feeEl = document.getElementById('delivery-fee-summary');
        if (!feeEl) return;
        const distLabel = (km != null && km > 0)
            ? `<span class="delivery-distance-label">${km.toFixed(1)} km</span>`
            : '';
        feeEl.innerHTML = `
            <div class="delivery-fee-line"><span>Produto</span><span>${utils.formatCurrency(promoTotal)}</span></div>
            <div class="delivery-fee-line"><span>Taxa de entrega ${distLabel}</span><span>${utils.formatCurrency(deliveryFee)}</span></div>
            <div class="delivery-fee-line total"><span>Total</span><span>${utils.formatCurrency(total)}</span></div>
        `;
    },

    // ==================== NOTIFICAÇÕES ====================

    updateNotificationsBadge(unreadCount) {
        if (!this.elements.notificationsBadge) return;
        const count = Number(unreadCount || 0);
        this.elements.notificationsBadge.textContent = String(count);
        this.elements.notificationsBadge.classList.toggle('hidden', count <= 0);
    },

    openNotificationsModal() {
        document.getElementById('notifications-modal')?.classList.remove('hidden');
    },

    closeNotificationsModal() {
        document.getElementById('notifications-modal')?.classList.add('hidden');
    },

    /** Remove o destaque azul (não lida) do item da notificação no DOM. */
    markNotificationAsReadInList(notificationId) {
        const item = document.querySelector(`.notification-item[data-notification-id="${notificationId}"]`);
        if (!item) return;
        item.classList.remove('unread');
        const statusSpan = item.querySelector('.notification-read-status');
        if (statusSpan) statusSpan.textContent = 'Lida';
    },

    renderNotifications(list) {
        const el = document.getElementById('notifications-list');
        if (!el) return;
        if (!list || list.length === 0) {
            el.innerHTML = '<div class="empty-state"><i class="fas fa-bell"></i><p>Nenhuma notificação</p></div>';
            return;
        }
        el.innerHTML = list.map(n => {
            const created = n.created_at ? utils.formatDate(n.created_at) : '';
            const unreadClass = n.is_read ? '' : 'unread';
            const actionUrl = n.action_url || '';
            const escapedUrl = actionUrl.replace(/'/g, "\\'").replace(/"/g, '&quot;');
            const action = actionUrl ? `
                <div class="notification-action">
                    <button type="button" class="btn btn-primary" onclick="event.stopPropagation(); app.openNotificationAction('${n.id}', '${escapedUrl}')">
                        ${utils.sanitizeInput(n.action_label || 'Abrir')}
                    </button>
                </div>
            ` : '';
            return `
                <div class="notification-item ${unreadClass}" data-notification-id="${n.id}" onclick="app.openNotificationAction('${n.id}', '${escapedUrl}')">
                    <div class="notification-title">${utils.sanitizeInput(n.title || '')}</div>
                    <div class="notification-message">${utils.sanitizeInput(n.message || '')}</div>
                    <div class="notification-meta">
                        <span>${created}</span>
                        <span class="notification-read-status">${n.is_read ? 'Lida' : 'Não lida'}</span>
                    </div>
                    ${action}
                </div>
            `;
        }).join('');
    },

    renderMotoboyAvailable(list) {
        const el = document.getElementById('motoboy-available-list');
        if (!el) return;
        if (!list || list.length === 0) {
            el.innerHTML = '<div class="empty-state"><i class="fas fa-inbox"></i><p>Nenhuma entrega disponível</p></div>';
            return;
        }
        el.innerHTML = list.map(d => {
            const merchant = d.merchant || {};
            const pickupLat = d.pickup_lat;
            const pickupLng = d.pickup_lng;
            const deliveryLat = d.delivery_lat;
            const deliveryLng = d.delivery_lng;
            const km = (pickupLat && pickupLng && deliveryLat && deliveryLng)
                ? utils.getDistanceKm(pickupLat, pickupLng, deliveryLat, deliveryLng)
                : null;
            const distHtml = km != null
                ? `<p><i class="fas fa-road"></i> Distância estimada: <strong>${km.toFixed(1)} km</strong></p>`
                : '';
            return `
                <div class="delivery-card available" data-delivery-id="${d.id}">
                    <h4>${d.promotion?.title || 'Promoção'}</h4>
                    <p><i class="fas fa-store"></i> ${merchant.business_name || merchant.name || ''}</p>
                    <p><i class="fas fa-map-marker-alt"></i> Retirada: ${(d.pickup_address || '-')}</p>
                    <p><i class="fas fa-map-pin"></i> Entrega: ${(d.delivery_address || '-')}</p>
                    ${distHtml}
                    <p class="delivery-fee"><i class="fas fa-tag"></i> Taxa de entrega: <strong>${utils.formatCurrency(parseFloat(d.delivery_fee || 0))}</strong></p>
                    <button type="button" class="btn btn-primary btn-block" onclick="app.acceptDeliveryAsMotoboy('${d.id}')">
                        <i class="fas fa-motorcycle"></i> Aceitar entrega
                    </button>
                </div>
            `;
        }).join('');
    },

    renderMotoboyInProgress(list) {
        const el = document.getElementById('motoboy-in-progress-list');
        if (!el) return;
        if (!list || list.length === 0) {
            el.innerHTML = '<div class="empty-state"><i class="fas fa-box-open"></i><p>Nenhuma entrega em andamento</p></div>';
            return;
        }
        el.innerHTML = list.map(d => {
            const statusLabel = { waiting_motoboy: 'Aceita', picked_up: 'Pegou', in_delivery: 'A caminho' }[d.status] || d.status;
            return `
                <div class="delivery-card in-progress" data-delivery-id="${d.id}">
                    <h4>${d.promotion?.title || 'Promoção'}</h4>
                    <p><strong>Status:</strong> ${statusLabel}</p>
                    <p>${(d.delivery_address || '').slice(0, 50)}...</p>
                    <button type="button" class="btn btn-primary btn-block" onclick="app.openDeliveryDetail('${d.id}')">Ver detalhes</button>
                </div>
            `;
        }).join('');
    },

    renderMotoboyHistory(list) {
        const el = document.getElementById('motoboy-history-list');
        if (!el) return;
        if (!list || list.length === 0) {
            el.innerHTML = '<div class="empty-state"><i class="fas fa-history"></i><p>Nenhuma entrega realizada</p></div>';
            return;
        }
        el.innerHTML = list.map(d => {
            return `
                <div class="delivery-card history">
                    <h4>${d.promotion?.title || 'Promoção'}</h4>
                    <p>${utils.formatRelativeTime(d.updated_at)} · ${utils.formatCurrency(parseFloat(d.delivery_fee))}</p>
                </div>
            `;
        }).join('');
    },

    renderMyDeliveries(list) {
        const el = document.getElementById('my-deliveries-list');
        if (!el) return;
        if (!list || list.length === 0) {
            el.innerHTML = '<div class="empty-state"><i class="fas fa-box"></i><p>Nenhum pedido com entrega</p></div>';
            return;
        }
        const statusLabels = {
            pending_merchant: 'Aguardando comerciante',
            accepted_merchant: 'Aguardando motoboy',
            rejected_merchant: 'Recusado',
            picked_up: 'Motoboy pegou',
            in_delivery: 'A caminho',
            delivered: 'Entregue',
            cancelled: 'Cancelado'
        };
        el.innerHTML = list.map(d => {
            const status = statusLabels[d.status] || d.status;
            const canTrack = ['picked_up', 'in_delivery'].includes(d.status);
            return `
                <div class="merchant-order-card" data-delivery-id="${d.id}">
                    <div class="merchant-order-header">
                        <strong>${d.promotion?.title || 'Promoção'}</strong>
                        <span class="order-status ${d.status}">${status}</span>
                    </div>
                    <p>${d.merchant?.business_name || d.merchant?.name || 'Comerciante'}</p>
                    <p>Total: ${utils.formatCurrency(parseFloat(d.total))}</p>
                    ${canTrack ? `<button type="button" class="btn btn-primary btn-block" onclick="app.openDeliveryTracking('${d.id}')">Acompanhar entrega</button>` : ''}
                </div>
            `;
        }).join('');
    },

    renderMerchantOrders(list) {
        const el = document.getElementById('merchant-orders-list');
        if (!el) return;
        if (!list || list.length === 0) {
            el.innerHTML = '<div class="empty-state"><i class="fas fa-shopping-bag"></i><p>Nenhum pedido de entrega</p></div>';
            return;
        }
        const statusLabels = {
            pending_merchant: 'Aguardando sua resposta',
            accepted_merchant: 'Aguardando motoboy',
            rejected_merchant: 'Recusado',
            picked_up: 'Motoboy pegou',
            in_delivery: 'A caminho',
            delivered: 'Entregue',
            cancelled: 'Cancelado'
        };
        const paymentLabels = { dinheiro: 'Dinheiro', cartao: 'Cartão', pix: 'Pix' };
        const paymentIcons  = { dinheiro: 'fa-money-bill-wave', cartao: 'fa-credit-card', pix: 'fa-qrcode' };

        el.innerHTML = list.map(d => {
            const status = statusLabels[d.status] || d.status;
            const canRespond = d.status === 'pending_merchant';

            // Tenta ler payment_method da coluna; se null, extrai do campo notes (fallback)
            let pmKey = d.payment_method || null;
            let changeFor = d.change_for ? parseFloat(d.change_for) : null;
            let notesClean = d.notes || '';
            if (!pmKey && notesClean) {
                const match = notesClean.match(/^\[Pagamento:\s*(Dinheiro|Cartão|Pix)(?:\s*\(troco p\/ R\$([\d.]+)\))?\]\s*/i);
                if (match) {
                    const labelMap = { 'dinheiro': 'dinheiro', 'cartão': 'cartao', 'pix': 'pix' };
                    pmKey = labelMap[match[1].toLowerCase()] || null;
                    if (match[2]) changeFor = parseFloat(match[2]);
                    notesClean = notesClean.replace(match[0], '').trim();
                }
            }

            const pmLabel = pmKey ? (paymentLabels[pmKey] || pmKey) : null;
            const pmIcon  = pmKey ? (paymentIcons[pmKey]  || 'fa-wallet') : null;
            const trocoHtml = (pmKey === 'dinheiro' && changeFor)
                ? `<span class="troco-info"> · Troco para ${utils.formatCurrency(changeFor)}</span>`
                : '';
            const paymentHtml = pmLabel
                ? `<p><span class="payment-method-badge ${pmKey}"><i class="fas ${pmIcon}"></i> ${pmLabel}</span>${trocoHtml}</p>`
                : `<p><span class="payment-method-badge" style="background:#f3f4f6;color:#6b7280;border-color:#e5e7eb"><i class="fas fa-wallet"></i> Pagamento não informado</span></p>`;

            // WhatsApp do cliente
            const clientPhone = (d.client?.phone || d.client_phone || '').replace(/\D/g, '');
            const clientName  = d.client?.name || d.client_name || 'Cliente';
            const promoTitle  = d.promotion?.title || 'promoção';
            const waText = encodeURIComponent(
                `Olá ${clientName}! Vi seu pedido de "${promoTitle}" no PROMOCITY. Podemos combinar os detalhes da entrega?`
            );
            const waHtml = clientPhone
                ? `<a href="https://wa.me/55${clientPhone}?text=${waText}" target="_blank" class="btn btn-whatsapp btn-block">
                       <i class="fab fa-whatsapp"></i> Falar com o cliente
                   </a>`
                : '';

            // Observações limpas (sem o prefixo de pagamento)
            const notesHtml = notesClean
                ? `<p class="order-notes"><i class="fas fa-comment-dots"></i> ${notesClean}</p>`
                : '';

            return `
                <div class="merchant-order-card" data-delivery-id="${d.id}">
                    <div class="merchant-order-header">
                        <strong>${promoTitle}</strong>
                        <span class="order-status ${d.status}">${status}</span>
                    </div>
                    <p><i class="fas fa-user"></i> <strong>${clientName}</strong> · ${clientPhone ? `(${d.client?.phone || d.client_phone})` : 'sem telefone'}</p>
                    <p><i class="fas fa-map-pin"></i> ${d.delivery_address || '-'}</p>
                    <p><i class="fas fa-tag"></i> Total: <strong>${utils.formatCurrency(parseFloat(d.total))}</strong></p>
                    ${paymentHtml}
                    ${notesHtml}
                    ${waHtml}
                    ${canRespond ? `
                        <div class="merchant-order-actions">
                            <button type="button" class="btn btn-primary" onclick="app.merchantAcceptDelivery('${d.id}')">Aceitar</button>
                            <button type="button" class="btn btn-secondary" onclick="app.merchantRejectDelivery('${d.id}')">Recusar</button>
                        </div>
                    ` : ''}
                    ${['picked_up', 'in_delivery'].includes(d.status) ? `
                        <button type="button" class="btn btn-secondary btn-block" onclick="app.openDeliveryTracking('${d.id}')">Acompanhar entrega</button>
                    ` : ''}
                </div>
            `;
        }).join('');
    },

    renderDeliveryTracking(delivery, locations) {
        const statusEl = document.getElementById('delivery-tracking-status');
        const detailsEl = document.getElementById('delivery-tracking-details');
        if (!statusEl || !detailsEl) return;
        const statusLabels = { picked_up: 'Pegou o pedido', in_delivery: 'A caminho', delivered: 'Entregue' };
        statusEl.innerHTML = `<p class="tracking-status">${statusLabels[delivery.status] || delivery.status}</p>`;
        detailsEl.innerHTML = `
            <p><strong>Retirada:</strong> ${delivery.pickup_address || '-'}</p>
            <p><strong>Entrega:</strong> ${delivery.delivery_address || '-'}</p>
        `;
    },

    renderDeliveryDetail(delivery) {
        const contentEl = document.getElementById('delivery-detail-content');
        const actionsEl = document.getElementById('delivery-detail-actions');
        if (!contentEl || !actionsEl) return;
        const promo = delivery.promotion || {};
        const client = delivery.client || {};
        const merchant = delivery.merchant || {};
        const paymentLabels = { dinheiro: 'Dinheiro', cartao: 'Cartão na entrega', pix: 'Pix na entrega' };
        const paymentIcons  = { dinheiro: 'fa-money-bill-wave', cartao: 'fa-credit-card', pix: 'fa-qrcode' };
        const pmKey = delivery.payment_method || null;
        const pmLabel = pmKey ? (paymentLabels[pmKey] || pmKey) : 'Não informado';
        const pmIcon  = pmKey ? (paymentIcons[pmKey]  || 'fa-wallet') : 'fa-wallet';
        const trocoHtml = (pmKey === 'dinheiro' && delivery.change_for)
            ? `<br><small class="troco-info">Troco para ${utils.formatCurrency(parseFloat(delivery.change_for))}</small>`
            : '';
        contentEl.innerHTML = `
            <div class="delivery-detail-card">
                <h4>${promo.title || 'Promoção'}</h4>
                <p><i class="fas fa-store"></i> Retirar em: ${merchant.business_address || delivery.pickup_address || '-'}</p>
                <p><i class="fas fa-map-pin"></i> Entregar em: ${delivery.delivery_address || '-'}</p>
                <p><i class="fas fa-user"></i> ${client.name || ''} · ${client.phone || ''}</p>
                <p><i class="fas ${pmIcon}"></i> Pagamento: <span class="payment-method-badge ${pmKey || ''}">${pmLabel}</span>${trocoHtml}</p>
            </div>
        `;
        const nextStatus = { waiting_motoboy: 'picked_up', picked_up: 'in_delivery', in_delivery: 'delivered' }[delivery.status];
        let actionsHtml = '';
        if (delivery.status === 'waiting_motoboy') {
            actionsHtml += '<button type="button" class="btn btn-primary btn-block" onclick="app.updateDeliveryStatusAndRefresh(\'picked_up\')"><i class="fas fa-box"></i> Sai para entrega</button>';
        }
        if (delivery.status === 'picked_up') {
            actionsHtml += '<button type="button" class="btn btn-primary btn-block" onclick="app.updateDeliveryStatusAndRefresh(\'in_delivery\')"><i class="fas fa-motorcycle"></i> A caminho do cliente</button>';
        }
        if (delivery.status === 'in_delivery') {
            actionsHtml += '<button type="button" class="btn btn-primary btn-block" onclick="app.updateDeliveryStatusAndRefresh(\'delivered\')"><i class="fas fa-check"></i> Marcar como entregue</button>';
        }
        if (['picked_up', 'in_delivery'].includes(delivery.status)) {
            actionsHtml += '<button type="button" class="btn btn-secondary btn-block" id="btn-share-location"><i class="fas fa-location-crosshairs"></i> Compartilhar localização</button>';
        }
        actionsEl.innerHTML = actionsHtml;
    }
};

// Exportação global
window.ui = ui;