// Verifies the G�ire Web build: locale parity, static login/legal entries, entry budgets and SW manifest.
// Usage: npm run web:build && npm run web:worker && node scripts/check-web-build.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'apps/site/dist');
const ASSETS = path.join(DIST, 'assets');
const LANGS = ['es', 'en', 'pt', 'fr', 'de'];
const errors = [];
const ok = (cond, msg) => { if (!cond) errors.push(msg); };

// 1. Locale parity across the five languages.
const localeKeys = {};
for (const lang of LANGS) {
  const src = fs.readFileSync(path.join(ROOT, 'apps/web/src/locales', `${lang}.ts`), 'utf8');
  const keys = [...src.matchAll(/^\s*'([^']+)':/gm)].map((m) => m[1]);
  localeKeys[lang] = new Set(keys);
}
for (const lang of LANGS) {
  for (const key of localeKeys.es) ok(localeKeys[lang].has(key), `locale ${lang} missing key ${key}`);
  for (const key of localeKeys[lang]) ok(localeKeys.es.has(key), `locale ${lang} has extra key ${key}`);
}

// 2. Build outputs exist.
if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('[web-check] Missing apps/site/dist. Run npm run web:build first.');
  process.exit(1);
}
const read = (p) => fs.readFileSync(path.join(DIST, p), 'utf8');
const assetFiles = fs.readdirSync(ASSETS);
const brotli = (buf) => zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
const sizeOf = (name) => fs.statSync(path.join(ASSETS, name)).size;

