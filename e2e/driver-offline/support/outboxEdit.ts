import type { Page } from '@playwright/test';

/**
 * Change one saved item on the phone (only to set up a scenario the test copy can't make by itself,
 * e.g. an item saved for a car that wasn't the driver's at the time).
 */
export async function patchOutboxPayload(page: Page, id: string, patch: Record<string, unknown>) {
  await page.evaluate(
    async ({ id, patch }) => {
      const db: IDBDatabase = await new Promise((res, rej) => {
        const r = indexedDB.open('roam_driver_offline_v1');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      const store = db.transaction('outbox', 'readwrite').objectStore('outbox');
      const rec: any = await new Promise((res) => {
        const g = store.get(id);
        g.onsuccess = () => res(g.result);
      });
      if (!rec) throw new Error(`no outbox item ${id}`);
      rec.item.payload = { ...rec.item.payload, ...patch };
      await new Promise((res, rej) => {
        const p = store.put(rec);
        p.onsuccess = () => res(null);
        p.onerror = () => rej(p.error);
      });
    },
    { id, patch },
  );
}

/** Same, for a value inside the trip of a saved trip item. */
export async function patchOutboxTrip(page: Page, id: string, patch: Record<string, unknown>) {
  await page.evaluate(
    async ({ id, patch }) => {
      const db: IDBDatabase = await new Promise((res, rej) => {
        const r = indexedDB.open('roam_driver_offline_v1');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      const store = db.transaction('outbox', 'readwrite').objectStore('outbox');
      const rec: any = await new Promise((res) => {
        const g = store.get(id);
        g.onsuccess = () => res(g.result);
      });
      rec.item.payload.trip = { ...rec.item.payload.trip, ...patch };
      await new Promise((res) => {
        const p = store.put(rec);
        p.onsuccess = () => res(null);
      });
    },
    { id, patch },
  );
}

/** Remove a saved photo from the phone (to make "photo missing → Needs a look"). */
export async function dropBlob(page: Page, key: string) {
  await page.evaluate(async (key) => {
    const db: IDBDatabase = await new Promise((res, rej) => {
      const r = indexedDB.open('roam_driver_offline_v1');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const names = [...db.objectStoreNames];
    for (const n of names.filter((n) => /blob/i.test(n))) {
      await new Promise((res) => {
        const d = db.transaction(n, 'readwrite').objectStore(n).delete(key);
        d.onsuccess = () => res(null);
        d.onerror = () => res(null);
      });
    }
  }, key);
}
