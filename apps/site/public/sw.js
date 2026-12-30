/* Güire Web service worker: versioned app shell + minimal precache + branded offline fallback.
 * Live API calls (/api/*) and cross-origin requests are never intercepted or cached here. */
const VERSION = '__SW_VERSION__';
const SHELL_CACHE = `guire-web-${VERSION}-shell`;
const ASSET_CACHE = `guire-web-${VERSION}-assets`;
const PRECACHE = [
  '/',
  '/offline.html',
  '/offline.js',
  '/offline.css',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/favicon.png',
  '/logo-mark.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
];
const PUBLIC_STATIC_PREFIXES = ['/privacidad', '/terminos', '/libro-reclamaciones', '/soporte', '/login'];

async function precacheAssets(lang) {
  try {
    const res = await fetch('/sw-assets.json', { cache: 'reload' });
    if (!res || !res.ok) return;
    const manifest = await res.json();
    if (!manifest || !Array.isArray(manifest.entry)) return;
    const urls = [...manifest.entry, ...((manifest.langs && manifest.langs[lang]) || [])];
    const assets = await caches.open(ASSET_CACHE);
    for (let i = 0; i < urls.length; i += 6) {
      const batch = urls.slice(i, i + 6);
      await Promise.allSettled(batch.map(async (url) => {
        if (await assets.match(url)) return;
        try {
          const r = await fetch(url, { cache: 'reload' });
          if (r && r.ok) await assets.put(url, r);
        } catch { /* offline install: assets stay cached on demand */ }
      }));
    }
  } catch { /* best effort */ }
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
    const keep = new Set([SHELL_CACHE, ASSET_CACHE]);
    await Promise.all(keys.filter((key) => !keep.has(key) && (key.startsWith('guire-web-') || key.startsWith('guire-web-'))).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'GUIRA_PRECACHE') {
    event.waitUntil(precacheAssets(String(data.lang || 'en')));
  }
});

async function cacheFirst(request) {
  const cache = await caches.open(ASSET_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res && res.ok) cache.put(request, res.clone()).catch(() => {});
  return res;
}

async function shellFirst(request) {
  const shell = await caches.open(SHELL_CACHE);
  const hit = await shell.match(request) || await shell.match(new URL(request.url).pathname);
  if (hit) return hit;
  return cacheFirst(request);
}

async function handleNavigation(event) {
  const request = event.request;
  const cache = await caches.open(SHELL_CACHE);
  const cached = (await cache.match('/index.html')) || (await cache.match('/'));
  const network = fetch(request).then((res) => {
    if (res && res.ok) cache.put('/index.html', res.clone()).catch(() => {});
    return res;
  }).catch(() => null);
  if (cached) {
    event.waitUntil(network);
    return cached;
  }
  const res = await network;
  if (res) return res;
  const offline = await cache.match('/offline.html');
  return offline || new Response('<!doctype html><meta charset="utf-8"><title>Güire</title><body style="background:#090405;color:#F3EAE2;font-family:system-ui;display:grid;place-items:center;min-height:100vh"><p>Sin conexión · Offline</p></body>', { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname === '/manifest.webmanifest' || url.pathname === '/sw.js' || url.pathname === '/sw-assets.json') return;
  if (url.pathname.startsWith('/img/steam-bg')) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (url.pathname.startsWith('/img/')) return;
  if (PUBLIC_STATIC_PREFIXES.some((p) => url.pathname === p || url.pathname.startsWith(p + '/'))) return;
  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(event));
    return;
  }
  if (PRECACHE.includes(url.pathname)) {
    event.respondWith(shellFirst(request));
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request));
  }
});
