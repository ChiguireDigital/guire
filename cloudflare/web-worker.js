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
  APP_VERSION, WEB_VERSION, BUILD_COMMIT, BUILD_ID, SESSION_COOKIE, SECURITY_HEADERS, json, apiError, nowSec, validSteamId, clientKey, rateLimited,
  getAccess, accessAllows, sessionSteamId, getProfileLoose, getLibrary, getFriends,
  getPrefs, savePrefs, handleAuthStart, handleAuthCallback, handleLogout, validOpenIdFields, readJsonLimited,
} from './web-core.js';
import { handleAppApi, serializeUser, ageYears } from './web-api.js';

async function handleHealth(env) {
  const access = await getAccess(env).catch(() => ({ mode: 'private', privateBeta: true }));
  return json({ ok: true, name: 'Güire', version: APP_VERSION, web: WEB_VERSION, commit: BUILD_COMMIT, build: BUILD_ID, cloud: true, access: { mode: access.mode, privateBeta: access.privateBeta } });
}

/** Desktop-compatible /api/me payload; signed-out web visitors get 200 { authenticated:false } (no console 401). */
async function handleMe(request, env) {
  const steamid = await sessionSteamId(request, env);
  if (!steamid) return json({ authenticated: false });
  const access = await getAccess(env);
  if (!accessAllows(access, steamid)) return json({ authenticated: false });
  // Snapshot-backed library (same 375 rows, flags and art as desktop); falls back to Steam live.
  const [profile, lib, friends, createdRow, prefs] = await Promise.all([
    getProfileLoose(env, steamid),
    getLibrary(env, steamid).catch(() => null),
    getFriends(env, steamid).catch(() => ({ friends: [] })),
    env.DB.prepare('SELECT created_at FROM users WHERE steamid = ?').bind(steamid).first().catch(() => null),
    getPrefs(env, request, steamid).catch(() => null),
  ]);
  const vitrine = (lib?.games || []).slice(0, 5).map((item) => ({
    appid: item.appid, name: item.name, iconUrl: item.iconUrl, coverImage: item.coverImage, headerImage: item.headerImage,
  }));
  const createdAt = Number(createdRow?.created_at || nowSec());
  const user = serializeUser(profile, createdAt);
  // Steam exposes the profile publicly but returns an empty GetOwnedGames response when
  // "Game details" is private; surface that so the UI can show the privacy guidance.
  if (lib?.private) user.isPrivate = true;
  return json({
    authenticated: true,
    user,
    steamAgeYears: ageYears(profile.accountCreated),
    friendsCount: (friends.friends || []).length,
    badgesCount: 0,
    supportTotalCents: 0,
    cloud: { enabled: true, linked: true, steamid },
    vitrine,
    webOnboardingDone: !!(prefs && prefs.webOnboardingDone),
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

async function durablePublicRate(env, prefix, key, limit, windowMs) {
  const nowMs = Date.now();
  const windowSec = Math.max(1, Math.floor(windowMs / 1000));
  const bucket = Math.floor(nowMs / windowMs);
  const rowKey = `${prefix}:${key}:${bucket}`;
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
    console.error(`[${prefix} rate] durable limiter failed; using memory fallback`, e);
    const blocked = rateLimited(`${prefix}:${key}:${bucket}`, limit, windowMs);
    return { allowed: !blocked, count: 0, retryAfter: 60 };
  }
}
function durableLegalRate(env, key, limit, windowMs, scope = 'legal-claim') { return durablePublicRate(env, scope, key, limit, windowMs); }
function rateLimitedApiResponse(limited, message = 'Demasiadas solicitudes. Espera un momento.') {
  const res = apiError(message, 429, 'rate_limited');
  if (limited?.retryAfter) res.headers.set('retry-after', String(limited.retryAfter));
  return res;
}
function loginRateRedirect(url) {
  return new Response(null, {
    status: 302,
    headers: { location: '/login?error=rate', 'cache-control': 'no-store', ...SECURITY_HEADERS },
  });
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
  // Never send automatic mail to the consumer-supplied address (issue #78): the public form could
  // otherwise be abused to send arbitrary text/phishing from soporte@guire.app. The receipt screen
  // offers a client-side mailto: copy instead, and only the fixed support inbox is notified.
  if (!mailer || typeof mailer.send !== 'function') return { sent: false, status: 'not_configured', messageId: null };
  const mailLimit = await durableLegalRate(env, 'all', 60, 24 * 3600 * 1000, 'legal-claim-email-global');
  if (!mailLimit.allowed) return { sent: false, status: 'throttled', messageId: null };
  const from = { email: LEGAL_SUPPORT_EMAIL, name: 'Güire · Libro de Reclamaciones' };
  let messageId = null;
  try {
    const r = await mailer.send({
      to: LEGAL_SUPPORT_EMAIL, from,
      subject: `[Libro de Reclamaciones] ${claim.claimType === 'reclamo' ? 'Reclamo' : 'Queja'} ${claim.code} — ${claim.consumerName}`,
      text: claimEmailText(claim),
    });
    messageId = r?.messageId || null;
  } catch (e) {
    console.error('[legal claim email notify]', e?.code || e?.message || e);
  }
  return { sent: false, status: messageId ? 'support_notified' : 'failed', messageId };
}

async function handleLegalClaimSubmit(request, env, url) {
  if (request.method !== 'POST') return apiError('Método no permitido', 405, 'method_not_allowed');
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return apiError('Origen no permitido', 403, 'forbidden');
  const limited = await durableLegalRate(env, clientKey(request), 8, 15 * 60 * 1000);
  if (!limited.allowed) return rateLimitedApiResponse(limited, 'Demasiadas hojas registradas desde esta conexión. Espera unos minutos antes de intentarlo de nuevo.');
  const globalLimited = await durableLegalRate(env, 'all', 200, 24 * 3600 * 1000, 'legal-claim-global');
  if (!globalLimited.allowed) return rateLimitedApiResponse(globalLimited, 'El Libro de Reclamaciones recibió demasiadas solicitudes hoy. Inténtalo de nuevo mañana.');
  const parsedBody = await readJsonLimited(request, CLAIM_BODY_LIMIT);
  if (parsedBody.error) return parsedBody.error;
  const body = parsedBody.data;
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

// ---------- Operational error telemetry + email alerts (D1 `error_events`, 30-day retention in cloud cron) ----------
const TELEMETRY_BODY_LIMIT = 8192;
const ERROR_ALERT_COOLDOWN_SEC = 30 * 60;
const IGNORED_CLIENT_ERROR_RE = /^(Script error\.?|ResizeObserver loop.*|Loading chunk .* failed|Failed to fetch|NetworkError.*|Load failed|AbortError.*|The user aborted a request.*|Cancelled)/i;

function fnv1aHex(str) {
  let h = 0x811c9dc5;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
function sanitizeRoutePath(v) {
  const raw = String(v || '/');
  const path = raw.split(/[?#]/)[0].replace(/\/{2,}/g, '/').slice(0, 160);
  return path.startsWith('/') ? path : '/';
}
async function sendWebOpsEmail(env, { subject, text }) {
  const mailer = env && env.EMAIL;
  if (!mailer || typeof mailer.send !== 'function') return false;
  try {
    await mailer.send({
      from: { email: LEGAL_SUPPORT_EMAIL, name: 'Güire · Monitor' },
      to: LEGAL_SUPPORT_EMAIL,
      subject: String(subject || '[Güire] Aviso').slice(0, 180),
      text: String(text || '').slice(0, 3800),
    });
    return true;
  } catch (e) {
    console.error('[ops email]', e?.code || e?.message || e);
    return false;
  }
}
async function recordErrorEvent(env, entry) {
  const now = nowSec();
  const day = new Date(now * 1000).toISOString().slice(0, 10);
  const source = String(entry.source || 'web').slice(0, 32);
  const kind = String(entry.kind || 'error').slice(0, 32);
  const message = String(entry.message || 'Error').replace(/\s+/g, ' ').trim().slice(0, 400) || 'Error';
  const route = sanitizeRoutePath(entry.route);
  const stack = entry.stack ? String(entry.stack).slice(0, 1800) : null;
  // Issue #78: group alerts by source + kind + route (never by message), so rotating the error
  // text cannot bypass the 30-minute cooldown and flood the support inbox.
  const fingerprint = fnv1aHex(`${source}|${kind}|${route}`);
  let shouldAlert = true;
  try {
    const recent = await env.DB.prepare('SELECT id FROM error_events WHERE fingerprint = ? AND alerted_at IS NOT NULL AND alerted_at > ? LIMIT 1').bind(fingerprint, now - ERROR_ALERT_COOLDOWN_SEC).first();
    if (recent) shouldAlert = false;
  } catch { /* if lookup fails, keep alert */ }
  if (shouldAlert) {
    const alertCap = await durablePublicRate(env, 'error-alert-global', 'all', 12, 60 * 60 * 1000);
    if (!alertCap.allowed) shouldAlert = false;
  }
  let id = 0;
  try {
    const res = await env.DB.prepare(
      `INSERT INTO error_events (source, kind, fingerprint, message, stack, route, status, app_version, user_agent, steamid, created_at, created_day, alerted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      source, kind, fingerprint, message, stack, route,
      entry.status == null ? null : Number(entry.status),
      entry.appVersion ? String(entry.appVersion).slice(0, 40) : null,
      entry.userAgent ? String(entry.userAgent).slice(0, 220) : null,
      entry.steamid ? String(entry.steamid).slice(0, 20) : null,
      now, day, shouldAlert ? now : null
    ).run();
    id = Number(res?.meta?.last_row_id || res?.meta?.lastRowId || 0);
  } catch (e) {
    console.error('[error_events insert]', e);
    return { id: 0, alerted: false };
  }
  let alerted = false;
  if (shouldAlert) {
    const label = source === 'web-server' ? 'Error del servidor web' : 'Error de cliente web';
    const lines = [
      `${label} (${kind}) en ${route}`,
      `Mensaje: ${message}`,
      entry.status ? `HTTP: ${entry.status}` : '',
      entry.appVersion ? `Versión: ${entry.appVersion}` : '',
      entry.userAgent ? `Navegador: ${entry.userAgent}` : '',
      `Hora UTC: ${new Date(now * 1000).toISOString()}`,
      `Huella: ${fingerprint} · evento #${id}`,
      stack ? `\nStack:\n${stack}` : '',
      '\nLos eventos iguales se agrupan y no vuelven a avisar durante 30 minutos.',
    ].filter(Boolean);
    alerted = await sendWebOpsEmail(env, { subject: `[Güire Web] ${label}: ${message.slice(0, 80)}`, text: lines.join('\n') });
    try { await env.DB.prepare('UPDATE error_events SET alerted_at = ? WHERE id = ?').bind(alerted ? now : null, id).run(); } catch { /* best effort */ }
  }
  return { id, alerted, fingerprint };
}
async function handleTelemetryError(request, env, url) {
  if (request.method !== 'POST') return apiError('Method not allowed', 405, 'method_not_allowed');
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return apiError('Origen no permitido', 403, 'forbidden');
  const limited = await durablePublicRate(env, 'telemetry-error', clientKey(request), 20, 10 * 60 * 1000);
  if (!limited.allowed) return rateLimitedApiResponse(limited, 'Too many error reports');
  const globalLimited = await durablePublicRate(env, 'telemetry-error-global', 'all', 1000, 24 * 3600 * 1000);
  if (!globalLimited.allowed) return rateLimitedApiResponse(globalLimited, 'Too many error reports');
  const parsedBody = await readJsonLimited(request, TELEMETRY_BODY_LIMIT);
  if (parsedBody.error) return parsedBody.error;
  const body = parsedBody.data;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return apiError('Invalid payload', 400, 'invalid_input');
  const kind = ['error', 'unhandledrejection', 'boundary', 'server'].includes(body.kind) ? body.kind : 'error';
  const message = collapseClaimText(body.message).slice(0, 400);
  if (!message) return apiError('Invalid payload', 400, 'invalid_input');
  if (kind !== 'server' && IGNORED_CLIENT_ERROR_RE.test(message)) return json({ ok: true, ignored: true });
  const route = sanitizeRoutePath(body.route);
  const stack = typeof body.stack === 'string' ? body.stack.slice(0, 1800) : null;
  const version = collapseClaimText(body.version).slice(0, 40);
  const userAgent = String(request.headers.get('user-agent') || '').slice(0, 220);
  const steamid = await sessionSteamId(request, env).catch(() => null);
  const recorded = await recordErrorEvent(env, { source: 'web-client', kind, message, stack, route, appVersion: version, userAgent, steamid });
  return json({ ok: true, id: recorded.id || undefined, alerted: recorded.alerted });
}

const PUBLIC_API = new Set(['/api/health', '/api/me', '/api/prefs', '/api/local/steam-accounts', '/api/auth/steam', '/api/auth/steam/callback', '/api/auth/logout', '/api/legal/claims', '/api/telemetry/error']);

async function handleApi(request, env, url) {
  const path = url.pathname;
  const method = request.method.toUpperCase();
  if (path === '/api/health' && method === 'GET') return handleHealth(env);
  if (path === '/api/me' && method === 'GET') return handleMe(request, env);
  if (path === '/api/auth/steam' && method === 'GET') {
    const startLimit = await durablePublicRate(env, 'auth-start', clientKey(request), 30, 10 * 60 * 1000);
    if (!startLimit.allowed) return rateLimitedApiResponse(startLimit, 'Demasiados intentos. Espera un momento.');
    const startGlobal = await durablePublicRate(env, 'auth-start-global', 'all', 300, 10 * 60 * 1000);
    if (!startGlobal.allowed) return rateLimitedApiResponse(startGlobal, 'Demasiados intentos. Espera un momento.');
    return handleAuthStart(request, env, url);
  }
  if (path === '/api/auth/steam/callback' && method === 'GET') {
    const cbLimit = await durablePublicRate(env, 'auth-callback', clientKey(request), 40, 10 * 60 * 1000);
    if (!cbLimit.allowed) return loginRateRedirect(url);
    const cbGlobal = await durablePublicRate(env, 'auth-callback-global', 'all', 400, 10 * 60 * 1000);
    if (!cbGlobal.allowed) return loginRateRedirect(url);
    return handleAuthCallback(request, env, url);
  }
  if (path === '/api/auth/logout' && method === 'POST') return handleLogout(request, env, url);
  // Public legal form (Libro de Reclamaciones Virtual): no session required; rate-limited + validated.
  if (path === '/api/legal/claims') return handleLegalClaimSubmit(request, env, url);
  // Operational client/server error telemetry (rate-limited; stores + emails throttled alerts).
  if (path === '/api/telemetry/error') return handleTelemetryError(request, env, url);

  // Preferences and the local-accounts probe are used before sign-in (login page language, etc.).
  const maybeUser = await sessionSteamId(request, env);
  if (path === '/api/local/steam-accounts' && method === 'GET') return json({ accounts: [] });
  if (path === '/api/prefs' && method === 'GET') {
    const readLimit = await durablePublicRate(env, 'prefs-read', clientKey(request), 600, 10 * 60 * 1000);
    if (!readLimit.allowed) return rateLimitedApiResponse(readLimit);
    return json(await getPrefs(env, request, maybeUser));
  }
  if (path === '/api/prefs' && method === 'POST') {
    // Issue #75: durable rate limit before parsing + 4 KB byte-capped JSON + mandatory JSON Content-Type.
    const writeLimit = await durablePublicRate(env, 'prefs-write', clientKey(request), 120, 10 * 60 * 1000);
    if (!writeLimit.allowed) return rateLimitedApiResponse(writeLimit);
    const parsed = await readJsonLimited(request, 4096);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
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
    if (body?.webOnboardingDone !== undefined) {
      if (!maybeUser) return apiError('Not authenticated', 401, 'auth_required');
      patch.webOnboardingDone = !!body.webOnboardingDone;
    }
    if (body?.language === undefined && body?.timezone === undefined && body?.widgetEnabled === undefined && body?.webOnboardingDone === undefined) return apiError('No preferences to update', 400, 'invalid_input');
    await savePrefs(env, maybeUser || '', patch);
    return json({ ok: true, ...(await getPrefs(env, request, maybeUser)) });
  }

  // Everything else requires a valid browser session + allowed access.
  const steamid = await sessionSteamId(request, env);
  if (!steamid) return apiError('Not authenticated', 401, 'auth_required');
  const access = await getAccess(env);
  if (!accessAllows(access, steamid)) return apiError('Not authenticated', 401, 'auth_required');
  // Issue #79: durable (D1) per-account limiter shared across isolates/colo instead of an in-memory Map.
  const apiLimit = await durablePublicRate(env, 'api', steamid, 300, 60 * 1000);
  if (!apiLimit.allowed) return rateLimitedApiResponse(apiLimit, 'Demasiadas solicitudes. Espera un momento.');
  const routeLimits = [];
  if (method === 'GET' && path === '/api/dashboard') routeLimits.push(['route-dashboard', steamid, 120, 60 * 1000, 'Demasiadas solicitudes al panel. Espera un momento.']);
  if (method === 'GET' && path === '/api/games') routeLimits.push(['route-games', steamid, 120, 60 * 1000, 'Demasiadas solicitudes a la biblioteca. Espera un momento.']);
  if (method === 'GET' && path === '/api/catalog/search') {
    routeLimits.push(['route-catalog-ip', clientKey(request), 300, 60 * 1000, 'Demasiadas búsquedas. Espera un momento.']);
    routeLimits.push(['route-catalog', steamid, 120, 60 * 1000, 'Demasiadas búsquedas. Espera un momento.']);
    routeLimits.push(['route-catalog-day', steamid, 3000, 24 * 3600 * 1000, 'Límite diario de búsquedas alcanzado.']);
  }
  if (path === '/api/export') {
    routeLimits.push(['route-export-hour', steamid, 60, 3600 * 1000, 'Límite temporal de exportaciones alcanzado.']);
    routeLimits.push(['route-export-day', steamid, 200, 24 * 3600 * 1000, 'Límite diario de exportaciones alcanzado.']);
  }
  if (path.startsWith('/api/review-import/')) {
    const kind = path.endsWith('/apply') ? 'apply' : (path.endsWith('/preview') ? 'preview' : 'search');
    const daily = kind === 'apply' ? 30 : (kind === 'preview' ? 100 : 500);
    routeLimits.push([`route-review-import-${kind}`, steamid, daily, 24 * 3600 * 1000, 'Límite diario de importación de reseñas alcanzado.']);
    routeLimits.push(['route-review-import-minute', steamid, 60, 60 * 1000, 'Demasiadas solicitudes de importación. Espera un momento.']);
  }
  for (const [scope, identity, limit, windowMs, message] of routeLimits) {
    const lim = await durablePublicRate(env, scope, identity, limit, windowMs);
    if (!lim.allowed) return rateLimitedApiResponse(lim, message);
  }
  // Same-origin guard for state-changing requests when the browser sends Origin.
  if (method !== 'GET' && method !== 'HEAD') {
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return apiError('Origen no permitido', 403, 'forbidden');
  }
  return handleAppApi(request, env, url, steamid, null);
}

// ---------- PWA manifest served dynamically with the visitor's language (static dist copy kept as fallback) ----------
const MANIFEST_I18N = {
  es: {
    lang: 'es', description: 'Tus horas de juego, logros, biblioteca y amigos de Steam. La misma app, también en el navegador.',
    wide: 'Güire en escritorio', narrow: 'Güire en el móvil',
    shortcuts: [['Inicio', 'Inicio'], ['Mis juegos', 'Juegos'], ['Amigos', 'Amigos'], ['Reseñas', 'Reseñas']],
  },
  en: {
    lang: 'en', description: 'Your Steam playtime, achievements, library and friends. The same app, also in your browser.',
    wide: 'Güire on desktop', narrow: 'Güire on mobile',
    shortcuts: [['Home', 'Home'], ['My games', 'Games'], ['Friends', 'Friends'], ['Reviews', 'Reviews']],
  },
  pt: {
    lang: 'pt', description: 'Suas horas de jogo, conquistas, biblioteca e amigos do Steam. O mesmo app, também no navegador.',
    wide: 'Güire no computador', narrow: 'Güire no celular',
    shortcuts: [['Início', 'Início'], ['Meus jogos', 'Jogos'], ['Amigos', 'Amigos'], ['Avaliações', 'Avaliações']],
  },
  fr: {
    lang: 'fr', description: 'Vos heures de jeu, succès, bibliothèque et amis Steam. La même appli, aussi dans votre navigateur.',
    wide: 'Güire sur ordinateur', narrow: 'Güire sur mobile',
    shortcuts: [['Accueil', 'Accueil'], ['Mes jeux', 'Jeux'], ['Amis', 'Amis'], ['Avis', 'Avis']],
  },
  de: {
    lang: 'de', description: 'Deine Spielzeit, Erfolge, Bibliothek und Steam-Freunde. Dieselbe App, auch im Browser.',
    wide: 'Güire am Computer', narrow: 'Güire auf dem Smartphone',
    shortcuts: [['Start', 'Start'], ['Meine Spiele', 'Spiele'], ['Freunde', 'Freunde'], ['Bewertungen', 'Bewertungen']],
  },
};

function manifestLang(request) {
  const cookie = request.headers.get('cookie') || '';
  const m = /(?:^|;\s*)guire_lang=(es|en|pt|fr|de)(?:;|$)/.exec(cookie);
  if (m) return m[1];
  const al = request.headers.get('accept-language') || '';
  for (const part of al.split(',')) {
    const code = part.trim().slice(0, 2).toLowerCase();
    if (MANIFEST_I18N[code]) return code;
  }
  return 'es';
}

function handleManifest(request, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { ...SECURITY_HEADERS, allow: 'GET, HEAD' } });
  const forced = (url.searchParams.get('lang') || '').toLowerCase();
  const lang = MANIFEST_I18N[forced] ? forced : manifestLang(request);
  const t = MANIFEST_I18N[lang];
  const routes = ['/', '/juegos', '/amigos', '/resenas'];
  const manifest = {
    name: 'Güire',
    short_name: 'Güire',
    description: t.description,
    lang: t.lang,
    dir: 'ltr',
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    orientation: 'any',
    background_color: '#090405',
    theme_color: '#0E0709',
    categories: ['games', 'entertainment', 'social'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    screenshots: [
      { src: '/screenshots/gui-mobile.webp', sizes: '1170x2532', type: 'image/webp', form_factor: 'narrow', label: t.narrow },
      { src: '/screenshots/gui-desktop.webp', sizes: '1440x900', type: 'image/webp', form_factor: 'wide', label: t.wide },
    ],
    shortcuts: t.shortcuts.map((pair, i) => ({
      name: pair[0],
      short_name: pair[1],
      url: routes[i],
      icons: i === 0 ? [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }] : undefined,
    })),
    launch_handler: { client_mode: 'navigate-existing' },
    prefer_related_applications: false,
  };
  const body = JSON.stringify(manifest);
  return new Response(request.method === 'HEAD' ? null : body, {
    status: 200,
    headers: {
      'content-type': 'application/manifest+json; charset=utf-8',
      'cache-control': 'public, max-age=60, stale-while-revalidate=300',
      vary: 'Accept-Language, Cookie',
      ...SECURITY_HEADERS,
    },
  });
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

function embeddedAssetResponse(request, url, loginPrivate = null) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: SECURITY_HEADERS });
  let pathname = url.pathname;
  try { pathname = decodeURIComponent(pathname); } catch { /* keep raw */ }
  const legalPath = pathname.replace(/\/+$/, '') || '/';
  const legalAlias = { '/privacidad': '/privacidad/index.html', '/terminos': '/terminos/index.html', '/libro-reclamaciones': '/libro-reclamaciones/index.html', '/soporte': '/soporte/index.html' }[legalPath];
  const loginAsset = embeddedAsset('/login/index.html');
  const wantsLogin = pathname === '/login' || pathname === '/login/' || pathname === '/login.html' || pathname === '/login/index.html';
  let asset = null;
  if (legalAlias && embeddedAsset(legalAlias)) { asset = embeddedAsset(legalAlias); pathname = legalAlias; }
  else if (wantsLogin && loginAsset) { asset = loginAsset; pathname = '/login/index.html'; }
  else asset = embeddedAsset(pathname);
  let isSpaFallback = false;
  if (!asset) {
    if (/\.[a-z0-9]{1,8}$/i.test(pathname)) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS } });
    const cookie = request.headers.get('cookie') || '';
    const hasSessionCookie = /(?:^|;\s*)guire_web_session=/.test(cookie);
    // Unauthenticated visits get the lightweight static login (no app JS); signed-in users get the SPA.
    if (!hasSessionCookie && loginAsset) {
      asset = loginAsset;
      pathname = '/login/index.html';
    } else {
      asset = embeddedAsset('/index.html');
      isSpaFallback = true;
    }
  }
  if (!asset) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS } });
  const isLoginHtml = pathname === '/login/index.html';
  const cacheKey = isSpaFallback ? '/index.html' : (isLoginHtml && loginPrivate !== null ? `${pathname}#${loginPrivate ? 'private' : 'public'}` : pathname);
  let bytes = EMBEDDED_CACHE.get(cacheKey);
  if (!bytes) {
    const bin = atob(asset.b || '');
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    // Render the private/public access state in the initial HTML so the login layout never shifts
    // after /api/health resolves (CLS 0 on mobile; #50/#52/#53).
    if (isLoginHtml && loginPrivate !== null) {
      let html = new TextDecoder().decode(bytes);
      if (loginPrivate) html = html.replace('id="login-private" role="status" hidden', 'id="login-private" role="status"');
      else html = html.replace('<div class="access-page" id="login-page">', '<div class="access-page is-public" id="login-page">');
      bytes = new TextEncoder().encode(html);
    }
    if (EMBEDDED_CACHE.size < 200) EMBEDDED_CACHE.set(cacheKey, bytes);
  }
  const immutable = /^\/assets\//.test(pathname) && /-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/i.test(pathname);
  // Brand + PWA artwork is stable: cache it for 30 days instead of revalidating every hour (#49).
  const longLived = /^\/(icons\/|screenshots\/|login-covers\/|favicon\.(?:png|svg)$|logo-mark\.(?:svg|png)$|og-image\.png$)/.test(pathname);
  return new Response(request.method === 'HEAD' ? null : bytes, {
    status: 200,
    headers: {
      'content-type': asset.t || 'application/octet-stream',
      'content-length': String(bytes.length),
      'cache-control': isSpaFallback || pathname === '/' || pathname.endsWith('.html') || pathname === '/sw.js' || pathname === '/sw-assets.json' ? 'public, no-cache, no-transform' : (immutable ? 'public, max-age=31536000, immutable' : (longLived ? 'public, max-age=2592000' : 'public, max-age=3600')),
      ...SECURITY_HEADERS,
      'content-security-policy': EMBEDDED_CSP,
    },
  });
}

