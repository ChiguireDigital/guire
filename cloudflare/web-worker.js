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
  getAccess, accessAllows, sessionSteamId, getProfileLoose, getLibrary, getFriends,
  getPrefs, handleAuthStart, handleAuthCallback, handleLogout, validOpenIdFields,
} from './web-core.js';
import { handleAppApi, serializeUser, ageYears } from './web-api.js';

async function handleHealth(env) {
  const access = await getAccess(env).catch(() => ({ mode: 'private', privateBeta: true }));
  return json({ ok: true, name: 'Güire', version: '1.2.13-next.32', web: WEB_VERSION, cloud: true, access: { mode: access.mode, privateBeta: access.privateBeta } });
}

/** Desktop-compatible /api/me: 401 when signed out, full user payload when signed in. */
async function handleMe(request, env) {
  const steamid = await sessionSteamId(request, env);
  if (!steamid) return apiError('Not authenticated', 401, 'auth_required');
  const access = await getAccess(env);
  if (!accessAllows(access, steamid)) return apiError('Not authenticated', 401, 'auth_required');
  // Snapshot-backed library (same 375 rows, flags and art as desktop); falls back to Steam live.
  const [profile, lib, friends, createdRow] = await Promise.all([
    getProfileLoose(env, steamid),
    getLibrary(env, steamid).catch(() => null),
    getFriends(env, steamid).catch(() => ({ friends: [] })),
    env.DB.prepare('SELECT created_at FROM users WHERE steamid = ?').bind(steamid).first().catch(() => null),
  ]);
  const vitrine = (lib?.games || []).slice(0, 5).map((item) => ({
    appid: item.appid, name: item.name, iconUrl: item.iconUrl, coverImage: item.coverImage, headerImage: item.headerImage,
  }));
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

// ---------- Legal: Libro de Reclamaciones Virtual (public form, stored in D1 `legal_claims`) ----------
const LEGAL_SUPPORT_EMAIL = 'soporte@guire.app';
const LEGAL_PROVIDER = {
  name: 'MAYORA MARTINEZ DIEGO ALEJANDRO', tradeName: 'Güire', ruc: '15616569985',
  address: 'Lima, Perú', email: LEGAL_SUPPORT_EMAIL,
};
const CLAIM_SERVICE = 'Güire — servicio web y aplicación de escritorio';
const CLAIM_AMOUNT = 'S/ 0.00 (servicio gratuito)';
const CLAIM_BODY_LIMIT = 24000;

function collapseClaimText(v) {
  return String(v ?? '').replace(/\u0000/g, '').replace(/\s+/g, ' ').trim();
}
function isClaimEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) && v.length <= 254; }
function isClaimDoc(v) { return /^[A-Za-z0-9-]{5,20}$/.test(v); }
function isClaimPhone(v) { return /^[+]?[\d\s().-]{6,30}$/.test(v); }
function limaStamp(sec) { return new Date((sec - 5 * 3600) * 1000).toISOString().slice(0, 19).replace('T', ' '); }

async function durableLegalRate(env, key, limit, windowMs) {
  const nowMs = Date.now();
  const windowSec = Math.max(1, Math.floor(windowMs / 1000));
  const bucket = Math.floor(nowMs / windowMs);
  const rowKey = `legal-claim:${key}:${bucket}`;
  const now = Math.floor(nowMs / 1000);
  try {
    const row = await env.DB.prepare(
      `INSERT INTO rate_limits (key, window_start, count, updated_at) VALUES (?, ?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET count = rate_limits.count + 1, updated_at = excluded.updated_at
       RETURNING count`
    ).bind(rowKey, bucket * windowSec, now).first();
    const count = Number(row?.count || 0);
    const retryAfter = Math.max(1, Math.ceil(((bucket + 1) * windowMs - nowMs) / 1000));
    return { allowed: count <= limit, count, retryAfter };
  } catch (e) {
    console.error('[legal claim rate] durable limiter failed; using memory fallback', e);
    const blocked = rateLimited(`legal-claim:${key}:${bucket}`, limit, windowMs);
    return { allowed: !blocked, count: 0, retryAfter: 60 };
  }
}

