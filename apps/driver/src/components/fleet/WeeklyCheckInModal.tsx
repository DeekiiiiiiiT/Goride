// Driver offline P1.2: the Vehicle Handover saves on the phone (photo + kit) and sends later.
// Section 05 (Stitch P2 vehicle_handover_*): full-screen Cockpit steps.
import { Screen } from '../frame/Screen';
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Camera, CheckCircle, AlertTriangle, Gauge, Info, Smartphone, Clock } from 'lucide-react';
import { InfoTip } from '../cockpit/InfoTip';
import { Chip } from './expenses/ExpenseListParts';
import { CK_INPUT, Field, VehicleChip } from './expenses/ExpenseStepParts';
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

  // The phone's Back (sent as Escape) on the last screen is the same as Done.
  useEffect(() => {
    if (!isOpen || step !== 'SAVED') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, step, onClose]);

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

  const vehicleChip = <VehicleChip name={vehicleLabel || undefined} />;
  const photoRow = (label: string) => (
    <div className="ck-glass flex items-center gap-4 rounded-3xl p-4">
      <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)]">
        {photoPreview ? (
          <img src={photoPreview} alt="Odometer photo" className="h-full w-full object-cover" />
        ) : (
          <Gauge className="h-6 w-6 ck-accent" aria-hidden />
        )}
      </span>
      <p className="min-w-0 flex-1 text-[17px] font-medium ck-text">{label}</p>
      <button type="button" onClick={() => void openCheckInCamera()} className="ck-btn ck-btn-secondary !min-h-12 shrink-0 px-5">
        Retake
      </button>
    </div>
  );
  const errorBox = errorMsg ? (
    <div role="alert" className="flex items-start gap-3 rounded-2xl border border-[var(--ck-danger-border)] p-4 text-[15px] text-[var(--ck-danger)]">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      {errorMsg}
    </div>
  ) : null;
  const spinner = (
    <div className="h-12 w-12 animate-spin rounded-full border-4 border-[var(--ck-track)] border-t-[var(--ck-mint)]" aria-hidden />
  );

  if (!isOpen || typeof document === 'undefined') return null;

  const canDismiss = !isForced && step !== 'ANALYZING' && step !== 'SUBMITTING' && !isLoading;
  const kitReady = kitItems === 'none' || (draft ? kitAnswerReady(draft.kit) : false);
  // Leaving on step 2 keeps the draft: opening the hand-over again carries on from it.
  const closeIfAllowed = canDismiss ? onClose : undefined;

  const header: { title: string; step?: string; onBack?: () => void } =
    step === 'CAPTURE'
      ? { title: 'Vehicle hand-over', step: 'Step 1 of 3', onBack: closeIfAllowed }
      : step === 'ANALYZING'
        ? { title: 'Reading the odometer', step: 'Step 2 of 3' }
        : step === 'CONFIRM_AI'
          ? { title: 'Check the reading', step: 'Step 2 of 3', onBack: closeIfAllowed }
          : step === 'PHOTO_SAVED'
            ? { title: 'Odometer photo', step: 'Step 2 of 3', onBack: closeIfAllowed }
            : step === 'MANUAL_ENTRY'
              ? { title: 'Enter the odometer', step: 'Step 2 of 3', onBack: () => setStep(scanResult ? 'CONFIRM_AI' : 'PHOTO_SAVED') }
              : step === 'KIT_CHECK'
                ? { title: 'Kit check', step: 'Step 3 of 3', onBack: captureKit ? undefined : () => setStep('PHOTO_SAVED') }
                : step === 'SUBMITTING'
                  ? { title: 'Saving' }
                  : { title: 'Saved on this phone' };

  const body = (
    <AnimatePresence mode="wait">
      <motion.div
        key={step}
        initial={{ opacity: 0, x: 10 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -10 }}
        transition={{ duration: 0.2 }}
        className="space-y-4"
      >
        {step === 'CAPTURE' && (
          <>
            <button
              type="button"
              onClick={() => void openCheckInCamera()}
              aria-label="Take odometer photo"
              className="ck-glass flex min-h-[200px] w-full flex-col items-center justify-center gap-4 rounded-3xl border-dashed"
            >
              <span className="flex h-20 w-20 items-center justify-center rounded-full border border-[var(--ck-raised-border)] bg-[var(--ck-raised)]">
                <Gauge className="h-9 w-9 ck-accent" aria-hidden />
              </span>
              <span className="text-[19px] font-medium ck-text">Odometer photo</span>
            </button>
            <div className="ck-glass flex min-h-[56px] items-center gap-3 rounded-3xl px-5">
              <Gauge className="h-5 w-5 shrink-0 ck-accent" aria-hidden />
              <span className="flex-1 text-[17px] ck-text">Kilometres</span>
              <span className="text-[15px] ck-muted">From photo</span>
              <InfoTip
                label="About the odometer photo"
                text="It saves on this phone, even with no signal. The kilometres are read from the photo."
              />
            </div>
            {errorBox}
            {retryCount > 0 && <p className="text-center text-[13px] ck-muted">Attempt {retryCount + 1}/3</p>}
          </>
        )}

        {step === 'ANALYZING' && (
          <div className="flex flex-col items-center gap-5 py-10 text-center" role="status" aria-label="Reading the odometer">
            {photoPreview ? <img src={photoPreview} alt="" className="h-32 w-32 rounded-3xl object-cover opacity-80" /> : null}
            {spinner}
            <p className="text-[15px] ck-muted">The photo is already saved on this phone.</p>
          </div>
        )}

        {step === 'PHOTO_SAVED' && (
          <>
            {photoRow('Photo saved')}
            <div role="status" className="flex items-start gap-3 rounded-2xl border border-[var(--ck-raised-border)] p-4 text-[15px] ck-text">
              <Info className="mt-0.5 h-5 w-5 shrink-0 ck-gold" aria-hidden />
              <p>
                {draft?.readFailed
                  ? 'We couldn’t read the odometer. Your fleet will read it from the photo.'
                  : 'We’ll read the odometer when you have signal.'}
              </p>
            </div>
          </>
        )}

        {step === 'CONFIRM_AI' && (
          <>
            <section className="ck-glass space-y-4 rounded-3xl p-4">
              <div className="aspect-video w-full overflow-hidden rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)]">
                {photoPreview && <img src={photoPreview} className="h-full w-full object-contain" alt="Odometer photo" />}
              </div>
              <div className="rounded-2xl border border-[var(--ck-raised-border)] px-5 py-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[15px] ck-muted">Odometer reading</p>
                  <Chip tone="neutral">From photo</Chip>
                </div>
                <p className="ck-head ck-num mt-2 text-[40px] font-bold leading-none ck-accent">
                  {parseInt(odometer).toLocaleString()} km
                </p>
              </div>
            </section>
            <p className="text-[19px] font-medium ck-text">Is this right?</p>
          </>
        )}

        {step === 'MANUAL_ENTRY' && (
          <>
            {photoRow('Photo saved')}
            <div className="space-y-2">
              <div className="flex items-center gap-1">
                <label htmlFor="manual-odo" className="text-[14px] font-medium ck-muted">
                  Odometer (km)
                </label>
                <InfoTip label="About typed readings" text="Your fleet checks typed readings against the photo." />
              </div>
              <input
                id="manual-odo"
                type="number"
                inputMode="numeric"
                value={odometer}
                onChange={(e) => setOdometer(e.target.value)}
                placeholder="e.g. 45200"
                className={CK_INPUT}
              />
            </div>
            <Field label="Why is this different?" htmlFor="manual-reason">
              <input
                id="manual-reason"
                value={manualReason}
                onChange={(e) => setManualReason(e.target.value)}
                placeholder="e.g. blurry, glare"
                className={CK_INPUT}
              />
            </Field>
          </>
        )}

        {step === 'KIT_CHECK' &&
          (captureKit ? (
            <div className="driver-car-kit-stitch">
              {errorBox}
              <Dk5KitStep
                kit={carKitFlow.kit}
                busy={kitBusy || isLoading}
                onConfirmAll={() => void captureKitConfirm(true)}
                onReportIssue={() => void captureKitConfirm(false)}
                onReportSelected={() => undefined}
              />
            </div>
          ) : (
            <>
              {errorBox}
              {kitItems === 'none' ? (
                <p className="py-6 text-center text-[15px] ck-muted">This car has no kit list. You can finish the hand-over.</p>
              ) : (
                <KitCheckPanel
                  items={kitItems}
                  vehicleLabel={null}
                  answer={draft?.kit || emptyKitAnswer()}
                  onChange={setKitAnswer}
                  onRetryLoad={carKitFlow.reload}
                  inHandover
                />
              )}
            </>
          ))}

        {step === 'SUBMITTING' && (
          <div className="flex flex-col items-center gap-4 py-16" role="status" aria-label="Saving on this phone">
            {spinner}
            <p className="text-[17px] font-medium ck-text">Saving on this phone…</p>
          </div>
        )}

        {step === 'SAVED' && savedSummary && (
          <div className="space-y-4" role="status" aria-live="polite">
            <p className="text-[15px] ck-muted">
              {isOnline ? 'Your hand-over is sending now.' : 'Your hand-over will go when you have signal.'}
            </p>
            <section className="ck-glass space-y-3 rounded-3xl p-5">
              <div className="flex items-center gap-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--ck-chip-active-bg)]">
                  <Smartphone className="h-6 w-6 ck-accent" aria-hidden />
                </span>
                <div className="min-w-0">
                  {vehicleLabel ? <p className="truncate text-[17px] font-semibold ck-text">{vehicleLabel}</p> : null}
                  <p className="text-[14px] ck-muted">{savedTime}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Chip tone="gold" icon={Clock}>
                  Waiting to send
                </Chip>
                {savedSummary.kit ? (
                  <Chip tone={savedSummary.kit.allPresent ? 'mint' : 'gold'} icon={CheckCircle}>
                    {savedSummary.kit.allPresent
                      ? 'Kit checked — all there'
                      : `Kit checked — ${savedSummary.kit.missingItemIds.length} missing or broken`}
                  </Chip>
                ) : null}
              </div>
            </section>
          </div>
        )}
      </motion.div>
    </AnimatePresence>
  );

  const footer = (
    <>
      {step === 'CAPTURE' && (
        <>
          <button type="button" className="ck-btn ck-btn-primary w-full gap-2" onClick={() => void openCheckInCamera()}>
            <Camera className="h-5 w-5" aria-hidden /> Take odometer photo
          </button>
        </>
      )}

      {step === 'ANALYZING' && (
        <button type="button" className="ck-btn ck-btn-secondary w-full" onClick={handleCancelAnalyzing}>
          Skip — read it later
        </button>
      )}

      {step === 'PHOTO_SAVED' && (
        <>
          <button type="button" className="ck-btn ck-btn-primary w-full" onClick={() => void goToKit({})}>
            Next
          </button>
        </>
      )}

      {step === 'CONFIRM_AI' && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" className="ck-btn ck-btn-secondary w-full" onClick={() => void openCheckInCamera()}>
              Retake photo
            </button>
            <button type="button" className="ck-btn ck-btn-secondary w-full" onClick={() => setStep('MANUAL_ENTRY')}>
              No, it’s wrong
            </button>
          </div>
          <button type="button" className="ck-btn ck-btn-primary w-full" onClick={handleConfirmAI}>
            Yes, that’s right
          </button>
        </>
      )}

      {step === 'MANUAL_ENTRY' && (
        <>
          <button type="button" className="ck-btn ck-btn-secondary w-full" onClick={() => draft && void readLater(draft, true)}>
            Let my fleet read it from the photo
          </button>
          <button type="button" className="ck-btn ck-btn-primary w-full" onClick={handleManualSubmit} disabled={!odometer}>
            Next
          </button>
        </>
      )}

      {step === 'KIT_CHECK' && !captureKit && (
        kitItems === null ? (
          <button type="button" className="ck-btn ck-btn-primary w-full" onClick={() => void finish(false)}>
            Finish hand-over without the kit check
          </button>
        ) : (
          <button type="button" className="ck-btn ck-btn-primary w-full" disabled={!kitReady} onClick={() => void finish(true)}>
            Finish hand-over
          </button>
        )
      )}

      {step === 'SAVED' && (
        <button type="button" className="ck-btn ck-btn-primary w-full" onClick={onClose}>
          Done
        </button>
      )}
    </>
  );

  return createPortal(
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Vehicle hand-over"
      className="ck-canvas fixed inset-0 z-[100] flex flex-col"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <Screen
        standalone
        layer={110}
        title={header.title}
        step={header.step}
        onBack={header.onBack ?? null}
        more={step === 'PHOTO_SAVED' ? [{ label: 'Cancel this hand-over', onClick: () => void cancelHandover(), danger: true }] : undefined}
        footer={footer}
      >
        {step !== 'SUBMITTING' && step !== 'SAVED' && vehicleLabel ? <div className="mb-3">{vehicleChip}</div> : null}
        {body}
      </Screen>
    </motion.div>,
    document.body,
  );
}
