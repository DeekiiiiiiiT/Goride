/**
 * Photos on the phone, now in the `blobs` store of `roam_driver_offline_v1` (P0.1), locked to
 * the signed-in driver. A photo that belongs to a waiting item is never removed here; it goes
 * only when the server confirms the item (offlineStorage.finish).
 */
import { getBlob, putBlob, removeDraftBlobs } from './offline/driverOfflineDb';
import { getOfflineOwner } from './offline/offlineOwner';

export { PhotoStorageFullError, PHOTO_STORAGE_FULL_MESSAGE } from './offline/driverOfflineDb';

export const offlineBlobStore = {
  /** Throws PhotoStorageFullError past 60 photos / 24 MB for this driver. */
  async put(key: string, blob: Blob): Promise<void> {
    await putBlob(getOfflineOwner(), key, blob, 'draft');
  },

  async get(key: string): Promise<Blob | null> {
    return getBlob(getOfflineOwner(), key);
  },

  async remove(key: string): Promise<void> {
    await removeDraftBlobs(getOfflineOwner(), [key]);
  },

  async removeMany(keys: (string | undefined)[]): Promise<void> {
    const valid = keys.filter((k): k is string => Boolean(k));
    if (!valid.length) return;
    await removeDraftBlobs(getOfflineOwner(), valid).catch(() => undefined);
  },
};