function parseClaimBody(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'Solicitud inválida.' };
  if (collapseClaimText(raw.website)) return { error: 'No se pudo procesar la solicitud.' };
  const claimType = raw.claimType === 'queja' ? 'queja' : raw.claimType === 'reclamo' ? 'reclamo' : '';
  if (!claimType) return { error: 'Selecciona el tipo de solicitud (reclamo o queja).' };
  const consumerName = collapseClaimText(raw.consumerName);
  if (consumerName.length < 3 || consumerName.length > 150) return { error: 'Ingresa tu nombre completo (entre 3 y 150 caracteres).' };
  const docType = ['DNI', 'CE', 'PASAPORTE', 'RUC'].includes(raw.docType) ? raw.docType : '';
  if (!docType) return { error: 'Selecciona un tipo de documento válido.' };
  const docNumber = collapseClaimText(raw.docNumber).toUpperCase();
  if (!isClaimDoc(docNumber)) return { error: 'Ingresa un número de documento válido (5 a 20 caracteres, sin espacios).' };
  const consumerEmail = collapseClaimText(raw.consumerEmail).toLowerCase();
  if (!isClaimEmail(consumerEmail)) return { error: 'Ingresa un correo electrónico válido.' };
  const consumerPhone = collapseClaimText(raw.consumerPhone);
  if (!isClaimPhone(consumerPhone)) return { error: 'Ingresa un teléfono de contacto válido.' };
  const consumerAddress = collapseClaimText(raw.consumerAddress);
  if (consumerAddress.length < 5 || consumerAddress.length > 200) return { error: 'Ingresa tu domicilio.' };
  const minor = raw.minor === true || raw.minor === 1 || raw.minor === 'true';
  let repName = null, repDocNumber = null, repEmail = null, repPhone = null, repAddress = null;
  if (minor) {
    repName = collapseClaimText(raw.repName);
    if (repName.length < 3 || repName.length > 150) return { error: 'Ingresa el nombre del padre, madre o representante.' };
    repDocNumber = collapseClaimText(raw.repDocNumber).toUpperCase();
    if (!isClaimDoc(repDocNumber)) return { error: 'Ingresa un número de documento válido para el padre, madre o representante.' };
    repEmail = collapseClaimText(raw.repEmail).toLowerCase();
    if (!isClaimEmail(repEmail)) return { error: 'Ingresa un correo electrónico válido para el padre, madre o representante.' };
    repPhone = collapseClaimText(raw.repPhone);
    if (!isClaimPhone(repPhone)) return { error: 'Ingresa un teléfono de contacto válido para el padre, madre o representante.' };
    repAddress = collapseClaimText(raw.repAddress);
    if (repAddress.length < 5 || repAddress.length > 200) return { error: 'Ingresa el domicilio del padre, madre o representante.' };
  }
  const detail = collapseClaimText(raw.detail);
  if (detail.length < 10 || detail.length > 4000) return { error: 'Describe el detalle del reclamo o queja (entre 10 y 4000 caracteres).' };
  const request = collapseClaimText(raw.request);
  if (request.length < 5 || request.length > 2000) return { error: 'Indica tu pedido concreto (entre 5 y 2000 caracteres).' };
  if (raw.accepted !== true) return { error: 'Debes declarar que la información es veraz y aceptar los Términos y la Política de Privacidad.' };
  return { claim: { claimType, consumerName, docType, docNumber, consumerEmail, consumerPhone, consumerAddress, minor, repName, repDocNumber, repEmail, repPhone, repAddress, detail, request } };
}

