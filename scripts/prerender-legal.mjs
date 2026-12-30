// Prerenders the public legal pages (/privacidad, /terminos, /libro-reclamaciones, /soporte)
// to static HTML + a minimal CSS bundle + a tiny vanilla JS island (public/legal.js).
// Runs after `vite build` (wired into apps/site `build` script) and reads apps/site/dist.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, transform } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB_SRC = path.join(ROOT, 'apps/web/src');
const DIST = path.join(ROOT, 'apps/site/dist');
const SITE_PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/site/package.json'), 'utf8'));

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('[prerender-legal] Missing apps/site/dist. Run vite build first.');
  process.exit(1);
}

// 1. Bundle Legal.tsx for Node and render each document to static markup.
const releaseDir = path.join(ROOT, '.release');
fs.mkdirSync(releaseDir, { recursive: true });
const tmpOut = path.join(releaseDir, `.legal-prerender-${process.pid}.mjs`);
await build({
  entryPoints: [path.join(WEB_SRC, 'pages/Legal.tsx')],
  outfile: tmpOut,
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  jsx: 'automatic',
  logLevel: 'error',
  external: ['react', 'react-dom', 'react-dom/server', 'react/jsx-runtime', 'lucide-react'],
  define: { __WEB_VERSION__: JSON.stringify(String(SITE_PKG.version || '0.0.0')) },
});
let mod;
try {
  mod = await import(pathToFileURL(tmpOut).href + `?t=${Date.now()}`);
} finally {
  // Keep the temp file on Windows until process exit (locked while imported); clean best-effort.
  process.on('exit', () => { try { fs.unlinkSync(tmpOut); } catch { /* noop */ } });
}
const { renderLegalMarkup, DOC_META } = mod;
const PAGES = {
  privacy: '/privacidad',
  terms: '/terminos',
  claims: '/libro-reclamaciones',
  support: '/soporte',
};
const DESCRIPTIONS = {
  privacy: 'Política de Privacidad de Güire: qué datos trata, con quién los comparte, cuánto los conserva y cómo ejercer tus derechos ARCO.',
  terms: 'Términos y Condiciones de uso de Güire: servicio gratuito, cuenta de Steam, uso aceptable, contenido del usuario, privacidad y Libro de Reclamaciones.',
  claims: 'Libro de Reclamaciones Virtual de Güire: registra un reclamo o queja conforme a la Ley N.º 29571 y obtén tu hoja con código correlativo.',
  support: 'Soporte de Güire: escríbenos a soporte@guire.app para dudas, problemas o sugerencias sobre la web o la app de escritorio.',
};

function slugify(text) {
  return String(text)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&[a-z]+;/g, '')
    .replace(/^\s*\d+(\.\d+)*\.?\s*/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'seccion';
}

function escapeAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function enhanceMarkup(html) {
  const used = new Map();
  const toc = [];
  let out = html.replace(/<section>(\s*)<h2>([\s\S]*?)<\/h2>/g, (full, ws, heading) => {
    const text = heading.replace(/<[^>]+>/g, '').replace(/&[a-z#0-9]+;/gi, ' ').trim();
    let slug = slugify(text);
    const count = used.get(slug) || 0;
    used.set(slug, count + 1);
    if (count) slug = `${slug}-${count + 1}`;
    toc.push({ slug, html: heading });
    return `<section id="${slug}">${ws}<h2>${heading}<a class="legal-anchor" href="#${slug}" aria-label="Enlace a esta sección" data-legal-anchor>#</a></h2>`;
  });

  if (toc.length) {
    const links = toc.map((t) => `<a href="#${t.slug}">${t.html}</a>`).join('');
    out = out.replace(/<aside class="legal-toc legal-toc-desktop"([^>]*)>[\s\S]*?<\/aside>/, `<aside class="legal-toc legal-toc-desktop"$1><div class="legal-toc-title" data-legal-i18n="legal.toc">Contenido</div><nav aria-label="Secciones del documento">${links}</nav></aside>`);
    out = out.replace(/<details class="legal-toc legal-toc-mobile">[\s\S]*?<\/details>/, `<details class="legal-toc legal-toc-mobile"><summary data-legal-i18n="legal.toc">Contenido</summary><nav aria-label="Secciones del documento">${links}</nav></details>`);
    out = out.replace('<main class="legal-main">', '<main class="legal-main has-toc">');
  } else {
    out = out.replace(/<aside class="legal-toc legal-toc-desktop"[\s\S]*?<\/aside>/, '');
    out = out.replace(/<details class="legal-toc legal-toc-mobile">[\s\S]*?<\/details>/, '');
  }
  return { html: out, tocCount: toc.length };
}

// 2. Minimal legal CSS: fonts + core tokens/primitives + legal page rules (no app CSS).
const assetsDir = path.join(DIST, 'assets');
const assetFiles = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir) : [];
const fontOf = (prefix) => assetFiles.find((f) => f.startsWith(prefix) && f.endsWith('.woff2'));
const bricolage = fontOf('bricolage-grotesque-latin-wght-normal-');
const instrument = fontOf('instrument-sans-latin-wght-normal-');
if (!bricolage || !instrument) {
  console.error('[prerender-legal] Missing hashed latin font assets in dist/assets. Run vite build first.');
  process.exit(1);
}
let fontsCss = fs.readFileSync(path.join(WEB_SRC, 'fonts.css'), 'utf8');
fontsCss = fontsCss
  .replace(/\.\/assets\/fonts\/bricolage-grotesque-latin-wght-normal\.woff2/g, `/assets/${bricolage}`)
  .replace(/\.\/assets\/fonts\/instrument-sans-latin-wght-normal\.woff2/g, `/assets/${instrument}`);
const coreCss = fs.readFileSync(path.join(WEB_SRC, 'styles-070-core.css'), 'utf8');
const legalCss = fs.readFileSync(path.join(WEB_SRC, 'styles-legal.css'), 'utf8');
const rawCss = `${fontsCss}\n${coreCss}\n${legalCss}`;
const minified = (await transform(rawCss, { loader: 'css', minify: true, legalComments: 'none' })).code;
const cssHash = crypto.createHash('sha256').update(minified).digest('hex').slice(0, 8);
const cssName = `legal-${cssHash}.css`;
fs.writeFileSync(path.join(assetsDir, cssName), minified);
// Drop older legal-*.css bundles from previous builds.
for (const f of fs.readdirSync(assetsDir)) {
  if (/^legal-[A-Za-z0-9_-]{8}\.css$/.test(f) && f !== cssName) {
    try { fs.unlinkSync(path.join(assetsDir, f)); } catch { /* noop */ }
  }
}

// 3. Render and write each static legal page.
const SITE = 'https://guire.app';
const released = '2026-12-29';
let written = 0;
for (const [doc, urlPath] of Object.entries(PAGES)) {
  const meta = DOC_META[doc];
  const raw = renderLegalMarkup(doc);
  const { html: body, tocCount } = enhanceMarkup(raw);
  const title = `${meta.title} · Güire`;
  const canonical = `${SITE}${urlPath}`;
  const html = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="theme-color" content="#0E0709" />
    <title>${title}</title>
    <meta name="description" content="${escapeAttr(DESCRIPTIONS[doc])}" />
    <meta name="robots" content="index,follow" />
    <link rel="canonical" href="${canonical}" />
    <meta property="og:type" content="article" />
    <meta property="og:site_name" content="Güire" />
    <meta property="og:locale" content="es_PE" />
    <meta property="og:title" content="${escapeAttr(title)}" />
    <meta property="og:description" content="${escapeAttr(DESCRIPTIONS[doc])}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${SITE}/og-image.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeAttr(title)}" />
    <meta name="twitter:description" content="${escapeAttr(DESCRIPTIONS[doc])}" />
    <meta name="twitter:image" content="${SITE}/og-image.png" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="icon" type="image/png" sizes="32x32" href="/favicon.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png" />
    <link rel="preload" as="font" type="font/woff2" crossorigin href="/assets/${bricolage}" />
    <link rel="preload" as="font" type="font/woff2" crossorigin href="/assets/${instrument}" />
    <link rel="stylesheet" href="/assets/${cssName}" />
  </head>
  <body>
    ${body}
    <button type="button" class="legal-backtop" id="legal-backtop" aria-label="Volver arriba">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>
    </button>
    <script src="/legal.js" defer></script>
  </body>
</html>
`;
  const outDir = path.join(DIST, urlPath.replace(/^\//, ''));
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');
  written++;
  console.log(`[prerender-legal] ${urlPath} -> ${path.relative(ROOT, path.join(outDir, 'index.html'))} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KiB, toc ${tocCount})`);
}
console.log(`[prerender-legal] ${written} pages, CSS /assets/${cssName} (${minified.length} bytes, ${(minified.length / 1024).toFixed(1)} KiB)`);
process.exit(0);
