import React from 'react';
import { createRoot } from 'react-dom/client';
import App from '../App';
import { MobileOnlyGuard } from './src/MobileOnlyGuard';
import { PwaChrome } from './src/PwaChrome';
import { registerServiceWorker } from './src/serviceWorkerRegistration';
import './src/web.css';

declare global {
  interface Window { __ARTHA_DESKTOP_BLOCKED__?: boolean; }
}

const root = document.getElementById('root');

if (root && !window.__ARTHA_DESKTOP_BLOCKED__) {
  createRoot(root).render(
    <React.StrictMode>
      <MobileOnlyGuard>
        <PwaChrome>
          <App />
        </PwaChrome>
      </MobileOnlyGuard>
    </React.StrictMode>,
  );
  registerServiceWorker();
}
