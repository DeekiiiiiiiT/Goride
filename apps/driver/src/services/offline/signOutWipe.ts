/**
 * 4.10 sign-out split wipe. Wipes: read copies, unsaved drafts + draft photos, active trip and
 * pending fare, saved active ride, cash-settlement retry, Sent receipts, permission acceptance,
 * navigation/theme preferences and in-memory query state. Keeps: Waiting to send / Needs a look
 * items, their photos and keys, hidden and locked to this driver.
 */
import { lockOwnerIfWork, wipeOwnerForSignOut, type WipeResult } from './driverOfflineDb';
import { setOfflineOwner } from './offlineOwner';
import { discardTripRecorder } from '../tripRecorder';

/** Per-person keys outside the phone store (read copies, drafts, trip, preferences). */
export const SIGN_OUT_LOCAL_KEYS: readonly string[] = [
  // unsaved drafts
  'roam:driver:fuel-photo-draft',
  'roam:driver:pending-camera-flow',
  // active trip / ride / money retry
  'current_trip_session',
  'pending_fare_trip',
  'roam:driver:online-since',
  'roam-driver-cash-settlement-pending',
  // read copies
  'roam:driver:gas-card-id',
  'roam:driver:car-kit-on',
  // preferences and acceptances
  'roam-driver-theme',
  'roam-driver-navigation-provider',
  'roam:driver:bg-location-disclosure:v1',
  'roam:driver:trip-recording-disclosure:v1',
  'roam_evidence_retention_notice_dismissed',
  'roam-driver-last-reset-email',
];

/** Key prefixes wiped on sign-out (camera drafts per flow). */
export const SIGN_OUT_LOCAL_PREFIXES: readonly string[] = ['roam:driver:camera-draft:'];

const cleanups = new Set<() => void>();

/** In-memory state (React Query cache, timers) registers its own clear. */
export function registerSignOutCleanup(fn: () => void): () => void {
  cleanups.add(fn);
  return () => cleanups.delete(fn);
}

export function wipeLocalKeysForSignOut(storage: Storage = localStorage): void {
  for (const k of SIGN_OUT_LOCAL_KEYS) storage.removeItem(k);
  const prefixed: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && SIGN_OUT_LOCAL_PREFIXES.some((p) => k.startsWith(p))) prefixed.push(k);
  }
  prefixed.forEach((k) => storage.removeItem(k));
}

/**
 * Run before the session is ended. Never throws: a store failure must not keep a driver
 * signed in; it can only leave a read copy behind, never lose saved work.
 */
export async function signOutWipe(owner: string): Promise<WipeResult | null> {
  let result: WipeResult | null = null;
  if (owner) {
    try {
      result = await wipeOwnerForSignOut(owner);
    } catch (e) {
      console.error('Sign-out wipe of the phone store failed', e);
    }
  }
  try {
    wipeLocalKeysForSignOut();
  } catch {
    /* ignore */
  }
  try {
    sessionStorage.clear();
  } catch {
    /* ignore */
  }
  cleanups.forEach((fn) => {
    try {
      fn();
    } catch {
      /* ignore */
    }
  });
  // The running trip's route on the phone goes with the trip.
  await discardTripRecorder();
  setOfflineOwner(null);
  return result;
}

/**
 * A different driver signed in over the first one without Sign Out. The first driver's store rows
 * stay (owner-scoped, so the new driver never sees them; waiting work is locked to him). What is
 * not owner-scoped goes: trip state, preferences, session data and in-memory caches.
 */
export async function switchDriverOnPhone(previousOwner: string): Promise<void> {
  try {
    await lockOwnerIfWork(previousOwner);
  } catch (e) {
    console.error('Could not lock the first driver’s saved work', e);
  }
  await discardTripRecorder();
  try {
    wipeLocalKeysForSignOut();
  } catch {
    /* ignore */
  }
  try {
    sessionStorage.clear();
  } catch {
    /* ignore */
  }
  cleanups.forEach((fn) => {
    try {
      fn();
    } catch {
      /* ignore */
    }
  });
}
