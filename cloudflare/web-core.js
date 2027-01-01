/**
 * Güire Web — shared core for cloudflare/web-worker.js and web-api.js.
 *
 * - Session helpers (Steam OpenID 2.0 login, hashed 30-day sessions in D1 `web_sessions`).
 * - D1 cache helpers (`web_cache`) and StoreBrowse art cache (`web_art`).
 * - Steam data access through the `guire-cloud` /steam proxy (API key never leaves guire-cloud).
 * - Library, achievements summary, friends and cloud (social) proxy helpers.
 */

// Versions/build metadata are injected at build time (apps/site/package.json + scripts/build-web-worker.mjs).
// No web version literal is duplicated in source.
export const APP_VERSION = typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : 'dev';
export const WEB_VERSION = typeof __WEB_VERSION__ === 'string' && __WEB_VERSION__ ? __WEB_VERSION__ : 'dev';
export const BUILD_COMMIT = typeof __BUILD_COMMIT__ === 'string' && __BUILD_COMMIT__ ? __BUILD_COMMIT__ : 'local';
export const BUILD_ID = typeof __BUILD_ID__ === 'string' && __BUILD_ID__ ? __BUILD_ID__ : 'dev';
export const SESSION_COOKIE = 'guire_web_session';
export const STATE_COOKIE = 'guire_web_state';
export const SESSION_TTL = 30 * 86400;
export const STATE_TTL = 10 * 60;
export const STEAM_PROXY_DEFAULT = 'https://guire-cloud.chiguiredigital.workers.dev/steam';
export const CLOUD_DEFAULT = 'https://guire-cloud.chiguiredigital.workers.dev';
export const ART_TTL = 14 * 86400;
export const OWNED_TTL = 10 * 60;
// Private libraries get a short negative cache so a user who flips Steam's "Game details" to
// public sees the fix quickly (the proxy cache for the empty Steam response lasts 60 s).
export const PRIVATE_LIBRARY_TTL = 90;
export const PROFILE_TTL = 10 * 60;
export const FRIENDS_TTL = 10 * 60;
export const FRIENDS_ROSTER_TTL = 10 * 60;
export const FRIENDS_PRESENCE_TTL = 60;
export const ACH_CATALOG_TTL = 12 * 3600;
export const PLAYER_ACH_TTL = 5 * 60;
export const APPDETAILS_TTL = 7 * 86400;
export const ACH_SUM_TTL = 10 * 60;
export const ACH_SUM_MAX_GAMES = 24;
export const ACH_LANG = 'spanish';
export const UI_LANGS = ['es', 'en', 'pt', 'fr', 'de'];

export const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  // Issue #69: HTTPS is enforced for guire.app (and the workers.dev API host) and matches the
  // published privacy/security policy. COOP isolates the top-level browsing context.
  'strict-transport-security': 'max-age=31536000; includeSubDomains; preload',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'cross-origin-opener-policy': 'same-origin',
};

export function nowSec() { return Math.floor(Date.now() / 1000); }
export function round1(n) { return Math.round(Number(n || 0) * 10) / 10; }

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...SECURITY_HEADERS,
      ...extra,
    },
  });
}

export function apiError(message, status = 400, code = null) {
  return json({ ok: false, error: message, ...(code ? { code } : {}) }, status);
}

export function redirect(location, extraHeaders = {}) {
  return new Response(null, {
    status: 302,
    headers: { location, 'cache-control': 'no-store', ...SECURITY_HEADERS, ...extraHeaders },
  });
}

export function parseCookies(request) {
  const out = {};
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const key = part.slice(0, i).trim();
    if (!key) continue;
    // Browsers send longer-path cookies first (RFC 6265 §5.4). Keep the first value so a stale
    // duplicate cookie at Path=/ cannot shadow the real one with the same name.
    if (!Object.prototype.hasOwnProperty.call(out, key)) out[key] = part.slice(i + 1).trim();
  }
  return out;
}

/** Every value sent for one cookie name (in header order). */
export function cookieValues(request, name) {
  const values = [];
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) values.push(part.slice(i + 1).trim());
  }
  return values;
}

/** Clears the OpenID state cookie on both the real path and a legacy duplicate path (see 0.2.1 notes). */
function stateClearCookies(url) {
  return [
    cookie(STATE_COOKIE, '', { path: '/api/auth', maxAge: 0, sameSite: 'Lax', secure: isSecure(url) }),
    cookie(STATE_COOKIE, '', { path: '/', maxAge: 0, sameSite: 'Lax', secure: isSecure(url) }),
  ];
}

function redirectWithCookies(location, cookies) {
  const headers = new Headers({ location, 'cache-control': 'no-store', ...SECURITY_HEADERS });
  for (const c of cookies) headers.append('set-cookie', c);
  return new Response(null, { status: 302, headers });
}

export function cookie(name, value, opts = {}) {
  const parts = [`${name}=${value}`, `Path=${opts.path || '/'}`, 'HttpOnly', `SameSite=${opts.sameSite || 'Lax'}`];
  if (opts.maxAge != null) parts.push(`Max-Age=${opts.maxAge}`);
  if (opts.secure) parts.push('Secure');
  if (opts.expires) parts.push(`Expires=${opts.expires}`);
  return parts.join('; ');
}

export function isSecure(url) { return url.protocol === 'https:'; }

export function validSteamId(value) { return /^\d{17}$/.test(String(value || '')); }

export function cleanInt(value, min, max, fallback = null) {
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizeText(value, max) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
}

export function sanitizeAssetUrl(value, max = 500) {
  const s = String(value == null ? '' : value).trim();
  return /^https:\/\/[^\s"'<>]+$/i.test(s) && s.length <= max ? s : null;
}

export function randomToken(prefix = '') {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return prefix + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(value) {
  const data = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------- rate limiting (best-effort per isolate) ----------
const RATE = new Map();
export function rateLimited(key, max, windowMs) {
  const now = Date.now();
  const hit = RATE.get(key);
  if (!hit || now - hit.at > windowMs) {
    RATE.set(key, { at: now, n: 1 });
    if (RATE.size > 5000) {
      for (const [k, v] of RATE) if (now - v.at > windowMs * 2) RATE.delete(k);
    }
    return false;
  }
  hit.n += 1;
  return hit.n > max;
}

export function clientKey(request) {
  return request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'local';
}

/**
 * Reads a JSON body counting real bytes from the stream (Content-Length cannot be spoofed or
 * omitted to bypass it), cancels the stream as soon as maxBytes is exceeded and requires
 * Content-Type: application/json (issue #75). Returns { data } or { error: Response }.
 */
export async function readJsonLimited(request, maxBytes = 65536) {
  const ct = String(request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (ct !== 'application/json') {
    return { error: apiError('Content-Type must be application/json', 415, 'unsupported_media_type') };
  }
  const lenHeader = request.headers.get('content-length');
  if (lenHeader != null) {
    const len = Number(lenHeader);
    if (Number.isFinite(len) && len > maxBytes) return { error: apiError('Request too large', 413, 'payload_too_large') };
  }
  const body = request.body;
  if (!body) return { error: apiError('Invalid JSON body', 400, 'invalid_input') };
  const reader = body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || !value.byteLength) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch { /* noop */ }
        return { error: apiError('Request too large', 413, 'payload_too_large') };
      }
      chunks.push(value);
    }
  } catch {
    return { error: apiError('Invalid request body', 400, 'invalid_input') };
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let text;
  try { text = new TextDecoder().decode(bytes); } catch { return { error: apiError('Invalid JSON body', 400, 'invalid_input') }; }
  if (!text.trim()) return { error: apiError('Invalid JSON body', 400, 'invalid_input') };
  try { return { data: JSON.parse(text) }; } catch { return { error: apiError('Invalid JSON body', 400, 'invalid_input') }; }
}

// ---------- D1 cache helpers ----------
export async function cacheRead(env, key, allowStale = false) {
  try {
    const row = await env.DB.prepare('SELECT v, expires_at FROM web_cache WHERE k = ?').bind(key).first();
    if (!row) return undefined;
    if (!allowStale && Number(row.expires_at) <= nowSec()) return undefined;
    try { return JSON.parse(row.v); } catch { return undefined; }
  } catch {
    return undefined;
  }
}

export async function cacheWrite(env, key, value, ttlSec) {
  try {
    await env.DB.prepare(
      'INSERT INTO web_cache (k, v, expires_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, expires_at = excluded.expires_at'
    ).bind(key, JSON.stringify(value), nowSec() + ttlSec).run();
    if (Math.random() < 0.015) {
      env.DB.prepare('DELETE FROM web_cache WHERE expires_at < ?').bind(nowSec() - 86400).run().catch(() => {});
    }
  } catch { /* cache is best effort */ }
}

// ---------- in-isolate memory + edge cache (hot path; keeps repeated reads off D1) ----------
const HOT_MEM = new Map();
function hotMemGet(key) {
  const e = HOT_MEM.get(key);
  if (!e) return undefined;
  if (Date.now() > e.exp) { HOT_MEM.delete(key); return undefined; }
  return e.v;
}
function hotMemSet(key, value, ttlSec) {
  if (HOT_MEM.size > 400) HOT_MEM.clear();
  HOT_MEM.set(key, { v: value, exp: Date.now() + Math.max(1, Number(ttlSec) || 1) * 1000 });
}
/** Drops hot entries by exact key or prefix (call after mutations that change cached values). */
export function hotDelete(prefix) {
  for (const k of [...HOT_MEM.keys()]) if (k === prefix || k.startsWith(prefix)) HOT_MEM.delete(k);
}
function edgeStore() {
  try { return typeof caches !== 'undefined' && caches.default ? caches.default : null; } catch { return null; }
}
export async function edgeGetJson(key) {
  const store = edgeStore();
  if (!store) return undefined;
  try {
    const res = await store.match(new Request('https://guire-cache.internal/' + key));
    if (!res) return undefined;
    return await res.json();
  } catch { return undefined; }
}
export async function edgeSetJson(key, value, ttlSec) {
  const store = edgeStore();
  if (!store) return;
  try {
    await store.put(new Request('https://guire-cache.internal/' + key), new Response(JSON.stringify(value), {
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `max-age=${Math.max(1, Math.round(ttlSec))}` },
    }));
  } catch { /* best effort */ }
}
/** Memory -> edge cache -> D1 cache read for hot payloads (dashboard, live, summaries). */
export async function hotRead(env, key, memTtlSec) {
  const mk = 'h:' + key;
  const mem = hotMemGet(mk);
  if (mem !== undefined) return mem;
  const edge = await edgeGetJson(mk);
  if (edge !== undefined) { hotMemSet(mk, edge, memTtlSec); return edge; }
  const d1 = await cacheRead(env, key);
  if (d1 !== undefined && d1 !== null) { hotMemSet(mk, d1, memTtlSec); return d1; }
  return undefined;
}
/** Writes a hot payload to memory + edge cache (+ optional D1 web_cache). */
export async function hotWrite(env, key, value, ttlSec, memTtlSec = ttlSec, d1 = true) {
  hotMemSet('h:' + key, value, memTtlSec);
  await edgeSetJson('h:' + key, value, ttlSec);
  if (d1) await cacheWrite(env, key, value, ttlSec);
}
/** Deletes a hot payload from memory and the local edge cache (D1 copy expires by TTL). */
export async function hotInvalidate(key) {
  const mk = 'h:' + key;
  HOT_MEM.delete(mk);
  const store = edgeStore();
  if (store) { try { await store.delete(new Request('https://guire-cache.internal/' + mk)); } catch { /* noop */ } }
}

