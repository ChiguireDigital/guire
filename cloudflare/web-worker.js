/**
 * Güire Web v1 — Worker for https://guire.app.
 *
 * - Serves the static web app through the ASSETS binding (Cloudflare Workers Static Assets).
 * - Browser auth: Steam OpenID 2.0 only. No passwords or emails.
 * - Reads Steam profile, owned library, achievements and friends live (via the existing
 *   Güire Cloud /steam proxy so the Steam API key stays out of this worker) and caches
 *   responses in D1 (web_cache / web_art).
 * - Private beta: `config.web_access` (JSON { mode: 'private'|'public', allowed: [steamid...] })
 *   restricts who can complete sign-in until launch. Missing config = private with no members.
 */
const WEB_VERSION = '0.1.0';
const SESSION_COOKIE = 'guire_web_session';
const STATE_COOKIE = 'guire_web_state';
const SESSION_TTL = 30 * 86400;
const STATE_TTL = 10 * 60;
const STEAM_PROXY_DEFAULT = 'https://guire-cloud.chiguiredigital.workers.dev/steam';
const ART_TTL = 14 * 86400;
const OWNED_TTL = 10 * 60;
const PROFILE_TTL = 10 * 60;
const FRIENDS_TTL = 10 * 60;
const ACH_CATALOG_TTL = 12 * 3600;
const PLAYER_ACH_TTL = 5 * 60;
const APPDETAILS_TTL = 7 * 86400;
const ACH_LANG = 'spanish';

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
};

function nowSec() { return Math.floor(Date.now() / 1000); }

function json(data, status = 200, extra = {}) {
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

function apiError(message, status = 400, code = null) {
  return json({ ok: false, error: message, ...(code ? { code } : {}) }, status);
}

function redirect(location, extraHeaders = {}) {
  return new Response(null, {
    status: 302,
    headers: { location, 'cache-control': 'no-store', ...SECURITY_HEADERS, ...extraHeaders },
  });
}

function parseCookies(request) {
  const out = {};
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const key = part.slice(0, i).trim();
    if (!key) continue;
    out[key] = part.slice(i + 1).trim();
  }
  return out;
}

function cookie(name, value, opts = {}) {
  const parts = [`${name}=${value}`, `Path=${opts.path || '/'}`, 'HttpOnly', `SameSite=${opts.sameSite || 'Lax'}`];
  if (opts.maxAge != null) parts.push(`Max-Age=${opts.maxAge}`);
  if (opts.secure) parts.push('Secure');
  if (opts.expires) parts.push(`Expires=${opts.expires}`);
  return parts.join('; ');
}

function isSecure(url) {
  return url.protocol === 'https:';
}

function validSteamId(value) {
  return /^\d{17}$/.test(String(value || ''));
}

function cleanInt(value, min, max, fallback = null) {
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function normalizeText(value, max) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
}

