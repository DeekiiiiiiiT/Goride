/**
 * Log fuel, photos first (docs/fuel-log-offline-first-audit.md, section 5 + round 2 section 9).
 * Stitch: Downloads/logging fuel/stitch_roam_driver_fuel_logging (screens 2–7, 11, 13).
 *
 * Odometer photo → How did you pay? → Pump or receipt photo → Save.
 * - Each photo is stored on the phone the moment it is taken (FO-01); a screen kill loses nothing.
 * - Photos come from the camera already shrunk (FO-02); previews are file links, not text copies.
 * - Location starts when the flow opens and never blocks (FO-03).
 * - Readings run in the background with a time limit (FO-04). Drivers never type numbers
 *   (owner, 12 Dec 2026): what the phone reads is shown; the server reads the rest.
 * - Save puts the fill on the waiting list, the one path to the server (FO-05).
 * - Gas Card needs no lookup to save (FO-12). Gas Card + Cash needs the pump total and litres.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Banknote,
  Camera,
  Check,
  CheckCircle2,
  CloudOff,
  CreditCard,
  Fuel,
  Gauge,
  History,
  MapPin,
  RefreshCw,
  Search,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { CockpitSheet } from '../../cockpit/CockpitSheet';
import { InfoTip } from '../../cockpit/InfoTip';
import { CancelButton, StepHeader, VehicleChip } from '../expenses/ExpenseStepParts';
import { Chip } from '../expenses/ExpenseListParts';
import { withTimeout } from '@roam/fuel-core/phoneOutbox';
import { api } from '../../../services/api';
import { fuelService } from '../../../services/fuelService';
import { useOffline } from '../../providers/OfflineProvider';
import { captureNativePhoto, consumeRestoredPhoto } from '../../../utils/nativePhotoCapture';
import { readDriverGeolocationFix } from '../../../utils/nativeLocationAccess';
import { resolveVehicleIdForDriver } from '../../../utils/resolveDriverVehicleId';
import { findActiveFuelCardForSession } from '../../../utils/fuelCardMatch';
import { collectDriverAliasIds, resolveCanonicalDriverIdentity } from '@roam/types/driverIdentity';
import {
  buildFuelPhotoQueueAction,
  canLeaveOdometerStep,
  canSave,
  newFuelPhotoDraft,
  pricePerLitre,
  stationQuestion,
  distanceLabel,
  type StationOption,
  type FuelPhotoDraft,
  type FuelPhotoPayment,
} from './fuelPhotoFill';
import {
  cancelFuelPhotoDraft,
  flushFuelPhotoDraft,
  FUEL_DRAFT_REF,
  getDraftPhoto,
  loadFuelPhotoDraft,
  putDraftPhoto,
  saveFuelPhotoDraft,
} from './fuelPhotoDraftStore';
import { loadGasCardId, loadLastOdometer, saveGasCardId } from '../../../services/offline/fuelSavedCopies';
import { reportFuelStep } from './fuelPhotoReport';
import { calculateDistance } from '../../../utils/geoUtils';
import type { FuelProximityStation } from '../../../utils/fuelProximity';
import { offlineStorage } from '../../../services/offlineStorage';
import { PHOTO_STORAGE_FULL_MESSAGE, PhotoStorageFullError } from '../../../services/offlineBlobStore';

const PHOTO_MAX_SIZE = 1600;
const READ_LIMIT_MS = 15_000;
// Pump photos take the server 10–17 s to read (odometer 2–4 s); 15 s cut good reads off (Sentry ROAM-DRIVER-6).
const PUMP_READ_LIMIT_MS = 30_000;
const GPS_LIMIT_MS = 20_000;
const CARD_LIMIT_MS = 10_000;

interface Props {
  user: { id: string; email?: string; user_metadata?: { name?: string } } | null;
  driverRecord: any;
  /** Last known odometer for this car (from tank status), for "Last fill … · +… km". */
  lastOdometer?: number;
  splitEnabled: boolean;
  /**
   * P0.5: false = this phone has never had the company's answer on Gas Card + Cash (no signal
   * since sign-in). The choice is shown as "Needs signal to check split payment".
   */
  splitKnown?: boolean;
  /** Verified stations (loaded when logging opens), for "Where did you fuel?". */
  stations?: FuelProximityStation[];
  onDone: () => void;
  onCancel: () => void;
  /** Back arrow on step 1 (and on "Finish your fill"): leaves; the draft stays on the phone. */
  onBack?: () => void;
}

function formatKm(n?: number) {
  return n == null ? '' : n.toLocaleString('en-US');
}

