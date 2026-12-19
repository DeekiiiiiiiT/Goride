/**
 * P0.1 — the one offline phone store (plan section 4.1).
 *
 * One IndexedDB database, `roam_driver_offline_v1`, with five stores:
 *   outbox    — saved work waiting to send (never auto-deleted while waiting / Needs a look)
 *   blobs     — photos for drafts and waiting items (never base64 in the queue)
 *   snapshots — whole read-only copies, replaced whole, pruned to an 8 MB budget
 *   drafts    — unfinished flows; cancel or the sign-out wipe removes them
 *   meta      — schema version, owner locks, counters
 *
 * Every row carries the owner (signed-in user id). Another driver on the same phone sees none
 * of it and cannot send it (4.10). Only a server confirmation removes a waiting item.
 */

export const OFFLINE_DB_NAME = 'roam_driver_offline_v1';
export const OFFLINE_DB_VERSION = 1;

export const STORE_OUTBOX = 'outbox';
export const STORE_BLOBS = 'blobs';
export const STORE_SNAPSHOTS = 'snapshots';
export const STORE_DRAFTS = 'drafts';
export const STORE_META = 'meta';

/** 4.6 / 4.7 budgets. */
export const SNAPSHOT_BUDGET_BYTES = 8 * 1024 * 1024;
export const PHOTO_BUDGET_BYTES = 24 * 1024 * 1024;
export const PHOTO_BUDGET_COUNT = 60;
export const TOTAL_BUDGET_BYTES = 40 * 1024 * 1024;
/** An unfinished draft is not offered after 7 days (a saved outbox item never expires). */
export const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** L6: room kept for waiting items (no photos) and drafts inside the 40 MB office. */
export const ITEMS_ALLOWANCE_BYTES = 8 * 1024 * 1024;
/** L6: photos are refused when the phone itself has less free than this (never fill the phone). */
export const PHONE_FREE_MARGIN_BYTES = 25 * 1024 * 1024;
/** L6: a saved copy this long past its age is deleted (until then it says "too old"). */
export const SNAPSHOT_PURGE_AFTER_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;

/** The one tiny localStorage hint (no money, profile, photo or token in it). */
export const OWNER_HINT_KEY = 'roam:driver:offline-owner-hint';

export const PHOTO_STORAGE_FULL_MESSAGE =
  'Phone storage for waiting photos is full. Connect to send, or free space in the phone settings.';

export class PhotoStorageFullError extends Error {
  readonly code = 'PHOTO_STORAGE_FULL';
  constructor() {
    super(PHOTO_STORAGE_FULL_MESSAGE);
    this.name = 'PhotoStorageFullError';
  }
}

/** waiting = in the list; needs_look = only the driver can fix it; sent / review = receipt for 24 h. */
export type OutboxState = 'waiting' | 'needs_look' | 'sent' | 'review';

/** States that are saved work: kept and locked through sign-out. */
export const KEPT_STATES: readonly OutboxState[] = ['waiting', 'needs_look'];

export interface OutboxRecord<T = unknown> {
  id: string;
  owner: string;
  /** Company at capture; null for independent work. */
  org: string | null;
  state: OutboxState;
  /** The item itself (today: the legacy OfflineAction shape, unchanged). */
  item: T;
  /** Photo keys this item owns. */
  blobKeys: string[];
  /** Captured time (ms) — send order is oldest captured first. */
  capturedAt: number;
  updatedAt: number;
}

export type BlobUse = 'draft' | 'waiting';

export interface BlobRecord {
  key: string;
  owner: string;
  use: BlobUse;
  bytes: number;
  createdAt: number;
  blob: Blob;
}

export interface SnapshotRecord<T = unknown> {
  key: string;
  owner: string;
  org: string | null;
  updatedAt: number;
  expiresAt: number;
  bytes: number;
  data: T;
}

export interface DraftRecord<T = unknown> {
  key: string;
  owner: string;
  flow: string;
  savedAt: number;
  blobKeys: string[];
  data: T;
}

export interface MetaRecord<T = unknown> {
  name: string;
  value: T;
}

// ---------------------------------------------------------------------------------------------
// Keys: one builder, no screen types a key by hand (4.1).
// ---------------------------------------------------------------------------------------------

