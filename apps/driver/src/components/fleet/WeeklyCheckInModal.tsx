// Driver offline P1.2: the Vehicle Handover saves on the phone (photo + kit) and sends later.
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@roam/ui';
import { Input } from '@roam/ui';
import { Label } from '@roam/ui';
import { Textarea } from '@roam/ui';
import { Camera, CheckCircle, AlertTriangle, ScanLine, Info, RefreshCw, Smartphone, Clock } from 'lucide-react';
import { api } from '../../services/api';
import { motion, AnimatePresence } from 'motion/react';
import {
  captureNativePhoto,
  clearCameraDraft,
  consumeRestoredPhoto,
  registerCaptureHandler,
  saveCameraDraft,
} from '../../utils/nativePhotoCapture';
import { toast } from 'sonner';
import { PHOTO_STORAGE_FULL_MESSAGE, PhotoStorageFullError } from '../../services/offlineBlobStore';
import { Dk5KitStep } from '../car-kit/screens/Dk5KitStep';
import { useCarKitFlow } from '../car-kit/useCarKitFlow';
import { driverInventoryApi } from '../../services/driverInventoryApi';
import { KitCheckPanel, emptyKitAnswer, kitAnswerReady, type KitAnswer } from '../car-kit/KitCheckPanel';
import { loadKitList, saveKitList, type SavedKitItem } from '../../services/offline/handoverSavedCopies';
import {
  cancelHandoverDraft,
  handoverPhotoKey,
  loadHandoverDraft,
  saveHandoverDraft,
  type HandoverDraft,
} from './handover/handoverDraft';
import '../car-kit/car-kit.css';

type CheckInStep =
  | 'CAPTURE'
  | 'ANALYZING'
  | 'CONFIRM_AI'
  | 'MANUAL_ENTRY'
  | 'PHOTO_SAVED'
  | 'KIT_CHECK'
  | 'SUBMITTING'
  | 'SAVED';

function isWeeklyKitCaptureMode() {
  const inventoryE2e = import.meta.env.VITE_INVENTORY_E2E === '1';
  if (!import.meta.env.DEV && !inventoryE2e) return false;
  return new URLSearchParams(window.location.search).get('capture') === 'weekly-kit';
}

/** What the shell puts on the waiting list (one item: photo + kit). */
export interface HandoverSaveInput {
  checkInId: string;
  capturedAt: string;
  photoBlobKey: string;
  photo: Blob;
  odometer: number | null;
  aiReading: number | null;
  method?: 'ai_verified' | 'manual_override';
  reviewStatus?: 'auto_approved' | 'pending_review';
  manualReadingReason?: string;
  kit: { clientKey: string; allPresent: boolean; missingItemIds: string[]; missingLabels: string[]; note: string | null } | null;
}

interface WeeklyCheckInModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Saves on the phone; resolves once the item is on the waiting list. */
  onSave: (input: HandoverSaveInput) => Promise<void>;
  isLoading: boolean;
  isForced?: boolean;
  vehicleId?: string | null;
  vehicleLabel?: string | null;
  isOnline: boolean;
}