function claimEmailText(c) {
  const lines = [
    'LIBRO DE RECLAMACIONES VIRTUAL — GÜIRE',
    'Hoja de Reclamación N.º ' + c.code,
    'Fecha y hora de presentación: ' + c.createdLocal + ' (hora de Lima, UTC-5)',
    '',
    'PROVEEDOR',
    LEGAL_PROVIDER.name + ' · RUC ' + LEGAL_PROVIDER.ruc,
    LEGAL_PROVIDER.tradeName + ' · ' + LEGAL_PROVIDER.address + ' · ' + LEGAL_SUPPORT_EMAIL,
    '',
    'CONSUMIDOR',
    'Nombre: ' + c.consumerName,
    'Documento: ' + c.docType + ' ' + c.docNumber,
    'Domicilio: ' + c.consumerAddress,
    'Teléfono: ' + c.consumerPhone,
    'Correo: ' + c.consumerEmail,
  ];
  if (c.minor) {
    lines.push('', 'PADRE, MADRE O REPRESENTANTE', 'Nombre: ' + c.repName, 'Documento: ' + c.repDocNumber,
      'Domicilio: ' + c.repAddress, 'Teléfono: ' + c.repPhone, 'Correo: ' + c.repEmail);
  }
  lines.push('', 'BIEN O SERVICIO', c.service + ' · Monto: ' + c.amount, '',
    'TIPO DE SOLICITUD', c.claimType === 'reclamo' ? 'Reclamo (disconformidad con el producto o servicio)' : 'Queja (disconformidad con la atención al público)',
    '', 'DETALLE', c.detail, '', 'PEDIDO CONCRETO', c.request, '',
    'RESPUESTA DEL PROVEEDOR', 'Pendiente. El proveedor responderá en un plazo no mayor a quince (15) días hábiles improrrogables (Ley N.º 29571, art. 24.1).', '',
    'El consumidor declara que la información consignada es veraz y acepta los Términos y Condiciones y la Política de Privacidad.');
  return lines.join('\n');
}

async function sendClaimEmails(env, claim) {
  const mailer = env.EMAIL;
  if (!mailer || typeof mailer.send !== 'function') return { sent: false, status: 'not_configured', messageId: null };
  const from = { email: LEGAL_SUPPORT_EMAIL, name: 'Güire · Libro de Reclamaciones' };
  let sent = false, messageId = null;
  try {
    const r = await mailer.send({
      to: claim.consumerEmail, from, replyTo: LEGAL_SUPPORT_EMAIL,
      subject: `Hoja de Reclamación ${claim.code} — Güire`, text: claimEmailText(claim),
    });
    sent = true; messageId = r?.messageId || null;
  } catch (e) {
    console.error('[legal claim email consumer]', e?.code || e?.message || e);
  }
  try {
    await mailer.send({
      to: LEGAL_SUPPORT_EMAIL, from, replyTo: claim.consumerEmail,
      subject: `[Libro de Reclamaciones] ${claim.claimType === 'reclamo' ? 'Reclamo' : 'Queja'} ${claim.code} — ${claim.consumerName}`,
      text: claimEmailText(claim),
    });
  } catch (e) {
    console.error('[legal claim email notify]', e?.code || e?.message || e);
  }
  return { sent, status: sent ? 'sent' : 'failed', messageId };
}

