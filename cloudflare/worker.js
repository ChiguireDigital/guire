/**
 * Güire Cloud — Worker de Cloudflare (plan gratuito)
 *  - Proxy de la Steam Web API: guarda la API key en el servidor (nunca en la app).
 *  - Sincronización multi-dispositivo: horas jugadas por día/juego (canónicas) por SteamID.
 *  - Vinculación de cuenta: valida la aserción OpenID de Steam y emite un token de sincronización.
 *
 * Variables/bindings: DB (D1), STEAM_API_KEY (secret opcional; si no, se lee de meta.steam_api_key)
 * Ruta interna: POST /admin/set-key con Bearer <meta.bootstrap_token> (un solo uso)
 */

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const STEAM_PREFIXES = ['/ISteamUser/', '/IPlayerService/', '/ISteamUserStats/', '/ISteamApps/'];
const TOKEN_PREFIX = 'gsc_';

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}
function err(message, status = 400) {
  return json({ ok: false, error: message }, status);
}
function cleanInt(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const i = Math.trunc(n);
  if (i < min || i > max) return null;
  return i;
}
function validDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}
function validSteamId(s) {
  return typeof s === 'string' && /^\d{17}$/.test(s);
}

async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return TOKEN_PREFIX + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function getSteamKey(env) {
  if (env.STEAM_API_KEY) return env.STEAM_API_KEY;
  const row = await env.DB.prepare("SELECT v FROM meta WHERE k = 'steam_api_key'").first();
  return row?.v || '';
}

async function authUser(request, env) {
  const auth = request.headers.get('authorization') || '';
  const token = auth.replace(/^Bearer\s+/i, '').trim();
  if (!token || !token.startsWith(TOKEN_PREFIX)) return null;
  const hash = await sha256Hex(token);
  const row = await env.DB.prepare('SELECT steamid FROM tokens WHERE token = ?').bind(hash).first();
  return row?.steamid || null;
}

async function handleSteamProxy(request, env, url) {
  if (request.method !== 'GET') return err('Método no permitido', 405);
  const path = url.pathname.slice('/steam'.length);
  if (!STEAM_PREFIXES.some((p) => path.startsWith(p))) return err('Ruta de Steam no permitida', 403);
  const key = await getSteamKey(env);
  if (!key) return err('Proxy sin configurar', 503);
  const target = new URL('https://api.steampowered.com' + path);
  for (const [k, v] of url.searchParams) target.searchParams.set(k, v);
  target.searchParams.set('key', key);
  if (!target.searchParams.has('format')) target.searchParams.set('format', 'json');
  try {
    const res = await fetch(target.toString(), {
      method: 'GET',
      headers: { 'accept': 'application/json', 'user-agent': 'Guire/0.8 (+https://github.com/ChiguireDigital/guire)' },
    });
    const body = await res.arrayBuffer();
    return new Response(body, {
      status: res.status,
      headers: {
        'content-type': res.headers.get('content-type') || 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      },
    });
  } catch (e) {
    console.error('[steam proxy]', e);
    return err('No se pudo contactar con Steam', 502);
  }
}

/** POST /auth/link — re-valida con Steam una aserción OpenID y emite token de sincronización. */
async function handleAuthLink(request, env) {
  if (request.method !== 'POST') return err('Método no permitido', 405);
  let body;
  try { body = await request.json(); } catch { return err('JSON inválido'); }
  const fields = body?.fields;
  if (!fields || typeof fields !== 'object') return err('Faltan campos OpenID');
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) {
    if (!k.startsWith('openid.') || typeof v !== 'string') continue;
    sp.set(k, v);
  }
  sp.set('openid.mode', 'check_authentication');
  if (!sp.get('openid.claimed_id') || !sp.get('openid.sig')) return err('Aserción OpenID incompleta');
  let text = '';
  try {
    const res = await fetch('https://steamcommunity.com/openid/login', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'Guire/0.8' },
      body: sp.toString(),
    });
    text = await res.text();
  } catch (e) {
    console.error('[auth link] steam', e);
    return err('No se pudo validar con Steam', 502);
  }
  if (!/is_valid\s*:\s*true/i.test(text)) return err('OpenID inválido', 401);
  const claimed = sp.get('openid.claimed_id') || '';
  const m = claimed.match(/\/id\/(\d{17})$/);
  if (!m) return err('SteamID inválido', 401);
  const steamid = m[1];
  const now = Math.floor(Date.now() / 1000);
  const token = randomToken();
  const hash = await sha256Hex(token);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (steamid, created_at) VALUES (?, ?) ON CONFLICT(steamid) DO NOTHING').bind(steamid, now),
    env.DB.prepare('INSERT INTO tokens (token, steamid, created_at) VALUES (?, ?, ?)').bind(hash, steamid, now),
  ]);
  return json({ ok: true, steamid, token });
}

