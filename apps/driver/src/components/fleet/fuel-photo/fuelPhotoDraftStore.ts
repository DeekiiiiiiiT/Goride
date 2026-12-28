/**
 * FO-01 / driver offline P0.5: the open fill lives on the phone from the first photo, so a screen
 * kill, app close or flat battery loses nothing. Details and photos are in the driver's own phone
 * store (`roam_driver_offline_v1`, drafts + blobs), locked to the signed-in driver; another driver
 * on this phone never sees it.
 *
 * Cancel (before Save) is the only way a draft is thrown away. Save moves it onto the waiting list
 * in one step (offlineStorage.addToQueue with `releaseDraft: FUEL_DRAFT_REF`).
 */
import { offlineBlobStore } from '../../../services/offlineBlobStore';
import { cancelDraft, getDraft, putDraft } from '../../../services/offline/driverOfflineDb';
import { getOfflineOwner } from '../../../services/offline/offlineOwner';
import { CAMERA_DRAFT_TTL_MS } from '../../../utils/nativePhotoCapture';
import { odometerBlobKey, pumpBlobKey, type FuelPhotoDraft } from './fuelPhotoFill';

/** One open fill per driver. */
export const FUEL_DRAFT_REF = { flow: 'fuel', recordId: 'open' } as const;

/** Before P0.5 the draft details sat in shared browser storage; moved once, then removed. */
const OLD_DRAFT_KEY = 'roam:driver:fuel-photo-draft';

function photoKeys(d: FuelPhotoDraft): string[] {
  return [
    ...(d.hasOdometerPhoto ? [odometerBlobKey(d.captureId)] : []),
    ...(d.hasPumpPhoto ? [pumpBlobKey(d.captureId)] : []),
  ];
}

/** Writes go one after another, so an older copy never lands after a newer one. */
let writes: Promise<unknown> = Promise.resolve();

function queueWrite(fn: () => Promise<unknown>): Promise<void> {
  const next = writes.then(fn, fn);
  writes = next.catch(() => undefined);
  return next.then(() => undefined);
}

/** Wait for every pending draft write (before Save or Cancel). */
export function flushFuelPhotoDraft(): Promise<void> {
  return writes.then(() => undefined);
}

function readOldDraft(): FuelPhotoDraft | null {
  try {
    const raw = localStorage.getItem(OLD_DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as FuelPhotoDraft;
    return d?.captureId ? d : null;
  } catch {
    return null;
  }
}

function removeOldDraft(): void {
  try {
    localStorage.removeItem(OLD_DRAFT_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * The draft to offer again (screen 11), or null. Nothing to finish until the first photo exists
 * (a location alone is not a fill), except when Android closed the app during that first photo: the
 * photo still to come belongs to it. Older than 7 days = not offered (driverOfflineDb).
 */
export async function loadFuelPhotoDraft(): Promise<FuelPhotoDraft | null> {
  const owner = getOfflineOwner();
  if (!owner) return null;
  try {
    let rec = await getDraft<FuelPhotoDraft>(owner, FUEL_DRAFT_REF.flow, FUEL_DRAFT_REF.recordId);
    if (!rec) {
      const old = readOldDraft();
      if (old) {
        // The old draft's photos were already moved into this driver's store by P0.1.
        await putDraft({ owner, ...FUEL_DRAFT_REF, data: old, blobKeys: photoKeys(old) });
        rec = await getDraft<FuelPhotoDraft>(owner, FUEL_DRAFT_REF.flow, FUEL_DRAFT_REF.recordId);
      }
    }
    removeOldDraft();
    const d = rec?.data;
    const photoComing = !!d?.camera && Date.now() - d.camera.opened < CAMERA_DRAFT_TTL_MS;
    return d?.captureId && (d.hasOdometerPhoto || photoComing) ? d : null;
  } catch {
    return null;
  }
}

/** Change the draft: the new copy is returned at once and kept on the phone in the background. */
export function saveFuelPhotoDraft(d: FuelPhotoDraft): FuelPhotoDraft {
  const next = { ...d, savedAt: Date.now() };
  const owner = getOfflineOwner();
  if (owner) {
    void queueWrite(() => putDraft({ owner, ...FUEL_DRAFT_REF, data: next, blobKeys: photoKeys(next) })).catch(() => {
      /* storage full — the photos are still in the file database */
    });
  }
  return next;
}

export async function putDraftPhoto(captureId: string, kind: 'odometer' | 'pump', file: Blob): Promise<void> {
  await offlineBlobStore.put(kind === 'odometer' ? odometerBlobKey(captureId) : pumpBlobKey(captureId), file);
}

export async function getDraftPhoto(captureId: string, kind: 'odometer' | 'pump'): Promise<Blob | null> {
  try {
    return await offlineBlobStore.get(kind === 'odometer' ? odometerBlobKey(captureId) : pumpBlobKey(captureId));
  } catch {
    return null;
  }
}

/** Cancel before Save: nothing was logged, so the draft and its photos go. */
export async function cancelFuelPhotoDraft(captureId: string): Promise<void> {
  await flushFuelPhotoDraft();
  const owner = getOfflineOwner();
  removeOldDraft();
  if (owner) await cancelDraft(owner, FUEL_DRAFT_REF.flow, FUEL_DRAFT_REF.recordId).catch(() => undefined);
  // A photo stored before its draft was written is not listed on the draft yet.
  await offlineBlobStore.removeMany([odometerBlobKey(captureId), pumpBlobKey(captureId)]);
}
