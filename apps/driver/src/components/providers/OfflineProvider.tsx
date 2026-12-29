import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import { offlineStorage } from '../../services/offlineStorage';
import { offlineBlobStore } from '../../services/offlineBlobStore';
import { setOfflineOwner } from '../../services/offline/offlineOwner';
import { migrateLegacyOffline } from '../../services/offline/legacyMigration';
import { requestPersistentStorage } from '../../services/offline/driverOfflineDb';
import { OfflineAction } from '../../types/offline';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../services/api';
import { supabase } from '../../utils/supabase/client';
import { driverInventoryApi } from '../../services/driverInventoryApi';
import { uploadEvidenceFile } from '../../services/uploadEvidence';
import { sendHandover, sendKitCheck } from '../../services/syncHandover';
import { photoKindOf } from '../../services/servicePapersApi';
import { sendServicePaper, sendServicePaperPage, type PaperSendDeps } from '../../services/syncServicePapers';
import { createManualTrip } from '../../utils/tripFactory';
import { mapMatchService } from '../../services/mapMatchService';
import { hasRoadGaps, settleRoadGaps } from '../../services/tripRoadDistance';
import { calculatePathDistance } from '../../utils/locationService';
import { toast } from 'sonner';
import { CLOSED_WEEK_TRIP_MESSAGE, isClosedWeekSaveError } from '../../utils/closedWeekTrip';
import {
  isPermanentTollSyncError,
  syncCashToll,
  tollSyncPermanentMessage,
  type TollSyncError,
} from '../../services/syncCashToll';
import {
  classifySendFailure,
  isFleetCheckReply,
  failedTryTiming,
  itemsToSend,
  PhotoMissingError,
  sendKeyFor,
} from '../../services/offline/outboxRules';
import { unsavedTripIds } from '../../services/offline/tripLink';
import { sendKitReport, sendReportUpdate, sendServiceReport, type ReportSendDeps } from '../../services/syncReports';
import { signalMonitor } from '../../services/offline/signal';
import { outboxSendingEnded, outboxSendingStarted } from '../../services/offline/actionGate';
import {
  buildOutboxReport,
  OUTBOX_MAX_DELAY_MS,
  OUTBOX_RETRY_DELAYS_MS,
  OUTBOX_SEND_TIMEOUT_MS,
  OUTBOX_TICK_MS,
  plainSendError,
  withTimeout,
} from '@roam/fuel-core/phoneOutbox';

interface OfflineContextType {
  isOnline: boolean;
  queue: OfflineAction[];
  /** Resolves only after the item is stored on the phone. */
  addToQueue: (action: Omit<OfflineAction, 'id' | 'timestamp' | 'retryCount'>, opts?: AddToQueueOptions) => Promise<OfflineAction>;
  refreshQueue: () => void;
  /** Send what is due; `true` = the driver tapped "Send now". Nothing here deletes an item (FO-18). */
  processQueue: (forceRetry?: boolean) => Promise<void>;
  syncStatus: 'IDLE' | 'SYNCING' | 'ERROR';
  setSyncStatus: (status: 'IDLE' | 'SYNCING' | 'ERROR') => void;
  /** Tell Fleet now how many items wait on this phone (counts only, never content). Sign-out uses it. */
  reportOutboxNow?: () => Promise<void>;
  /** P0.4: the one list — waiting, Needs a look, and Sent rows from the last 24 hours. */
  items?: OfflineAction[];
  /** The item being sent right now ("Sending…"). */
  sendingId?: string | null;
  /** Needs a look — photo missing: take it again (same key, same item). */
  retakePhoto?: (id: string, blobKey: string, file: Blob) => Promise<void>;
  /** Needs a look — changed after first send: save the same job as a new item with a new key. */
  saveAsNewItem?: (id: string) => Promise<void>;
}

/** Exported so tests and screen previews can supply their own waiting list. */
export const OfflineContext = createContext<OfflineContextType | undefined>(undefined);

/**
 * Upload one waiting photo. New-flow fills (captureId) use one fixed file per photo (S4), so a
 * re-send replaces it. A photo that is gone from the phone no longer blocks the fill forever:
 * the fill is sent without it and the server sends it to review (FO-09).
 */