function formatMoney(n: number) {
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function positiveNumber(n: unknown): boolean {
  return Number.isFinite(Number(n)) && Number(n) > 0;
}

function parseNumber(v: string): number | undefined {
  const n = Number(v.replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function timeOf(iso: string) {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
}

/** Photo preview from a file link (never a full-size text copy, FO-02). */
function usePreview(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

export function FuelPhotoFlow({ user, driverRecord, lastOdometer: lastOdometerProp, splitEnabled, splitKnown = true, stations, onDone, onCancel, onBack }: Props) {
  const { isOnline, addToQueue, processQueue } = useOffline();

  // A draft left by a closed app, a screen kill or a flat battery is offered first (screen 11).
  // It is read from this driver's phone store before anything is shown.
  const [loaded, setLoaded] = useState(false);
  const [resumable, setResumable] = useState<FuelPhotoDraft | null>(null);
  const [showResume, setShowResume] = useState(false);
  const [draft, setDraft] = useState<FuelPhotoDraft>(() => newFuelPhotoDraft(crypto.randomUUID(), Date.now()));
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [savedLastOdometer, setSavedLastOdometer] = useState<number | undefined>(undefined);
  /** Bumped when a new fill starts in place of a resumed one, so its location is taken again. */
  const [gpsRun, setGpsRun] = useState(0);
  const lastOdometer = lastOdometerProp ?? savedLastOdometer;

  const [odoPhoto, setOdoPhoto] = useState<Blob | null>(null);
  const [pumpPhoto, setPumpPhoto] = useState<Blob | null>(null);
  const odoUrl = usePreview(odoPhoto);
  const pumpUrl = usePreview(pumpPhoto);

  const [kmText, setKmText] = useState(formatKm(draft.odometerKm));
  const [totalText, setTotalText] = useState(draft.total ? formatMoney(draft.total) : '');
  const [litersText, setLitersText] = useState(draft.liters ? String(draft.liters) : '');
  /** The phone tried the pump photo and got no total + litres (or no answer). */
  const [pumpReadFailed, setPumpReadFailed] = useState(false);
  /** Which pump photo was last sent to the reader, so a photo is read once per signal. */
  const pumpReadFor = useRef<Blob | null>(null);
  /** Gas Card: the card found for this driver's car (saved on the phone for no-signal fills). */
  const [cardId, setCardId] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  /** Two quick taps on Save make one item (the state update is not there yet on the second). */
  const savingRef = useRef(false);
  /** Screen 12 — asked once after Save; the fill is already on the waiting list. */
  const [stationAsk, setStationAsk] = useState<{ itemId: string; options: StationOption[] } | null>(null);
  const [stationPick, setStationPick] = useState<string | null>(null);
  /** Done, Skip and closing the sheet all finish the ask: only the first one counts. */
  const stationDoneRef = useRef(false);
  const finishOnce = async (choice: StationOption | 'elsewhere' | null) => {
    if (stationDoneRef.current) return;
    stationDoneRef.current = true;
    await finishStationAsk(choice);
  };

  /** Put the tapped station on the waiting fill (if it hasn't left yet), then send. */
  const finishStationAsk = async (choice: StationOption | 'elsewhere' | null) => {
    if (stationAsk && choice) {
      try {
        const item = (await offlineStorage.getQueue()).find((q) => q.id === stationAsk.itemId);
        if (item) {
          const claim = choice === 'elsewhere'
            ? { stationId: null, leftStation: true, minutesAgo: 0 }
            : { stationId: choice.id, stationName: choice.name, leftStation: true, minutesAgo: 0 };
          const payload: any = { ...(item.payload as object) };
          if (payload.transaction) payload.transaction = { ...payload.transaction, metadata: { ...(payload.transaction.metadata || {}), driverClaim: claim } };
          if (payload.fuelEntry) payload.fuelEntry = { ...payload.fuelEntry, metadata: { ...(payload.fuelEntry.metadata || {}), driverClaim: claim } };
          await offlineStorage.updateAction(item.id, { payload } as never);
        }
      } catch {
        /* the fill is saved; the station answer is optional */
      }
    }
    setStationAsk(null);
    void processQueue(false);
    onDone();
  };

  /** Set once the fill is saved or cancelled: nothing may write its draft back after that. */
  const closedRef = useRef(false);

  /** Change the draft and keep it on the phone at once. */
  const update = (patch: Partial<FuelPhotoDraft>) => {
    setDraft((prev) => (closedRef.current ? { ...prev, ...patch } : saveFuelPhotoDraft({ ...prev, ...patch })));
  };

  // Opening: the saved draft (and its photos) from this driver's phone store, the saved Gas Card,
  // and the car's last odometer when the screen had none. All on the phone, no network.
  useEffect(() => {
    let live = true;
    (async () => {
      const saved = await loadFuelPhotoDraft();
      if (!live) return;
      if (saved) {
        setResumable(saved);
        setShowResume(true);
        setDraft(saved);
        draftRef.current = saved;
        setKmText(formatKm(saved.odometerKm));
        setTotalText(saved.total ? formatMoney(saved.total) : '');
        setLitersText(saved.liters ? String(saved.liters) : '');
        if (saved.hasOdometerPhoto) {
          const b = await getDraftPhoto(saved.captureId, 'odometer');
          if (live) setOdoPhoto(b);
        }
        if (saved.hasPumpPhoto) {
          const b = await getDraftPhoto(saved.captureId, 'pump');
          if (live) setPumpPhoto(b);
        }
        reportFuelStep('resume', 'draft resumed after the flow closed', { step: saved.step });
      }
      if (live) setLoaded(true);
      const card = await loadGasCardId();
      if (live && card) setCardId((now) => now ?? card);
      if (lastOdometerProp == null) {
        const vehicleId = resolveVehicleIdForDriver(driverRecord, [], user?.id) || driverRecord?.assignedVehicleId;
        const km = vehicleId ? await loadLastOdometer(String(vehicleId)) : undefined;
        if (live && km) setSavedLastOdometer(km);
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Drivers never type numbers: a pump photo that wasn't read (no signal, resumed draft) is read
  // once signal is there, so Gas Card + Cash can be saved without retaking it.
  useEffect(() => {
    if (!isOnline || !pumpPhoto || pumpReadFor.current === pumpPhoto) return;
    const d = draftRef.current;
    if (d.totalSource === 'photo' && positiveNumber(d.total) && positiveNumber(d.liters)) return;
    void readPump(pumpPhoto);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline, pumpPhoto]);

  // A photo taken just before Android closed the app (camera process death). Waits for the saved
  // draft, so the photo joins the fill it was taken for.
  useEffect(() => {
    if (!loaded) return;
    void consumeRestoredPhoto('fuel').then((file) => {
      if (!file) return;
      const d = draftRef.current;
      void attachPhoto(d.hasOdometerPhoto ? 'pump' : 'odometer', file);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  // FO-03: location starts once the saved draft is read, has a limit, never blocks. A fill that
  // already has its captured point keeps it (never a newer point, plan J1 step 9).
  useEffect(() => {
    if (!loaded || draftRef.current.location) return;
    let live = true;
    withTimeout(readDriverGeolocationFix(), GPS_LIMIT_MS, 'Location')
      .then((fix) => {
        if (!live || draftRef.current.location) return;
        if (fix.lat != null && fix.lng != null) {
          const fixAt = new Date(fix.timestamp ?? Date.now()).toISOString();
          update({
            location: {
              lat: fix.lat,
              lng: fix.lng,
              accuracy: fix.accuracy ?? 0,
              timestamp: fixAt,
              fixAt,
              ...(fix.mock !== undefined ? { mock: fix.mock } : {}),
            },
            locationMissingReason: undefined,
          });
        } else {
          update({ locationMissingReason: fix.error || 'No location' });
        }
      })
      .catch((e) => {
        if (!live || draftRef.current.location) return;
        update({ locationMissingReason: 'Location took too long' });
        reportFuelStep('gps', e instanceof Error ? e.message : String(e));
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, gpsRun]);

  // FO-12: know the Gas Card when we can, never wait for it.
  useEffect(() => {
    if (!isOnline) return;
    let live = true;
    withTimeout(fuelService.getFuelCards(), CARD_LIMIT_MS, 'Gas card')
      .then((cards) => {
        if (!live) return;
        const { driverId } = resolveCanonicalDriverIdentity(driverRecord, {
          id: user?.id,
          name: user?.user_metadata?.name,
          email: user?.email,
        });
        const card = findActiveFuelCardForSession(cards, {
          vehicleId: resolveVehicleIdForDriver(driverRecord, [], user?.id),
          driverId: driverId || user?.id,
          driverIds: [...collectDriverAliasIds(driverRecord || { id: user?.id }), user?.id],
        });
        if (card?.id) {
          setCardId(card.id);
          void saveGasCardId(card.id);
        }
      })
      .catch((e) => reportFuelStep('gas_card_lookup', e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline]);

  /** Store the photo first, then try a quick background reading. */
  const attachPhoto = async (kind: 'odometer' | 'pump', file: Blob) => {
    const d = draftRef.current;
    try {
      await putDraftPhoto(d.captureId, kind, file);
    } catch (e) {
      if (e instanceof PhotoStorageFullError) {
        toast.error(PHOTO_STORAGE_FULL_MESSAGE);
        return;
      }
      reportFuelStep('camera', 'photo could not be stored', { error: e instanceof Error ? e.message : String(e) });
      toast.error("Couldn't keep that photo. Take it again.");
      return;
    }
    if (kind === 'odometer') {
      setOdoPhoto(file);
      update({ hasOdometerPhoto: true });
      void readOdometer(file);
    } else {
      setPumpPhoto(file);
      update({ hasPumpPhoto: true });
      void readPump(file);
    }
  };

  const readOdometer = async (file: Blob) => {
    try {
      const res: any = await withTimeout(
        api.scanOdometerWithAI(file instanceof File ? file : new File([file], 'odometer.jpg', { type: 'image/jpeg' })),
        READ_LIMIT_MS,
        'Odometer reading',
      );
      const reading = Number(res?.data?.reading);
      if (Number.isFinite(reading) && reading > 0) {
        setKmText(formatKm(reading));
        update({ odometerKm: reading, odometerSource: 'photo' });
      }
    } catch (e) {
      if (isOnline) reportFuelStep('odometer_read', e instanceof Error ? e.message : String(e));
    }
  };

  const readPump = async (file: Blob) => {
    pumpReadFor.current = file;
    setPumpReadFailed(false);
    try {
      const res = await withTimeout(
        api.processFuelReceipt(file instanceof File ? file : new File([file], 'pump.jpg', { type: 'image/jpeg' })),
        PUMP_READ_LIMIT_MS,
        'Pump reading',
      );
      const patch: Partial<FuelPhotoDraft> = {};
      if (res.amount && res.amount > 0) {
        patch.total = res.amount;
        setTotalText(formatMoney(res.amount));
      }
      if (res.liters && res.liters > 0) {
        patch.liters = res.liters;
        setLitersText(String(res.liters));
      }
      if (Object.keys(patch).length) update({ ...patch, totalSource: 'photo' });
      if (!patch.total || !patch.liters) setPumpReadFailed(true);
    } catch (e) {
      setPumpReadFailed(true);
      // No signal: let the read run again once signal is back.
      if (typeof navigator !== 'undefined' && !navigator.onLine) pumpReadFor.current = null;
      if (isOnline) reportFuelStep('pump_read', e instanceof Error ? e.message : String(e));
    }
  };

  // DSH CR-08: the camera has no time limit on purpose (lining up a photo can take a while), but
  // if the app comes back from the camera and no photo arrives, say so; the button stays live.
  // Only the newest tap may attach a photo, so a late answer from an old tap is ignored.
  const photoSeqRef = useRef(0);
  const takePhoto = async (kind: 'odometer' | 'pump') => {
    const seq = ++photoSeqRef.current;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onBack = () => {
      if (document.visibilityState !== 'visible' || settled) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!settled && seq === photoSeqRef.current) {
          toast.error("The camera didn't send a photo. Tap Take a photo again.");
          reportFuelStep('camera', 'no photo after returning from the camera');
        }
      }, 10_000);
    };
    document.addEventListener('visibilitychange', onBack);
    try {
      const file = await captureNativePhoto('fuel', { maxSize: PHOTO_MAX_SIZE });
      settled = true;
      if (file && seq === photoSeqRef.current) await attachPhoto(kind, file);
    } finally {
      settled = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onBack);
    }
  };

  const cancelFill = async () => {
    closedRef.current = true;
    await cancelFuelPhotoDraft(draftRef.current.captureId);
    onCancel();
  };

  const startFresh = async () => {
    closedRef.current = true;
    await cancelFuelPhotoDraft(draftRef.current.captureId);
    closedRef.current = false;
    const fresh = newFuelPhotoDraft(crypto.randomUUID(), Date.now());
    const kept = saveFuelPhotoDraft(fresh);
    draftRef.current = kept;
    setDraft(kept);
    setResumable(null);
    setGpsRun((n) => n + 1);
    setOdoPhoto(null);
    setPumpPhoto(null);
    setKmText('');
    setTotalText('');
    setLitersText('');
    setShowResume(false);
  };

  const choosePayment = (payment: FuelPhotoPayment) =>
    update({
      payment,
      ...(payment === 'gas_card_and_cash' && !draft.splitCardEntryId ? { splitCardEntryId: crypto.randomUUID() } : {}),
    });

  const goNextFromPay = () => {
    if (!draft.payment) return;
    update({ step: draft.payment === 'gas_card' ? 'gascard' : 'pump' });
  };

  const save = async () => {
    if (savingRef.current || !canSave(draftRef.current)) return;
    savingRef.current = true;
    setSaving(true);
    try {
      // Every draft change is on the phone before the item is made from it.
      await flushFuelPhotoDraft();
      const draft = draftRef.current;
      const { driverId, driverName } = resolveCanonicalDriverIdentity(driverRecord, {
        id: user?.id,
        name: user?.user_metadata?.name,
        email: user?.email,
      });
      const vehicleId = resolveVehicleIdForDriver(driverRecord, [], user?.id) || driverRecord?.assignedVehicleId || undefined;
      // Screen 12: inside a station = that station; outside with stations nearby = ask once, after Save.
      const question = stationQuestion(draft.location, stations || [], calculateDistance);
      const finalDraft: FuelPhotoDraft = question.inside
        ? { ...draft, stationClaim: { stationId: question.inside.id, stationName: question.inside.name, fromGps: true } }
        : draft;
      const action = buildFuelPhotoQueueAction(finalDraft, {
        driverId: driverId || user?.id || '',
        driverName,
        vehicleId,
        vehiclePlate: driverRecord?.assignedVehiclePlate || vehicleId,
        cardId: draft.payment === 'gas_card' ? cardId : undefined,
      });
      // P0.5: the item id is the capture id (the key the server sees, so a re-send is booked once),
      // and the draft goes in the same phone-store step: an app kill leaves the item or the draft.
      const capturedMs = Date.parse(draft.capturedAt);
      closedRef.current = true;
      const created = await addToQueue(action, {
        id: draft.captureId,
        capturedAt: Number.isFinite(capturedMs) ? capturedMs : undefined,
        releaseDraft: { ...FUEL_DRAFT_REF },
      });
      toast.success('Saved on this phone');
      if (question.options.length) {
        setStationAsk({ itemId: created.id, options: question.options });
        return;
      }
      void processQueue(false);
      onDone();
    } catch (e) {
      closedRef.current = false;
      reportFuelStep('save', e instanceof Error ? e.message : String(e));
      toast.error("Couldn't save. Your photos are still here — tap Save again.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const carName = driverRecord?.assignedVehicleName || '';
  const kmDelta = useMemo(() => {
    const km = draft.odometerSource === 'photo' ? parseNumber(kmText) : undefined;
    return km && lastOdometer && lastOdometer > 0 ? km - lastOdometer : undefined;
  }, [kmText, lastOdometer, draft.odometerSource]);
  const price = draft.totalSource === 'photo' ? pricePerLitre(parseNumber(totalText), parseNumber(litersText)) : undefined;

  // ---------------------------------------------------------------- screens
  // Look: Cockpit (Stitch P2: finish_your_fill_draft_read_out, fuel_odometer_capture, fuel_how_did_you_pay,
  // fuel_gas_card_sheet, fuel_pump_or_receipt_photo, where_did_you_fuel_station_sheet).

  const vehicle = <VehicleChip name={carName} plate={driverRecord?.assignedVehiclePlate || ''} />;

  const signalChip = !isOnline ? (
    <span className="inline-flex min-h-9 items-center gap-2 rounded-full border border-[color-mix(in_srgb,var(--ck-gold)_55%,transparent)] px-3.5 text-[14px] ck-gold" role="status">
      <CloudOff className="h-4 w-4" aria-hidden /> No signal — saving on this phone
    </span>
  ) : null;

  const cancelButton = <CancelButton label="Cancel this fill" onClick={() => void cancelFill()} />;

  const secondary = (label: string, onClick: () => void) => (
    <button type="button" onClick={onClick} className="ck-btn ck-btn-secondary w-full">
      {label}
    </button>
  );

  const primary = (label: React.ReactNode, onClick: () => void, enabled: boolean) => (
    <button type="button" onClick={onClick} disabled={!enabled} className="ck-btn ck-btn-primary w-full">
      {label}
    </button>
  );

  const buttons = (...items: React.ReactNode[]) => <div className="mt-6 space-y-3">{items}</div>;

  /** Big photo box: tap to take the photo; with a photo, the picture and a Retake button. */
  const photoBox = (kind: 'odometer' | 'pump', url: string | null, has: boolean, label: string, tall: boolean) =>
    has ? (
      <div className={`relative w-full overflow-hidden rounded-3xl border border-[var(--ck-glass-border)] bg-[var(--ck-raised)] ${tall ? 'h-72' : 'h-52'}`}>
        {url ? <img src={url} alt={label} className="h-full w-full object-cover" /> : null}
        <button
          type="button"
          onClick={() => void takePhoto(kind)}
          className="ck-btn ck-btn-secondary !min-h-12 absolute bottom-3 right-3 px-4"
        >
          <RefreshCw className="h-4 w-4" aria-hidden /> Retake
        </button>
      </div>
    ) : (
      <button
        type="button"
        onClick={() => void takePhoto(kind)}
        className={`ck-glass flex w-full flex-col items-center justify-center gap-4 hover:bg-[var(--ck-raised)] ${tall ? 'min-h-[320px]' : 'min-h-[220px]'}`}
      >
        <span className="flex h-16 w-16 items-center justify-center rounded-full border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-text">
          <Camera className="h-7 w-7" aria-hidden />
        </span>
        <span className="text-[18px] ck-text">{label}</span>
      </button>
    );

  /** One read-out row: label left, value (or "From photo") right. */
  const readRow = (label: string, value: string, fallback: string, tip?: string) => (
    <div className="ck-glass flex min-h-[64px] items-center justify-between gap-3 px-5 py-3">
      <span className="text-[14px] ck-muted">{label}</span>
      <span className="flex min-w-0 items-center gap-1">
        <span className={`truncate ${value ? 'ck-num text-[20px] font-bold ck-text' : 'text-[17px] ck-text'}`}>{value || fallback}</span>
        {tip ? <InfoTip label={`About ${label.toLowerCase()}`} text={tip} /> : null}
      </span>
    </div>
  );

  /** "200,412 km · From photo · Retake" card at the top of steps 2–3. */
  const odometerSummary = (
    <div className="ck-glass mb-4 flex items-center gap-4 p-4">
      <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-accent">
        {odoUrl ? <img src={odoUrl} alt="Odometer" className="h-full w-full object-cover" /> : <Gauge className="h-6 w-6" aria-hidden />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="ck-num truncate text-[20px] font-bold ck-text">
          {draft.odometerKm && draft.odometerSource === 'photo' ? `${formatKm(draft.odometerKm)} km` : 'Odometer'}
        </p>
        <span className="mt-1 inline-flex">
          <Chip tone="mint" icon={Check}>
            {draft.odometerKm && draft.odometerSource === 'photo' ? 'From photo' : 'Saved'}
          </Chip>
        </span>
      </div>
      <button type="button" onClick={() => void takePhoto('odometer')} className="ck-btn ck-btn-secondary !min-h-12 shrink-0 px-4">
        Retake
      </button>
    </div>
  );

  const stepNumber = (step: FuelPhotoDraft['step']) => (step === 'odometer' ? 1 : step === 'pay' ? 2 : 3);

  // Reading the saved draft from the phone (no network): a blank page for a moment, never a spinner.
  if (!loaded) return <div className="min-h-[60vh]" aria-busy="true" />;

  const screen = (() => {
    // Pick up where you left off
    if (showResume && resumable) {
      const n = resumable.hasOdometerPhoto ? stepNumber(resumable.step) : 1;
      return (
        <div>
          <StepHeader title="Finish your fill" step={`Step ${n} of 3`} onBack={onBack}>
            <span className="inline-flex items-center gap-2 text-[15px] ck-muted">
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--ck-mint)]" aria-hidden />
              Draft · {timeOf(resumable.capturedAt)}
            </span>
          </StepHeader>
          <div className="ck-glass p-5">
            <div className="flex items-center gap-4">
              <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-muted">
                {odoUrl ? <img src={odoUrl} alt="Odometer" className="h-full w-full object-cover" /> : <Gauge className="h-7 w-7" aria-hidden />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[16px] font-semibold ck-text">Odometer photo</p>
                  {resumable.hasOdometerPhoto ? (
                    <Chip tone="mint" icon={CheckCircle2}>
                      Saved
                    </Chip>
                  ) : null}
                </div>
                {resumable.odometerKm ? (
                  <p className="ck-num mt-1 text-[24px] font-bold ck-text">{formatKm(resumable.odometerKm)} km</p>
                ) : null}
              </div>
            </div>
            <div className="mt-5 grid grid-cols-3 gap-2 border-t border-[var(--ck-glass-border)] pt-5" aria-label={`Step ${n} of 3`} role="img">
              {[1, 2, 3].map((i) => (
                <span key={i} className={`h-1.5 rounded-full ${i <= n ? 'bg-[var(--ck-mint)]' : 'bg-[var(--ck-track)]'}`} />
              ))}
            </div>
          </div>
          {buttons(
            <React.Fragment key="c">{primary('Continue', () => setShowResume(false), true)}</React.Fragment>,
            <CancelButton key="x" label="Cancel this fill" onClick={() => void startFresh()} />,
          )}
        </div>
      );
    }

    // Step 1 — odometer
    if (draft.step === 'odometer') {
      const readFromPhoto = draft.odometerSource === 'photo';
      return (
        <div>
          <StepHeader title="Odometer" step="Step 1 of 3" onBack={onBack}>
            {vehicle}
            {signalChip}
          </StepHeader>
          {photoBox('odometer', odoUrl, draft.hasOdometerPhoto, 'Odometer photo', true)}
          <div className="mt-4 space-y-3">
            {readRow(
              'Kilometres',
              readFromPhoto ? kmText : '',
              'From photo',
              draft.hasOdometerPhoto && !isOnline
                ? "We'll read the kilometres from the photo when you're back online."
                : 'We read the kilometres from the photo. You never type them.',
            )}
            {lastOdometer && lastOdometer > 0 ? (
              <div className="flex min-h-12 items-center justify-between gap-3 px-1 text-[14px]">
                <span className="inline-flex items-center gap-2 ck-muted">
                  <History className="h-4 w-4" aria-hidden /> Last fill {formatKm(lastOdometer)} km
                </span>
                {kmDelta != null ? (
                  <span className={`ck-num font-semibold ${kmDelta < 0 ? 'text-[var(--ck-danger)]' : 'ck-accent'}`}>
                    {kmDelta > 0 ? '+' : ''}
                    {formatKm(kmDelta)} km
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
          {buttons(
            draft.hasOdometerPhoto ? (
              <React.Fragment key="n">{primary('Next', () => update({ step: 'pay' }), canLeaveOdometerStep(draft))}</React.Fragment>
            ) : (
              <React.Fragment key="t">
                {primary(
                  <>
                    <Camera className="h-5 w-5" aria-hidden /> Take odometer photo
                  </>,
                  () => void takePhoto('odometer'),
                  true,
                )}
              </React.Fragment>
            ),
            <React.Fragment key="x">{cancelButton}</React.Fragment>,
          )}
        </div>
      );
    }

    // Step 2 — how did you pay?
    if (draft.step === 'pay') {
      const options: Array<{ id: FuelPhotoPayment; title: string; icon: LucideIcon }> = [
        { id: 'rideshare_cash', title: 'Cash', icon: Banknote },
        { id: 'gas_card', title: 'Gas Card', icon: CreditCard },
        ...(splitEnabled ? [{ id: 'gas_card_and_cash' as const, title: 'Gas Card + Cash', icon: Wallet }] : []),
      ];
      // P0.5: never answered on this phone (no signal since sign-in) — shown, not hidden, but not chosen.
      const splitNeedsSignal = !splitEnabled && !splitKnown;
      return (
        <div>
          <StepHeader title="How did you pay?" step="Step 2 of 3" onBack={() => update({ step: 'odometer' })}>
            {signalChip}
          </StepHeader>
          {odometerSummary}
          <div className="space-y-3" role="radiogroup" aria-label="How did you pay?">
            {options.map((o) => {
              const on = draft.payment === o.id;
              return (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => choosePayment(o.id)}
                  className={`ck-glass flex min-h-[72px] w-full items-center gap-4 px-4 py-3 text-left ${on ? '!border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)]' : 'hover:bg-[var(--ck-raised)]'}`}
                >
                  <span
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border ${on ? 'border-[color-mix(in_srgb,var(--ck-mint)_45%,transparent)] ck-accent' : 'border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-text'}`}
                  >
                    <o.icon className="h-6 w-6" aria-hidden />
                  </span>
                  <span className="flex-1 text-[18px] font-semibold ck-text">{o.title}</span>
                  {on ? (
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--ck-mint)] text-[var(--ck-on-primary)]">
                      <Check className="h-4 w-4" aria-hidden />
                    </span>
                  ) : (
                    <span className="h-7 w-7 shrink-0 rounded-full border-2 border-[var(--ck-raised-border)]" aria-hidden />
                  )}
                </button>
              );
            })}
            {splitNeedsSignal ? (
              <div aria-disabled="true" className="ck-glass flex min-h-[72px] w-full items-center gap-4 px-4 py-3 opacity-60">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-text">
                  <Wallet className="h-6 w-6" aria-hidden />
                </span>
                <span className="flex-1">
                  <span className="block text-[18px] font-semibold ck-text">Gas Card + Cash</span>
                  <span className="flex items-center gap-1 text-[13px] ck-muted">
                    <CloudOff className="h-4 w-4" aria-hidden /> Needs signal to check split payment
                  </span>
                </span>
              </div>
            ) : null}
          </div>
          {buttons(
            <React.Fragment key="b">{secondary('Back to odometer', () => update({ step: 'odometer' }))}</React.Fragment>,
            <React.Fragment key="n">{primary('Next', goNextFromPay, !!draft.payment)}</React.Fragment>,
            <React.Fragment key="x">{cancelButton}</React.Fragment>,
          )}
        </div>
      );
    }

    // Step 3 — Gas Card, ready to save
    if (draft.step === 'gascard') {
      return (
        <div>
          <StepHeader title="Gas Card fill" step="Step 3 of 3" onBack={() => update({ step: 'pay' })}>
            {signalChip}
          </StepHeader>
          {odometerSummary}
          <div className="ck-glass p-5">
            <div className="flex items-center gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[color-mix(in_srgb,var(--ck-mint)_45%,transparent)] bg-[var(--ck-chip-active-bg)] ck-accent">
                <CreditCard className="h-6 w-6" aria-hidden />
              </span>
              <p className="flex flex-1 items-center gap-1 text-[18px] font-semibold ck-text">
                Paid with Gas Card
                <InfoTip label="About Gas Card fills" text="No pump photo needed. The amount and litres come from the card statement." />
              </p>
            </div>
            <div className="mt-4 space-y-3">
              {['Amount', 'Litres'].map((l) => (
                <div key={l} className="flex min-h-14 items-center justify-between gap-3 rounded-2xl border border-[var(--ck-raised-border)] px-4">
                  <span className="text-[15px] ck-muted">{l}</span>
                  <span className="text-[16px] ck-text">From statement</span>
                </div>
              ))}
            </div>
          </div>
          {buttons(
            <React.Fragment key="c">{secondary('Change how I paid', () => update({ step: 'pay' }))}</React.Fragment>,
            <React.Fragment key="s">{primary(saving ? 'Saving…' : 'Save fill', () => void save(), canSave(draft) && !saving)}</React.Fragment>,
            <React.Fragment key="x">{cancelButton}</React.Fragment>,
          )}
        </div>
      );
    }

    // Step 3 — pump or receipt (Cash, Gas Card + Cash)
    const readFromPhoto = draft.totalSource === 'photo';
    const isSplit = draft.payment === 'gas_card_and_cash';
    const photoTip = 'We read the total and litres from the pump or receipt photo. You never type them.';
    return (
      <div>
        <StepHeader title="Pump or receipt" step="Step 3 of 3" onBack={() => update({ step: 'pay' })}>
          {signalChip}
        </StepHeader>
        {odometerSummary}
        {photoBox('pump', pumpUrl, draft.hasPumpPhoto, 'Pump photo', false)}
        <div className="mt-4 grid grid-cols-2 gap-3">
          {[
            { label: 'Total (J$)', value: readFromPhoto && totalText ? `J$${totalText}` : '' },
            { label: 'Litres', value: readFromPhoto && litersText ? `${litersText} L` : '' },
          ].map((b) => (
            <div key={b.label} className="ck-glass min-w-0 p-4">
              <p className="flex min-h-6 items-center justify-between gap-1 text-[14px] ck-muted">
                {b.label}
                {b.value ? <Check className="h-5 w-5 shrink-0 ck-accent" aria-label="Read from your photo" /> : <InfoTip label={`About ${b.label.toLowerCase()}`} text={photoTip} />}
              </p>
              <p className={`mt-2 ${b.value ? 'ck-num text-[20px] font-bold ck-text [overflow-wrap:anywhere]' : 'text-[17px] ck-text'}`}>
                {b.value || 'From photo'}
              </p>
            </div>
          ))}
        </div>
        {isSplit ? <div className="mt-3">{readRow('Cash part', '', 'From statement')}</div> : null}
        {price ? (
          <p className="ck-num mt-3 inline-flex min-h-9 items-center gap-2 rounded-full border border-[var(--ck-raised-border)] px-3.5 text-[14px] ck-muted">
            <Fuel className="h-4 w-4" aria-hidden /> J${formatMoney(price)} a litre
          </p>
        ) : null}
        {draft.hasPumpPhoto && !readFromPhoto && pumpReadFailed && isOnline ? (
          <p className="mt-3 text-[14px] ck-muted" role="status">
            We'll read it after you save. Retake it if the pump screen is blurry.
          </p>
        ) : null}
        {buttons(
          <React.Fragment key="c">{secondary('Change how I paid', () => update({ step: 'pay' }))}</React.Fragment>,
          draft.hasPumpPhoto ? (
            <React.Fragment key="s">{primary(saving ? 'Saving…' : 'Save fill', () => void save(), canSave(draft) && !saving)}</React.Fragment>
          ) : (
            <React.Fragment key="t">
              {primary(
                <>
                  <Camera className="h-5 w-5" aria-hidden /> Take photo
                </>,
                () => void takePhoto('pump'),
                true,
              )}
            </React.Fragment>
          ),
          <React.Fragment key="x">{cancelButton}</React.Fragment>,
        )}
      </div>
    );
  })();

  // Where did you fuel? — asked once after Save (the fill is already on the phone); optional.
  const picked = stationAsk ? stationAsk.options.find((o) => o.id === stationPick) || null : null;
  const stationRow = (on: boolean) =>
    `flex min-h-[64px] w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left ${
      on ? 'border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)]' : 'border-[var(--ck-raised-border)] bg-[var(--ck-raised)]'
    }`;
  const stationSheet = (
    <CockpitSheet
      open={!!stationAsk}
      onOpenChange={(open) => {
        if (!open) void finishOnce(null);
      }}
      title="Where did you fuel?"
      footer={
        <>
          <button type="button" onClick={() => void finishOnce(null)} className="ck-btn ck-btn-secondary w-full">
            Skip
          </button>
          <button
            type="button"
            disabled={!stationPick}
            onClick={() => void finishOnce(stationPick === 'elsewhere' ? 'elsewhere' : picked)}
            className="ck-btn ck-btn-primary w-full"
          >
            Done
          </button>
        </>
      }
    >
      <div className="space-y-3 pt-1" role="radiogroup" aria-label="Where did you fuel?">
        {(stationAsk?.options || []).map((o) => {
          const on = stationPick === o.id;
          return (
            <button key={o.id} type="button" role="radio" aria-checked={on} onClick={() => setStationPick(o.id)} className={stationRow(on)}>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--ck-raised-border)] ck-accent">
                <MapPin className="h-5 w-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[16px] font-semibold ck-text">{o.name}</span>
                {distanceLabel(o.distanceM) ? <span className="block text-[13px] ck-accent">{distanceLabel(o.distanceM)}</span> : null}
              </span>
              {on ? <CheckCircle2 className="h-6 w-6 shrink-0 ck-accent" aria-hidden /> : null}
            </button>
          );
        })}
        <button
          type="button"
          role="radio"
          aria-checked={stationPick === 'elsewhere'}
          onClick={() => setStationPick('elsewhere')}
          className={stationRow(stationPick === 'elsewhere')}
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--ck-raised-border)] ck-muted">
            <Search className="h-5 w-5" aria-hidden />
          </span>
          <span className="flex-1 text-[16px] font-semibold ck-text">Somewhere else</span>
          {stationPick === 'elsewhere' ? <CheckCircle2 className="h-6 w-6 shrink-0 ck-accent" aria-hidden /> : null}
        </button>
      </div>
    </CockpitSheet>
  );

  return (
    <div className="w-full min-w-0 pb-8">
      {screen}
      {stationSheet}
    </div>
  );
}
