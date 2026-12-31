import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const sitePkg = JSON.parse(fs.readFileSync(path.resolve(here, '../site/package.json'), 'utf8'));
const WEB_VERSION = String(sitePkg.version || '0.0.0');

/** Preloads the three critical latin fonts into the desktop entry HTML as well. */
function fontPreloadPlugin() {
  return {
    name: 'guire-font-preload',
    generateBundle(this: any, _options: any, bundle: Record<string, any>) {
      const indexHtml = bundle['index.html'];
      if (!indexHtml || indexHtml.type !== 'asset') return;
      const links: string[] = [];
      for (const key of Object.keys(bundle)) {
        if (!/^assets\/(bricolage-grotesque-latin-wght-normal|instrument-sans-latin-wght-normal|plus-jakarta-sans-latin-wght-normal)-.*\.woff2$/.test(key)) continue;
        links.push(`    <link rel="preload" as="font" type="font/woff2" crossorigin href="/${key}" />`);
      }
      if (links.length) indexHtml.source = String(indexHtml.source).replace('</head>', `${links.join('\n')}\n  </head>`);
    },
    closeBundle() {
      try {
        const out = path.resolve(here, 'dist');
        const htmlPath = path.join(out, 'index.html');
        if (!fs.existsSync(htmlPath)) return;
        const assets = fs.readdirSync(path.join(out, 'assets'));
        const fonts = assets.filter((f) => /^(bricolage-grotesque-latin-wght-normal|instrument-sans-latin-wght-normal|plus-jakarta-sans-latin-wght-normal)-.*\.woff2$/.test(f));
        if (!fonts.length) return;
        let html = fs.readFileSync(htmlPath, 'utf8');
        if (!html.includes('rel="preload" as="font"')) {
          const links = fonts.map((f) => `    <link rel="preload" as="font" type="font/woff2" crossorigin href="/assets/${f}" />`).join('\n');
          html = html.replace('</head>', `${links}\n  </head>`);
          fs.writeFileSync(htmlPath, html);
        }
      } catch { /* optional */ }
    },
  };
}

export default defineConfig({
  plugins: [react(), fontPreloadPlugin()],
  define: {
    __WEB_VERSION__: JSON.stringify(WEB_VERSION),
  },
  server: {
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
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
