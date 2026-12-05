/* HomeHub service worker: app-shell caching + offline photo frame. API data is cached by the app itself. */
const VERSION = 'hh-v2';
const SHELL_CACHE = `${VERSION}-shell`;
const ASSET_CACHE = 'hh-assets';
const PHOTO_CACHE = 'hh-photos';
const KEEP = new Set([SHELL_CACHE, ASSET_CACHE, PHOTO_CACHE]);
const SHELL = ['/', '/manifest.webmanifest', '/icon.svg', '/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => !KEEP.has(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

/** Keep caches small on a 32 GB iPad: drop the oldest entries beyond `max`. */
async function trim(cache, max) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

function cacheFirst(e, name, max, accept) {
  e.respondWith(caches.open(name).then(async (c) => {
    const hit = await c.match(e.request);
    if (hit) return hit;
    const res = await fetch(e.request);
    if (res.ok && accept(res.headers.get('content-type') || '')) { await c.put(e.request, res.clone()); trim(c, max); }
    return res;
  }));
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // Hashed build assets never change.
  if (url.pathname.startsWith('/assets/')) return cacheFirst(e, ASSET_CACHE, 80, (t) => !t.includes('text/html'));
  // Resized photos are immutable; caching them keeps the photo frame working offline.
  if (/^\/api\/photos\/\d+\/(full|thumb)$/.test(url.pathname)) return cacheFirst(e, PHOTO_CACHE, 250, (t) => t.startsWith('image/'));
  if (url.pathname.startsWith('/api/')) return;
  // Navigations: network first, fall back to the cached shell when the server is unreachable.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(SHELL_CACHE).then((c) => c.put('/', copy)); }
      return res;
    }).catch(() => caches.match('/')));
  }
});