/** Plain portal (no Radix Dialog) — Radix overlay caused grey-screen freeze on mobile Safari. */
export function WeeklyCheckInModal({
  isOpen,
  onClose,
  onSave,
  isLoading,
  isForced = false,
  vehicleId = null,
  vehicleLabel = null,
  isOnline,
}: WeeklyCheckInModalProps) {
  const [step, setStep] = useState<CheckInStep>('CAPTURE');
  const [odometer, setOdometer] = useState<string>('');
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [scanResult, setScanResult] = useState<{ reading: number | null; confidence: string } | null>(null);
  const [manualReason, setManualReason] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [draft, setDraft] = useState<HandoverDraft | null>(null);
  const [kitItems, setKitItems] = useState<SavedKitItem[] | null | 'none'>(null);
  const [savedSummary, setSavedSummary] = useState<{ capturedAt: string; kit: HandoverSaveInput['kit'] } | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const scanGenerationRef = useRef(0);
  const [kitBusy, setKitBusy] = useState(false);
  const carKitFlow = useCarKitFlow(vehicleId);
  const captureKit = isWeeklyKitCaptureMode();

  // The kit list: fresh from the server when it answers (and saved), else the saved copy.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const k = carKitFlow.kit;
      if (k && k.vehicleId) {
        void saveKitList(k);
        if (k.state === 'no_kit') return !cancelled && setKitItems('none');
        const items = (k.items || []).filter((i) => i.id).map((i) => ({ id: String(i.id), name: i.name, locationHint: i.locationHint }));
        if (!cancelled) setKitItems(items);
        return;
      }
      if (!vehicleId) return;
      const saved = await loadKitList(vehicleId);
      if (!cancelled && saved) setKitItems(saved.items);
    })();
    return () => {
      cancelled = true;
    };
  }, [carKitFlow.kit, vehicleId]);

  // Opening: continue an unfinished hand-over (app killed / battery) or start fresh.
  useEffect(() => {
    if (!isOpen) return;
    scanAbortRef.current?.abort();
    scanGenerationRef.current += 1;
    setOdometer('');
    setPhoto(null);
    setPhotoPreview(null);
    setRetryCount(0);
    setScanResult(null);
    setManualReason('');
    setErrorMsg(null);
    setKitBusy(false);
    setDraft(null);
    setSavedSummary(null);
    if (captureKit) {
      setStep('KIT_CHECK');
      return;
    }
    setStep('CAPTURE');
    let cancelled = false;
    void loadHandoverDraft().then((found) => {
      if (cancelled || !found) return;
      setDraft(found.draft);
      setPhoto(found.photo);
      setPhotoPreview(URL.createObjectURL(found.photo));
      if (found.draft.odometer) setOdometer(String(found.draft.odometer));
      setStep(found.draft.step);
      toast.message('We kept your hand-over. Carry on where you left off.');
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    return () => {
      scanAbortRef.current?.abort();
      scanGenerationRef.current += 1;
    };
  }, []);

  const abortInFlightScan = () => {
    scanAbortRef.current?.abort();
    scanAbortRef.current = null;
    scanGenerationRef.current += 1;
  };

  /** False only when the phone had no room for the photo (L6): the driver is told and stays on the photo step. */
  const persist = async (next: HandoverDraft, blob?: Blob): Promise<boolean> => {
    if (!blob) setDraft(next);
    try {
      await saveHandoverDraft(next, blob);
    } catch (e) {
      if (e instanceof PhotoStorageFullError) {
        toast.error(PHOTO_STORAGE_FULL_MESSAGE);
        return false;
      }
      console.warn('[handover] draft not saved', e);
    }
    if (blob) setDraft(next);
    return true;
  };

  /** The photo is stored at once, whatever the signal. Offline: no reading spinner. */
  const applyCheckInPhoto = async (file: Blob) => {
    clearCameraDraft('checkin');
    const checkInId = draft?.checkInId || crypto.randomUUID();
    const base: HandoverDraft = {
      checkInId,
      kitClientKey: draft?.kitClientKey || crypto.randomUUID(),
      capturedAt: new Date().toISOString(),
      vehicleId,
      step: 'PHOTO_SAVED',
      kit: draft?.kit || emptyKitAnswer(),
    };
    if (!(await persist(base, file))) return;
    setPhoto(file);
    setPhotoPreview(URL.createObjectURL(file));
    setOdometer('');
    setScanResult(null);
    if (!isOnline) {
      setStep('PHOTO_SAVED');
      return;
    }
    setStep('ANALYZING');
    void analyzePhoto(file, base);
  };

  const openCheckInCamera = async () => {
    saveCameraDraft('checkin', { step });
    const file = await captureNativePhoto('checkin');
    if (file) void applyCheckInPhoto(file);
  };

  useEffect(() => {
    if (!isOpen) return;
    const unsub = registerCaptureHandler('checkin', (file) => {
      toast.message('We saved your draft after the camera closed.');
      void applyCheckInPhoto(file);
    });
    void consumeRestoredPhoto('checkin').then((file) => {
      if (file) {
        toast.message('We saved your draft after the camera closed.');
        void applyCheckInPhoto(file);
      }
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const analyzePhoto = async (file: Blob, base: HandoverDraft) => {
    abortInFlightScan();
    const generation = scanGenerationRef.current;
    const controller = new AbortController();
    scanAbortRef.current = controller;
    setErrorMsg(null);
    try {
      const asFile = file instanceof File ? file : new File([file], 'odometer.jpg', { type: file.type || 'image/jpeg' });
      const res = await api.scanOdometerWithAI(asFile, controller.signal);
      if (generation !== scanGenerationRef.current) return;
      if (res.data && res.data.reading !== null) {
        setScanResult(res.data);
        setOdometer(res.data.reading.toString());
        setStep('CONFIRM_AI');
      } else {
        await readLater(base, true);
      }
    } catch (err: any) {
      if (generation !== scanGenerationRef.current) return;
      if (err?.name === 'AbortError' || controller.signal.aborted) return;
      // No answer (no signal) = read later; only a photo the reader rejected is "couldn't read".
      await readLater(base, typeof err?.status === 'number' && err.status < 500);
    } finally {
      if (scanAbortRef.current === controller) scanAbortRef.current = null;
    }
  };

  /** No number from the photo now: the hand-over still saves; it is read when sent or by Fleet. */
  const readLater = async (base: HandoverDraft, readFailed: boolean) => {
    await persist({ ...base, step: 'PHOTO_SAVED', readFailed, odometer: null, aiReading: null });
    setStep('PHOTO_SAVED');
  };

  const handleCancelAnalyzing = () => {
    abortInFlightScan();
    if (draft) void readLater(draft, false);
    else setStep('CAPTURE');
  };

  const goToKit = async (patch: Partial<HandoverDraft>) => {
    if (!draft) return;
    await persist({ ...draft, ...patch, step: 'KIT_CHECK' });
    setErrorMsg(null);
    setStep('KIT_CHECK');
  };

  const handleConfirmAI = () =>
    void goToKit({ odometer: parseFloat(odometer), aiReading: scanResult?.reading ?? null, method: 'ai_verified', reviewStatus: 'auto_approved' });

  const handleManualSubmit = () => {
    if (!odometer) return;
    void goToKit({
      odometer: parseFloat(odometer),
      aiReading: scanResult?.reading ?? null,
      method: 'manual_override',
      reviewStatus: 'pending_review',
      manualReadingReason: manualReason || 'User manual override',
    });
  };

  const setKitAnswer = (kit: KitAnswer) => {
    if (!draft) return;
    void persist({ ...draft, kit });
  };

  const finish = async (withKit: boolean) => {
    if (!draft || !photo) return;
    const items = Array.isArray(kitItems) ? kitItems : [];
    const kit = withKit && kitAnswerReady(draft.kit)
      ? {
          clientKey: draft.kitClientKey,
          allPresent: draft.kit.choice === 'yes',
          missingItemIds: draft.kit.choice === 'yes' ? [] : draft.kit.missing,
          missingLabels: draft.kit.choice === 'yes' ? [] : draft.kit.missing.map((id) => items.find((i) => i.id === id)?.name || id),
          note: draft.kit.note.trim() || null,
        }
      : null;
    setErrorMsg(null);
    setStep('SUBMITTING');
    try {
      await onSave({
        checkInId: draft.checkInId,
        capturedAt: draft.capturedAt,
        photoBlobKey: handoverPhotoKey(draft.checkInId),
        photo,
        odometer: draft.odometer ?? null,
        aiReading: draft.aiReading ?? null,
        method: draft.method,
        reviewStatus: draft.reviewStatus,
        manualReadingReason: draft.manualReadingReason,
        kit,
      });
      setSavedSummary({ capturedAt: draft.capturedAt, kit });
      setStep('SAVED');
    } catch (err: any) {
      setErrorMsg(typeof err?.message === 'string' && err.message.trim() ? err.message : "Couldn't save on this phone. Try again.");
      setStep('KIT_CHECK');
    }
  };

  const cancelHandover = async () => {
    abortInFlightScan();
    await cancelHandoverDraft();
    setDraft(null);
    setPhoto(null);
    setPhotoPreview(null);
    setStep('CAPTURE');
    if (!isForced) onClose();
  };

  /** Test-only capture mode (done test 14): the old kit step, straight to the server. */
  const captureKitConfirm = async (allPresent: boolean) => {
    setKitBusy(true);
    setErrorMsg(null);
    try {
      await driverInventoryApi.kitCheck({ allPresent, vehicleId }, `kit-check-${crypto.randomUUID()}`);
    } catch (err: any) {
      setErrorMsg(typeof err?.message === 'string' && err.message.trim() ? err.message : 'Could not save kit check. Please try again.');
    } finally {
      setKitBusy(false);
    }
  };

  const savedTime = savedSummary
    ? new Date(savedSummary.capturedAt).toLocaleString('en-GB', {
        timeZone: 'America/Jamaica',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      })
    : '';

  const renderContent = () => (
    <AnimatePresence mode="wait">
      <motion.div
        key={step}
        initial={{ opacity: 0, x: 10 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -10 }}
        transition={{ duration: 0.2 }}
        className="min-h-[300px]"
      >
        {step === 'CAPTURE' && (
          <div className="space-y-4 py-4">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-100 bg-emerald-50/60 p-4 dark:border-emerald-900 dark:bg-emerald-950/30">
              <ScanLine className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-300" />
              <p className="text-sm text-emerald-950 dark:text-emerald-100">
                Confirm you received this vehicle with a clear photo of the odometer. It saves on this phone, even with no signal.
              </p>
            </div>
            <button
              type="button"
              className="w-full space-y-3 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-8 text-center dark:border-slate-600 dark:bg-slate-800/50"
              onClick={() => void openCheckInCamera()}
            >
              <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full border border-slate-100 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900">
                <Camera className="h-10 w-10 text-emerald-600 dark:text-emerald-400" />
              </span>
              <span className="block text-lg font-semibold text-slate-900 dark:text-slate-100">Take Photo</span>
              <span className="block text-sm text-slate-500 dark:text-slate-400">Capture the dashboard with clear mileage</span>
              <span className="mx-auto mt-2 flex min-h-[48px] max-w-xs items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 font-semibold text-white">
                <Camera className="h-4 w-4" /> Open Camera
              </span>
            </button>
            {errorMsg && (
              <div className="flex items-center gap-3 rounded-lg border border-red-100 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                <AlertTriangle className="h-5 w-5 shrink-0" />
                {errorMsg}
              </div>
            )}
            {retryCount > 0 && <p className="text-center text-xs text-slate-400">Attempt {retryCount + 1}/3</p>}
          </div>
        )}

        {step === 'ANALYZING' && (
          <div className="flex flex-col items-center justify-center space-y-6 py-12 text-center">
            {photoPreview && <img src={photoPreview} alt="" className="h-32 w-32 rounded-full object-cover opacity-80" />}
            <div>
              <h3 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Reading the odometer…</h3>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">The photo is already saved on this phone.</p>
            </div>
            <Button variant="ghost" className="min-h-[48px] w-full max-w-xs" onClick={handleCancelAnalyzing}>
              Skip — read it later
            </Button>
          </div>
        )}

        {step === 'PHOTO_SAVED' && (
          <div className="space-y-4 py-4">
            {vehicleLabel ? <p className="text-sm font-medium text-slate-600 dark:text-slate-300">{vehicleLabel}</p> : null}
            <div className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              {photoPreview ? <img src={photoPreview} alt="Odometer photo" className="h-16 w-16 rounded-lg object-cover" /> : null}
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-900 dark:text-slate-100">Odometer photo saved</p>
              </div>
              <button
                type="button"
                onClick={() => void openCheckInCamera()}
                className="flex min-h-[44px] items-center gap-1 rounded-lg px-3 text-sm font-semibold text-emerald-700 dark:text-emerald-300"
              >
                <RefreshCw className="h-4 w-4" aria-hidden /> Retake
              </button>
            </div>
            <div className="flex items-start gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-100" role="status">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <div>
                <p>
                  {draft?.readFailed
                    ? 'Photo saved. We couldn’t read the odometer, so your fleet will read it from the photo.'
                    : 'Photo saved. We’ll read the odometer when you have signal.'}
                </p>
                <p className="mt-1">You don’t need to type a number.</p>
              </div>
            </div>
          </div>
        )}

        {step === 'CONFIRM_AI' && (
          <div className="space-y-6 py-4">
            <div className="aspect-video w-full overflow-hidden rounded-xl bg-slate-900">
              {photoPreview && <img src={photoPreview} className="h-full w-full object-contain" alt="Odometer photo" />}
            </div>
            <div className="flex flex-col items-center gap-3 rounded-xl border border-green-200 bg-green-50 p-6 dark:border-green-900 dark:bg-green-950/30">
              <CheckCircle className="h-8 w-8 text-green-600" />
              <p className="text-sm font-medium uppercase tracking-wide text-green-800 dark:text-green-200">Reading from the photo</p>
              <p className="text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {parseInt(odometer).toLocaleString()} <span className="text-lg font-normal text-slate-500">km</span>
              </p>
            </div>
            <p className="text-center text-sm text-slate-500 dark:text-slate-400">Check it matches the dashboard.</p>
          </div>
        )}

        {step === 'KIT_CHECK' &&
          (captureKit ? (
            <div className="driver-car-kit-stitch py-2">
              {errorMsg && <p className="mb-3 text-sm text-red-700">{errorMsg}</p>}
              <Dk5KitStep
                kit={carKitFlow.kit}
                busy={kitBusy || isLoading}
                onConfirmAll={() => void captureKitConfirm(true)}
                onReportIssue={() => void captureKitConfirm(false)}
                onReportSelected={() => undefined}
              />
            </div>
          ) : (
            <div className="py-2">
              {errorMsg && (
                <div className="mb-3 flex items-center gap-3 rounded-lg border border-red-100 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                  <AlertTriangle className="h-5 w-5 shrink-0" />
                  {errorMsg}
                </div>
              )}
              {kitItems === 'none' ? (
                <p className="py-6 text-center text-sm text-slate-600 dark:text-slate-300">This car has no kit list. You can finish the hand-over.</p>
              ) : (
                <KitCheckPanel
                  items={kitItems}
                  vehicleLabel={vehicleLabel}
                  answer={draft?.kit || emptyKitAnswer()}
                  onChange={setKitAnswer}
                  onRetryLoad={carKitFlow.reload}
                  inHandover
                />
              )}
            </div>
          ))}

        {step === 'MANUAL_ENTRY' && (
          <div className="space-y-6 py-4">
            <div className="grid gap-4">
              <div className="space-y-2">
                <Label htmlFor="manual-odo">Odometer Reading (km)</Label>
                <Input id="manual-odo" type="number" value={odometer} onChange={(e) => setOdometer(e.target.value)} placeholder="e.g. 45200" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="manual-reason">Why is the reading wrong?</Label>
                <Textarea
                  id="manual-reason"
                  value={manualReason}
                  onChange={(e) => setManualReason(e.target.value)}
                  placeholder="e.g. blurry, glare"
                  className="resize-none"
                  rows={3}
                />
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400">Your fleet checks typed readings against the photo.</p>
            </div>
          </div>
        )}

        {step === 'SUBMITTING' && (
          <div className="flex flex-col items-center justify-center space-y-4 py-20">
            <div className="h-12 w-12 animate-spin rounded-full border-4 border-emerald-100 border-t-emerald-600" />
            <p className="font-medium text-slate-900 dark:text-slate-100">Saving on this phone…</p>
          </div>
        )}

        {step === 'SAVED' && savedSummary && (
          <div className="space-y-4 py-6 text-center" role="status" aria-live="polite">
            <Smartphone className="mx-auto h-12 w-12 text-emerald-600 dark:text-emerald-400" aria-hidden />
            <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">Saved on this phone</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {isOnline ? 'Your vehicle hand-over is sending now.' : 'Your vehicle hand-over will go when you have signal.'}
            </p>
            <div className="space-y-2 rounded-xl border border-slate-200 p-4 text-left text-sm dark:border-slate-700">
              {vehicleLabel ? <p className="font-semibold text-slate-900 dark:text-slate-100">{vehicleLabel}</p> : null}
              <p className="text-slate-600 dark:text-slate-300">{savedTime}</p>
              <p className="flex items-center gap-2 text-amber-800 dark:text-amber-200">
                <Clock className="h-4 w-4" aria-hidden /> Waiting to send
              </p>
              {savedSummary.kit ? (
                <p className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                  <CheckCircle className="h-4 w-4 text-emerald-600" aria-hidden />
                  {savedSummary.kit.allPresent
                    ? 'Kit checked — all there'
                    : `Kit checked — ${savedSummary.kit.missingItemIds.length} missing or broken`}
                </p>
              ) : null}
            </div>
          </div>
        )}
      </motion.div>
    </AnimatePresence>
  );

  if (!isOpen || typeof document === 'undefined') return null;

  const stepLabel =
    step === 'CAPTURE'
      ? 'Step 1 of 3: Odometer photo'
      : step === 'ANALYZING' || step === 'CONFIRM_AI' || step === 'PHOTO_SAVED' || step === 'MANUAL_ENTRY'
        ? 'Step 2 of 3: Reading'
        : step === 'KIT_CHECK'
          ? 'Step 3 of 3: Kit check'
          : '';

  const canDismiss = !isForced && step !== 'ANALYZING' && step !== 'SUBMITTING' && !isLoading;
  const kitReady = kitItems === 'none' || (draft ? kitAnswerReady(draft.kit) : false);

  return createPortal(
    <motion.div
      className="fixed inset-0 z-[100] flex items-end justify-center safe-x p-4 sm:items-center"
      role="presentation"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      {canDismiss ? (
        <button type="button" className="absolute inset-0 bg-black/50 touch-manipulation" aria-label="Close" onClick={onClose} />
      ) : (
        <div className="absolute inset-0 bg-black/50" aria-hidden />
      )}
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="weekly-checkin-title"
        className="relative z-[101] flex w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900 sm:rounded-2xl"
        initial={{ y: 24, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
      >
        <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-700">
          <h2 id="weekly-checkin-title" className="text-lg font-semibold text-slate-900 dark:text-white">
            Vehicle Handover
          </h2>
          {stepLabel && <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{stepLabel}</p>}
        </div>

        <div className="max-h-[min(70dvh,34rem)] overflow-y-auto px-5 py-2">{renderContent()}</div>

        <div className="flex flex-col gap-2 border-t border-slate-200 px-5 py-4 dark:border-slate-700">
          {step === 'CAPTURE' && canDismiss && (
            <Button type="button" variant="ghost" className="btn-touch min-h-[48px]" onClick={onClose}>
              Not now
            </Button>
          )}

          {step === 'PHOTO_SAVED' && (
            <>
              <Button type="button" className="btn-touch min-h-[48px]" onClick={() => void goToKit({})}>
                Next
              </Button>
              <Button type="button" variant="ghost" className="btn-touch min-h-[48px]" onClick={() => void cancelHandover()}>
                Cancel this hand-over
              </Button>
            </>
          )}

          {step === 'CONFIRM_AI' && (
            <>
              <Button type="button" className="btn-touch min-h-[48px]" onClick={handleConfirmAI}>
                Yes, that’s right
              </Button>
              <Button type="button" variant="outline" className="btn-touch min-h-[48px]" onClick={() => setStep('MANUAL_ENTRY')}>
                No, it’s wrong
              </Button>
            </>
          )}

          {step === 'MANUAL_ENTRY' && (
            <>
              <Button type="button" className="btn-touch min-h-[48px]" onClick={handleManualSubmit} disabled={!odometer}>
                Next
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="btn-touch min-h-[48px]"
                onClick={() => draft && void readLater(draft, true)}
              >
                Let my fleet read it from the photo
              </Button>
            </>
          )}

          {step === 'KIT_CHECK' && !captureKit && (
            <>
              {kitItems === null ? (
                <Button type="button" className="btn-touch min-h-[48px]" onClick={() => void finish(false)}>
                  Finish hand-over without the kit check
                </Button>
              ) : (
                <Button type="button" className="btn-touch min-h-[48px]" disabled={!kitReady} onClick={() => void finish(true)}>
                  Finish hand-over
                </Button>
              )}
              <Button type="button" variant="ghost" className="btn-touch min-h-[48px]" onClick={() => setStep('PHOTO_SAVED')}>
                Back
              </Button>
            </>
          )}

          {step === 'SAVED' && (
            <Button type="button" className="btn-touch min-h-[48px]" onClick={onClose}>
              Done
            </Button>
          )}
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
