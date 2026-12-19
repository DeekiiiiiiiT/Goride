/**
 * Driver offline P1.5 (plan 5.7): the paper being scanned lives on the phone from the first photo, so an
 * app kill or flat battery loses nothing. Pages, mileage photo, note and "who paid" are kept in the
 * driver's own phone store (drafts + blobs), locked to the signed-in driver.
 *
 * Cancel (before Send) is the only way a draft is thrown away. Send moves it onto the waiting list in
 * one step (addToQueue with `releaseDraft`). One open paper per driver, and one per work-order paper.
 */
import { offlineBlobStore } from '../../../services/offlineBlobStore';
import { cancelDraft, getDraft, putDraft } from '../../../services/offline/driverOfflineDb';
import { getOfflineOwner } from '../../../services/offline/offlineOwner';
import type { PaidAnswer, PaidMethod } from './servicePapersModel';

export interface ServicePaperDraft {
  captureId: string;
  /** When the scan started: the paper's captured time. */
  openedAt: string;
  /** Page photo keys, in page order. */
  pageKeys: string[];
  mileageKey: string | null;
  note: string;
  answer: PaidAnswer;
  amountText: string;
  method: PaidMethod;
  woPaid: null | 'same' | 'different';
  woMethod: PaidMethod | null;
  askedWhoPaid: boolean;
}

export function paperDraftRef(workOrder?: { id: string; role: 'quote' | 'final' } | null) {
  return { flow: 'service-paper', recordId: workOrder ? `wo-${workOrder.id}-${workOrder.role}` : 'open' } as const;
}

/** One photo = one key, fixed for the life of the draft (Retake writes a new key). */
export function paperPhotoKey(captureId: string, shotKey: string): string {
  return `service-paper-${captureId}-${shotKey}`;
}

function photoKeys(d: ServicePaperDraft): string[] {
  return [...d.pageKeys, ...(d.mileageKey ? [d.mileageKey] : [])].map((k) => paperPhotoKey(d.captureId, k));
}

/** Writes go one after another, so an older copy never lands after a newer one. */
let writes: Promise<unknown> = Promise.resolve();
function queueWrite(fn: () => Promise<unknown>): Promise<void> {
  const next = writes.then(fn, fn);
  writes = next.catch(() => undefined);
  return next.then(() => undefined);
}

export function flushPaperDraft(): Promise<void> {
  return writes.then(() => undefined);
}

/** The draft to carry on with, or null. Nothing to keep until the first photo exists. */
export async function loadPaperDraft(ref: { flow: string; recordId: string }): Promise<ServicePaperDraft | null> {
  const owner = getOfflineOwner();
  if (!owner) return null;
  try {
    const rec = await getDraft<ServicePaperDraft>(owner, ref.flow, ref.recordId);
    const d = rec?.data;
    return d?.captureId && (d.pageKeys.length > 0 || d.mileageKey) ? d : null;
  } catch {
    return null;
  }
}

export function savePaperDraft(ref: { flow: string; recordId: string }, d: ServicePaperDraft): void {
  const owner = getOfflineOwner();
  if (!owner) return;
  void queueWrite(() => putDraft({ owner, ...ref, data: d, blobKeys: photoKeys(d) })).catch(() => {
    /* storage full: the photos are still in the phone store */
  });
}

export async function putPaperPhoto(captureId: string, shotKey: string, file: Blob): Promise<void> {
  await offlineBlobStore.put(paperPhotoKey(captureId, shotKey), file);
}

export async function getPaperPhoto(captureId: string, shotKey: string): Promise<Blob | null> {
  try {
    return await offlineBlobStore.get(paperPhotoKey(captureId, shotKey));
  } catch {
    return null;
  }
}

/** A page removed (or retaken) before Send: its old photo goes. */
export async function dropPaperPhoto(captureId: string, shotKey: string): Promise<void> {
  await offlineBlobStore.remove(paperPhotoKey(captureId, shotKey)).catch(() => undefined);
}

/** Cancel before Send: nothing was sent, so the draft and its photos go. */
export async function cancelPaperDraft(ref: { flow: string; recordId: string }, captureId: string, shotKeys: string[]): Promise<void> {
  await flushPaperDraft();
  const owner = getOfflineOwner();
  if (owner) await cancelDraft(owner, ref.flow, ref.recordId).catch(() => undefined);
  // A photo stored before its draft was written is not listed on the draft yet.
  await offlineBlobStore.removeMany(shotKeys.map((k) => paperPhotoKey(captureId, k)));
}
