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

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};
const STEAM_PREFIXES = ['/ISteamUser/', '/IPlayerService/', '/ISteamUserStats/', '/ISteamApps/', '/IStoreBrowseService/'];
const TOKEN_PREFIX = 'gsc_';
const DAILY_LIMIT = 100000;
const FEEDBACK_MAX_IMAGE_CHARS = 1000000;
const ADMIN_COOKIE = 'guire_admin';
const ADMIN_SESSION_TTL = 7 * 86400;
const PBKDF2_PREFIX = 'pbkdf2_sha256';
const PBKDF2_ITERS = 60000;

/* ADMIN_HTML_START */
const ADMIN_HTML = "<!doctype html>\n<html lang=\"es\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Güire · Panel de creador</title>\n<style>\n  :root { color-scheme: dark; --bg:#090405; --bg2:#0E0709; --surface:#130A0D; --surface2:#1A0D12; --line:rgba(243,234,226,.10); --line2:rgba(243,234,226,.18); --text:#F3EAE2; --muted:#B6A2A6; --faint:#806C70; --wine:#6E1428; --ember:#C22B4C; --ember2:#E0526C; --green:#7BC9A0; --red:#E06C75; --gold:#D9B36C; }\n  * { box-sizing:border-box; }\n  html,body { margin:0; padding:0; }\n  body { min-height:100vh; background:radial-gradient(900px 500px at 80% -10%, rgba(110,20,40,.22), transparent 60%), var(--bg); color:var(--text); font-family:\"Segoe UI\", system-ui, -apple-system, sans-serif; font-size:14px; line-height:1.5; }\n  button,input { font-family:inherit; }\n  button { cursor:pointer; }\n  .mono { font-family:Consolas, ui-monospace, \"Cascadia Mono\", monospace; }\n  .wrap { max-width:1120px; margin:0 auto; padding:26px 24px 60px; }\n  header.top { display:flex; justify-content:space-between; align-items:center; gap:16px; flex-wrap:wrap; padding-bottom:18px; border-bottom:1px solid var(--line); }\n  .brand { display:flex; align-items:center; gap:12px; }\n  .brand .mark { width:36px; height:36px; border-radius:9px; background:var(--wine); border:1px solid rgba(243,234,226,.16); display:grid; place-items:center; }\n  .brand h1 { font-size:20px; margin:0; letter-spacing:-.3px; font-weight:650; }\n  .brand small { display:block; color:var(--faint); font-family:Consolas, monospace; font-size:10px; letter-spacing:.14em; text-transform:uppercase; margin-top:2px; }\n  .top-actions { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }\n  .btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; height:34px; padding:0 13px; border-radius:8px; border:1px solid var(--line); background:transparent; color:var(--text); font-size:12.5px; font-weight:600; transition:background .15s, border-color .15s, color .15s; }\n  .btn:hover { background:var(--surface2); border-color:var(--line2); }\n  .btn.primary { background:var(--text); color:#1A0D12; border-color:transparent; }\n  .btn.primary:hover { background:#fff; }\n  .btn.accent { background:var(--wine); border-color:rgba(217,179,108,.28); color:var(--text); }\n  .btn.accent:hover { background:#7E1A31; }\n  .btn.sm { height:28px; padding:0 10px; font-size:11.5px; border-radius:6px; }\n  .btn.danger { color:var(--red); border-color:rgba(224,108,117,.35); }\n  .btn.danger:hover { background:rgba(224,108,117,.08); }\n  .btn:disabled { opacity:.5; cursor:default; }\n\n  /* Login */\n  .login-wrap { min-height:100vh; display:grid; place-items:center; padding:24px; }\n  .login-card { width:100%; max-width:360px; border:1px solid var(--line); border-radius:14px; background:var(--surface); padding:26px 24px 22px; }\n  .login-card h1 { font-size:24px; margin:0 0 6px; letter-spacing:-.5px; }\n  .login-card p { margin:0 0 18px; color:var(--muted); font-size:12.5px; }\n  .field { display:flex; flex-direction:column; gap:6px; margin-bottom:12px; }\n  .field label { font-family:Consolas, monospace; font-size:10.5px; letter-spacing:.12em; text-transform:uppercase; color:var(--muted); }\n  .field input { height:38px; width:100%; border-radius:8px; border:1px solid var(--line); background:var(--bg2); color:var(--text); padding:0 11px; font-size:13px; outline:0; }\n  .field input:focus { border-color:rgba(224,82,108,.6); box-shadow:0 0 0 2px rgba(224,82,108,.16); }\n  .err { margin:10px 0 0; padding:9px 11px; border:1px solid rgba(224,108,117,.35); background:rgba(224,108,117,.08); color:#F2B1B7; border-radius:8px; font-size:12px; }\n  .ok-msg { color:var(--green); font-size:12px; margin-top:10px; }\n\n  /* App */\n  [hidden] { display:none !important; }\n  main { padding-top:22px; display:flex; flex-direction:column; gap:20px; }\n  .stats { display:grid; grid-template-columns:repeat(4, minmax(0,1fr)); gap:12px; }\n  .stat { border:1px solid var(--line); border-radius:12px; background:var(--surface); padding:14px 16px; }\n  .stat .k { font-family:Consolas, monospace; font-size:10px; letter-spacing:.12em; text-transform:uppercase; color:var(--muted); }\n  .stat .v { font-size:28px; font-weight:650; letter-spacing:-.8px; margin-top:5px; line-height:1.1; }\n  .stat .s { color:var(--faint); font-size:11.5px; margin-top:3px; }\n  .stat .v small { font-size:13px; color:var(--muted); font-weight:500; letter-spacing:0; }\n  .panel { border:1px solid var(--line); border-radius:14px; background:var(--surface); padding:18px 20px 20px; }\n  .panel-head { display:flex; justify-content:space-between; align-items:flex-start; gap:14px; flex-wrap:wrap; margin-bottom:12px; }\n  .kicker { font-family:Consolas, monospace; font-size:10.5px; font-weight:600; letter-spacing:.14em; text-transform:uppercase; color:var(--faint); }\n  .panel h2 { margin:4px 0 0; font-size:20px; letter-spacing:-.4px; font-weight:650; }\n  .panel .sub { color:var(--muted); font-size:12.5px; margin:7px 0 0; max-width:760px; }\n  .usage-top { display:flex; justify-content:space-between; align-items:flex-end; gap:16px; flex-wrap:wrap; margin-top:6px; }\n  .usage-big { display:flex; align-items:baseline; gap:9px; }\n  .usage-pct { font-size:34px; font-weight:650; letter-spacing:-1px; line-height:1; }\n  .usage-cap { color:var(--muted); font-size:12.5px; }\n  .usage-nums { text-align:right; color:var(--muted); font-family:Consolas, monospace; font-size:11.5px; line-height:1.6; }\n  .usage-nums b { color:var(--text); font-weight:600; }\n  .bar { height:9px; border-radius:999px; background:rgba(243,234,226,.08); overflow:hidden; margin-top:13px; }\n  .bar i { display:block; height:100%; border-radius:inherit; background:linear-gradient(90deg, var(--wine), var(--ember2)); transition:width .3s ease; }\n  .bar.low i { background:var(--red); }\n  .usage-foot { display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-top:9px; color:var(--faint); font-size:11.5px; }\n  .hist { display:flex; align-items:flex-end; gap:6px; height:112px; margin-top:18px; padding-top:6px; border-top:1px solid var(--line); }\n  .hist-col { flex:1; min-width:0; height:100%; display:flex; flex-direction:column; justify-content:flex-end; align-items:center; gap:5px; }\n  .hist-bar { width:100%; max-width:28px; min-height:2px; border-radius:3px 3px 2px 2px; background:linear-gradient(180deg, var(--ember), var(--wine)); opacity:.85; }\n  .hist-col.today .hist-bar { opacity:1; border:1px solid rgba(240,212,154,.35); }\n  .hist-col span { font-family:Consolas, monospace; font-size:9.5px; color:var(--faint); white-space:nowrap; }\n  .hist-col:hover .hist-bar { opacity:1; }\n\n  .filters { display:flex; gap:6px; flex-wrap:wrap; }\n  .filter { height:28px; padding:0 10px; border-radius:6px; border:1px solid var(--line); background:transparent; color:var(--muted); font-size:11.5px; font-weight:600; }\n  .filter:hover { color:var(--text); }\n  .filter.on { background:var(--surface2); color:var(--text); border-color:var(--line2); }\n  .fb-list { display:flex; flex-direction:column; gap:12px; margin-top:6px; }\n  .fb { border:1px solid var(--line); border-radius:10px; background:var(--bg2); padding:14px 15px; }\n  .fb.resolved { opacity:.72; }\n  .fb-head { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:8px; }\n  .fb-meta { display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-family:Consolas, monospace; font-size:10.5px; color:var(--faint); }\n  .fb-meta b { color:var(--text); font-weight:600; }\n  .badge { display:inline-flex; align-items:center; height:20px; padding:0 7px; border-radius:4px; border:1px solid var(--line); font-family:Consolas, monospace; font-size:9.5px; font-weight:600; letter-spacing:.08em; text-transform:uppercase; color:var(--muted); }\n  .badge.new { color:var(--gold); border-color:rgba(217,179,108,.35); background:rgba(217,179,108,.06); }\n  .badge.resolved { color:var(--green); border-color:rgba(123,201,160,.3); background:rgba(123,201,160,.06); }\n  .fb-msg { white-space:pre-wrap; overflow-wrap:anywhere; font-size:13px; line-height:1.55; color:var(--text); margin:0; }\n  .fb-img { margin-top:10px; }\n  .fb-img img { display:block; max-width:100%; max-height:170px; border-radius:7px; border:1px solid var(--line2); cursor:zoom-in; object-fit:contain; background:#000; }\n  .fb-actions { display:flex; gap:8px; flex-wrap:wrap; margin-top:11px; }\n  .empty { padding:26px 10px; text-align:center; color:var(--faint); font-size:12.5px; }\n  .loading { padding:26px 10px; text-align:center; color:var(--muted); font-family:Consolas, monospace; font-size:11px; letter-spacing:.1em; text-transform:uppercase; }\n  .settings-row { display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end; }\n  .settings-row .field { margin-bottom:0; flex:1 1 180px; }\n  details summary { cursor:pointer; color:var(--muted); font-size:12.5px; font-weight:600; list-style:none; display:flex; align-items:center; gap:6px; }\n  details summary::-webkit-details-marker { display:none; }\n  details summary::before { content:\"+\"; font-family:Consolas, monospace; color:var(--faint); }\n  details[open] summary::before { content:\"−\"; }\n  details .inner { margin-top:14px; }\n  #toast { position:fixed; right:18px; bottom:18px; background:var(--surface2); border:1px solid var(--line2); color:var(--text); padding:10px 13px; border-radius:9px; font-size:12.5px; box-shadow:0 16px 40px rgba(0,0,0,.45); z-index:50; }\n  @media (max-width:820px) { .stats { grid-template-columns:1fr 1fr; } }\n  @media (max-width:520px) { .wrap { padding:18px 14px 44px; } .stats { grid-template-columns:1fr; } .usage-nums { text-align:left; } .hist { gap:3px; } .hist-col span { font-size:8px; } }\n</style>\n</head>\n<body>\n<div id=\"loginView\" class=\"login-wrap\">\n  <form id=\"loginForm\" class=\"login-card\" autocomplete=\"off\">\n    <div class=\"kicker\">GÜIRE · ADMINISTRACIÓN</div>\n    <h1>Panel de creador</h1>\n    <p>Uso del servicio y reportes de problemas.</p>\n    <div class=\"field\">\n      <label for=\"password\">Contraseña</label>\n      <input id=\"password\" type=\"password\" autocomplete=\"current-password\" required autofocus>\n    </div>\n    <button id=\"loginBtn\" type=\"submit\" class=\"btn primary\" style=\"width:100%;height:38px\">Entrar</button>\n    <div id=\"loginErr\" class=\"err\" hidden></div>\n  </form>\n</div>\n\n<div id=\"appView\" hidden>\n  <div class=\"wrap\">\n    <header class=\"top\">\n      <div class=\"brand\">\n        <div class=\"mark\" aria-hidden=\"true\">\n          <svg width=\"22\" height=\"22\" viewBox=\"0 0 64 64\"><path d=\"M43.6 27.9 A15 15 0 1 0 47 39 L36 39\" fill=\"none\" stroke=\"#F3EAE2\" stroke-width=\"5.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"38.4\" cy=\"12.2\" r=\"2.7\" fill=\"#F3EAE2\"/><circle cx=\"46.6\" cy=\"12.2\" r=\"2.7\" fill=\"#F3EAE2\"/></svg>\n        </div>\n        <div><h1>Güire · Panel de creador</h1><small>Uso del servicio y reportes</small></div>\n      </div>\n      <div class=\"top-actions\">\n        <button id=\"refreshBtn\" class=\"btn sm\" type=\"button\">Actualizar</button>\n        <button id=\"logoutBtn\" class=\"btn sm\" type=\"button\">Cerrar sesión</button>\n      </div>\n    </header>\n\n    <main>\n      <section class=\"stats\" aria-label=\"Resumen\">\n        <div class=\"stat\"><div class=\"k\">Solicitudes hoy</div><div class=\"v\" id=\"statUsed\">—</div><div class=\"s\">de <span id=\"statLimit\">100,000</span> del plan gratuito</div></div>\n        <div class=\"stat\"><div class=\"k\">Disponibles hoy</div><div class=\"v\" id=\"statRemaining\">—</div><div class=\"s\" id=\"statPercent\">—</div></div>\n        <div class=\"stat\"><div class=\"k\">Reportes nuevos</div><div class=\"v\" id=\"statNew\">—</div><div class=\"s\" id=\"statTotalReports\">—</div></div>\n        <div class=\"stat\"><div class=\"k\">Cuentas vinculadas</div><div class=\"v\" id=\"statUsers\">—</div><div class=\"s\" id=\"statStates\">—</div></div>\n      </section>\n\n      <section class=\"panel\">\n        <div class=\"panel-head\">\n          <div>\n            <div class=\"kicker\">CONSUMO · PLAN GRATUITO</div>\n            <h2>Límite diario de solicitudes</h2>\n            <p class=\"sub\">Cada solicitud al Worker cuenta para el límite de 100 000 al día. El contador se reinicia a medianoche UTC (19:00 en Perú).</p>\n          </div>\n        </div>\n        <div class=\"usage-top\">\n          <div class=\"usage-big\"><span class=\"usage-pct\" id=\"usagePct\">—</span><span class=\"usage-cap\">disponible hoy</span></div>\n          <div class=\"usage-nums\"><div><b id=\"usageUsed\">—</b> usadas de <span id=\"usageLimit\">100,000</span></div><div>Quedan <b id=\"usageRemaining\">—</b> solicitudes</div></div>\n        </div>\n        <div class=\"bar\" id=\"usageBar\"><i id=\"usageFill\" style=\"width:0%\"></i></div>\n        <div class=\"usage-foot\"><span id=\"usageReset\">—</span><span class=\"mono\" id=\"usageDay\">—</span></div>\n        <div class=\"hist\" id=\"history\" aria-label=\"Solicitudes de los últimos 14 días\"></div>\n        <div class=\"usage-foot\"><span>Últimos 14 días</span><span id=\"historyTotal\">—</span></div>\n      </section>\n\n      <section class=\"panel\">\n        <div class=\"panel-head\">\n          <div>\n            <div class=\"kicker\">SOPORTE</div>\n            <h2>Reportes de usuarios</h2>\n            <p class=\"sub\">Mensajes enviados desde la app, con captura opcional. Se muestran del más reciente al más antiguo.</p>\n          </div>\n          <div class=\"filters\" id=\"filters\">\n            <button type=\"button\" class=\"filter on\" data-filter=\"all\">Todos</button>\n            <button type=\"button\" class=\"filter\" data-filter=\"new\">Nuevos</button>\n            <button type=\"button\" class=\"filter\" data-filter=\"resolved\">Resueltos</button>\n          </div>\n        </div>\n        <div id=\"fbList\" class=\"fb-list\"><div class=\"loading\">Cargando…</div></div>\n      </section>\n\n      <section class=\"panel\">\n        <details>\n          <summary>Cambiar contraseña del panel</summary>\n          <div class=\"inner\">\n            <form id=\"passForm\" class=\"settings-row\" autocomplete=\"off\">\n              <div class=\"field\"><label for=\"curPass\">Contraseña actual</label><input id=\"curPass\" type=\"password\" required autocomplete=\"current-password\"></div>\n              <div class=\"field\"><label for=\"newPass\">Contraseña nueva (mín. 10)</label><input id=\"newPass\" type=\"password\" required minlength=\"10\" autocomplete=\"new-password\"></div>\n              <button class=\"btn sm accent\" type=\"submit\">Actualizar contraseña</button>\n            </form>\n            <div id=\"passMsg\" class=\"ok-msg\" hidden></div>\n            <div id=\"passErr\" class=\"err\" hidden></div>\n          </div>\n        </details>\n      </section>\n    </main>\n  </div>\n</div>\n<div id=\"toast\" hidden></div>\n\n<script>\n(function () {\n  'use strict';\n  var state = { data: null, filter: 'all' };\n  var $ = function (id) { return document.getElementById(id); };\n  var nf = new Intl.NumberFormat('es-PE');\n\n  function toast(text) {\n    var el = $('toast');\n    if (!el) return;\n    el.textContent = text;\n    el.hidden = false;\n    clearTimeout(toast._t);\n    toast._t = setTimeout(function () { el.hidden = true; }, 2600);\n  }\n\n  async function api(path, options) {\n    var opts = options || {};\n    var init = { method: opts.method || 'GET', credentials: 'same-origin', headers: {} };\n    if (opts.body !== undefined) {\n      init.headers['content-type'] = 'application/json';\n      init.body = JSON.stringify(opts.body);\n    }\n    var res = await fetch(path, init);\n    var data = null;\n    try { data = await res.json(); } catch (e) { data = null; }\n    if (!res.ok) {\n      var err = new Error((data && data.error) || ('Error ' + res.status));\n      err.status = res.status;\n      throw err;\n    }\n    return data;\n  }\n\n  function showLogin(message) {\n    $('appView').hidden = true;\n    $('loginView').hidden = false;\n    var err = $('loginErr');\n    if (message) { err.textContent = message; err.hidden = false; } else { err.hidden = true; }\n    var p = $('password');\n    if (p) { p.value = ''; setTimeout(function () { p.focus(); }, 30); }\n  }\n\n  function showApp() {\n    $('loginView').hidden = true;\n    $('appView').hidden = false;\n  }\n\n  function timeAgo(ts) {\n    var diff = Math.max(0, Math.floor(Date.now() / 1000) - Number(ts || 0));\n    if (diff < 60) return 'hace ' + diff + ' s';\n    if (diff < 3600) return 'hace ' + Math.floor(diff / 60) + ' min';\n    if (diff < 86400) return 'hace ' + Math.floor(diff / 3600) + ' h';\n    return 'hace ' + Math.floor(diff / 86400) + ' d';\n  }\n  function fmtDate(ts) {\n    try { return new Intl.DateTimeFormat('es-PE', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Lima' }).format(new Date(ts * 1000)); }\n    catch (e) { return new Date(ts * 1000).toLocaleString(); }\n  }\n  function fmtReset(iso) {\n    try { return 'Se reinicia a las ' + new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)) + ' (hora Perú)'; }\n    catch (e) { return 'Se reinicia a medianoche UTC'; }\n  }\n\n  function renderStats(d) {\n    var u = d.usage;\n    var pctRemain = Math.max(0, 100 - Number(u.percent || 0));\n    $('statUsed').textContent = nf.format(u.used);\n    $('statLimit').textContent = nf.format(u.limit);\n    $('statRemaining').textContent = nf.format(u.remaining);\n    $('statPercent').textContent = pctRemain.toFixed(pctRemain < 10 ? 1 : 0) + '% disponible';\n    $('statNew').textContent = nf.format(d.totals.feedbackNew);\n    $('statTotalReports').textContent = nf.format(d.totals.feedbackTotal) + ' en total · ' + nf.format(d.totals.feedbackResolved) + ' resueltos';\n    $('statUsers').textContent = nf.format(d.totals.users);\n    $('statStates').textContent = nf.format(d.totals.playtimeStates) + ' estados de juego · ' + nf.format(d.totals.playEvents) + ' eventos';\n  }\n\n  function renderUsage(d) {\n    var u = d.usage;\n    var remain = Math.max(0, 100 - Number(u.percent || 0));\n    $('usagePct').textContent = (remain >= 99.95 ? '100' : remain.toFixed(remain < 10 ? 1 : 0)) + '%';\n    $('usageUsed').textContent = nf.format(u.used);\n    $('usageLimit').textContent = nf.format(u.limit);\n    $('usageRemaining').textContent = nf.format(u.remaining);\n    $('usageFill').style.width = remain + '%';\n    $('usageBar').classList.toggle('low', remain < 15);\n    $('usageReset').textContent = fmtReset(u.resetAt);\n    $('usageDay').textContent = u.day + ' UTC';\n    var hist = d.history || [];\n    var max = Math.max.apply(null, hist.map(function (h) { return h.requests; }).concat([1]));\n    var total = hist.reduce(function (a, h) { return a + h.requests; }, 0);\n    var box = $('history');\n    box.textContent = '';\n    hist.forEach(function (h) {\n      var col = document.createElement('div');\n      col.className = 'hist-col' + (h.day === u.day ? ' today' : '');\n      col.title = h.day + ': ' + nf.format(h.requests) + ' solicitudes';\n      var bar = document.createElement('div');\n      bar.className = 'hist-bar';\n      bar.style.height = Math.max(2, Math.round((h.requests / max) * 92)) + 'px';\n      var lab = document.createElement('span');\n      lab.textContent = h.day.slice(8, 10);\n      col.appendChild(bar); col.appendChild(lab); box.appendChild(col);\n    });\n    $('historyTotal').textContent = nf.format(total) + ' solicitudes';\n  }\n\n  function badge(text, cls) {\n    var s = document.createElement('span');\n    s.className = 'badge' + (cls ? ' ' + cls : '');\n    s.textContent = text;\n    return s;\n  }\n\n  function renderFeedback() {\n    var list = (state.data && state.data.feedback) || [];\n    var filtered = list.filter(function (f) { return state.filter === 'all' ? true : (state.filter === 'resolved' ? f.status === 'resolved' : f.status !== 'resolved'); });\n    var box = $('fbList');\n    box.textContent = '';\n    if (!filtered.length) {\n      var emp = document.createElement('div');\n      emp.className = 'empty';\n      emp.textContent = state.filter === 'new' ? 'No hay reportes nuevos.' : (state.filter === 'resolved' ? 'Todavía no hay reportes resueltos.' : 'Aún no has recibido reportes.');\n      box.appendChild(emp);\n      return;\n    }\n    filtered.forEach(function (f) {\n      var card = document.createElement('article');\n      card.className = 'fb' + (f.status === 'resolved' ? ' resolved' : '');\n      var head = document.createElement('div'); head.className = 'fb-head';\n      var meta = document.createElement('div'); meta.className = 'fb-meta';\n      var id = document.createElement('b'); id.textContent = '#' + f.id; meta.appendChild(id);\n      var when = document.createElement('span'); when.textContent = fmtDate(f.createdAt) + ' · ' + timeAgo(f.createdAt); when.title = String(f.createdAt); meta.appendChild(when);\n      if (f.appVersion) { var v = document.createElement('span'); v.textContent = 'v' + f.appVersion; meta.appendChild(v); }\n      if (f.page) { var p = document.createElement('span'); p.textContent = f.page; meta.appendChild(p); }\n      if (f.steamid) { var sid = document.createElement('span'); sid.textContent = 'SteamID ' + f.steamid; meta.appendChild(sid); }\n      head.appendChild(meta);\n      head.appendChild(badge(f.status === 'resolved' ? 'Resuelto' : 'Nuevo', f.status === 'resolved' ? 'resolved' : 'new'));\n      card.appendChild(head);\n      var msg = document.createElement('p'); msg.className = 'fb-msg'; msg.textContent = f.message; card.appendChild(msg);\n      if (f.hasScreenshot) {\n        var wrap = document.createElement('div'); wrap.className = 'fb-img';\n        var img = document.createElement('img');\n        img.loading = 'lazy'; img.alt = 'Captura del reporte #' + f.id;\n        var src = '/admin/api/feedback/' + f.id + '/screenshot';\n        img.src = src;\n        img.title = 'Abrir captura completa';\n        img.addEventListener('click', function () { window.open(src, '_blank', 'noopener'); });\n        img.addEventListener('error', function () { wrap.textContent = 'No se pudo cargar la captura.'; });\n        wrap.appendChild(img); card.appendChild(wrap);\n      }\n      var actions = document.createElement('div'); actions.className = 'fb-actions';\n      var toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'btn sm' + (f.status === 'resolved' ? '' : ' accent');\n      toggle.textContent = f.status === 'resolved' ? 'Reabrir' : 'Marcar como resuelto';\n      toggle.addEventListener('click', async function () {\n        toggle.disabled = true;\n        try {\n          await api('/admin/api/feedback/' + f.id + '/status', { method: 'POST', body: { status: f.status === 'resolved' ? 'new' : 'resolved' } });\n          await load(true);\n          toast(f.status === 'resolved' ? 'Reporte reabierto.' : 'Reporte marcado como resuelto.');\n        } catch (e) { toast(e.message || 'No se pudo actualizar.'); toggle.disabled = false; }\n      });\n      actions.appendChild(toggle);\n      var del = document.createElement('button'); del.type = 'button'; del.className = 'btn sm danger'; del.textContent = 'Eliminar';\n      del.addEventListener('click', async function () {\n        if (!window.confirm('¿Eliminar el reporte #' + f.id + '? Esta acción no se puede deshacer.')) return;\n        del.disabled = true;\n        try { await api('/admin/api/feedback/' + f.id, { method: 'DELETE' }); await load(true); toast('Reporte eliminado.'); }\n        catch (e) { toast(e.message || 'No se pudo eliminar.'); del.disabled = false; }\n      });\n      actions.appendChild(del);\n      card.appendChild(actions);\n      box.appendChild(card);\n    });\n  }\n\n  async function load(silent) {\n    if (!silent) { $('refreshBtn').disabled = true; }\n    try {\n      var data = await api('/admin/api/overview');\n      state.data = data;\n      showApp();\n      renderStats(data);\n      renderUsage(data);\n      renderFeedback();\n    } catch (e) {\n      if (e.status === 401) { showLogin(''); return; }\n      if (!silent) toast(e.message || 'No se pudo cargar el panel.');\n      else if (state.data) toast('No se pudo actualizar.');\n    } finally {\n      $('refreshBtn').disabled = false;\n    }\n  }\n\n  $('loginForm').addEventListener('submit', async function (ev) {\n    ev.preventDefault();\n    var btn = $('loginBtn'); var err = $('loginErr');\n    var pass = $('password').value;\n    if (!pass) return;\n    btn.disabled = true; err.hidden = true;\n    try {\n      await api('/admin/api/login', { method: 'POST', body: { password: pass } });\n      $('password').value = '';\n      await load(false);\n    } catch (e) {\n      err.textContent = e.status === 401 ? 'Contraseña incorrecta.' : (e.message || 'No se pudo iniciar sesión.');\n      err.hidden = false;\n    } finally { btn.disabled = false; }\n  });\n\n  $('refreshBtn').addEventListener('click', function () { load(false).then(function () { toast('Panel actualizado.'); }); });\n  $('logoutBtn').addEventListener('click', async function () {\n    try { await api('/admin/api/logout', { method: 'POST' }); } catch (e) {}\n    state.data = null; showLogin('');\n  });\n  $('filters').addEventListener('click', function (ev) {\n    var b = ev.target && ev.target.closest ? ev.target.closest('.filter') : null;\n    if (!b) return;\n    state.filter = b.getAttribute('data-filter') || 'all';\n    Array.prototype.forEach.call(document.querySelectorAll('.filter'), function (x) { x.classList.toggle('on', x === b); });\n    renderFeedback();\n  });\n\n  $('passForm').addEventListener('submit', async function (ev) {\n    ev.preventDefault();\n    var msg = $('passMsg'); var err = $('passErr');\n    msg.hidden = true; err.hidden = true;\n    var current = $('curPass').value; var next = $('newPass').value;\n    if (next.length < 10) { err.textContent = 'La contraseña nueva debe tener al menos 10 caracteres.'; err.hidden = false; return; }\n    try {\n      await api('/admin/api/password', { method: 'POST', body: { current: current, next: next } });\n      $('curPass').value = ''; $('newPass').value = '';\n      msg.textContent = 'Contraseña actualizada. Vuelve a iniciar sesión.'; msg.hidden = false;\n      toast('Contraseña actualizada.');\n      setTimeout(function () { showLogin(''); }, 1400);\n    } catch (e) {\n      err.textContent = e.status === 401 ? 'La contraseña actual no es correcta.' : (e.message || 'No se pudo cambiar la contraseña.');\n      err.hidden = false;\n    }\n  });\n\n  load(true);\n})();\n</script>\n</body>\n</html>\n";
/* ADMIN_HTML_END */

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
function toHex(bytes) {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function fromHex(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
async function hashPassword(password, saltHex, iterations = PBKDF2_ITERS) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations },
    key,
    256
  );
  return `${PBKDF2_PREFIX}$${iterations}$${saltHex}$${toHex(bits)}`;
}
async function newPasswordHash(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  return hashPassword(password, toHex(salt));
}
async function verifyPassword(password, stored) {
  if (typeof stored !== 'string' || !stored) return { ok: false, legacy: false };
  const parts = stored.split('$');
  if (parts[0] === PBKDF2_PREFIX && parts.length === 4) {
    const iterations = Number(parts[1]);
    if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 1000000 || !/^[a-f0-9]{16,128}$/i.test(parts[2])) {
      return { ok: false, legacy: false };
    }
    const candidate = await hashPassword(password, parts[2].toLowerCase(), iterations);
    return { ok: sameSecret(candidate, stored), legacy: false };
  }
  // Compatibilidad con hashes SHA-256 anteriores: se migran a PBKDF2 al iniciar sesión.
  if (/^[a-f0-9]{64}$/i.test(stored)) {
    return { ok: sameSecret(await sha256Hex(password), stored), legacy: true };
  }
  return { ok: false, legacy: false };
}