async function uploadQueuedPhoto(
  blobKey: string | undefined,
  fileName: string,
  mimeType: string | undefined,
  meta: Parameters<typeof uploadEvidenceFile>[1] & object,
  captureId: string,
  photoKind: 'odometer' | 'pump' | 'receipt',
): Promise<{ url: string; missing: boolean }> {
  if (!blobKey) return { url: '', missing: false };
  const blob = await offlineBlobStore.get(blobKey);
  if (!blob) return { url: '', missing: true };
  const file = new File([blob], fileName, { type: mimeType || blob.type || 'image/jpeg' });
  const res = await uploadEvidenceFile(file, {
    ...meta,
    ...(captureId ? { captureId, photoKind } : {}),
  });
  return { url: res.url, missing: false };
}

function captureIdOfPayload(record: Record<string, any> | undefined): string {
  const id = record?.metadata?.captureId;
  return typeof id === 'string' ? id : '';
}

function markMissingPhotos(record: Record<string, any>, missing: string[]): void {
  if (!missing.length) return;
  record.metadata = { ...(record.metadata || {}), photoMissingOnPhone: missing };
}

type SendOutcome = 'sent' | 'review';
type AddToQueueOptions = Parameters<typeof offlineStorage.addToQueue>[1];

/**
 * Cash fuel — the first operation on the full P0.4 path (plan 4.4/4.5): one item key on every
 * try, the fill id fixed from that key, a lost photo of a new-flow fill is Needs a look (never
 * sent without it), and the server answer says Sent or "Sent — your fleet will check it".
 */
async function syncFuelExpense(
  action: Extract<OfflineAction, { type: 'SUBMIT_FUEL_EXPENSE' }>,
  itemKey: string,
): Promise<SendOutcome> {
  const { payload } = action;
  const tx = { ...payload.transaction };
  // The fill id never changes between tries (the old code made a new one when it was missing).
  const txId = String(tx.id || itemKey);
  tx.id = txId;
  const captureId = captureIdOfPayload(tx);
  const missing: string[] = [];
  if (captureId) {
    for (const key of [payload.receiptBlobKey, payload.odometerBlobKey]) {
      if (key && !(await offlineBlobStore.get(key))) throw new PhotoMissingError();
    }
  }

  let receiptUrl = tx.receiptUrl || '';
  let odometerProofUrl = tx.metadata?.odometerProofUrl || '';

  const receipt = await uploadQueuedPhoto(
    payload.receiptBlobKey,
    payload.receiptFileName || 'receipt.jpg',
    payload.receiptMimeType,
    { evidenceType: 'fuel_receipt', sourceType: 'transaction', sourceId: txId, retentionClass: 'ephemeral', parentStatus: 'Pending' },
    captureId,
    'pump',
  );
  if (receipt.url) receiptUrl = receipt.url;
  if (receipt.missing) missing.push('pump');

  const odo = await uploadQueuedPhoto(
    payload.odometerBlobKey,
    payload.odometerFileName || 'odometer.jpg',
    payload.odometerMimeType,
    { evidenceType: 'odometer_proof', sourceType: 'transaction', sourceId: txId, retentionClass: 'ephemeral', parentStatus: 'Pending' },
    captureId,
    'odometer',
  );
  if (odo.url) odometerProofUrl = odo.url;
  if (odo.missing) missing.push('odometer');

  if (receiptUrl) tx.receiptUrl = receiptUrl;
  if (odometerProofUrl) {
    tx.metadata = { ...(tx.metadata || {}), odometerProofUrl };
  }
  markMissingPhotos(tx, missing);

  const reply = await api.sendQueuedTransaction(tx, itemKey);
  return isFleetCheckReply(reply) ? 'review' : 'sent';
}

/** A new-flow fill (it has a capture id) whose photo is gone can't be sent: Needs a look. */
async function requirePhotos(captureId: string, keys: Array<string | undefined>): Promise<void> {
  if (!captureId) return;
  for (const key of keys) {
    if (key && !(await offlineBlobStore.get(key))) throw new PhotoMissingError();
  }
}

async function syncCashTollAction(
  action: Extract<OfflineAction, { type: 'SUBMIT_CASH_TOLL' }>,
  itemKey: string,
): Promise<SendOutcome> {
  const outcome = await syncCashToll(action, {
    uploadReceipt: async (file, sourceId) => {
      const uploadRes = await uploadEvidenceFile(file, {
        evidenceType: 'toll_receipt',
        sourceType: 'transaction',
        sourceId,
        retentionClass: 'ephemeral',
        parentStatus: 'Pending',
      });
      return uploadRes.url;
    },
    submitDriverCash: async (body) => {
      try {
        const reply = await api.sendCashToll(body, itemKey);
        return { ok: true as const, review: reply.acceptedForReview === true };
      } catch (e: unknown) {
        const err = e as { status?: number; code?: string; message?: string };
        if (err?.status === 409 && err?.code === 'TOLLS_V2_OFF') {
          return { ok: false as const, status: 409, code: 'TOLLS_V2_OFF' };
        }
        if (err?.status === 400) {
          return { ok: false as const, status: 400, code: err.code };
        }
        throw e;
      }
    },
    removeBlob: async (key) => {
      if (key) await offlineBlobStore.removeMany([key]);
    },
  });
  if (outcome === 'retry') {
    const err = new Error('Toll sync failed — will retry when online') as TollSyncError;
    err.code = 'TOLL_SYNC_RETRY';
    throw err;
  }
  return outcome === 'review' ? 'review' : 'sent';
}

