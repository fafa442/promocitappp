/**
 * CONFIGURAÇÃO SUPABASE - PROMOCITY
 * Cliente Supabase inicializado e pronto para uso
 * VERSÃO CORRIGIDA - Com função para carregar perfil de autor e horário do servidor
 */

// ⚠️ CONFIGURAÇÃO OBRIGATÓRIA
const SUPABASE_URL = 'https://oaxeiiuxkcsdxxzsyvyj.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9heGVpaXV4a2NzZHh4enN5dnlqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE2OTQ1ODAsImV4cCI6MjA4NzI3MDU4MH0.35BvFJIkTFVgUCv2epGcPJyoVlJr40P3pNLHfs1AOpc';

// Inicialização do cliente Supabase (variável renomeada para evitar conflitos)
let supabaseClientInstance;

try {
    supabaseClientInstance = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
            autoRefreshToken: true,
            persistSession: true,
            detectSessionInUrl: true,
            storage: window.localStorage
        },
        db: {
            schema: 'public'
        },
        global: {
            headers: {
                'x-application-name': 'promocity'
            }
        }
    });
    
    console.log('✅ Supabase inicializado com sucesso');
} catch (error) {
    console.error('❌ Erro ao inicializar Supabase:', error);
    throw new Error('Falha na conexão com Supabase. Verifique as credenciais.');
}

// Verificação de conexão
const checkConnection = async () => {
    try {
        const { data, error } = await supabaseClientInstance.from('users').select('count').limit(1);
        if (error) throw error;
        return true;
    } catch (error) {
        console.error('Erro de conexão:', error);
        return false;
    }
};

// NOVA FUNÇÃO: Obter horário do servidor (para o mapa e validade das promoções)
const getServerTime = async () => {
    try {
        const { data, error } = await supabaseClientInstance.rpc('get_server_time');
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
};

// Função para carregar perfil de um autor específico
const loadAuthorProfile = async (authorId) => {
    try {
        // Busca dados do usuário
        const { data: user, error: userError } = await supabaseClientInstance
            .from('users')
            .select('*')
            .eq('id', authorId)
            .single();
            
        if (userError) throw userError;
        
        // Busca promoções ativas deste autor (usando horário do servidor)
        const serverTime = await getServerTime();
        
        const { data: promotions, error: promoError } = await supabaseClientInstance
            .from('promotions')
            .select('*')
            .eq('author_id', authorId)
            .gt('expires_at', serverTime)
            .order('created_at', { ascending: false });
            
        if (promoError) throw promoError;
        
        // Busca stories ativos deste autor
        const { data: stories, error: storyError } = await supabaseClientInstance
            .from('stories')
            .select('*')
            .eq('author_id', authorId)
            .gt('expires_at', serverTime)
            .order('created_at', { ascending: false });
            
        if (storyError) throw storyError;
        
        return {
            profile: user,
            promotions: promotions || [],
            stories: stories || [],
            promotions_count: promotions?.length || 0,
            stories_count: stories?.length || 0
        };
    } catch (error) {
        console.error('Erro ao carregar perfil do autor:', error);
        return null;
    }
};

// Exportação global
window.supabaseClient = supabaseClientInstance;
window.checkSupabaseConnection = checkConnection;
window.getServerTime = getServerTime; // NOVA função exportada
window.loadAuthorProfile = loadAuthorProfile;