function randomToken(prefix = '') {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return prefix + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(value) {
  const data = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------- rate limiting (best-effort per isolate) ----------
const RATE = new Map();
function rateLimited(key, max, windowMs) {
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

function clientKey(request) {
  return request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'local';
}

// ---------- D1 cache helpers ----------
async function cacheRead(env, key, allowStale = false) {
  try {
    const row = await env.DB.prepare('SELECT v, expires_at FROM web_cache WHERE k = ?').bind(key).first();
    if (!row) return undefined;
    if (!allowStale && Number(row.expires_at) <= nowSec()) return undefined;
    try { return JSON.parse(row.v); } catch { return undefined; }
  } catch {
    return undefined;
  }
}

async function cacheWrite(env, key, value, ttlSec) {
  try {
    await env.DB.prepare(
      'INSERT INTO web_cache (k, v, expires_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, expires_at = excluded.expires_at'
    ).bind(key, JSON.stringify(value), nowSec() + ttlSec).run();
    if (Math.random() < 0.015) {
      env.DB.prepare('DELETE FROM web_cache WHERE expires_at < ?').bind(nowSec() - 86400).run().catch(() => {});
    }
  } catch { /* cache is best effort */ }
}

/** Reads a fresh cached value or fetches, caches and falls back to stale data on failure. */
async function cached(env, key, ttlSec, fetcher, staleOk = true) {
  const hit = await cacheRead(env, key);
  if (hit !== undefined && hit !== null) return { data: hit, cached: true, stale: false };
  const fresh = await fetcher();
  if (fresh !== undefined && fresh !== null) {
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
async function getAccess(env) {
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
  return { mode, allowed, privateBeta: mode !== 'public' };
}

function accessAllows(access, steamid) {
  return access.mode === 'public' || access.allowed.includes(String(steamid));
}

// ---------- sessions ----------
async function createSession(env, steamid) {
  const token = randomToken('gws_');
  const hash = await sha256Hex(token);
  const now = nowSec();
  const expires = now + SESSION_TTL;
  await env.DB.batch([
    env.DB.prepare('INSERT INTO web_sessions (token_hash, steamid, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(hash, steamid, now, expires),
    env.DB.prepare('DELETE FROM web_sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM web_auth_states WHERE expires_at < ?').bind(now),
    env.DB.prepare('INSERT INTO users (steamid, created_at) VALUES (?, ?) ON CONFLICT(steamid) DO NOTHING').bind(steamid, now),
    // Keep at most 20 browser sessions per account.
    env.DB.prepare('DELETE FROM web_sessions WHERE steamid = ? AND token_hash NOT IN (SELECT token_hash FROM web_sessions WHERE steamid = ? ORDER BY created_at DESC LIMIT 20)').bind(steamid, steamid),
  ]);
  return { token, expires };
}

async function sessionSteamId(request, env) {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE];
  if (!token || !token.startsWith('gws_')) return null;
  const hash = await sha256Hex(token);
  try {
    const row = await env.DB.prepare('SELECT steamid, expires_at FROM web_sessions WHERE token_hash = ?').bind(hash).first();
    if (!row || Number(row.expires_at) <= nowSec() || !validSteamId(row.steamid)) return null;
    return String(row.steamid);
  } catch {
    return null;
  }
}

function requireSession(handler) {
  return async (request, env, ctx, url) => {
    const steamid = await sessionSteamId(request, env);
    if (!steamid) return apiError('Inicia sesión con Steam para continuar.', 401, 'auth_required');
    if (rateLimited(`api:${steamid}`, 240, 60 * 1000)) return apiError('Demasiadas solicitudes. Espera un momento.', 429, 'rate_limited');
    return handler(request, env, ctx, url, steamid);
  };
}

// ---------- Steam (through the existing Güire Cloud proxy) ----------
async function steamGet(env, path, params = {}) {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) query.set(k, String(v));
  }
  if (!query.has('format')) query.set('format', 'json');
  const qs = query.toString();
  try {
    let res;
    if (env.CLOUD && typeof env.CLOUD.fetch === 'function') {
      // Service binding to guire-cloud: private, fast and avoids workers.dev loops.
      res = await env.CLOUD.fetch(`https://guire-cloud.internal/steam${path}?${qs}`, {
        headers: { accept: 'application/json' },
      });
    } else {
      const base = String(env.STEAM_PROXY_BASE || STEAM_PROXY_DEFAULT).replace(/\/+$/, '');
      res = await fetch(`${base}${path}?${qs}`, {
        headers: { accept: 'application/json', 'user-agent': `Guire-Web/${WEB_VERSION} (+https://guire.app)` },
      });
    }
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    console.warn('[web] steam proxy error', path, e?.message || e);
    return null;
  }
}

// ---------- profile ----------
function normalizeProfile(p) {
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

async function getProfile(env, steamid) {
  const key = `profile:v1:${steamid}`;
  const res = await cached(env, key, PROFILE_TTL, async () => {
    const j = await steamGet(env, '/ISteamUser/GetPlayerSummaries/v0002/', { steamids: steamid });
    const p = (j?.response?.players || []).find((x) => String(x?.steamid) === steamid);
    return normalizeProfile(p);
  });
  return res.data;
}

// ---------- owned games ----------
function normalizeOwned(g) {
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

async function getOwned(env, steamid) {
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
    return null;
  });
  return res.data;
}

// ---------- art (StoreBrowse, batched + cached in web_art) ----------
function storeAssetUrl(item, key) {
  const assets = item?.assets;
  const fmt = assets?.asset_url_format;
  const rel = assets?.[key];
  if (!fmt || typeof fmt !== 'string' || !rel || typeof rel !== 'string') return null;
  if (/^https?:\/\//i.test(rel)) return rel;
  if (fmt.includes('..') || rel.includes('..')) return null;
  return `https://shared.akamai.steamstatic.com/store_item_assets/${fmt.replace('${FILENAME}', rel)}`;
}

function fallbackArt(appid, name = '') {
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
    fallback: true,
  };
}

function mapStoreBrowseItem(item) {
  const appid = Number(item?.appid);
  if (!Number.isInteger(appid) || appid <= 0) return null;
  const assets = item?.assets || {};
  const review = item?.reviews?.summary_filtered || item?.reviews?.summary_language_specific || null;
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
    fetchedAt: nowSec(),
  };
}

async function resolveArt(env, rawAppids) {
  const ids = [...new Set((rawAppids || []).map(Number).filter((id) => Number.isInteger(id) && id > 0 && id < 900000000))];
  const out = new Map();
  if (!ids.length) return out;
  const cutoff = nowSec() - ART_TTL;
  for (let i = 0; i < ids.length; i += 80) {
    const chunk = ids.slice(i, i + 80);
    const ph = chunk.map(() => '?').join(',');
    const rows = await env.DB.prepare(
      `SELECT appid, name, cover, card, hero, header, summary, review_label, review_pct, review_count, fetched_at
       FROM web_art WHERE appid IN (${ph}) AND fetched_at >= ?`
    ).bind(...chunk, cutoff).all().catch(() => ({ results: [] }));
    for (const r of rows.results || []) {
      out.set(Number(r.appid), {
        appid: Number(r.appid), name: r.name || '', cover: r.cover, card: r.card, hero: r.hero, header: r.header,
        summary: r.summary || '', reviewLabel: r.review_label || null,
        reviewPct: r.review_pct == null ? null : Number(r.review_pct),
        reviewCount: r.review_count == null ? null : Number(r.review_count), fallback: false,
      });
    }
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
        `INSERT INTO web_art (appid, name, cover, card, hero, header, summary, review_label, review_pct, review_count, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(appid) DO UPDATE SET name = excluded.name, cover = excluded.cover, card = excluded.card,
           hero = excluded.hero, header = excluded.header, summary = excluded.summary,
           review_label = excluded.review_label, review_pct = excluded.review_pct,
           review_count = excluded.review_count, fetched_at = excluded.fetched_at`
      ).bind(m.appid, m.name, m.cover, m.card, m.hero, m.header, m.summary, m.reviewLabel, m.reviewPct, m.reviewCount, now));
      await env.DB.batch(stmts).catch(() => {});
      for (const m of mapped) out.set(m.appid, m);
    }
  }
  for (const id of ids) if (!out.has(id)) out.set(id, fallbackArt(id));
  return out;
}