export function snapshotKey(
  owner: string,
  org: string | null,
  screen: string,
  params: Record<string, string | number | boolean | null | undefined> = {},
): string {
  const p = Object.keys(params)
    .sort()
    .filter((k) => params[k] !== undefined)
    .map((k) => `${k}=${String(params[k])}`)
    .join('&');
  return `${owner}|${org ?? '-'}|${screen}|${p}`;
}

export function draftKey(owner: string, flow: string, recordId: string): string {
  return `${owner}|${flow}|${recordId}`;
}

/** Every `...BlobKey` / `blobKey` string inside an item (fuel, toll, report, service paper pages). */
export function blobKeysIn(value: unknown, out: Set<string> = new Set()): string[] {
  if (Array.isArray(value)) {
    for (const v of value) blobKeysIn(v, out);
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === 'string' && v && /blobkey$/i.test(k)) out.add(v);
      else if (v && typeof v === 'object') blobKeysIn(v, out);
    }
  }
  return [...out];
}

export function approxBytes(value: unknown): number {
  try {
    return new Blob([JSON.stringify(value) ?? '']).size;
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------------------------------------
// IndexedDB plumbing
// ---------------------------------------------------------------------------------------------

let dbPromise: Promise<IDBDatabase> | null = null;

function upgrade(db: IDBDatabase, oldVersion: number): void {
  // Forward-only, ordered migrations. Never clear a store here (4.10 app updates).
  if (oldVersion < 1) {
    const outbox = db.createObjectStore(STORE_OUTBOX, { keyPath: 'id' });
    outbox.createIndex('owner', 'owner');
    outbox.createIndex('owner_state', ['owner', 'state']);
    const blobs = db.createObjectStore(STORE_BLOBS, { keyPath: 'key' });
    blobs.createIndex('owner', 'owner');
    const snaps = db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'key' });
    snaps.createIndex('owner', 'owner');
    const drafts = db.createObjectStore(STORE_DRAFTS, { keyPath: 'key' });
    drafts.createIndex('owner', 'owner');
    db.createObjectStore(STORE_META, { keyPath: 'name' });
  }
}

export function openOfflineDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    req.onupgradeneeded = (ev) => upgrade(req.result, (ev as IDBVersionChangeEvent).oldVersion);
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error || new Error('Failed to open the offline store'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

/** Tests only: forget the open connection. */
export async function closeOfflineDbForTests(): Promise<void> {
  snapSizes.clear();
  if (!dbPromise) return;
  try {
    (await dbPromise).close();
  } catch {
    /* ignore */
  }
  dbPromise = null;
}

function reqP<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Run `fn` in one transaction; resolves only after the transaction commits (no half items). */
async function inTx<T>(
  stores: string[],
  mode: IDBTransactionMode,
  fn: (tx: IDBTransaction) => Promise<T> | T,
): Promise<T> {
  const db = await openOfflineDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result: T;
    let failed: unknown = null;
    tx.oncomplete = () => (failed ? reject(failed) : resolve(result));
    tx.onerror = () => reject(failed || tx.error || new Error('Offline store write failed'));
    tx.onabort = () => reject(failed || tx.error || new Error('Offline store write was cancelled'));
    Promise.resolve()
      .then(() => fn(tx))
      .then((r) => {
        result = r;
      })
      .catch((e) => {
        failed = e;
        try {
          tx.abort();
        } catch {
          /* already finished */
        }
      });
  });
}