/** Reads a fresh cached value or fetches, caches and falls back to stale data on failure.
 *  A short in-isolate memory layer sits in front of D1 so hot Steam proxies do not pay a D1 read per request. */
export async function cached(env, key, ttlSec, fetcher, staleOk = true) {
  const mk = 'c:' + key;
  const mem = hotMemGet(mk);
  if (mem !== undefined) return { data: mem, cached: true, stale: false };
  const hit = await cacheRead(env, key);
  if (hit !== undefined && hit !== null) { hotMemSet(mk, hit, ttlSec); return { data: hit, cached: true, stale: false }; }
  const fresh = await fetcher();
  if (fresh !== undefined && fresh !== null) {
    hotMemSet(mk, fresh, ttlSec);
    await cacheWrite(env, key, fresh, ttlSec);
    return { data: fresh, cached: false, stale: false };
  }
  if (staleOk) {
    const stale = await cacheRead(env, key, true);
    if (stale !== undefined && stale !== null) return { data: stale, cached: true, stale: true };
  }
  return { data: null, cached: false, stale: false };
}

// ---------- access control (private beta / public launch) ----------
const ACCESS_MEM_MS = 30 * 1000;
let accessMem = null;
export async function getAccess(env) {
  if (accessMem && Date.now() - accessMem.at < ACCESS_MEM_MS) return accessMem.value;
  let mode = 'private';
  let allowed = [];
  try {
    const row = await env.DB.prepare("SELECT v FROM config WHERE k = 'web_access'").first();
    if (row?.v) {
      const parsed = JSON.parse(row.v);
      if (parsed?.mode === 'public') mode = 'public';
      if (Array.isArray(parsed?.allowed)) allowed = parsed.allowed.map(String).filter(validSteamId);
    }
  } catch { /* defaults to private */ }
  const value = { mode, allowed, privateBeta: mode !== 'public' };
  accessMem = { at: Date.now(), value };
  return value;
}

export function accessAllows(access, steamid) {
  return access.mode === 'public' || access.allowed.includes(String(steamid));
}

// ---------- sessions ----------
export function webClientInfo(request) {
  const ua = String(request?.headers?.get('user-agent') || '').slice(0, 220);
  const chMobile = String(request?.headers?.get('sec-ch-ua-mobile') || '').trim();
  const chPlatform = String(request?.headers?.get('sec-ch-ua-platform') || '').replace(/"/g, '').slice(0, 40);
  const mobile = chMobile === '?1' || /Android|iPhone|iPad|iPod|Mobile|IEMobile|Opera Mini|Windows Phone/i.test(ua);
  return { platform: mobile ? 'mobile' : 'web', userAgent: ua, os: chPlatform, appVersion: String(WEB_VERSION || '').slice(0, 40) };
}

export async function createSession(env, steamid, client = null) {
  const token = randomToken('gws_');
  const hash = await sha256Hex(token);
  const now = nowSec();
  const expires = now + SESSION_TTL;
  const platform = client?.platform === 'mobile' ? 'mobile' : 'web';
  const userAgent = String(client?.userAgent || '').slice(0, 220) || null;
  const appVersion = String(client?.appVersion || '').slice(0, 40) || null;
  await env.DB.batch([
    env.DB.prepare('INSERT INTO web_sessions (token_hash, steamid, created_at, expires_at, platform, user_agent, app_version, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(hash, steamid, now, expires, platform, userAgent, appVersion, now),
    env.DB.prepare('DELETE FROM web_sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM web_auth_states WHERE expires_at < ?').bind(now),
    env.DB.prepare('INSERT INTO users (steamid, created_at) VALUES (?, ?) ON CONFLICT(steamid) DO NOTHING').bind(steamid, now),
    // Keep at most 20 browser sessions per account.
    env.DB.prepare('DELETE FROM web_sessions WHERE steamid = ? AND token_hash NOT IN (SELECT token_hash FROM web_sessions WHERE steamid = ? ORDER BY created_at DESC LIMIT 20)').bind(steamid, steamid),
  ]);
  return { token, expires };
}

const SESSION_MEM_MS = 30 * 1000;
const SESSION_MEM = new Map();
export async function sessionSteamId(request, env) {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE];
  if (!token || !token.startsWith('gws_')) return null;
  const hash = await sha256Hex(token);
  const now = nowSec();
  // Short in-isolate cache: every API call used to pay a D1 lookup for the same session hash.
  const mem = SESSION_MEM.get(hash);
  if (mem && mem.expires_at > now && Date.now() - mem.at < SESSION_MEM_MS) return mem.steamid;
  try {
    const row = await env.DB.prepare('SELECT steamid, expires_at FROM web_sessions WHERE token_hash = ?').bind(hash).first();
    if (!row || Number(row.expires_at) <= now || !validSteamId(row.steamid)) { SESSION_MEM.delete(hash); return null; }
    if (SESSION_MEM.size > 600) SESSION_MEM.clear();
    SESSION_MEM.set(hash, { steamid: String(row.steamid), expires_at: Number(row.expires_at), at: Date.now() });
    return String(row.steamid);
  } catch {
    return null;
  }
}

// ---------- time zone helpers ----------
export function validTimeZone(tz) {
  const s = String(tz || '').trim();
  if (!s) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: s }); return true; } catch { return false; }
}

export function tzToday(tz) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function tzDate(ts, tz) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Number(ts) * 1000));
  } catch {
    return new Date(Number(ts) * 1000).toISOString().slice(0, 10);
  }
}

export function tzYear(ts, tz) {
  try {
    return Number(new Intl.DateTimeFormat('en', { timeZone: tz || 'UTC', year: 'numeric' }).format(new Date(Number(ts) * 1000)));
  } catch {
    return new Date(Number(ts) * 1000).getUTCFullYear();
  }
}

// ---------- preferences (language + time zone) ----------
export function defaultLanguage(request) {
  const al = String(request?.headers?.get?.('accept-language') || '').toLowerCase();
  if (al.startsWith('es') || /(^|,)\s*es\b/.test(al)) return 'es';
  return 'en';
}

const PREFS_MEM_MS = 60 * 1000;
const PREFS_MEM = new Map();
export async function getPrefs(env, request, steamid) {
  const key = `web_prefs:${steamid || 'anon'}`;
  let stored = null;
  const mem = PREFS_MEM.get(key);
  if (mem && Date.now() - mem.at < PREFS_MEM_MS) stored = mem.value;
  if (!stored) {
    stored = {};
    try {
      const row = await env.DB.prepare('SELECT v FROM config WHERE k = ?').bind(key).first();
      if (row?.v) stored = JSON.parse(row.v) || {};
    } catch { /* defaults */ }
    if (PREFS_MEM.size > 600) PREFS_MEM.clear();
    PREFS_MEM.set(key, { at: Date.now(), value: stored });
  }
  const reqTz = request?.cf?.timezone;
  const fallbackTz = validTimeZone(reqTz) ? reqTz : 'UTC';
  return {
    language: UI_LANGS.includes(stored.language) ? stored.language : defaultLanguage(request),
    timezone: validTimeZone(stored.timezone) ? stored.timezone : '',
    systemTimezone: fallbackTz,
    timezoneCustom: validTimeZone(stored.timezone) && stored.timezone !== fallbackTz,
    widgetEnabled: stored.widgetEnabled !== false,
    webOnboardingDone: stored.webOnboardingDone === true,
  };
}

