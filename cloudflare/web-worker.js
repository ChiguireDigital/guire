/**
 * Güire Web — Worker for https://guire.app (private beta: guire-web.chiguiredigital.workers.dev).
 *
 * - Serves the shared Güire UI (apps/site = desktop renderer apps/web/src → 1:1 with the app)
 *   from embedded assets (single-file deploy built by scripts/build-web-worker.mjs) or env.ASSETS.
 * - Browser auth: Steam OpenID 2.0 only. No passwords or emails. 30-day hashed sessions in D1.
 * - Private beta: `config.web_access` (JSON { mode: 'private'|'public', allowed: [steamid...] }).
 * - App API (/api/*): desktop-compatible shapes served by web-api.js from D1 + Steam + Güire Cloud.
 */
import {
  WEB_VERSION, SESSION_COOKIE, SECURITY_HEADERS, json, apiError, nowSec, validSteamId, clientKey, rateLimited,
  getAccess, accessAllows, sessionSteamId, getProfileLoose, getOwned, getFriends, resolveArt, libGameFromOwned,
  getPrefs, handleAuthStart, handleAuthCallback, handleLogout, validOpenIdFields,
} from './web-core.js';
import { handleAppApi, serializeUser, ageYears } from './web-api.js';

async function handleHealth(env) {
  const access = await getAccess(env).catch(() => ({ mode: 'private', privateBeta: true }));
  return json({ ok: true, name: 'Güire', version: '1.2.12', web: WEB_VERSION, cloud: true, access: { mode: access.mode, privateBeta: access.privateBeta } });
}

/** Desktop-compatible /api/me: 401 when signed out, full user payload when signed in. */
async function handleMe(request, env) {
  const steamid = await sessionSteamId(request, env);
  if (!steamid) return apiError('Not authenticated', 401, 'auth_required');
  const access = await getAccess(env);
  if (!accessAllows(access, steamid)) return apiError('Not authenticated', 401, 'auth_required');
  const [profile, owned, friends, createdRow] = await Promise.all([
    getProfileLoose(env, steamid),
    getOwned(env, steamid).catch(() => null),
    getFriends(env, steamid).catch(() => ({ friends: [] })),
    env.DB.prepare('SELECT created_at FROM users WHERE steamid = ?').bind(steamid).first().catch(() => null),
  ]);
  const top = (owned?.games || []).slice().sort((a, b) => b.playtimeMinutes - a.playtimeMinutes).slice(0, 5);
  const art = top.length ? await resolveArt(env, top.map((g) => g.appid)).catch(() => new Map()) : new Map();
  const vitrine = top.map((g) => {
    const item = libGameFromOwned(g, art.get(g.appid));
    return { appid: item.appid, name: item.name, iconUrl: item.iconUrl, coverImage: item.coverImage, headerImage: item.headerImage };
  });
  const createdAt = Number(createdRow?.created_at || nowSec());
  return json({
    user: serializeUser(profile, createdAt),
    steamAgeYears: ageYears(profile.accountCreated),
    friendsCount: (friends.friends || []).length,
    badgesCount: 0,
    supportTotalCents: 0,
    cloud: { enabled: true, linked: true, steamid },
    vitrine,
  });
}

const PUBLIC_API = new Set(['/api/health', '/api/me', '/api/prefs', '/api/local/steam-accounts', '/api/auth/steam', '/api/auth/steam/callback', '/api/auth/logout']);

