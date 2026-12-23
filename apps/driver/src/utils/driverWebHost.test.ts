import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { OFFLINE_DB_NAME, STORE_OUTBOX } from '../services/offline/driverOfflineDb';
import { hasUnsentDriverWork, isDriverWebsite } from './driverWebHost';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => store.get(k) ?? null },
});

const saveLog = (state: string) =>
  new Promise<void>((resolve) => {
    const req = indexedDB.open(OFFLINE_DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE_OUTBOX, { keyPath: 'id' });
    req.onsuccess = () => {
      const tx = req.result.transaction(STORE_OUTBOX, 'readwrite');
      tx.objectStore(STORE_OUTBOX).put({ id: 'a', state });
      tx.oncomplete = () => (req.result.close(), resolve());
    };
  });

describe('isDriverWebsite', () => {
  it('is the website only on a real web address', () => {
    for (const h of ['roamdriver.co', 'www.roamdriver.co', 'roam-driver.vercel.app']) expect(isDriverWebsite(h, false)).toBe(true);
    for (const h of ['localhost', '127.0.0.1', 'driver.localhost']) expect(isDriverWebsite(h, false)).toBe(false);
  });
  it('is never the website inside the phone app', () => {
    expect(isDriverWebsite('localhost', true)).toBe(false);
    expect(isDriverWebsite('roamdriver.co', true)).toBe(false);
  });
});

describe('hasUnsentDriverWork', () => {
  beforeEach(() => {
    store.clear();
    globalThis.indexedDB = new IDBFactory();
  });
  it('nothing saved: false, and no empty database is left behind', async () => {
    expect(await hasUnsentDriverWork()).toBe(false);
    expect(await indexedDB.databases()).toEqual([]);
  });
  it('a running trip, a trip waiting for its fare or an old queue: true', async () => {
    for (const [k, v] of [['current_trip_session', '{}'], ['pending_fare_trip', '{}'], ['roam_offline_queue', '[{"id":"a"}]']]) {
      store.clear();
      store.set(k, v);
      expect(await hasUnsentDriverWork()).toBe(true);
    }
  });
  it('a log not sent yet: true; one already sent: false', async () => {
    await saveLog('waiting');
    expect(await hasUnsentDriverWork()).toBe(true);
    await saveLog('needs_look');
    expect(await hasUnsentDriverWork()).toBe(true);
    await saveLog('sent');
    expect(await hasUnsentDriverWork()).toBe(false);
  });
});
