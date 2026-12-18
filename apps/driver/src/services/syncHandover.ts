/**
 * Driver offline P1.2 — sending a Vehicle Handover or a kit check saved on this phone.
 *
 * Hand-over: the odometer photo goes to its fixed key (the check-in id), then one request with the
 * item key = the check-in id, the captured car and time, and the kit answer. If the number wasn't
 * read while online, the phone reads it now (it has signal); if that fails the hand-over still
 * goes with "number to follow" and Fleet types it from the photo. The driver never types it.
 */
import type { OfflineAction, SubmitHandoverPayload } from '../types/offline';
import { PhotoMissingError } from './offline/outboxRules';

export type SendOutcome = 'sent' | 'review';

export interface QueuedReply {
  acceptedForReview?: boolean;
}

export interface HandoverSendDeps {
  getBlob(key: string): Promise<Blob | null | undefined>;
  upload(file: File, captureId: string): Promise<string>;
  /** Best effort; null when the photo can't be read. */
  readOdometer(file: File): Promise<number | null>;
  postCheckIn(body: Record<string, unknown>, itemKey: string): Promise<QueuedReply>;
}

export function handoverBody(p: SubmitHandoverPayload, photoUrl: string, readNow: number | null): Record<string, unknown> {
  const confirmed = Number(p.odometer);
  const hasConfirmed = Number.isFinite(confirmed) && confirmed > 0;
  const base: Record<string, unknown> = {
    id: p.checkInId,
    driverId: p.driverId,
    vehicleId: p.vehicleId,
    capturedAt: p.capturedAt,
    timestamp: p.capturedAt,
    weekStart: p.weekStart,
    photoUrl,
    source: 'Vehicle Handover',
    ...(p.kit
      ? { kit: { clientKey: p.kit.clientKey, allPresent: p.kit.allPresent, missingItemIds: p.kit.missingItemIds, note: p.kit.note } }
      : {}),
  };
  if (hasConfirmed) {
    const review = p.reviewStatus || 'pending_review';
    return {
      ...base,
      odometer: confirmed,
      aiReading: p.aiReading ?? null,
      method: p.method || 'manual_override',
      reviewStatus: review,
      verified: review === 'auto_approved',
      isVerified: review === 'auto_approved',
      ...(p.method === 'manual_override' ? { manualReadingReason: p.manualReadingReason || 'Saved on the phone with no signal' } : {}),
    };
  }
  if (readNow != null && readNow > 0) {
    // Read by the photo reader, not confirmed by the driver: Fleet still reviews it.
    return { ...base, odometer: readNow, aiReading: readNow, method: 'ai_verified', reviewStatus: 'pending_review', verified: false, isVerified: false };
  }
  return { ...base, odometer: null, odometerPending: true, method: 'photo_pending', reviewStatus: 'pending_review', verified: false, isVerified: false };
}

export async function sendHandover(
  action: Extract<OfflineAction, { type: 'SUBMIT_HANDOVER' }>,
  itemKey: string,
  deps: HandoverSendDeps,
): Promise<SendOutcome> {
  const p = action.payload;
  const blob = await deps.getBlob(p.odometerBlobKey);
  if (!blob) throw new PhotoMissingError();
  const file = new File([blob], `handover-${p.checkInId}.jpg`, { type: blob.type || 'image/jpeg' });
  const url = await deps.upload(file, p.checkInId);
  if (!url) throw new Error('The photo did not upload. It stays on this phone and tries again.');
  let readNow: number | null = null;
  const confirmed = Number(p.odometer);
  if (!(Number.isFinite(confirmed) && confirmed > 0)) {
    try {
      readNow = await deps.readOdometer(file);
    } catch {
      readNow = null;
    }
  }
  // The check-in id is the item key, so a re-send lands on the same hand-over.
  const reply = await deps.postCheckIn({ ...handoverBody(p, url, readNow), id: itemKey }, itemKey);
  return reply.acceptedForReview === true ? 'review' : 'sent';
}

export interface KitSendDeps {
  postKitCheck(body: Record<string, unknown>, itemKey: string): Promise<QueuedReply>;
}

export async function sendKitCheck(
  action: Extract<OfflineAction, { type: 'SUBMIT_KIT_CHECK' }>,
  itemKey: string,
  deps: KitSendDeps,
): Promise<SendOutcome> {
  const p = action.payload;
  try {
    const reply = await deps.postKitCheck(
      {
        vehicleId: p.vehicleId,
        allPresent: p.allPresent,
        missingItemIds: p.allPresent ? [] : p.missingItemIds,
        note: p.note,
        checkedAt: p.capturedAt,
      },
      itemKey,
    );
    return reply.acceptedForReview === true ? 'review' : 'sent';
  } catch (e) {
    // The car's kit list was removed after the check was saved: nothing left to record against.
    if ((e as { code?: string })?.code === 'NO_KIT') return 'sent';
    throw e;
  }
}