// Limitador en memoria por isolate (protege login admin, reportes, vinculación y proxy de abuso trivial).
const RATE_BUCKETS = new Map();
function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  let bucket = RATE_BUCKETS.get(key);
  if (!bucket) { bucket = []; RATE_BUCKETS.set(key, bucket); }
  let drop = 0;
  while (drop < bucket.length && bucket[drop] <= now - windowMs) drop++;
  if (drop) bucket.splice(0, drop);
  if (bucket.length >= limit) return false;
  bucket.push(now);
  if (RATE_BUCKETS.size > 2000) {
    for (const [k, v] of RATE_BUCKETS) {
      if (!v.length || v[v.length - 1] <= now - windowMs) RATE_BUCKETS.delete(k);
    }
  }
  return true;
}
function clientIp(request) {
  return request.headers.get('cf-connecting-ip') || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'local';
}
function rateLimited(request, scope, limit, windowMs) {
  return !rateLimit(`${scope}:${clientIp(request)}`, limit, windowMs);
}
async function readJsonLimited(request, maxBytes = 65536) {
  const len = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(len) && len > maxBytes) return { error: err('Solicitud demasiado grande', 413) };
  const text = await request.text();
  if (text.length > maxBytes) return { error: err('Solicitud demasiado grande', 413) };
  try { return { data: JSON.parse(text) }; } catch { return { error: err('JSON inválido') }; }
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
  if (rateLimited(request, 'feedback', 5, 10 * 60 * 1000)) return err('Demasiados reportes seguidos. Inténtalo más tarde.', 429);
  const parsed = await readJsonLimited(request, 1200000);
  if (parsed.error) return parsed.error;
  const body = parsed.data;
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
  if (rateLimited(request, 'steam', 1500, 5 * 60 * 1000)) return err('Demasiadas solicitudes a Steam. Espera un momento.', 429);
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
      headers: { 'accept': 'application/json', 'user-agent': 'Guire/1.0 (+https://github.com/ChiguireDigital/guire)' },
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

