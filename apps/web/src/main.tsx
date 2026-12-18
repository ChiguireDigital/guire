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
import App from './App';
import { AppProvider } from './store';
import { UpdateProvider } from './update';
import { I18nProvider } from './i18n';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <I18nProvider>
        <UpdateProvider>
          <AppProvider>
            <App />
          </AppProvider>
        </UpdateProvider>
      </I18nProvider>
    </BrowserRouter>
  </React.StrictMode>
);
