/**
 * The waiting list, now kept in the phone store `roam_driver_offline_v1` (P0.1), under the
 * signed-in driver's owner key. The old localStorage queue is moved in once by
 * `migrateLegacyOffline`. Nothing here deletes saved work except a server confirmation.
 */
import type { OfflineAction } from '../types/offline';
import {
  finishOutboxItem,
  listOutbox,
  pruneFinishedOutbox,
  pruneOldSnapshots,
  replaceWaitingPhoto,
  saveAsNewOutboxItem,
  saveOutboxItem,
  updateOutboxItem,
  type OutboxRecord,
} from './offline/driverOfflineDb';
import { getOfflineOrg, getOfflineOwner } from './offline/offlineOwner';

type NewAction = Omit<OfflineAction, 'id' | 'timestamp' | 'retryCount'>;

/** The item as the screens see it: the store's state rides on the item (P0.4). */
function withState(r: OutboxRecord<OfflineAction>): OfflineAction {
  return { ...r.item, outboxState: r.state };
}

function requireOwner(): string {
  const owner = getOfflineOwner();
  if (!owner) throw new Error('Sign in to save on this phone');
  return owner;
}

export const offlineStorage = {
  /** This driver's items, oldest captured first. Another driver's items are never returned. */
  getQueue: async (): Promise<OfflineAction[]> => {
    const owner = getOfflineOwner();
    if (!owner) return [];
    try {
      const rows = await listOutbox<OfflineAction>(owner);
      return rows.filter((r) => r.state === 'waiting' || r.state === 'needs_look').map(withState);
    } catch (e) {
      console.error('Error reading offline queue', e);
      return [];
    }
  },

  /** How many of this driver's items are still on the phone (sign-out sheet, 4.10). */
  counts: async (): Promise<{ waiting: number; needsLook: number }> => {
    const owner = getOfflineOwner();
    if (!owner) return { waiting: 0, needsLook: 0 };
    const rows = await listOutbox(owner);
    return {
      waiting: rows.filter((r) => r.state === 'waiting').length,
      needsLook: rows.filter((r) => r.state === 'needs_look').length,
    };
  },

  /**
   * Saves one item. Resolves only after it is committed on the phone. Photos passed in `blobs`
   * are written in the same step as the item.
   *
   * P0.5: `id` = the capture id of a new fuel fill (the item key the server sees), so a second
   * tap on Save lands on the same item instead of making a second one. `releaseDraft` removes the
   * draft in the same step.
   */
  addToQueue: async (
    action: NewAction,
    opts: {
      blobs?: Array<{ key: string; blob: Blob }>;
      id?: string;
      capturedAt?: number;
      releaseDraft?: { flow: string; recordId: string };
      /** P1.3: `local:trip:<id>` — this item waits until that item has gone. */
      dependsOn?: string;
    } = {},
  ): Promise<OfflineAction> => {
    const owner = requireOwner();
    const now = Date.now();
    const newAction = {
      ...action,
      id: opts.id || crypto.randomUUID(),
      timestamp: opts.capturedAt ?? now,
      retryCount: 0,
      ...(opts.dependsOn ? { dependsOn: opts.dependsOn } : {}),
    } as OfflineAction;
    await saveOutboxItem({
      id: newAction.id,
      owner,
      org: getOfflineOrg(),
      item: newAction,
      capturedAt: newAction.timestamp,
      blobs: opts.blobs,
      releaseDraft: opts.releaseDraft,
    });
    return newAction;
  },

  /** Only before a send starts may the item change (station answer); also the retry schedule. */
  updateAction: async (id: string, updates: Partial<OfflineAction>): Promise<void> => {
    const owner = getOfflineOwner();
    if (!owner) return;
    await updateOutboxItem<OfflineAction>(owner, id, (rec) => ({
      item: { ...rec.item, ...updates } as OfflineAction,
    }));
  },

  /** New contents for an item that was never tried. Once it has its send key it never changes. */
  updateBeforeFirstSend: async (id: string, payload: OfflineAction['payload']): Promise<void> => {
    const owner = getOfflineOwner();
    if (!owner) return;
    await updateOutboxItem<OfflineAction>(owner, id, (rec) =>
      rec.item.sendKey || rec.item.lastTryAt ? {} : { item: { ...rec.item, payload } as OfflineAction },
    );
  },

  /** Gives the item its one key and returns it as stored then: what is sent is what every retry sends. */
  lockForSend: async (id: string, sendKey: string): Promise<OfflineAction | null> => {
    const owner = getOfflineOwner();
    if (!owner) return null;
    const rec = await updateOutboxItem<OfflineAction>(owner, id, (r) => ({ item: { ...r.item, sendKey } as OfflineAction }));
    return rec?.item ?? null;
  },

  /** Everything on the list: waiting, Needs a look, and Sent rows from the last 24 hours. */
  listAll: async (): Promise<OfflineAction[]> => {
    const owner = getOfflineOwner();
    if (!owner) return [];
    try {
      await pruneFinishedOutbox(owner, Date.now());
      await pruneOldSnapshots(owner, Date.now()).catch(() => 0);
      return (await listOutbox<OfflineAction>(owner)).map(withState);
    } catch (e) {
      console.error('Error reading the items on this phone', e);
      return [];
    }
  },

  /** Only after the server confirmed it: Sent (or held for Fleet review) for 24 h; photos go now. */
  finish: async (id: string, outcome: 'sent' | 'review', sentAt: number = Date.now()): Promise<void> => {
    const owner = getOfflineOwner();
    if (!owner) return;
    await finishOutboxItem<OfflineAction>(owner, id, outcome, (item) => ({
      ...item,
      sentAt,
      needsLook: undefined,
      nextAttemptAt: undefined,
    }) as OfflineAction);
  },

  /** One of the two phone-fix cases. The item stays, locked to this driver, and is not sent. */
  markNeedsLook: async (id: string, reason: 'photo_missing' | 'key_reused', at: number = Date.now()): Promise<void> => {
    const owner = getOfflineOwner();
    if (!owner) return;
    await updateOutboxItem<OfflineAction>(owner, id, (rec) => ({
      state: 'needs_look',
      item: { ...rec.item, needsLook: reason, lastTryAt: at } as OfflineAction,
    }));
  },

  /** Needs a look — photo missing: the new photo goes under the same key; the item waits again. */
  retakePhoto: async (id: string, blobKey: string, blob: Blob): Promise<void> => {
    const owner = requireOwner();
    await replaceWaitingPhoto<OfflineAction>(owner, id, blobKey, blob, (item) => ({
      ...item,
      needsLook: undefined,
      nextAttemptAt: undefined,
      lastError: undefined,
    }) as OfflineAction);
  },

  /** Needs a look — changed after first send: the same job as a new item with a new key. */
  saveAsNew: async (old: OfflineAction, next: OfflineAction): Promise<void> => {
    const owner = requireOwner();
    await saveAsNewOutboxItem<OfflineAction>(
      owner,
      old.id,
      { id: next.id, item: next, capturedAt: next.timestamp },
      (item) => ({ ...item, replacedBy: next.id, sentAt: Date.now(), needsLook: undefined }) as OfflineAction,
    );
  },

  // No "clear all": nothing a driver saved is deleted on the phone (FO-18).
};

export type { OfflineAction };
