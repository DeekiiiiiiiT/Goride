/**
 * Driver offline P1.4 (plan 5.6): reports saved on the phone. Each send uploads its photo under a
 * fixed key (a re-send replaces it, never a second copy) and posts with the item key, so the
 * server makes the report / update once. A photo that should be there but is gone → Needs a look.
 */
import type { OfflineAction } from '../types/offline';
import { PhotoMissingError } from './offline/outboxRules';
import type { SendOutcome } from './syncHandover';

export interface QueuedReply {
  acceptedForReview?: boolean;
}

export interface ReportSendDeps {
  getBlob(key: string): Promise<Blob | null | undefined>;
  upload(file: File, captureId: string): Promise<string>;
  postServiceReport(body: Record<string, unknown>, itemKey: string): Promise<QueuedReply>;
  postKitReport(body: Record<string, unknown>, itemKey: string): Promise<QueuedReply>;
  postReportUpdate(reportId: string, body: Record<string, unknown>, itemKey: string): Promise<QueuedReply>;
}

async function photoUrl(blobKey: string | undefined, itemKey: string, deps: ReportSendDeps): Promise<string | null> {
  if (!blobKey) return null;
  const blob = await deps.getBlob(blobKey);
  if (!blob) throw new PhotoMissingError();
  const file = new File([blob], `report-${itemKey}.jpg`, { type: blob.type || 'image/jpeg' });
  const url = await deps.upload(file, itemKey);
  if (!url) throw new Error('The photo did not upload. It stays on this phone and tries again.');
  return url;
}

const outcome = (r: QueuedReply): SendOutcome => (r.acceptedForReview === true ? 'review' : 'sent');

export async function sendServiceReport(
  action: Extract<OfflineAction, { type: 'SUBMIT_SERVICE_REPORT' }>,
  itemKey: string,
  deps: ReportSendDeps,
): Promise<SendOutcome> {
  const p = action.payload;
  const url = await photoUrl(p.photoBlobKey, itemKey, deps);
  const reply = await deps.postServiceReport(
    {
      vehicleId: p.vehicleId ?? undefined,
      type: p.category,
      category: p.category,
      priority: p.priority,
      description: p.description,
      photoUrl: url ?? undefined,
      odometer: p.odometer ?? undefined,
      capturedAt: p.capturedAt,
    },
    itemKey,
  );
  return outcome(reply);
}

export async function sendKitReport(
  action: Extract<OfflineAction, { type: 'SUBMIT_KIT_REPORT' }>,
  itemKey: string,
  deps: ReportSendDeps,
): Promise<SendOutcome> {
  const p = action.payload;
  const url = await photoUrl(p.photoBlobKey, itemKey, deps);
  const reply = await deps.postKitReport(
    {
      itemNames: p.itemLabel && p.itemLabel !== 'Kit item' ? [p.itemLabel] : undefined,
      issueType: p.issueType,
      notes: p.notes?.trim() || undefined,
      vehicleId: p.vehicleId ?? undefined,
      photoUrls: url ? [url] : [],
      capturedAt: p.capturedAt,
    },
    itemKey,
  );
  return outcome(reply);
}

/**
 * An update. `reportId` is the server report id, or the item id of a report saved on this phone
 * (that report's client key) — the update waits for it and the server finds it by that key.
 */
export async function sendReportUpdate(
  action: Extract<OfflineAction, { type: 'SUBMIT_DRIVER_REPORT_UPDATE' }>,
  itemKey: string,
  deps: ReportSendDeps,
): Promise<SendOutcome> {
  const p = action.payload;
  const url = await photoUrl(p.photoBlobKey, itemKey, deps);
  const reply = await deps.postReportUpdate(
    p.reportId,
    {
      kind: p.kind,
      note: p.note,
      photoPaths: url ? [url] : [],
      vehicleId: p.vehicleId ?? undefined,
      capturedAt: p.capturedAt || new Date(action.timestamp).toISOString(),
    },
    itemKey,
  );
  return outcome(reply);
}
