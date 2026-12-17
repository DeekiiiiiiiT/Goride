import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  blobKeysIn,
  cancelDraft,
  closeOfflineDbForTests,
  finishOutboxItem,
  pruneFinishedOutbox,
  replaceWaitingPhoto,
  saveAsNewOutboxItem,
  FINISHED_KEEP_MS,
  getBlob,
  getDraft,
  getMeta,
  getSnapshot,
  listOutbox,
  PHOTO_BUDGET_COUNT,
  PhotoStorageFullError,
  putBlob,
  putDraft,
  putSnapshot,
  removeDraftBlobs,
  saveOutboxItem,
  snapshotKey,
  SNAPSHOT_BUDGET_BYTES,
  updateOutboxItem,
  wipeOwnerForSignOut,
} from './driverOfflineDb';
import { LEGACY_BLOB_DB, LEGACY_QUEUE_KEY, migrateLegacyOffline } from './legacyMigration';
import { SIGN_OUT_LOCAL_KEYS, wipeLocalKeysForSignOut } from './signOutWipe';

class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.has(k) ? (this.m.get(k) as string) : null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
}

const A = 'driver-a';
const B = 'driver-b';
const photo = (n = 10) => new Blob(['x'.repeat(n)], { type: 'image/jpeg' });

beforeEach(async () => {
  await closeOfflineDbForTests();
  (globalThis as any).indexedDB = new IDBFactory();
  (globalThis as any).localStorage = new MemoryStorage();
});

describe('keys', () => {
  it('one builder: owner + org + screen + sorted params', () => {
    expect(snapshotKey(A, 'org1', 'home', { week: '2026-12-14', page: 1 })).toBe(
      'driver-a|org1|home|page=1&week=2026-12-14',
    );
    expect(snapshotKey(A, null, 'home')).toBe('driver-a|-|home|');
  });

  it('finds every photo key inside an item', () => {
    expect(
      blobKeysIn({
        receiptBlobKey: 'r1',
        nested: { odometerBlobKey: 'o1' },
        pages: [{ blobKey: 'p1' }, { blobKey: 'p2' }],
        other: 'x',
      }).sort(),
    ).toEqual(['o1', 'p1', 'p2', 'r1']);
  });
});