/** POST /sync/playtime — el cliente envía los totales actuales de su biblioteca; el servidor calcula los deltas una sola vez. */
async function handleSyncPlaytime(request, env) {
  if (request.method !== 'POST') return err('Método no permitido', 405);
  const steamid = await authUser(request, env);
  if (!steamid) return err('No autorizado', 401);
  let body;
  try { body = await request.json(); } catch { return err('JSON inválido'); }
  const date = body?.date;
  if (!validDate(date)) return err('Fecha inválida');
  const games = Array.isArray(body?.games) ? body.games.slice(0, 3000) : [];
  const imported = Array.isArray(body?.events) ? body.events.slice(0, 30000) : [];
  const now = Math.floor(Date.now() / 1000);

  const [stateRes, eventsRes] = await Promise.all([
    env.DB.prepare('SELECT appid, playtime FROM playtime_state WHERE steamid = ?').bind(steamid).all(),
    env.DB.prepare('SELECT appid, date, minutes_delta FROM play_events WHERE steamid = ?').bind(steamid).all(),
  ]);
  const state = new Map();
  for (const r of stateRes.results || []) state.set(Number(r.appid), Number(r.playtime));
  const events = new Map();
  for (const r of eventsRes.results || []) events.set(`${Number(r.appid)}|${r.date}`, Number(r.minutes_delta));

  const changedState = new Map();
  const changedEvents = new Set();

  // 1) Totales actuales de la biblioteca: primera vez = línea base sin evento; después, solo el delta positivo.
  //    Se calcula ANTES de importar eventos locales para que un delta registrado offline no se cuente dos veces.
  for (const g of games) {
    const appid = cleanInt(g?.appid, 1, 900000000);
    const minutes = cleanInt(g?.minutes ?? g?.playtime_forever, 0, 20000000);
    if (!appid || minutes == null) continue;
    if (!state.has(appid)) {
      state.set(appid, minutes);
      changedState.set(appid, minutes);
      continue;
    }
    const prev = state.get(appid);
    if (minutes > prev) {
      const delta = minutes - prev;
      state.set(appid, minutes);
      changedState.set(appid, minutes);
      const key = `${appid}|${date}`;
      events.set(key, (events.get(key) || 0) + delta);
      changedEvents.add(key);
    }
  }

  // 2) Importación idempotente de eventos locales de un dispositivo (máximo por día/juego).
  for (const ev of imported) {
    const appid = cleanInt(ev?.appid, 1, 900000000);
    const minutes = cleanInt(ev?.minutes ?? ev?.minutes_delta, 0, 100000);
    const d = ev?.date;
    if (!appid || minutes == null || minutes <= 0 || !validDate(d)) continue;
    const key = `${appid}|${d}`;
    const prev = events.get(key) || 0;
    if (minutes > prev) events.set(key, minutes);
    changedEvents.add(key);
  }

  // 3) Persistir cambios en lotes.
  const stmts = [];
  for (const [appid, minutes] of changedState) {
    stmts.push(env.DB.prepare(
      `INSERT INTO playtime_state (steamid, appid, playtime, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(steamid, appid) DO UPDATE SET playtime = excluded.playtime, updated_at = excluded.updated_at`
    ).bind(steamid, appid, minutes, now));
  }
  for (const key of changedEvents) {
    const [a, d] = key.split('|');
    const minutes = events.get(key) || 0;
    if (minutes <= 0) continue;
    stmts.push(env.DB.prepare(
      `INSERT INTO play_events (steamid, appid, date, minutes_delta) VALUES (?, ?, ?, ?)
       ON CONFLICT(steamid, appid, date) DO UPDATE SET minutes_delta = excluded.minutes_delta`
    ).bind(steamid, Number(a), d, minutes));
  }
  for (let i = 0; i < stmts.length; i += 50) {
    await env.DB.batch(stmts.slice(i, i + 50));
  }

  const allEvents = [...events.entries()]
    .map(([key, minutes]) => { const [a, d] = key.split('|'); return { appid: Number(a), date: d, minutes }; })
    .filter((e) => e.minutes > 0)
    .sort((a, b) => (a.date === b.date ? a.appid - b.appid : a.date < b.date ? -1 : 1));
  return json({ ok: true, steamid, events: allEvents, updated: changedState.size });
}

async function handleSyncDelete(request, env) {
  if (request.method !== 'POST') return err('Método no permitido', 405);
  const steamid = await authUser(request, env);
  if (!steamid) return err('No autorizado', 401);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM play_events WHERE steamid = ?').bind(steamid),
    env.DB.prepare('DELETE FROM playtime_state WHERE steamid = ?').bind(steamid),
    env.DB.prepare('DELETE FROM tokens WHERE steamid = ?').bind(steamid),
    env.DB.prepare('DELETE FROM users WHERE steamid = ?').bind(steamid),
  ]);
  return json({ ok: true });
}

async function handleAdminSetKey(request, env) {
  if (request.method !== 'POST') return err('Método no permitido', 405);
  const auth = request.headers.get('authorization') || '';
  const token = auth.replace(/^Bearer\s+/i, '').trim();
  if (!token) return err('No autorizado', 401);
  const boot = await env.DB.prepare("SELECT v FROM meta WHERE k = 'bootstrap_token'").first();
  if (!boot?.v || boot.v !== token) return err('No autorizado', 401);
  const existing = await env.DB.prepare("SELECT v FROM meta WHERE k = 'steam_api_key'").first();
  if (existing?.v) return err('La clave ya está configurada', 409);
  let body;
  try { body = await request.json(); } catch { return err('JSON inválido'); }
  const key = String(body?.steam_api_key || '').trim();
  if (!/^[A-Fa-f0-9]{20,64}$/.test(key)) return err('Clave con formato inválido');
  await env.DB.batch([
    env.DB.prepare("INSERT INTO meta (k, v) VALUES ('steam_api_key', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(key),
    env.DB.prepare("DELETE FROM meta WHERE k = 'bootstrap_token'"),
  ]);
  return json({ ok: true });
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      const path = url.pathname;
      if (path === '/health') return json({ ok: true, name: 'Güire Cloud', version: '1.0.0' });
      if (path.startsWith('/steam/')) return handleSteamProxy(request, env, url);
      if (path === '/auth/link') return handleAuthLink(request, env);
      if (path === '/sync/playtime') return handleSyncPlaytime(request, env);
      if (path === '/sync/delete') return handleSyncDelete(request, env);
      if (path === '/admin/set-key') return handleAdminSetKey(request, env);
      return err('No encontrado', 404);
    } catch (e) {
      console.error('[worker]', e);
      return err('Error interno', 500);
    }
  },
};
