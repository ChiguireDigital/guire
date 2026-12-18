// Embeds admin.html into worker.js (the Worker is deployed as a single file).
// Usage: node cloudflare/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const workerPath = path.join(dir, 'worker.js');
const htmlPath = path.join(dir, 'admin.html');

const worker = fs.readFileSync(workerPath, 'utf8');
const html = fs.readFileSync(htmlPath, 'utf8').replace(/\r\n/g, '\n');
const start = worker.indexOf('/* ADMIN_HTML_START */');
const end = worker.indexOf('/* ADMIN_HTML_END */');
if (start < 0 || end < 0 || end < start) {
  console.error('ADMIN_HTML_START / ADMIN_HTML_END markers not found in worker.js');
  process.exit(1);
}
const block = `/* ADMIN_HTML_START */\nconst ADMIN_HTML = ${JSON.stringify(html)};\n/* ADMIN_HTML_END */`;
const next = worker.slice(0, start) + block + worker.slice(end + '/* ADMIN_HTML_END */'.length);
if (next !== worker) {
  fs.writeFileSync(workerPath, next, 'utf8');
  console.log(`worker.js updated from admin.html (${html.length} characters)`);
} else {
  console.log('worker.js is already up to date');
}
