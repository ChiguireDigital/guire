import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/jetbrains-mono';
import './styles.css';
import './styles-040.css';
import './styles-050.css';
import './styles-060.css';
import './styles-070.css';
import './styles-070-pages.css';
import './styles-090.css';
import './styles-091.css';
import './styles-095.css';
import './styles-100.css';
import './styles-social.css';
import './styles-map.css';
import './styles-next.css';
import './styles-friends.css';
import './styles-mobile.css';
import './styles-lanzamientos.css';
import './styles-legal.css';
import './styles-onboarding.css';
import App from './App';
import { initErrorReporting } from './errorReporting';
import GameWidget from './pages/Widget';
import ErrorBoundary from './components/ErrorBoundary';
import { AppProvider } from './store';
import { UpdateProvider } from './update';
import { I18nProvider } from './i18n';

// The taskbar widget window only needs the lightweight widget view (no session/update checks).
const isWidget = window.location.pathname === '/widget';
initErrorReporting();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <I18nProvider>
        <ErrorBoundary>
          {isWidget ? (
            <GameWidget />
          ) : (
            <UpdateProvider>
              <AppProvider>
                <App />
              </AppProvider>
            </UpdateProvider>
          )}
        </ErrorBoundary>
      </I18nProvider>
    </BrowserRouter>
  </React.StrictMode>
);