// ---------- app details (Steam store, public endpoint) ----------
async function getAppDetails(env, appid) {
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
        releaseDate: d.release_date?.coming_soon ? null : normalizeText(d.release_date?.date || '', 40) || null,
        comingSoon: !!d.release_date?.coming_soon,
        developers: (Array.isArray(d.developers) ? d.developers : []).map((x) => normalizeText(x, 80)).filter(Boolean).slice(0, 6),
        publishers: (Array.isArray(d.publishers) ? d.publishers : []).map((x) => normalizeText(x, 80)).filter(Boolean).slice(0, 6),
        website: /^https:\/\/[^\s"'<>]+$/i.test(String(d.website || '')) ? String(d.website) : null,
        screenshots: (Array.isArray(d.screenshots) ? d.screenshots : []).slice(0, 4).map((s) => String(s.path_thumbnail || s.path_full || '')).filter((u) => /^https:\/\//i.test(u)),
      };
    } catch {
      return null;
    }
  });
  return res.data;
}

// ---------- achievements ----------
const ACH_ICON_BASE = 'https://media.steampowered.com/steamcommunity/public/images/apps';

function achIconUrl(appid, value) {
  const s = String(value || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('//')) return `https:${s}`;
  return `${ACH_ICON_BASE}/${appid}/${s}`;
}

