// Genera el backend autocontenido para la app de escritorio:
//  - apps/desktop/server/guire-server.mjs  (API Hono + UI de apps/web/dist embebida en base64)
//  - apps/desktop/src-tauri/binaries/node-<target-triple>.exe (sidecar Node)
// Uso: npm run build && node scripts/build-sidecar.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB_DIST = path.join(ROOT, 'apps/web/dist');
const OUT_DIR = path.join(ROOT, 'apps/desktop/server');
const OUT_FILE = path.join(OUT_DIR, 'guire-server.mjs');
const BIN_DIR = path.join(ROOT, 'apps/desktop/src-tauri/binaries');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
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
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};

function walk(dir, base = dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, base, out);
    else if (entry.isFile()) out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

if (!fs.existsSync(path.join(WEB_DIST, 'index.html'))) {
  console.error('Falta apps/web/dist. Ejecuta primero "npm run build".');
  process.exit(1);
}

const embedded = {};
let totalBytes = 0;
for (const rel of walk(WEB_DIST).sort()) {
  // No incrustar restos de depuración que puedan haberse dejado en dist
  if (rel === 'worker-deploy.txt' || rel.endsWith('.map')) continue;
  const buf = fs.readFileSync(path.join(WEB_DIST, rel));
  totalBytes += buf.length;
  embedded[rel] = {
    t: MIME[path.extname(rel).toLowerCase()] || 'application/octet-stream',
    b: buf.toString('base64'),
  };
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const result = await build({
  entryPoints: [path.join(ROOT, 'apps/api/src/index.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  outfile: OUT_FILE,
  minify: true,
  legalComments: 'none',
  define: { __GUIRE_EMBEDDED__: JSON.stringify(embedded) },
  banner: {
    js: '/* Güire — backend autocontenido (GPL-3.0-only). Incluye Hono y @hono/node-server (MIT); avisos en THIRD_PARTY_NOTICES.md. */',
  },
  logLevel: 'info',
});
if (result.errors.length) process.exit(1);

// Sidecar Node: copiamos el node.exe actual con el sufijo del target triple que espera Tauri.
const triple = process.env.TAURI_TARGET_TRIPLE || 'x86_64-pc-windows-msvc';
const nodeSrc = process.execPath;
const nodeDst = path.join(BIN_DIR, `node-${triple}.exe`);
fs.mkdirSync(BIN_DIR, { recursive: true });
let copyNode = true;
if (fs.existsSync(nodeDst)) {
  const a = fs.statSync(nodeSrc);
  const b = fs.statSync(nodeDst);
  if (a.size === b.size) copyNode = false;
}
if (copyNode) fs.copyFileSync(nodeSrc, nodeDst);

const outStat = fs.statSync(OUT_FILE);
console.log(`[sidecar] UI embebida: ${Object.keys(embedded).length} archivos (${(totalBytes / 1024).toFixed(0)} KB)`);
console.log(`[sidecar] backend: ${path.relative(ROOT, OUT_FILE)} (${(outStat.size / 1024).toFixed(0)} KB)`);
console.log(`[sidecar] node: ${path.relative(ROOT, nodeDst)}${copyNode ? ' (copiado)' : ' (ya estaba)'}`);