export function isQuotaError(e: unknown): boolean {
  const name = (e as { name?: string } | null)?.name;
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

/**
 * L6 (plan 4.7): before keeping new photos, ask the phone how much room is left. Below the margin the
 * photo is refused with the "storage full" words; waiting items already on the phone are untouched.
 * Phones that can't say (no StorageManager) fall back to the app's own 24 MB / 40 MB caps.
 */
export async function checkPhoneSpace(addingBytes: number): Promise<void> {
  if (addingBytes <= 0) return;
  const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined;
  if (!storage?.estimate) return;
  let est: StorageEstimate;
  try {
    est = await storage.estimate();
  } catch {
    return;
  }
  if (typeof est.quota !== 'number' || typeof est.usage !== 'number') return;
  if (est.quota - est.usage < addingBytes + PHONE_FREE_MARGIN_BYTES) throw new PhotoStorageFullError();
}

/** L6: the phone ran out of room while keeping a photo → the storage-full words; nothing is half saved. */
function photoFull(e: unknown): never {
  throw isQuotaError(e) ? new PhotoStorageFullError() : e;
}

const blobBytes = (blobs: Array<{ blob: Blob }> | undefined) => (blobs ?? []).reduce((n, b) => n + b.blob.size, 0);

function allByOwner<T>(tx: IDBTransaction, store: string, owner: string): Promise<T[]> {
  return reqP(tx.objectStore(store).index('owner').getAll(owner) as IDBRequest<T[]>);
}

// ---------------------------------------------------------------------------------------------
// Photo budget (4.7)
// ---------------------------------------------------------------------------------------------

export interface PhotoUsage {
  count: number;
  bytes: number;
}

async function photoUsageInTx(tx: IDBTransaction, owner: string): Promise<PhotoUsage> {
  const rows = await allByOwner<BlobRecord>(tx, STORE_BLOBS, owner);
  return rows.reduce((u, r) => ({ count: u.count + 1, bytes: u.bytes + (r.bytes || 0) }), { count: 0, bytes: 0 });
}

export function photoUsage(owner: string): Promise<PhotoUsage> {
  return inTx([STORE_BLOBS], 'readonly', (tx) => photoUsageInTx(tx, owner));
}

/** Would adding these photos (net of keys being overwritten) break the 60 photo / 24 MB budget? */
export function exceedsPhotoBudget(usage: PhotoUsage, adding: { count: number; bytes: number }): boolean {
  return usage.count + adding.count > PHOTO_BUDGET_COUNT || usage.bytes + adding.bytes > PHOTO_BUDGET_BYTES;
}

async function putBlobsInTx(
  tx: IDBTransaction,
  owner: string,
  blobs: Array<{ key: string; blob: Blob }>,
  use: BlobUse,
): Promise<void> {
  if (!blobs.length) return;
  const store = tx.objectStore(STORE_BLOBS);
  const usage = await photoUsageInTx(tx, owner);
  let addCount = 0;
  let addBytes = 0;
  for (const b of blobs) {
    const old = (await reqP(store.get(b.key))) as BlobRecord | undefined;
    if (old && old.owner !== owner) throw new Error('That photo key belongs to another driver on this phone');
    addCount += old ? 0 : 1;
    addBytes += b.blob.size - (old?.bytes || 0);
  }
  if (exceedsPhotoBudget(usage, { count: addCount, bytes: addBytes })) throw new PhotoStorageFullError();
  // L6: the whole office (every driver on this phone) stays under 40 MB: photos + 8 MB copies + items.
  const everyone = (await reqP(store.getAll())) as BlobRecord[];
  const allPhotoBytes = everyone.reduce((n, r) => n + (r.bytes || 0), 0);
  if (allPhotoBytes + addBytes + SNAPSHOT_BUDGET_BYTES + ITEMS_ALLOWANCE_BYTES > TOTAL_BUDGET_BYTES) {
    throw new PhotoStorageFullError();
  }
  const now = Date.now();
  for (const b of blobs) {
    const rec: BlobRecord = { key: b.key, owner, use, bytes: b.blob.size, createdAt: now, blob: b.blob };
    store.put(rec);
  }
}

// ---------------------------------------------------------------------------------------------
// Blobs
// ---------------------------------------------------------------------------------------------

export async function putBlob(owner: string, key: string, blob: Blob, use: BlobUse = 'draft'): Promise<void> {
  await checkPhoneSpace(blob.size);
  return inTx([STORE_BLOBS], 'readwrite', (tx) => putBlobsInTx(tx, owner, [{ key, blob }], use)).catch(photoFull);
}

/** Another driver's photo is never handed out (the owner lock). */
export async function getBlob(owner: string, key: string): Promise<Blob | null> {
  const rec = await inTx([STORE_BLOBS], 'readonly', (tx) =>
    reqP(tx.objectStore(STORE_BLOBS).get(key)) as Promise<BlobRecord | undefined>,
  );
  if (!rec || rec.owner !== owner) return null;
  return rec.blob;
}

/** Removes only a draft photo (or a photo of an item that has been confirmed). */
export function removeDraftBlobs(owner: string, keys: string[]): Promise<void> {
  return inTx([STORE_BLOBS, STORE_OUTBOX], 'readwrite', async (tx) => {
    const kept = await keptBlobKeys(tx, owner);
    const store = tx.objectStore(STORE_BLOBS);
    for (const key of keys) {
      if (!key || kept.has(key)) continue;
      const rec = (await reqP(store.get(key))) as BlobRecord | undefined;
      if (rec && rec.owner === owner) store.delete(key);
    }
  });
}

async function keptBlobKeys(tx: IDBTransaction, owner: string): Promise<Set<string>> {
  const items = await allByOwner<OutboxRecord>(tx, STORE_OUTBOX, owner);
  const keys = new Set<string>();
  for (const it of items) if (KEPT_STATES.includes(it.state)) it.blobKeys.forEach((k) => keys.add(k));
  return keys;
}

// ---------------------------------------------------------------------------------------------
// Outbox
// ---------------------------------------------------------------------------------------------

export interface SaveOutboxInput<T> {
  id: string;
  owner: string;
  org: string | null;
  item: T;
  capturedAt: number;
  /** Photos written in the same transaction as the item. */
  blobs?: Array<{ key: string; blob: Blob }>;
  /** Extra already-stored photo keys this item owns (default: every BlobKey inside `item`). */
  blobKeys?: string[];
  /**
   * The draft this item was made from (P0.5). It is removed in the same transaction, so an app
   * kill at Save leaves either the waiting item with its photos or the draft — never both, never neither.
   */
  releaseDraft?: { flow: string; recordId: string };
}

/**
 * The atomic save: the item, its new photos, and the "these photos now belong to a waiting item"
 * mark commit together or not at all. An app kill never leaves an item without its photo.
 */
export async function saveOutboxItem<T>(input: SaveOutboxInput<T>): Promise<OutboxRecord<T>> {
  await checkPhoneSpace(blobBytes(input.blobs));
  const stores = input.releaseDraft ? [STORE_OUTBOX, STORE_BLOBS, STORE_DRAFTS] : [STORE_OUTBOX, STORE_BLOBS];
  return inTx(stores, 'readwrite', async (tx) => {
    const blobs = input.blobs ?? [];
    await putBlobsInTx(tx, input.owner, blobs, 'waiting');
    const keys = new Set([...(input.blobKeys ?? blobKeysIn(input.item)), ...blobs.map((b) => b.key)]);
    const blobStore = tx.objectStore(STORE_BLOBS);
    for (const key of keys) {
      const rec = (await reqP(blobStore.get(key))) as BlobRecord | undefined;
      if (rec && rec.owner === input.owner && rec.use !== 'waiting') blobStore.put({ ...rec, use: 'waiting' });
    }
    const outbox = tx.objectStore(STORE_OUTBOX);
    const existing = (await reqP(outbox.get(input.id))) as OutboxRecord<T> | undefined;
    if (existing && existing.owner !== input.owner) throw new Error('That item belongs to another driver on this phone');
    const now = Date.now();
    const rec: OutboxRecord<T> = {
      id: input.id,
      owner: input.owner,
      org: input.org,
      state: existing?.state ?? 'waiting',
      item: input.item,
      blobKeys: [...keys],
      capturedAt: input.capturedAt,
      updatedAt: now,
    };
    outbox.put(rec);
    if (input.releaseDraft) {
      const drafts = tx.objectStore(STORE_DRAFTS);
      const key = draftKey(input.owner, input.releaseDraft.flow, input.releaseDraft.recordId);
      const draft = (await reqP(drafts.get(key))) as DraftRecord | undefined;
      if (draft && draft.owner === input.owner) drafts.delete(key);
    }
    return rec;
  }).catch((e) => (blobBytes(input.blobs) > 0 ? photoFull(e) : Promise.reject(e)));
}

/** Only this driver's items, oldest captured first. */
export async function listOutbox<T = unknown>(owner: string): Promise<OutboxRecord<T>[]> {
  if (!owner) return [];
  const rows = await inTx([STORE_OUTBOX], 'readonly', (tx) => allByOwner<OutboxRecord<T>>(tx, STORE_OUTBOX, owner));
  return rows.sort((a, b) => a.capturedAt - b.capturedAt || a.id.localeCompare(b.id));
}

export function updateOutboxItem<T>(
  owner: string,
  id: string,
  patch: (rec: OutboxRecord<T>) => Partial<Pick<OutboxRecord<T>, 'item' | 'state'>>,
): Promise<OutboxRecord<T> | null> {
  return inTx([STORE_OUTBOX], 'readwrite', async (tx) => {
    const store = tx.objectStore(STORE_OUTBOX);
    const rec = (await reqP(store.get(id))) as OutboxRecord<T> | undefined;
    if (!rec || rec.owner !== owner) return null;
    const changes = patch(rec);
    const next: OutboxRecord<T> = { ...rec, ...changes, updatedAt: Date.now() };
    if (changes.item !== undefined) {
      next.blobKeys = [...new Set([...rec.blobKeys, ...blobKeysIn(next.item)])];
    }
    store.put(next);
    return next;
  });
}

/** How long a Sent / "Sent — your fleet will check it" row stays on the list (4.4). */
export const FINISHED_KEEP_MS = 24 * 60 * 60_000;

async function deleteUnusedBlobs(tx: IDBTransaction, owner: string, keys: string[], exceptId: string): Promise<void> {
  const items = await allByOwner<OutboxRecord>(tx, STORE_OUTBOX, owner);
  const stillUsed = new Set<string>();
  for (const it of items) {
    if (it.id !== exceptId && KEPT_STATES.includes(it.state)) it.blobKeys.forEach((k) => stillUsed.add(k));
  }
  const blobStore = tx.objectStore(STORE_BLOBS);
  for (const key of keys) {
    if (stillUsed.has(key)) continue;
    const b = (await reqP(blobStore.get(key))) as BlobRecord | undefined;
    if (b && b.owner === owner) blobStore.delete(key);
  }
}

/**
 * The server confirmed it arrived (P0.4): the row stays 24 hours as **Sent** (or **Sent — your
 * fleet will check it**), read-only; its photos leave the phone in the same step.
 */
export function finishOutboxItem<T>(
  owner: string,
  id: string,
  state: 'sent' | 'review',
  patchItem: (item: T) => T,
): Promise<void> {
  return inTx([STORE_OUTBOX, STORE_BLOBS], 'readwrite', async (tx) => {
    const outbox = tx.objectStore(STORE_OUTBOX);
    const rec = (await reqP(outbox.get(id))) as OutboxRecord<T> | undefined;
    if (!rec || rec.owner !== owner) return;
    await deleteUnusedBlobs(tx, owner, rec.blobKeys, id);
    outbox.put({ ...rec, state, item: patchItem(rec.item), blobKeys: [], updatedAt: Date.now() });
  });
}

/** Sent rows older than 24 hours leave the list. Waiting / Needs a look are never touched. */
export function pruneFinishedOutbox(owner: string, now: number, keepMs = FINISHED_KEEP_MS): Promise<number> {
  return inTx([STORE_OUTBOX], 'readwrite', async (tx) => {
    const store = tx.objectStore(STORE_OUTBOX);
    let n = 0;
    for (const it of await allByOwner<OutboxRecord>(tx, STORE_OUTBOX, owner)) {
      if ((it.state === 'sent' || it.state === 'review') && now - it.updatedAt > keepMs) {
        store.delete(it.id);
        n++;
      }
    }
    return n;
  });
}

/**
 * Needs a look — photo missing: the driver takes it again. The new photo goes under the same key,
 * the item waits again, and nothing else on it changes. Photo and item commit together.
 */
export async function replaceWaitingPhoto<T>(
  owner: string,
  id: string,
  key: string,
  blob: Blob,
  patchItem: (item: T) => T,
): Promise<void> {
  await checkPhoneSpace(blob.size);
  return inTx([STORE_OUTBOX, STORE_BLOBS], 'readwrite', async (tx) => {
    const outbox = tx.objectStore(STORE_OUTBOX);
    const rec = (await reqP(outbox.get(id))) as OutboxRecord<T> | undefined;
    if (!rec || rec.owner !== owner) throw new Error('That item is not on this phone');
    await putBlobsInTx(tx, owner, [{ key, blob }], 'waiting');
    outbox.put({
      ...rec,
      state: 'waiting',
      item: patchItem(rec.item),
      blobKeys: [...new Set([...rec.blobKeys, key])],
      updatedAt: Date.now(),
    });
  }).catch(photoFull);
}

/**
 * Needs a look — changed after first send: save it as a new item with a new key. In one step the
 * new item waits with the same photos, and the old row (whose first version the server already
 * has) is closed as sent. Nothing is deleted.
 */
export function saveAsNewOutboxItem<T>(
  owner: string,
  oldId: string,
  next: { id: string; item: T; capturedAt: number },
  patchOld: (item: T) => T,
): Promise<void> {
  return inTx([STORE_OUTBOX], 'readwrite', async (tx) => {
    const outbox = tx.objectStore(STORE_OUTBOX);
    const old = (await reqP(outbox.get(oldId))) as OutboxRecord<T> | undefined;
    if (!old || old.owner !== owner) throw new Error('That item is not on this phone');
    if (await reqP(outbox.get(next.id))) throw new Error('That new item already exists');
    const now = Date.now();
    outbox.put({
      id: next.id,
      owner,
      org: old.org,
      state: 'waiting',
      item: next.item,
      blobKeys: [...new Set([...old.blobKeys, ...blobKeysIn(next.item)])],
      capturedAt: next.capturedAt,
      updatedAt: now,
    } satisfies OutboxRecord<T>);
    outbox.put({ ...old, state: 'sent', item: patchOld(old.item), blobKeys: [], updatedAt: now });
  });
}

// ---------------------------------------------------------------------------------------------
// Snapshots (4.6): replaced whole; oldest whole blocks dropped past 8 MB.
// ---------------------------------------------------------------------------------------------

type PutSnapshotInput<T> = {
  owner: string;
  org: string | null;
  key: string;
  data: T;
  maxAgeMs: number;
  now?: number;
};

export async function putSnapshot<T>(input: PutSnapshotInput<T>): Promise<SnapshotRecord<T>> {
  try {
    return await putSnapshotOnce(input, SNAPSHOT_BUDGET_BYTES);
  } catch (e) {
    if (!isQuotaError(e)) throw e;
    // L6: the phone itself is full — keep at most half the copy budget and try once more.
    return putSnapshotOnce(input, Math.floor(SNAPSHOT_BUDGET_BYTES / 2));
  }
}

/**
 * Sizes of each owner's saved copies, kept in memory so a save does not read every copy's data just
 * to add up sizes (the active ride is saved on every ride update). Filled once per owner from the
 * store; changed in step with each write; dropped (read again next time) after a wipe, a clean-up or
 * a failed write.
 */
type SnapSize = { bytes: number; updatedAt: number; expiresAt: number };
const snapSizes = new Map<string, Map<string, SnapSize>>();

async function snapSizesInTx(tx: IDBTransaction, owner: string): Promise<Map<string, SnapSize>> {
  const known = snapSizes.get(owner);
  if (known) return known;
  const rows = await allByOwner<SnapshotRecord>(tx, STORE_SNAPSHOTS, owner);
  const sizes = new Map(rows.map((r) => [r.key, { bytes: r.bytes || 0, updatedAt: r.updatedAt, expiresAt: r.expiresAt }]));
  if (!snapSizes.has(owner)) snapSizes.set(owner, sizes);
  return snapSizes.get(owner)!;
}

function putSnapshotOnce<T>(input: PutSnapshotInput<T>, budget: number): Promise<SnapshotRecord<T>> {
  const now = input.now ?? Date.now();
  const bytes = approxBytes(input.data);
  return inTx([STORE_SNAPSHOTS], 'readwrite', async (tx) => {
    tx.addEventListener('abort', () => snapSizes.delete(input.owner));
    tx.addEventListener('error', () => snapSizes.delete(input.owner));
    const store = tx.objectStore(STORE_SNAPSHOTS);
    const rec: SnapshotRecord<T> = {
      key: input.key,
      owner: input.owner,
      org: input.org,
      updatedAt: now,
      expiresAt: now + input.maxAgeMs,
      bytes,
      data: input.data,
    };
    const sizes = await snapSizesInTx(tx, input.owner);
    const rows = [...sizes.entries()].filter(([k]) => k !== input.key).map(([key, v]) => ({ key, ...v }));
    let total = rows.reduce((s, r) => s + r.bytes, 0) + bytes;
    // Whole blocks only: blocks already past their age first, then the oldest.
    const order = rows.sort((a, b) => Number(a.expiresAt > now) - Number(b.expiresAt > now) || a.updatedAt - b.updatedAt);
    for (const old of order) {
      if (total <= budget) break;
      store.delete(old.key);
      sizes.delete(old.key);
      total -= old.bytes;
    }
    if (bytes <= budget) {
      store.put(rec);
      sizes.set(input.key, { bytes, updatedAt: now, expiresAt: rec.expiresAt });
    } else {
      // A block bigger than the budget is not kept; an older copy under the same key stays as it was.
      const old = (await reqP(store.get(input.key))) as SnapshotRecord | undefined;
      if (!old) sizes.delete(input.key);
    }
    return rec;
  });
}

/** L6: delete saved copies long past their age (they only said "too old"). Waiting work is never touched. */
export function pruneOldSnapshots(owner: string, now: number): Promise<number> {
  snapSizes.delete(owner);
  return inTx([STORE_SNAPSHOTS], 'readwrite', async (tx) => {
    const store = tx.objectStore(STORE_SNAPSHOTS);
    let removed = 0;
    for (const r of await allByOwner<SnapshotRecord>(tx, STORE_SNAPSHOTS, owner)) {
      if (r.expiresAt + SNAPSHOT_PURGE_AFTER_EXPIRY_MS < now) {
        store.delete(r.key);
        removed += 1;
      }
    }
    return removed;
  });
}

export async function getSnapshot<T>(owner: string, key: string): Promise<SnapshotRecord<T> | null> {
  const rec = await inTx([STORE_SNAPSHOTS], 'readonly', (tx) =>
    reqP(tx.objectStore(STORE_SNAPSHOTS).get(key)) as Promise<SnapshotRecord<T> | undefined>,
  );
  return rec && rec.owner === owner ? rec : null;
}

// ---------------------------------------------------------------------------------------------
// Drafts
// ---------------------------------------------------------------------------------------------

export function putDraft<T>(input: {
  owner: string;
  flow: string;
  recordId: string;
  data: T;
  blobKeys?: string[];
}): Promise<DraftRecord<T>> {
  const rec: DraftRecord<T> = {
    key: draftKey(input.owner, input.flow, input.recordId),
    owner: input.owner,
    flow: input.flow,
    savedAt: Date.now(),
    blobKeys: input.blobKeys ?? blobKeysIn(input.data),
    data: input.data,
  };
  return inTx([STORE_DRAFTS], 'readwrite', (tx) => {
    tx.objectStore(STORE_DRAFTS).put(rec);
    return rec;
  });
}

export async function getDraft<T>(
  owner: string,
  flow: string,
  recordId: string,
  now = Date.now(),
): Promise<DraftRecord<T> | null> {
  const rec = await inTx([STORE_DRAFTS], 'readonly', (tx) =>
    reqP(tx.objectStore(STORE_DRAFTS).get(draftKey(owner, flow, recordId))) as Promise<DraftRecord<T> | undefined>,
  );
  if (!rec || rec.owner !== owner || now - rec.savedAt > DRAFT_MAX_AGE_MS) return null;
  return rec;
}

/** Cancel: the draft and its draft photos go (photos owned by a waiting item stay). */
export function cancelDraft(owner: string, flow: string, recordId: string): Promise<void> {
  return inTx([STORE_DRAFTS, STORE_BLOBS, STORE_OUTBOX], 'readwrite', async (tx) => {
    const store = tx.objectStore(STORE_DRAFTS);
    const key = draftKey(owner, flow, recordId);
    const rec = (await reqP(store.get(key))) as DraftRecord | undefined;
    if (!rec || rec.owner !== owner) return;
    store.delete(key);
    const kept = await keptBlobKeys(tx, owner);
    const blobs = tx.objectStore(STORE_BLOBS);
    for (const k of rec.blobKeys) {
      if (kept.has(k)) continue;
      const b = (await reqP(blobs.get(k))) as BlobRecord | undefined;
      if (b && b.owner === owner) blobs.delete(k);
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------------------------

export async function getMeta<T>(name: string): Promise<T | undefined> {
  const rec = await inTx([STORE_META], 'readonly', (tx) =>
    reqP(tx.objectStore(STORE_META).get(name)) as Promise<MetaRecord<T> | undefined>,
  );
  return rec?.value;
}

export function setMeta<T>(name: string, value: T): Promise<void> {
  return inTx([STORE_META], 'readwrite', (tx) => {
    tx.objectStore(STORE_META).put({ name, value } satisfies MetaRecord<T>);
  });
}

// ---------------------------------------------------------------------------------------------
// Sign-out split wipe (4.10)
// ---------------------------------------------------------------------------------------------

export interface WipeResult {
  keptItems: number;
  keptPhotos: number;
}

/**
 * Sign-out: every read copy, draft, draft photo and Sent receipt of this driver goes.
 * Waiting / Needs-a-look items, their photos and keys stay, hidden and locked to this driver.
 */
export function wipeOwnerForSignOut(owner: string): Promise<WipeResult> {
  return inTx([STORE_OUTBOX, STORE_BLOBS, STORE_SNAPSHOTS, STORE_DRAFTS, STORE_META], 'readwrite', async (tx) => {
    const outbox = tx.objectStore(STORE_OUTBOX);
    const items = await allByOwner<OutboxRecord>(tx, STORE_OUTBOX, owner);
    const kept = new Set<string>();
    let keptItems = 0;
    for (const it of items) {
      if (KEPT_STATES.includes(it.state)) {
        keptItems++;
        it.blobKeys.forEach((k) => kept.add(k));
      } else {
        outbox.delete(it.id);
      }
    }
    const blobs = tx.objectStore(STORE_BLOBS);
    let keptPhotos = 0;
    for (const b of await allByOwner<BlobRecord>(tx, STORE_BLOBS, owner)) {
      if (kept.has(b.key)) keptPhotos++;
      else blobs.delete(b.key);
    }
    const snaps = tx.objectStore(STORE_SNAPSHOTS);
    snapSizes.delete(owner);
    for (const s of await allByOwner<SnapshotRecord>(tx, STORE_SNAPSHOTS, owner)) snaps.delete(s.key);
    const drafts = tx.objectStore(STORE_DRAFTS);
    for (const d of await allByOwner<DraftRecord>(tx, STORE_DRAFTS, owner)) drafts.delete(d.key);

    const meta = tx.objectStore(STORE_META);
    const lockRec = (await reqP(meta.get('lockedOwners'))) as MetaRecord<string[]> | undefined;
    const locked = new Set(lockRec?.value ?? []);
    if (keptItems > 0) locked.add(owner);
    else locked.delete(owner);
    meta.put({ name: 'lockedOwners', value: [...locked] } satisfies MetaRecord<string[]>);
    return { keptItems, keptPhotos };
  });
}

/**
 * Another driver signs in on this phone without a Sign Out (4.2 "Use another account"): nothing
 * of the first driver is deleted; his waiting / Needs-a-look work is marked locked to him.
 */
export function lockOwnerIfWork(owner: string): Promise<number> {
  return inTx([STORE_OUTBOX, STORE_META], 'readwrite', async (tx) => {
    const items = await allByOwner<OutboxRecord>(tx, STORE_OUTBOX, owner);
    const kept = items.filter((it) => KEPT_STATES.includes(it.state)).length;
    const meta = tx.objectStore(STORE_META);
    const lockRec = (await reqP(meta.get('lockedOwners'))) as MetaRecord<string[]> | undefined;
    const locked = new Set(lockRec?.value ?? []);
    if (kept > 0) locked.add(owner);
    meta.put({ name: 'lockedOwners', value: [...locked] } satisfies MetaRecord<string[]>);
    return kept;
  });
}

/** Ask the browser not to evict the store (best effort, once). */
export async function requestPersistentStorage(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      const already = await navigator.storage.persisted?.();
      if (!already) await navigator.storage.persist();
    }
  } catch {
    /* best effort */
  }
}
