import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/jetbrains-mono';
import '@app/styles.css';
import '@app/styles-040.css';
import '@app/styles-050.css';
import '@app/styles-060.css';
import '@app/styles-070.css';
import '@app/styles-070-pages.css';
import '@app/styles-090.css';
import '@app/styles-091.css';
import '@app/styles-095.css';
import '@app/styles-100.css';
import '@app/styles-social.css';
import '@app/styles-map.css';
import '@app/styles-next.css';
import '@app/styles-friends.css';
import './web.css';
import '@app/styles-mobile.css';
import '@app/styles-lanzamientos.css';
import '@app/styles-legal.css';
import '@app/styles-onboarding.css';
import App from '@app/App';
import ErrorBoundary from '@app/components/ErrorBoundary';
import { AppProvider } from '@app/store';
import { UpdateProvider } from '@app/update';
import { I18nProvider } from '@app/i18n';
import { initPwaInstall } from '@app/components/PwaInstall';
import { initErrorReporting } from '@app/errorReporting';
import WebRealtime from './WebRealtime';

if (typeof document !== 'undefined') document.documentElement.classList.add('guire-web');
initPwaInstall();
initErrorReporting();

// The service worker makes Güire installable and keeps the last app shell for offline launches.
// Only production builds register it (Vite dev server has no /sw.js).
// Updates: navigation is network-first (a reopen online always gets the new index.html + chunks) and
// updateViaCache:'none' + reg.update() on foreground make a new /sw.js activate without any button.
if (import.meta.env.PROD && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).then((reg) => {
      const askPrecache = () => {
        // serviceWorker.ready resolves even when the worker was still installing at page load.
        navigator.serviceWorker.ready.then((ready) => {
          const sw = ready.active || navigator.serviceWorker.controller;
          if (!sw) return;
          try { sw.postMessage({ type: 'GUIRA_PRECACHE' }); } catch { /* noop */ }
        }).catch(() => {});
      };
      const later = () => { if (navigator.onLine) askPrecache(); };
      // Precache only after the page is loaded and idle: the first screen is never slowed down by it.
      const w = window as any;
      if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(later, { timeout: 6000 });
      else w.setTimeout(later, 3500);
      // Reopening the installed app from the background checks for a new version right away.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        reg.update().catch(() => {});
        if (navigator.onLine) askPrecache();
      });
    }).catch(() => { /* PWA is an enhancement, never a blocker */ });
  });
}

// Güire Web mounts the exact desktop renderer (1:1 design and features). Desktop-only bits
// (window controls, updater, tray widget, local backups) already guard on isTauriApp() and stay
// hidden in the browser; the API is served by cloudflare/web-worker.js on the same origin.
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <I18nProvider>
        <ErrorBoundary>
          <UpdateProvider>
            <AppProvider>
              <WebRealtime />
              <App />
            </AppProvider>
          </UpdateProvider>
        </ErrorBoundary>
      </I18nProvider>
    </BrowserRouter>
  </React.StrictMode>
);
