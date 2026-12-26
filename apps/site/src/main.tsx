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
import './web.css';
import '@app/styles-mobile.css';
import App from '@app/App';
import ErrorBoundary from '@app/components/ErrorBoundary';
import { AppProvider } from '@app/store';
import { UpdateProvider } from '@app/update';
import { I18nProvider } from '@app/i18n';
import { initPwaInstall } from '@app/components/PwaInstall';
import WebRealtime from './WebRealtime';

if (typeof document !== 'undefined') document.documentElement.classList.add('guire-web');
initPwaInstall();

// The service worker makes Güire installable and keeps the last app shell for offline launches.
// Only production builds register it (Vite dev server has no /sw.js).
if (import.meta.env.PROD && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => { /* PWA is an enhancement, never a blocker */ });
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
