/* Güire Web service worker: offline app shell + immutable asset cache.
 * Live API calls (/api/*) and cross-origin requests are never intercepted or cached. */
const VERSION = 'guire-web-v2';
const SHELL_CACHE = `${VERSION}-shell`;
const ASSET_CACHE = `${VERSION}-assets`;
const PRECACHE = [
  '/',
  '/manifest.webmanifest',
  '/favicon.png',
  '/logo-mark.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
];

async function precacheAssets() {
  try {
    const res = await fetch('/sw-assets.json', { cache: 'reload' });
    if (!res || !res.ok) return;
    const list = await res.json();
    if (!Array.isArray(list)) return;
    const assets = await caches.open(ASSET_CACHE);
    for (let i = 0; i < list.length; i += 8) {
      const batch = list.slice(i, i + 8);
      await Promise.allSettled(batch.map(async (url) => {
        if (await assets.match(url)) return;
        try {
          const r = await fetch(url, { cache: 'reload' });
          if (r && r.ok) await assets.put(url, r);
        } catch { /* noop */ }
      }));
    }
  } catch { /* offline install: assets stay cached on demand */ }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    await Promise.allSettled(PRECACHE.map(async (url) => {
      try {
        const res = await fetch(url, { cache: 'reload' });
        if (res && res.ok) await shell.put(url, res);
      } catch { /* a single missing file must not abort the install */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

// Background precache on demand: the page asks for it once it is loaded and idle, so the first
// visit's data requests never compete with ~1.6 MB of asset downloads (repeat visits skip cached files).
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data && data.type === 'GUIRA_PRECACHE') {
    event.waitUntil(precacheAssets());
  }
});

async function networkFirstNavigation(request) {
  try {
    const res = await fetch(request);
    if (res && res.ok) {
      const cache = await caches.open(SHELL_CACHE);
      cache.put('/index.html', res.clone()).catch(() => {});
    }
    return res;
  } catch {
    const cache = await caches.open(SHELL_CACHE);
    const cached = (await cache.match('/index.html')) || (await cache.match('/'));
    return cached || new Response('Sin conexión', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(ASSET_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res && res.ok) cache.put(request, res.clone()).catch(() => {});
  return res;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(ASSET_CACHE);
  const hit = await cache.match(request);
  const network = fetch(request)
    .then((res) => {
      if (res && res.ok) cache.put(request, res.clone()).catch(() => {});
      return res;
    })
    .catch(() => null);
  if (hit) return hit;
  const fresh = await network;
  return fresh || Response.error();
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }
  const hashed = /^\/assets\/.*-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/i.test(url.pathname);
  if (hashed) {
    event.respondWith(cacheFirst(request));
    return;
  }
  event.respondWith(staleWhileRevalidate(request));
});
