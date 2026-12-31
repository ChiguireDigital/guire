// Local development server for Güire Web (shared desktop UI + web-worker API).
// Serves apps/site/dist and runs cloudflare/web-worker.js on Node 24 with a SQLite-backed D1 shim.
// Usage: npm run web:build && npm run web:dev   (http://127.0.0.1:8787)
// Dev-only sign-in: GET /api/dev/login?steamid=76561199500439954&next=/
// Optional seed: %TEMP%/opencode/web-dev-seed.json = { "<table>": [rows...] } (see scripts/web-dev-seed).
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.WEB_DEV_PORT || 8787);
const HOST = process.env.WEB_DEV_HOST || '127.0.0.1';
const DIST = path.join(ROOT, 'apps/site/dist');
const WORKER_URL = pathToFileURL(path.join(ROOT, 'cloudflare/web-worker.js')).href;
const STEAMID = /^\d{17}$/.test(process.env.WEB_DEV_STEAMID || '') ? process.env.WEB_DEV_STEAMID : '76561199500439954';
const DB_FILE = process.env.WEB_DEV_DB || path.join(process.env.TEMP, 'opencode', 'guire-web-dev.sqlite');
const SEED_FILE = process.env.WEB_DEV_SEED || path.join(process.env.TEMP, 'opencode', 'web-dev-seed.json');
const PUBLIC_MODE = process.env.WEB_DEV_PUBLIC === '1';

if (!process.env.WEB_DEV_KEEP && fs.existsSync(DB_FILE)) {
  try { fs.unlinkSync(DB_FILE); } catch { /* ignore */ }
}
fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
const sqlite = new DatabaseSync(DB_FILE);
sqlite.exec(fs.readFileSync(path.join(ROOT, 'cloudflare/schema.sql'), 'utf8'));

if (fs.existsSync(SEED_FILE)) {
  try {
    const seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
    let total = 0;
    for (const [table, rows] of Object.entries(seed)) {
      if (!Array.isArray(rows) || !rows.length) continue;
      if (!/^[a-z_][a-z0-9_]*$/i.test(table)) continue;
      const cols = Object.keys(rows[0]);
      if (!cols.length) continue;
      const stmt = sqlite.prepare(`INSERT OR REPLACE INTO ${table} (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`);
      for (const row of rows) {
        try { stmt.run(...cols.map((c) => row[c] === undefined ? null : row[c])); total++; } catch (e) { console.warn('[web-dev] seed row failed', table, e.message); }
      }
    }
    console.log(`[web-dev] seeded ${total} rows from ${SEED_FILE}`);
  } catch (e) {
    console.warn('[web-dev] could not load seed:', e.message);
  }
}

sqlite.prepare("INSERT INTO config (k, v) VALUES ('web_access', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v")
  .run(JSON.stringify(PUBLIC_MODE ? { mode: 'public', allowed: [] } : { mode: 'private', allowed: [STEAMID] }));

function normalizeArg(v) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

class ShimStatement {
  constructor(sql, args = []) {
    this.sql = sql;
    this.args = args.map(normalizeArg);
  }
  bind(...args) { return new ShimStatement(this.sql, args); }
  async first(col) {
    const row = sqlite.prepare(this.sql).get(...this.args);
    if (!row) return null;
    return col ? row[col] : row;
  }
  async all() {
    const rows = sqlite.prepare(this.sql).all(...this.args);
    return { results: rows, success: true, meta: { changes: 0 } };
  }
  async run() {
    const res = sqlite.prepare(this.sql).run(...this.args);
    return { success: true, meta: { changes: Number(res.changes || 0), last_row_id: Number(res.lastInsertRowid || 0) } };
  }
}

const DB = {
  prepare(sql) { return new ShimStatement(sql); },
  async batch(stmts) {
    const out = [];
    sqlite.exec('BEGIN');
    try {
      for (const st of stmts) out.push(await st.run());
      sqlite.exec('COMMIT');
    } catch (e) {
      sqlite.exec('ROLLBACK');
      throw e;
    }
    return out;
  },
  async exec(sql) { sqlite.exec(sql); return { count: 1, duration: 0 }; },
};

const env = { DB, WEB_DEV: '1' };
const worker = (await import(WORKER_URL)).default;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' https:; font-src 'self' data:; connect-src 'self'; frame-src https://mapgenie.io https://*.mapgenie.io; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

