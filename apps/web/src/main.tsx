import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { applyRefreshPolicy } from './state/refreshGuard';
/* Ops v104: a crash on the phone reaches the office's error alerts (state/errorReport.ts). */
import './state/errorReport';
/* Listening for the browser's install offer from the first moment (state/install.ts). */
import './state/install';
/* The service worker, and "A new version is ready — Reload" (state/appUpdate.ts). */
import './state/appUpdate';
import './styles/global.css';
import './styles/ui.css';

/* Before the first render reads the auth store, so a refreshed desktop
   never paints a signed-in frame on its way to the login screen. */
applyRefreshPolicy();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