function validOpenIdFields(sp) {
  if (sp.get('openid.ns') !== 'http://specs.openid.net/auth/2.0') return false;
  if (sp.get('openid.mode') !== 'id_res') return false;
  if (sp.get('openid.op_endpoint') !== 'https://steamcommunity.com/openid/login') return false;
  const claimed = sp.get('openid.claimed_id') || '';
  const identity = sp.get('openid.identity') || '';
  if (!/^https:\/\/steamcommunity\.com\/openid\/id\/\d{17}$/.test(claimed)) return false;
  if (identity && identity !== claimed) return false;
  const realm = sp.get('openid.realm') || '';
  const returnTo = sp.get('openid.return_to') || '';
  let u;
  try { u = new URL(returnTo); } catch { return false; }
  if (u.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(u.hostname)) return false;
  if (u.pathname !== '/api/auth/steam/callback') return false;
  if (realm) {
    let r;
    try { r = new URL(realm); } catch { return false; }
    if (r.origin !== u.origin) return false;
  }
  if (!sp.get('openid.sig') || !sp.get('openid.signed')) return false;
  return true;
}

/** POST /auth/link — re-valida con Steam una aserción OpenID y emite token de sincronización. */
async function handleAuthLink(request, env) {
  if (request.method !== 'POST') return err('Método no permitido', 405);
  if (rateLimited(request, 'authlink', 20, 10 * 60 * 1000)) return err('Demasiados intentos. Espera unos minutos.', 429);
  const parsed = await readJsonLimited(request, 65536);
  if (parsed.error) return parsed.error;
  const body = parsed.data;
  const fields = body?.fields;
  if (!fields || typeof fields !== 'object') return err('Faltan campos OpenID');
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) {
    if (!k.startsWith('openid.') || typeof v !== 'string') continue;
    if (v.length > 2048) return err('Aserción OpenID demasiado grande');
    sp.set(k, v);
  }
  if (!validOpenIdFields(sp)) return err('Aserción OpenID inválida', 400);
  const verify = new URLSearchParams(sp);
  verify.set('openid.mode', 'check_authentication');
  let text = '';
  try {
    const res = await fetch('https://steamcommunity.com/openid/login', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'Guire/1.0' },
      body: verify.toString(),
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
  const parsed = await readJsonLimited(request, 4000000);
  if (parsed.error) return parsed.error;
  const body = parsed.data;
  const date = body?.date;
  if (!validDate(date)) return err('Fecha inválida');
  const games = Array.isArray(body?.games) ? body.games.slice(0, 3000) : [];
  const imported = Array.isArray(body?.events) ? body.events.slice(0, 30000) : [];
  const skipDeltas = body?.skipDeltas === true;
  const now = Math.floor(Date.now() / 1000);
  const resetKey = 'events_reset:' + steamid;

  const [stateRes, eventsRes, resetRes] = await Promise.all([
    env.DB.prepare('SELECT appid, playtime FROM playtime_state WHERE steamid = ?').bind(steamid).all(),
    env.DB.prepare('SELECT appid, date, minutes_delta FROM play_events WHERE steamid = ?').bind(steamid).all(),
    env.DB.prepare('SELECT v FROM meta WHERE k = ?').bind(resetKey).first(),
  ]);
  const state = new Map();
  for (const r of stateRes.results || []) state.set(Number(r.appid), Number(r.playtime));
  const events = new Map();
  for (const r of eventsRes.results || []) events.set(`${Number(r.appid)}|${r.date}`, Number(r.minutes_delta));
  const resetEvents = !!resetRes?.v;
  if (resetEvents) events.clear();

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
      // skipDeltas: línea base tras recuperar horas ocultas (no son horas jugadas hoy).
      if (!skipDeltas) {
        const key = `${appid}|${date}`;
        events.set(key, (events.get(key) || 0) + delta);
        changedEvents.add(key);
      }
    }
  }

  // 2) Importación idempotente de eventos locales de un dispositivo (máximo por día/juego).
  //    Un reset administrativo pendiente descarta el historial y los eventos locales obsoletos del cliente.
  if (!resetEvents) {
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
  }

  // 3) Persistir cambios en lotes.
  const stmts = [];
  if (resetEvents) {
    stmts.push(env.DB.prepare('DELETE FROM play_events WHERE steamid = ?').bind(steamid));
    stmts.push(env.DB.prepare('DELETE FROM meta WHERE k = ?').bind(resetKey));
  }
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
  if (!boot?.v || !sameSecret(boot.v, token)) return err('No autorizado', 401);
  const existing = await env.DB.prepare("SELECT v FROM meta WHERE k = 'steam_api_key'").first();
  if (existing?.v) return err('La clave ya está configurada', 409);
  const parsed = await readJsonLimited(request, 4096);
  if (parsed.error) return parsed.error;
  const body = parsed.data;
  const key = String(body?.steam_api_key || '').trim();
  if (!/^[A-Fa-f0-9]{20,64}$/.test(key)) return err('Clave con formato inválido');
  await env.DB.batch([
    env.DB.prepare("INSERT INTO meta (k, v) VALUES ('steam_api_key', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(key),
    env.DB.prepare("DELETE FROM meta WHERE k = 'bootstrap_token'"),
  ]);
  return json({ ok: true });
}

