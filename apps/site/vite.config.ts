import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

// Güire Web shares the desktop renderer (apps/web/src) so both apps stay 1:1 in design,
// components, pages and i18n. Only the entry point, the PWA files and a small realtime bridge
// are web-specific.
const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const sitePublic = path.resolve(here, 'public');
const sitePkg = JSON.parse(fs.readFileSync(path.resolve(here, 'package.json'), 'utf8'));
const WEB_VERSION = String(sitePkg.version || '0.0.0');
const LOCALES = ['es', 'en', 'pt', 'fr', 'de'];

/** Copies apps/site/public (manifest, service worker, PWA icons, static legal) into dist and serves it in dev. */
function sitePublicPlugin() {
  const MIME: Record<string, string> = {
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.webp': 'image/webp',
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
  };
  const walk = (dir: string, base = dir): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
  const bytesOf = (source: any): Buffer => Buffer.isBuffer(source) ? source : (source instanceof Uint8Array ? Buffer.from(source) : Buffer.from(String(source ?? ''), 'utf8'));
  return {
    name: 'guire-site-public',
    configureServer(server: any) {
      server.middlewares.use((req: any, res: any, next: any) => {
        try {
          const url = new URL(req.url, 'http://localhost');
          const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
          const file = path.resolve(sitePublic, rel);
          if (file.startsWith(sitePublic) && fs.existsSync(file) && fs.statSync(file).isFile()) {
            res.setHeader('content-type', MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
            res.setHeader('cache-control', 'no-cache');
            fs.createReadStream(file).pipe(res);
            return;
          }
        } catch { /* fall through to Vite */ }
        next();
      });
    },
    generateBundle(this: any, _options: any, bundle: Record<string, any>) {
      // Deterministic content hash of this build for the service worker cache version.
      const hash = crypto.createHash('sha256');
      for (const file of Object.keys(bundle).sort()) {
        const item = bundle[file];
        hash.update(file);
        hash.update(item.type === 'chunk' ? String(item.code || '') : bytesOf(item.source));
      }
      const buildHash = hash.digest('hex').slice(0, 8);
      const swVersion = `${WEB_VERSION}-${buildHash}`;

      // Emit public files; sw.js gets its cache version injected.
      if (fs.existsSync(sitePublic)) {
        for (const rel of walk(sitePublic)) {
          if (rel === 'sw.js') continue;
          this.emitFile({ type: 'asset', fileName: rel, source: fs.readFileSync(path.join(sitePublic, rel)) });
        }
        const swSource = fs.readFileSync(path.join(sitePublic, 'sw.js'), 'utf8').replace(/__SW_VERSION__/g, swVersion);
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: swSource });
      }

      // Minimal precache manifest: entry JS/CSS (static import graph), active language chunk and fonts.
      const chunkFiles = Object.keys(bundle).filter((f) => f.startsWith('assets/') && f.endsWith('.js'));
      const entryChunk = Object.values(bundle).find((c: any) => c.type === 'chunk' && c.isEntry) as any;
      const entryFiles = new Set<string>();
      const visitChunk = (chunk: any) => {
        if (!chunk || entryFiles.has(chunk.fileName)) return;
        entryFiles.add(chunk.fileName);
        for (const dep of (chunk.imports || [])) {
          if (bundle[dep]) visitChunk(bundle[dep]);
        }
      };
      visitChunk(entryChunk);
      const entryAssets = [...[...entryFiles].map((f) => '/' + f)];
      const entryCss = Object.keys(bundle)
        .filter((f) => f.startsWith('assets/index-') && f.endsWith('.css'))
        .map((f) => '/' + f);
      const langs: Record<string, string[]> = {};
      for (const lang of LOCALES) {
        const re = new RegExp(`^assets/${lang}-[^/]+\\.js$`);
        const files = chunkFiles.filter((f) => re.test(f)).map((f) => '/' + f);
        if (files.length) langs[lang] = files;
      }
      const fonts = Object.keys(bundle).filter((f) => f.startsWith('assets/') && /\.woff2?$/i.test(f)).map((f) => '/' + f);
      const allAssets = Object.keys(bundle)
        .filter((f) => f.startsWith('assets/') && /\.(js|css|woff2?)$/i.test(f))
        .sort()
        .map((f) => '/' + f);
      this.emitFile({
        type: 'asset',
        fileName: 'sw-assets.json',
        source: JSON.stringify({ version: swVersion, entry: [...new Set([...entryAssets, ...entryCss])], langs, fonts, assets: allAssets }),
      });

      // Preload the three critical fonts (latin) in index.html; hashed names exist once the bundle is written.
      const indexHtml = bundle['index.html'];
      if (indexHtml && indexHtml.type === 'asset') {
        const fontLinks: string[] = [];
        for (const key of Object.keys(bundle)) {
          if (!/^assets\/(bricolage-grotesque-latin-wght-normal|instrument-sans-latin-wght-normal|plus-jakarta-sans-latin-wght-normal)-.*\.woff2$/.test(key)) continue;
          fontLinks.push(`    <link rel="preload" as="font" type="font/woff2" crossorigin href="/${key}" />`);
        }
        if (fontLinks.length) {
          const html = String(indexHtml.source).replace('</head>', `${fontLinks.join('\n')}\n  </head>`);
          indexHtml.source = html;
        }
      }
    },
    closeBundle() {
      // Font assets are emitted after generateBundle by Vite's CSS pipeline; inject the preload links
      // into the final dist/index.html (idempotent) once every file is on disk.
      try {
        const dist = path.resolve(here, 'dist');
        const htmlPath = path.join(dist, 'index.html');
        if (!fs.existsSync(htmlPath)) return;
        const assets = fs.readdirSync(path.join(dist, 'assets'));
        const fonts = assets.filter((f) => /^(bricolage-grotesque-latin-wght-normal|instrument-sans-latin-wght-normal|plus-jakarta-sans-latin-wght-normal)-.*\.woff2$/.test(f));
        if (!fonts.length) return;
        let html = fs.readFileSync(htmlPath, 'utf8');
        if (!html.includes('rel="preload" as="font"')) {
          const links = fonts.map((f) => `    <link rel="preload" as="font" type="font/woff2" crossorigin href="/assets/${f}" />`).join('\n');
          html = html.replace('</head>', `${links}\n  </head>`);
          fs.writeFileSync(htmlPath, html);
        }
        // Static lightweight /login entry: same public CSS + font preloads, zero app bundle JS.
        try {
          const tplPath = path.resolve(here, 'src/login-page.html');
          if (fs.existsSync(tplPath)) {
            const cssLinks = [...html.matchAll(/<link rel="stylesheet"[^>]*>/g)].map((m) => m[0]).join('\n    ');
            const fontTags = [...html.matchAll(/<link rel="preload" as="font"[^>]*>/g)].map((m) => m[0]).join('\n    ');
            const loginHtml = fs.readFileSync(tplPath, 'utf8').replace('<!--LOGIN_HEAD-->', cssLinks + (fontTags ? '\n    ' + fontTags : ''));
            fs.mkdirSync(path.join(dist, 'login'), { recursive: true });
            fs.writeFileSync(path.join(dist, 'login', 'index.html'), loginHtml);
            fs.writeFileSync(path.join(dist, 'login.html'), loginHtml);
          }
        } catch { /* optional */ }

      } catch { /* preload is an enhancement */ }
    },
  };
}

export default defineConfig({
  plugins: [react(), sitePublicPlugin()],
  publicDir: path.resolve(here, '../web/public'),
  define: {
    __WEB_VERSION__: JSON.stringify(WEB_VERSION),
  },
  resolve: {
    alias: {
      '@app': path.resolve(here, '../web/src'),
    },
  },
  server: {
    port: 5180,
    fs: { allow: [repo] },
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/]node_modules[\\/](react-router|@remix-run|turbo-stream)[\\/]/.test(id)) return 'vendor-router';
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'vendor-react';
          return undefined;
        },
      },
    },
  },
});
