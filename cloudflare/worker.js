/**
 * Güire Cloud — Worker de Cloudflare (plan gratuito)
 *  - Proxy de la Steam Web API: guarda la API key en el servidor (nunca en la app).
 *  - Sincronización multi-dispositivo: horas jugadas por día/juego (canónicas) por SteamID.
 *  - Vinculación de cuenta: valida la aserción OpenID de Steam y emite un token de sincronización.
 *  - Configuración pública (medios de apoyo), reportes de problemas y medidor de uso diario.
 *
 * Variables/bindings: DB (D1), STEAM_API_KEY (secret opcional; si no, se lee de meta.steam_api_key)
 * Ruta interna: POST /admin/set-key con Bearer <meta.bootstrap_token> (un solo uso)
 */

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const STEAM_PREFIXES = ['/ISteamUser/', '/IPlayerService/', '/ISteamUserStats/', '/ISteamApps/'];
const TOKEN_PREFIX = 'gsc_';
const DAILY_LIMIT = 100000;
const FEEDBACK_MAX_IMAGE_CHARS = 1000000;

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

// ---------- uso diario (medidor del plan gratuito) ----------
async function bumpUsage(env) {
  try {
    const day = new Date().toISOString().slice(0, 10);
    await env.DB.prepare(
      'INSERT INTO usage_daily (day, requests) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET requests = requests + 1'
    ).bind(day).run();
  } catch (e) {
    console.error('[usage]', e);
  }
}

async function handleUsage(request, env) {
  if (request.method !== 'GET') return err('Método no permitido', 405);
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  let used = 0;
  try {
    const row = await env.DB.prepare('SELECT requests FROM usage_daily WHERE day = ?').bind(day).first();
    used = Number(row?.requests || 0);
  } catch (e) {
    console.error('[usage read]', e);
  }
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0));
  return json({
    ok: true,
    plan: 'Cloudflare Workers · plan gratuito',
    limit: DAILY_LIMIT,
    used,
    remaining: Math.max(0, DAILY_LIMIT - used),
    percent: Math.min(100, Math.round((used / DAILY_LIMIT) * 10000) / 100),
    day,
    resetAt: reset.toISOString(),
  });
}

// ---------- configuración pública (medios de apoyo) ----------
async function handleConfig(request, env) {
  if (request.method !== 'GET') return err('Método no permitido', 405);
  let stored = {};
  try {
    const row = await env.DB.prepare("SELECT v FROM config WHERE k = 'donations'").first();
    if (row?.v) stored = JSON.parse(row.v) || {};
  } catch (e) {
    console.error('[config]', e);
  }
  const pick = (a, b) => String(stored?.[a] || b || '').trim();
  const donations = {
    name: pick('name', env.DONATE_NAME),
    yape: pick('yape', env.DONATE_YAPE),
    plin: pick('plin', env.DONATE_PLIN),
    paypal: pick('paypal', env.DONATE_PAYPAL_URL),
    kofi: pick('kofi', env.DONATE_KOFI_URL),
  };
  donations.configured = !!(donations.yape || donations.plin || donations.paypal || donations.kofi);
  return json({ ok: true, donations });
}

// ---------- reportes de problemas ----------
function detectImage(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  if (dataUrl.length === 0) return null;
  if (dataUrl.length > FEEDBACK_MAX_IMAGE_CHARS) return { error: 'La captura es demasiado grande (máximo ~700 KB).' };
  const m = dataUrl.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!m) return { error: 'Formato de imagen no válido. Usa PNG, JPG o WebP.' };
  const mime = m[1];
  const b64 = m[2];
  let bin;
  try { bin = atob(b64); } catch { return { error: 'La imagen no se pudo decodificar.' }; }
  if (bin.length > 750000) return { error: 'La captura supera el tamaño máximo permitido.' };
  const b = (i) => bin.charCodeAt(i);
  let ok = false;
  if (mime === 'png') ok = bin.length > 8 && b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4E && b(3) === 0x47;
  else if (mime === 'jpeg') ok = bin.length > 3 && b(0) === 0xFF && b(1) === 0xD8 && b(2) === 0xFF;
  else if (mime === 'webp') ok = bin.length > 12 && bin.slice(0, 4) === 'RIFF' && bin.slice(8, 12) === 'WEBP';
  if (!ok) return { error: 'El archivo no parece una imagen válida.' };
  return { mime, b64 };
}

async function handleFeedback(request, env) {
  if (request.method !== 'POST') return err('Método no permitido', 405);
  let body;
  try { body = await request.json(); } catch { return err('JSON inválido'); }
  const message = String(body?.message || '').trim();
  if (message.length < 10) return err('Describe el problema con un poco más de detalle.');
  if (message.length > 2500) return err('El mensaje es demasiado largo (máximo 2500 caracteres).');
  const version = String(body?.version || '').slice(0, 40);
  const page = String(body?.page || '').slice(0, 160);
  const steamidRaw = String(body?.steamid || '');
  const steamid = validSteamId(steamidRaw) ? steamidRaw : null;

  let image = null;
  if (body?.screenshot) {
    image = detectImage(body.screenshot);
    if (image?.error) return err(image.error);
  }
  const now = Math.floor(Date.now() / 1000);
  try {
    await env.DB.prepare(
      `INSERT INTO feedback (created_at, app_version, steamid, page, message, screenshot_mime, screenshot_b64)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(now, version, steamid, page, message, image?.mime || null, image?.b64 || null).run();
  } catch (e) {
    console.error('[feedback insert]', e);
    return err('No se pudo guardar el reporte', 500);
  }
  return json({ ok: true });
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
      headers: { 'accept': 'application/json', 'user-agent': 'Guire/0.9 (+https://github.com/ChiguireDigital/guire)' },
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
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'Guire/0.9' },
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
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      await bumpUsage(env);
      if (path === '/health') return json({ ok: true, name: 'Güire Cloud', version: '1.1.0' });
      if (path === '/usage') return handleUsage(request, env);
      if (path === '/config') return handleConfig(request, env);
      if (path === '/feedback') return handleFeedback(request, env);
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