export async function savePrefs(env, steamid, patch) {
  const key = `web_prefs:${steamid || 'anon'}`;
  let stored = {};
  try {
    const row = await env.DB.prepare('SELECT v FROM config WHERE k = ?').bind(key).first();
    if (row?.v) stored = JSON.parse(row.v) || {};
  } catch { /* start fresh */ }
  if (patch.language !== undefined) stored.language = patch.language;
  if (patch.timezone !== undefined) stored.timezone = patch.timezone || '';
  if (patch.widgetEnabled !== undefined) stored.widgetEnabled = !!patch.widgetEnabled;
  if (patch.webOnboardingDone !== undefined) stored.webOnboardingDone = !!patch.webOnboardingDone;
  await env.DB.prepare('INSERT INTO config (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(key, JSON.stringify(stored)).run();
  PREFS_MEM.set(key, { at: Date.now(), value: stored });
  return stored;
}

export function effectiveTz(prefs) {
  return prefs?.timezone && validTimeZone(prefs.timezone) ? prefs.timezone : (prefs?.systemTimezone || 'UTC');
}

// ---------- guire-cloud proxy (service binding in production, public URL in local dev) ----------
export async function cloudCall(env, request, path, opts = {}) {
  const cookieHeader = request?.headers?.get?.('cookie') || '';
  const headers = { accept: 'application/json' };
  if (cookieHeader) headers.cookie = cookieHeader;
  if (opts.headers) Object.assign(headers, opts.headers);
  let body;
  if (opts.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = typeof opts.body === 'string' || opts.body instanceof Uint8Array ? opts.body : JSON.stringify(opts.body);
  }
  const method = (opts.method || 'GET').toUpperCase();
  try {
    if (env.CLOUD && typeof env.CLOUD.fetch === 'function') {
      return await env.CLOUD.fetch(`https://guire-cloud.internal${path}`, {
        method, headers, body, signal: AbortSignal.timeout(opts.timeoutMs || 15000),
      });
    }
    const base = String(env.CLOUD_BASE || CLOUD_DEFAULT).replace(/\/+$/, '');
    return await fetch(`${base}${path}`, {
      method, headers, body, signal: AbortSignal.timeout(opts.timeoutMs || 15000),
    });
  } catch (e) {
    return null;
  }
}

export async function cloudJson(env, request, path, opts = {}) {
  const res = await cloudCall(env, request, path, opts);
  if (!res) return { ok: false, status: 502, data: null, error: 'cloud_unavailable' };
  let data = null;
  try { data = await res.json(); } catch { /* non JSON */ }
  return { ok: !!res.ok, status: res.status, data, error: res.ok ? null : (data?.error || `cloud_${res.status}`), res };
}

// ---------- Steam (through the existing Güire Cloud proxy) ----------
export async function steamGet(env, path, params = {}, opts = {}) {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) query.set(k, String(v));
  }
  if (!query.has('format')) query.set('format', 'json');
  const qs = query.toString();
  try {
    let res;
    if (env.CLOUD && typeof env.CLOUD.fetch === 'function') {
      res = await env.CLOUD.fetch(`https://guire-cloud.internal/steam${path}?${qs}`, {
        headers: { accept: 'application/json', 'x-guire-internal': 'web' },
        signal: AbortSignal.timeout(12000),
      });
    } else {
      const base = String(env.STEAM_PROXY_BASE || STEAM_PROXY_DEFAULT).replace(/\/+$/, '');
      res = await fetch(`${base}${path}?${qs}`, {
        headers: { accept: 'application/json', 'user-agent': `Guire-Web/${WEB_VERSION} (+https://guire.app)` },
        signal: AbortSignal.timeout(12000),
      });
    }
    if (!res.ok) {
      // Some Steam endpoints report expected states (private game details, no stats) as 400/403
      // JSON bodies; callers that need the reason opt in via allowErrorBody.
      if (opts.allowErrorBody) {
        try { return await res.json(); } catch { /* fall through */ }
      }
      return null;
    }
    return await res.json();
  } catch (e) {
    console.warn('[web] steam proxy error', path, e?.message || e);
    return null;
  }
}

