// Builds the self-contained backend for the desktop app:
//  - apps/desktop/server/guire-server.mjs  (Hono API + apps/web/dist UI embedded as base64)
//  - apps/desktop/src-tauri/binaries/node-<target-triple>.exe (Node sidecar)
// Usage: npm run build && node scripts/build-sidecar.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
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
  console.error('Missing apps/web/dist. Run "npm run build" first.');
  process.exit(1);
}

const embedded = {};
let totalBytes = 0;
let embeddedBytes = 0;
const COMPRESSIBLE = /^(text\/|application\/json|image\/svg\+xml)/i;
for (const rel of walk(WEB_DIST).sort()) {
  // Don't embed debug leftovers that may have been left in dist
  if (rel === 'worker-deploy.txt' || rel.endsWith('.map')) continue;
  const buf = fs.readFileSync(path.join(WEB_DIST, rel));
  const type = MIME[path.extname(rel).toLowerCase()] || 'application/octet-stream';
  totalBytes += buf.length;
  if (buf.length >= 1024 && COMPRESSIBLE.test(type)) {
    // Store Brotli + gzip copies only; the server decompresses on demand for identity clients.
    const br = zlib.brotliCompressSync(buf, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length },
    });
    const gz = zlib.gzipSync(buf, { level: 7 });
    embedded[rel] = { t: type, br: br.toString('base64'), gz: gz.toString('base64') };
    embeddedBytes += Math.ceil((br.length + gz.length) * 4 / 3);
  } else {
    embedded[rel] = { t: type, b: buf.toString('base64') };
    embeddedBytes += Math.ceil(buf.length * 4 / 3);
  }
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
    js: '/* Güire — self-contained backend (GPL-3.0-only). Includes Hono and @hono/node-server (MIT); notices in THIRD_PARTY_NOTICES.md. */',
  },
  logLevel: 'info',
});
if (result.errors.length) process.exit(1);

// Node sidecar: copy the current node.exe with the target triple suffix Tauri expects.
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
console.log(`[sidecar] embedded UI: ${Object.keys(embedded).length} files (${(totalBytes / 1024).toFixed(0)} KB raw → ${(embeddedBytes / 1024).toFixed(0)} KB embedded, Brotli+gzip)`);
console.log(`[sidecar] backend: ${path.relative(ROOT, OUT_FILE)} (${(outStat.size / 1024).toFixed(0)} KB)`);
console.log(`[sidecar] node: ${path.relative(ROOT, nodeDst)}${copyNode ? ' (copied)' : ' (already present)'}`);