function toNumberOrNull(v) {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function getAchievementCatalog(env, appid) {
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

async function getPlayerAchievements(env, steamid, appid) {
  const key = `pach:v1:${steamid}:${appid}`;
  const res = await cached(env, key, PLAYER_ACH_TTL, async () => {
    const j = await steamGet(env, '/ISteamUserStats/GetPlayerAchievements/v0001/', { steamid, appid, l: ACH_LANG });
    const stats = j?.playerstats;
    if (stats && Array.isArray(stats.achievements)) {
      return {
        ok: true,
        achievements: stats.achievements.map((a) => ({
          apiname: String(a?.apiname || ''),
          achieved: Number(a?.achieved) === 1,
          unlocktime: Number(a?.unlocktime) > 0 ? Number(a.unlocktime) : null,
          name: normalizeText(a?.name || '', 120),
          description: normalizeText(a?.description || '', 400),
        })).filter((a) => a.apiname),
      };
    }
    const error = String(stats?.error || '').toLowerCase();
    if (/not public|private|profile/.test(error)) return { ok: false, reason: 'private' };
    if (/no stats|does not have stats|no achievements|no stats for/i.test(error)) return { ok: false, reason: 'no_stats' };
    return { ok: false, reason: 'unavailable' };
  }, false);
  return res.data || { ok: false, reason: 'unavailable' };
}

async function getGameAchievements(env, steamid, appid) {
  const [catalog, player] = await Promise.all([
    getAchievementCatalog(env, appid),
    getPlayerAchievements(env, steamid, appid),
  ]);
  if (!catalog) {
    return { available: false, reason: player.ok ? 'unavailable' : (player.reason || 'unavailable'), earned: 0, total: 0, percent: 0, items: [], groups: [] };
  }
  const totalInCatalog = catalog.achievements.length;
  if (!totalInCatalog) {
    return { available: false, reason: player.ok ? 'no_achievements' : (player.reason || 'no_achievements'), earned: 0, total: 0, percent: 0, items: [], groups: [] };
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
      // Hidden locked achievements keep Steam's description only when unlocked; otherwise hide it.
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

// ---------- friends ----------
async function getFriends(env, steamid) {
  const key = `friends:v1:${steamid}`;
  const res = await cached(env, key, FRIENDS_TTL, async () => {
    const list = await steamGet(env, '/ISteamUser/GetFriendList/v0001/', { steamid, relationship: 'friend' });
    // Could not reach Steam: don't poison the cache with an empty/private result.
    if (!list) return null;
    if (!list?.friendslist && !list?.response) return { private: true, friends: [] };
    const ids = (Array.isArray(list?.friendslist?.friends) ? list.friendslist.friends : [])
      .map((f) => String(f?.steamid || '')).filter(validSteamId);
    if (!ids.length) return { private: false, friends: [] };
    const players = [];
    for (let i = 0; i < ids.length; i += 100) {
      const j = await steamGet(env, '/ISteamUser/GetPlayerSummaries/v0002/', { steamids: ids.slice(i, i + 100).join(',') });
      players.push(...(j?.response?.players || []));
    }
    const friends = players.map((p) => normalizeProfile(p)).filter(Boolean).map((p) => ({
      steamid: p.steamid,
      personaName: p.personaName,
      avatarUrl: p.avatarUrl,
      profileUrl: p.profileUrl,
      personaState: p.personaState,
      gameExtraInfo: p.gameExtraInfo,
      gameId: p.gameId,
      lastLogOff: p.lastLogOff,
    }));
    friends.sort((a, b) => {
      const aPlaying = a.gameExtraInfo ? 0 : 1;
      const bPlaying = b.gameExtraInfo ? 0 : 1;
      if (aPlaying !== bPlaying) return aPlaying - bPlaying;
      const aOn = a.personaState > 0 ? 0 : 1;
      const bOn = b.personaState > 0 ? 0 : 1;
      if (aOn !== bOn) return aOn - bOn;
      return a.personaName.localeCompare(b.personaName, 'es', { sensitivity: 'base' });
    });
    return { private: false, friends };
  });
  return res.data || { private: true, friends: [] };
}

// ---------- payload builders ----------
function round1(n) { return Math.round(n * 10) / 10; }

function gameWithArt(g, artMap) {
  const art = artMap.get(g.appid) || fallbackArt(g.appid, g.name);
  return {
    appid: g.appid,
    name: art.name && !art.fallback ? art.name : g.name,
    playtimeMinutes: g.playtimeMinutes,
    playtime2Weeks: g.playtime2Weeks,
    lastPlayed: g.lastPlayed,
    iconUrl: g.iconHash ? `https://media.steampowered.com/steamcommunity/public/images/apps/${g.appid}/${g.iconHash}.jpg` : null,
    coverUrl: art.cover,
    cardUrl: art.card,
    heroUrl: art.hero,
    headerUrl: art.header,
    reviewLabel: art.reviewLabel || null,
    reviewPct: art.reviewPct == null ? null : art.reviewPct,
    reviewCount: art.reviewCount == null ? null : art.reviewCount,
  };
}

async function buildHome(env, steamid) {
  const [profile, owned] = await Promise.all([getProfile(env, steamid), getOwned(env, steamid)]);
  if (!owned) {
    return { error: 'No pudimos leer tu biblioteca de Steam. Revisa que tu perfil y los detalles de juego sean públicos.', status: 502, code: 'steam_library_unavailable' };
  }
  const games = owned.games || [];
  const played = games.filter((g) => g.playtimeMinutes > 0);
  const totalMinutes = games.reduce((sum, g) => sum + g.playtimeMinutes, 0);
  const recentBase = games.filter((g) => g.lastPlayed > 0).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 6);
  const topBase = played.slice().sort((a, b) => b.playtimeMinutes - a.playtimeMinutes).slice(0, 9);
  const artMap = await resolveArt(env, [...topBase, ...recentBase].map((g) => g.appid));
  const recent = recentBase.map((g) => gameWithArt(g, artMap));
  const top = topBase.map((g, i) => ({ ...gameWithArt(g, artMap), rank: i + 1 }));
  return {
    ok: true,
    user: profile,
    access: await getAccess(env),
    stats: {
      totalGames: games.length,
      playedGames: played.length,
      totalMinutes,
      totalHours: round1(totalMinutes / 60),
      topGame: top[0] ? { appid: top[0].appid, name: top[0].name, hours: round1(top[0].playtimeMinutes / 60) } : null,
      recentCount: games.filter((g) => g.playtime2Weeks > 0).length,
    },
    recent,
    top,
    generatedAt: nowSec(),
  };
}

async function buildLibrary(env, steamid) {
  const owned = await getOwned(env, steamid);
  if (!owned) {
    return { error: 'No pudimos leer tu biblioteca de Steam. Revisa que tu perfil y los detalles de juego sean públicos.', status: 502, code: 'steam_library_unavailable' };
  }
  const games = owned.games || [];
  const artMap = await resolveArt(env, games.map((g) => g.appid));
  const out = games.map((g) => gameWithArt(g, artMap)).sort((a, b) => b.playtimeMinutes - a.playtimeMinutes || a.name.localeCompare(b.name, 'es'));
  return { ok: true, totalGames: out.length, totalMinutes: out.reduce((s, g) => s + g.playtimeMinutes, 0), games: out, generatedAt: nowSec() };
}

async function buildGame(env, steamid, appid) {
  const owned = await getOwned(env, steamid);
  if (!owned) return { error: 'No pudimos leer tu biblioteca de Steam. Revisa que tu perfil y los detalles de juego sean públicos.', status: 502, code: 'steam_library_unavailable' };
  const ownedGame = (owned.games || []).find((g) => g.appid === appid);
  if (!ownedGame) return { error: 'Ese juego no está en tu biblioteca de Steam.', status: 404, code: 'not_owned' };
  const [artMap, details, achievements] = await Promise.all([
    resolveArt(env, [appid]),
    getAppDetails(env, appid),
    getGameAchievements(env, steamid, appid),
  ]);
  const game = gameWithArt(ownedGame, artMap);
  const art = artMap.get(appid);
  return {
    ok: true,
    game: {
      ...game,
      summary: details?.shortDescription || art?.summary || '',
      about: details?.about || '',
      genres: details?.genres || [],
      releaseDate: details?.releaseDate || null,
      comingSoon: !!details?.comingSoon,
      developers: details?.developers || [],
      publishers: details?.publishers || [],
      website: details?.website || null,
      screenshots: details?.screenshots || [],
      steamUrl: `https://store.steampowered.com/app/${appid}/`,
    },
    achievements,
    generatedAt: nowSec(),
  };
}

// ---------- Steam OpenID 2.0 ----------
function validOpenIdFields(sp, expectedReturnTo, origin) {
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

async function handleAuthStart(request, env, url) {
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
  return redirect(`https://steamcommunity.com/openid/login?${params.toString()}`, { 'set-cookie': setCookie });
}

function failAuth(url, error) {
  return redirect(`/?error=${encodeURIComponent(error)}`, {
    'set-cookie': cookie(STATE_COOKIE, '', { path: '/api/auth', maxAge: 0, sameSite: 'Lax', secure: isSecure(url) }),
  });
}

async function handleAuthCallback(request, env, url) {
  const query = url.searchParams;
  const cookies = parseCookies(request);
  const cookieState = cookies[STATE_COOKIE] || '';
  const queryState = query.get('state') || '';
  const clearState = cookie(STATE_COOKIE, '', { path: '/api/auth', maxAge: 0, sameSite: 'Lax', secure: isSecure(url) });
  const fail = (code) => redirect(`/?error=${encodeURIComponent(code)}`, { 'set-cookie': clearState });
  if (query.get('openid.mode') === 'cancel') return fail('steam_cancelled');
  if (!cookieState || !queryState || cookieState.length !== queryState.length || cookieState !== queryState) return fail('steam');
  if (rateLimited(`auth-cb:${clientKey(request)}`, 40, 10 * 60 * 1000)) return fail('rate');
  const stateHash = await sha256Hex(cookieState);
  const stateRow = await env.DB.prepare('SELECT expires_at FROM web_auth_states WHERE state_hash = ?').bind(stateHash).first().catch(() => null);
  if (!stateRow || Number(stateRow.expires_at) <= nowSec()) return fail('steam');
  await env.DB.prepare('DELETE FROM web_auth_states WHERE state_hash = ?').bind(stateHash).run().catch(() => {});
  const sp = new URLSearchParams();
  for (const [k, v] of query.entries()) if (k.startsWith('openid.')) sp.set(k, String(v).slice(0, 2048));
  const expectedReturnTo = `${url.origin}/api/auth/steam/callback?state=${cookieState}`;
  if (!validOpenIdFields(sp, expectedReturnTo, url.origin)) return fail('steam');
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
    return fail('steam_unavailable');
  }
  if (!valid) return fail('steam');
  const claimed = sp.get('openid.claimed_id') || '';
  const m = claimed.match(/\/id\/(\d{17})$/);
  if (!m) return fail('steam');
  const steamid = m[1];
  const access = await getAccess(env);
  if (!accessAllows(access, steamid)) return fail('private');
  const session = await createSession(env, steamid);
  const setSession = cookie(SESSION_COOKIE, session.token, { path: '/', maxAge: SESSION_TTL, sameSite: 'Lax', secure: isSecure(url) });
  return new Response(null, {
    status: 302,
    headers: { location: '/', 'cache-control': 'no-store', 'set-cookie': setSession, ...SECURITY_HEADERS },
  });
}

async function handleLogout(request, env, url) {
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return apiError('Origen no permitido', 403);
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE];
  if (token && token.startsWith('gws_')) {
    const hash = await sha256Hex(token);
    await env.DB.prepare('DELETE FROM web_sessions WHERE token_hash = ?').bind(hash).run().catch(() => {});
  }
  const clear = cookie(SESSION_COOKIE, '', { path: '/', maxAge: 0, sameSite: 'Lax', secure: isSecure(url) });
  return json({ ok: true }, 200, { 'set-cookie': clear });
}

async function handleMe(request, env, url) {
  const access = await getAccess(env);
  const steamid = await sessionSteamId(request, env);
  const baseAccess = { mode: access.mode, privateBeta: access.privateBeta };
  if (!steamid) return json({ ok: true, authenticated: false, access: baseAccess });
  let profile = await getProfile(env, steamid).catch(() => null);
  if (!profile) {
    // Never fail /api/me because Steam is briefly unavailable.
    const stale = await cacheRead(env, `profile:v1:${steamid}`, true);
    profile = stale || { steamid, personaName: 'Steam user', avatarUrl: null, profileUrl: `https://steamcommunity.com/profiles/${steamid}`, countryCode: null, accountCreated: null, personaState: 0, gameExtraInfo: null, gameId: null, lastLogOff: null, communityVisibility: 0 };
  }
  return json({ ok: true, authenticated: true, access: baseAccess, user: profile });
}

// ---------- HTTP dispatch ----------
async function handleApi(request, env, url) {
  const path = url.pathname;
  const method = request.method;
  if (path === '/api/health' && method === 'GET') {
    const access = await getAccess(env).catch(() => ({ mode: 'private', privateBeta: true }));
    return json({ ok: true, name: 'Güire Web', version: WEB_VERSION, access: { mode: access.mode, privateBeta: access.privateBeta } });
  }
  if (path === '/api/me' && method === 'GET') return handleMe(request, env, url);
  if (path === '/api/auth/steam' && method === 'GET') return handleAuthStart(request, env, url);
  if (path === '/api/auth/steam/callback' && method === 'GET') return handleAuthCallback(request, env, url);
  if (path === '/api/auth/logout' && method === 'POST') return handleLogout(request, env, url);

  const withSession = requireSession(async (req, env2, ctx, url2, steamid) => {
    if (path === '/api/home' && method === 'GET') {
      const payload = await buildHome(env2, steamid);
      if (payload.error) return apiError(payload.error, payload.status || 502, payload.code);
      return json(payload);
    }
    if (path === '/api/library' && method === 'GET') {
      const payload = await buildLibrary(env2, steamid);
      if (payload.error) return apiError(payload.error, payload.status || 502, payload.code);
      return json(payload);
    }
    const gm = path.match(/^\/api\/games\/(\d+)$/);
    if (gm && method === 'GET') {
      const appid = cleanInt(gm[1], 1, 899999999);
      if (!appid) return apiError('Juego inválido', 400);
      const payload = await buildGame(env2, steamid, appid);
      if (payload.error) return apiError(payload.error, payload.status || 404, payload.code);
      return json(payload);
    }
    if (path === '/api/friends' && method === 'GET') {
      const data = await getFriends(env2, steamid);
      return json({ ok: true, ...data, generatedAt: nowSec() });
    }
    return null;
  });
  // Only invoke the session wrapper for protected routes.
  const protectedPaths = path === '/api/home' || path === '/api/library' || path === '/api/friends' || /^\/api\/games\/\d+$/.test(path);
  if (protectedPaths) {
    const res = await withSession(request, env, null, url);
    return res || apiError('Not found', 404);
  }
  return apiError('Not found', 404);
}

// ---------- embedded static assets (single-file deploy, generated by scripts/build-web-worker.mjs) ----------
const EMBEDDED_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.steamstatic.com https://*.steampowered.com https://*.akamaihd.net; font-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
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
    if (EMBEDDED_CACHE.size < 120) EMBEDDED_CACHE.set(cacheKey, bytes);
  }
  return new Response(request.method === 'HEAD' ? null : bytes, {
    status: 200,
    headers: {
      'content-type': asset.t || 'application/octet-stream',
      'content-length': String(bytes.length),
      'cache-control': isSpaFallback || pathname === '/' || pathname.endsWith('.html') ? 'no-cache' : 'public, max-age=3600',
      ...SECURITY_HEADERS,
      'content-security-policy': EMBEDDED_CSP,
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) {
        return await handleApi(request, env, url);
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

export { WEB_VERSION, validOpenIdFields, validSteamId };
