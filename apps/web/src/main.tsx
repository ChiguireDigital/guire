import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './fonts.css';
import './styles-base.css';
import './styles-070-core.css';
import './styles-login.css';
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
