/**
 * Driver offline P1.2 (plan 5.3, J2 step 4): the open Vehicle Handover lives on the phone from the
 * photo on, locked to this driver. App killed or battery dead → reopening continues at the same
 * step with the photo and the kit ticks. Save moves it onto the waiting list in one step.
 */
import { cancelDraft, getDraft, putDraft } from '../../../services/offline/driverOfflineDb';
import { getOfflineOwner } from '../../../services/offline/offlineOwner';
import { offlineBlobStore } from '../../../services/offlineBlobStore';
import type { KitAnswer } from '../../car-kit/KitCheckPanel';

export const HANDOVER_DRAFT_REF = { flow: 'handover', recordId: 'open' } as const;

export interface HandoverDraft {
  checkInId: string;
  kitClientKey: string;
  capturedAt: string;
  vehicleId: string | null;
  step: 'PHOTO_SAVED' | 'KIT_CHECK';
  odometer?: number | null;
  aiReading?: number | null;
  method?: 'ai_verified' | 'manual_override';
  reviewStatus?: 'auto_approved' | 'pending_review';
  manualReadingReason?: string;
  /** Online read failed (vs no signal) — only changes the words. */
  readFailed?: boolean;
  kit: KitAnswer;
}

export const handoverPhotoKey = (checkInId: string) => `handover:${checkInId}:odometer`;

export async function saveHandoverDraft(d: HandoverDraft, photo?: Blob): Promise<void> {
  const owner = getOfflineOwner();
  if (!owner) return;
  if (photo) await offlineBlobStore.put(handoverPhotoKey(d.checkInId), photo);
  await putDraft({ owner, ...HANDOVER_DRAFT_REF, data: d, blobKeys: [handoverPhotoKey(d.checkInId)] });
}

export async function loadHandoverDraft(): Promise<{ draft: HandoverDraft; photo: Blob } | null> {
  const owner = getOfflineOwner();
  if (!owner) return null;
  try {
    const rec = await getDraft<HandoverDraft>(owner, HANDOVER_DRAFT_REF.flow, HANDOVER_DRAFT_REF.recordId);
    const d = rec?.data;
    if (!d?.checkInId) return null;
    const photo = await offlineBlobStore.get(handoverPhotoKey(d.checkInId));
    if (!photo) return null;
    return { draft: d, photo };
  } catch {
    return null;
  }
}

/** "Cancel this hand-over" before Save: the draft and its photo go. */
export async function cancelHandoverDraft(): Promise<void> {
  const owner = getOfflineOwner();
  if (!owner) return;
  await cancelDraft(owner, HANDOVER_DRAFT_REF.flow, HANDOVER_DRAFT_REF.recordId).catch(() => undefined);
}

/** Monday of this week (local), as the server's weekStart. */
export function weekStartOf(d: Date): string {
  const day = d.getDay();
  const monday = new Date(d);
  monday.setDate(d.getDate() - day + (day === 0 ? -6 : 1));
  monday.setHours(0, 0, 0, 0);
  const y = monday.getFullYear();
  const m = String(monday.getMonth() + 1).padStart(2, '0');
  const dd = String(monday.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}