/** A 401 answer: the server refused the sign-in, not the item. */
function isSignInRefused(e: unknown): boolean {
  const err = e as { status?: number; message?: string } | null;
  return err?.status === 401 || /\b401\b|JWT expired|invalid JWT|Unauthorized/i.test(String(err?.message ?? ''));
}

/**
 * P0.5: a Gas Card fill on the key path. The entry id never changes between tries; its photos
 * leave the phone only when the server has confirmed (offlineStorage.finish).
 */
async function syncGasCardAnchor(
  action: Extract<OfflineAction, { type: 'SUBMIT_GAS_CARD_ANCHOR' }>,
  itemKey: string,
): Promise<SendOutcome> {
  const { payload } = action;
  const entry = { ...payload.fuelEntry };
  const entryId = String(entry.id || itemKey);
  entry.id = entryId;
  await requirePhotos(captureIdOfPayload(entry), [payload.odometerBlobKey]);

  const odo = await uploadQueuedPhoto(
    payload.odometerBlobKey,
    payload.odometerFileName || 'odometer.jpg',
    payload.odometerMimeType,
    { evidenceType: 'odometer_proof', sourceType: 'fuel_entry', sourceId: entryId, retentionClass: 'ephemeral', parentStatus: 'Pending' },
    captureIdOfPayload(entry),
    'odometer',
  );
  if (odo.url) {
    entry.odometerImageUrl = odo.url;
    entry.metadata = {
      ...(entry.metadata || {}),
      odometerProofUrl: odo.url,
    };
  }
  markMissingPhotos(entry, odo.missing ? ['odometer'] : []);

  if (!entry.reconciliationStatus) entry.reconciliationStatus = 'Pending';
  const reply = await api.sendQueuedFuelEntry(entry as Record<string, unknown>, itemKey);
  return isFleetCheckReply(reply) ? 'review' : 'sent';
}

/**
 * P0.5: a Gas Card + Cash fill on the key path. Saved with no pump numbers it goes as a pending
 * split; the server reads the pump photo and makes both halves later. That is Sent for the phone.
 */
async function syncSplitFuelFill(
  action: Extract<OfflineAction, { type: 'SUBMIT_SPLIT_FUEL_FILL' }>,
  itemKey: string,
): Promise<SendOutcome> {
  const { payload } = action;
  const cashTx = { ...payload.cashTransaction };
  const cardEntry = { ...payload.cardFuelEntry };
  const txId = String(cashTx.id || itemKey);
  const entryId = String(cardEntry.id || `${txId.slice(0, 24)}card00000000`);
  cashTx.id = txId;
  cardEntry.id = entryId;
  await requirePhotos(captureIdOfPayload(cashTx), [payload.receiptBlobKey, payload.odometerBlobKey]);

  let receiptUrl = cashTx.receiptUrl || '';
  let odometerProofUrl =
    cashTx.metadata?.odometerProofUrl || cardEntry.odometerImageUrl || '';

  const captureId = captureIdOfPayload(cashTx);
  const missing: string[] = [];
  const receipt = await uploadQueuedPhoto(
    payload.receiptBlobKey,
    payload.receiptFileName || 'receipt.jpg',
    payload.receiptMimeType,
    { evidenceType: 'fuel_receipt', sourceType: 'transaction', sourceId: txId, retentionClass: 'ephemeral', parentStatus: 'Pending' },
    captureId,
    'pump',
  );
  if (receipt.url) receiptUrl = receipt.url;
  if (receipt.missing) missing.push('pump');

  const odo = await uploadQueuedPhoto(
    payload.odometerBlobKey,
    payload.odometerFileName || 'odometer.jpg',
    payload.odometerMimeType,
    { evidenceType: 'odometer_proof', sourceType: 'fuel_entry', sourceId: entryId, retentionClass: 'ephemeral', parentStatus: 'Pending' },
    captureId,
    'odometer',
  );
  if (odo.url) odometerProofUrl = odo.url;
  if (odo.missing) missing.push('odometer');
  markMissingPhotos(cashTx, missing);

  if (receiptUrl) cashTx.receiptUrl = receiptUrl;
  if (odometerProofUrl) {
    cashTx.metadata = { ...(cashTx.metadata || {}), odometerProofUrl };
    cardEntry.odometerImageUrl = odometerProofUrl;
    cardEntry.metadata = {
      ...(cardEntry.metadata || {}),
      odometerProofUrl,
    };
  }

  const reply = await api.sendQueuedSplitFill(
    { fillGroupId: payload.fillGroupId, cashTransaction: cashTx, cardFuelEntry: cardEntry },
    itemKey,
  );
  return isFleetCheckReply(reply) ? 'review' : 'sent';
}

