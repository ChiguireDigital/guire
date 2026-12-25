import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Güire Web shares the desktop renderer (apps/web/src) so both apps stay 1:1 in design,
// components, pages and i18n. Only the entry point and a small realtime bridge are web-specific.
const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');

export default defineConfig({
  plugins: [react()],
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