// 3. Static legal pages: visible legal text, stable section ids, TOC, no app bundle.
const legalPages = {
  privacidad: ['Política de Privacidad', 'Responsable del tratamiento', 'id="responsable-del-tratamiento"', 'legal-backtop'],
  terminos: ['Términos y Condiciones', 'Identificación del proveedor', 'legal-backtop'],
  'libro-reclamaciones': ['Libro de Reclamaciones', 'claim-form', 'legal-backtop'],
  soporte: ['¿Cómo podemos ayudarte?', 'soporte@guire.app', 'legal-backtop'],
};
for (const [slug, needles] of Object.entries(legalPages)) {
  const p = path.join(DIST, slug, 'index.html');
  ok(fs.existsSync(p), `missing static legal page /${slug}`);
  if (!fs.existsSync(p)) continue;
  const html = fs.readFileSync(p, 'utf8');
  for (const needle of needles) ok(html.includes(needle), `/${slug} missing ${needle}`);
  ok(!/<script[^>]+src="\/assets\/index-/.test(html), `/${slug} must not load the app bundle`);
  ok(Buffer.byteLength(html) < 40 * 1024, `/${slug} HTML is too large (${Buffer.byteLength(html)} bytes)`);
  ok(/rel="canonical" href="https:\/\/guire\.app\//.test(html), `/${slug} missing canonical`);
  ok(/property="og:image" content="https:\/\/guire\.app\/og-image\.png(?:\?[^"]*)?"/.test(html), `/${slug} missing og:image`);
}
{
  const privacy = read('privacidad/index.html');
  ok(privacy.includes('legal-toc-desktop') && privacy.includes('legal-toc-mobile'), 'privacy missing TOC markup');
  ok(privacy.includes('href="#datos-que-tratamos"'), 'privacy missing #datos-que-tratamos link');
  ok(/@media print[\s\S]*\.legal-toc[\s\S]*display:\s*none/.test(fs.readFileSync(path.join(ASSETS, assetFiles.find((f) => /^legal-.*\.css$/.test(f)) || ''), 'utf8')), 'legal CSS missing print rule for TOC');
}

// 4. Static lightweight /login entry: no React/app bundle; budget JS <= 90 KB Brotli, CSS <= 60 KB Brotli.
const loginHtml = read('login/index.html');
ok(loginHtml.includes('id="login-title"') && loginHtml.includes('id="login-shelf-template"'), 'login page missing content');
ok(!/<script[^>]+type="module"/.test(loginHtml), 'login page must not load the SPA module');
ok(!/<script[^>]+src="\/assets\/index-/.test(loginHtml), 'login page must not load the app bundle');
const loginCss = [...loginHtml.matchAll(/href="(\/assets\/[^"]+\.css)"/g)].map((m) => path.basename(m[1]));
let loginCssBr = 0;
for (const css of loginCss) loginCssBr += brotli(fs.readFileSync(path.join(ASSETS, css)));
const loginJs = fs.readFileSync(path.join(DIST, 'login.js'));
const loginJsBr = brotli(loginJs);
ok(loginCssBr <= 60 * 1024, `login CSS over budget: ${(loginCssBr / 1024).toFixed(1)} KiB Brotli (<= 60)`);
ok(loginJsBr <= 90 * 1024, `login JS over budget: ${(loginJsBr / 1024).toFixed(1)} KiB Brotli (<= 90)`);
ok(loginHtml.includes('rel="preload" as="font"'), 'login page missing font preloads');

// 5. Legal entry CSS/JS budget (same limits as login; legal is much smaller).
const legalCssFile = assetFiles.find((f) => /^legal-[A-Za-z0-9_-]{8}\.css$/.test(f));
ok(!!legalCssFile, 'missing hashed legal CSS bundle');
let legalCssBr = 0;
if (legalCssFile) legalCssBr = brotli(fs.readFileSync(path.join(ASSETS, legalCssFile)));
const legalJsBr = brotli(fs.readFileSync(path.join(DIST, 'legal.js')));
ok(legalCssBr <= 60 * 1024, `legal CSS over budget: ${(legalCssBr / 1024).toFixed(1)} KiB Brotli`);
ok(legalJsBr <= 90 * 1024, `legal JS over budget: ${(legalJsBr / 1024).toFixed(1)} KiB Brotli`);

// 6. PWA: versioned SW manifest, no screenshots precached, manifest valid with screenshots/extras, og:image present.
const swAssets = JSON.parse(read('sw-assets.json'));
ok(typeof swAssets.version === 'string' && swAssets.version.length > 3, 'sw-assets.json missing version');
ok(Array.isArray(swAssets.entry) && swAssets.entry.length > 0, 'sw-assets.json missing entry assets');
ok(Object.keys(swAssets.langs || {}).length === LANGS.length, 'sw-assets.json missing language chunks');
ok(!JSON.stringify(swAssets).includes('/screenshots/'), 'screenshots must not be precached by the SW');
ok(fs.existsSync(path.join(DIST, 'sw.js')) && !read('sw.js').includes('__SW_VERSION__') && /const VERSION = '[^']+'/.test(read('sw.js')) && /guire-web-\$\{VERSION\}-shell/.test(read('sw.js')), 'sw.js missing versioned cache names');
const manifest = JSON.parse(read('manifest.webmanifest'));
ok(Array.isArray(manifest.screenshots) && manifest.screenshots.some((s) => s.form_factor === 'narrow') && manifest.screenshots.some((s) => s.form_factor === 'wide'), 'manifest missing narrow/wide screenshots');
ok(manifest.launch_handler && manifest.launch_handler.client_mode, 'manifest missing launch_handler');
ok(manifest.prefer_related_applications === false, 'manifest missing prefer_related_applications=false');
for (const shot of manifest.screenshots || []) ok(fs.existsSync(path.join(DIST, shot.src.replace(/^\//, ''))), `manifest screenshot missing on disk: ${shot.src}`);
for (const shot of manifest.screenshots || []) {
  const bytes = fs.statSync(path.join(DIST, shot.src.replace(/^\//, ''))).size;
  ok(bytes < 200 * 1024, `manifest screenshot over 200 KB: ${shot.src} (${bytes})`);
}
const ogPath = path.join(DIST, 'og-image.png');
ok(fs.existsSync(ogPath), 'missing og-image.png');
if (fs.existsSync(ogPath)) ok(fs.statSync(ogPath).size < 300 * 1024, `og-image.png over 300 KB (${fs.statSync(ogPath).size})`);
ok(/og:image:width" content="1200"/.test(read('index.html')), 'index.html missing og:image:width');
ok(/twitter:card" content="summary_large_image"/.test(read('index.html')), 'index.html missing twitter:card');

// 7. Entry JS graph: Shell must be lazy (not statically imported by the entry chunk).
const entryJs = (loginHtml.match(/src="(\/assets\/[^"]+\.js)"/) || [])[1];
const indexHtml = read('index.html');
const appEntry = (indexHtml.match(/src="(\/assets\/index-[^"]+\.js)"/) || [])[1];
if (appEntry) {
  const visited = new Set();
  let sawShell = false;
  const visit = (rel) => {
    if (visited.has(rel)) return;
    visited.add(rel);
    const code = fs.readFileSync(path.join(ASSETS, rel), 'utf8');
    if (/^Shell-[A-Za-z0-9_-]+\.js$/.test(rel)) sawShell = true;
    for (const m of code.matchAll(/(?:from|import)\s*["']\.\/([^"']+\.js)["']/g)) visit(m[1]);
  };
  visit(path.basename(appEntry));
  ok(!sawShell, 'Shell chunk is statically referenced by the entry graph (must stay lazy)');
  const entryBr = [...visited].reduce((sum, f) => sum + brotli(fs.readFileSync(path.join(ASSETS, f))), 0);
  const entryCss = [...indexHtml.matchAll(/href="(\/assets\/index-[^"]+\.css)"/g)].map((m) => path.basename(m[1]));
  const entryCssBr = entryCss.reduce((sum, f) => sum + brotli(fs.readFileSync(path.join(ASSETS, f))), 0);
  console.log(`[web-check] app entry graph: ${visited.size} chunks, JS ${(entryBr / 1024).toFixed(1)} KiB Brotli; CSS ${(entryCssBr / 1024).toFixed(1)} KiB Brotli (public route CSS)`);
}
ok(!fs.existsSync(path.join(ROOT, 'apps/web/src/styles.css')), 'legacy apps/web/src/styles.css still exists');
ok(!fs.existsSync(path.join(ROOT, 'apps/web/src/styles-091.css')), 'legacy apps/web/src/styles-091.css still exists');

// 8. Report.
console.log(`[web-check] locales: ${LANGS.map((l) => `${l}=${localeKeys[l].size}`).join(' ')}`);
console.log(`[web-check] login: JS ${(loginJsBr / 1024).toFixed(1)} KiB, CSS ${(loginCssBr / 1024).toFixed(1)} KiB Brotli; legal: JS ${(legalJsBr / 1024).toFixed(1)} KiB, CSS ${(legalCssBr / 1024).toFixed(1)} KiB Brotli`);
console.log(`[web-check] og-image ${(fs.statSync(ogPath).size / 1024).toFixed(1)} KiB, screenshots ${(manifest.screenshots || []).map((s) => `${path.basename(s.src)} ${(fs.statSync(path.join(DIST, s.src.replace(/^\//, ''))).size / 1024).toFixed(0)} KiB`).join(', ')}`);
if (errors.length) {
  console.error(`[web-check] FAILED (${errors.length}):`);
  for (const e of errors) console.error(' - ' + e);
  process.exit(1);
}
console.log('[web-check] OK');
