import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Güire Web shares the desktop renderer (apps/web/src) so both apps stay 1:1 in design,
// components, pages and i18n. Only the entry point, the PWA files and a small realtime bridge
// are web-specific.
const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const sitePublic = path.resolve(here, 'public');

/** Copies apps/site/public (manifest, service worker, PWA icons) into dist and serves it in dev. */
function sitePublicPlugin() {
  const MIME: Record<string, string> = {
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
  };
  const walk = (dir: string, base = dir): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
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
      if (!fs.existsSync(sitePublic)) return;
      for (const rel of walk(sitePublic)) {
        this.emitFile({ type: 'asset', fileName: rel, source: fs.readFileSync(path.join(sitePublic, rel)) });
      }
      // List of hashed assets (entry, lazy route chunks, CSS, fonts) that the service worker
      // precaches in the background so an installed Güire opens even without connection.
      const assets = Object.keys(bundle)
        .filter((file) => file.startsWith('assets/') && /\.(js|css|woff2?)$/i.test(file))
        .sort()
        .map((file) => '/' + file);
      this.emitFile({ type: 'asset', fileName: 'sw-assets.json', source: JSON.stringify(assets) });
    },
  };
}

export default defineConfig({
  plugins: [react(), sitePublicPlugin()],
  publicDir: path.resolve(here, '../web/public'),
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
  },
});