// ---------- profile ----------
export function normalizeProfile(p) {
  if (!p || !validSteamId(p.steamid)) return null;
  const avatar = String(p.avatarfull || p.avatarmedium || p.avatar || '');
  return {
    steamid: String(p.steamid),
    personaName: normalizeText(p.personaname || 'Steam user', 80) || 'Steam user',
    avatarUrl: /^https:\/\/[^\s"'<>]+$/i.test(avatar) ? avatar : null,
    profileUrl: /^https:\/\/steamcommunity\.com\/[^\s"'<>]+$/i.test(String(p.profileurl || '')) ? String(p.profileurl) : `https://steamcommunity.com/profiles/${p.steamid}`,
    countryCode: /^[A-Z]{2}$/i.test(String(p.loccountrycode || '')) ? String(p.loccountrycode).toUpperCase() : null,
    accountCreated: Number(p.timecreated) > 0 ? Number(p.timecreated) : null,
    personaState: Number(p.personastate ?? 0) || 0,
    gameExtraInfo: p.gameextrainfo ? normalizeText(p.gameextrainfo, 120) : null,
    gameId: p.gameid ? String(p.gameid) : null,
    lastLogOff: Number(p.lastlogoff) > 0 ? Number(p.lastlogoff) : null,
    communityVisibility: Number(p.communityvisibilitystate ?? 0) || 0,
  };
}

export async function getProfile(env, steamid) {
  const key = `profile:v1:${steamid}`;
  const res = await cached(env, key, PROFILE_TTL, async () => {
    const j = await steamGet(env, '/ISteamUser/GetPlayerSummaries/v0002/', { steamids: steamid });
    const p = (j?.response?.players || []).find((x) => String(x?.steamid) === steamid);
    return normalizeProfile(p);
  });
  return res.data;
}

export async function getProfileLoose(env, steamid) {
  let profile = await getProfile(env, steamid).catch(() => null);
  if (!profile) {
    const stale = await cacheRead(env, `profile:v1:${steamid}`, true);
    profile = stale || {
      steamid, personaName: 'Steam user', avatarUrl: null, profileUrl: `https://steamcommunity.com/profiles/${steamid}`,
      countryCode: null, accountCreated: null, personaState: 0, gameExtraInfo: null, gameId: null, lastLogOff: null, communityVisibility: 0,
    };
  }
  return profile;
}

// ---------- owned games ----------
export function normalizeOwned(g) {
  const appid = Number(g?.appid);
  if (!Number.isInteger(appid) || appid <= 0 || appid >= 900000000) return null;
  return {
    appid,
    name: normalizeText(g?.name || `App ${appid}`, 200),
    playtimeMinutes: Math.max(0, Math.round(Number(g?.playtime_forever) || 0)),
    playtime2Weeks: Math.max(0, Math.round(Number(g?.playtime_2weeks) || 0)),
    lastPlayed: Math.max(0, Math.round(Number(g?.rtime_last_played) || 0)),
    iconHash: String(g?.img_icon_url || '').replace(/[^a-f0-9]/gi, '') || null,
  };
}

export async function getOwned(env, steamid) {
  const key = `owned:v1:${steamid}`;
  const res = await cached(env, key, OWNED_TTL, async () => {
    const j = await steamGet(env, '/IPlayerService/GetOwnedGames/v0001/', {
      steamid, include_appinfo: 1, include_played_free_games: 1, format: 'json',
    });
    if (!j || !j.response) return null;
    if (Array.isArray(j.response.games)) {
      const out = [];
      for (const g of j.response.games) {
        const n = normalizeOwned(g);
        if (n) out.push(n);
      }
      return { games: out, gameCount: Number(j.response.game_count) || out.length };
    }
    if (j.response.game_count !== undefined) return { games: [], gameCount: Number(j.response.game_count) || 0 };
    // Steam answers HTTP 200 with {"response":{}} when "Game details" is private (even if the
    // profile itself is public). Keep that distinct from a transient Steam failure (null) so the
    // API can return a clear private-profile error instead of a 502 server error.
    return { games: [], gameCount: 0, private: true };
  });
  if (res.data && res.data.private) {
    hotMemSet('c:' + key, res.data, PRIVATE_LIBRARY_TTL);
    await cacheWrite(env, key, res.data, PRIVATE_LIBRARY_TTL);
  }
  return res.data;
}

// ---------- art (StoreBrowse, batched + cached in web_art) ----------
export function storeAssetUrl(item, key) {
  const assets = item?.assets;
  const fmt = assets?.asset_url_format;
  const rel = assets?.[key];
  if (!fmt || typeof fmt !== 'string' || !rel || typeof rel !== 'string') return null;
  if (/^https?:\/\//i.test(rel)) return rel;
  if (fmt.includes('..') || rel.includes('..')) return null;
  return `https://shared.akamai.steamstatic.com/store_item_assets/${fmt.replace('${FILENAME}', rel)}`;
}

export function fallbackArt(appid, name = '') {
  return {
    appid: Number(appid),
    name: name || `App ${appid}`,
    cover: `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`,
    card: `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`,
    hero: `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_hero.jpg`,
    header: `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`,
    summary: '',
    reviewLabel: null,
    reviewPct: null,
    reviewCount: null,
    reviewScore: null,
    fallback: true,
  };
}

export function mapStoreBrowseItem(item) {
  const appid = Number(item?.appid);
  if (!Number.isInteger(appid) || appid <= 0) return null;
  const review = item?.reviews?.summary_filtered || item?.reviews?.summary_language_specific || null;
  const score = review && Number.isFinite(Number(review.review_score)) && Number(review.review_score) >= 1 && Number(review.review_score) <= 9
    ? Number(review.review_score) : null;
  return {
    appid,
    name: normalizeText(item?.name || '', 200) || `App ${appid}`,
    cover: storeAssetUrl(item, 'library_capsule') || storeAssetUrl(item, 'library_capsule_2x') || `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`,
    card: storeAssetUrl(item, 'header_2x') || storeAssetUrl(item, 'header') || storeAssetUrl(item, 'library_hero') || `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`,
    hero: storeAssetUrl(item, 'library_hero') || storeAssetUrl(item, 'library_hero_2x') || storeAssetUrl(item, 'raw_page_background') || storeAssetUrl(item, 'header') || `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`,
    header: storeAssetUrl(item, 'header') || storeAssetUrl(item, 'header_2x') || storeAssetUrl(item, 'library_hero') || `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`,
    summary: normalizeText(item?.basic_info?.short_description || '', 1200),
    reviewLabel: review?.review_score_label ? normalizeText(review.review_score_label, 60) : null,
    reviewPct: review && Number.isFinite(Number(review.percent_positive)) ? Number(review.percent_positive) : null,
    reviewCount: review && Number.isFinite(Number(review.review_count)) ? Number(review.review_count) : null,
    reviewScore: score,
    fetchedAt: nowSec(),
  };
}

const REVIEW_LABEL_SCORE = [
  [/overwhelmingly positive|extremadamente positivas/i, 9],
  [/very positive|muy positivas/i, 8],
  [/^positive|positivas/i, 7],
  [/mostly positive|mayormente positivas/i, 6],
  [/mixed|variadas/i, 5],
  [/mostly negative|mayormente negativas/i, 4],
  [/^negative|negativas/i, 3],
  [/very negative|muy negativas/i, 2],
  [/overwhelmingly negative|extremadamente negativas/i, 1],
];

export function reviewScoreFromLabel(label) {
  const s = String(label || '').trim();
  for (const [re, score] of REVIEW_LABEL_SCORE) if (re.test(s)) return score;
  return null;
}

export async function resolveArt(env, rawAppids) {
  const ids = [...new Set((rawAppids || []).map(Number).filter((id) => Number.isInteger(id) && id > 0 && id < 900000000))];
  const out = new Map();
  if (!ids.length) return out;
  const cutoff = nowSec() - ART_TTL;
  // One D1 read for the whole batch (json_each avoids chunked IN lists). Falls back to chunks on old DBs.
  let rows = { results: [] };
  try {
    rows = await env.DB.prepare(
      `SELECT appid, name, cover, card, hero, header, summary, review_label, review_pct, review_count, review_score, fetched_at
       FROM web_art WHERE appid IN (SELECT value FROM json_each(?)) AND fetched_at >= ?`
    ).bind(JSON.stringify(ids), cutoff).all();
  } catch {
    try {
      rows = await env.DB.prepare(
        `SELECT appid, name, cover, card, hero, header, summary, review_label, review_pct, review_count, fetched_at
         FROM web_art WHERE appid IN (SELECT value FROM json_each(?)) AND fetched_at >= ?`
      ).bind(JSON.stringify(ids), cutoff).all();
    } catch { rows = { results: [] }; }
  }
  if (!(rows.results || []).length && ids.length > 1) {
    // json_each unavailable (very old SQLite): read in chunks of 80.
    for (let i = 0; i < ids.length; i += 80) {
      const chunk = ids.slice(i, i + 80);
      const ph = chunk.map(() => '?').join(',');
      try {
        const r = await env.DB.prepare(
          `SELECT appid, name, cover, card, hero, header, summary, review_label, review_pct, review_count, fetched_at
           FROM web_art WHERE appid IN (${ph}) AND fetched_at >= ?`
        ).bind(...chunk, cutoff).all();
        rows.results.push(...(r.results || []));
      } catch { /* ignore */ }
    }
  }
  for (const r of rows.results || []) {
    out.set(Number(r.appid), {
      appid: Number(r.appid), name: r.name || '', cover: r.cover, card: r.card, hero: r.hero, header: r.header,
      summary: r.summary || '', reviewLabel: r.review_label || null,
      reviewPct: r.review_pct == null ? null : Number(r.review_pct),
      reviewCount: r.review_count == null ? null : Number(r.review_count),
      reviewScore: r.review_score == null ? reviewScoreFromLabel(r.review_label) : Number(r.review_score),
      fallback: false,
    });
  }
  const missing = ids.filter((id) => !out.has(id));
  for (let i = 0; i < missing.length; i += 50) {
    const chunk = missing.slice(i, i + 50);
    const input = JSON.stringify({
      ids: chunk.map((appid) => ({ appid })),
      context: { country_code: 'PE', language: 'spanish', steam_realm: 1 },
      data_request: { include_assets: true, include_basic_info: true, include_reviews: true },
    });
    const j = await steamGet(env, '/IStoreBrowseService/GetItems/v1/', { input_json: input });
    const items = Array.isArray(j?.response?.store_items) ? j.response.store_items : [];
    const mapped = [];
    for (const it of items) {
      const m = mapStoreBrowseItem(it);
      if (m) mapped.push(m);
    }
    if (mapped.length) {
      const now = nowSec();
      const stmts = mapped.map((m) => env.DB.prepare(
        `INSERT INTO web_art (appid, name, cover, card, hero, header, summary, review_label, review_pct, review_count, review_score, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(appid) DO UPDATE SET name = excluded.name, cover = excluded.cover, card = excluded.card,
           hero = excluded.hero, header = excluded.header, summary = excluded.summary,
           review_label = excluded.review_label, review_pct = excluded.review_pct,
           review_count = excluded.review_count, review_score = excluded.review_score, fetched_at = excluded.fetched_at`
      ).bind(m.appid, m.name, m.cover, m.card, m.hero, m.header, m.summary, m.reviewLabel, m.reviewPct, m.reviewCount, m.reviewScore, now));
      await env.DB.batch(stmts).catch(async () => {
        // Fallback for databases without review_score.
        const legacy = mapped.map((m) => env.DB.prepare(
          `INSERT OR REPLACE INTO web_art (appid, name, cover, card, hero, header, summary, review_label, review_pct, review_count, fetched_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(m.appid, m.name, m.cover, m.card, m.hero, m.header, m.summary, m.reviewLabel, m.reviewPct, m.reviewCount, now));
        await env.DB.batch(legacy).catch(() => {});
      });
      for (const m of mapped) out.set(m.appid, m);
    }
  }
  for (const id of ids) if (!out.has(id)) out.set(id, fallbackArt(id));
  return out;
}

// ---------- app details (Steam store, public endpoint) ----------
export async function getAppDetails(env, appid) {
  const key = `appdetails:v1:${appid}:es`;
  const res = await cached(env, key, APPDETAILS_TTL, async () => {
    try {
      const u = new URL('https://store.steampowered.com/api/appdetails');
      u.searchParams.set('appids', String(appid));
      u.searchParams.set('l', 'spanish');
      u.searchParams.set('cc', 'PE');
      const r = await fetch(u.toString(), {
        headers: { accept: 'application/json', 'user-agent': `Guire-Web/${WEB_VERSION} (+https://guire.app)` },
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) return null;
      const j = await r.json();
      const entry = j?.[String(appid)];
      const d = entry?.success ? entry.data : null;
      if (!d) return null;
      return {
        name: normalizeText(d.name || '', 200),
        shortDescription: normalizeText(d.short_description || '', 1200),
        about: normalizeText(String(d.about_the_game || '').replace(/<[^>]+>/g, ' '), 2400),
        genres: (Array.isArray(d.genres) ? d.genres : []).map((g) => normalizeText(g?.description || '', 40)).filter(Boolean).slice(0, 8),
        categories: (Array.isArray(d.categories) ? d.categories : []).map((g) => normalizeText(g?.description || '', 60)).filter(Boolean).slice(0, 24),
        releaseDate: d.release_date?.coming_soon ? null : (normalizeText(d.release_date?.date || '', 40) || null),
        comingSoon: !!d.release_date?.coming_soon,
        developers: (Array.isArray(d.developers) ? d.developers : []).map((x) => normalizeText(x, 80)).filter(Boolean).slice(0, 6),
        publishers: (Array.isArray(d.publishers) ? d.publishers : []).map((x) => normalizeText(x, 80)).filter(Boolean).slice(0, 6),
        website: /^https:\/\/[^\s"'<>]+$/i.test(String(d.website || '')) ? String(d.website) : null,
        screenshots: (Array.isArray(d.screenshots) ? d.screenshots : []).slice(0, 8).map((s) => String(s.path_thumbnail || s.path_full || '')).filter((u) => /^https:\/\//i.test(u)),
      };
    } catch {
      return null;
    }
  });
  return res.data;
}

// ---------- achievements ----------
const ACH_ICON_BASE = 'https://media.steampowered.com/steamcommunity/public/images/apps';

export function achIconUrl(appid, value) {
  const s = String(value || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('//')) return `https:${s}`;
  return `${ACH_ICON_BASE}/${appid}/${s}`;
}

export function toNumberOrNull(v) {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export async function getAchievementCatalog(env, appid) {
  const key = `achcat:v1:${appid}:${ACH_LANG}`;
  const res = await cached(env, key, ACH_CATALOG_TTL, async () => {
    const j = await steamGet(env, '/IPlayerService/GetGameAchievements/v0001/', { appid, language: ACH_LANG });
    const r = j?.response;
    if (r && Array.isArray(r.achievements) && r.achievements.length) {
      const achievements = [];
      for (const a of r.achievements) {
        const apiname = String(a?.internal_name || '');
        if (!apiname) continue;
        achievements.push({
          apiname,
          name: normalizeText(a?.localized_name || apiname, 120) || apiname,
          description: normalizeText(a?.localized_desc || '', 400),
          hidden: !!a?.hidden,
          icon: achIconUrl(appid, a?.icon),
          iconGray: achIconUrl(appid, a?.icon_gray),
          globalPercent: toNumberOrNull(a?.player_percent_unlocked),
          groupId: Number(a?.groupid || 0) || 0,
          archived: !!a?.archived,
        });
      }
      const groups = (Array.isArray(r.groups) ? r.groups : []).map((g) => ({
        groupId: Number(g?.groupid || 0) || 0,
        name: normalizeText(g?.localized_name || '', 80),
        dlcAppid: Number(g?.dlcappid || 0) || 0,
        order: Number(g?.order || 0) || 0,
      })).filter((g) => g.groupId > 0 || g.name);
      return { achievements, groups };
    }
    // Legacy fallback: schema + global percentages. If Steam did not answer at all, do not cache emptiness.
    const [schemaJ, globalsJ] = await Promise.all([
      steamGet(env, '/ISteamUserStats/GetSchemaForGame/v2/', { appid, l: ACH_LANG }),
      steamGet(env, '/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v0002/', { gameid: appid }),
    ]);
    const schema = schemaJ?.game?.availableGameStats?.achievements;
    const globals = new Map();
    for (const g of globalsJ?.achievementpercentages?.achievements || []) {
      if (g?.name) globals.set(String(g.name), Number(g.percent));
    }
    if (!Array.isArray(schema) || !schema.length) {
      if (!schemaJ) return null;
      return { achievements: [], groups: [] };
    }
    return {
      achievements: schema.map((a) => ({
        apiname: String(a?.name || ''),
        name: normalizeText(a?.displayName || a?.name || '', 120),
        description: normalizeText(a?.description || '', 400),
        hidden: a?.hidden === 1 || a?.hidden === true,
        icon: achIconUrl(appid, a?.icon),
        iconGray: achIconUrl(appid, a?.icongray),
        globalPercent: Number.isFinite(globals.get(String(a?.name))) ? globals.get(String(a?.name)) : null,
        groupId: 0,
        archived: false,
      })).filter((a) => a.apiname),
      groups: [],
    };
  });
  return res.data || null;
}

export async function getPlayerAchievements(env, steamid, appid) {
  const key = `pach:v2:${steamid}:${appid}`;
  // Only cache successful player lists: a privacy change to Public must be picked up on the next
  // detail load instead of waiting for a negative cache entry to expire.
  const hit = await cacheRead(env, key);
  if (hit && hit.ok === true && Array.isArray(hit.achievements)) return hit;
  const j = await steamGet(env, '/ISteamUserStats/GetPlayerAchievements/v0001/', { steamid, appid, l: ACH_LANG }, { allowErrorBody: true });
  const stats = j?.playerstats;
  if (stats && Array.isArray(stats.achievements)) {
    const out = {
      ok: true,
      achievements: stats.achievements.map((a) => ({
        apiname: String(a?.apiname || ''),
        achieved: Number(a?.achieved) === 1,
        unlocktime: Number(a?.unlocktime) > 0 ? Number(a.unlocktime) : null,
      })).filter((a) => a.apiname),
    };
    await cacheWrite(env, key, out, PLAYER_ACH_TTL);
    return out;
  }
  const error = String(stats?.error || '').toLowerCase();
  if (/not public|private|profile/.test(error)) return { ok: false, reason: 'private' };
  if (/no stats|does not have stats|no achievements|no stats for/i.test(error)) return { ok: false, reason: 'no_stats' };
  return { ok: false, reason: 'unavailable' };
}

export async function getGameAchievements(env, steamid, appid) {
  const [catalog, player] = await Promise.all([
    getAchievementCatalog(env, appid),
    getPlayerAchievements(env, steamid, appid),
  ]);
  if (!catalog) {
    return { available: false, private: !player.ok && player.reason === 'private', reason: player.ok ? 'unavailable' : (player.reason || 'unavailable'), earned: 0, total: 0, percent: 0, items: [], groups: [] };
  }
  const totalInCatalog = catalog.achievements.length;
  if (!totalInCatalog) {
    return { available: false, private: !player.ok && player.reason === 'private', reason: player.ok ? 'no_achievements' : (player.reason || 'no_achievements'), earned: 0, total: 0, percent: 0, items: [], groups: [] };
  }
  // The game has achievements; without a public player list we still show the catalog as locked.
  const byName = new Map((player.achievements || []).map((a) => [a.apiname, a]));
  const groupById = new Map((catalog.groups || []).map((g) => [g.groupId, g]));
  const items = catalog.achievements.filter((a) => !a.archived).map((a) => {
    const mine = player.ok ? byName.get(a.apiname) : null;
    const achieved = !!mine?.achieved;
    const group = groupById.get(a.groupId);
    return {
      ...a,
      achieved,
      unlocktime: mine?.unlocktime || null,
      groupName: group?.name || '',
      description: a.hidden && !achieved && !a.description ? '' : a.description,
    };
  });
  const total = items.length;
  const earned = items.filter((a) => a.achieved).length;
  return {
    available: true,
    private: !player.ok && player.reason === 'private',
    reason: player.ok ? null : (player.reason || 'unavailable'),
    earned,
    total,
    percent: total ? Math.round((earned / total) * 1000) / 10 : 0,
    groups: (catalog.groups || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0)),
    items,
  };
}

// ---- Desktop snapshots (guire-cloud 1.5.29): canonical library + achievements data from the desktop ----
// The desktop app is the sync engine: it uploads a library snapshot (genres, flags, art, prices,
// review summaries) and per-game achievement state. Reading these makes the web 1:1 with desktop.
// An isolate memory cache avoids re-reading the (large) JSON on every request; a tiny metadata
// query checks whether the snapshot changed.
const LIB_SNAP_MEM = new Map();
const ACH_STATE_MEM = new Map();

export async function getLibrarySnapshot(env, steamid) {
  try {
    const meta = await env.DB.prepare('SELECT hash, updated_at, length(data) AS len FROM library_snapshots WHERE steamid = ?').bind(steamid).first();
    if (!meta || !meta.hash) { LIB_SNAP_MEM.delete(steamid); return null; }
    const mem = LIB_SNAP_MEM.get(steamid);
    if (mem && mem.hash === meta.hash) return mem.data;
    const row = await env.DB.prepare('SELECT data FROM library_snapshots WHERE steamid = ?').bind(steamid).first();
    if (!row?.data) return null;
    let data = null;
    try { data = JSON.parse(row.data); } catch { data = null; }
    if (!data || !Array.isArray(data.games)) return null;
    if (LIB_SNAP_MEM.size > 200) LIB_SNAP_MEM.clear();
    LIB_SNAP_MEM.set(steamid, { hash: meta.hash, data });
    return data;
  } catch { return null; }
}

export async function getAchState(env, steamid) {
  try {
    const meta = await env.DB.prepare(
      'SELECT COUNT(*) AS n, COALESCE(SUM(earned), 0) AS e, COALESCE(SUM(total), 0) AS t, COALESCE(MAX(updated_at), 0) AS mx FROM achievement_state WHERE steamid = ?'
    ).bind(steamid).first();
    if (!meta || !Number(meta.n)) return null;
    const sig = `${meta.n}:${meta.e}:${meta.t}:${meta.mx}`;
    const mem = ACH_STATE_MEM.get(steamid);
    if (mem && mem.sig === sig) return mem.state;
    const res = await env.DB.prepare(
      'SELECT appid, total, earned, last_unlock, next_json, unlocks_json FROM achievement_state WHERE steamid = ?'
    ).bind(steamid).all();
    const apps = {};
    for (const r of res.results || []) {
      const appid = Number(r.appid);
      if (!appid) continue;
      const total = Number(r.total || 0);
      const earned = Math.min(total, Number(r.earned || 0));
      let nextAchievement = null;
      try { nextAchievement = r.next_json ? JSON.parse(r.next_json) : null; } catch { nextAchievement = null; }
      let items = [];
      try { items = r.unlocks_json ? JSON.parse(r.unlocks_json) : []; } catch { items = []; }
      if (!Array.isArray(items)) items = [];
      const unlocked = items
        .filter((u) => u && u.apiname && Number(u.unlockTime || 0) > 0)
        .map((u) => [String(u.apiname), Number(u.unlockTime)]);
      apps[appid] = {
        earned, total, pct: total > 0 ? Math.round((earned / total) * 1000) / 10 : 0,
        lastUnlock: Number(r.last_unlock || 0) || null,
        nextAchievement, unlocked, unlockItems: items,
      };
    }
    const state = { apps, snapshot: true };
    if (ACH_STATE_MEM.size > 200) ACH_STATE_MEM.clear();
    ACH_STATE_MEM.set(steamid, { sig, state });
    return state;
  } catch { return null; }
}

/**
 * Achievement summary for the user. Prefers the desktop snapshot (exact 1:1 with the desktop app,
 * every game with achievements). Only when no snapshot exists (desktop never synced) it falls back
 * to computing the top played games live from Steam.
 * Shape: { apps: { [appid]: { earned, total, pct, lastUnlock, unlocked: [[apiname, unlockTime]], nextAchievement, unlockItems } } }
 */
export async function getAchSummary(env, steamid, lib) {
  const snap = await getAchState(env, steamid);
  if (snap && Object.keys(snap.apps).length) return snap;
  const key = `achsum:v1:${steamid}`;
  const hit = await cacheRead(env, key);
  if (hit && hit.apps) return hit;
  const candidates = (lib?.games || [])
    .filter((g) => g.playtimeMinutes >= 30)
    .slice()
    .sort((a, b) => b.playtimeMinutes - a.playtimeMinutes)
    .slice(0, ACH_SUM_MAX_GAMES);
  const apps = {};
  let cursor = 0;
  async function worker() {
    while (cursor < candidates.length) {
      const g = candidates[cursor++];
      try {
        const ach = await getGameAchievements(env, steamid, g.appid);
        if (!ach.available || !ach.total || ach.private) continue;
        const unlocked = [];
        for (const it of ach.items) if (it.achieved && it.unlocktime) unlocked.push([it.apiname, Number(it.unlocktime)]);
        let last = 0;
        for (const [, t] of unlocked) if (t > last) last = t;
        apps[g.appid] = { earned: ach.earned, total: ach.total, pct: ach.percent, lastUnlock: last || null, unlocked };
      } catch { /* skip this game */ }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, candidates.length) }, () => worker()));
  const data = { apps, computedAt: nowSec(), scanned: candidates.length };
  if (Object.keys(apps).length || candidates.length === 0) await cacheWrite(env, key, data, ACH_SUM_TTL);
  else {
    // Every Steam call failed (transient). Keep a short negative cache so Home does not retry in a loop.
    await cacheWrite(env, key, data, 60);
  }
  return data;
}

export async function getAchSummaryCached(env, steamid) {
  const snap = await getAchState(env, steamid);
  if (snap && Object.keys(snap.apps).length) return snap;
  const hit = await cacheRead(env, `achsum:v1:${steamid}`, true);
  return hit && hit.apps ? hit : { apps: {} };
}

export function completionFor(summary, appid) {
  const a = summary?.apps?.[Number(appid)];
  if (!a || !a.total) return null;
  return { earned: a.earned, total: a.total, pct: a.pct };
}

// ---------- friends ----------
async function fetchFriendSummaries(env, ids) {
  const players = [];
  for (let i = 0; i < ids.length; i += 100) {
    const j = await steamGet(env, '/ISteamUser/GetPlayerSummaries/v0002/', { steamids: ids.slice(i, i + 100).join(',') });
    players.push(...(j?.response?.players || []));
  }
  if (!players.length) return null;
  return players.map((p) => normalizeProfile(p)).filter(Boolean);
}

/**
 * Friend roster (10 min cache) + live Steam presence (60 s cache): persona state, current game,
 * last logoff and visibility stay fresh without re-downloading the friend list every minute.
 * `opts.fresh` forces a new presence read (manual Actualizar) and keeps the previous one if Steam fails.
 */
export async function getFriends(env, steamid, opts = {}) {
  const rosterKey = `friendsroster:v1:${steamid}`;
  const rosterRes = await cached(env, rosterKey, FRIENDS_ROSTER_TTL, async () => {
    const list = await steamGet(env, '/ISteamUser/GetFriendList/v0001/', { steamid, relationship: 'friend' });
    if (!list) return null;
    if (!list?.friendslist && !list?.response) return { private: true, friends: [] };
    const raw = (Array.isArray(list?.friendslist?.friends) ? list.friendslist.friends : [])
      .map((f) => ({ id: String(f?.steamid || ''), since: Number(f?.friend_since) || null }))
      .filter((f) => validSteamId(f.id));
    return { private: false, friends: raw };
  });
  const roster = rosterRes.data;
  if (!roster) return { private: true, friends: [] };
  if (roster.private || !roster.friends?.length) return { private: !!roster.private, friends: [] };
  const ids = roster.friends.map((f) => f.id);
  const since = new Map(roster.friends.map((f) => [f.id, f.since]));
  const presKey = `friendspresence:v1:${steamid}`;
  let players = null;
  if (opts.fresh) {
    players = await fetchFriendSummaries(env, ids);
    if (players && players.length) await cacheWrite(env, presKey, { players, at: nowSec() }, FRIENDS_PRESENCE_TTL);
    else players = (await cacheRead(env, presKey, true))?.players || [];
  } else {
    const hit = await cacheRead(env, presKey);
    if (hit && Array.isArray(hit.players)) players = hit.players;
    else {
      players = await fetchFriendSummaries(env, ids);
      if (players && players.length) await cacheWrite(env, presKey, { players, at: nowSec() }, FRIENDS_PRESENCE_TTL);
      else players = (await cacheRead(env, presKey, true))?.players || [];
    }
  }
  const byId = new Map((players || []).map((p) => [String(p.steamid), p]));
  const friends = ids.map((id) => byId.get(id)).filter(Boolean).map((p) => ({
    steamid: p.steamid,
    personaName: p.personaName,
    avatarUrl: p.avatarUrl,
    profileUrl: p.profileUrl,
    personaState: p.personaState,
    gameExtraInfo: p.gameExtraInfo,
    gameId: p.gameId,
    lastLogOff: p.lastLogOff,
    communityVisibility: p.communityVisibility,
    friendSince: since.get(p.steamid) || null,
  }));
  friends.sort((a, b) => {
    const as = a.friendSince == null ? Number.MAX_SAFE_INTEGER : a.friendSince;
    const bs = b.friendSince == null ? Number.MAX_SAFE_INTEGER : b.friendSince;
    if (as !== bs) return as - bs;
    return a.personaName.localeCompare(b.personaName, 'es', { sensitivity: 'base' });
  });
  return { private: false, friends };
}

export async function getFriendIds(env, steamid) {
  const data = await getFriends(env, steamid);
  return (data.friends || []).map((f) => f.steamid);
}

// ---------- library with art ----------
export function libGameFromOwned(g, art) {
  const a = art || fallbackArt(g.appid, g.name);
  const iconUrl = g.iconHash ? `https://media.steampowered.com/steamcommunity/public/images/apps/${g.appid}/${g.iconHash}.jpg` : null;
  return {
    appid: g.appid,
    name: (a.name && !a.fallback) ? a.name : g.name,
    iconUrl,
    coverImage: a.cover || null,
    cardImage: a.card || null,
    headerImage: a.header || null,
    heroImage: a.hero || null,
    genres: [],
    playtimeMinutes: g.playtimeMinutes,
    playtime2WeeksMinutes: g.playtime2Weeks,
    playtimeHours: round1(g.playtimeMinutes / 60),
    lastPlayed: g.lastPlayed || null,
    summary: a.summary || '',
    reviewLabel: a.reviewLabel || null,
    reviewPct: a.reviewPct == null ? null : a.reviewPct,
    reviewCount: a.reviewCount == null ? null : a.reviewCount,
    reviewScore: a.reviewScore == null ? reviewScoreFromLabel(a.reviewLabel) : a.reviewScore,
  };
}

/**
 * Full library sorted by playtime (like the desktop library). Prefers the desktop snapshot (same
 * 375 rows with genres, flags, official art, prices and review summaries as the desktop app);
 * without a snapshot it falls back to the live Steam library + StoreBrowse art.
 */
export async function getLibrary(env, steamid) {
  const snap = await getLibrarySnapshot(env, steamid).catch(() => null);
  if (snap && Array.isArray(snap.games) && snap.games.length) {
    const currency = String(snap.currency || 'USD');
    const games = snap.games.map((s) => {
      const minutes = Math.max(0, Number(s.playtimeMinutes || 0));
      return {
        appid: Number(s.appid), name: s.name || `App ${s.appid}`, iconUrl: s.iconUrl || null,
        coverImage: s.coverImage || null, cardImage: s.cardImage || null, headerImage: s.headerImage || null, heroImage: s.heroImage || null,
        genres: Array.isArray(s.genres) ? s.genres : [], categories: Array.isArray(s.categories) ? s.categories : [],
        shortDescription: s.shortDescription || '', releaseDate: s.releaseDate || null,
        isFree: !!s.isFree, isFamily: !!s.isFamily, hasStats: !!s.hasStats,
        priceCents: s.priceCents == null ? null : Number(s.priceCents), priceCurrency: s.priceCurrency || currency,
        priceInitialCents: s.priceInitialCents == null ? null : Number(s.priceInitialCents), discountPercent: Number(s.discountPercent || 0),
        playtimeMinutes: minutes, playtime2WeeksMinutes: Math.max(0, Number(s.playtime2WeeksMinutes || 0)),
        playtimeHours: round1(minutes / 60), lastPlayed: Number(s.lastPlayed || 0) || null,
        summary: s.shortDescription || '',
        reviewLabel: s.review?.label || null, reviewPct: s.review && s.review.pct != null ? Number(s.review.pct) : null,
        reviewCount: s.review && s.review.total != null ? Number(s.review.total) : null,
        reviewScore: s.review && s.review.score != null ? Number(s.review.score) : null,
        fromSnapshot: true,
      };
    });
    games.sort((a, b) => b.playtimeMinutes - a.playtimeMinutes || a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
    return { games, gameCount: games.length, snapshot: true, currency };
  }
  const owned = await getOwned(env, steamid);
  if (!owned) return null;
  if (owned.private) return { games: [], gameCount: 0, private: true };
  const art = await resolveArt(env, owned.games.map((g) => g.appid));
  const games = owned.games.map((g) => libGameFromOwned(g, art.get(g.appid)));
  games.sort((a, b) => b.playtimeMinutes - a.playtimeMinutes || a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
  return { games, gameCount: owned.gameCount || games.length };
}

// ---------- Steam profile background (same extraction as the desktop profile.ts) ----------
function cleanSteamBgUrl(raw) {
  const s = String(raw || '').replace(/&amp;/g, '&').replace(/\\\//g, '/').trim().replace(/^['"]|['"]$/g, '');
  return /^https:\/\/[^\s"'<>]+$/i.test(s) && s.length <= 600 ? s : null;
}

export function extractSteamProfileBackgroundInfo(html) {
  const source = String(html || '');
  const inlineUrls = [];
  for (const m of source.matchAll(/background-image\s*:\s*url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi)) inlineUrls.push(m[2]);
  const pickStatic = () => {
    for (const raw of inlineUrls) {
      const u = cleanSteamBgUrl(raw);
      if (u && /community_assets|community\.fastly|\/images\/items\/|steamuserimages/i.test(u)) return u;
    }
    for (const raw of inlineUrls) {
      const u = cleanSteamBgUrl(raw);
      if (u) return u;
    }
    const bgStyle = source.match(/<div[^>]*class="[^"]*\bhas_profile_background\b[^"]*"[^>]*style="([^"]+)"/i);
    if (bgStyle) {
      const m = bgStyle[1].match(/background-image\s*:\s*url\(\s*(['"]?)([^)'"]+)\1\s*\)/i);
      if (m) { const u = cleanSteamBgUrl(m[2]); if (u) return u; }
    }
    return null;
  };
  const animIdx = source.search(/<div[^>]*class="[^"]*\bprofile_animated_background\b[^"]*"[^>]*>/i);
  if (animIdx >= 0) {
    const block = source.slice(animIdx, animIdx + 6000);
    const videoMatch = block.match(/<video\b[^>]*>[\s\S]*?<\/video>/i);
    if (videoMatch) {
      const tag = videoMatch[0];
      const posterMatch = tag.match(/\bposter="([^"]+)"/i);
      const poster = posterMatch ? cleanSteamBgUrl(posterMatch[1]) : null;
      const sources = [];
      for (const m of tag.matchAll(/<source\b[^>]*\bsrc="([^"]+)"/gi)) sources.push(m[1]);
      const direct = tag.match(/<video\b[^>]*\bsrc="([^"]+)"/i);
      if (direct) sources.push(direct[1]);
      const valid = sources.map((u) => cleanSteamBgUrl(u)).filter(Boolean);
      const video = valid.find((u) => /\.webm(\?|#|$)/i.test(u)) || valid.find((u) => /\.mp4(\?|#|$)/i.test(u)) || valid[0] || null;
      if (poster || video) return { url: poster || pickStatic(), video };
    }
  }
  return { url: pickStatic(), video: null };
}

const STEAM_BG_TTL = 15 * 60;
const STEAM_BG_KEEP = 30 * 86400;

const steamBgInflight = new Map();

async function fetchSteamBgPage(steamid) {
  try {
    const res = await fetch(`https://steamcommunity.com/profiles/${steamid}/?l=english`, {
      headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Guire-Web/0.2', 'accept-language': 'en-US,en;q=0.8' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { info: { url: null, video: null }, ok: false, blocked: res.status === 403 || res.status === 429 };
    return { info: extractSteamProfileBackgroundInfo(await res.text()), ok: true, blocked: false };
  } catch {
    return { info: { url: null, video: null }, ok: false, blocked: false };
  }
}

/** Public Steam profile background (image + optional animated video), cached in web_cache. */
export async function getSteamBgInfo(env, steamid, opts = {}) {
  const key = `steambg:v1:${steamid}`;
  const cached = await cacheRead(env, key, true);
  const age = cached ? nowSec() - Number(cached.fetchedAt || 0) : Infinity;
  const cachedBg = { url: cached?.url || null, video: cached?.video || null };
  if (cached && !opts.force && age <= STEAM_BG_TTL) return cachedBg;
  const prev = steamBgInflight.get(steamid);
  if (prev) return prev;
  const task = (async () => {
    const r = await fetchSteamBgPage(steamid);
    if (r.ok) {
      await cacheWrite(env, key, { url: r.info.url || '', video: r.info.video || '', fetchedAt: nowSec() }, STEAM_BG_KEEP);
      return r.info;
    }
    return cachedBg;
  })().finally(() => { if (steamBgInflight.get(steamid) === task) steamBgInflight.delete(steamid); });
  steamBgInflight.set(steamid, task);
  return task;
}

// ---------- Friends page: cached Steam backgrounds + polite bulk warm-up ----------
// Steam's public profile pages sit behind bot protection: a cold roster warms a few profiles per
// request with low concurrency and pauses on 403/429 instead of hammering. Resolved profiles (with
// or without a background) rest for 6 h; failures stay pending and retry after the cooldown.
export const FRIEND_BG_BATCH = 8;
const FRIEND_BG_CONCURRENCY = 2;
const FRIEND_BG_GAP_MS = 300;
const FRIEND_BG_TRY_TTL = 6 * 3600;
const FRIEND_BG_COOLDOWN_KEY = 'steambgcooldown:v1';
const FRIEND_BG_COOLDOWN_SEC = 20 * 60;
const FRIEND_BG_MAX_FAILURES = 2;

/** Epoch seconds until which background warm-up is paused after a block/failure burst (0 = ready). */
export async function steamBgCooldownUntil(env) {
  const c = await cacheRead(env, FRIEND_BG_COOLDOWN_KEY, true);
  return c && Number(c.until) > nowSec() ? Number(c.until) : 0;
}

/**
 * Batch-reads cached friend backgrounds (`steambg:v1:<id>`) and recent resolved markers
 * (`steambgtry:v1:<id>`) from web_cache in a few D1 queries instead of one per friend.
 */
export async function getCachedSteamBgs(env, ids) {
  const bgs = new Map();
  const tried = new Set();
  const valid = [...new Set((ids || []).filter(validSteamId))];
  const now = nowSec();
  for (let i = 0; i < valid.length; i += 50) {
    const chunk = valid.slice(i, i + 50);
    const keys = [];
    for (const id of chunk) { keys.push(`steambg:v1:${id}`); keys.push(`steambgtry:v1:${id}`); }
    try {
      const res = await env.DB.prepare(`SELECT k, v, expires_at FROM web_cache WHERE k IN (${keys.map(() => '?').join(',')})`)
        .bind(...keys).all();
      for (const row of res.results || []) {
        const k = String(row.k || '');
        if (k.startsWith('steambg:v1:')) {
          try {
            const v = JSON.parse(row.v);
            bgs.set(k.slice('steambg:v1:'.length), { url: v?.url || null, video: v?.video || null });
          } catch { /* skip broken row */ }
        } else if (k.startsWith('steambgtry:v1:') && Number(row.expires_at) > now) {
          tried.add(k.slice('steambgtry:v1:'.length));
        }
      }
    } catch { /* cache is best effort */ }
  }
  return { bgs, tried };
}

/**
 * Resolves up to `limit` pending friend backgrounds (display priority order) with low concurrency
 * and spacing; an HTTP 403/429 or repeated failure stops the batch and pauses warm-up for
 * FRIEND_BG_COOLDOWN_SEC. Resolved profiles rest 6 h; failed ones remain pending.
 */
export async function warmSteamBackgrounds(env, ids, limit = FRIEND_BG_BATCH) {
  if ((await steamBgCooldownUntil(env)) > 0) return { attempted: 0, paused: true };
  const todo = (ids || []).filter(validSteamId).slice(0, limit);
  if (!todo.length) return { attempted: 0, paused: false };
  let idx = 0, attempted = 0, failures = 0, blocked = false, stop = false;
  const worker = async () => {
    while (!stop) {
      const i = idx++;
      if (i >= todo.length) return;
      if (i >= FRIEND_BG_CONCURRENCY) await new Promise((r) => setTimeout(r, FRIEND_BG_GAP_MS));
      if (stop) return;
      const id = todo[i];
      const r = await fetchSteamBgPage(id);
      attempted++;
      if (r.ok) {
        await cacheWrite(env, `steambg:v1:${id}`, { url: r.info.url || '', video: r.info.video || '', fetchedAt: nowSec() }, STEAM_BG_KEEP);
        await cacheWrite(env, `steambgtry:v1:${id}`, { at: nowSec(), ok: !!(r.info.url || r.info.video) }, FRIEND_BG_TRY_TTL);
      } else {
        failures++;
        if (r.blocked) { blocked = true; stop = true; }
        else if (failures >= FRIEND_BG_MAX_FAILURES) stop = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(FRIEND_BG_CONCURRENCY, todo.length) }, () => worker()));
  let paused = false;
  if (blocked || failures >= FRIEND_BG_MAX_FAILURES) {
    paused = true;
    await cacheWrite(env, FRIEND_BG_COOLDOWN_KEY, { until: nowSec() + FRIEND_BG_COOLDOWN_SEC, at: nowSec(), reason: blocked ? 'blocked' : 'error' }, 7 * 86400);
  }
  return { attempted, paused };
}

function clampNum(v, min, max, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/** Same cover composition as the desktop effectiveCover(): fresh Steam background + saved framing. */
export function effectiveCover(saved, steamBg, steamVideo = null) {
  const url = steamBg || (saved?.url ? String(saved.url) : null);
  if (!url) return null;
  const video = steamBg ? (steamVideo || null) : null;
  if (saved?.url) {
    return {
      url, video,
      zoom: Math.round(clampNum(saved.zoom, 1, 2.5, 1) * 1000) / 1000,
      x: Math.round(clampNum(saved.x, -1, 1, 0) * 1000) / 1000,
      y: Math.round(clampNum(saved.y, -1, 1, 0) * 1000) / 1000,
      saved: true,
    };
  }
  return { url, video, zoom: 1, x: 0, y: 0, saved: false };
}

// ---------- Steam OpenID 2.0 ----------
export function validOpenIdFields(sp, expectedReturnTo, origin) {
  if (sp.get('openid.ns') !== 'http://specs.openid.net/auth/2.0') return false;
  if (sp.get('openid.mode') !== 'id_res') return false;
  if (sp.get('openid.op_endpoint') !== 'https://steamcommunity.com/openid/login') return false;
  const claimed = sp.get('openid.claimed_id') || '';
  const identity = sp.get('openid.identity') || '';
  if (!/^https:\/\/steamcommunity\.com\/openid\/id\/\d{17}$/.test(claimed)) return false;
  if (identity && identity !== claimed) return false;
  const returnTo = sp.get('openid.return_to') || '';
  if (returnTo !== expectedReturnTo) return false;
  const realm = sp.get('openid.realm') || '';
  if (realm && realm !== origin) return false;
  if (!sp.get('openid.sig') || !sp.get('openid.signed')) return false;
  return true;
}

export async function handleAuthStart(request, env, url) {
  if (rateLimited(`auth-start:${clientKey(request)}`, 30, 10 * 60 * 1000)) return apiError('Demasiados intentos. Espera un momento.', 429);
  const state = randomToken();
  const stateHash = await sha256Hex(state);
  const now = nowSec();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO web_auth_states (state_hash, created_at, expires_at) VALUES (?, ?, ?)').bind(stateHash, now, now + STATE_TTL),
    env.DB.prepare('DELETE FROM web_auth_states WHERE expires_at < ?').bind(now),
  ]);
  const origin = url.origin;
  const returnTo = `${origin}/api/auth/steam/callback?state=${state}`;
  const params = new URLSearchParams({
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'checkid_setup',
    'openid.return_to': returnTo,
    'openid.realm': origin,
    'openid.identity': 'http://specs.openid.net/auth/2.0/identifier_select',
    'openid.claimed_id': 'http://specs.openid.net/auth/2.0/identifier_select',
  });
  const setCookie = cookie(STATE_COOKIE, state, { path: '/api/auth', maxAge: STATE_TTL, sameSite: 'Lax', secure: isSecure(url) });
  // Also remove a stale duplicate at Path=/ left by the old folded Set-Cookie header (v0.2.0).
  const legacyClear = cookie(STATE_COOKIE, '', { path: '/', maxAge: 0, sameSite: 'Lax', secure: isSecure(url) });
  return redirectWithCookies(`https://steamcommunity.com/openid/login?${params.toString()}`, [legacyClear, setCookie]);
}

export async function handleAuthCallback(request, env, url) {
  const query = url.searchParams;
  const queryState = query.get('state') || '';
  // A browser may send more than one guire_web_state cookie (the real one at Path=/api/auth first,
  // plus a stale empty duplicate at Path=/ from the old folded Set-Cookie bug). Use whichever value
  // matches the state in the URL; the D1 row still has to exist and be unexpired below.
  const stateValues = cookieValues(request, STATE_COOKIE);
  const cookieState = stateValues.find((v) => v && queryState && v === queryState) || '';
  const clears = stateClearCookies(url);
  // On any failure keep one small diagnostic row (no tokens/values) in D1 config so silent login
  // problems can be traced later: which check rejected the callback.
  const diag = {
    cookieCount: stateValues.length, nonEmptyCookies: stateValues.filter(Boolean).length,
    stateMatch: !!cookieState, queryLen: queryState.length, hadDbRow: null, fieldsOk: null, steamOk: null, cancelled: false,
  };
  const fail = async (code) => {
    try {
      await env.DB.prepare("INSERT INTO config (k, v) VALUES ('web_auth_fail', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v")
        .bind(JSON.stringify({ code, at: nowSec(), ...diag })).run();
    } catch { /* diagnostics are best effort */ }
    return redirectWithCookies(`/login?error=${encodeURIComponent(code)}`, clears);
  };
  if (query.get('openid.mode') === 'cancel') { diag.cancelled = true; return fail('steam_cancelled'); }
  if (!cookieState || !queryState) return fail('steam');
  if (rateLimited(`auth-cb:${clientKey(request)}`, 40, 10 * 60 * 1000)) return fail('rate');
  const stateHash = await sha256Hex(cookieState);
  const stateRow = await env.DB.prepare('SELECT expires_at FROM web_auth_states WHERE state_hash = ?').bind(stateHash).first().catch(() => null);
  diag.hadDbRow = !!(stateRow && Number(stateRow.expires_at) > nowSec());
  if (!diag.hadDbRow) return fail('steam');
  await env.DB.prepare('DELETE FROM web_auth_states WHERE state_hash = ?').bind(stateHash).run().catch(() => {});
  const sp = new URLSearchParams();
  for (const [k, v] of query.entries()) if (k.startsWith('openid.')) sp.set(k, String(v).slice(0, 2048));
  const expectedReturnTo = `${url.origin}/api/auth/steam/callback?state=${cookieState}`;
  diag.fieldsOk = validOpenIdFields(sp, expectedReturnTo, url.origin);
  if (!diag.fieldsOk) return fail('steam');
  const verify = new URLSearchParams(sp);
  verify.set('openid.mode', 'check_authentication');
  let valid = false;
  try {
    const res = await fetch('https://steamcommunity.com/openid/login', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': `Guire-Web/${WEB_VERSION}` },
      body: verify.toString(),
      signal: AbortSignal.timeout(12000),
    });
    const text = await res.text();
    valid = /is_valid\s*:\s*true/i.test(text);
  } catch {
    diag.steamOk = false;
    return fail('steam_unavailable');
  }
  diag.steamOk = valid;
  if (!valid) return fail('steam');
  const claimed = sp.get('openid.claimed_id') || '';
  const m = claimed.match(/\/id\/(\d{17})$/);
  if (!m) return fail('steam');
  const steamid = m[1];
  const access = await getAccess(env);
  if (!accessAllows(access, steamid)) return fail('private');
  const session = await createSession(env, steamid, webClientInfo(request));
  const setSession = cookie(SESSION_COOKIE, session.token, { path: '/', maxAge: SESSION_TTL, sameSite: 'Lax', secure: isSecure(url) });
  // Separate Set-Cookie headers (never folded with commas): clear state on /api/auth, clear any
  // legacy duplicate on /, and store the 30-day session cookie.
  return redirectWithCookies('/', [...clears, setSession]);
}

export async function handleLogout(request, env, url) {
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return apiError('Origen no permitido', 403);
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE];
  if (token && token.startsWith('gws_')) {
    const hash = await sha256Hex(token);
    SESSION_MEM.delete(hash);
    await env.DB.prepare('DELETE FROM web_sessions WHERE token_hash = ?').bind(hash).run().catch(() => {});
  }
  const clear = cookie(SESSION_COOKIE, '', { path: '/', maxAge: 0, sameSite: 'Lax', secure: isSecure(url) });
  return json({ ok: true }, 200, { 'set-cookie': clear });
}
