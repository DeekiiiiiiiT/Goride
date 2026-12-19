import type { OfflineAction } from '../types/offline';
import { offlineBlobStore } from './offlineBlobStore';
import { PhotoMissingError } from './offline/outboxRules';

export type TollSyncError = Error & {
  status?: number;
  code?: string;
  permanent?: boolean;
};

export function tollSyncPermanentMessage(code?: string, fallback?: string): string {
  switch (code) {
    case 'MISSING_RECEIPT_PHONE':
      return 'The photo is missing from this phone. Take it again.';
    case 'NO_VEHICLE':
      return "This toll couldn't be sent: no vehicle is assigned to you. Ask your fleet manager.";
    case 'DRIVER_NOT_FOUND':
      return "This toll couldn't be sent: your driver profile wasn't found. Ask your fleet manager.";
    case 'TOLLS_V2_OFF':
      return "This toll couldn't be sent: your fleet isn't taking toll receipts right now. It stays on this phone. Ask your fleet manager.";
    case 'RECEIPT_REQUIRED':
      return "This toll couldn't be sent: the receipt photo didn't upload. It stays on this phone and tries again.";
    default:
      return fallback || "This toll couldn't be sent. It stays on this phone. Ask your fleet manager.";
  }
}

export function isPermanentTollSyncError(e: unknown): boolean {
  const err = e as TollSyncError;
  if (err?.permanent === true) return true;
  const code = String(err?.code || '');
  if (code === 'MISSING_RECEIPT_PHONE') return true;
  if (['RECEIPT_REQUIRED', 'NO_VEHICLE', 'DRIVER_NOT_FOUND', 'TOLLS_V2_OFF'].includes(code)) return true;
  if (err?.status === 400) return true;
  return false;
}

function makePermanentError(message: string, code: string): TollSyncError {
  const err = new Error(message) as TollSyncError;
  err.code = code;
  err.permanent = true;
  return err;
}

export type SyncCashTollDeps = {
  uploadReceipt: (file: File, sourceId: string) => Promise<string>;
  submitDriverCash: (
    body: Record<string, unknown>,
  ) => Promise<
    | { ok: true; review?: boolean }
    | { ok: false; status: number; code?: string }
  >;
  removeBlob: (key?: string) => Promise<void>;
};

export async function syncCashToll(
  action: Extract<OfflineAction, { type: 'SUBMIT_CASH_TOLL' }>,
  deps: SyncCashTollDeps,
): Promise<'done' | 'review' | 'retry'> {
  const { payload } = action;
  const submissionId = action.id;

  // A lost photo is one of the two driver-fix cases (Needs a look → take it again); never deleted.
  const blobKey = payload.receiptBlobKey?.trim();
  if (!blobKey) throw new PhotoMissingError();
  const blob = await offlineBlobStore.get(blobKey);
  if (!blob) throw new PhotoMissingError();

  const file = new File(
    [blob],
    payload.receiptFileName || 'toll-receipt.jpg',
    { type: payload.receiptMimeType || blob.type || 'image/jpeg' },
  );
  const receiptUrl = (await deps.uploadReceipt(file, submissionId)).trim();
  if (!receiptUrl) {
    throw makePermanentError(tollSyncPermanentMessage('RECEIPT_REQUIRED'), 'RECEIPT_REQUIRED');
  }

  const result = await deps.submitDriverCash({
    submission_id: submissionId,
    receipt_url: receiptUrl,
    receipt_number: payload.receiptNumber,
    occurred_at: payload.occurredAt,
    amount_minor: payload.amountMinor,
    plaza_name: payload.plazaName,
    lane: payload.lane,
    collector: payload.collector,
    vehicle_class: payload.vehicleClass,
    ...(payload.vehicleId ? { vehicle_id: payload.vehicleId } : {}),
    ...(payload.capturedAt ? { captured_at: payload.capturedAt } : {}),
  });

  if (result.ok) {
    await deps.removeBlob(payload.receiptBlobKey);
    return result.review ? 'review' : 'done';
  }

  // The fleet is not on the new toll system: say so plainly. The receipt is never sent anywhere else (the old
  // toll system is gone) and stays on the phone.
  if (result.status === 409 && result.code === 'TOLLS_V2_OFF') {
    throw makePermanentError(tollSyncPermanentMessage('TOLLS_V2_OFF'), 'TOLLS_V2_OFF');
  }

  if (result.status === 400) {
    const code = result.code || 'BAD_REQUEST';
    throw Object.assign(new Error(tollSyncPermanentMessage(code)), {
      status: 400,
      code,
      permanent: true,
    }) as TollSyncError;
  }

  return 'retry';
}