const DEVICE_ID_KEY = 'roam:driver:device-id';
/** Re-send an unchanged report at most this often. */
const REPORT_REPEAT_MS = 10 * 60_000;

function phoneDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id || id.length < 8) {
      id = crypto.randomUUID();
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return 'no-storage-device';
  }
}

type SentKind = 'trip' | 'toll' | 'fuel' | 'other';

async function sendOne(
  action: OfflineAction,
  user: NonNullable<ReturnType<typeof useAuth>['user']>,
  itemKey: string,
): Promise<{ kind: SentKind; outcome: SendOutcome }> {
  if (action.type === 'SUBMIT_FUEL_EXPENSE') {
    return { kind: 'fuel', outcome: await syncFuelExpense(action, itemKey) };
  }
  if (action.type === 'SUBMIT_GAS_CARD_ANCHOR') {
    return { kind: 'fuel', outcome: await syncGasCardAnchor(action, itemKey) };
  }
  if (action.type === 'SUBMIT_SPLIT_FUEL_FILL') {
    return { kind: 'fuel', outcome: await syncSplitFuelFill(action, itemKey) };
  }
  if (action.type === 'SUBMIT_CASH_TOLL') {
    return { kind: 'toll', outcome: await syncCashTollAction(action, itemKey) };
  }
  if (action.type === 'SUBMIT_HANDOVER') {
    return {
      kind: 'other',
      outcome: await sendHandover(action, itemKey, {
        getBlob: (key) => offlineBlobStore.get(key),
        upload: async (file, captureId) =>
          // Fixed key (check-in id + odometer): a re-send replaces the photo, never a second copy.
          (await uploadEvidenceFile(file, { evidenceType: 'odometer_proof', sourceType: 'transaction', sourceId: captureId, retentionClass: 'permanent', captureId, photoKind: 'odometer' })).url,
        readOdometer: async (file) => {
          const ctl = new AbortController();
          const t = setTimeout(() => ctl.abort(), 25_000);
          try {
            const res = await api.scanOdometerWithAI(file, ctl.signal);
            const n = Number(res?.data?.reading);
            return Number.isFinite(n) && n > 0 ? n : null;
          } finally {
            clearTimeout(t);
          }
        },
        postCheckIn: (body, key) => api.sendHandover(body, key),
      }),
    };
  }
  if (action.type === 'SUBMIT_SERVICE_REPORT' || action.type === 'SUBMIT_KIT_REPORT' || action.type === 'SUBMIT_DRIVER_REPORT_UPDATE') {
    // P1.4: photo under the item key, then the report / update with that key.
    const deps: ReportSendDeps = {
      getBlob: (key) => offlineBlobStore.get(key),
      upload: async (file, captureId) =>
        (await uploadEvidenceFile(file, {
          evidenceType: 'driver_report_update',
          sourceType: 'driver_report',
          sourceId: captureId,
          retentionClass: 'permanent',
          captureId,
          // One fixed file per item (the server keeps one file per id + kind).
          photoKind: 'receipt',
        })).url,
      postServiceReport: (body, key) => api.sendServiceReport(body, key),
      postKitReport: (body, key) => api.sendKitReport(body, key),
      postReportUpdate: (reportId, body, key) => api.sendKitReportUpdate(reportId, body, key),
    };
    const outcome =
      action.type === 'SUBMIT_SERVICE_REPORT'
        ? await sendServiceReport(action, itemKey, deps)
        : action.type === 'SUBMIT_KIT_REPORT'
          ? await sendKitReport(action, itemKey, deps)
          : await sendReportUpdate(action, itemKey, deps);
    return { kind: 'other', outcome };
  }
  if (action.type === 'SUBMIT_MANUAL_TRIP') {
    // The same id on every try: the server books it once (plan 5.5).
    const { roadGaps: _phoneOnly, ...saved } = action.payload.trip;
    const trip = { ...saved, id: itemKey };
    const reply = await api.sendManualTrip(trip, itemKey);
    return { kind: 'trip', outcome: reply.acceptedForReview === true ? 'review' : 'sent' };
  }
  if (action.type === 'SUBMIT_SERVICE_PAPER' || action.type === 'SUBMIT_SERVICE_PAPER_PAGE') {
    // P1.5: pages under fixed keys, then the paper (capture id) or the added page (its own key).
    const deps: PaperSendDeps = {
      getBlob: (key) => offlineBlobStore.get(key),
      upload: async (file, captureId, page) =>
        (await uploadEvidenceFile(file, {
          evidenceType: 'maintenance_invoice',
          sourceType: 'maintenance_log',
          sourceId: captureId,
          // A bill is a financial record: never on the 14-day evidence clock.
          retentionClass: 'permanent',
          captureId,
          photoKind: photoKindOf(page),
        })).url,
      postPaper: (body) => api.sendServicePaper(body, itemKey),
      postPages: (paperId, body) => api.sendServicePaperPage(paperId, body, itemKey),
    };
    const outcome = action.type === 'SUBMIT_SERVICE_PAPER' ? await sendServicePaper(action, deps) : await sendServicePaperPage(action, deps);
    return { kind: 'other', outcome };
  }
  if (action.type === 'SUBMIT_KIT_CHECK') {
    return { kind: 'other', outcome: await sendKitCheck(action, itemKey, { postKitCheck: (body, key) => api.sendKitCheck(body, key) }) };
  }
  return { kind: await sendOther(action, user), outcome: 'sent' };
}

