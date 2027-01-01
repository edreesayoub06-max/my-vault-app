const CACHE_NAME = 'personal-vault-v5.2';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './crypto.js',
  './skill-validator.js',
  './sync.js',
  './app.js',
  './manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS.map((asset) => new Request(asset, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch { return; }
  // Never intercept cross-origin API requests (GitHub, Cloudflare Workers, Gemini)
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            cache.put(req, res.clone());
          }
          return res;
        })
        .catch(() =>
          cache.match(req).then((cached) => {
            if (cached) return cached;
            if (req.mode === 'navigate') {
              return cache.match('./index.html').then((fallback) => fallback || cache.match('./'));
            }
            return Response.error();
          })
        )
    )
  );
});