async function handleLegalClaimSubmit(request, env, url) {
  if (request.method !== 'POST') return apiError('Método no permitido', 405, 'method_not_allowed');
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return apiError('Origen no permitido', 403, 'forbidden');
  const limited = await durableLegalRate(env, clientKey(request), 8, 15 * 60 * 1000);
  if (!limited.allowed) {
    const res = apiError('Demasiadas hojas registradas desde esta conexión. Espera unos minutos antes de intentarlo de nuevo.', 429, 'rate_limited');
    res.headers.set('retry-after', String(limited.retryAfter || 60));
    return res;
  }
  const text = await request.text().catch(() => '');
  if (!text || text.length > CLAIM_BODY_LIMIT) return apiError('La solicitud es demasiado grande o está vacía.', 413, 'payload_too_large');
  let body = null;
  try { body = JSON.parse(text); } catch { return apiError('Solicitud inválida.', 400, 'invalid_input'); }
  const parsed = parseClaimBody(body);
  if (parsed.error) return apiError(parsed.error, 400, 'invalid_input');
  const c = parsed.claim;
  const now = nowSec();
  const createdLocal = limaStamp(now);
  let id = 0, code = '';
  try {
    const res = await env.DB.prepare(
      `INSERT INTO legal_claims (code, claim_type, consumer_name, doc_type, doc_number, consumer_email, consumer_phone, consumer_address,
         is_minor, rep_name, rep_doc_number, rep_email, rep_phone, rep_address, service, amount, detail, request_text, accepted_terms,
         created_at, created_local, email_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      `TMP-${crypto.randomUUID()}`, c.claimType, c.consumerName, c.docType, c.docNumber, c.consumerEmail, c.consumerPhone, c.consumerAddress,
      c.minor ? 1 : 0, c.repName, c.repDocNumber, c.repEmail, c.repPhone, c.repAddress, CLAIM_SERVICE, CLAIM_AMOUNT, c.detail, c.request, 1,
      now, createdLocal, 'pending'
    ).run();
    id = Number(res?.meta?.last_row_id || res?.meta?.lastRowId || 0);
    if (!id) throw new Error('no row id');
    code = `LR-${createdLocal.slice(0, 4)}-${String(id).padStart(6, '0')}`;
    await env.DB.prepare('UPDATE legal_claims SET code = ? WHERE id = ?').bind(code, id).run();
  } catch (e) {
    console.error('[legal claim insert]', e);
    return apiError('No se pudo registrar la hoja en este momento. Inténtalo de nuevo en unos minutos.', 503, 'storage_error');
  }
  const claim = { code, ...c, service: CLAIM_SERVICE, amount: CLAIM_AMOUNT, createdAt: now, createdLocal };
  const email = await sendClaimEmails(env, claim);
  try {
    await env.DB.prepare('UPDATE legal_claims SET email_status = ?, email_message_id = ? WHERE id = ?').bind(email.status, email.messageId || null, id).run();
  } catch (e) { console.warn('[legal claim email status]', e); }
  return json({ ok: true, code, claim: { ...claim, accepted: true, email: { sent: !!email.sent, status: email.status } } });
}

const PUBLIC_API = new Set(['/api/health', '/api/me', '/api/prefs', '/api/local/steam-accounts', '/api/auth/steam', '/api/auth/steam/callback', '/api/auth/logout', '/api/legal/claims']);

async function handleApi(request, env, url) {
  const path = url.pathname;
  const method = request.method.toUpperCase();
  if (path === '/api/health' && method === 'GET') return handleHealth(env);
  if (path === '/api/me' && method === 'GET') return handleMe(request, env);
  if (path === '/api/auth/steam' && method === 'GET') return handleAuthStart(request, env, url);
  if (path === '/api/auth/steam/callback' && method === 'GET') return handleAuthCallback(request, env, url);
  if (path === '/api/auth/logout' && method === 'POST') return handleLogout(request, env, url);
  // Public legal form (Libro de Reclamaciones Virtual): no session required; rate-limited + validated.
  if (path === '/api/legal/claims') return handleLegalClaimSubmit(request, env, url);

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
  "frame-src https://mapgenie.io https://*.mapgenie.io https://www.youtube.com https://www.youtube-nocookie.com https://consent.youtube.com",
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
      'cache-control': isSpaFallback || pathname === '/' || pathname.endsWith('.html') || pathname === '/sw.js' || pathname === '/sw-assets.json' ? 'public, no-cache, no-transform' : (immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'),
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
