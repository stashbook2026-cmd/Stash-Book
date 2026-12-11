/**
 * StashBook Progressive Web App (PWA) Service Worker
 * Provides safe static asset caching while ensuring dynamic API, billing,
 * authentication, and Supabase database requests always bypass the cache.
 * OFFLINE BILLING IS STRICTLY EXCLUDED.
 */

const CACHE_NAME = 'stashbook-pwa-v19.0.0';

const PRECACHE_ASSETS = [
  '/manifest.json',
  '/favicon.svg',
  '/favicon.ico',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/icon-maskable.png',
  '/icons/icon.svg'
];

// Install: Cache static shell assets safely
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(PRECACHE_ASSETS).catch((err) => {
        console.warn('[StashBook SW] Precaching note:', err);
      });
    }).then(() => self.skipWaiting())
  );
});

// Activate: Clean up any old caches and claim clients immediately
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((name) => {
          if (name !== CACHE_NAME) {
            return caches.delete(name);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch: Safe Network-First strategy with selective cache fallback for static assets ONLY
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // 1. Strictly BYPASS cache for all API, dynamic mutations, auth, HTML, JS, CSS, and Supabase requests
  if (
    req.method !== 'GET' ||
    url.pathname === '/' ||
    url.pathname.endsWith('.html') ||
    url.pathname.startsWith('/js/') ||
    url.pathname.startsWith('/css/') ||
    url.pathname.startsWith('/api/') ||
    url.hostname.includes('supabase.co') ||
    url.hostname.includes('resend.com') ||
    url.hostname.includes('callmebot.com') ||
    url.hostname.includes('textmebot.com') ||
    url.pathname.includes('/auth') ||
    url.searchParams.has('nocache')
  ) {
    // Network-only passthrough: guarantees live database state and latest application code
    return;
  }

  // 2. For static shell assets (HTML, CSS, JS, Images, Icons)
  event.respondWith(
    fetch(req)
      .then((networkRes) => {
        // Cache successful responses for static assets
        if (networkRes && networkRes.status === 200 && networkRes.type === 'basic') {
          const resClone = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(req, resClone).catch(() => {});
          });
        }
        return networkRes;
      })
      .catch(() => {
        // Fallback to cache if network is unavailable
        return caches.match(req).then((cached) => {
          if (cached) return cached;
          if (req.mode === 'navigate') {
            return caches.match('/index.html');
          }
          return new Response('Network unavailable', { status: 503, statusText: 'Service Unavailable' });
        });
      })
  );
});