async function handleApi(request, env, url) {
  const path = url.pathname;
  const method = request.method.toUpperCase();
  if (path === '/api/health' && method === 'GET') return handleHealth(env);
  if (path === '/api/me' && method === 'GET') return handleMe(request, env);
  if (path === '/api/auth/steam' && method === 'GET') return handleAuthStart(request, env, url);
  if (path === '/api/auth/steam/callback' && method === 'GET') return handleAuthCallback(request, env, url);
  if (path === '/api/auth/logout' && method === 'POST') return handleLogout(request, env, url);

  // Preferences and the local-accounts probe are used before sign-in (login page language, etc.).
  const maybeUser = await sessionSteamId(request, env);
  if (path === '/api/local/steam-accounts' && method === 'GET') return json({ accounts: [] });
  if (path === '/api/prefs' && method === 'GET') return json(await getPrefs(env, request, maybeUser));
  if (path === '/api/prefs' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const patch = {};
    if (body?.language !== undefined) {
      if (!['es', 'en', 'pt', 'fr', 'de'].includes(String(body.language))) return apiError('Invalid language', 400, 'invalid_language');
      patch.language = String(body.language);
    }
    if (body?.timezone !== undefined) {
      const tzVal = String(body.timezone || '').trim();
      if (tzVal) { try { new Intl.DateTimeFormat('en', { timeZone: tzVal }); } catch { return apiError('Invalid timezone', 400, 'invalid_timezone'); } }
      patch.timezone = tzVal;
    }
    if (body?.widgetEnabled !== undefined) {
      if (!maybeUser) return apiError('Not authenticated', 401, 'auth_required');
      patch.widgetEnabled = !!body.widgetEnabled;
    }
    if (body?.language === undefined && body?.timezone === undefined && body?.widgetEnabled === undefined) return apiError('No preferences to update', 400, 'invalid_input');
    const { savePrefs } = await import('./web-core.js');
    await savePrefs(env, maybeUser || '', patch);
    return json({ ok: true, ...(await getPrefs(env, request, maybeUser)) });
  }

  // Everything else requires a valid browser session + allowed access.
  const steamid = await sessionSteamId(request, env);
  if (!steamid) return apiError('Not authenticated', 401, 'auth_required');
  const access = await getAccess(env);
  if (!accessAllows(access, steamid)) return apiError('Not authenticated', 401, 'auth_required');
  if (rateLimited(`api:${steamid}`, 300, 60 * 1000)) return apiError('Demasiadas solicitudes. Espera un momento.', 429, 'rate_limited');
  // Same-origin guard for state-changing requests when the browser sends Origin.
  if (method !== 'GET' && method !== 'HEAD') {
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return apiError('Origen no permitido', 403, 'forbidden');
  }
  return handleAppApi(request, env, url, steamid, null);
}

// ---------- embedded static assets (single-file deploy, generated by scripts/build-web-worker.mjs) ----------
const EMBEDDED_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src https://mapgenie.io https://*.mapgenie.io",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');
const EMBEDDED_CACHE = new Map();

function embeddedAsset(pathname) {
  if (typeof EMBEDDED_ASSETS === 'undefined' || !EMBEDDED_ASSETS) return null;
  return Object.prototype.hasOwnProperty.call(EMBEDDED_ASSETS, pathname) ? EMBEDDED_ASSETS[pathname] : null;
}

function embeddedAssetResponse(request, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: SECURITY_HEADERS });
  let pathname = url.pathname;
  try { pathname = decodeURIComponent(pathname); } catch { /* keep raw */ }
  let asset = embeddedAsset(pathname);
  let isSpaFallback = false;
  if (!asset) {
    if (/\.[a-z0-9]{1,8}$/i.test(pathname)) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS } });
    asset = embeddedAsset('/index.html');
    isSpaFallback = true;
  }
  if (!asset) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS } });
  const cacheKey = isSpaFallback ? '/index.html' : pathname;
  let bytes = EMBEDDED_CACHE.get(cacheKey);
  if (!bytes) {
    const bin = atob(asset.b || '');
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    if (EMBEDDED_CACHE.size < 200) EMBEDDED_CACHE.set(cacheKey, bytes);
  }
  const immutable = /^\/assets\//.test(pathname) && /-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/i.test(pathname);
  return new Response(request.method === 'HEAD' ? null : bytes, {
    status: 200,
    headers: {
      'content-type': asset.t || 'application/octet-stream',
      'content-length': String(bytes.length),
      'cache-control': isSpaFallback || pathname === '/' || pathname.endsWith('.html') ? 'no-cache' : (immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'),
      ...SECURITY_HEADERS,
      'content-security-policy': EMBEDDED_CSP,
    },
  });
}

const LEGACY_REDIRECTS = {
  '/biblioteca': '/juegos',
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) {
        return await handleApi(request, env, url);
      }
      if ((request.method === 'GET' || request.method === 'HEAD') && LEGACY_REDIRECTS[url.pathname]) {
        return new Response(null, { status: 302, headers: { location: LEGACY_REDIRECTS[url.pathname] + url.search, 'cache-control': 'no-store' } });
      }
      if (typeof EMBEDDED_ASSETS !== 'undefined' && EMBEDDED_ASSETS) return embeddedAssetResponse(request, url);
      if (env.ASSETS) return await env.ASSETS.fetch(request);
      return new Response('Güire Web API', { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS } });
    } catch (e) {
      console.error('[web-worker]', e);
      if (url.pathname.startsWith('/api/')) return apiError('Error interno', 500, 'internal');
      return new Response('Internal error', { status: 500 });
    }
  },
};

export { WEB_VERSION, validOpenIdFields, validSteamId, PUBLIC_API };