/** The other types keep their own replay rules until their P1 step moves them onto the key path. */
async function sendOther(action: OfflineAction, user: NonNullable<ReturnType<typeof useAuth>['user']>): Promise<SentKind> {
  if (action.type === 'SUBMIT_TRIP') {
    const { formData, rawRoute } = action.payload;
    // Snap to road when the route is long enough; a failure keeps the raw route.
    if (rawRoute && rawRoute.length > 5) {
      try {
        const matchResult = await mapMatchService.snapToRoad(rawRoute);
        const matchedKm = matchResult ? Number((matchResult.totalDistance / 1000).toFixed(2)) : 0;
        // The matcher only measures up to the first hole in a route: a shorter answer is not the drive.
        if (matchResult && matchedKm >= calculatePathDistance(rawRoute) * 0.9) {
          formData.distance = matchedKm;
          const baseTime = formData.date && formData.time
            ? new Date(`${formData.date}T${formData.time}`).getTime()
            : Date.now();
          formData.route = matchResult.snappedRoute.map((pt: any, idx: number) => ({
            lat: pt.lat,
            lon: pt.lon,
            timestamp: baseTime + (idx * 1000),
            speed: 0,
            heading: 0,
            accuracy: 10,
          }));
        }
      } catch (snapError) {
        console.warn('Snap to road failed, using raw data', snapError);
      }
    }
    const driverName = user.user_metadata?.name || user.email || 'Unknown Driver';
    await api.saveTrips([createManualTrip(formData, user.id, driverName)]);
    return 'trip';
  }
  return 'other';
}

