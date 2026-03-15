/**
 * OPERAÇÕES DE BANCO DE DADOS - PROMOCITY
 * Todas as operações CRUD utilizando Supabase
 * VERSÃO CORRIGIDA - Com sistema de likes, horário do servidor e coordenadas para mapa
 */

const db = {
    // ==================== USUÁRIOS ====================
    
    /**
     * Cria perfil de usuário na tabela 'users' após registro no Auth
     */
    async createUserProfile(userId, userData) {
        const { data, error } = await supabaseClient
            .from('users')
            .insert([{
                id: userId,
                name: userData.name,
                email: userData.email,
                phone: userData.phone,
                user_type: userData.userType,
                avatar_url: null,
                favorites: [],
                created_at: new Date().toISOString(),
                // Campos específicos para comerciante
                business_name: userData.businessName || null,
                business_address: userData.businessAddress || null,
                business_category: userData.businessCategory || null,
                business_description: null,
                business_hours: null,
                business_store_link: userData.businessStoreLink || null,
                // NOVOS: Coordenadas para o mapa
                latitude: userData.latitude ? parseFloat(userData.latitude) : null,
                longitude: userData.longitude ? parseFloat(userData.longitude) : null
            }])
            .select()
            .single();
            
        if (error) throw error;
        return data;
    },

    /**
     * Busca perfil do usuário logado
     */
    async getCurrentUser() {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) return null;
        
        const { data, error } = await supabaseClient
            .from('users')
            .select('*')
            .eq('id', user.id)
            .single();
            
        if (error) throw error;
        
        // Calcular estatísticas do perfil
        const profile = { ...data };
        
        // Se for comerciante, conta promoções e total de curtidas
        if (profile.user_type === 'merchant') {
            const { count: promotionsCount, error: countError } = await supabaseClient
                .from('promotions')
                .select('*', { count: 'exact', head: true })
                .eq('author_id', user.id);
                
            if (!countError) profile.promotions_count = promotionsCount;
            
            // Soma de likes das promoções do comerciante
            const { data: likesData, error: likesError } = await supabaseClient
                .from('promotions')
                .select('likes_count')
                .eq('author_id', user.id);
                
            if (!likesError) {
                profile.total_likes = likesData.reduce((sum, p) => sum + (p.likes_count || 0), 0);
            }
        }
        
        return { ...user, profile };
    },

    /**
     * Atualiza perfil do usuário
     */
    async updateUserProfile(userId, updates) {
        // Garantir que latitude e longitude são números ou null
        if (updates.latitude !== undefined) {
            updates.latitude = updates.latitude ? parseFloat(updates.latitude) : null;
        }
        if (updates.longitude !== undefined) {
            updates.longitude = updates.longitude ? parseFloat(updates.longitude) : null;
        }

        const { data, error } = await supabaseClient
            .from('users')
            .update(updates)
            .eq('id', userId)
            .select()
            .single();
            
        if (error) throw error;
        return data;
    },

    // ==================== FUNÇÃO AUXILIAR PARA HORÁRIO DO SERVIDOR ====================
    
    /**
     * Obtém o horário atual do servidor Supabase
     * @returns {Promise<string>} ISO string do horário do servidor
     */
    async getServerTime() {
        try {
            const { data, error } = await supabaseClient.rpc('get_server_time');
            if (error) {
                console.warn('Erro ao obter horário do servidor, usando horário local:', error);
                return new Date().toISOString();
            }
            console.log('🕐 Horário do servidor:', data);
            return data;
        } catch (error) {
            console.warn('Erro na RPC, usando horário local:', error);
            return new Date().toISOString();
        }
    },

    // ==================== PROMOÇÕES ====================
    
    /**
     * Busca promoções com filtros opcionais - Usando horário do servidor com margem de segurança
     * CORRIGIDO: Agora inclui coordenadas do autor para o mapa
     */
    async getPromotions(options = {}) {
        let query = supabaseClient
            .from('promotions')
            .select(`
                *,
                author:users(
                    id, 
                    name, 
                    avatar_url, 
                    business_name, 
                    user_type, 
                    phone, 
                    business_store_link,
                    latitude,
                    longitude
                )
            `)
            .order('created_at', { ascending: false });

        // 🔥 OBTÉM O HORÁRIO DO SERVIDOR
        const serverTime = await this.getServerTime();
        
        // 🔥 CRIA UMA DATA COM MARGEM DE 2 DIAS PARA TRÁS
        const serverDate = new Date(serverTime);
        const marginDate = new Date(serverDate);
        marginDate.setDate(marginDate.getDate() - 2);
        
        console.log('🕐 Horário do servidor:', serverTime);
        console.log('📅 Data com margem:', marginDate.toISOString());

        // 🔥 FILTRO NO BANCO usando a data com margem
        query = query.gt('expires_at', marginDate.toISOString());

        // Filtro por categoria
        if (options.category) {
            query = query.eq('category', options.category);
        }

        // Filtro por busca textual
        if (options.search) {
            query = query.or(`title.ilike.%${options.search}%,description.ilike.%${options.search}%`);
        }

        // Filtro HOT
        if (options.hotOnly) {
            query = query.eq('is_hot', true);
        }

        // Paginação
        if (options.limit) {
            query = query.limit(options.limit);
        }
        
        if (options.offset) {
            query = query.range(options.offset, options.offset + (options.limit || 10) - 1);
        }

        const { data, error } = await query;
        if (error) throw error;
        
        // 🔥 FILTRO FINAL NO FRONTEND (remover as que realmente expiraram)
        const now = new Date(serverTime);
        const filteredData = data.filter(promo => {
            const expiresAt = new Date(promo.expires_at);
            return expiresAt > now;
        });
        
        console.log(`📊 Total de promoções: ${data.length} | Válidas: ${filteredData.length}`);
        return filteredData;
    },

    /**
     * Busca promoções com coordenadas para o mapa - VERSÃO MELHORADA COM LOGS
     * Retorna apenas promoções que têm latitude/longitude válidas
     */
    async getPromotionsForMap(options = {}) {
        console.log('🗺️ [DB] Buscando promoções para o mapa...');
        
        const promotions = await this.getPromotions(options);
        
        console.log(`🗺️ [DB] Total de promoções ativas: ${promotions.length}`);
        
        // Filtra apenas promoções que têm coordenadas válidas
        const comCoordenadas = promotions.filter(promo => {
            const temAutor = promo.author !== null && promo.author !== undefined;
            if (!temAutor) {
                console.log(`🗺️ [DB] Promoção ${promo.id} sem autor`);
                return false;
            }
            
            const temLat = promo.author.latitude !== null && promo.author.latitude !== undefined;
            const temLng = promo.author.longitude !== null && promo.author.longitude !== undefined;
            
            if (!temLat || !temLng) {
                console.log(`🗺️ [DB] Promoção ${promo.id} do autor ${promo.author.name} não tem coordenadas`);
                return false;
            }
            
            const latValida = !isNaN(parseFloat(promo.author.latitude));
            const lngValida = !isNaN(parseFloat(promo.author.longitude));
            
            if (!latValida || !lngValida) {
                console.log(`🗺️ [DB] Promoção ${promo.id} tem coordenadas inválidas:`, {
                    lat: promo.author.latitude,
                    lng: promo.author.longitude
                });
                return false;
            }
            
            return true;
        });
        
        console.log(`🗺️ [DB] Promoções com coordenadas válidas: ${comCoordenadas.length}`);
        
        if (comCoordenadas.length === 0) {
            console.log('🗺️ [DB] NENHUMA promoção com coordenadas encontrada!');
            console.log('🗺️ [DB] Verifique se os comerciantes têm latitude/longitude cadastradas.');
        } else {
            console.log('🗺️ [DB] Promoções que serão mostradas no mapa:', 
                comCoordenadas.map(p => ({
                    id: p.id,
                    titulo: p.title,
                    autor: p.author?.name,
                    lat: p.author?.latitude,
                    lng: p.author?.longitude
                }))
            );
        }
        
        return comCoordenadas;
    },

    /**
     * Cria nova promoção
     */
    async createPromotion(promotionData) {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) throw new Error('Usuário não autenticado');

        // Verifica se é comerciante
        const { data: profile, error: profileError } = await supabaseClient
            .from('users')
            .select('user_type')
            .eq('id', user.id)
            .single();

        if (profileError || !profile) {
            throw new Error('Não foi possível verificar o tipo de conta');
        }

        if (profile.user_type !== 'merchant') {
            throw new Error('Apenas comerciantes podem publicar promoções');
        }

        const { data, error } = await supabaseClient
            .from('promotions')
            .insert([{
                author_id: user.id,
                title: promotionData.title,
                description: promotionData.description,
                image_url: promotionData.imageUrl,
                old_price: promotionData.oldPrice,
                new_price: promotionData.newPrice,
                is_hot: promotionData.isHot || false,
                expires_at: promotionData.expiresAt,
                category: promotionData.category,
                likes_count: 0,
                created_at: new Date().toISOString()
            }])
            .select()
            .single();

        if (error) throw error;
        return data;
    },

    /**
     * Atualiza uma promoção existente
     */
    async updatePromotion(promoId, updates) {
        console.log('✏️ [DB] Atualizando promoção ID:', promoId);
        
        const { data, error } = await supabaseClient
            .from('promotions')
            .update({
                title: updates.title,
                description: updates.description,
                image_url: updates.imageUrl,
                old_price: updates.oldPrice,
                new_price: updates.newPrice,
                is_hot: updates.isHot,
                expires_at: updates.expiresAt,
                category: updates.category
            })
            .eq('id', promoId)
            .select();

        if (error) {
            console.error('❌ [DB] Erro no updatePromotion:', error);
            throw error;
        }

        if (!data || data.length === 0) {
            throw new Error('Promoção não encontrada ou sem permissão para editar');
        }

        return data[0];
    },

    /**
     * Deleta uma promoção
     */
    async deletePromotion(promoId) {
        console.log('🗑️ [DB] Tentando deletar promoção ID:', promoId);
        
        const { data, error } = await supabaseClient
            .from('promotions')
            .delete()
            .eq('id', promoId)
            .select();

        if (error) {
            console.error('❌ [DB] Erro na exclusão:', error);
            throw error;
        }

        if (!data || data.length === 0) {
            throw new Error('Promoção não encontrada ou sem permissão');
        }

        console.log('✅ [DB] Promoção deletada com sucesso');
        return true;
    },

    // ==================== NOVO SISTEMA DE LIKES ====================
    /**
     * Curtir/descurtir promoção (1 like por usuário)
     */
    async toggleLike(promotionId) {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) throw new Error('Faça login para curtir');

        // Normaliza tipo: no HTML o id vem como string; no DB pode ser number (bigint)
        const promoId = (typeof promotionId === 'string' && /^\d+$/.test(promotionId))
            ? Number(promotionId) : promotionId;

        // Verifica se já curtiu
        const { data: existingLike } = await supabaseClient
            .from('likes')
            .select('id')
            .eq('user_id', user.id)
            .eq('promotion_id', promoId)
            .maybeSingle();

        if (existingLike) {
            // Remove like
            const { error: deleteError } = await supabaseClient
                .from('likes')
                .delete()
                .eq('id', existingLike.id);
            if (deleteError) throw deleteError;

            // Decrementa atomicamente via stored procedure (sem race condition)
            const { data: newCount, error: rpcError } = await supabaseClient
                .rpc('decrement_likes', { promo_id: promoId });
            if (rpcError) throw rpcError;

            return { liked: false, likes_count: newCount ?? 0 };
        } else {
            // Adiciona like
            const { error: insertError } = await supabaseClient
                .from('likes')
                .insert({ user_id: user.id, promotion_id: promoId });
            if (insertError) throw insertError;

            // Incrementa atomicamente via stored procedure (sem race condition)
            const { data: newCount, error: rpcError } = await supabaseClient
                .rpc('increment_likes', { promo_id: promoId });
            if (rpcError) throw rpcError;

            return { liked: true, likes_count: newCount ?? 1 };
        }
    },

    /**
     * Verifica se usuário curtiu uma promoção
     */
    async hasUserLiked(promotionId) {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) return false;

        const { data } = await supabaseClient
            .from('likes')
            .select('id')
            .eq('user_id', user.id)
            .eq('promotion_id', promotionId)
            .maybeSingle();

        return !!data;
    },

    /**
     * Busca contagem de likes de uma promoção
     */
    async getLikesCount(promotionId) {
        const { count, error } = await supabaseClient
            .from('likes')
            .select('*', { count: 'exact', head: true })
            .eq('promotion_id', promotionId);

        if (error) throw error;
        return count || 0;
    },

    // ==================== COMENTÁRIOS ====================

    /**
     * Lista comentários de uma promoção (com dados do autor)
     */
    async getComments(promotionId) {
        const promoId = (typeof promotionId === 'string' && /^\d+$/.test(promotionId))
            ? Number(promotionId) : promotionId;

        const { data, error } = await supabaseClient
            .from('comments')
            .select(`
                id,
                text,
                created_at,
                user_id,
                author:users(id, name, avatar_url, business_name)
            `)
            .eq('promotion_id', promoId)
            .order('created_at', { ascending: true });

        if (error) throw error;
        return data || [];
    },

    /**
     * Adiciona comentário em uma promoção (usuário logado)
     */
    async addComment(promotionId, text) {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) throw new Error('Faça login para comentar');

        const trimmed = (text || '').trim();
        if (!trimmed) throw new Error('Digite um comentário');

        const promoId = (typeof promotionId === 'string' && /^\d+$/.test(promotionId))
            ? Number(promotionId) : promotionId;

        const { data, error } = await supabaseClient
            .from('comments')
            .insert([{
                promotion_id: promoId,
                user_id: user.id,
                text: trimmed
            }])
            .select(`
                id,
                text,
                created_at,
                user_id,
                author:users(id, name, avatar_url, business_name)
            `)
            .single();

        if (error) throw error;
        return data;
    },

    /**
     * Retorna contagem de comentários por promoção (para vários IDs de uma vez)
     */
    async getCommentCounts(promotionIds) {
        if (!promotionIds || promotionIds.length === 0) return {};

        const ids = promotionIds.map(id =>
            (typeof id === 'string' && /^\d+$/.test(id)) ? Number(id) : id
        );

        const { data, error } = await supabaseClient
            .from('comments')
            .select('promotion_id')
            .in('promotion_id', ids);

        if (error) throw error;

        const counts = {};
        ids.forEach(id => { counts[id] = 0; });
        (data || []).forEach(row => {
            const k = row.promotion_id;
            if (counts[k] !== undefined) counts[k] = (counts[k] || 0) + 1;
        });
        return counts;
    },

    // ==================== FAVORITOS ====================
    
    /**
     * Adiciona/remove promoção dos favoritos do usuário
     */
    async toggleFavorite(promotionId) {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) throw new Error('Usuário não autenticado');

        // Busca favoritos atuais
        const { data: profile, error: fetchError } = await supabaseClient
            .from('users')
            .select('favorites')
            .eq('id', user.id)
            .single();

        if (fetchError) throw fetchError;

        let favorites = profile.favorites || [];
        // Normaliza tipo: no HTML o id vem como string; no DB pode vir como number (bigint)
        const id = (typeof promotionId === 'string' && /^\d+$/.test(promotionId))
            ? Number(promotionId) : promotionId;
        const index = favorites.findIndex(f => f === id || String(f) === String(promotionId));
        let isFavorited = false;

        if (index > -1) {
            favorites.splice(index, 1);
        } else {
            favorites.push(id);
            isFavorited = true;
        }

        // Atualiza no banco
        const { error: updateError } = await supabaseClient
            .from('users')
            .update({ favorites })
            .eq('id', user.id);

        if (updateError) throw updateError;
        return { isFavorited, favorites };
    },

    /**
     * Busca promoções favoritas do usuário
     */
    async getFavorites() {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) throw new Error('Usuário não autenticado');

        const { data: profile, error } = await supabaseClient
            .from('users')
            .select('favorites')
            .eq('id', user.id)
            .single();

        if (error) throw error;
        if (!profile.favorites || profile.favorites.length === 0) return [];

        const { data: promotions, error: promoError } = await supabaseClient
            .from('promotions')
            .select(`
                *,
                author:users(
                    id, 
                    name, 
                    avatar_url, 
                    business_name, 
                    phone, 
                    business_store_link,
                    latitude,
                    longitude
                )
            `)
            .in('id', profile.favorites)
            .order('created_at', { ascending: false });

        if (promoError) throw promoError;
        return promotions;
    },

    // ==================== STORIES ====================
    
    /**
     * Busca stories ativos (não expirados) com dados do autor - Usando horário do servidor com margem
     */
    async getActiveStories() {
        // 🔥 OBTÉM O HORÁRIO DO SERVIDOR
        const serverTime = await this.getServerTime();
        
        // 🔥 CRIA UMA DATA COM MARGEM DE 2 DIAS PARA TRÁS
        const serverDate = new Date(serverTime);
        const marginDate = new Date(serverDate);
        marginDate.setDate(marginDate.getDate() - 2);

        const { data, error } = await supabaseClient
            .from('stories')
            .select(`
                *,
                author:users(
                    id, 
                    name, 
                    avatar_url, 
                    business_name, 
                    phone, 
                    user_type, 
                    business_store_link,
                    latitude,
                    longitude
                )
            `)
            .gt('expires_at', marginDate.toISOString())
            .order('created_at', { ascending: false });

        if (error) throw error;
        
        // 🔥 FILTRO FINAL NO FRONTEND
        const now = new Date(serverTime);
        return data.filter(story => {
            const expiresAt = new Date(story.expires_at);
            return expiresAt > now;
        });
    },

    /**
     * Cria novo story com campos opcionais
     */
    async createStory(imageUrl, whatsapp = null, caption = null, expiresAt = null) {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) throw new Error('Usuário não autenticado');

        const expires_at = expiresAt || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

        const { data, error } = await supabaseClient
            .from('stories')
            .insert([{
                author_id: user.id,
                image_url: imageUrl,
                whatsapp: whatsapp,
                caption: caption,
                created_at: new Date().toISOString(),
                expires_at: expires_at
            }])
            .select()
            .single();

        if (error) throw error;
        return data;
    },

    /**
     * Deleta um story
     */
    async deleteStory(storyId) {
        console.log('🗑️ [DB] Tentando deletar story ID:', storyId);
        
        const { data, error } = await supabaseClient
            .from('stories')
            .delete()
            .eq('id', storyId)
            .select();

        if (error) {
            console.error('❌ [DB] Erro ao deletar story:', error);
            throw error;
        }

        if (!data || data.length === 0) {
            throw new Error('Story não encontrado ou sem permissão');
        }

        console.log('✅ [DB] Story deletado');
        return true;
    },

    // ==================== NOTIFICAÇÕES ====================

    async getNotifications(limit = 50) {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) return [];

        const { data, error } = await supabaseClient
            .from('notifications')
            .select('id, title, message, action_url, action_label, is_read, created_at, read_at')
            .eq('user_id', user.id)
            .order('created_at', { ascending: false })
            .limit(limit);

        if (error) throw error;
        return data || [];
    },

    async getUnreadNotificationsCount() {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) return 0;

        const { count, error } = await supabaseClient
            .from('notifications')
            .select('*', { count: 'exact', head: true })
            .eq('user_id', user.id)
            .eq('is_read', false);

        if (error) throw error;
        return count || 0;
    },

    async markNotificationRead(notificationId) {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) throw new Error('Usuário não autenticado');

        const { data, error } = await supabaseClient
            .from('notifications')
            .update({ is_read: true, read_at: new Date().toISOString() })
            .eq('id', notificationId)
            .eq('user_id', user.id)
            .select()
            .maybeSingle();

        if (error) throw error;
        return data;
    },

    async markAllNotificationsRead() {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) throw new Error('Usuário não autenticado');

        const { error } = await supabaseClient
            .from('notifications')
            .update({ is_read: true, read_at: new Date().toISOString() })
            .eq('user_id', user.id)
            .eq('is_read', false);

        if (error) throw error;
        return true;
    },

    async createNotificationForUser(userId, payload) {
        const { data, error } = await supabaseClient
            .from('notifications')
            .insert([{
                user_id: userId,
                title: payload.title,
                message: payload.message,
                action_url: payload.actionUrl || null,
                action_label: payload.actionLabel || null
            }])
            .select()
            .single();

        if (error) throw error;
        return data;
    },

    /**
     * Insere notificação para um usuário via RPC (contorna RLS - usar para story/promo em massa).
     */
    async insertNotificationRpc(userId, payload) {
        const { data, error } = await supabaseClient.rpc('insert_notification_for_user', {
            p_user_id: userId,
            p_title: payload.title,
            p_message: payload.message,
            p_action_url: payload.actionUrl || null,
            p_action_label: payload.actionLabel || null
        });
        if (error) throw error;
        return data;
    },

    /**
     * Retorna IDs de todos os usuários exceto o informado (para notificações em massa).
     * Requer política RLS em users que permita SELECT de id para outros usuários.
     */
    async getOtherUserIds(excludeUserId) {
        const { data, error } = await supabaseClient
            .from('users')
            .select('id')
            .neq('id', excludeUserId);
        if (error) {
            return [];
        }
        const ids = (data || []).map(row => row.id);
        return ids;
    },

    /**
     * Notifica todos os outros usuários sobre novo story (chamado após publicar story).
     */
    async notifyUsersAboutNewStory(authorId, authorName) {
        const userIds = await this.getOtherUserIds(authorId);
        const title = 'Novo story';
        const message = `${authorName || 'Um comerciante'} publicou um story. Confira no início do feed!`;
        const payload = { title, message, actionUrl: 'promocity://story/' + authorId, actionLabel: 'Ver story' };
        for (const userId of userIds) {
            try {
                await this.insertNotificationRpc(userId, payload);
            } catch (e) {
                // silencioso
            }
        }
    },

    /**
     * Notifica o comerciante sobre novo pedido de entrega.
     */
    async notifyMerchantAboutNewDelivery(merchantId, clientName, promotionTitle) {
        try {
            await this.insertNotificationRpc(merchantId, {
                title: '🛵 Novo pedido de entrega!',
                message: `${clientName || 'Um cliente'} pediu entrega de "${promotionTitle || 'sua promoção'}". Toque para ver.`,
                actionUrl: 'promocity://merchant-orders',
                actionLabel: 'Ver pedidos'
            });
        } catch (e) {
            console.warn('Notificação ao comerciante falhou (não crítico):', e);
        }
    },

    /**
     * Notifica todos os outros usuários sobre nova promoção (chamado após publicar promoção).
     */
    async notifyUsersAboutNewPromotion(authorId, authorName, promotionTitle, promotionId) {
        const userIds = await this.getOtherUserIds(authorId);
        const title = 'Nova promoção';
        const message = `${authorName || 'Uma loja'} publicou: ${promotionTitle || 'Nova oferta'}`;
        const payload = {
            title,
            message,
            actionUrl: promotionId ? 'promocity://promo/' + promotionId : '',
            actionLabel: promotionId ? 'Ver promoção' : ''
        };
        for (const userId of userIds) {
            try {
                await this.insertNotificationRpc(userId, payload);
            } catch (_) {}
        }
    },

    // ==================== PUSH TOKENS ====================

    async upsertPushToken(provider, token, deviceInfo = {}) {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) throw new Error('Usuário não autenticado');

        const { data, error } = await supabaseClient
            .from('push_tokens')
            .upsert([{
                user_id: user.id,
                provider,
                token,
                device_info: deviceInfo,
                is_active: true
            }], { onConflict: 'user_id,provider,token' })
            .select()
            .maybeSingle();

        if (error) throw error;
        return data;
    },

    // ==================== ENTREGAS E MOTOBOYS ====================

    /**
     * Cria pedido de entrega (cliente)
     */
    async createDelivery(data) {
        let { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) {
            const { data: sessionData } = await supabaseClient.auth.getSession();
            user = sessionData?.session?.user ?? null;
        }
        if (!user) throw new Error('Usuário não autenticado');

        // Monta campo notes com pagamento embutido como fallback
        const paymentLabels = { dinheiro: 'Dinheiro', cartao: 'Cartão', pix: 'Pix' };
        let notesWithPayment = data.notes || null;
        if (data.paymentMethod) {
            const pmLabel = paymentLabels[data.paymentMethod] || data.paymentMethod;
            const trocoStr = (data.paymentMethod === 'dinheiro' && data.changeFor)
                ? ` (troco p/ R$${parseFloat(data.changeFor).toFixed(2)})`
                : '';
            const paymentNote = `[Pagamento: ${pmLabel}${trocoStr}]`;
            notesWithPayment = data.notes ? `${paymentNote} ${data.notes}` : paymentNote;
        }

        const baseRow = {
            promotion_id: data.promotionId,
            client_id: user.id,
            merchant_id: data.merchantId,
            status: 'pending_merchant',
            pickup_address: data.pickupAddress,
            pickup_lat: data.pickupLat,
            pickup_lng: data.pickupLng,
            delivery_address: data.deliveryAddress,
            delivery_lat: data.deliveryLat,
            delivery_lng: data.deliveryLng,
            delivery_fee: data.deliveryFee,
            promo_total: data.promoTotal,
            total: data.total,
            client_phone: data.clientPhone,
            client_name: data.clientName,
            notes: notesWithPayment,
            payment_method: data.paymentMethod || null,
            change_for: data.changeFor || null
        };

        let { data: row, error } = await supabaseClient
            .from('deliveries')
            .insert([baseRow])
            .select()
            .single();

        // Se falhar por schema cache desatualizado, retenta sem as novas colunas
        if (error && error.message && error.message.includes('schema cache')) {
            const { payment_method, change_for, ...rowWithoutNewCols } = baseRow;
            const retry = await supabaseClient
                .from('deliveries')
                .insert([rowWithoutNewCols])
                .select()
                .single();
            row = retry.data;
            error = retry.error;
        }

        if (error) throw error;
        return row;
    },

    /**
     * Busca entrega por ID com detalhes (promoção, autor, cliente, motoboy)
     */
    async getDeliveryById(deliveryId) {
        const { data, error } = await supabaseClient
            .from('deliveries')
            .select(`
                *,
                promotion:promotions(id, title, image_url, new_price),
                client:users!client_id(id, name, phone),
                merchant:users!merchant_id(id, name, business_name, phone, business_address, latitude, longitude),
                motoboy:users!motoboy_id(id, name, phone, motoboy_vehicle, motoboy_lat, motoboy_lng, motoboy_updated_at)
            `)
            .eq('id', deliveryId)
            .single();

        if (error) throw error;
        return data;
    },

    /**
     * Entregas do cliente (todas as do usuário logado)
     */
    async getDeliveriesForClient() {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) return [];

        const { data, error } = await supabaseClient
            .from('deliveries')
            .select(`
                *,
                promotion:promotions(id, title, image_url, new_price),
                merchant:users!merchant_id(id, business_name, name)
            `)
            .eq('client_id', user.id)
            .order('created_at', { ascending: false });

        if (error) throw error;
        return data || [];
    },

    /**
     * Entregas do comerciante (pedidos para suas promoções)
     */
    async getDeliveriesForMerchant() {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) return [];

        const { data, error } = await supabaseClient
            .from('deliveries')
            .select(`
                *,
                promotion:promotions(id, title, image_url, new_price),
                client:users!client_id(id, name, phone),
                motoboy:users!motoboy_id(id, name, motoboy_vehicle, motoboy_lat, motoboy_lng)
            `)
            .eq('merchant_id', user.id)
            .order('created_at', { ascending: false });

        if (error) throw error;
        return data || [];
    },

    /**
     * Entregas disponíveis para motoboy (status accepted_merchant, sem motoboy)
     */
    async getDeliveriesAvailableForMotoboy(userLat, userLng) {
        const { data, error } = await supabaseClient
            .from('deliveries')
            .select(`
                *,
                promotion:promotions(id, title, new_price),
                merchant:users!merchant_id(id, business_name, business_address, latitude, longitude)
            `)
            .eq('status', 'accepted_merchant')
            .is('motoboy_id', null)
            .order('created_at', { ascending: true });

        if (error) throw error;
        return data || [];
    },

    /**
     * Entregas em andamento e histórico do motoboy
     */
    async getDeliveriesForMotoboy() {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) return { inProgress: [], history: [] };

        const { data, error } = await supabaseClient
            .from('deliveries')
            .select(`
                *,
                promotion:promotions(id, title, image_url, new_price),
                merchant:users!merchant_id(id, business_name, business_address, latitude, longitude),
                client:users!client_id(id, name, phone)
            `)
            .eq('motoboy_id', user.id)
            .order('created_at', { ascending: false });

        if (error) throw error;
        const list = data || [];
        const inProgress = list.filter(d => !['delivered', 'cancelled', 'rejected_merchant'].includes(d.status));
        const history = list.filter(d => d.status === 'delivered');
        return { inProgress, history, all: list };
    },

    /**
     * Comerciante aceita ou recusa o pedido
     */
    async updateDeliveryMerchantDecision(deliveryId, accept) {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) throw new Error('Usuário não autenticado');

        const status = accept ? 'accepted_merchant' : 'rejected_merchant';
        const { data, error } = await supabaseClient
            .from('deliveries')
            .update({ status })
            .eq('id', deliveryId)
            .eq('merchant_id', user.id)
            .eq('status', 'pending_merchant')
            .select()
            .single();

        if (error) throw error;
        if (!data) throw new Error('Pedido não encontrado ou já foi respondido');
        return data;
    },

    /**
     * Motoboy aceita a entrega
     */
    async assignMotoboyToDelivery(deliveryId) {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) throw new Error('Usuário não autenticado');

        const { data, error } = await supabaseClient
            .from('deliveries')
            .update({ motoboy_id: user.id, status: 'waiting_motoboy' })
            .eq('id', deliveryId)
            .eq('status', 'accepted_merchant')
            .is('motoboy_id', null)
            .select()
            .maybeSingle();

        if (error) throw error;
        if (!data) throw new Error('Entrega não disponível ou já foi aceita');
        return data;
    },

    /**
     * Atualiza status da entrega (motoboy: picked_up, in_delivery, delivered)
     */
    async updateDeliveryStatus(deliveryId, status) {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) throw new Error('Usuário não autenticado');

        const { data, error } = await supabaseClient
            .from('deliveries')
            .update({ status })
            .eq('id', deliveryId)
            .eq('motoboy_id', user.id)
            .select()
            .single();

        if (error) throw error;
        if (!data) throw new Error('Entrega não encontrada');
        return data;
    },

    /**
     * Registra localização do motoboy (rastreio em tempo real)
     */
    async insertDeliveryLocation(deliveryId, lat, lng) {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) throw new Error('Usuário não autenticado');

        const { data, error } = await supabaseClient
            .from('delivery_locations')
            .insert([{ delivery_id: deliveryId, lat, lng }])
            .select()
            .single();

        if (error) throw error;
        return data;
    },

    /**
     * Atualiza posição do motoboy no perfil (para Realtime)
     */
    async updateMotoboyLocation(lat, lng) {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) throw new Error('Usuário não autenticado');

        const { data, error } = await supabaseClient
            .from('users')
            .update({
                motoboy_lat: lat,
                motoboy_lng: lng,
                motoboy_updated_at: new Date().toISOString()
            })
            .eq('id', user.id)
            .select()
            .single();

        if (error) throw error;
        return data;
    },

    /**
     * Últimas posições do rastreio (delivery_locations) para um mapa
     */
    async getDeliveryLocations(deliveryId, limit = 50) {
        const { data, error } = await supabaseClient
            .from('delivery_locations')
            .select('id, lat, lng, created_at')
            .eq('delivery_id', deliveryId)
            .order('created_at', { ascending: false })
            .limit(limit);

        if (error) throw error;
        return (data || []).reverse();
    },

    /**
     * Inscreve para mudanças em tempo real em uma entrega
     */
    subscribeDelivery(deliveryId, callback) {
        const channel = supabaseClient
            .channel('delivery-' + deliveryId)
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'deliveries', filter: 'id=eq.' + deliveryId },
                (payload) => callback(payload)
            )
            .on(
                'postgres_changes',
                { event: 'INSERT', schema: 'public', table: 'delivery_locations', filter: 'delivery_id=eq.' + deliveryId },
                (payload) => callback({ table: 'delivery_locations', ...payload })
            )
            .subscribe();

        return () => supabaseClient.removeChannel(channel);
    },

    /**
     * Avaliar entrega (cliente ou comerciante)
     */
    async createDeliveryRating(deliveryId, rating, comment) {
        const { data: { user } } = await supabaseClient.auth.getUser();
        if (!user) throw new Error('Usuário não autenticado');

        const { data, error } = await supabaseClient
            .from('delivery_ratings')
            .insert([{ delivery_id: deliveryId, rater_id: user.id, rating, comment: comment || null }])
            .select()
            .single();

        if (error) throw error;
        return data;
    },

    // ==================== UPLOADS ====================
    
    /**
     * Upload de imagem para Storage
     * No mobile, file.name pode ser vazio ou sem extensão; usa tipo MIME como fallback.
     */
    async uploadImage(file, bucket, folder = '') {
        let ext = 'jpg';
        if (file.name && typeof file.name === 'string') {
            const parts = file.name.split('.');
            if (parts.length > 1 && parts[parts.length - 1]) {
                const e = parts[parts.length - 1].toLowerCase();
                if (['jpg','jpeg','png','gif','webp'].includes(e)) ext = e === 'jpeg' ? 'jpg' : e;
            }
        }
        if (file.type && file.type.startsWith('image/')) {
            const mimeExt = file.type.replace('image/', '');
            if (mimeExt && mimeExt !== 'jpeg') ext = mimeExt; else if (file.type === 'image/jpeg' || file.type === 'image/jpg') ext = 'jpg';
        }
        const fileName = `${Date.now()}_${Math.random().toString(36).substring(7)}.${ext}`;
        const filePath = folder ? `${folder}/${fileName}` : fileName;

        const contentType = (file.type && file.type.startsWith('image/')) ? file.type : 'image/jpeg';
        const { data, error } = await supabaseClient
            .storage
            .from(bucket)
            .upload(filePath, file, {
                cacheControl: '3600',
                upsert: false,
                contentType: contentType
            });

        if (error) {
            throw error;
        }

        const { data: { publicUrl } } = supabaseClient
            .storage
            .from(bucket)
            .getPublicUrl(data.path);

        return publicUrl;
    },

    /**
     * Remove imagem do Storage
     */
    async deleteImage(bucket, path) {
        const { error } = await supabaseClient
            .storage
            .from(bucket)
            .remove([path]);
            
        if (error) throw error;
        return true;
    }
};

// Exportação global
window.db = db;