const CACHEABLE_API_GET = [
  /^\/api\/games(\/|$)/, /^\/api\/dashboard$/, /^\/api\/collection(\/|$)/, /^\/api\/friends(\/|$)/,
  /^\/api\/achievements(\/|$)/, /^\/api\/profile(\/|$)/, /^\/api\/goals(\/|$)/, /^\/api\/lists(\/|$)/,
  /^\/api\/reviews\/mine\/keys$/, /^\/api\/catalog(\/|$)/, /^\/api\/playground(\/|$)/,
];

/** Private ETag/304 + short private cache headers for heavy authenticated GET endpoints. */
async function withApiETag(request, url, res) {
  if (request.method !== 'GET' || res.status !== 200) return res;
  if (!CACHEABLE_API_GET.some((re) => re.test(url.pathname))) return res;
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) return res;
  const text = await res.text();
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  const etag = `"${text.length.toString(36)}-${h.toString(36)}"`;
  const inm = request.headers.get('if-none-match') || '';
  const cacheHeaders = { etag, 'cache-control': 'private, max-age=30, stale-while-revalidate=60', vary: 'Cookie', ...SECURITY_HEADERS };
  if (inm && inm.split(',').map((s) => s.trim()).includes(etag)) {
    return new Response(null, { status: 304, headers: cacheHeaders });
  }
  const headers = new Headers(res.headers);
  headers.delete('content-length');
  for (const [k, v] of Object.entries(cacheHeaders)) headers.set(k, v);
  return new Response(text, { status: 200, headers });
}

