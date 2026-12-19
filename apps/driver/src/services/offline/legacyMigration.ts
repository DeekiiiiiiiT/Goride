/**
 * 4.10 app updates: the old queue (`localStorage.roam_offline_queue`) and the old photo database
 * (`roam_offline_blobs`) are copied into `roam_driver_offline_v1` once. IDs, capture IDs and blob
 * keys are kept. The "done" mark is written in the same transaction as the copy, so a kill
 * half-way can never copy an item twice; the old copies are removed only after that commit.
 */
import {
  blobKeysIn,
  openOfflineDb,
  STORE_BLOBS,
  STORE_META,
  STORE_OUTBOX,
  type BlobRecord,
  type MetaRecord,
  type OutboxRecord,
} from './driverOfflineDb';

export const LEGACY_QUEUE_KEY = 'roam_offline_queue';
export const LEGACY_BLOB_DB = 'roam_offline_blobs';
const LEGACY_BLOB_STORE = 'blobs';
export const LEGACY_MIGRATED_META = 'legacyMigratedV1';

interface LegacyAction {
  id: string;
  type: string;
  timestamp?: number;
  [k: string]: unknown;
}

function readLegacyQueue(): LegacyAction[] {
  try {
    const raw = localStorage.getItem(LEGACY_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((a) => a && typeof a.id === 'string') : [];
  } catch {
    return [];
  }
}

/** All photos from the old database; [] when it does not exist. Never creates it. */
async function readLegacyBlobs(): Promise<Array<{ key: string; blob: Blob }>> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await new Promise<IDBDatabase | null>((resolve) => {
    let created = false;
    const req = indexedDB.open(LEGACY_BLOB_DB);
    req.onupgradeneeded = () => {
      // It did not exist: stop without making an empty one.
      created = true;
      req.transaction?.abort();
    };
    req.onsuccess = () => resolve(created ? (req.result.close(), null) : req.result);
    req.onerror = () => resolve(null);
  });
  if (!db) return [];
  try {
    if (!db.objectStoreNames.contains(LEGACY_BLOB_STORE)) return [];
    return await new Promise((resolve, reject) => {
      const out: Array<{ key: string; blob: Blob }> = [];
      const tx = db.transaction(LEGACY_BLOB_STORE, 'readonly');
      const cur = tx.objectStore(LEGACY_BLOB_STORE).openCursor();
      cur.onsuccess = () => {
        const c = cur.result;
        if (!c) return;
        if (c.value instanceof Blob) out.push({ key: String(c.key), blob: c.value });
        c.continue();
      };
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

function deleteLegacyBlobDb(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve();
    const req = indexedDB.deleteDatabase(LEGACY_BLOB_DB);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

export interface LegacyMigrationResult {
  migrated: boolean;
  items: number;
  photos: number;
}

/**
 * Copies the old queue + photos under `owner` (the first driver to sign in after the update;
 * the old queue had no owner). Safe to call on every sign-in.
 */
export async function migrateLegacyOffline(owner: string, org: string | null = null): Promise<LegacyMigrationResult> {
  if (!owner) return { migrated: false, items: 0, photos: 0 };
  const db = await openOfflineDb();

  const done = await new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readonly');
    const req = tx.objectStore(STORE_META).get(LEGACY_MIGRATED_META);
    req.onsuccess = () => resolve(Boolean(req.result));
    req.onerror = () => reject(req.error);
  });
  if (done) {
    await removeLegacyLeftovers();
    return { migrated: false, items: 0, photos: 0 };
  }

  const actions = readLegacyQueue();
  const photos = await readLegacyBlobs();
  const referenced = new Set<string>();
  for (const a of actions) blobKeysIn(a.payload).forEach((k) => referenced.add(k));
  const now = Date.now();

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_OUTBOX, STORE_BLOBS, STORE_META], 'readwrite');
    const outbox = tx.objectStore(STORE_OUTBOX);
    const blobs = tx.objectStore(STORE_BLOBS);
    for (const p of photos) {
      const rec: BlobRecord = {
        key: p.key,
        owner,
        use: referenced.has(p.key) ? 'waiting' : 'draft',
        bytes: p.blob.size,
        createdAt: now,
        blob: p.blob,
      };
      blobs.put(rec);
    }
    for (const a of actions) {
      const rec: OutboxRecord = {
        id: a.id,
        owner,
        org,
        state: 'waiting',
        item: a,
        blobKeys: blobKeysIn(a.payload),
        capturedAt: Number(a.timestamp) || now,
        updatedAt: now,
      };
      outbox.put(rec);
    }
    tx.objectStore(STORE_META).put({
      name: LEGACY_MIGRATED_META,
      value: { at: now, owner, items: actions.length, photos: photos.length },
    } satisfies MetaRecord);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Moving the old waiting list was cancelled'));
  });

  // Verify before removing the old copies.
  const ok = await new Promise<boolean>((resolve) => {
    const tx = db.transaction([STORE_OUTBOX, STORE_BLOBS], 'readonly');
    let missing = 0;
    for (const a of actions) {
      const r = tx.objectStore(STORE_OUTBOX).get(a.id);
      r.onsuccess = () => {
        if (!r.result) missing++;
      };
    }
    for (const p of photos) {
      const r = tx.objectStore(STORE_BLOBS).get(p.key);
      r.onsuccess = () => {
        if (!r.result) missing++;
      };
    }
    tx.oncomplete = () => resolve(missing === 0);
    tx.onerror = () => resolve(false);
  });
  if (ok) await removeLegacyLeftovers();
  return { migrated: true, items: actions.length, photos: photos.length };
}

async function removeLegacyLeftovers(): Promise<void> {
  try {
    localStorage.removeItem(LEGACY_QUEUE_KEY);
  } catch {
    /* ignore */
  }
  await deleteLegacyBlobDb();
}