describe('outbox', () => {
  it('saves the item and its photos together, oldest captured first, owner only', async () => {
    await saveOutboxItem({ id: 'i2', owner: A, org: 'o', item: { n: 2 }, capturedAt: 200, blobs: [{ key: 'k2', blob: photo() }] });
    await saveOutboxItem({ id: 'i1', owner: A, org: 'o', item: { n: 1 }, capturedAt: 100 });
    await saveOutboxItem({ id: 'j1', owner: B, org: null, item: { n: 9 }, capturedAt: 50 });
    expect((await listOutbox(A)).map((r) => r.id)).toEqual(['i1', 'i2']);
    expect((await listOutbox(B)).map((r) => r.id)).toEqual(['j1']);
    expect(await getBlob(A, 'k2')).not.toBeNull();
    // the lock: another driver never gets the photo
    expect(await getBlob(B, 'k2')).toBeNull();
  });

  it('a failed save leaves nothing half-written (no item without its photo)', async () => {
    await putBlob(B, 'taken', photo());
    await expect(
      saveOutboxItem({ id: 'x', owner: A, org: null, item: {}, capturedAt: 1, blobs: [{ key: 'ok', blob: photo() }, { key: 'taken', blob: photo() }] }),
    ).rejects.toThrow();
    expect(await listOutbox(A)).toEqual([]);
    expect(await getBlob(A, 'ok')).toBeNull();
  });

  it('a photo stored first becomes the item’s photo and can no longer be removed as a draft', async () => {
    await putBlob(A, 'odo', photo());
    await saveOutboxItem({ id: 'f1', owner: A, org: null, item: { payload: { odometerBlobKey: 'odo' } }, capturedAt: 1 });
    await removeDraftBlobs(A, ['odo']);
    expect(await getBlob(A, 'odo')).not.toBeNull();
    await finishOutboxItem(A, 'f1', 'sent', (i) => i);
    const [row] = await listOutbox(A);
    expect(row.state).toBe('sent');
    expect(row.blobKeys).toEqual([]);
    expect(await getBlob(A, 'odo')).toBeNull();
  });

  it('Sent rows stay 24 hours, then leave; waiting items never leave', async () => {
    await saveOutboxItem({ id: 's1', owner: A, org: null, item: {}, capturedAt: 1 });
    await saveOutboxItem({ id: 'w1', owner: A, org: null, item: {}, capturedAt: 2 });
    await finishOutboxItem(A, 's1', 'review', (i) => i);
    expect(await pruneFinishedOutbox(A, Date.now())).toBe(0);
    expect(await pruneFinishedOutbox(A, Date.now() + FINISHED_KEEP_MS + 1000)).toBe(1);
    expect((await listOutbox(A)).map((r) => r.id)).toEqual(['w1']);
  });

  it('a photo shared with another waiting item is kept when one of them is sent', async () => {
    await saveOutboxItem({ id: 'a', owner: A, org: null, item: { k: 'shared' }, capturedAt: 1, blobs: [{ key: 'shared', blob: photo() }] });
    await saveAsNewOutboxItem(A, 'a', { id: 'b', item: { k: 'shared', v: 2 }, capturedAt: 1 }, (i) => ({ ...i, replacedBy: 'b' }));
    const rows = await listOutbox<{ replacedBy?: string }>(A);
    expect(rows.find((r) => r.id === 'a')).toMatchObject({ state: 'sent', blobKeys: [], item: { replacedBy: 'b' } });
    expect(rows.find((r) => r.id === 'b')).toMatchObject({ state: 'waiting', blobKeys: ['shared'] });
    expect(await getBlob(A, 'shared')).not.toBeNull();
  });

  it('taking a missing photo again puts the item back to waiting under the same key', async () => {
    await saveOutboxItem({ id: 'f2', owner: A, org: null, item: { needsLook: 'photo_missing', payload: { receiptBlobKey: 'rcpt' } }, capturedAt: 1 });
    await updateOutboxItem(A, 'f2', () => ({ state: 'needs_look' }));
    await replaceWaitingPhoto<{ needsLook?: string }>(A, 'f2', 'rcpt', photo(), (i) => ({ ...i, needsLook: undefined }));
    const [row] = await listOutbox<{ needsLook?: string }>(A);
    expect(row.state).toBe('waiting');
    expect(row.item.needsLook).toBeUndefined();
    expect(await getBlob(A, 'rcpt')).not.toBeNull();
    await expect(replaceWaitingPhoto(B, 'f2', 'rcpt', photo(), (i) => i)).rejects.toThrow();
  });

  it('another driver cannot change or confirm an item', async () => {
    await saveOutboxItem({ id: 'f1', owner: A, org: null, item: { v: 1 }, capturedAt: 1 });
    expect(await updateOutboxItem(B, 'f1', () => ({ item: { v: 2 } }))).toBeNull();
    await finishOutboxItem(B, 'f1', 'sent', () => ({ v: 9 }));
    expect((await listOutbox<{ v: number }>(A))[0].item.v).toBe(1);
  });
});

describe('photo budget', () => {
  it('refuses the 61st photo and keeps the 60', async () => {
    for (let i = 0; i < PHOTO_BUDGET_COUNT; i++) await putBlob(A, `p${i}`, photo());
    await expect(putBlob(A, 'one-more', photo())).rejects.toBeInstanceOf(PhotoStorageFullError);
    // overwriting an existing key is not a new photo
    await expect(putBlob(A, 'p0', photo(20))).resolves.toBeUndefined();
    // another driver has his own budget
    await expect(putBlob(B, 'b0', photo())).resolves.toBeUndefined();
  });
});

describe('snapshots', () => {
  it('replaces whole and drops the oldest whole blocks past 8 MB', async () => {
    const big = 'y'.repeat(Math.floor(SNAPSHOT_BUDGET_BYTES / 3));
    await putSnapshot({ owner: A, org: null, key: 's1', data: big, maxAgeMs: 1000, now: 1 });
    await putSnapshot({ owner: A, org: null, key: 's2', data: big, maxAgeMs: 1000, now: 2 });
    await putSnapshot({ owner: A, org: null, key: 's3', data: big, maxAgeMs: 1000, now: 3 });
    await putSnapshot({ owner: A, org: null, key: 's4', data: big, maxAgeMs: 1000, now: 4 });
    expect(await getSnapshot(A, 's1')).toBeNull();
    expect(await getSnapshot(A, 's4')).not.toBeNull();
    expect(await getSnapshot(B, 's4')).toBeNull();
  });
});