const STEAM_IMG_HOSTS = /(^|\.)(steamstatic\.com|akamaihd\.net|steamcommunity\.com)$/i;

function imageRateLimited(limited) {
  const headers = new Headers({ 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
  if (limited?.retryAfter) headers.set('retry-after', String(limited.retryAfter));
  return new Response('Too many image requests', { status: 429, headers });
}

/** Same-origin resized WebP proxy for heavy Steam community backgrounds (wsrv.nl resizing + edge cache). */
async function handleSteamImageProxy(request, env, url, ctx) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: SECURITY_HEADERS });
  // Issue #79: durable per-IP + global limits before touching cache/fetch (prevents filling
  // caches.default with unique URLs). Also reject non-default ports and URL credentials.
  const ipLimit = await durablePublicRate(env, 'steam-img-ip', clientKey(request), 300, 10 * 60 * 1000);
  if (!ipLimit.allowed) return imageRateLimited(ipLimit);
  const globalLimit = await durablePublicRate(env, 'steam-img-global', 'all', 5000, 10 * 60 * 1000);
  if (!globalLimit.allowed) return imageRateLimited(globalLimit);
  const raw = url.searchParams.get('u') || '';
  if (!raw || raw.length > 600) return new Response('Bad image url', { status: 400, headers: SECURITY_HEADERS });
  let target;
  try { target = new URL(raw); } catch { return new Response('Bad image url', { status: 400, headers: SECURITY_HEADERS }); }
  if (target.protocol !== 'https:' || !STEAM_IMG_HOSTS.test(target.hostname) || target.port || target.username || target.password) {
    return new Response('Forbidden image host', { status: 400, headers: SECURITY_HEADERS });
  }
  target.hash = '';
  const width = Math.max(160, Math.min(640, Math.trunc(Number(url.searchParams.get('w')) || 480)));
  const cacheKeyUrl = `${url.origin}/img/steam-bg?u=${encodeURIComponent(target.href)}&w=${width}&v=1`;
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  let cacheKey = null;
  try { cacheKey = new Request(cacheKeyUrl, { method: 'GET' }); } catch { /* noop */ }
  if (cache && cacheKey) {
    const hit = await cache.match(cacheKey).catch(() => null);
    if (hit) return request.method === 'HEAD' ? new Response(null, { status: hit.status, headers: hit.headers }) : hit;
  }
  try {
    const upstream = `https://wsrv.nl/?url=${encodeURIComponent(target.href)}&w=${width}&output=webp&q=70&we`;
    const r = await fetch(upstream, { headers: { accept: 'image/webp,image/*,*/*;q=0.8', 'user-agent': 'Güire/1.0 (image resize proxy)' }, signal: AbortSignal.timeout(12000) });
    const ct = r.headers.get('content-type') || '';
    if (!r.ok || !ct.startsWith('image/')) {
      // Proxy unavailable: fall back to the original image (browser still shows it; not cached as immutable).
      return new Response(null, { status: 302, headers: { location: target.href, 'cache-control': 'public, max-age=300', ...SECURITY_HEADERS } });
    }
    const buf = await r.arrayBuffer();
    const headers = new Headers({
      'content-type': ct,
      'content-length': String(buf.byteLength),
      'cache-control': 'public, max-age=2592000, immutable',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    });
    const res = new Response(request.method === 'HEAD' ? null : buf, { status: 200, headers });
    if (cache && cacheKey) { try { (ctx && ctx.waitUntil ? ctx.waitUntil(cache.put(cacheKey, res.clone())) : cache.put(cacheKey, res.clone())); } catch { /* noop */ } }
    return res;
  } catch {
    return new Response(null, { status: 302, headers: { location: target.href, 'cache-control': 'public, max-age=300', ...SECURITY_HEADERS } });
  }
}

