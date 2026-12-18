import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource-variable/inter';
import '@fontsource-variable/sora';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/manrope';
import './styles.css';
import './styles-040.css';
import './styles-050.css';
import './styles-060.css';
import './styles-070.css';
import './styles-070-pages.css';
import './styles-090.css';
import './styles-091.css';
import App from './App';
import { AppProvider } from './store';
import { UpdateProvider } from './update';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <UpdateProvider>
        <AppProvider>
          <App />
        </AppProvider>
      </UpdateProvider>
    </BrowserRouter>
  </React.StrictMode>
);