/** POST /admin/set-password — configura la contraseña inicial del panel con Bearer <meta.admin_bootstrap_token> (un solo uso). */
async function handleAdminSetPassword(request, env) {
  if (request.method !== 'POST') return err('Método no permitido', 405);
  const auth = request.headers.get('authorization') || '';
  const token = auth.replace(/^Bearer\s+/i, '').trim();
  if (!token) return err('No autorizado', 401);
  const boot = await env.DB.prepare("SELECT v FROM meta WHERE k = 'admin_bootstrap_token'").first();
  if (!boot?.v || !sameSecret(boot.v, token)) return err('No autorizado', 401);
  const existing = await env.DB.prepare("SELECT v FROM meta WHERE k = 'admin_password_hash'").first();
  if (existing?.v) return err('El panel ya está configurado', 409);
  const parsed = await readJsonLimited(request, 4096);
  if (parsed.error) return parsed.error;
  const body = parsed.data;
  const password = String(body?.password || '');
  if (password.length < 10 || password.length > 200) return err('La contraseña debe tener entre 10 y 200 caracteres');
  const now = Math.floor(Date.now() / 1000);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO meta (k, v) VALUES ('admin_password_hash', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(await newPasswordHash(password)),
    env.DB.prepare("INSERT INTO meta (k, v) VALUES ('admin_session_secret', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(randomToken() + randomToken()),
    env.DB.prepare("DELETE FROM meta WHERE k = 'admin_bootstrap_token'").bind(),
  ]);
  return json({ ok: true, configured_at: now });
}