describe('drafts', () => {
  it('cancel removes the draft and its draft photos, not a waiting item’s photo', async () => {
    await putBlob(A, 'd1', photo());
    await putBlob(A, 'shared', photo());
    await saveOutboxItem({ id: 'w', owner: A, org: null, item: { receiptBlobKey: 'shared' }, capturedAt: 1 });
    await putDraft({ owner: A, flow: 'fuel', recordId: 'c1', data: { odometerBlobKey: 'd1', receiptBlobKey: 'shared' } });
    expect(await getDraft(A, 'fuel', 'c1')).not.toBeNull();
    expect(await getDraft(B, 'fuel', 'c1')).toBeNull();
    await cancelDraft(A, 'fuel', 'c1');
    expect(await getDraft(A, 'fuel', 'c1')).toBeNull();
    expect(await getBlob(A, 'd1')).toBeNull();
    expect(await getBlob(A, 'shared')).not.toBeNull();
  });

  it('Save makes the waiting item and drops its draft in one step; the photos become the item’s', async () => {
    await putBlob(A, 'odo', photo());
    await putDraft({ owner: A, flow: 'fuel', recordId: 'open', data: { odometerBlobKey: 'odo' } });
    await saveOutboxItem({
      id: 'cap-1',
      owner: A,
      org: null,
      item: { odometerBlobKey: 'odo' },
      capturedAt: 1,
      releaseDraft: { flow: 'fuel', recordId: 'open' },
    });
    expect(await getDraft(A, 'fuel', 'open')).toBeNull();
    expect((await listOutbox(A)).map((r) => r.id)).toEqual(['cap-1']);
    // A late "cancel" of the old draft can't take the waiting item's photo.
    await removeDraftBlobs(A, ['odo']);
    expect(await getBlob(A, 'odo')).not.toBeNull();
  });

  it('if the save fails, the draft is still there (never both gone)', async () => {
    await putDraft({ owner: A, flow: 'fuel', recordId: 'open', data: {} });
    await saveOutboxItem({ id: 'x', owner: B, org: null, item: {}, capturedAt: 1 });
    await expect(
      saveOutboxItem({ id: 'x', owner: A, org: null, item: {}, capturedAt: 1, releaseDraft: { flow: 'fuel', recordId: 'open' } }),
    ).rejects.toThrow();
    expect(await getDraft(A, 'fuel', 'open')).not.toBeNull();
  });

  it('a second Save of the same fill lands on the same item', async () => {
    await saveOutboxItem({ id: 'cap-1', owner: A, org: null, item: { n: 1 }, capturedAt: 1 });
    await saveOutboxItem({ id: 'cap-1', owner: A, org: null, item: { n: 1 }, capturedAt: 1 });
    expect((await listOutbox(A)).length).toBe(1);
  });

  it('a draft older than 7 days is not offered', async () => {
    await putDraft({ owner: A, flow: 'fuel', recordId: 'old', data: {} });
    expect(await getDraft(A, 'fuel', 'old', Date.now() + 8 * 24 * 3600 * 1000)).toBeNull();
  });
});

