/**
 * Driver offline L6 (docs/driver-offline-plan.md 4.6, 4.7, test 27): the phone store never grows
 * past its caps, drops only whole read copies (expired ones first, then the oldest), and never drops
 * a waiting item or its photo to make room.
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  closeOfflineDbForTests,
  getBlob,
  getSnapshot,
  isQuotaError,
  listOutbox,
  PHONE_FREE_MARGIN_BYTES,
  PhotoStorageFullError,
  pruneOldSnapshots,
  putBlob,
  putSnapshot,
  saveOutboxItem,
  SNAPSHOT_BUDGET_BYTES,
  SNAPSHOT_PURGE_AFTER_EXPIRY_MS,
} from './driverOfflineDb';

const A = 'driver-a';
const B = 'driver-b';
const MB = 1024 * 1024;
const DAY = 86_400_000;
const bytes = (n: number) => new Blob([new Uint8Array(n)], { type: 'image/jpeg' });

beforeEach(async () => {
  await closeOfflineDbForTests();
  (globalThis as any).indexedDB = new IDBFactory();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('saved copies (8 MB, whole blocks)', () => {
  it('drops blocks already past their age before fresher ones, never part of a block', async () => {
    // Three blocks fit the budget exactly; a fourth needs one whole block out.
    const third = 'y'.repeat(Math.floor(SNAPSHOT_BUDGET_BYTES / 3) - 16);
    const now = 10 * DAY;
    // s-old-fresh is the oldest saved, but still in date; s-expired is newer but past its age.
    await putSnapshot({ owner: A, org: null, key: 's-old-fresh', data: third, maxAgeMs: 30 * DAY, now: now - 5 * DAY });
    await putSnapshot({ owner: A, org: null, key: 's-expired', data: third, maxAgeMs: DAY, now: now - 3 * DAY });
    await putSnapshot({ owner: A, org: null, key: 's-mid', data: third, maxAgeMs: 30 * DAY, now: now - 2 * DAY });
    await putSnapshot({ owner: A, org: null, key: 's-new', data: third, maxAgeMs: 30 * DAY, now });
    expect(await getSnapshot(A, 's-expired')).toBeNull();
    expect((await getSnapshot<string>(A, 's-old-fresh'))?.data.length).toBe(third.length);
    expect((await getSnapshot<string>(A, 's-new'))?.data.length).toBe(third.length);
  });

  it('a full copy budget never drops a waiting item or its photo', async () => {
    await saveOutboxItem({ id: 'w1', owner: A, org: null, item: { receiptBlobKey: 'r1' }, capturedAt: 1, blobs: [{ key: 'r1', blob: bytes(1000) }] });
    const half = 'z'.repeat(Math.floor(SNAPSHOT_BUDGET_BYTES / 2));
    for (let i = 0; i < 5; i++) await putSnapshot({ owner: A, org: null, key: `big${i}`, data: half, maxAgeMs: DAY, now: i + 1 });
    expect((await listOutbox(A)).map((r) => r.id)).toEqual(['w1']);
    expect(await getBlob(A, 'r1')).not.toBeNull();
  });

  it('copies long past their age are cleaned up; recent "too old" ones stay to say so', async () => {
    const now = 100 * DAY;
    await putSnapshot({ owner: A, org: null, key: 'ancient', data: 1, maxAgeMs: DAY, now: now - SNAPSHOT_PURGE_AFTER_EXPIRY_MS - 2 * DAY });
    await putSnapshot({ owner: A, org: null, key: 'too-old', data: 2, maxAgeMs: DAY, now: now - 5 * DAY });
    await putSnapshot({ owner: B, org: null, key: 'other-driver', data: 3, maxAgeMs: DAY, now: now - SNAPSHOT_PURGE_AFTER_EXPIRY_MS - 2 * DAY });
    expect(await pruneOldSnapshots(A, now)).toBe(1);
    expect(await getSnapshot(A, 'ancient')).toBeNull();
    expect(await getSnapshot(A, 'too-old')).not.toBeNull();
    expect(await getSnapshot(B, 'other-driver')).not.toBeNull();
  });
});

describe('the whole office stays under 40 MB', () => {
  it('a second driver on the phone cannot push waiting photos past the whole-phone cap', async () => {
    // Driver A: 20 MB of waiting photos (inside his own 24 MB).
    for (let i = 0; i < 4; i++) await putBlob(A, `a${i}`, bytes(5 * MB));
    // Driver B: 3 MB fits (20 + 3 + 8 copies + 8 items = 39 MB) …
    await expect(putBlob(B, 'b0', bytes(3 * MB))).resolves.toBeUndefined();
    // … another 2 MB would pass 40 MB.
    await expect(putBlob(B, 'b1', bytes(2 * MB))).rejects.toBeInstanceOf(PhotoStorageFullError);
    expect(await getBlob(A, 'a3')).not.toBeNull();
    expect(await getBlob(B, 'b0')).not.toBeNull();
  });
});

describe('a phone that is nearly full', () => {
  const lowPhone = (freeBytes: number) =>
    vi.stubGlobal('navigator', { storage: { estimate: async () => ({ quota: 1000 * MB, usage: 1000 * MB - freeBytes }) } });

  it('refuses a new photo with the storage-full words and keeps what is already waiting', async () => {
    await saveOutboxItem({ id: 'w1', owner: A, org: null, item: { receiptBlobKey: 'r1' }, capturedAt: 1, blobs: [{ key: 'r1', blob: bytes(1000) }] });
    lowPhone(PHONE_FREE_MARGIN_BYTES);
    await expect(
      saveOutboxItem({ id: 'w2', owner: A, org: null, item: { receiptBlobKey: 'r2' }, capturedAt: 2, blobs: [{ key: 'r2', blob: bytes(1000) }] }),
    ).rejects.toBeInstanceOf(PhotoStorageFullError);
    await expect(putBlob(A, 'draft-photo', bytes(1000))).rejects.toBeInstanceOf(PhotoStorageFullError);
    expect((await listOutbox(A)).map((r) => r.id)).toEqual(['w1']);
    expect(await getBlob(A, 'r1')).not.toBeNull();
    expect(await getBlob(A, 'r2')).toBeNull();
  });

  it('an item with no photo (a toll typed in) still saves on a nearly full phone', async () => {
    lowPhone(PHONE_FREE_MARGIN_BYTES);
    await saveOutboxItem({ id: 't1', owner: A, org: null, item: { amount: 400 }, capturedAt: 1 });
    expect((await listOutbox(A)).map((r) => r.id)).toEqual(['t1']);
  });

  it('with room to spare the photo is kept', async () => {
    lowPhone(PHONE_FREE_MARGIN_BYTES + 5 * MB);
    await expect(putBlob(A, 'p', bytes(1000))).resolves.toBeUndefined();
  });

  it('knows the browser names for "out of room"', () => {
    expect(isQuotaError({ name: 'QuotaExceededError' })).toBe(true);
    expect(isQuotaError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe(true);
    expect(isQuotaError(new Error('x'))).toBe(false);
  });
});

describe('review fixes', () => {
  it('saves keep the 8 MB budget across many writes without re-reading old copies', async () => {
    const third = 'q'.repeat(Math.floor(SNAPSHOT_BUDGET_BYTES / 3) - 16);
    for (let i = 1; i <= 6; i++) await putSnapshot({ owner: A, org: null, key: `k${i}`, data: third, maxAgeMs: DAY, now: i });
    // only the three newest fit
    for (const k of ['k1', 'k2', 'k3']) expect(await getSnapshot(A, k)).toBeNull();
    for (const k of ['k4', 'k5', 'k6']) expect(await getSnapshot(A, k)).not.toBeNull();
    // after a clean-up the sizes are read again, and the budget still holds
    await pruneOldSnapshots(A, 1e12);
    for (let i = 7; i <= 9; i++) await putSnapshot({ owner: A, org: null, key: `k${i}`, data: third, maxAgeMs: DAY, now: 1e12 + i });
    for (const k of ['k7', 'k8', 'k9']) expect(await getSnapshot(A, k)).not.toBeNull();
  });

  it('an item with no photo is never told "photo storage is full"', async () => {
    const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    expect(isQuotaError(quota)).toBe(true);
    await saveOutboxItem({ id: 'n1', owner: A, org: null, item: { amount: 1 }, capturedAt: 1 });
    expect((await listOutbox(A)).map((r) => r.id)).toEqual(['n1']);
  });
});
