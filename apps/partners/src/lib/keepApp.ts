import { isApp } from './phone';

/** Keeps the app itself on the device, so it opens without a connection (plan §16.20). Only in a built app; `sw.js` is written by `offlineApp.ts`. */
export function keepApp() {
  // The Android app carries its own files.
  if (isApp || !import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((r) => {
      // An app on the home screen can stay open for days: look for a new version when the person comes back to it.
      let last = Date.now(); document.addEventListener('visibilitychange', () => { if (!document.hidden && navigator.onLine && Date.now() - last > 3600000) { last = Date.now(); void r.update().catch(() => undefined); } });
    }).catch(() => undefined);
  }, { once: true });
}
/** Asks the browser not to clear this device's storage when it runs low. Firefox would put a question on the screen, so it isn't asked there. */
export function keepStorage() { if (!/firefox/i.test(navigator.userAgent)) void navigator.storage?.persist?.().catch(() => undefined); }