describe('sign-out split wipe', () => {
  it('keeps waiting + Needs-a-look items and photos locked; wipes copies, drafts, receipts', async () => {
    await saveOutboxItem({ id: 'w1', owner: A, org: null, item: {}, capturedAt: 1, blobs: [{ key: 'wp', blob: photo() }] });
    await saveOutboxItem({ id: 'n1', owner: A, org: null, item: {}, capturedAt: 2 });
    await updateOutboxItem(A, 'n1', () => ({ state: 'needs_look' }));
    await saveOutboxItem({ id: 's1', owner: A, org: null, item: {}, capturedAt: 3 });
    await updateOutboxItem(A, 's1', () => ({ state: 'sent' }));
    await putBlob(A, 'draftPhoto', photo());
    await putDraft({ owner: A, flow: 'fuel', recordId: 'c', data: { odometerBlobKey: 'draftPhoto' } });
    await putSnapshot({ owner: A, org: null, key: 'home', data: { total: 5 }, maxAgeMs: 1000 });
    await saveOutboxItem({ id: 'b1', owner: B, org: null, item: {}, capturedAt: 1 });

    const res = await wipeOwnerForSignOut(A);
    expect(res).toEqual({ keptItems: 2, keptPhotos: 1 });
    expect((await listOutbox(A)).map((r) => r.id)).toEqual(['w1', 'n1']);
    expect(await getBlob(A, 'wp')).not.toBeNull();
    expect(await getBlob(A, 'draftPhoto')).toBeNull();
    expect(await getDraft(A, 'fuel', 'c')).toBeNull();
    expect(await getSnapshot(A, 'home')).toBeNull();
    expect(await getMeta<string[]>('lockedOwners')).toEqual([A]);
    // the other driver's work is untouched and still invisible to A
    expect((await listOutbox(B)).map((r) => r.id)).toEqual(['b1']);
  });

  it('wipes the per-person local keys and camera drafts, keeps the device id', () => {
    const s = new MemoryStorage();
    for (const k of SIGN_OUT_LOCAL_KEYS) s.setItem(k, '1');
    s.setItem('roam:driver:camera-draft:receipt', '1');
    s.setItem('roam:driver:device-id', 'dev');
    wipeLocalKeysForSignOut(s);
    expect(s.length).toBe(1);
    expect(s.getItem('roam:driver:device-id')).toBe('dev');
  });
});

describe('moving the old queue and photos in', () => {
  async function seedLegacyBlobs(entries: Record<string, Blob>) {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(LEGACY_BLOB_DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('blobs');
      req.onsuccess = () => {
        const tx = req.result.transaction('blobs', 'readwrite');
        for (const [k, v] of Object.entries(entries)) tx.objectStore('blobs').put(v, k);
        tx.oncomplete = () => {
          req.result.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });
  }

  it('keeps ids, capture ids and photo keys, then removes the old copies; runs once', async () => {
    const legacy = [
      {
        id: 'old-1',
        type: 'SUBMIT_FUEL_EXPENSE',
        timestamp: 111,
        retryCount: 2,
        lastError: 'No signal',
        payload: { transaction: { id: 'tx', metadata: { captureId: 'cap-1' } }, odometerBlobKey: 'fuel:cap-1:odometer', receiptBlobKey: 'fuel:cap-1:pump' },
      },
      { id: 'old-2', type: 'SUBMIT_TRIP', timestamp: 99, retryCount: 0, payload: { tripData: {}, formData: {} } },
    ];
    localStorage.setItem(LEGACY_QUEUE_KEY, JSON.stringify(legacy));
    await seedLegacyBlobs({ 'fuel:cap-1:odometer': photo(), 'fuel:cap-1:pump': photo(), 'camera-restore:x': photo() });

    const res = await migrateLegacyOffline(A, 'org-1');
    expect(res).toEqual({ migrated: true, items: 2, photos: 3 });

    const rows = await listOutbox<any>(A);
    expect(rows.map((r) => r.id)).toEqual(['old-2', 'old-1']);
    expect(rows[1].item).toEqual(legacy[0]);
    expect(rows[1].org).toBe('org-1');
    expect(rows[1].blobKeys.sort()).toEqual(['fuel:cap-1:odometer', 'fuel:cap-1:pump']);
    expect(await getBlob(A, 'fuel:cap-1:pump')).not.toBeNull();
    expect(localStorage.getItem(LEGACY_QUEUE_KEY)).toBeNull();

    // The waiting item's photos survive a sign-out; the unreferenced camera photo is a draft.
    await wipeOwnerForSignOut(A);
    expect(await getBlob(A, 'fuel:cap-1:odometer')).not.toBeNull();
    expect(await getBlob(A, 'camera-restore:x')).toBeNull();

    // Second run (or another driver) copies nothing again.
    localStorage.setItem(LEGACY_QUEUE_KEY, JSON.stringify(legacy));
    expect(await migrateLegacyOffline(B)).toEqual({ migrated: false, items: 0, photos: 0 });
    expect(await listOutbox(B)).toEqual([]);
    expect(localStorage.getItem(LEGACY_QUEUE_KEY)).toBeNull();
  });

  it('with nothing old on the phone it marks done and creates no old database', async () => {
    expect(await migrateLegacyOffline(A)).toEqual({ migrated: true, items: 0, photos: 0 });
    const names = (await indexedDB.databases()).map((d) => d.name);
    expect(names).not.toContain(LEGACY_BLOB_DB);
  });
});
