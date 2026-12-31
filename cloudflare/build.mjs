// Embeds admin.html (with its fonts/logo inlined as data URLs) into worker.js.
// The Worker is deployed as a single file. Usage: node cloudflare/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const workerPath = path.join(dir, 'worker.js');
const htmlPath = path.join(dir, 'admin.html');
const assetsDir = path.join(dir, 'admin-assets');

function dataUrl(file, mime) {
  const fp = path.join(assetsDir, file);
  if (!fs.existsSync(fp)) {
    console.warn(`[admin] missing asset: ${fp} (keeping fallback fonts)`);
    return '';
  }
  return `data:${mime};base64,${fs.readFileSync(fp).toString('base64')}`;
}

const worker = fs.readFileSync(workerPath, 'utf8');
const start = worker.indexOf('/* ADMIN_HTML_START */');
const end = worker.indexOf('/* ADMIN_HTML_END */');
if (start < 0 || end < 0 || end < start) {
  console.error('ADMIN_HTML_START / ADMIN_HTML_END markers not found in worker.js');
  process.exit(1);
}

const versionMatch = worker.match(/if \(path === '\/health'\) return json\(\{ ok: true, name: '[^']+', version: '([^']+)' \}\);/);
const version = versionMatch ? versionMatch[1] : '1.3.1';

let html = fs.readFileSync(htmlPath, 'utf8').replace(/\r\n/g, '\n');
const replacements = {
  '__FONT_BRICOLAGE__': dataUrl('bricolage-grotesque.woff2', 'font/woff2'),
  '__FONT_INSTRUMENT__': dataUrl('instrument-sans.woff2', 'font/woff2'),
  '__FONT_MONO__': dataUrl('jetbrains-mono.woff2', 'font/woff2'),
  '__LOGO_MARK__': dataUrl('logo-mark.png', 'image/png'),
  '__WORKER_VERSION__': version,
};
for (const [key, value] of Object.entries(replacements)) {
  if (key !== '__WORKER_VERSION__' && !value) continue; // missing optional asset: leave placeholder (falls back to system font)
  if (!html.includes(key)) console.warn(`[admin] placeholder not used: ${key}`);
  html = html.split(key).join(value);
}
// If a font asset is missing, strip the @font-face src so CSS doesn't request the literal placeholder.
html = html.replace(/src:url\(__FONT_[A-Z]+__\) format\('woff2'\);/g, 'src:local("Segoe UI");');

const eol = worker.includes('\r\n') ? '\r\n' : '\n';
const block = `/* ADMIN_HTML_START */${eol}const ADMIN_HTML = ${JSON.stringify(html)};${eol}/* ADMIN_HTML_END */`;
// Keep the /admin CSP hashes in sync with the embedded inline <style>/<script> (otherwise the browser blocks them).
const styleHash = 'sha256-' + crypto.createHash('sha256').update((html.match(/<style>([\s\S]*?)<\/style>/) || ['', ''])[1], 'utf8').digest('base64');
const scriptHash = 'sha256-' + crypto.createHash('sha256').update((html.match(/<script>([\s\S]*?)<\/script>/) || ['', ''])[1], 'utf8').digest('base64');
let next = worker.slice(0, start) + block + worker.slice(end + '/* ADMIN_HTML_END */'.length);
next = next.replace(/style-src 'sha256-[^']+'; script-src 'sha256-[^']+'/, `style-src '${styleHash}'; script-src '${scriptHash}'`);
if (next !== worker) {
  fs.writeFileSync(workerPath, next, 'utf8');
  console.log(`worker.js updated from admin.html (v${version}, html ${html.length} characters, csp ${styleHash.slice(0, 18)}… / ${scriptHash.slice(0, 18)}…)`);
} else {
  console.log('worker.js is already up to date');
}
