import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@app/fonts.css';
import '@app/styles-base.css';
import '@app/styles-070-core.css';
import '@app/styles-login.css';
import './web.css';
import App from '@app/App';
import ErrorBoundary from '@app/components/ErrorBoundary';
import { AppProvider } from '@app/store';
import { I18nProvider } from '@app/i18n';
import { initPwaInstall } from '@app/components/PwaInstall';

if (typeof document !== 'undefined') document.documentElement.classList.add('guire-web');
initPwaInstall();
// Error telemetry is deferred until the browser is idle so it never competes with the LCP.
const startErrorReporting = () => { void import('@app/errorReporting').then((m) => m.initErrorReporting()).catch(() => {}); };
if (typeof (window as any).requestIdleCallback === 'function') (window as any).requestIdleCallback(startErrorReporting, { timeout: 5000 });
else window.setTimeout(startErrorReporting, 2500);

// The service worker makes Güire installable and keeps the last app shell for offline launches.
// Only production builds register it (Vite dev server has no /sw.js).
// Updates: navigation is network-first (a reopen online always gets the new index.html + chunks) and
// updateViaCache:'none' + reg.update() on foreground make a new /sw.js activate without any button.
if (import.meta.env.PROD && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).then((reg) => {
      const connection = (navigator as any).connection || null;
      const constrained = !!(connection && (connection.saveData || /^(slow-2g|2g)$/.test(String(connection.effectiveType || ''))));
      const askPrecache = () => {
        // Minimal shell + active language chunk only (App/Shell chunks stay on-demand); skipped on Save-Data/2G.
        if (!navigator.onLine || constrained) return;
        navigator.serviceWorker.ready.then((ready) => {
          const sw = ready.active || navigator.serviceWorker.controller;
          if (!sw) return;
          const lang = (document.documentElement.lang || window.localStorage.getItem('guire_lang') || 'en').slice(0, 2);
          try { sw.postMessage({ type: 'GUIRA_PRECACHE', lang }); } catch { /* noop */ }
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
const WebOnboarding = React.lazy(() => import('./WebOnboarding'));
// Only the Tauri runtime needs the updater provider; plain web tabs render without it.
const UpdateProvider = React.lazy(() => import('@app/update').then((m) => ({ default: m.UpdateProvider })));
const tauriRuntime = typeof window !== 'undefined' && !!(window as any).__TAURI_INTERNALS__;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <I18nProvider>
        <ErrorBoundary>
          {tauriRuntime ? (
            <React.Suspense fallback={null}>
              <UpdateProvider>
                <AppProvider>
                  <App onboardingPage={<WebOnboarding />} />
                </AppProvider>
              </UpdateProvider>
            </React.Suspense>
          ) : (
            <AppProvider>
              <App onboardingPage={<WebOnboarding />} />
            </AppProvider>
          )}
        </ErrorBoundary>
      </I18nProvider>
    </BrowserRouter>
  </React.StrictMode>
);