// ---------- panel de creador (/admin) ----------
function jsonWith(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...extra } });
}
function readCookie(request, name) {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}
async function hmacHex(secret, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function sameSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function adminSecret(env) {
  const row = await env.DB.prepare("SELECT v FROM meta WHERE k = 'admin_session_secret'").first();
  return row?.v || '';
}
async function isAdmin(request, env) {
  const raw = readCookie(request, ADMIN_COOKIE);
  const i = raw.indexOf('.');
  if (i <= 0) return false;
  const exp = Number(raw.slice(0, i));
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const secret = await adminSecret(env);
  if (!secret) return false;
  return sameSecret(await hmacHex(secret, String(exp)), raw.slice(i + 1));
}
async function adminSessionCookie(env) {
  const exp = Math.floor(Date.now() / 1000) + ADMIN_SESSION_TTL;
  const secret = await adminSecret(env);
  const sig = await hmacHex(secret, String(exp));
  return `${ADMIN_COOKIE}=${exp}.${sig}; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${ADMIN_SESSION_TTL}`;
}
function clearAdminCookie() {
  return `${ADMIN_COOKIE}=; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

async function handleAdminLogin(request, env) {
  if (request.method !== 'POST') return err('Método no permitido', 405);
  if (rateLimited(request, 'adminlogin', 8, 15 * 60 * 1000)) return err('Demasiados intentos. Espera unos minutos.', 429);
  const parsed = await readJsonLimited(request, 8192);
  if (parsed.error) return parsed.error;
  const body = parsed.data;
  const password = String(body?.password || '');
  if (!password || password.length > 200) return err('Falta la contraseña', 400);
  const stored = await env.DB.prepare("SELECT v FROM meta WHERE k = 'admin_password_hash'").first();
  if (!stored?.v) return err('Panel no configurado', 503);
  const check = await verifyPassword(password, stored.v);
  if (!check.ok) return err('Contraseña incorrecta', 401);
  if (check.legacy) {
    // Migra el hash antiguo (SHA-256 sin sal) a PBKDF2-SHA256 en el primer inicio de sesión correcto.
    const upgraded = await newPasswordHash(password);
    await env.DB.prepare("UPDATE meta SET v = ? WHERE k = 'admin_password_hash'").bind(upgraded).run();
  }
  const secret = await adminSecret(env);
  if (!secret) return err('Panel no configurado', 503);
  return jsonWith({ ok: true }, 200, { 'set-cookie': await adminSessionCookie(env) });
}

async function handleAdminOverview(request, env) {
  if (request.method !== 'GET') return err('Método no permitido', 405);
  if (!(await isAdmin(request, env))) return err('No autorizado', 401);
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0));
  let used = 0;
  try {
    const row = await env.DB.prepare('SELECT requests FROM usage_daily WHERE day = ?').bind(today).first();
    used = Number(row?.requests || 0);
  } catch (e) { console.error('[admin usage]', e); }
  const start = new Date(now.getTime() - 13 * 86400000).toISOString().slice(0, 10);
  const historyMap = new Map();
  try {
    const hist = await env.DB.prepare('SELECT day, requests FROM usage_daily WHERE day >= ? AND day <= ? ORDER BY day').bind(start, today).all();
    for (const r of hist.results || []) historyMap.set(String(r.day), Number(r.requests || 0));
  } catch (e) { console.error('[admin history]', e); }
  const history = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400000).toISOString().slice(0, 10);
    history.push({ day: d, requests: historyMap.get(d) || 0 });
  }
  const counts = await env.DB.batch([
    env.DB.prepare('SELECT COUNT(*) AS c FROM users'),
    env.DB.prepare('SELECT COUNT(*) AS c FROM tokens'),
    env.DB.prepare('SELECT COUNT(*) AS c FROM playtime_state'),
    env.DB.prepare('SELECT COUNT(*) AS c FROM play_events'),
    env.DB.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END) AS resolved FROM feedback"),
  ]);
  const num = (i) => Number(counts?.[i]?.results?.[0]?.c || counts?.[i]?.results?.[0]?.total || 0);
  const fbTotal = Number(counts?.[4]?.results?.[0]?.total || 0);
  const fbResolved = Number(counts?.[4]?.results?.[0]?.resolved || 0);
  let feedback = [];
  try {
    const rows = await env.DB.prepare(
      `SELECT id, created_at, app_version, steamid, page, message, COALESCE(status, 'new') AS status, resolved_at,
              screenshot_mime, CASE WHEN screenshot_b64 IS NOT NULL AND length(screenshot_b64) > 0 THEN 1 ELSE 0 END AS has_screenshot
       FROM feedback ORDER BY created_at DESC, id DESC LIMIT 200`
    ).all();
    feedback = (rows.results || []).map((r) => ({
      id: Number(r.id), createdAt: Number(r.created_at), appVersion: r.app_version || '', steamid: r.steamid || '',
      page: r.page || '', message: r.message || '', status: r.status || 'new', resolvedAt: r.resolved_at ? Number(r.resolved_at) : null,
      screenshotMime: r.screenshot_mime || null, hasScreenshot: !!r.has_screenshot,
    }));
  } catch (e) { console.error('[admin feedback]', e); }
  return json({
    ok: true,
    now: now.toISOString(),
    usage: {
      plan: 'Cloudflare Workers · plan gratuito', limit: DAILY_LIMIT, used,
      remaining: Math.max(0, DAILY_LIMIT - used), percent: Math.min(100, Math.round((used / DAILY_LIMIT) * 10000) / 100),
      day: today, resetAt: reset.toISOString(),
    },
    history,
    totals: {
      users: num(0), tokens: num(1), playtimeStates: num(2), playEvents: num(3),
      feedbackTotal: fbTotal, feedbackResolved: fbResolved, feedbackNew: Math.max(0, fbTotal - fbResolved),
    },
    feedback,
  });
}

async function handleAdminApi(request, env, path) {
  if (path === '/admin/api/login') return handleAdminLogin(request, env);
  if (path === '/admin/api/logout') {
    if (request.method !== 'POST') return err('Método no permitido', 405);
    if (await isAdmin(request, env)) {
      // Rota el secreto para invalidar las cookies emitidas antes de cerrar sesión.
      await env.DB.prepare("INSERT INTO meta (k, v) VALUES ('admin_session_secret', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(randomToken() + randomToken()).run();
    }
    return jsonWith({ ok: true }, 200, { 'set-cookie': clearAdminCookie() });
  }
  if (!(await isAdmin(request, env))) return err('No autorizado', 401);
  if (path === '/admin/api/overview') return handleAdminOverview(request, env);
  if (path === '/admin/api/password') {
    if (request.method !== 'POST') return err('Método no permitido', 405);
    const parsed = await readJsonLimited(request, 8192);
    if (parsed.error) return parsed.error;
    const body = parsed.data;
    const current = String(body?.current || '');
    const next = String(body?.next || '');
    if (next.length < 10 || next.length > 200) return err('La contraseña nueva debe tener entre 10 y 200 caracteres', 400);
    const stored = await env.DB.prepare("SELECT v FROM meta WHERE k = 'admin_password_hash'").first();
    if (!stored?.v || !(await verifyPassword(current, stored.v)).ok) return err('La contraseña actual no es correcta', 401);
    const secret = randomToken() + randomToken();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO meta (k, v) VALUES ('admin_password_hash', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(await newPasswordHash(next)),
      env.DB.prepare("INSERT INTO meta (k, v) VALUES ('admin_session_secret', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(secret),
    ]);
    return jsonWith({ ok: true }, 200, { 'set-cookie': clearAdminCookie() });
  }
  const mStatus = path.match(/^\/admin\/api\/feedback\/(\d+)\/status$/);
  if (mStatus) {
    if (request.method !== 'POST') return err('Método no permitido', 405);
    let body;
    try { body = await request.json(); } catch { return err('JSON inválido'); }
    const status = String(body?.status || '');
    if (status !== 'new' && status !== 'resolved') return err('Estado inválido', 400);
    const id = Number(mStatus[1]);
    const res = await env.DB.prepare('UPDATE feedback SET status = ?, resolved_at = ? WHERE id = ?').bind(status, status === 'resolved' ? Math.floor(Date.now() / 1000) : null, id).run();
    if (!res?.meta?.changes) return err('Reporte no encontrado', 404);
    return json({ ok: true, id, status });
  }
  const mShot = path.match(/^\/admin\/api\/feedback\/(\d+)\/screenshot$/);
  if (mShot) {
    if (request.method !== 'GET') return err('Método no permitido', 405);
    const row = await env.DB.prepare('SELECT screenshot_mime, screenshot_b64 FROM feedback WHERE id = ?').bind(Number(mShot[1])).first();
    if (!row?.screenshot_b64) return err('Captura no encontrada', 404);
    const mime = ['png', 'jpeg', 'webp'].includes(row.screenshot_mime) ? row.screenshot_mime : 'jpeg';
    let bytes;
    try { const bin = atob(row.screenshot_b64); bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); }
    catch { return err('Captura dañada', 422); }
    const ext = mime === 'jpeg' ? 'jpg' : mime;
    return new Response(bytes, { headers: { 'content-type': `image/${mime}`, 'cache-control': 'private, no-store', 'content-disposition': `inline; filename="reporte-${mShot[1]}.${ext}"`, 'x-content-type-options': 'nosniff' } });
  }
  const mFb = path.match(/^\/admin\/api\/feedback\/(\d+)$/);
  if (mFb) {
    if (request.method !== 'DELETE') return err('Método no permitido', 405);
    const res = await env.DB.prepare('DELETE FROM feedback WHERE id = ?').bind(Number(mFb[1])).run();
    if (!res?.meta?.changes) return err('Reporte no encontrado', 404);
    return json({ ok: true, id: Number(mFb[1]) });
  }
  return err('No encontrado', 404);
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      const path = url.pathname;
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      await bumpUsage(env);
      if (path === '/health') return json({ ok: true, name: 'Güire Cloud', version: '1.2.2' });
      if (path === '/admin' || path === '/admin/') {
        if (request.method !== 'GET') return err('Método no permitido', 405);
        return new Response(ADMIN_HTML, {
          headers: {
            'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY',
            'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow',
            'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'",
          },
        });
      }
      if (path.startsWith('/admin/api/')) return handleAdminApi(request, env, path);
      if (path === '/usage') return handleUsage(request, env);
      if (path === '/config') return handleConfig(request, env);
      if (path === '/feedback') return handleFeedback(request, env);
      if (path.startsWith('/steam/')) return handleSteamProxy(request, env, url);
      if (path === '/auth/link') return handleAuthLink(request, env);
      if (path === '/sync/playtime') return handleSyncPlaytime(request, env);
      if (path === '/sync/delete') return handleSyncDelete(request, env);
      if (path === '/admin/set-key') return handleAdminSetKey(request, env);
      if (path === '/admin/set-password') return handleAdminSetPassword(request, env);
      return err('No encontrado', 404);
    } catch (e) {
      console.error('[worker]', e);
      return err('Error interno', 500);
    }
  },
};
