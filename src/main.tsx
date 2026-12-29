import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import './index.css';

const UPDATE_INTERVAL_MS = 60_000;

let refreshing = false;
const hadController =
  typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator &&
  Boolean(navigator.serviceWorker.controller);

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || refreshing) return;
    refreshing = true;
    window.dispatchEvent(new CustomEvent('undercity:sw-updating'));
    window.setTimeout(() => {
      window.location.reload();
    }, 150);
  });
}

registerSW({
  immediate: true,
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;

    const triggerUpdate = () => {
      if (!navigator.onLine) return;
      if (registration.installing) return;
      void registration.update().catch(() => {
        // Ignore transient offline / network errors during update checks
      });
    };

    // Immediately check on launch (critical for iOS standalone PWAs resuming from cache)
    triggerUpdate();

    // Check whenever user returns to the app from background or reconnects
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') triggerUpdate();
    });
    window.addEventListener('focus', triggerUpdate);
    window.addEventListener('online', triggerUpdate);

    // Periodic background check while open and visible
    window.setInterval(() => {
      if (document.visibilityState === 'visible') triggerUpdate();
    }, UPDATE_INTERVAL_MS);
  },
});

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