function assetHeaders(contentType, isHtml, relPath = '') {
  const longLived = /^\/(icons\/|screenshots\/|login-covers\/|favicon\.(png|svg)$|logo-mark\.(svg|png)$|og-image\.png$)/.test(relPath);
  const noCache = isHtml || relPath === '/sw.js' || relPath === '/sw-assets.json' || relPath === '/manifest.webmanifest';
  return {
    'content-type': contentType,
    'cache-control': noCache ? 'no-cache' : (longLived ? 'public, max-age=2592000' : 'public, max-age=3600'),
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'x-frame-options': 'DENY',
    'strict-transport-security': 'max-age=31536000; includeSubDomains; preload',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'cross-origin-opener-policy': 'same-origin',
    'content-security-policy': CSP,
  };
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

async function serveStatic(pathname, res, cookie = '') {
  let rel = decodeURIComponent(pathname);
  const trimmed = rel.replace(/\/+$/, '') || '/';
  const alias = { '/privacidad': '/privacidad/index.html', '/terminos': '/terminos/index.html', '/libro-reclamaciones': '/libro-reclamaciones/index.html', '/soporte': '/soporte/index.html', '/login': '/login/index.html', '/login.html': '/login/index.html' }[trimmed];
  if (alias && fs.existsSync(path.join(DIST, alias))) rel = alias;
  else if (trimmed === '/') {
    const hasSession = /(?:^|;\s*)guire_web_session=/.test(cookie || '');
    rel = (!hasSession && fs.existsSync(path.join(DIST, '/login/index.html'))) ? '/login/index.html' : '/index.html';
  }
  const candidate = path.normalize(path.join(DIST, rel));
  const safe = candidate.startsWith(DIST) && fs.existsSync(candidate) && fs.statSync(candidate).isFile();
  let file = safe ? candidate : path.join(DIST, 'index.html');
  // Match the Worker: signed-out visitors get the static login for app routes (no app bundle, no 401s).
  const hasSession = /(?:^|;\s*)guire_web_session=/.test(cookie || '');
  if (!safe && !/\.[a-z0-9]{1,8}$/i.test(rel) && !hasSession && fs.existsSync(path.join(DIST, 'login/index.html'))) {
    file = path.join(DIST, 'login/index.html');
    rel = '/login/index.html';
  }
  if (!safe && /\.[a-z0-9]{1,8}$/i.test(rel)) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  if (!fs.existsSync(file)) {
    res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('apps/site/dist is missing. Run "npm run web:build" first.');
    return;
  }
  const ext = path.extname(file).toLowerCase();
  const contentType = MIME[ext] || 'application/octet-stream';
  res.writeHead(200, assetHeaders(contentType, ext === '.html', rel));
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${PORT}`}`);
    if (url.pathname === '/api/dev/login') {
      const sid = /^\d{17}$/.test(url.searchParams.get('steamid') || '') ? url.searchParams.get('steamid') : STEAMID;
      const token = `gws_dev_${crypto.randomBytes(16).toString('hex')}`;
      const hash = crypto.createHash('sha256').update(token).digest('hex');
      const now = Math.floor(Date.now() / 1000);
      sqlite.prepare('INSERT OR REPLACE INTO web_sessions (token_hash, steamid, created_at, expires_at) VALUES (?, ?, ?, ?)').run(hash, sid, now, now + 30 * 86400);
      sqlite.prepare('INSERT OR IGNORE INTO users (steamid, created_at) VALUES (?, ?)').run(sid, now);
      const next = url.searchParams.get('next') || '/';
      const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/';
      res.writeHead(302, {
        location: safeNext,
        'set-cookie': `guire_web_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}`,
        'cache-control': 'no-store',
      });
      res.end();
      return;
    }
    if (url.pathname.startsWith('/api/') || url.pathname === '/manifest.webmanifest' || url.pathname === '/img/steam-bg') {
      const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBody(req);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v == null) continue;
        if (Array.isArray(v)) for (const x of v) headers.append(k, x); else headers.set(k, v);
      }
      const request = new Request(url.toString(), { method: req.method, headers, body: body && body.length ? body : undefined });
      const response = await worker.fetch(request, env);
      const outHeaders = {};
      response.headers.forEach((v, k) => { outHeaders[k] = v; });
      res.writeHead(response.status, outHeaders);
      const buf = Buffer.from(await response.arrayBuffer());
      res.end(buf);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Method not allowed');
      return;
    }
    if (url.pathname === '/biblioteca') {
      res.writeHead(302, { location: '/juegos' + url.search, 'cache-control': 'no-store' });
      res.end();
      return;
    }
    await serveStatic(url.pathname, res, req.headers.cookie || '');
  } catch (e) {
    console.error('[web-dev]', e);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Internal error');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[web-dev] http://${HOST}:${PORT}  (db=${DB_FILE}, steamid=${STEAMID}, mode=${PUBLIC_MODE ? 'public' : 'private'})`);
  console.log(`[web-dev] dev sign-in: http://${HOST}:${PORT}/api/dev/login?next=/`);
});
