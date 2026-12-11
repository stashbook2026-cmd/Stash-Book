/**
 * StashBook Supabase Client Configuration
 * Initializes official Supabase JS Client using public Anon Key.
 * NEVER exposes service-role keys or payment secrets in client-side code.
 * Ensures exactly ONE client instance is created and preserved as window.supabaseClient.
 */

(function () {
  if (window.supabaseClient) {
    return; // Already initialized singleton
  }

  function initClient(url, anonKey) {
    if (!url || !anonKey) {
      return null;
    }
    // Protect the SDK global: window.supabase is the SDK namespace, window.supabaseClient is the instance
    if (typeof window.supabase !== 'undefined' && typeof window.supabase.createClient === 'function') {
      try {
        const client = window.supabase.createClient(url, anonKey, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true,
            storage: window.localStorage,
            storageKey: 'sb_auth_session'
          }
        });
        window.supabaseClient = client;
        window.STASHBOOK_SUPABASE_URL = url;
        window.STASHBOOK_SUPABASE_ANON_KEY = anonKey;
        console.log('[StashBook] Supabase client initialized:', url);
        return client;
      } catch (err) {
        console.warn('[StashBook] Failed to initialize Supabase client:', err.message);
      }
    }
    return null;
  }

  // Detect LOCAL_SUPABASE_MODE flag
  const isLocalMode =
    typeof window !== 'undefined' &&
    (window.LOCAL_SUPABASE_MODE === true ||
      localStorage.getItem('sb_local_mode') === 'true');

  const LOCAL_SUPABASE_DEFAULT_URL = 'http://127.0.0.1:54321';
  const LOCAL_SUPABASE_DEFAULT_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJpYXQiOjE2MjY0ODAwMDAsImV4cCI6MTk0MTkyMDAwMH0.35x7q_ZkG_qQ';

  // Resolve Supabase project URL and Anon Key across all standard conventions
  let SUPABASE_URL =
    window.STASHBOOK_SUPABASE_URL ||
    window.NEXT_PUBLIC_SUPABASE_URL ||
    window.SUPABASE_URL ||
    (isLocalMode ? LOCAL_SUPABASE_DEFAULT_URL : '');

  let SUPABASE_ANON_KEY =
    window.STASHBOOK_SUPABASE_ANON_KEY ||
    window.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    window.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    window.SUPABASE_ANON_KEY ||
    window.SUPABASE_PUBLISHABLE_KEY ||
    (isLocalMode ? LOCAL_SUPABASE_DEFAULT_ANON : '');

  window.LOCAL_SUPABASE_MODE = isLocalMode;
  if (SUPABASE_URL) window.STASHBOOK_SUPABASE_URL = SUPABASE_URL;
  if (SUPABASE_ANON_KEY) window.STASHBOOK_SUPABASE_ANON_KEY = SUPABASE_ANON_KEY;
  if (!window.GEMINI_API_KEY) window.GEMINI_API_KEY = 'AQ.Ab8RN6I7_osgnjkApaK87DNRwf8OgokPXGmiV8GJ4GcGfleeEA';

  if (SUPABASE_URL && SUPABASE_ANON_KEY) {
    initClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  } else if (typeof fetch !== 'undefined') {
    // Dynamic runtime fallback for local development
    fetch('/api/supabase-config')
      .then(res => (res.ok ? res.json() : null))
      .then(cfg => {
        if (cfg) {
          const url = cfg.supabaseUrl || cfg.NEXT_PUBLIC_SUPABASE_URL;
          const key =
            cfg.supabaseAnonKey ||
            cfg.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
            cfg.supabasePublishableKey;
          if (url && key && !window.supabaseClient) {
            window.STASHBOOK_SUPABASE_URL = url;
            window.STASHBOOK_SUPABASE_ANON_KEY = key;
            initClient(url, key);
          }
          if (cfg.geminiApiKey) {
            window.GEMINI_API_KEY = cfg.geminiApiKey;
            try {
              if (typeof localStorage !== 'undefined' && !localStorage.getItem('stashbook_gemini_api_key')) {
                localStorage.setItem('stashbook_gemini_api_key', cfg.geminiApiKey);
              }
            } catch (_) {}
          }
        }
      })
      .catch(() => {});
  }
})();