export function OfflineProvider({ children }: { children: React.ReactNode }) {
  const isOnline = useNetworkStatus();
  const { user, session, sendLocked } = useAuth();
  // P0.3 sending lock: only a session the server accepted, for the driver on screen, sends.
  // Saving on the phone never depends on this.
  const canSend = !sendLocked && Boolean(user && session?.user?.id === user.id);
  const canSendRef = useRef(canSend);
  canSendRef.current = canSend;
  const [queue, setQueue] = useState<OfflineAction[]>([]);
  const [items, setItems] = useState<OfflineAction[]>([]);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<'IDLE' | 'SYNCING' | 'ERROR'>('IDLE');

  // Refs so the timer and listeners always see the latest values (FO-07: never stuck "Syncing").
  const runningRef = useRef(false);
  const rerunRef = useRef<boolean | null>(null);
  const isOnlineRef = useRef(isOnline);
  isOnlineRef.current = isOnline;
  const userRef = useRef(user);
  userRef.current = user;
  /** Trips whose road question failed as "no signal" once already. */
  const roadAskedRef = useRef(new Set<string>());
  const lastReportRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });

  const refreshQueue = () => {
    void offlineStorage.getQueue().then(setQueue);
    void offlineStorage.listAll().then(setItems);
  };

  // P0.1: the phone store belongs to the signed-in driver. The first sign-in after this update
  // moves the old waiting list and photos in once. Another driver's items are never shown.
  const [storeReady, setStoreReady] = useState(false);
  useEffect(() => {
    let live = true;
    setStoreReady(false);
    setOfflineOwner(user?.id ?? null);
    if (!user?.id) {
      setQueue([]);
      setItems([]);
      return;
    }
    const owner = user.id;
    void (async () => {
      try {
        await migrateLegacyOffline(owner);
      } catch (e) {
        console.error('Moving the old waiting list failed; it stays where it was', e);
      }
      void requestPersistentStorage();
      if (!live) return;
      setStoreReady(true);
      refreshQueue();
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const addToQueue = async (action: Omit<OfflineAction, 'id' | 'timestamp' | 'retryCount'>, opts?: AddToQueueOptions): Promise<OfflineAction> => {
    const created = await offlineStorage.addToQueue(action, opts);
    refreshQueue();
    return created;
  };

  /** S1: tell Fleet how many items wait here. Changed reports go at once, the same one every 10 min. */
  const reportToFleet = async (force = false) => {
    if (!userRef.current || !isOnlineRef.current || !canSendRef.current) return;
    if (force) lastReportRef.current = { key: '', at: 0 };
    const report = buildOutboxReport(await offlineStorage.getQueue());
    const key = JSON.stringify(report);
    const now = Date.now();
    if (key === lastReportRef.current.key && now - lastReportRef.current.at < REPORT_REPEAT_MS) return;
    const ok = await withTimeout(
      api.reportPhoneOutbox({
        deviceId: phoneDeviceId(),
        appVersion: import.meta.env.VITE_APP_VERSION || null,
        ...report,
      }),
      20_000,
      'Report',
    ).catch(() => false);
    if (ok) lastReportRef.current = { key, at: now };
  };

  /**
   * Send what is due. `forceRetry` = the driver tapped "Send now": the waits are skipped.
   * An item leaves the phone only when the server confirms it (FO-18).
   */
  const processQueue = async (forceRetry = false): Promise<void> => {
    if (forceRetry) void signalMonitor.probeNow();
    const currentUser = userRef.current;
    if (!currentUser || !canSendRef.current) return;
    if (!isOnlineRef.current && !forceRetry) return;
    if (runningRef.current) {
      rerunRef.current = (rerunRef.current ?? false) || forceRetry;
      return;
    }
    runningRef.current = true;
    setSyncStatus('SYNCING');

    let errorCount = 0;
    const sent: Record<SentKind, number> = { trip: 0, toll: 0, fuel: 0, other: 0 };
    let reviewed = 0;
    try {
      const now = Date.now();
      // P0.4: one at a time; a parent before its child, otherwise oldest captured first.
      // Needs a look and held items are never sent automatically, and Send now does not skip them.
      const due = itemsToSend(await offlineStorage.getQueue(), now, forceRetry, unsavedTripIds()).filter(
        (item) => !isClosedWeekSaveError(item.lastError),
      );

      for (const listed of due) {
        let action = listed;
        if (!canSendRef.current) break;
        // The one key: made once before the first try and stored with the item, never made again.
        const itemKey = sendKeyFor(action);
        if (action.type === 'SUBMIT_MANUAL_TRIP' && !action.sendKey && hasRoadGaps(action.payload.trip)) {
          const gappy = action.payload.trip;
          let trip: Record<string, unknown>;
          try {
            trip = await settleRoadGaps(gappy, api.roadKmForGaps);
          } catch (e) {
            // Twice with signal in between: the road service is down, not the signal. Keep the estimate, or
            // this trip would hold back everything behind it.
            const roadServiceDown = isOnlineRef.current && roadAskedRef.current.has(action.id);
            if (plainSendError(e) === 'no signal' && !roadServiceDown) {
              // The trip waits for signal like any other item, and asks again then.
              roadAskedRef.current.add(action.id);
              void signalMonitor.probeNow();
              errorCount++;
              break;
            }
            trip = await settleRoadGaps(gappy, async () => []);
          }
          await offlineStorage.updateBeforeFirstSend(action.id, { trip });
        }
        if (action.sendKey !== itemKey) {
          // As stored at this moment: a fuel fill may have taken more location readings since it was listed.
          const locked = await offlineStorage.lockForSend(action.id, itemKey);
          if (locked) action = { ...action, ...locked };
        }
        setSendingId(action.id);
        try {
          // P1.6: these are the waiting list's own sends, not online-only driver actions.
          outboxSendingStarted();
          let result: Awaited<ReturnType<typeof sendOne>>;
          try {
            result = await withTimeout(sendOne({ ...action, sendKey: itemKey }, currentUser, itemKey), OUTBOX_SEND_TIMEOUT_MS, 'Sending');
          } finally {
            outboxSendingEnded();
          }
          const { kind, outcome } = result;
          // Recorded on the phone before anything is shown.
          await offlineStorage.finish(action.id, outcome);
          if (outcome === 'review') reviewed++;
          else sent[kind]++;
        } catch (e: any) {
          console.error('Sync failed for action', action.id, e);
          const failure = classifySendFailure(e);
          if (failure === 'sign_in' || isSignInRefused(e)) {
            // P0.3: the server did not accept the sign-in. Not the item's fault: no try is
            // counted. Check the sign-in once; a real refusal turns on the sending lock
            // (AuthContext), a fresh token lets the next run send.
            await supabase.auth.refreshSession().catch(() => undefined);
            break;
          }
          if (failure === 'photo_missing' || failure === 'key_reused') {
            // The two phone-fix cases: the item stays (locked to this driver) and is not sent.
            await offlineStorage.markNeedsLook(action.id, failure);
            continue;
          }
          const code = String(e?.code || '');
          const msg = String(e?.message || '');
          const closedWeek = code === 'CLOSED_WEEK' || isClosedWeekSaveError(e);
          const tollPermanent = action.type === 'SUBMIT_CASH_TOLL' && isPermanentTollSyncError(e);
          const permanent =
            tollPermanent ||
            code === 'MODULE_DISABLED' ||
            /MODULE_DISABLED/i.test(msg) ||
            /not enabled for this organization/i.test(msg);
          const tollMsg = tollPermanent
            ? tollSyncPermanentMessage((e as TollSyncError).code, msg)
            : undefined;

          if (!permanent && !closedWeek && plainSendError(e) === 'no signal') {
            // P0.6: no signal is not the item's fault. No try is counted and no wait is set, so it
            // goes as soon as the signal is back; the rest wait too (same signal). Re-check the signal.
            await offlineStorage.updateAction(action.id, { nextAttemptAt: 0, lastTryAt: Date.now(), lastError: 'no signal' });
            void signalMonitor.probeNow();
            errorCount++;
            break;
          }
          const failed = failedTryTiming(action, plainSendError(e), Date.now());
          await offlineStorage.updateAction(action.id, {
            // A refusal the server keeps giving waits an hour between tries; nothing is parked or dropped.
            retryCount: permanent ? Math.max(failed.retryCount, OUTBOX_RETRY_DELAYS_MS.length) : failed.retryCount,
            nextAttemptAt: permanent ? Date.now() + OUTBOX_MAX_DELAY_MS : failed.nextAttemptAt,
            lastTryAt: Date.now(),
            held: closedWeek ? true : undefined,
            lastError: closedWeek ? CLOSED_WEEK_TRIP_MESSAGE : tollMsg || failed.lastError,
          });
          if (closedWeek) {
            toast.error(CLOSED_WEEK_TRIP_MESSAGE);
          } else {
            errorCount++;
            if (forceRetry && tollPermanent) toast.error(tollMsg || msg);
          }
        } finally {
          setSendingId(null);
          refreshQueue();
        }
      }

      const parts: string[] = [];
      if (sent.trip > 0) parts.push(`${sent.trip} trip${sent.trip === 1 ? '' : 's'}`);
      if (sent.toll > 0) parts.push(`${sent.toll} toll${sent.toll === 1 ? '' : 's'}`);
      if (sent.fuel > 0) parts.push(`${sent.fuel} fuel log${sent.fuel === 1 ? '' : 's'}`);
      const total = sent.trip + sent.toll + sent.fuel + sent.other;
      if (total > 0) toast.success(`Sent — ${parts.join(' and ') || `${total} item${total === 1 ? '' : 's'}`}`);
      if (reviewed > 0) toast.success('Sent — your fleet will check it');
      // Phone checklist (18 Dec): no "still on this phone" pop-up at all; the Offline label and the
      // waiting cards already say it, and the owner found the pop-up noisy.
    } finally {
      runningRef.current = false;
      setSyncStatus(errorCount > 0 ? 'ERROR' : 'IDLE');
      refreshQueue();
      void reportToFleet();
      // P1.3: something went, so a toll waiting for that trip may be free now: one more quiet run
      // (it only runs on when it sends something, so it stops by itself).
      const movedOn = sent.trip + sent.toll + sent.fuel + sent.other + reviewed > 0 && errorCount === 0;
      const again = rerunRef.current ?? (movedOn ? false : null);
      rerunRef.current = null;
      if (again !== null) void processQueue(again);
    }
  };

  /** Needs a look — photo missing: the new photo replaces the lost one; the item waits again. */
  const retakePhoto = async (id: string, blobKey: string, file: Blob): Promise<void> => {
    await offlineStorage.retakePhoto(id, blobKey, file);
    refreshQueue();
    void processQueue(false);
  };

  /**
   * Needs a look — changed after first send: the same job becomes a new item with a new key (and
   * a new fill id / photo capture id, so the server does not hand back the first version).
   */
  const saveAsNewItem = async (id: string): Promise<void> => {
    const old = (await offlineStorage.getQueue()).find((i) => i.id === id);
    if (!old || old.needsLook !== 'key_reused') return;
    const newId = crypto.randomUUID();
    const {
      outboxState: _s,
      needsLook: _n,
      sentAt: _t,
      replacedBy: _r,
      lastError: _e,
      lastTryAt: _l,
      nextAttemptAt: _a,
      ...rest
    } = old;
    const next = { ...rest, id: newId, sendKey: newId, retryCount: 0 } as OfflineAction;
    // A new fill id and photo capture id too, so the server doesn't hand back the first version.
    const newCapture = (meta: Record<string, any> | undefined, capture: string) =>
      meta?.captureId ? { ...meta, captureId: capture } : meta;
    if (next.type === 'SUBMIT_FUEL_EXPENSE') {
      const tx: Record<string, any> = { ...next.payload.transaction, id: newId };
      tx.metadata = newCapture(tx.metadata, newId);
      next.payload = { ...next.payload, transaction: tx };
    } else if (next.type === 'SUBMIT_GAS_CARD_ANCHOR') {
      const entry: Record<string, any> = { ...next.payload.fuelEntry, id: newId };
      entry.metadata = newCapture(entry.metadata, newId);
      next.payload = { ...next.payload, fuelEntry: entry };
    } else if (next.type === 'SUBMIT_SPLIT_FUEL_FILL') {
      // The split's group id is its capture id (the server checks they match).
      const cash: Record<string, any> = { ...next.payload.cashTransaction, id: newId };
      cash.metadata = { ...newCapture(cash.metadata, newId), fillGroupId: newId };
      const card: Record<string, any> = { ...next.payload.cardFuelEntry, id: `${newId.slice(0, 24)}card00000000` };
      card.metadata = { ...newCapture(card.metadata, newId), fillGroupId: newId };
      next.payload = { ...next.payload, fillGroupId: newId, cashTransaction: cash, cardFuelEntry: card };
    }
    await offlineStorage.saveAsNew(old, next);
    refreshQueue();
    void processQueue(false);
  };

  // FO-08: try on start, every minute while open, and when the app comes back to the front.
  useEffect(() => {
    if (!user?.id || !storeReady) return;
    void processQueue(false);
    const timer = setInterval(() => void processQueue(false), OUTBOX_TICK_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void processQueue(false);
    };
    document.addEventListener('visibilitychange', onVisible);
    let removeAppListener: (() => void) | undefined;
    void (async () => {
      try {
        const { Capacitor } = await import('@capacitor/core');
        if (!Capacitor.isNativePlatform()) return;
        const { App } = await import('@capacitor/app');
        const handle = await App.addListener('appStateChange', ({ isActive }) => {
          if (isActive) void processQueue(false);
        });
        removeAppListener = () => void handle.remove();
      } catch {
        /* web */
      }
    })();
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      removeAppListener?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, storeReady]);

  // Signal came back, or the same driver signed in again (lock lifted): try at once.
  useEffect(() => {
    if (isOnline && user && storeReady && canSend) void processQueue(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline, canSend]);

  return (
    <OfflineContext.Provider
      value={{
        isOnline,
        queue,
        addToQueue,
        refreshQueue,
        processQueue,
        syncStatus,
        setSyncStatus,
        reportOutboxNow: () => reportToFleet(true),
        items,
        sendingId,
        retakePhoto,
        saveAsNewItem,
      }}
    >
      {children}
    </OfflineContext.Provider>
  );
}

export function useOffline() {
  const context = useContext(OfflineContext);
  if (context === undefined) {
    throw new Error('useOffline must be used within an OfflineProvider');
  }
  return context;
}
