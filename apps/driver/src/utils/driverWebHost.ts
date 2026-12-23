import { Capacitor } from '@capacitor/core';
import { KEPT_STATES, OFFLINE_DB_NAME, STORE_OUTBOX } from '../services/offline/driverOfflineDb';
import { LEGACY_QUEUE_KEY } from '../services/offline/legacyMigration';

/**
 * Drivers use the phone app. On the website (roamdriver.co) the driver screens are replaced by the
 * "Get the Roam Driver app" page; /admin and the reset-password link keep working there.
 * This PC and the test copy keep the driver screens, for building and checking.
 */
export const DRIVER_PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=co.roamenterprise.driver';

/** Always shows the page, also on this PC (to look at it before it is live). */
export const GET_APP_PATH = '/get-app';

export function isDriverWebsite(
  hostname: string = window.location.hostname,
  native: boolean = Capacitor.isNativePlatform(),
): boolean {
  if (native) return false;
  return !/^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/i.test(hostname);
}

export function wantsGetAppPage(): boolean {
  if (Capacitor.isNativePlatform()) return false;
  return isDriverWebsite() || window.location.pathname === GET_APP_PATH;
}

/** Saved work still in this browser: a trip running or waiting for its fare, or logs not sent yet. */
export async function hasUnsentDriverWork(): Promise<boolean> {
  try {
    if (localStorage.getItem('current_trip_session') || localStorage.getItem('pending_fare_trip')) return true;
    const old = JSON.parse(localStorage.getItem(LEGACY_QUEUE_KEY) ?? '[]');
    if (Array.isArray(old) && old.length > 0) return true;
  } catch {
    /* unreadable: look in the database */
  }
  if (typeof indexedDB === 'undefined') return false;
  return new Promise((resolve) => {
    const req = indexedDB.open(OFFLINE_DB_NAME);
    // It did not exist: stop without making an empty one.
    req.onupgradeneeded = () => req.transaction?.abort();
    req.onerror = () => resolve(false);
    req.onsuccess = () => {
      const db = req.result;
      const done = (v: boolean) => {
        db.close();
        resolve(v);
      };
      if (!db.objectStoreNames.contains(STORE_OUTBOX)) return done(false);
      const all = db.transaction(STORE_OUTBOX, 'readonly').objectStore(STORE_OUTBOX).getAll();
      all.onsuccess = () => done(all.result.some((r) => KEPT_STATES.includes(r?.state)));
      all.onerror = () => done(false);
    };
  });
}
