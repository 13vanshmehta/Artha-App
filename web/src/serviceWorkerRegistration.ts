export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  navigator.serviceWorker.register('/sw.js').then((registration) => {
    if (registration.waiting) window.dispatchEvent(new Event('artha-sw-update'));
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          window.dispatchEvent(new Event('artha-sw-update'));
        }
      });
    });
  }).catch(() => {
    // A service worker is an enhancement; the app remains usable without it.
  });
}