const LEGACY_REDIRECTS = {
  '/biblioteca': '/juegos',
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/img/steam-bg') return await handleSteamImageProxy(request, env, url, ctx);
      if (url.pathname.startsWith('/api/')) {
        const rawRes = await handleApi(request, env, url);
        const res = await withApiETag(request, url, rawRes);
        if (res.status >= 500 && url.pathname !== '/api/telemetry/error') {
          const task = (async () => {
            const body = await res.clone().text().catch(() => '');
            await recordErrorEvent(env, {
              source: 'web-server', kind: 'server', message: `HTTP ${res.status} en ${url.pathname}${body ? `: ${body}` : ''}`,
              route: url.pathname, status: res.status, userAgent: request.headers.get('user-agent') || '', steamid: null,
            });
          })().catch(() => {});
          if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(task);
        }
        return res;
      }
      if ((request.method === 'GET' || request.method === 'HEAD') && LEGACY_REDIRECTS[url.pathname]) {
        return new Response(null, { status: 302, headers: { location: LEGACY_REDIRECTS[url.pathname] + url.search, 'cache-control': 'no-store' } });
      }
      if (url.pathname === '/manifest.webmanifest') return handleManifest(request, url);
      if (typeof EMBEDDED_ASSETS !== 'undefined' && EMBEDDED_ASSETS) {
        if (request.method === 'GET' || request.method === 'HEAD') {
          const clean = url.pathname.replace(/\/+$/, '') || '/';
          const cookie = request.headers.get('cookie') || '';
          const hasSession = /(?:^|;\s*)guire_web_session=/.test(cookie);
          const isLoginPath = clean === '/login' || clean === '/login.html' || clean === '/login/index.html';
          const isPublicStatic = /^\/(privacidad|terminos|libro-reclamaciones|soporte)(\/|$)/.test(clean);
          const isSpaCandidate = !/\.[a-z0-9]{1,8}$/i.test(clean) && !isPublicStatic;
          if (isLoginPath || (!hasSession && isSpaCandidate)) {
            const isPrivate = await getAccess(env).then((a) => a.mode !== 'public').catch(() => true);
            return embeddedAssetResponse(request, url, isPrivate);
          }
        }
        return embeddedAssetResponse(request, url);
      }
      if (env.ASSETS) return await env.ASSETS.fetch(request);
      return new Response('Güire Web API', { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS } });
    } catch (e) {
      console.error('[web-worker]', e);
      const task = recordErrorEvent(env, {
        source: 'web-server', kind: 'server', message: `${e?.name || 'Error'}: ${e?.message || String(e)}`,
        stack: e?.stack || '', route: url.pathname, status: 500, userAgent: request.headers.get('user-agent') || '', steamid: null,
      }).catch(() => {});
      if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(task); else await task;
      if (url.pathname.startsWith('/api/')) return apiError('Error interno', 500, 'internal');
      return new Response('Internal error', { status: 500 });
    }
  },
};

export { WEB_VERSION, validOpenIdFields, validSteamId, PUBLIC_API };
