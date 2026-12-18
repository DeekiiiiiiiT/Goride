// cache-bust: force recompile — 2026-02-10
import React, { useState, useEffect, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@roam/ui';
import { Button } from '@roam/ui';
import { Input } from '@roam/ui';
import { Label } from '@roam/ui';
import { Textarea } from '@roam/ui';
import { Calendar } from '@roam/ui';
import { Popover, PopoverContent, PopoverTrigger } from '@roam/ui';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@roam/ui';
import { Badge } from '@roam/ui';
import { 
  Calendar as CalendarIcon, 
  Loader2, 
  Receipt, 
  Fuel, 
  Wrench, 
  CheckCircle2,
  Check,
  Clock,
  XCircle,
  Ticket,
  Camera,
  X,
  ChevronLeft,
  Search,
  MapPin,
  ShieldCheck
} from "lucide-react";
import { format, isValid, startOfWeek, endOfWeek, isWithinInterval, parseISO } from "date-fns";
import { cn } from '@roam/ui';
import { formatSafeDate, formatSafeTime } from '../../utils/timeUtils';
import { resolveVehicleIdForDriver } from '../../utils/resolveDriverVehicleId';
import { collectDriverAliasIds, resolveCanonicalDriverIdentity } from '@roam/types/driverIdentity';
import { toast } from "sonner";
import { useAuth } from '../../contexts/AuthContext';
import { useDriver } from '../../contexts/DriverContext';
import { useCurrentDriver } from '../../hooks/useCurrentDriver';
import { api , type MyCashToll } from '../../services/api';
import { uploadEvidenceFile } from '../../services/uploadEvidence';
import { EvidenceRetentionNotice } from '../evidence/EvidenceRetentionNotice';
import { FinancialTransaction, TransactionCategory } from '../../types/data';
import { StationProfile } from '../../types/station';
import { isTollCategory } from '../../utils/tollCategoryHelper';
import { buildCashTollQueuePayload } from '../../utils/buildCashTollQueuePayload';
import { resolveFuelEntryStationDisplay } from '../../utils/fuelStationDisplay';
import { PaymentMethodSelector, type FuelPaymentMethodSelect } from './expenses/PaymentMethodSelector';
import { GasCardSummary, type FuelPumpStep } from './expenses/GasCardSummary';
import { derivePricePerLiter } from './expenses/FuelCashInputs';
import { ReceiptUploader } from './expenses/ReceiptUploader';
import { PumpNumbersConfirm } from './expenses/PumpNumbersConfirm';
import { OdometerScanner } from './common/OdometerScanner';
import { fuelService } from '../../services/fuelService';
import { findActiveFuelCardForSession } from '../../utils/fuelCardMatch';
import type { FuelCard } from '../../types/fuel';
import { useOffline } from '../providers/OfflineProvider';
import { NeedsSignalNote, useNeedsSignal } from '../offline/NeedsSignal';
import { useSavedBlock, useSavedBlockOrg, DAYS } from '../../hooks/useSavedBlock';
import { SavedCopyNote, hasFigures } from '../offline/SavedCopyNote';
import { tollDependsOn } from '../../services/offline/tripLink';
import { offlineBlobStore } from '../../services/offlineBlobStore';
import { offlineStorage } from '../../services/offlineStorage';
import { useFuelSplitPaymentEnabled } from '../../hooks/useFuelSplitPaymentEnabled';
import { useFuelPhotoFirstEnabled } from '../../hooks/useFuelPhotoFirstEnabled';
import { FuelPhotoFlow } from './fuel-photo/FuelPhotoFlow';
import { loadFuelPhotoDraft } from './fuel-photo/fuelPhotoDraftStore';
import { FuelNeedsLookSheet, type NeedsLookFill } from './fuel-photo/FuelNeedsLookSheet';
import { FuelFillChip, FuelPhoneHeldRows, FuelPhoneWaitingCard } from './fuel-photo/FuelListBits';
import { fillChipForServerFill } from './fuel-photo/fuelPhotoFill';
import {
  buildCardSplitMetadata,
  buildCashSplitMetadata,
  validateSplitPumpAmounts,
} from '@roam/fuel-core';
import {
  evaluateFuelProximity,
  minutesAgoToApprox,
  type DriverClaimMinutesAgo,
  type FuelProximityResult,
} from '../../utils/fuelProximity';
import { calculateDistance } from '../../utils/geoUtils';

function stationPickerDistance(
  lat: number,
  lng: number,
  station: StationProfile,
): number {
  const sLat = Number(station.location?.lat);
  const sLng = Number(station.location?.lng);
  if (!Number.isFinite(sLat) || !Number.isFinite(sLng)) return Infinity;
  return calculateDistance(lat, lng, sLat, sLng);
}

interface ExpenseLoggerProps {
  /** @deprecated Prefer `mode="log"` */
  defaultOpen?: boolean;
  /** view = list only; log = start at category picker */
  mode?: 'view' | 'log';
  /** Boot resume after camera process death — open the matching capture step. */
  cameraResume?: 'odometer' | 'receipt' | 'toll' | 'fuel' | null;
  onBack?: () => void;
}

type ViewState =
  | 'list'
  | 'category_select'
  /** Fuel log, photos first (switch fuelPhotoFirstEnabled) — FuelPhotoFlow. */
  | 'photo_first'
  | 'odometer_scan'
  | 'fuel_gps_locking'
  | 'fuel_gps_retry'
  | 'fuel_station_claim'
  | 'method_select'
  | 'gas_card_details' // Gas Card only — never shares cash/pump entry_details
  | 'split_details' // Gas Card + Cash — pump photo + cash portion
  | 'entry_details'
  | 'toll_scan'
  | 'toll_review';

function initialViewForCameraResume(
  resume: ExpenseLoggerProps['cameraResume'],
): { viewState: ViewState; category: string; fuelPumpStep: FuelPumpStep } | null {
  if (!resume) return null;
  if (resume === 'toll') {
    return { viewState: 'toll_scan', category: 'Tolls', fuelPumpStep: 'photo' };
  }
  if (resume === 'odometer' || resume === 'fuel') {
    return { viewState: 'odometer_scan', category: 'Fuel', fuelPumpStep: 'photo' };
  }
  if (resume === 'receipt') {
    try {
      const raw = localStorage.getItem('roam:driver:camera-draft:receipt');
      const draft = raw ? (JSON.parse(raw) as { viewState?: string }) : null;
      if (draft?.viewState === 'split_details') {
        return { viewState: 'split_details', category: 'Fuel', fuelPumpStep: 'photo' };
      }
      if (draft?.viewState === 'gas_card_details') {
        return { viewState: 'gas_card_details', category: 'Fuel', fuelPumpStep: 'photo' };
      }
    } catch {
      /* ignore */
    }
    return { viewState: 'entry_details', category: 'Fuel', fuelPumpStep: 'photo' };
  }
  return null;
}

/** Manual "Retry GPS" taps allowed after the automatic post–odometer-scan attempt fails. */
const MAX_MANUAL_FUEL_GPS_RETRIES = 2;
/** Skip GPS enabled after this delay to avoid accidental skips. */
const FUEL_GPS_SKIP_ENABLE_MS = 3000;
/** Overall fuel/expense submit deadline (uploads + save). */
const SUBMIT_DEADLINE_MS = 90_000;

import { useGeolocation } from '../../hooks/useGeolocation';
import { loadLastOdometer, loadStations, saveLastOdometer, saveStations } from '../../services/offline/fuelSavedCopies';

interface FuelEntryState {
  odometerReading?: number;
  odometerProof?: File;
  odometerMethod?: string;
  paymentMethod?: FuelPaymentMethodSelect;
  pricePerLiter?: string;
  manualReason?: string;
  volume?: string; 
  locationMetadata?: {
    lat: number;
    lng: number;
    accuracy: number;
    /** ISO time when the phone measured the fix (not submit time). */
    timestamp?: string;
    fixAt?: string;
    ageS?: number;
    mock?: boolean;
  };
  /** Driver confirmation when GPS is outside geofence or missing. */
  driverClaim?: {
    stationId: string | null;
    stationName?: string;
    leftStation: boolean;
    minutesAgo?: number;
  };
  nearbyStationChip?: string;
  parentCompany?: string;
}

// Combined expense item for display
interface ExpenseItem {
  id: string;
  type: 'fuel' | 'toll' | 'maintenance' | 'other';
  date: Date;
  amount: number;
  description: string;
  status: string;
  station?: string;
  /** Parent company / independent station name (fuel rows). */
  stationTitle?: string;
  /** Street address under the title (fuel rows). */
  stationSubtitle?: string;
  odometer?: number;
  volume?: number;
  receiptUrl?: string;
  /** Fuel log photos-first: server photo-read state (waiting / read / needs_look). */
  photoReadStatus?: string;
  needsLookReason?: string;
  captureId?: string;
  paidWith?: string;
}

const FUEL_GRADE_OPTIONS = [
  { value: 'Gasoline_87', label: 'E-10 87' },
  { value: 'Gasoline_90', label: 'E-10 90' },
  { value: 'Diesel', label: 'Diesel' },
  { value: 'ULSD', label: 'ULSD' },
] as const;

function preferredFuelType(vehicle: { fuelSettings?: { fuelType?: string }; fuel_grade?: string; fuelGrade?: string } | undefined): string {
  const raw = String(vehicle?.fuelSettings?.fuelType || vehicle?.fuel_grade || vehicle?.fuelGrade || '');
  const text = raw.toLowerCase();
  if (!text) return '';
  if (text.includes('ulsd')) return 'ULSD';
  if (text.includes('diesel') || text.includes('ado')) return 'Diesel';
  if (/90|91|93/.test(text)) return 'Gasoline_90';
  if (text.includes('87') || text.includes('e10') || text.includes('gasoline')) return 'Gasoline_87';
  return '';
}

function FuelGradeStep({
  value,
  onChange,
  onContinue,
}: {
  value: string;
  onChange: (value: string) => void;
  onContinue?: () => void;
}) {
  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm font-semibold text-slate-900">What grade did you pump?</p>
        <p className="text-xs text-slate-500 mt-1">Pre-selected from the vehicle. Change it if the pump was different.</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {FUEL_GRADE_OPTIONS.map((option) => {
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              onClick={() => onChange(option.value)}
              className={`min-h-16 rounded-xl border px-3 text-base font-semibold ${
                selected ? 'border-emerald-600 bg-emerald-50 text-emerald-900' : 'border-slate-200 bg-white text-slate-800'
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
      {onContinue ? (
        <Button type="button" className="w-full h-12" disabled={!value} onClick={onContinue}>
          Continue
        </Button>
      ) : null}
    </div>
  );
}

export function DriverExpenses({ defaultOpen = false, mode, cameraResume = null, onBack }: ExpenseLoggerProps) {
  const { user } = useAuth();
  const { isFleetDriver } = useDriver();
  const { driverRecord } = useCurrentDriver();
  const { isOnline, addToQueue, queue, processQueue, items: outboxItems } = useOffline();
  // G3-15: Maintenance and Other are typed expenses with no offline path: online only.
  const needsSignal = useNeedsSignal();
  const onlineOnlyCategory = (c: string) => c === 'Maintenance' || c === 'Other Expenses';
  const { getLocation } = useGeolocation();
  const { enabled: fuelSplitEnabled, loading: fuelSplitLoading, known: fuelSplitKnown } = useFuelSplitPaymentEnabled();
  const isLogMode = mode === 'log' || (mode == null && defaultOpen);
  const photoFirstOn = useFuelPhotoFirstEnabled();
  const cameraBoot = initialViewForCameraResume(cameraResume);
  // After the app was closed mid-fill, the photos-first flow picks the fill back up (FO-01).
  // Any fuel resume goes there too: the older fuel form (typed numbers) never opens (12 Dec owner).
  const resumeBoot =
    photoFirstOn && cameraBoot?.category === 'Fuel'
      ? { ...cameraBoot, viewState: 'photo_first' as ViewState }
      : cameraBoot;
  const pendingFuelOffline = queue.filter(
    (q) =>
      q.type === 'SUBMIT_FUEL_EXPENSE' ||
      q.type === 'SUBMIT_GAS_CARD_ANCHOR' ||
      q.type === 'SUBMIT_SPLIT_FUEL_FILL',
  ).length;
  const [transactions, setTransactions] = useState<FinancialTransaction[]>([]);
  const [fuelEntries, setFuelEntries] = useState<any[]>([]);
  /** View screen: no list until driver picks Fuel or Tolls. */
  const [listFilter, setListFilter] = useState<'fuel' | 'toll' | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  
  // Current period (Monday to Sunday)
  const periodStart = startOfWeek(new Date(), { weekStartsOn: 1 });
  const periodEnd = endOfWeek(new Date(), { weekStartsOn: 1 });
  
  const [viewState, setViewState] = useState<ViewState>(
    resumeBoot?.viewState ?? (isLogMode ? 'category_select' : 'list'),
  );

  // Driver offline L2 (plan G2-06): this period's list is one saved block on this phone. With no
  // signal the saved list shows at once (read-only); a failed read is never "none" or "$0.00".
  const savedOrg = useSavedBlockOrg();
  const expenseBlock = useSavedBlock<ExpenseItem[]>({
    screen: 'expenses-list',
    params: { period: format(periodStart, 'yyyy-MM-dd') },
    org: savedOrg,
    maxAgeMs: 7 * DAYS,
    enabled: Boolean(user) && viewState === 'list',
    readAgainOn: `${driverRecord?.id ?? ''}|${driverRecord?.driverId ?? ''}`,
    fetcher: () => readExpenseList(),
  });
  const listFetched = hasFigures(expenseBlock);
  const loading = expenseBlock.state === 'loading';
  // Tolls still on this phone (no signal yet): shown at once, never lost from view.
  const phoneTolls: ExpenseItem[] = [];
  for (const q of queue) {
    if (q.type !== 'SUBMIT_CASH_TOLL') continue;
    const p = q.payload;
    const d = new Date(p.occurredAt);
    if (Number.isNaN(d.getTime()) || !isWithinInterval(d, { start: periodStart, end: periodEnd })) continue;
    phoneTolls.push({
      id: q.id,
      type: 'toll',
      date: d,
      amount: (Number(p.amountMinor) || 0) / 100,
      description: p.plazaName ? `Cash toll · ${p.plazaName}` : 'Cash toll',
      status: 'On this phone',
    });
  }
  const combinedExpenses: ExpenseItem[] = [...(expenseBlock.data ?? []), ...phoneTolls].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  );
  const [fuelEntry, setFuelEntry] = useState<FuelEntryState>({});
  const [tankStatus, setTankStatus] = useState<any>(null);
  /** Photos-first: the fill opened from the list because it needs a look (S10). */
  const [needsLookFill, setNeedsLookFill] = useState<NeedsLookFill | null>(null);
  
  const [isScanning, setIsScanning] = useState(false);
  const [fuelPumpStep, setFuelPumpStep] = useState<FuelPumpStep>(resumeBoot?.fuelPumpStep ?? 'photo');
  const [fuelGrade, setFuelGrade] = useState('');
  const [pumpFromOcr, setPumpFromOcr] = useState(false);

  const [date, setDate] = useState<Date>(new Date());
  const [time, setTime] = useState<string>(format(new Date(), 'HH:mm'));
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<string>(resumeBoot?.category ?? '');
  const [notes, setNotes] = useState('');
  const [odometer, setOdometer] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);

  const [merchant, setMerchant] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [plaza, setPlaza] = useState('');
  /** P1.1: when the toll photo was taken, and whether the reader filled the rest. */
  const [tollCapturedAt, setTollCapturedAt] = useState<string>('');
  const [tollReadNote, setTollReadNote] = useState<'' | 'reading' | 'later' | 'failed'>('');
  const [lane, setLane] = useState('');
  const [vehicleClass, setVehicleClass] = useState('');
  const [collector, setCollector] = useState('');
  
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  /** One save id per filled-in form: pressing Save again (no "saved" shown) updates the same record. */
  const pendingExpenseTxIdRef = useRef<string | null>(null);

  const [verifiedStations, setVerifiedStations] = useState<StationProfile[]>([]);

  const [fuelGpsManualRetriesLeft, setFuelGpsManualRetriesLeft] = useState(MAX_MANUAL_FUEL_GPS_RETRIES);
  /** True after GPS capture was exhausted; shows copy on fuel details that admin will verify location. */
  const [fuelProceedingWithoutGps, setFuelProceedingWithoutGps] = useState(false);
  const [isRetryingFuelGps, setIsRetryingFuelGps] = useState(false);
  const [fuelGpsSkipEnabled, setFuelGpsSkipEnabled] = useState(false);
  const fuelGpsLockGenRef = useRef(0);
  const [fuelProximity, setFuelProximity] = useState<FuelProximityResult | null>(null);
  const [claimMinutesAgo, setClaimMinutesAgo] = useState<DriverClaimMinutesAgo>('5_15');
  const [claimPickerOpen, setClaimPickerOpen] = useState(false);
  /** Active inventory card for Gas Card path (Roam assignment). */
  const [assignedGasCard, setAssignedGasCard] = useState<FuelCard | null>(null);
  const [gasCardLookupDone, setGasCardLookupDone] = useState(false);

  useEffect(() => {
    if (!user) return;
    if (isLogMode) {
      // Stations only needed while logging — never prefetch expense rows on view entry.
      // P0.5: a good read is saved on the phone; with no signal the saved list is used.
      api.getStations().then(data => {
        const verified = data.filter((s: any) => s.status === 'verified');
        setVerifiedStations(verified as StationProfile[]);
        void saveStations(verified);
      }).catch(async (err) => {
        console.error(err);
        setVerifiedStations((await loadStations()) as unknown as StationProfile[]);
      });
      return;
    }
    // View mode: the saved block (above) reads the period's list by itself.
  }, [user, isLogMode, driverRecord?.id, driverRecord?.driverId]);

  // P0.6: when waiting items finish sending, the open list reloads so they show without reopening.
  const waitingOnPhone = queue.length;
  const waitingBeforeRef = React.useRef(waitingOnPhone);
  useEffect(() => {
    const before = waitingBeforeRef.current;
    waitingBeforeRef.current = waitingOnPhone;
    if (waitingOnPhone < before && user) void fetchTransactions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waitingOnPhone]);

  const selectViewCategory = (next: 'fuel' | 'toll') => {
    setListFilter(next);
    if (!listFetched && !loading) {
      void fetchTransactions();
    }
  };

  const resetForm = () => {
    pendingExpenseTxIdRef.current = null;
    setAmount('');
    setCategory('');
    setNotes('');
    setOdometer('');
    setReceiptFile(null);
    setReceiptPreview(null);
    setDate(new Date());
    setTime(format(new Date(), 'HH:mm'));
    setMerchant('');
    setReferenceNumber('');
    setPlaza('');
    setLane('');
    setVehicleClass('');
    setCollector('');
    setFuelEntry({});
    setFuelGrade('');
    setFuelPumpStep('photo');
    setPumpFromOcr(false);
    setFuelGpsManualRetriesLeft(MAX_MANUAL_FUEL_GPS_RETRIES);
    setFuelProceedingWithoutGps(false);
    setIsRetryingFuelGps(false);
    setFuelGpsSkipEnabled(false);
    fuelGpsLockGenRef.current += 1;
    setAssignedGasCard(null);
    setGasCardLookupDone(false);
  };

  /** Read the period's list again (the saved copy stays until a whole new list arrives). */
  const fetchTransactions = () => expenseBlock.refresh();

  /** One whole server read of this period's fuel and toll rows; throws if any part failed. */
  const readExpenseList = async (): Promise<ExpenseItem[]> => {
    {
      const aliasIds = collectDriverAliasIds({
        id: driverRecord?.id,
        driverId: driverRecord?.driverId,
        uberDriverId: driverRecord?.uberDriverId,
        inDriveDriverId: driverRecord?.inDriveDriverId,
      });
      if (user?.id) aliasIds.push(user.id);
      const driverIds = Array.from(new Set(aliasIds.filter(Boolean)));

      const vehicleId =
        resolveVehicleIdForDriver(driverRecord, [], user?.id) ||
        driverRecord?.assignedVehicleId ||
        driverRecord?.vehicleId ||
        driverRecord?.vehicle ||
        '';
      const periodStartYmd = format(periodStart, 'yyyy-MM-dd');
      const periodEndYmd = format(periodEnd, 'yyyy-MM-dd');
      // Fuel rows are usually stamped with the auth user id (Kenny = auth.users.id).
      const fuelDriverId = user?.id || driverRecord?.id || driverRecord?.driverId || '';

      console.log('[DriverExpenses] Driver info:', {
        driverIds,
        fuelDriverId,
        vehicleId,
        periodStartYmd,
        periodEndYmd,
      });

      // Fuel GETs used to send the anon key → 401 under requireAuth(strict) and
      // Promise.all rejected, so tolls never painted either. Each leg must be resilient.
      let readFailed = false;
      const [allTx, allFuel, vehicleFuel, stationsRaw, myCashTolls] = await Promise.all([
        api.getTransactions(driverIds, { limit: 5000 }).catch(() => {
          readFailed = true;
          return [];
        }),
        api
          .getAllFuelEntries({
            driverId: fuelDriverId || undefined,
            startDate: periodStartYmd,
            endDate: periodEndYmd,
            limit: 1000,
          })
          .catch((err) => {
            console.error('[DriverExpenses] getAllFuelEntries failed', err);
            readFailed = true;
            return [] as any[];
          }),
        vehicleId
          ? api
              .getFuelEntriesByVehicle(String(vehicleId), {
                startDate: periodStartYmd,
                endDate: periodEndYmd,
                limit: 1000,
              })
              .catch((err) => {
                console.error('[DriverExpenses] getFuelEntriesByVehicle failed', err);
                return [] as any[];
              })
          : Promise.resolve([] as any[]),
        api.getStations().catch(() => [] as StationProfile[]),
        // P1.1: cash tolls logged from this phone (toll system), incl. held ones and Fleet's answer.
        api.getMyCashTolls(periodStartYmd, periodEndYmd).catch((err) => {
          console.error('[DriverExpenses] getMyCashTolls failed', err);
          readFailed = true;
          return [] as MyCashToll[];
        }),
      ]);

      const verifiedForDisplay = ((stationsRaw || []) as StationProfile[]).filter(
        (s) => s.status === 'verified',
      );
      setVerifiedStations(verifiedForDisplay);
      
      console.log('[DriverExpenses] Fetched all fuel entries:', allFuel?.length || 0);
      console.log('[DriverExpenses] Fetched vehicle fuel entries:', vehicleFuel?.length || 0);
      
      if (allFuel?.length > 0) {
        console.log('[DriverExpenses] Sample fuel entry:', {
          id: allFuel[0].id,
          driverId: allFuel[0].driverId,
          vehicleId: allFuel[0].vehicleId,
          date: allFuel[0].date,
          amount: allFuel[0].amount ?? allFuel[0].cost,
          station: allFuel[0].station || allFuel[0].location,
        });
      }
      
      // Filter transactions for expenses
      const myTx = (allTx || []).filter((t: FinancialTransaction) => 
        t.type === 'Expense'
      );
      setTransactions(myTx);
      
      // Combine fuel entries from both sources (deduplicate by ID)
      const fuelMap = new Map<string, any>();
      
      // Add vehicle-specific fuel entries first (most reliable)
      (vehicleFuel || []).forEach((f: any) => {
        if (f.id) fuelMap.set(f.id, f);
      });
      
      // Add entries matching by any known driver alias (auth / fleet / rideshare ids)
      (allFuel || []).forEach((f: any) => {
        if (f.id && !fuelMap.has(f.id)) {
          const entryDriverId = String(f.driverId || f.driver_id || '').trim();
          const driverIdMatch =
            !entryDriverId ||
            driverIds.length === 0 ||
            driverIds.some((id) => id === entryDriverId);
          if (driverIdMatch) {
            fuelMap.set(f.id, f);
          }
        }
      });
      
      console.log('[DriverExpenses] Total unique fuel entries for driver:', fuelMap.size);
      
      // Filter by current period
      const myFuel = Array.from(fuelMap.values()).filter((f: any) => {
        const entryDate = f.date ? parseISO(String(f.date).slice(0, 10)) : (f.createdAt ? new Date(f.createdAt) : null);
        if (!entryDate || isNaN(entryDate.getTime())) {
          console.log('[DriverExpenses] Skipping entry with invalid date:', f.id, f.date);
          return false;
        }
        
        const inPeriod = isWithinInterval(entryDate, { start: periodStart, end: periodEnd });
        if (inPeriod) {
          console.log('[DriverExpenses] Matched fuel entry for period:', f.id, f.date, f.station || f.location);
        }
        return inPeriod;
      });
      
      console.log('[DriverExpenses] Fuel entries for current period:', myFuel.length);
      setFuelEntries(myFuel);

      /** KV fuel anchors point back at the financial `Expense` row; listing both duplicates the same fill-up. */
      const linkedFuelTransactionIds = new Set<string>();
      myFuel.forEach((f: any) => {
        const m =
          f?.metadata && typeof f.metadata === 'object'
            ? (f.metadata as Record<string, unknown>)
            : {};
        for (const v of [
          f?.transactionId,
          f?.transaction_id,
          m.originalTransactionId,
          m.original_transaction_id,
          m.transactionId,
          m.transaction_id,
        ]) {
          if (v != null && String(v).trim()) linkedFuelTransactionIds.add(String(v).trim());
        }
      });

      /** Approved/rejected fuel expenses duplicate `myFuel` rows when the API omits link fields on fuel_entry. */
      const fuelExpenseMirror = (t: FinancialTransaction): boolean => {
        const c = (t.category || '').toLowerCase();
        if (c.includes('fuel') && !c.includes('credit')) return true;
        const d = `${t.merchant || ''} ${t.description || ''}`.toLowerCase();
        return d.includes('fuel expense') || d.includes('fuel:') || d.includes('fuel —');
      };

      const txAmountAbs = (t: FinancialTransaction) => Math.abs(Number(t.amount) || 0);

      const fuelLogOverlapsExpense = (t: FinancialTransaction, txDate: Date): boolean => {
        const tDay = format(txDate, 'yyyy-MM-dd');
        const a = txAmountAbs(t);
        return myFuel.some((f: any) => {
          let fd = '';
          if (f.date) {
            const raw = f.date as string | Date;
            fd =
              typeof raw === 'string'
                ? raw.split('T')[0]
                : format(raw instanceof Date ? raw : parseISO(String(raw)), 'yyyy-MM-dd');
          }
          const fa = Math.abs(Number(f.amount ?? f.cost ?? 0));
          return fd === tDay && Math.abs(fa - a) < 0.02;
        });
      };
      
      // Combine into unified expense items for display
      const combined: ExpenseItem[] = [];
      
      // Add fuel entries — fleet.fuel_entries stores money in `amount` (cost is legacy KV).
      myFuel.forEach((f: any) => {
        const splitRole = f.metadata?.splitRole || f.splitRole;
        const isSplit = typeof (f.metadata?.fillGroupId || f.fillGroupId) === 'string' &&
          String(f.metadata?.fillGroupId || f.fillGroupId).length > 0;
        const splitLabel =
          splitRole === 'cash'
            ? 'Gas Card + Cash · cash portion'
            : splitRole === 'card'
              ? 'Gas Card + Cash · card (pending statement)'
              : isSplit
                ? 'Gas Card + Cash · split fill'
                : null;
        const spend = Math.abs(Number(f.amount ?? f.cost ?? 0) || 0);
        // P0.6: a photo-first Gas Card fill has no numbers until the card statement — not "$0.00 · 0L".
        const gasCardAwaitingStatement =
          !splitLabel &&
          spend === 0 &&
          /gas_card|company_card/i.test(String(f.paymentSource ?? f.metadata?.paymentSource ?? ''));
        const stationDisplay = resolveFuelEntryStationDisplay(f, verifiedForDisplay);
        const stationTitle = stationDisplay.title;
        const stationSubtitle =
          stationDisplay.subtitle !== 'No GPS metadata' ? stationDisplay.subtitle : undefined;
        combined.push({
          id: f.id,
          type: 'fuel',
          date: f.date ? parseISO(String(f.date).slice(0, 10)) : new Date(f.createdAt),
          amount: spend,
          description: splitLabel
            ? `${splitLabel} — ${stationTitle}`
            : gasCardAwaitingStatement
              ? 'Gas Card · amount from statement'
              : stationTitle,
          status: f.auditStatus || f.status || 'pending',
          station: f.station || f.stationName || stationTitle,
          stationTitle: gasCardAwaitingStatement ? 'Gas Card · amount from statement' : stationTitle,
          stationSubtitle,
          odometer: f.odometer || f.odometerReading,
          volume: Number(f.volume || f.liters) > 0 ? f.volume || f.liters : undefined,
          receiptUrl: f.receiptUrl,
          ...(gasCardAwaitingStatement ? { photoReadStatus: 'waiting' as const } : {}),
        });
      });
      
      // Add expense transactions for current period (fuel ledger mirrors: hide — fuel log rows are canonical)
      myTx.forEach((t: FinancialTransaction) => {
        if (linkedFuelTransactionIds.has(String(t.id))) return;

        const txDate = t.date ? new Date(t.date) : (t.createdAt ? new Date(t.createdAt) : null);
        if (!txDate) return;

        if (!isWithinInterval(txDate, { start: periodStart, end: periodEnd })) return;

        if (fuelExpenseMirror(t)) {
          const st = String(t.status || 'pending').toLowerCase().trim();
          if (st !== 'pending') return;
          if (fuelLogOverlapsExpense(t, txDate)) return;
        }

        const isToll = isTollCategory(t.category) || String(t.category || '').toLowerCase().includes('toll');
        const isMaintenance = t.category?.toLowerCase().includes('maintenance') || 
                             t.category?.toLowerCase().includes('service') ||
                             t.category?.toLowerCase().includes('repair');
        const isFuelExpense = fuelExpenseMirror(t);
        const splitMeta = t.metadata as Record<string, unknown> | undefined;
        const isSplitTx =
          typeof splitMeta?.fillGroupId === 'string' && String(splitMeta.fillGroupId).length > 0;
        const baseDesc = t.merchant || t.description || t.category || 'Expense';
        // P0.5: a Gas Card + Cash fill saved with no signal, still waiting for its pump numbers.
        // Fleet finishes it if the photo can't be read, so the driver never sees "Needs a look" here.
        // The older kept row for a refused phone split is Fleet's to finish too; once made it is Void.
        const refusedSplit = splitMeta?.refusedKind === 'split';
        if (refusedSplit && String(t.status || '').toLowerCase() === 'void') return;
        const waitingSplit = splitMeta?.splitWaitingForRead === true || refusedSplit;
        const waitingSplitLooked = waitingSplit && (refusedSplit || splitMeta?.photoReadStatus === 'needs_look');
        
        combined.push({
          id: t.id,
          type: isFuelExpense ? 'fuel' : (isToll ? 'toll' : (isMaintenance ? 'maintenance' : 'other')),
          date: txDate,
          amount: Math.abs(Number(t.amount) || 0),
          description: waitingSplit
            ? waitingSplitLooked
              ? 'Gas Card + Cash · fleet will check'
              : 'Gas Card + Cash · reading photo'
            : isSplitTx
            ? `Gas Card + Cash · cash portion — ${baseDesc}`
            : baseDesc,
          status: t.status || 'pending',
          receiptUrl: t.receiptUrl,
          ...(isFuelExpense && splitMeta?.captureId
            ? {
                photoReadStatus: waitingSplit ? 'waiting' : String(splitMeta.photoReadStatus || ''),
                needsLookReason: splitMeta.needsLookReason ? String(splitMeta.needsLookReason) : undefined,
                captureId: String(splitMeta.captureId),
                odometer: Number((t as unknown as { odometer?: number }).odometer) || undefined,
                volume: Number(splitMeta.fuelVolume) || undefined,
                paidWith: String(t.paymentMethod || '').toLowerCase().includes('card') ? 'Gas Card' : 'Cash',
              }
            : {}),
        });
      });
      
      // P1.1: the driver's cash tolls with plain words for where each one stands.
      const TOLL_STATE_TEXT: Record<MyCashToll['state'], string> = {
        logged: 'Logged',
        added: 'Added',
        fleet_will_check: 'Fleet will check',
        not_added: 'Not added',
      };
      for (const t of myCashTolls) {
        const d = new Date(t.occurredAt);
        if (Number.isNaN(d.getTime())) continue;
        const what = t.plaza ? `Cash toll · ${t.plaza}` : 'Cash toll';
        combined.push({
          id: t.id,
          type: 'toll',
          date: d,
          amount: (Number(t.amountMinor) || 0) / 100,
          description: t.state === 'not_added' && t.note ? `${what} — ${t.note}` : what,
          status: TOLL_STATE_TEXT[t.state] || 'Logged',
          receiptUrl: t.receiptUrl || undefined,
        });
      }
      // A part that failed would make a short list look whole: keep the saved copy instead.
      if (readFailed) throw new Error('expense_list_read_failed');

      // Sort by date descending; plan 6: at most 200 rows are kept.
      combined.sort((a, b) => b.date.getTime() - a.date.getTime());
      return combined.slice(0, 200);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setReceiptFile(file);
      const reader = new FileReader();
      reader.onload = (e) => setReceiptPreview(e.target?.result as string);
      reader.readAsDataURL(file);

      // Fuel: pump display OCR (amount + liters). Other categories: generic receipt OCR.
      if (category === 'Fuel') {
        const isSplitPump = fuelEntry.paymentMethod === 'gas_card_and_cash';
        setIsScanning(true);
        setPumpFromOcr(false);
        toast.info("Reading pump display...", { duration: 2000 });
        try {
          const data = await api.processFuelReceipt(file);
          let gotOcr = false;
          if (data?.amount != null) {
            setAmount(String(data.amount));
            gotOcr = true;
          }
          if (data?.liters != null) {
            setFuelEntry(prev => ({
              ...prev,
              volume: String(data.liters),
              pricePerLiter: data.amount && data.liters
                ? String(Number((Number(data.amount) / Number(data.liters)).toFixed(2)))
                : prev.pricePerLiter,
            }));
            gotOcr = true;
          }
          if (data?.stationName) setMerchant(data.stationName);
          setPumpFromOcr(gotOcr);
          // Split fills: the gas card statement gives the grade, so skip that step.
          setFuelPumpStep(isSplitPump ? 'confirm' : 'grade');
          toast.success(
            gotOcr
              ? "Review the numbers from your photo"
              : isSplitPump
                ? "Photo saved — confirm the pump numbers"
                : "Photo saved — choose the grade, then confirm the pump numbers",
          );
        } catch (error) {
          console.error("Pump scan error:", error);
          setPumpFromOcr(false);
          setFuelPumpStep(isSplitPump ? 'confirm' : 'grade');
          toast.error(
            isSplitPump
              ? "Could not read pump. Enter total and liters."
              : "Could not read pump. Choose the grade, then enter total and liters.",
          );
        } finally {
          setIsScanning(false);
        }
        return;
      }

      setIsScanning(true);
      toast.info("Analyzing receipt...", { duration: 2000 });
      
      try {
        const { data } = await api.scanReceipt(file);
        
        if (data) {
           if (data.amount) setAmount(data.amount.toString());
           
           if (data.date) {
               const parts = data.date.split('-');
               if (parts.length === 3) {
                   const y = parseInt(parts[0]);
                   const m = parseInt(parts[1]) - 1; 
                   const d = parseInt(parts[2]);
                   if (y > 2000) {
                        const localDate = new Date(y, m, d);
                        if (isValid(localDate)) {
                            setDate(localDate);
                        }
                   }
               }
           }

           if (data.time) {
                let timeStr = data.time;
                if (timeStr.length > 5) {
                    timeStr = timeStr.substring(0, 5);
                }
                setTime(timeStr);
           } else if (!data.time && data.date) {
                setTime("12:00");
           }
           
           if (data.type) {
               const t = data.type.toLowerCase();
               if (t.includes('fuel')) setCategory('Fuel');
               else if (t.includes('service') || t.includes('repair') || t.includes('maintenance')) setCategory('Maintenance');
               else if (t.includes('toll')) setCategory('Tolls');
               else setCategory('Other Expenses');
           }
           
           setMerchant(data.merchant || '');
           setPlaza(data.plaza || '');
           setLane(data.lane || '');
           setVehicleClass(data.vehicleClass || '');
           setReferenceNumber(data.receiptNumber || '');
           setCollector(data.collector || '');
           
           if (data.notes) setNotes(data.notes);
           
           toast.success("Receipt details extracted!");
        }
      } catch (error) {
          console.error("Scan error:", error);
          toast.error("Couldn't read the receipt. Your fleet reads the amount from the photo.");
      } finally {
          setIsScanning(false);
      }
    }
  };

  const tollScanGenRef = useRef(0);

  /**
   * P1.1 (plan 5.2): the photo opens the review at once. Date and time start at the moment the
   * photo was taken. The driver never types the amount (phone checklist, 18 Dec): with signal the
   * reader fills it here; otherwise the server reads the photo when it sends, and Fleet types it if
   * the photo can't be read. No signal → nothing is lost.
   */
  const processTollPhotoFile = async (file: File) => {
    setReceiptFile(file);
    const reader = new FileReader();
    reader.onload = (ev) => setReceiptPreview(ev.target?.result as string);
    reader.readAsDataURL(file);

    const capturedAt = new Date();
    setTollCapturedAt(capturedAt.toISOString());
    setDate(capturedAt);
    setTime(format(capturedAt, 'HH:mm'));
    setSubmitError(null);
    setViewState('toll_review');

    const scanGen = ++tollScanGenRef.current;
    if (!isOnline) {
      setTollReadNote('later');
      return;
    }
    setTollReadNote('reading');
    try {
      const { data } = await api.scanReceipt(file);
      if (scanGen !== tollScanGenRef.current) return;
      if (!data) {
        setTollReadNote('failed');
        return;
      }
      const keep = (prev: string, next: unknown) => (prev.trim() ? prev : next == null ? '' : String(next));
      if (Number(data.amount) > 0) setAmount(String(data.amount));
      setPlaza((prev) => keep(prev, data.plaza));
      setLane((prev) => keep(prev, data.lane));
      setVehicleClass((prev) => keep(prev, data.vehicleClass));
      setReferenceNumber((prev) => keep(prev, data.receiptNumber));
      setCollector((prev) => keep(prev, data.collector));
      setMerchant((prev) => keep(prev, data.merchant));
      if (data.notes) setNotes((prev) => keep(prev, data.notes));
      setTollReadNote('');
    } catch (error) {
      if (scanGen !== tollScanGenRef.current) return;
      console.warn('[DriverExpenses] toll read failed:', error);
      setTollReadNote(isOnline ? 'failed' : 'later');
    }
  };

  const openTollCamera = async () => {
    const { captureNativePhoto, saveCameraDraft, clearCameraDraft } = await import('../../utils/nativePhotoCapture');
    saveCameraDraft('toll', { viewState: 'toll_scan' });
    const file = await captureNativePhoto('toll');
    if (file) {
      clearCameraDraft('toll');
      await processTollPhotoFile(file);
    }
  };

  // Toll restore parity with odometer/receipt — apply stashed photo after camera kill.
  useEffect(() => {
    if (viewState !== 'toll_scan') return;
    let unsub: (() => void) | undefined;
    let cancelled = false;
    void import('../../utils/nativePhotoCapture').then(
      ({ registerCaptureHandler, consumeRestoredPhoto, clearCameraDraft }) => {
        if (cancelled) return;
        unsub = registerCaptureHandler('toll', (file) => {
          toast.message('We saved your draft after the camera closed.');
          clearCameraDraft('toll');
          void processTollPhotoFile(file);
        });
        void consumeRestoredPhoto('toll').then((file) => {
          if (cancelled || !file) return;
          toast.message('We saved your draft after the camera closed.');
          clearCameraDraft('toll');
          void processTollPhotoFile(file);
        });
      },
    );
    return () => {
      cancelled = true;
      unsub?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewState]);

  const constructTransactionPayload = (
    baseTx: Partial<FinancialTransaction>, 
    receiptUrl: string, 
    odometerProofUrl: string,
    opts?: { cashAmountOverride?: number; splitMeta?: Record<string, unknown> },
  ): Partial<FinancialTransaction> => {
    const isGasCard = category === 'Fuel' && fuelEntry.paymentMethod === 'gas_card';
    const isSplit = category === 'Fuel' && fuelEntry.paymentMethod === 'gas_card_and_cash';
    const isFuel = category === 'Fuel';

    // Cash + gas card both store real pump total (negative expense); split uses cash portion only.
    const cashAmt =
      opts?.cashAmountOverride != null
        ? opts.cashAmountOverride
        : parseFloat(amount || '0');
    let finalAmount = -Math.abs(cashAmt);
    // Maintenance / Other: the driver never types the amount (owner, 18 Dec). Unread → 0, and
    // Fleet types it from the receipt photo when approving.
    if (!isFuel && !(parseFloat(amount || '0') > 0)) finalAmount = 0;

    let methodStr = 'Cash'; 
    if (isFuel) {
        methodStr = isGasCard
          ? 'Gas Card'
          : isSplit || fuelEntry.paymentMethod === 'rideshare_cash'
            ? 'RideShare Cash'
            : 'Cash';
    }

    const finalOdometer = isFuel ? fuelEntry.odometerReading : (odometer ? parseInt(odometer) : undefined);

    const rawAmount = Math.abs(cashAmt);
    // Pump flow: liters typed/OCR'd; $/L = total ÷ liters (split uses full pump total for $/L)
    const pumpForPrice = isSplit ? parseFloat(amount || '0') : rawAmount;
    let calculatedVolume = fuelEntry.volume ? parseFloat(fuelEntry.volume) : undefined;
    let fuelPrice = derivePricePerLiter(
      isSplit ? amount : String(rawAmount),
      fuelEntry.volume || '',
    ) ?? undefined;
    if (fuelPrice == null && fuelEntry.pricePerLiter) {
      const parsed = parseFloat(fuelEntry.pricePerLiter);
      if (parsed > 0) fuelPrice = parsed;
    }
    if (isFuel && calculatedVolume != null && !(calculatedVolume > 0) && fuelPrice && fuelPrice > 0 && pumpForPrice > 0) {
      calculatedVolume = Number((pumpForPrice / fuelPrice).toFixed(2));
    }

    const metadata = {
        plaza,
        lane,
        vehicleClass,
        collector,
        fuelVolume: calculatedVolume,
        pricePerLiter: fuelPrice,
        odometerMethod: (isFuel) ? fuelEntry.odometerMethod : undefined,
        odometerProofUrl: (isFuel) ? odometerProofUrl : undefined,
        odometerManualReason: (isFuel) ? fuelEntry.manualReason : undefined,
        locationMetadata: fuelEntry.locationMetadata,
        driverClaim: isFuel ? fuelEntry.driverClaim : undefined,
        parentCompany: fuelEntry.parentCompany,
        paymentSource: isFuel
          ? (isGasCard
              ? 'company_card'
              : (isSplit || fuelEntry.paymentMethod === 'rideshare_cash'
                  ? 'rideshare_cash'
                  : 'driver_cash'))
          : undefined,
        // Gas card and split fills: the card statement fills this in later.
        fuelType: isFuel && !isGasCard && !isSplit ? fuelGrade || undefined : undefined,
        needsLogReview: (isFuel && fuelEntry.odometerMethod && fuelEntry.odometerMethod !== 'ai_verified') ? true : undefined,
        logReviewReason: (isFuel && fuelEntry.odometerMethod === 'photo_review')
            ? 'AI scan failed — odometer photo pending admin review'
            : (isFuel && fuelEntry.odometerMethod === 'manual_override')
                ? 'Manual odometer override — pending admin verification'
                : undefined,
        ...(opts?.splitMeta || {}),
        ...(!isFuel ? { amountFrom: parseFloat(amount || '0') > 0 ? 'receipt_photo' : 'fleet_to_read' } : {}),
    };

    return {
        ...baseTx,
        amount: finalAmount,
        paymentMethod: methodStr as any,
        odometer: finalOdometer,
        metadata: metadata as any,
        receiptUrl: receiptUrl
    };
  };

  const parseLocalDate = (dateStr: string): Date => {
    const [year, month, day] = dateStr.split('-').map(Number);
    return new Date(year, month - 1, day);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    console.log('[DriverExpenses] handleSubmit fired from form onSubmit');
    e.preventDefault();
    setSubmitError(null);
    await doSubmit();
  };

  const doSubmit = async () => {
    console.log('[DriverExpenses] doSubmit called, isSubmitting:', isSubmitting);
    if (isSubmitting) {
      console.log('[DriverExpenses] BLOCKED — isSubmitting is already true');
      return;
    }
    
    if (!category || !date) {
      const msg = "Please fill in all required fields";
      console.log('[DriverExpenses] Validation fail:', msg);
      setSubmitError(msg);
      toast.error(msg);
      return;
    }

    if (category === 'Tolls') {
      if (!receiptFile) {
        const msg = 'Take a photo of the toll receipt first';
        setSubmitError(msg);
        toast.error(msg);
        return;
      }
      // The amount comes from the photo only; none yet = read when it sends (or by Fleet).
      const tollAmt = parseFloat(amount || '0');
      setIsSubmitting(true);
      try {
        // P1.1: the car at capture comes from this phone (no server wait at the toll booth).
        const capturedVehicleId =
          resolveVehicleIdForDriver(driverRecord, [], user?.id) || driverRecord?.assignedVehicleId || undefined;
        const ymd = isValid(date) ? format(date, 'yyyy-MM-dd') : format(new Date(), 'yyyy-MM-dd');
        const timeStr = time ? `${time}:00` : format(new Date(), 'HH:mm:ss');
        const occurredAt = `${ymd}T${timeStr}-05:00`;
        const receiptBlobKey = `toll-receipt-${crypto.randomUUID()}`;
        await offlineBlobStore.put(receiptBlobKey, receiptFile);
        const queuePayload = buildCashTollQueuePayload({
          occurredAt,
          amountMinor: Number.isFinite(tollAmt) && tollAmt > 0 ? Math.round(tollAmt * 100) : 0,
          plaza,
          lane,
          collector,
          vehicleClass,
          receiptNumber: referenceNumber,
          notes,
          merchant,
          listDateLabel: format(date, 'MMM d'),
          receiptBlobKey,
          receiptFileName: receiptFile.name,
          receiptMimeType: receiptFile.type,
          vehicleId: capturedVehicleId,
          vehiclePlate: driverRecord?.assignedVehiclePlate || undefined,
          capturedAt: tollCapturedAt || new Date().toISOString(),
        });
        // The item id is the submission id the server sees, so a re-send is booked once.
        const tollItemId = crypto.randomUUID();
        await addToQueue(
          { type: 'SUBMIT_CASH_TOLL', payload: queuePayload },
          // A trip not sent yet goes first (plan 5.4).
          { id: tollItemId, capturedAt: Date.parse(tollCapturedAt) || undefined, dependsOn: tollDependsOn(outboxItems ?? []) },
        );
        toast.success(isOnline ? 'Toll saved — sending now' : 'Toll saved on this phone');
        setViewState('list');
        resetForm();
        if (isOnline) void processQueue();
      } catch (err) {
        console.error('[DriverExpenses] Toll queue failed:', err);
        toast.error(err instanceof Error ? err.message : 'Could not save toll');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    const isGasCardFuel = category === 'Fuel' && fuelEntry.paymentMethod === 'gas_card';
    const isSplitFuel = category === 'Fuel' && fuelEntry.paymentMethod === 'gas_card_and_cash';

    // ——— Split: Gas Card + Cash (atomic two-row write) ———
    if (isSplitFuel) {
      if (viewState !== 'split_details') {
        setViewState('split_details');
      }
      if (!fuelEntry.odometerReading || fuelEntry.odometerReading <= 0) {
        const msg = 'Odometer reading is required';
        setSubmitError(msg);
        toast.error(msg);
        return;
      }
      if (!fuelEntry.odometerProof && fuelEntry.odometerMethod !== 'manual_override') {
        const msg = 'Odometer photo is required for split fills';
        setSubmitError(msg);
        toast.error(msg);
        setViewState('odometer_scan');
        return;
      }
      if (!assignedGasCard) {
        const msg = 'No Active gas card assigned to you. Contact your fleet manager.';
        setSubmitError(msg);
        toast.error(msg);
        return;
      }
      if (!receiptFile) {
        const msg = 'Pump display photo is required';
        setSubmitError(msg);
        toast.error(msg);
        setFuelPumpStep('photo');
        return;
      }
      const splitCheck = validateSplitPumpAmounts(amount, fuelEntry.volume || '');
      if (!splitCheck.ok) {
        setSubmitError(splitCheck.error);
        toast.error(splitCheck.error);
        return;
      }

      const fillGroupId = crypto.randomUUID();
      const cashMeta = buildCashSplitMetadata({
        fillGroupId,
        splitPumpTotal: splitCheck.pumpTotal,
      });
      const cardMeta = buildCardSplitMetadata({
        fillGroupId,
        splitPumpTotal: splitCheck.pumpTotal,
      });

      const buildSplitPayloads = async (odometerProofUrl: string, receiptUrl: string) => {
        const vehicles = await api.getVehicles().catch(() => []);
        const resolvedVehicleId = resolveVehicleIdForDriver(driverRecord, vehicles, user?.id);
        const { driverId: canonicalDriverId, driverName: canonicalDriverName } = resolveCanonicalDriverIdentity(
          driverRecord,
          { id: user?.id, name: user?.user_metadata?.name, email: user?.email },
        );
        const now = new Date();
        const ymd = isValid(date) ? format(date, 'yyyy-MM-dd') : format(now, 'yyyy-MM-dd');
        const timeStr = time ? `${time}:00` : format(now, 'HH:mm:ss');
        const cashTxId = crypto.randomUUID();
        const cardEntryId = crypto.randomUUID();

        const cashTransaction = constructTransactionPayload(
          {
            id: cashTxId,
            date: ymd,
            time: timeStr,
            category: 'Fuel',
            type: 'Expense',
            status: 'Pending',
            description: `Fuel (split — cash pending statement) — ${merchant || 'Pump'}`,
            driverId: canonicalDriverId || user?.id,
            driverName: canonicalDriverName,
            vehicleId: resolvedVehicleId,
            notes,
          } as any,
          receiptUrl,
          odometerProofUrl,
          { cashAmountOverride: 0, splitMeta: cashMeta as any },
        );

        const cardFuelEntry = {
          id: cardEntryId,
          date: ymd,
          time: timeStr,
          cardId: assignedGasCard.id,
          vehicleId: resolvedVehicleId,
          driverId: canonicalDriverId || user?.id,
          driverName: canonicalDriverName,
          amount: 0,
          liters: 0,
          odometer: fuelEntry.odometerReading,
          odometerImageUrl: odometerProofUrl || undefined,
          type: 'Manual_Entry',
          entryMode: 'Anchor',
          paymentSource: 'Gas_Card',
          entrySource: 'driver-portal',
          reconciliationStatus: 'Pending',
          metadata: {
            ...cardMeta,
            awaitingCardStatement: true,
            odometerMethod: fuelEntry.odometerMethod,
            odometerProofUrl: odometerProofUrl || undefined,
            locationMetadata: fuelEntry.locationMetadata,
            driverClaim: fuelEntry.driverClaim,
            parentCompany: fuelEntry.parentCompany,
            paymentSource: 'company_card',
            countsInFuelSpend: false,
            countsInFuelVolume: false,
          },
        };

        return { cashTransaction, cardFuelEntry, fillGroupId };
      };

      const queueSplitOffline = async () => {
        const entryId = crypto.randomUUID();
        const odometerBlobKey = fuelEntry.odometerProof ? `fuel-odo-${entryId}` : undefined;
        const receiptBlobKey = receiptFile ? `fuel-rcpt-${entryId}` : undefined;
        if (odometerBlobKey && fuelEntry.odometerProof) {
          await offlineBlobStore.put(odometerBlobKey, fuelEntry.odometerProof);
        }
        if (receiptBlobKey && receiptFile) {
          await offlineBlobStore.put(receiptBlobKey, receiptFile);
        }
        const { cashTransaction, cardFuelEntry, fillGroupId: gid } = await buildSplitPayloads('', '');
        await addToQueue({
          type: 'SUBMIT_SPLIT_FUEL_FILL',
          payload: {
            fillGroupId: gid,
            cashTransaction,
            cardFuelEntry,
            odometerBlobKey,
            receiptBlobKey,
            odometerFileName: fuelEntry.odometerProof?.name,
            receiptFileName: receiptFile?.name,
            odometerMimeType: fuelEntry.odometerProof?.type,
            receiptMimeType: receiptFile?.type,
            label: `Gas Card + Cash — ${format(date, 'MMM d')}`,
          },
        });
        toast.success("Split fill saved on this phone — will send when you're back online");
        setViewState('list');
        resetForm();
      };

      if (!isOnline) {
        setIsSubmitting(true);
        try {
          await queueSplitOffline();
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Could not save split fill offline');
        } finally {
          setIsSubmitting(false);
        }
        return;
      }

      setIsSubmitting(true);
      let submitTimedOut = false;
      const submitDeadline = setTimeout(() => {
        submitTimedOut = true;
        setIsSubmitting(false);
        const msg = 'Save timed out. Check your connection and try again.';
        setSubmitError(msg);
        toast.error(msg);
      }, SUBMIT_DEADLINE_MS);
      try {
        let odometerProofUrl = '';
        let receiptUrl = '';
        if (fuelEntry.odometerProof) {
          const uploadRes = await uploadEvidenceFile(fuelEntry.odometerProof, {
            evidenceType: 'odometer_proof',
            sourceType: 'fuel_entry',
            sourceId: crypto.randomUUID(),
            retentionClass: 'ephemeral',
            parentStatus: 'Pending',
          });
          if (submitTimedOut) return;
          odometerProofUrl = uploadRes.url;
        }
        if (receiptFile) {
          const uploadRes = await uploadEvidenceFile(receiptFile, {
            evidenceType: 'fuel_receipt',
            sourceType: 'transaction',
            sourceId: crypto.randomUUID(),
            retentionClass: 'ephemeral',
            parentStatus: 'Pending',
          });
          if (submitTimedOut) return;
          receiptUrl = uploadRes.url;
        }
        const payloads = await buildSplitPayloads(odometerProofUrl, receiptUrl);
        if (submitTimedOut) return;
        await fuelService.saveSplitFill(payloads);
        if (submitTimedOut) return;
        toast.success('Pump logged; cash will be set when the gas card statement arrives');
        setViewState('list');
        resetForm();
        fetchTransactions();
      } catch (err) {
        if (submitTimedOut) return;
        console.error('[DriverExpenses] Split fill submit error:', err);
        const errMsg = err instanceof Error ? err.message : String(err);
        if (/failed to fetch|network|timeout|offline|load failed|aborted/i.test(errMsg)) {
          try {
            await queueSplitOffline();
            return;
          } catch { /* fall through */ }
        }
        setSubmitError(errMsg);
        toast.error(errMsg || 'Failed to save split fill');
      } finally {
        clearTimeout(submitDeadline);
        if (!submitTimedOut) setIsSubmitting(false);
      }
      return;
    }

    // ——— Gas Card: odometer-only Roam anchor (no pump / no reimbursement tx) ———
    if (isGasCardFuel) {
      // Belt-and-suspenders: never apply cash pump validation to Gas Card
      if (viewState !== 'gas_card_details') {
        setViewState('gas_card_details');
      }
      if (!fuelEntry.odometerReading || fuelEntry.odometerReading <= 0) {
        const msg = "Odometer reading is required";
        setSubmitError(msg);
        toast.error(msg);
        return;
      }
      if (!fuelEntry.odometerProof && fuelEntry.odometerMethod !== 'manual_override') {
        const msg = "Odometer photo is required for Gas Card fills";
        setSubmitError(msg);
        toast.error(msg);
        setViewState('odometer_scan');
        return;
      }
      if (!assignedGasCard) {
        const msg = "No Active gas card assigned to you. Contact your fleet manager.";
        setSubmitError(msg);
        toast.error(msg);
        return;
      }

      const queueGasCardOffline = async () => {
        const entryId = crypto.randomUUID();
        const vehicles = await api.getVehicles().catch(() => []);
        const resolvedVehicleId = resolveVehicleIdForDriver(driverRecord, vehicles, user?.id);
        const { driverId: canonicalDriverId } = resolveCanonicalDriverIdentity(
          driverRecord,
          { id: user?.id, name: user?.user_metadata?.name, email: user?.email },
        );
        const odometerBlobKey = fuelEntry.odometerProof ? `fuel-odo-${entryId}` : undefined;
        if (odometerBlobKey && fuelEntry.odometerProof) {
          await offlineBlobStore.put(odometerBlobKey, fuelEntry.odometerProof);
        }
        const now = new Date();
        const fuelEntryPayload = {
          id: entryId,
          date: isValid(date) ? format(date, 'yyyy-MM-dd') : format(now, 'yyyy-MM-dd'),
          time: time ? `${time}:00` : format(now, 'HH:mm:ss'),
          cardId: assignedGasCard.id,
          vehicleId: resolvedVehicleId,
          driverId: canonicalDriverId || user?.id,
          amount: 0,
          odometer: fuelEntry.odometerReading,
          type: 'Manual_Entry' as const,
          entryMode: 'Anchor' as const,
          paymentSource: 'Gas_Card' as const,
          entrySource: 'driver-portal' as const,
          reconciliationStatus: 'Pending' as const,
          metadata: {
            awaitingCardStatement: true,
            odometerMethod: fuelEntry.odometerMethod,
            locationMetadata: fuelEntry.locationMetadata,
            driverClaim: fuelEntry.driverClaim,
            parentCompany: fuelEntry.parentCompany,
            paymentSource: 'company_card',
            countsInFuelSpend: false,
            countsInFuelVolume: false,
          },
        };
        await addToQueue({
          type: 'SUBMIT_GAS_CARD_ANCHOR',
          payload: {
            fuelEntry: fuelEntryPayload,
            odometerBlobKey,
            odometerFileName: fuelEntry.odometerProof?.name,
            odometerMimeType: fuelEntry.odometerProof?.type,
            label: `Gas Card — ${format(date, 'MMM d')}`,
          },
        });
        toast.success("Gas Card log saved on this phone — will send when you're back online");
        setViewState('list');
        resetForm();
      };

      if (!isOnline) {
        setIsSubmitting(true);
        try {
          await queueGasCardOffline();
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Could not save Gas Card log offline');
        } finally {
          setIsSubmitting(false);
        }
        return;
      }

      setIsSubmitting(true);
      let submitTimedOut = false;
      const submitDeadline = setTimeout(() => {
        submitTimedOut = true;
        setIsSubmitting(false);
        const msg = 'Save timed out. Check your connection and try again.';
        setSubmitError(msg);
        toast.error(msg);
      }, SUBMIT_DEADLINE_MS);
      try {
        const entryId = crypto.randomUUID();
        let odometerProofUrl = '';
        if (fuelEntry.odometerProof) {
          const uploadRes = await uploadEvidenceFile(fuelEntry.odometerProof, {
            evidenceType: 'odometer_proof',
            sourceType: 'fuel_entry',
            sourceId: entryId,
            retentionClass: 'ephemeral',
            parentStatus: 'Pending',
          });
          if (submitTimedOut) return;
          odometerProofUrl = uploadRes.url;
        }

        const vehicles = await api.getVehicles().catch(() => []);
        if (submitTimedOut) return;
        const resolvedVehicleId = resolveVehicleIdForDriver(driverRecord, vehicles, user?.id);
        const { driverId: canonicalDriverId } = resolveCanonicalDriverIdentity(
          driverRecord,
          { id: user?.id, name: user?.user_metadata?.name, email: user?.email },
        );

        await fuelService.saveFuelEntry({
          id: entryId,
          date: isValid(date) ? format(date, 'yyyy-MM-dd') : format(new Date(), 'yyyy-MM-dd'),
          time: time ? `${time}:00` : format(new Date(), 'HH:mm:ss'),
          cardId: assignedGasCard.id,
          vehicleId: resolvedVehicleId,
          driverId: canonicalDriverId || user?.id,
          amount: 0,
          odometer: fuelEntry.odometerReading,
          odometerImageUrl: odometerProofUrl || undefined,
          type: 'Manual_Entry',
          entryMode: 'Anchor',
          paymentSource: 'Gas_Card',
          entrySource: 'driver-portal',
          reconciliationStatus: 'Pending',
          metadata: {
            awaitingCardStatement: true,
            odometerMethod: fuelEntry.odometerMethod,
            odometerProofUrl: odometerProofUrl || undefined,
            locationMetadata: fuelEntry.locationMetadata,
            driverClaim: fuelEntry.driverClaim,
            parentCompany: fuelEntry.parentCompany,
            paymentSource: 'company_card',
            countsInFuelSpend: false,
            countsInFuelVolume: false,
          },
        } as any);

        if (submitTimedOut) return;
        toast.success('Gas Card odometer logged — waiting for Roam Fuels statement');
        setViewState('list');
        resetForm();
        fetchTransactions();
      } catch (err) {
        if (submitTimedOut) return;
        console.error('[DriverExpenses] Gas Card submit error:', err);
        const errMsg = err instanceof Error ? err.message : String(err);
        if (/failed to fetch|network|timeout|offline|load failed|aborted/i.test(errMsg)) {
          try {
            await queueGasCardOffline();
            return;
          } catch { /* fall through */ }
        }
        setSubmitError(errMsg);
        toast.error(errMsg || 'Failed to save Gas Card log');
      } finally {
        clearTimeout(submitDeadline);
        if (!submitTimedOut) setIsSubmitting(false);
      }
      return;
    }
    
    // Maintenance / Other (fleet drivers): a receipt photo instead of a typed amount.
    if (category !== 'Fuel' && isFleetDriver && !receiptFile) {
        const msg = 'Take a photo of the receipt first';
        setSubmitError(msg);
        toast.error(msg);
        return;
    }

    if ((category === 'Fuel' || !isFleetDriver) && !amount) {
        const msg = category === 'Fuel' ? 'Please enter the pump total (This Sale)' : 'Enter the amount on the receipt';
        console.log('[DriverExpenses] Validation fail:', msg);
        setSubmitError(msg);
        toast.error(msg);
        return;
    }

    // Cash fuel only — Gas Card never reaches here
    if (category === 'Fuel') {
        const pm = fuelEntry.paymentMethod;
        if (pm !== 'personal_cash' && pm !== 'rideshare_cash') {
             setViewState('method_select');
             const msg = "Select how you paid for fuel";
             setSubmitError(msg);
             toast.error(msg);
             return;
        }
        if (!receiptFile) {
             const msg = "Pump display photo is required";
             console.log('[DriverExpenses] Validation fail:', msg);
             setSubmitError(msg);
             toast.error(msg);
             setFuelPumpStep('photo');
             return;
        }
        if (!fuelGrade) {
             const msg = "Choose the fuel grade";
             setSubmitError(msg);
             toast.error(msg);
             setFuelPumpStep('grade');
             return;
        }
        if (fuelPumpStep !== 'submit') {
             const msg = "Please confirm the pump numbers before submitting";
             console.log('[DriverExpenses] Validation fail:', msg);
             setSubmitError(msg);
             toast.error(msg);
             return;
        }

        const liters = parseFloat(fuelEntry.volume || '0');
        if (!fuelEntry.volume || isNaN(liters) || liters <= 0) {
             const msg = "Please enter liters from the pump";
             console.log('[DriverExpenses] Validation fail:', msg);
             setSubmitError(msg);
             toast.error(msg);
             return;
        }

        const price = derivePricePerLiter(amount, fuelEntry.volume || '');
        if (price == null || price <= 0) {
             const msg = "Could not calculate price per liter — check total and liters";
             console.log('[DriverExpenses] Validation fail:', msg);
             setSubmitError(msg);
             toast.error(msg);
             return;
        }
        
        if (price < 0.50) {
             const msg = "Calculated fuel price seems too low. Please verify pump numbers.";
             console.log('[DriverExpenses] Validation fail:', msg);
             setSubmitError(msg);
             toast.error(msg);
             return;
        }
    }

    console.log('[DriverExpenses] All validation passed! Submitting to API...');
    setSubmitError(null);

    const queueFuelOffline = async (reason: 'offline' | 'network') => {
      const txId = crypto.randomUUID();
      const vehicles = await api.getVehicles().catch(() => []);
      const resolvedVehicleId = resolveVehicleIdForDriver(driverRecord, vehicles, user?.id);
      const resolvedVehicle = resolvedVehicleId
        ? (vehicles as any[]).find((v: any) => v.id === resolvedVehicleId)
        : undefined;
      const { driverId: canonicalDriverId, driverName: canonicalDriverName } = resolveCanonicalDriverIdentity(
        driverRecord,
        { id: user?.id, name: user?.user_metadata?.name, email: user?.email },
      );

      const baseTx: Partial<FinancialTransaction> = {
        id: txId,
        driverId: canonicalDriverId || user?.id,
        driverName: canonicalDriverName,
        vehicleId: resolvedVehicleId,
        vehiclePlate:
          driverRecord?.assignedVehiclePlate ||
          resolvedVehicle?.plateNumber ||
          resolvedVehicle?.licensePlate ||
          driverRecord?.assignedVehicleName ||
          resolvedVehicle?.vehicleName ||
          undefined,
        date: isValid(date) ? format(date, 'yyyy-MM-dd') : format(new Date(), 'yyyy-MM-dd'),
        time: time ? `${time}:00` : undefined,
        type: 'Expense',
        category: category as TransactionCategory,
        description: notes || `${category} Expense - ${merchant && merchant !== 'Other' ? merchant : (fuelEntry.parentCompany || 'Unspecified Vendor')}`,
        status: 'Pending',
        notes: notes,
        vendor: merchant && merchant !== 'Other' ? merchant : (fuelEntry.parentCompany || ''),
        referenceNumber: referenceNumber,
      };

      const newTx = constructTransactionPayload(baseTx, '', '');
      const odometerBlobKey = fuelEntry.odometerProof ? `fuel-odo-${txId}` : undefined;
      const receiptBlobKey = receiptFile ? `fuel-receipt-${txId}` : undefined;

      if (odometerBlobKey && fuelEntry.odometerProof) {
        await offlineBlobStore.put(odometerBlobKey, fuelEntry.odometerProof);
      }
      if (receiptBlobKey && receiptFile) {
        await offlineBlobStore.put(receiptBlobKey, receiptFile);
      }

      await addToQueue({
        type: 'SUBMIT_FUEL_EXPENSE',
        payload: {
          transaction: newTx as Record<string, any>,
          odometerBlobKey,
          receiptBlobKey,
          odometerFileName: fuelEntry.odometerProof?.name,
          receiptFileName: receiptFile?.name,
          odometerMimeType: fuelEntry.odometerProof?.type,
          receiptMimeType: receiptFile?.type,
          label: `Fuel — ${format(date, 'MMM d')}`,
        },
      });

      toast.success('Fuel log saved on this phone — will send when you\'re back online');
      setViewState('list');
      resetForm();
    };

    // Offline at the pump: queue fuel (photos in IndexedDB) instead of failing
    if (!isOnline && category === 'Fuel') {
      setIsSubmitting(true);
      try {
        await queueFuelOffline('offline');
      } catch (err) {
        console.error('[DriverExpenses] Offline queue failed:', err);
        toast.error(err instanceof Error ? err.message : 'Could not save fuel log offline');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    setIsSubmitting(true);
    let submitTimedOut = false;
    const submitDeadline = setTimeout(() => {
      submitTimedOut = true;
      setIsSubmitting(false);
      const msg = 'Save timed out. Check your connection and try again.';
      setSubmitError(msg);
      toast.error(msg);
    }, SUBMIT_DEADLINE_MS);
    try {
      if (!pendingExpenseTxIdRef.current) pendingExpenseTxIdRef.current = crypto.randomUUID();
      const txId = pendingExpenseTxIdRef.current;
      let receiptUrl = '';
      if (receiptFile) {
        const uploadRes = await uploadEvidenceFile(receiptFile, {
          evidenceType: category === 'Tolls' ? 'toll_receipt' : 'fuel_receipt',
          sourceType: 'transaction',
          sourceId: txId,
          retentionClass: 'ephemeral',
          parentStatus: 'Pending',
        });
        if (submitTimedOut) return;
        receiptUrl = uploadRes.url;
      }

      let odometerProofUrl = '';
      if (fuelEntry.odometerProof) {
        const uploadRes = await uploadEvidenceFile(fuelEntry.odometerProof, {
          evidenceType: 'odometer_proof',
          sourceType: 'transaction',
          sourceId: txId,
          retentionClass: 'ephemeral',
          parentStatus: 'Pending',
        });
        if (submitTimedOut) return;
        odometerProofUrl = uploadRes.url;
      }

      const vehicles = await api.getVehicles().catch(() => []);
      if (submitTimedOut) return;
      const resolvedVehicleId = resolveVehicleIdForDriver(driverRecord, vehicles, user?.id);
      // Defense in depth: look up the real plate/name directly from the vehicles
      // list already fetched above, rather than relying solely on driverRecord's
      // cached assignedVehiclePlate/assignedVehicleName (which can be stale or
      // never populated — see useCurrentDriver.ts). Removes the old hardcoded
      // "Assigned Vehicle" placeholder string entirely.
      const resolvedVehicle = resolvedVehicleId
        ? (vehicles as any[]).find((v: any) => v.id === resolvedVehicleId)
        : undefined;

      const { driverId: canonicalDriverId, driverName: canonicalDriverName } = resolveCanonicalDriverIdentity(
        driverRecord,
        { id: user?.id, name: user?.user_metadata?.name, email: user?.email },
      );

      const baseTx: Partial<FinancialTransaction> = {
        id: txId,
        driverId: canonicalDriverId || user?.id,
        driverName: canonicalDriverName,
        vehicleId: resolvedVehicleId,
        vehiclePlate:
          driverRecord?.assignedVehiclePlate ||
          resolvedVehicle?.plateNumber ||
          resolvedVehicle?.licensePlate ||
          driverRecord?.assignedVehicleName ||
          resolvedVehicle?.vehicleName ||
          undefined,
        date: isValid(date) ? format(date, 'yyyy-MM-dd') : format(new Date(), 'yyyy-MM-dd'),
        time: time ? `${time}:00` : undefined,
        type: 'Expense',
        category: category as TransactionCategory,
        description: notes || `${category} Expense - ${merchant && merchant !== 'Other' ? merchant : (fuelEntry.parentCompany || 'Unspecified Vendor')}`,
        status: 'Pending',
        notes: notes,
        vendor: merchant && merchant !== 'Other' ? merchant : (fuelEntry.parentCompany || ''),
        referenceNumber: referenceNumber,
      };

      const newTx = constructTransactionPayload(baseTx, receiptUrl, odometerProofUrl);
      const savedTx = await api.saveTransaction(newTx);
      if (submitTimedOut) return;

      if (category === 'Fuel') {
        const reason = String(savedTx?.metadata?.decisionReason || '');
        if (savedTx.status === 'Approved' || reason === 'AUTO_AI_STATION' || reason === 'ADMIN_APPROVED' || reason === 'STATION_GATE_RELEASED') {
          toast.success('Fuel log saved');
        } else if (isFleetDriver) {
          toast.success('Fuel log sent — waiting for fleet review');
        } else {
          toast.success('Fuel log saved');
        }
      } else if (savedTx.status === 'Approved') {
        toast.success('Expense Auto-Approved & Odometer Verified! 🚀');
      } else {
        toast.success(isFleetDriver ? 'Expense submitted for approval' : 'Expense saved');
      }

      setViewState('list');
      resetForm();
      fetchTransactions();

    } catch (err) {
      if (submitTimedOut) return;
      console.error('[DriverExpenses] Submit error:', err);
      const errMsg = err instanceof Error ? err.message : String(err);
      const looksLikeNetwork =
        category === 'Fuel' &&
        /failed to fetch|network|timeout|offline|load failed|aborted/i.test(errMsg);

      if (looksLikeNetwork) {
        try {
          await queueFuelOffline('network');
          return;
        } catch (queueErr) {
          console.error('[DriverExpenses] Fallback offline queue failed:', queueErr);
        }
      }

      const msg = `Failed to submit expense: ${errMsg}`;
      setSubmitError(msg);
      toast.error(err instanceof Error ? err.message : "Failed to submit expense");
    } finally {
      clearTimeout(submitDeadline);
      if (!submitTimedOut) setIsSubmitting(false);
    }
  };

  const getStatusBadge = (status: string, metadata?: any) => {
    // Station-gate-held transactions: driver just waits for company to verify the gas station
    if (status === 'Pending' && metadata?.stationGateHold) {
      return <Badge className="bg-blue-100 text-blue-700 border-blue-200"><MapPin className="w-3 h-3 mr-1"/> Verifying Location</Badge>;
    }
    switch(status) {
      case 'Completed':
      case 'Reconciled':
        return <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200"><CheckCircle2 className="w-3 h-3 mr-1"/> Approved</Badge>;
      case 'Pending':
        return <Badge className="bg-amber-100 text-amber-700 border-amber-200"><Clock className="w-3 h-3 mr-1"/> Pending</Badge>;
      case 'Failed':
      case 'Void':
        return <Badge className="bg-rose-100 text-rose-700 border-rose-200"><XCircle className="w-3 h-3 mr-1"/> Rejected</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const getCategoryIcon = (cat: string) => {
    switch(cat) {
      case 'Fuel': return <Fuel className="h-4 w-4 text-orange-500" />;
      case 'Maintenance': return <Wrench className="h-4 w-4 text-blue-500" />;
      case 'Tolls': return <Ticket className="h-4 w-4 text-purple-500" />;
      default: return <Receipt className="h-4 w-4 text-slate-500" />;
    }
  };

  const handleCategorySelect = async (cat: string) => {
    setCategory(cat);
    if (cat === 'Fuel') {
      setFuelGpsManualRetriesLeft(MAX_MANUAL_FUEL_GPS_RETRIES);
      setFuelProceedingWithoutGps(false);
      setViewState(photoFirstOn ? 'photo_first' : 'odometer_scan');
      if (driverRecord?.assignedVehicleId) {
        const vehicleId = String(driverRecord.assignedVehicleId);
        // P0.5: the last odometer is saved per car, for "Last fill … · +… km" with no signal.
        api.getVehicleTankStatus(vehicleId)
          .then((status: any) => {
            setTankStatus(status);
            const km = Number(status?.lastOdometer);
            if (km > 0) void saveLastOdometer(vehicleId, km);
          })
          .catch(async (err) => {
            console.error(err);
            const km = await loadLastOdometer(vehicleId);
            if (km) setTankStatus((prev: any) => prev ?? { lastOdometer: km, fromPhone: true });
          });
      }
    } else if (cat === 'Tolls') {
      setViewState('toll_scan');
    } else {
      setViewState('entry_details');
    }
  };

  const handleOdometerScanComplete = (result: any) => {
    setFuelEntry((prev) => ({
      ...prev,
      odometerReading: result.reading,
      odometerProof: result.photo,
      odometerMethod: result.method,
      manualReason: result.manualReason,
      locationMetadata: undefined,
    }));
    setFuelGpsSkipEnabled(false);
    setFuelProceedingWithoutGps(false);
    setFuelGpsManualRetriesLeft(MAX_MANUAL_FUEL_GPS_RETRIES);
    setViewState('fuel_gps_locking');
    void runFuelGpsLock();
  };

  const runFuelGpsLock = async () => {
    const gen = ++fuelGpsLockGenRef.current;
    const skipTimer = setTimeout(() => {
      if (gen === fuelGpsLockGenRef.current) setFuelGpsSkipEnabled(true);
    }, FUEL_GPS_SKIP_ENABLE_MS);

    let locationData: FuelEntryState['locationMetadata'] = undefined;
    let lastLocError: string | null = null;
    try {
      const loc = await getLocation();
      if (gen !== fuelGpsLockGenRef.current) return;
      lastLocError = loc.error;
      if (loc.lat != null && loc.lng != null) {
        const fixMs = loc.timestamp ?? Date.now();
        const fixAt = new Date(fixMs).toISOString();
        const ageS = Math.max(0, Math.round((Date.now() - fixMs) / 1000));
        locationData = {
          lat: loc.lat,
          lng: loc.lng,
          accuracy: loc.accuracy ?? 0,
          timestamp: fixAt,
          fixAt,
          ageS,
          ...(loc.mock !== undefined ? { mock: loc.mock } : {}),
        };
      }
    } catch (e) {
      console.error("GPS Acquisition failed", e);
    } finally {
      clearTimeout(skipTimer);
    }

    if (gen !== fuelGpsLockGenRef.current) return;

    if (locationData) {
      // Empty station list → skip claim sheet (avoid "can't see a station" false alarm)
      if (!verifiedStations.length) {
        setFuelEntry((prev) => ({ ...prev, locationMetadata: locationData }));
        setFuelProximity(null);
        setFuelProceedingWithoutGps(false);
        setFuelGpsManualRetriesLeft(MAX_MANUAL_FUEL_GPS_RETRIES);
        toast.success("Location locked for verification");
        setViewState('method_select');
        return;
      }

      const proximity = evaluateFuelProximity(
        locationData.lat,
        locationData.lng,
        verifiedStations,
      );
      setFuelProximity(proximity);
      setFuelProceedingWithoutGps(false);
      setFuelGpsManualRetriesLeft(MAX_MANUAL_FUEL_GPS_RETRIES);

      if (proximity.kind === 'inside') {
        setFuelEntry((prev) => ({
          ...prev,
          locationMetadata: locationData,
          nearbyStationChip: proximity.station.name,
          driverClaim: {
            stationId: proximity.station.id,
            stationName: proximity.station.name,
            leftStation: false,
            minutesAgo: 0,
          },
        }));
        toast.success(`Location locked · ${proximity.station.name}`);
        setViewState('method_select');
        return;
      }

      setFuelEntry((prev) => ({ ...prev, locationMetadata: locationData }));
      toast.success("Location locked for verification");
      setViewState('fuel_station_claim');
      return;
    }

    setFuelGpsManualRetriesLeft(MAX_MANUAL_FUEL_GPS_RETRIES);
    setFuelProceedingWithoutGps(false);
    const reason = lastLocError?.trim() || null;
    toast.message(
      reason
        ? `We couldn't lock your location (${reason}). Turn on Location for this site, then tap Retry.`
        : "We couldn't lock your location. Turn on Location, move to an open area if needed, then tap Retry.",
      { duration: 6000 },
    );
    setViewState('fuel_gps_retry');
  };

  const handleSkipFuelGpsLock = () => {
    if (!fuelGpsSkipEnabled) return;
    fuelGpsLockGenRef.current += 1;
    setFuelGpsManualRetriesLeft(MAX_MANUAL_FUEL_GPS_RETRIES);
    setFuelProceedingWithoutGps(false);
    setViewState('fuel_gps_retry');
  };

  const applyManualFuelGpsRetryFailed = (nextLeft: number) => {
    setFuelGpsManualRetriesLeft(nextLeft);
    if (nextLeft <= 0) {
      toast.info(
        isFleetDriver
          ? "Location couldn't be captured. Your fuel log will still be sent — your fleet will verify the station manually."
          : "Location couldn't be captured. Your fuel log will still be saved — station verification may take a moment.",
        { duration: 6000 },
      );
      setFuelProceedingWithoutGps(true);
      setViewState('method_select');
    } else {
      toast.warning(
        nextLeft === 1
          ? "Still couldn't get your location. You have one more try."
          : `Still couldn't get your location. ${nextLeft} tries left.`,
        { duration: 4000 },
      );
    }
  };

  const handleRetryFuelGps = async () => {
    if (isRetryingFuelGps) return;
    setIsRetryingFuelGps(true);
    try {
      const loc = await getLocation();
      if (loc.lat != null && loc.lng != null) {
        const fixMs = loc.timestamp ?? Date.now();
        const fixAt = new Date(fixMs).toISOString();
        const ageS = Math.max(0, Math.round((Date.now() - fixMs) / 1000));
        const locationData = {
          lat: loc.lat,
          lng: loc.lng,
          accuracy: loc.accuracy ?? 0,
          timestamp: fixAt,
          fixAt,
          ageS,
          ...(loc.mock !== undefined ? { mock: loc.mock } : {}),
        };

        // Same proximity + claim path as the initial GPS lock
        if (!verifiedStations.length) {
          setFuelEntry((prev) => ({ ...prev, locationMetadata: locationData }));
          setFuelProximity(null);
          setFuelProceedingWithoutGps(false);
          setFuelGpsManualRetriesLeft(MAX_MANUAL_FUEL_GPS_RETRIES);
          toast.success("Location locked for verification");
          setViewState('method_select');
          return;
        }

        const proximity = evaluateFuelProximity(
          locationData.lat,
          locationData.lng,
          verifiedStations,
        );
        setFuelProximity(proximity);
        setFuelProceedingWithoutGps(false);
        setFuelGpsManualRetriesLeft(MAX_MANUAL_FUEL_GPS_RETRIES);

        if (proximity.kind === 'inside') {
          setFuelEntry((prev) => ({
            ...prev,
            locationMetadata: locationData,
            nearbyStationChip: proximity.station.name,
            driverClaim: {
              stationId: proximity.station.id,
              stationName: proximity.station.name,
              leftStation: false,
              minutesAgo: 0,
            },
          }));
          toast.success(`Location locked · ${proximity.station.name}`);
          setViewState('method_select');
          return;
        }

        setFuelEntry((prev) => ({ ...prev, locationMetadata: locationData }));
        toast.success("Location locked for verification");
        setViewState('fuel_station_claim');
        return;
      }
      applyManualFuelGpsRetryFailed(fuelGpsManualRetriesLeft - 1);
    } catch (e) {
      console.error("GPS retry failed", e);
      applyManualFuelGpsRetryFailed(fuelGpsManualRetriesLeft - 1);
    } finally {
      setIsRetryingFuelGps(false);
    }
  };

  const handleMethodSelect = async (method: FuelPaymentMethodSelect) => {
    setFuelEntry(prev => ({ ...prev, paymentMethod: method }));
    setPumpFromOcr(false);
    setAmount('');
    setReceiptFile(null);
    setReceiptPreview(null);
    setAssignedGasCard(null);
    setGasCardLookupDone(false);

    const loadGasCard = async () => {
      try {
        const [vehicles, cards] = await Promise.all([
          api.getVehicles().catch(() => []),
          fuelService.getFuelCards(),
        ]);
        const resolvedVehicleId = resolveVehicleIdForDriver(driverRecord, vehicles, user?.id);
        const { driverId: canonicalDriverId } = resolveCanonicalDriverIdentity(
          driverRecord,
          { id: user?.id, name: user?.user_metadata?.name, email: user?.email },
        );
        const driverIds = collectDriverAliasIds(
          driverRecord || { id: user?.id, driverId: user?.id },
        );
        const card =
          findActiveFuelCardForSession(cards, {
            vehicleId: resolvedVehicleId,
            driverId: canonicalDriverId || driverRecord?.id || driverRecord?.driverId || user?.id,
            driverIds: [...driverIds, user?.id],
          }) || null;
        setAssignedGasCard(card);
      } catch (e) {
        console.warn('[DriverExpenses] Gas card lookup failed', e);
        setAssignedGasCard(null);
        toast.error(e instanceof Error ? e.message : 'Could not load your gas card. Try again.');
      } finally {
        setGasCardLookupDone(true);
      }
    };

    // Gas Card never enters cash/pump UI — dedicated screen + odometer-only submit.
    if (method === 'gas_card') {
      setFuelPumpStep('photo');
      setViewState('gas_card_details');
      void rememberVehicleGrade();
      await loadGasCard();
      return;
    }

    if (method === 'gas_card_and_cash') {
      setFuelPumpStep('photo');
      setViewState('split_details');
      void rememberVehicleGrade();
      await loadGasCard();
      return;
    }

    setFuelPumpStep('photo');
    setGasCardLookupDone(true);
    void rememberVehicleGrade();
    setViewState('entry_details');
  };

  const rememberVehicleGrade = async () => {
    try {
      const vehicles = await api.getVehicles().catch(() => []);
      const resolvedVehicleId = resolveVehicleIdForDriver(driverRecord, vehicles, user?.id);
      const vehicle = (vehicles as any[]).find((row) => row.id === resolvedVehicleId);
      const hinted = preferredFuelType(vehicle);
      if (hinted) setFuelGrade((current) => current || hinted);
    } catch {
      /* the driver can still tap a grade */
    }
  };

  const handleRetakePumpPhoto = () => {
    setReceiptFile(null);
    setReceiptPreview(null);
    setAmount('');
    setFuelEntry(prev => ({ ...prev, volume: undefined, pricePerLiter: undefined }));
    setPumpFromOcr(false);
    setFuelPumpStep('photo');
  };

  const handleConfirmPumpNumbers = () => {
    const liters = parseFloat(fuelEntry.volume || '0');
    const price = derivePricePerLiter(amount, fuelEntry.volume || '');
    if (!amount || !(liters > 0) || price == null || price < 0.5) {
      toast.error('Enter valid This Sale and Liters from the pump');
      return;
    }
    setFuelPumpStep('submit');
  };

  const goBack = () => {
    switch (viewState) {
      case 'category_select': 
        if (isLogMode && onBack) {
          onBack();
        } else {
          setViewState('list'); 
        }
        break;
      case 'odometer_scan': setViewState('category_select'); break;
      case 'fuel_gps_locking':
        fuelGpsLockGenRef.current += 1;
        setViewState('odometer_scan');
        break;
      case 'fuel_gps_retry': setViewState('odometer_scan'); break;
      case 'method_select': setViewState('odometer_scan'); break;
      case 'gas_card_details': setViewState('method_select'); break;
      case 'split_details': setViewState('method_select'); break;
      case 'toll_scan': setViewState('category_select'); break;
      case 'toll_review': 
        // Clear scanned data so they can re-scan
        setReceiptFile(null);
        setReceiptPreview(null);
        setAmount('');
        setMerchant('');
        setPlaza('');
        setLane('');
        setVehicleClass('');
        setReferenceNumber('');
        setCollector('');
        setNotes('');
        setViewState('toll_scan'); 
        break;
      case 'entry_details': 
        if (category === 'Fuel') setViewState('method_select');
        else setViewState('category_select');
        break;
      default: setViewState('list');
    }
  };

  // Get icon for expense type
  const getExpenseIcon = (type: ExpenseItem['type']) => {
    switch (type) {
      case 'fuel': return <Fuel className="h-5 w-5 text-orange-500" />;
      case 'toll': return <Ticket className="h-5 w-5 text-purple-500" />;
      case 'maintenance': return <Wrench className="h-5 w-5 text-blue-500" />;
      default: return <Receipt className="h-5 w-5 text-slate-500" />;
    }
  };

  // Get background color for expense type
  const getExpenseBgColor = (type: ExpenseItem['type']) => {
    switch (type) {
      case 'fuel': return 'bg-orange-100 dark:bg-orange-900/30';
      case 'toll': return 'bg-purple-100 dark:bg-purple-900/30';
      case 'maintenance': return 'bg-blue-100 dark:bg-blue-900/30';
      default: return 'bg-slate-100 dark:bg-slate-800';
    }
  };

  // Get label for expense type
  const getExpenseLabel = (type: ExpenseItem['type']) => {
    switch (type) {
      case 'fuel': return 'Fuel';
      case 'toll': return 'Toll';
      case 'maintenance': return 'Maintenance';
      default: return 'Expense';
    }
  };

  if (viewState === 'list') {
    const fuelTotal = combinedExpenses.filter(e => e.type === 'fuel').reduce((sum, e) => sum + e.amount, 0);
    const tollTotal = combinedExpenses.filter(e => e.type === 'toll' && e.status !== 'Not added').reduce((sum, e) => sum + e.amount, 0);
    const filteredExpenses =
      listFilter == null
        ? []
        : combinedExpenses.filter((e) => e.type === listFilter);

    return (
      <div className="space-y-6 w-full min-w-0 max-w-full">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4 min-w-0">
           <div className="min-w-0 flex-1">
              <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Expenses</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
                {isFleetDriver
                  ? "Tap Fuel or Tolls to see this period's logs."
                  : "Tap Fuel or Tolls to see this period's costs."}
              </p>
           </div>
        </div>

        {photoFirstOn && pendingFuelOffline > 0 ? (
          <FuelPhoneWaitingCard count={pendingFuelOffline} onSendNow={() => void processQueue(true)} />
        ) : null}

        {!photoFirstOn && pendingFuelOffline > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p className="font-semibold">
              {pendingFuelOffline} fuel log{pendingFuelOffline === 1 ? '' : 's'} saved on this phone
            </p>
            <p className="text-amber-800/80 mt-0.5">
              Will send when you&apos;re back online.
            </p>
          </div>
        )}

        {/* Current Period — Fuel / Tolls (tap to load that category's rows) */}
        <Card className="bg-gradient-to-r from-indigo-500/10 to-purple-500/10 border-indigo-200/50 dark:border-indigo-800/50 overflow-hidden">
          <CardContent className="p-3 sm:p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between mb-3 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <CalendarIcon className="h-4 w-4 shrink-0 text-indigo-500" />
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Current Period</span>
              </div>
              <Badge
                variant="outline"
                className="w-fit max-w-full whitespace-normal text-left text-xs font-medium leading-snug bg-white/50 dark:bg-slate-900/50 sm:text-left"
              >
                {format(periodStart, 'MMM d')} – {format(periodEnd, 'MMM d, yyyy')}
              </Badge>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => void selectViewCategory('fuel')}
                className={cn(
                  'min-w-0 rounded-xl border-2 p-3 text-center transition-all active:scale-[0.98] sm:p-3.5',
                  listFilter === 'fuel'
                    ? 'border-orange-400 bg-orange-50 shadow-sm dark:border-orange-500 dark:bg-orange-950/40'
                    : 'border-transparent bg-white/50 hover:border-orange-200 dark:bg-slate-900/30 dark:hover:border-orange-800',
                )}
              >
                <div className="mb-1.5 flex items-center justify-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  <Fuel className="h-3.5 w-3.5 text-orange-500" aria-hidden />
                  Fuel
                </div>
                <div className="break-words text-sm font-bold tabular-nums leading-tight text-orange-600 sm:text-base">
                  {loading && !listFetched ? (
                    <Loader2 className="mx-auto h-4 w-4 animate-spin text-orange-500" aria-hidden />
                  ) : listFetched ? (
                    `$${fuelTotal.toFixed(2)}`
                  ) : (
                    '—'
                  )}
                </div>
              </button>
              <button
                type="button"
                onClick={() => void selectViewCategory('toll')}
                className={cn(
                  'min-w-0 rounded-xl border-2 p-3 text-center transition-all active:scale-[0.98] sm:p-3.5',
                  listFilter === 'toll'
                    ? 'border-purple-400 bg-purple-50 shadow-sm dark:border-purple-500 dark:bg-purple-950/40'
                    : 'border-transparent bg-white/50 hover:border-purple-200 dark:bg-slate-900/30 dark:hover:border-purple-800',
                )}
              >
                <div className="mb-1.5 flex items-center justify-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  <Ticket className="h-3.5 w-3.5 text-purple-500" aria-hidden />
                  Tolls
                </div>
                <div className="break-words text-sm font-bold tabular-nums leading-tight text-purple-600 sm:text-base">
                  {loading && !listFetched ? (
                    <Loader2 className="mx-auto h-4 w-4 animate-spin text-purple-500" aria-hidden />
                  ) : listFetched ? (
                    `$${tollTotal.toFixed(2)}`
                  ) : (
                    '—'
                  )}
                </div>
              </button>
            </div>
          </CardContent>
        </Card>

        <SavedCopyNote blocks={[expenseBlock]} />

        <div className="space-y-4">
           {photoFirstOn && listFilter === 'fuel' ? <FuelPhoneHeldRows queue={queue} /> : null}
           {listFilter == null ? null : loading ? (
              <div className="text-center py-10">
                 <Loader2 className="h-8 w-8 animate-spin mx-auto text-indigo-500" />
                 <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                   Loading {listFilter === 'fuel' ? 'fuel' : 'toll'} logs...
                 </p>
              </div>
           ) : filteredExpenses.length > 0 ? (
              <div className="grid w-full min-w-0 max-w-full gap-3">
                 {filteredExpenses.map(expense => {
                    const chip = photoFirstOn && expense.type === 'fuel' ? fillChipForServerFill(expense.photoReadStatus) : null;
                    // A cash toll sent without an amount is read from its photo (or by Fleet).
                    const amountComing =
                      (chip != null && chip !== 'read' && !(expense.amount > 0)) || (expense.type === 'toll' && !(expense.amount > 0));
                    return (
                    <Card
                      key={expense.id}
                      className={cn('min-w-0 max-w-full overflow-hidden', chip === 'needs_look' && 'cursor-pointer ring-1 ring-red-200 dark:ring-red-900')}
                      onClick={
                        chip === 'needs_look'
                          ? () =>
                              setNeedsLookFill({
                                id: expense.id,
                                date: expense.date,
                                odometer: expense.odometer,
                                reason: expense.needsLookReason,
                                captureId: expense.captureId,
                                paidWith: expense.paidWith || 'Cash',
                              })
                          : undefined
                      }
                    >
                       <CardContent className="p-0">
                          <div className="flex min-w-0 items-start gap-3 p-3 sm:p-4 sm:gap-4">
                             <div className={cn(
                                 "mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
                                 getExpenseBgColor(expense.type)
                             )}>
                                 {getExpenseIcon(expense.type)}
                             </div>
                             <div className="min-w-0 flex-1 overflow-hidden">
                                <div className="flex min-w-0 items-start justify-between gap-2">
                                   <div className="min-w-0 flex-1">
                                     {expense.type === 'fuel' ? (
                                       <>
                                         <h4 className="min-w-0 break-words line-clamp-2 font-semibold leading-snug text-slate-900 dark:text-slate-100">
                                           {expense.stationTitle || expense.description || 'Fuel'}
                                         </h4>
                                         {expense.stationSubtitle ? (
                                           <p
                                             title={expense.stationSubtitle}
                                             className="mt-0.5 line-clamp-1 text-[11px] font-medium text-slate-500 dark:text-slate-400"
                                           >
                                             {expense.stationSubtitle}
                                           </p>
                                         ) : null}
                                       </>
                                     ) : (
                                       <h4 className="min-w-0 break-words line-clamp-3 font-semibold leading-snug text-slate-900 dark:text-slate-100">
                                         {expense.description || getExpenseLabel(expense.type)}
                                       </h4>
                                     )}
                                   </div>
                                   {amountComing ? (
                                     <span className="shrink-0 text-right text-sm italic text-slate-500 dark:text-slate-400">Amount coming</span>
                                   ) : (
                                   <span className="shrink-0 text-right text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100 sm:text-base">
                                      ${Math.abs(expense.amount).toFixed(2)}
                                   </span>
                                   )}
                                </div>
                                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 gap-y-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
                                   <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                                     <span className="whitespace-nowrap">{format(expense.date, 'MMM d, yyyy')}</span>
                                     {expense.volume != null && (
                                       <span className="whitespace-nowrap">• {expense.volume}L</span>
                                     )}
                                     {expense.odometer != null && (
                                       <span className="min-w-0 break-words">• {expense.odometer.toLocaleString()} km</span>
                                     )}
                                   </div>
                                   {expense.type !== 'fuel' ? (
                                   <Badge
                                     variant="outline"
                                     className={cn(
                                       'shrink-0 text-[11px] font-semibold',
                                       ['approved', 'Logged', 'Added'].includes(expense.status) ? "bg-green-100 text-green-800 border-green-200 dark:bg-green-950/40 dark:text-green-200 dark:border-green-800" :
                                       ['pending', 'Fleet will check', 'On this phone'].includes(expense.status) ? "bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800" :
                                       "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                     )}
                                   >
                                     {expense.status}
                                   </Badge>
                                   ) : chip ? (
                                     <FuelFillChip chip={chip} />
                                   ) : null}
                                </div>
                             </div>
                          </div>
                       </CardContent>
                    </Card>
                    );
                 })}
              </div>
           ) : listFetched ? (
              <p className="px-1 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                {listFilter === 'fuel' ? 'No fuel logs this period.' : 'No tolls this period.'}
              </p>
           ) : null}
        </div>
        <FuelNeedsLookSheet
          fill={needsLookFill}
          isOnline={isOnline}
          onClose={() => setNeedsLookFill(null)}
          onSaved={() => {
            setNeedsLookFill(null);
            void fetchTransactions();
          }}
        />
      </div>
    );
  }

  const fuelNoGpsManualVerifyNotice =
    category === 'Fuel' && !fuelEntry.locationMetadata && fuelProceedingWithoutGps ? (
      <div
        className="rounded-lg border border-amber-200/80 bg-amber-50/90 px-3 py-2.5 text-sm text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-100"
        role="status"
      >
        <span className="font-medium">No GPS for this log.</span>{' '}
        {isFleetDriver
          ? 'Your submission will go to your fleet for manual station verification (you may see "Verifying location" until they confirm).'
          : 'Station verification may take a moment (you may see "Verifying location" until it clears).'}
      </div>
    ) : null;

  // Fuel log, photos first (switch fuelPhotoFirstEnabled): its own screens and header.
  if (viewState === 'photo_first') {
    return (
      <div className="space-y-4 pb-40">
        <Button variant="ghost" size="icon" onClick={() => setViewState('category_select')} aria-label="Back">
          <ChevronLeft className="h-5 w-5" />
        </Button>
        <FuelPhotoFlow
          user={user ?? null}
          driverRecord={driverRecord}
          lastOdometer={Number(tankStatus?.lastOdometer) || undefined}
          splitEnabled={fuelSplitEnabled && (fuelSplitKnown || !fuelSplitLoading)}
          splitKnown={fuelSplitKnown}
          stations={verifiedStations as any}
          onDone={() => {
            resetForm();
            setViewState('list');
            void fetchTransactions();
          }}
          onCancel={() => {
            resetForm();
            setViewState('category_select');
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-40">
      <div className="flex items-center gap-3">
         {!(viewState === 'entry_details' && category === 'Fuel') && (
           <Button variant="ghost" size="icon" onClick={goBack}>
              <ChevronLeft className="h-5 w-5" />
           </Button>
         )}
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-xl font-bold">
                {viewState === 'category_select' && "Log New Expense"}
                {viewState === 'odometer_scan' && "Scan Odometer"}
                {viewState === 'fuel_gps_locking' && "Lock location"}
                {viewState === 'fuel_gps_retry' && "Lock location"}
                {viewState === 'method_select' && "Payment Method"}
                {viewState === 'gas_card_details' && "Gas Card Fill"}
                {viewState === 'split_details' && "Gas Card + Cash"}
                {viewState === 'entry_details' && (category === 'Fuel' ? "Fuel Details" : "Expense Details")}
                {viewState === 'toll_scan' && "Scan Toll Receipt"}
                {viewState === 'toll_review' && "Review Toll Details"}
              </h2>
              {fuelEntry.locationMetadata && (
                <div className="flex items-center gap-2 px-2 py-0.5 bg-emerald-50 border border-emerald-100 rounded-full">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                  <span className="text-[10px] font-bold text-emerald-700 uppercase">Location Locked</span>
                </div>
              )}
            </div>
            <p className="text-xs text-slate-500">
              {category === 'Fuel' ? (
                <>Step {
                  viewState === 'category_select' ? '1' :
                  viewState === 'odometer_scan' || viewState === 'fuel_gps_locking' || viewState === 'fuel_gps_retry' ? '2' :
                  viewState === 'method_select' ? '3' : '4'
                } of 4</>
              ) : category === 'Tolls' ? (
                <>Step {
                  viewState === 'category_select' ? '1' :
                  viewState === 'toll_scan' ? '1' :
                  viewState === 'toll_review' ? '2' : '2'
                } of 2</>
              ) : (
                <>Step {
                  viewState === 'category_select' ? '1' : '2'
                } of 2</>
              )}
            </p>
          </div>
      </div>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {viewState === 'category_select' && (
            <div className="p-6 space-y-4">
              <Label className="text-base font-semibold">Select Category</Label>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { id: 'Fuel', icon: Fuel, color: 'text-orange-500', bg: 'bg-orange-50 dark:bg-orange-950/40', border: 'border-orange-200 dark:border-orange-700' },
                  { id: 'Maintenance', icon: Wrench, color: 'text-blue-500', bg: 'bg-blue-50 dark:bg-blue-950/40', border: 'border-blue-200 dark:border-blue-700' },
                  { id: 'Tolls', icon: Ticket, color: 'text-purple-500', bg: 'bg-purple-50 dark:bg-purple-950/40', border: 'border-purple-200 dark:border-purple-700' },
                  { id: 'Other Expenses', icon: Receipt, color: 'text-slate-500 dark:text-slate-400', bg: 'bg-slate-50 dark:bg-slate-800', border: 'border-slate-200 dark:border-slate-600' },
                ].map((item) => {
                  const blocked = needsSignal && onlineOnlyCategory(item.id);
                  return (
                  <button
                    type="button"
                    key={item.id}
                    disabled={blocked}
                    className={cn(
                      "flex flex-col items-center justify-center p-6 rounded-xl border-2 cursor-pointer transition-all hover:scale-[1.02] active:scale-[0.98] disabled:cursor-default disabled:opacity-60 disabled:hover:scale-100",
                      category === item.id
                        ? `${item.border} ${item.bg} text-slate-900 dark:text-slate-100`
                        : "border-slate-200 text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-800/50",
                    )}
                    onClick={() => handleCategorySelect(item.id)}
                    data-testid={`expense-category-${item.id}`}
                  >
                    <item.icon className={cn("h-8 w-8 mb-2", item.color)} />
                    <span className="text-sm font-bold">{item.id === 'Other Expenses' ? 'Other' : item.id}</span>
                    {blocked ? <NeedsSignalNote className="mt-1" /> : null}
                  </button>
                  );
                })}
              </div>
            </div>
          )}

          {viewState === 'odometer_scan' && (
            <div className="p-0 min-h-[400px] relative">
              <OdometerScanner
                lastOdometer={tankStatus?.lastOdometer}
                onScanComplete={handleOdometerScanComplete}
                onCancel={goBack}
                isFleetDriver={isFleetDriver}
              />
            </div>
          )}

          {viewState === 'fuel_gps_locking' && (
            <div className="p-6 space-y-6">
              <div className="flex flex-col items-center text-center space-y-3">
                <div className="h-14 w-14 rounded-full bg-indigo-50 flex items-center justify-center">
                  <Loader2 className="h-7 w-7 text-indigo-600 animate-spin" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-slate-900">Locking your station location…</h3>
                  <p className="text-sm text-slate-500 mt-1 max-w-sm mx-auto">
                    {isFleetDriver
                      ? 'This helps your fleet verify the fuel stop.'
                      : 'This helps confirm the fuel stop.'}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={!fuelGpsSkipEnabled}
                onClick={handleSkipFuelGpsLock}
              >
                Skip for now
              </Button>
              {!fuelGpsSkipEnabled && (
                <p className="text-xs text-center text-slate-400">Skip available in a moment…</p>
              )}
            </div>
          )}

          {viewState === 'fuel_station_claim' && (
            <div className="p-6 space-y-5">
              <div className="space-y-2">
                <Label className="text-xs text-slate-500">About how long ago?</Label>
                <Select
                  value={claimMinutesAgo}
                  onValueChange={(v) => setClaimMinutesAgo(v as DriverClaimMinutesAgo)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="just_now">Just now</SelectItem>
                    <SelectItem value="5_15">5–15 min</SelectItem>
                    <SelectItem value="15_60">15–60 min</SelectItem>
                    <SelectItem value="earlier_today">Earlier today</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {fuelProximity?.kind === 'near_miss' ? (
                <>
                  <div className="text-center space-y-2">
                    <h3 className="text-base font-semibold text-slate-900">Looks like you&apos;ve left the station</h3>
                    <p className="text-sm text-slate-500">
                      We&apos;ll still save your log. Confirm where you fuelled so your fleet can match it.
                    </p>
                  </div>
                  <Button
                    type="button"
                    className="w-full"
                    onClick={() => {
                      setFuelEntry((prev) => ({
                        ...prev,
                        nearbyStationChip: fuelProximity.station.name,
                        driverClaim: {
                          stationId: fuelProximity.station.id,
                          stationName: fuelProximity.station.name,
                          leftStation: true,
                          minutesAgo: minutesAgoToApprox(claimMinutesAgo),
                        },
                      }));
                      setViewState('method_select');
                    }}
                  >
                    I fuelled at {fuelProximity.station.name}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={() => setClaimPickerOpen(true)}
                  >
                    A different station
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full"
                    onClick={() => {
                      setViewState('fuel_gps_locking');
                      void runFuelGpsLock();
                    }}
                  >
                    I&apos;m still at the pump — retry GPS
                  </Button>
                </>
              ) : (
                <>
                  <div className="text-center space-y-2">
                    <h3 className="text-base font-semibold text-slate-900">Where did you fuel?</h3>
                    <p className="text-sm text-slate-500">
                      We can&apos;t see a gas station near you. Pick one or continue — your log always goes through.
                    </p>
                  </div>
                  <Button
                    type="button"
                    className="w-full"
                    onClick={() => setClaimPickerOpen(true)}
                  >
                    Choose a station
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={() => {
                      setFuelEntry((prev) => ({
                        ...prev,
                        driverClaim: {
                          stationId: null,
                          leftStation: true,
                          minutesAgo: minutesAgoToApprox(claimMinutesAgo),
                        },
                      }));
                      setViewState('method_select');
                    }}
                  >
                    New / not listed
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full"
                    onClick={() => {
                      setViewState('fuel_gps_locking');
                      void runFuelGpsLock();
                    }}
                  >
                    I&apos;m at the pump — retry GPS
                  </Button>
                </>
              )}
              {claimPickerOpen && (
                <div className="max-h-48 overflow-y-auto space-y-1 border rounded-lg p-2">
                  {verifiedStations
                    .slice()
                    .sort((a, b) => {
                      const loc = fuelEntry.locationMetadata;
                      if (!loc) return (a.name || '').localeCompare(b.name || '');
                      const da = stationPickerDistance(loc.lat, loc.lng, a);
                      const db = stationPickerDistance(loc.lat, loc.lng, b);
                      return da - db;
                    })
                    .slice(0, 20)
                    .map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className="w-full text-left text-sm px-3 py-2 rounded hover:bg-slate-50"
                        onClick={() => {
                          setFuelEntry((prev) => ({
                            ...prev,
                            nearbyStationChip: s.name,
                            driverClaim: {
                              stationId: s.id,
                              stationName: s.name,
                              leftStation: true,
                              minutesAgo: minutesAgoToApprox(claimMinutesAgo),
                            },
                          }));
                          setClaimPickerOpen(false);
                          setViewState('method_select');
                        }}
                      >
                        {s.name}
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}

          {viewState === 'fuel_gps_retry' && (
            <div className="p-6 space-y-6">
              <div className="flex flex-col items-center text-center space-y-3">
                <div className="h-14 w-14 rounded-full bg-slate-100 flex items-center justify-center">
                  <MapPin className="h-7 w-7 text-slate-500" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-slate-900">Location not detected</h3>
                  <p className="text-sm text-slate-500 mt-1 max-w-sm mx-auto">
                    We need your GPS to match this fill-up to a verified station. Check that Location is on for this browser or app, then try again.
                  </p>
                </div>
                <p className="text-xs text-slate-400">
                  {fuelGpsManualRetriesLeft} manual {fuelGpsManualRetriesLeft === 1 ? 'retry' : 'retries'} left
                  — after that you can still submit
                  {isFleetDriver
                    ? '; your fleet will verify the station.'
                    : '; station verification may take a moment.'}
                </p>
              </div>
              <Button
                type="button"
                className="w-full"
                onClick={() => void handleRetryFuelGps()}
                disabled={isRetryingFuelGps}
              >
                {isRetryingFuelGps ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Getting location…
                  </>
                ) : (
                  <>
                    <MapPin className="mr-2 h-4 w-4" />
                    Retry GPS
                  </>
                )}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => {
                  setFuelProximity({ kind: 'no_gps' });
                  setViewState('fuel_station_claim');
                }}
              >
                Continue without GPS — pick station
              </Button>
            </div>
          )}

          {viewState === 'method_select' && (
            <PaymentMethodSelector
              onSelect={handleMethodSelect}
              onCancel={goBack}
              showGasCard={isFleetDriver}
              showSplitPayment={isFleetDriver && fuelSplitEnabled && !fuelSplitLoading}
            />
          )}

          {viewState === 'gas_card_details' && (
            <div>
              {fuelNoGpsManualVerifyNotice && (
                <div className="px-6 pt-6 pb-0">{fuelNoGpsManualVerifyNotice}</div>
              )}
              {/* No grade question: the gas card statement says what was pumped. */}
              <GasCardSummary
                odometer={fuelEntry.odometerReading || 0}
                date={date}
                time={time}
                isSubmitting={isSubmitting || !gasCardLookupDone}
                onSubmit={handleSubmit}
                cardLabel={assignedGasCard?.cardNumber}
                cardMissing={gasCardLookupDone && !assignedGasCard}
              />
            </div>
          )}

          {viewState === 'split_details' && (
            <form onSubmit={handleSubmit} className="p-6 space-y-6" id="split-fuel-form" noValidate>
              {fuelNoGpsManualVerifyNotice}
              {gasCardLookupDone && !assignedGasCard && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  No active gas card assigned. Contact your fleet manager before logging a split fill.
                </div>
              )}
              {assignedGasCard?.cardNumber && (
                <p className="text-xs text-slate-500">
                  Gas card ···{String(assignedGasCard.cardNumber).slice(-4)}
                </p>
              )}

              {fuelPumpStep === 'photo' && (
                <ReceiptUploader
                  label="Pump Display Photo (required)"
                  hint="This Sale + Liters — photo is mandatory"
                  previewUrl={receiptPreview}
                  isScanning={isScanning}
                  onFileSelect={handleFileChange}
                  onClear={handleRetakePumpPhoto}
                  fileName={receiptFile?.name}
                  draftExtras={{ viewState: 'split_details' }}
                />
              )}

              {fuelPumpStep === 'confirm' && (
                <PumpNumbersConfirm
                  totalSpent={amount}
                  onTotalSpentChange={setAmount}
                  liters={fuelEntry.volume || ''}
                  onLitersChange={(v) => setFuelEntry((prev) => ({ ...prev, volume: v }))}
                  fromOcr={pumpFromOcr}
                  onConfirm={handleConfirmPumpNumbers}
                  onRetakePhoto={handleRetakePumpPhoto}
                />
              )}

              {fuelPumpStep === 'submit' && (
                <div className="space-y-4">
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm">
                    <p className="text-[10px] font-bold uppercase text-emerald-700 tracking-wider">
                      Pump total
                    </p>
                    <p className="font-semibold text-slate-900">
                      ${parseFloat(amount || '0').toFixed(2)} ·{' '}
                      {parseFloat(fuelEntry.volume || '0').toFixed(3)} L
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
                    Cash portion is calculated after the gas card statement arrives
                    (pump total − card charge). Nothing to type now.
                  </div>
                  <Button
                    type="submit"
                    className="w-full h-12"
                    disabled={
                      isSubmitting ||
                      !gasCardLookupDone ||
                      !assignedGasCard ||
                      !validateSplitPumpAmounts(amount, fuelEntry.volume || '').ok
                    }
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Saving…
                      </>
                    ) : (
                      'Submit split fill'
                    )}
                  </Button>
                </div>
              )}
            </form>
          )}

          {viewState === 'entry_details' && (
            <form onSubmit={handleSubmit} className="p-6 space-y-6" id="expense-form" ref={formRef} noValidate>
              {category !== 'Fuel' && <EvidenceRetentionNotice />}
              <div className="space-y-4">
                {fuelNoGpsManualVerifyNotice}
                {category !== 'Fuel' && (
                  <div className="space-y-2">
                    <Label>Merchant / Vendor</Label>
                    <Input 
                        placeholder="e.g. Mechanic name, Parts store, etc." 
                        value={merchant} 
                        onChange={e => setMerchant(e.target.value)} 
                    />
                  </div>
                )}

                {category !== 'Fuel' && (
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Date</Label>
                      <Input 
                        type="date" 
                        value={format(date, 'yyyy-MM-dd')} 
                        onChange={(e) => {
                          if (e.target.value) {
                            setDate(parseLocalDate(e.target.value));
                          }
                        }} 
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Time</Label>
                      <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
                    </div>
                  </div>
                )}

                {category === 'Fuel' && (fuelEntry.paymentMethod === 'personal_cash' || fuelEntry.paymentMethod === 'rideshare_cash') && (
                  <div className="space-y-4">
                      {fuelPumpStep === 'photo' && (
                        <ReceiptUploader
                          label="Pump Display Photo (required)"
                          hint="This Sale + Liters — photo is mandatory"
                          previewUrl={receiptPreview}
                          isScanning={isScanning}
                          onFileSelect={handleFileChange}
                          onClear={handleRetakePumpPhoto}
                          fileName={receiptFile?.name}
                          draftExtras={{ viewState: 'entry_details' }}
                        />
                      )}

                      {fuelPumpStep === 'grade' && (
                        <FuelGradeStep
                          value={fuelGrade}
                          onChange={setFuelGrade}
                          onContinue={() => setFuelPumpStep('confirm')}
                        />
                      )}

                      {fuelPumpStep === 'confirm' && (
                        <PumpNumbersConfirm
                          totalSpent={amount}
                          onTotalSpentChange={setAmount}
                          liters={fuelEntry.volume || ''}
                          onLitersChange={(v) => setFuelEntry(prev => ({ ...prev, volume: v }))}
                          fromOcr={pumpFromOcr}
                          onConfirm={handleConfirmPumpNumbers}
                          onRetakePhoto={handleRetakePumpPhoto}
                        />
                      )}

                      {fuelPumpStep === 'submit' && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm">
                          <p className="text-[10px] font-bold uppercase text-emerald-700 tracking-wider">Confirmed</p>
                          <p className="font-semibold text-slate-900">
                            ${parseFloat(amount || '0').toFixed(2)} · {parseFloat(fuelEntry.volume || '0').toFixed(3)} L
                          </p>
                        </div>
                      )}
                  </div>
                )}

                {category !== 'Fuel' && (
                  <div className="space-y-2" data-testid="expense-amount">
                    <Label>Amount ($)</Label>
                    {!isFleetDriver ? (
                      // Independent drivers have no fleet to read the photo: they keep the box.
                      <Input type="number" inputMode="decimal" step="0.01" placeholder="0.00" value={amount} onChange={e => setAmount(e.target.value)} required />
                    ) : parseFloat(amount || '0') > 0 ? (
                      <p className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                        ${parseFloat(amount).toFixed(2)}
                        <span className="ml-2 text-sm font-normal text-slate-500 dark:text-slate-400">read from the receipt</span>
                      </p>
                    ) : isScanning ? (
                      <p className="text-sm text-slate-600 dark:text-slate-300">Reading it from the receipt…</p>
                    ) : (
                      <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        {receiptFile
                          ? "Your fleet reads it from the receipt photo. You don't need to type it."
                          : 'Read from the receipt photo below. You don\u2019t need to type it.'}
                      </p>
                    )}
                  </div>
                )}

                {category !== 'Fuel' && (
                  <ReceiptUploader 
                    previewUrl={receiptPreview}
                    isScanning={isScanning}
                    onFileSelect={handleFileChange}
                    onClear={() => { setReceiptFile(null); setReceiptPreview(null); }}
                    draftExtras={{ viewState: 'entry_details', category }}
                  />
                )}

                {category !== 'Fuel' && (
                  <div className="space-y-2">
                    <Label>Notes (Optional)</Label>
                    <Textarea placeholder="Add details..." value={notes} onChange={e => setNotes(e.target.value)} />
                  </div>
                )}
              </div>

              <div className="pt-4 pb-28">
                {submitError && (
                  <div className="mb-3 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm font-medium">
                    {submitError}
                  </div>
                )}
                {(category !== 'Fuel' || fuelPumpStep === 'submit') && (
                <>
                {needsSignal && onlineOnlyCategory(category) ? (
                  <p className="mb-2 flex justify-center" role="status">
                    <NeedsSignalNote text="Needs signal — this expense can't be saved on the phone" />
                  </p>
                ) : null}
                <button
                  type="submit"
                  disabled={isSubmitting || (needsSignal && onlineOnlyCategory(category))}
                  className="w-full h-14 text-lg font-bold rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 active:bg-indigo-800 disabled:opacity-50 disabled:pointer-events-none flex items-center justify-center gap-2 shadow-lg transition-colors"
                >
                  {isSubmitting ? <Loader2 className="h-5 w-5 animate-spin" /> : "Save Expense"}
                </button>
                </>
                )}
                {category === 'Fuel' && fuelPumpStep === 'submit' && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleRetakePumpPhoto}
                    className="w-full h-12 text-base font-semibold rounded-xl bg-white text-red-700 border border-red-300 hover:bg-red-50 active:bg-red-100 disabled:opacity-50 disabled:pointer-events-none flex items-center justify-center gap-2 transition-colors mt-3"
                  >
                    Reject
                  </button>
                )}
                {category === 'Fuel' && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => { resetForm(); setViewState('category_select'); }}
                    className="w-full h-12 text-base font-semibold rounded-xl bg-red-500 text-white border border-red-600 hover:bg-red-600 hover:text-white active:bg-red-700 disabled:opacity-50 disabled:pointer-events-none flex items-center justify-center gap-2 transition-colors mt-3"
                  >
                    <X className="h-4 w-4" />
                    Cancel
                  </button>
                )}
              </div>
            </form>
          )}

          {viewState === 'toll_scan' && (
            <div className="p-6 min-h-[350px] flex flex-col items-center justify-center relative">
              {/* Scanning overlay — shown after photo is captured while AI processes */}
              {isScanning && receiptPreview && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-white/90 backdrop-blur-sm rounded-xl">
                  <div className="relative mb-4">
                    <div className="h-20 w-20 rounded-full bg-purple-50 flex items-center justify-center">
                      <Loader2 className="h-10 w-10 text-purple-600 animate-spin" />
                    </div>
                  </div>
                  <p className="text-lg font-bold text-slate-900">Analyzing Receipt...</p>
                  <p className="text-sm text-slate-500 mt-1">Extracting toll details automatically</p>
                  <button
                    type="button"
                    className="mt-6 text-sm font-medium text-slate-600 underline underline-offset-2"
                    onClick={() => {
                      tollScanGenRef.current += 1;
                      setIsScanning(false);
                      setReceiptFile(null);
                      setReceiptPreview(null);
                      toast.info("Scan cancelled. Tap to try again.");
                    }}
                  >
                    Cancel
                  </button>
                </div>
              )}

              {/* Main scan area — large tap target */}
              <div
                onClick={() => {
                  if (!isScanning) void openTollCamera();
                }}
                className={cn(
                  "w-full flex flex-col items-center justify-center py-12 px-6 rounded-2xl border-2 border-dashed cursor-pointer transition-all",
                  isScanning
                    ? "border-purple-200 bg-purple-50/50 pointer-events-none"
                    : "border-slate-200 hover:border-purple-300 hover:bg-purple-50/30 active:scale-[0.98]"
                )}
              >
                <div className="h-20 w-20 rounded-full bg-purple-100 flex items-center justify-center mb-4">
                  <Camera className="h-10 w-10 text-purple-600" />
                </div>
                <p className="text-lg font-bold text-slate-900">Take a Photo of Toll Receipt</p>
                <p className="text-sm text-slate-500 mt-1 text-center">
                  Position the receipt clearly in frame for automatic verification
                </p>
              </div>
            </div>
          )}

          {/* Toll Review — read-only parsed fields with ✗ reject / ✓ accept buttons */}
          {viewState === 'toll_review' && (
            <div className="p-6 space-y-5">
              {/* P1.1: editable review — works with no signal; the reader only fills empty fields. */}
              {receiptPreview ? (
                <img src={receiptPreview} alt="Toll receipt" className="h-28 w-full rounded-xl object-cover" />
              ) : null}
              {tollReadNote === 'reading' ? (
                <p className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Reading the receipt…
                </p>
              ) : null}
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-slate-600 dark:text-slate-300">Date</span>
                  <input
                    type="date"
                    value={isValid(date) ? format(date, 'yyyy-MM-dd') : ''}
                    onChange={(e) => {
                      const [y, m, d] = e.target.value.split('-').map(Number);
                      if (y && m && d) setDate(new Date(y, m - 1, d));
                    }}
                    className="h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-purple-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-slate-600 dark:text-slate-300">Time</span>
                  <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-purple-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
                </label>
              </div>
              <div className="flex flex-col gap-1.5" data-testid="toll-amount">
                <span className="text-sm font-medium text-slate-600 dark:text-slate-300">Amount (J$)</span>
                {Number(amount) > 0 ? (
                  <p className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    J${Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    <span className="ml-2 text-sm font-normal text-slate-500 dark:text-slate-400">read from the receipt</span>
                  </p>
                ) : tollReadNote === 'reading' ? (
                  <p className="text-sm text-slate-600 dark:text-slate-300">Reading it from the receipt…</p>
                ) : (
                  <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    Read from the receipt photo after it sends. You don&apos;t need to type it.
                  </p>
                )}
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-slate-600 dark:text-slate-300">Plaza (optional)</span>
                <input value={plaza} onChange={(e) => setPlaza(e.target.value)} placeholder="e.g. Spanish Town" className="h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-purple-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
              </label>

              {/* Error message */}
              {submitError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm font-medium">
                  {submitError}
                </div>
              )}

              {/* ✗ Reject / ✓ Accept buttons */}
              <div className="flex items-center gap-4 pt-2 pb-28">
                {/* ✗ Re-scan button */}
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => {
                    setReceiptFile(null);
                    setReceiptPreview(null);
                    setAmount('');
                    setMerchant('');
                    setPlaza('');
                    setLane('');
                    setVehicleClass('');
                    setReferenceNumber('');
                    setCollector('');
                    setNotes('');
                    setSubmitError(null);
                    setTollReadNote('');
                    tollScanGenRef.current += 1;
                    setViewState('toll_scan');
                  }}
                  className="flex-1 h-14 rounded-xl bg-rose-100 text-rose-700 border-2 border-rose-200 hover:bg-rose-200 active:bg-rose-300 disabled:opacity-50 disabled:pointer-events-none flex items-center justify-center gap-2 font-bold text-lg transition-colors"
                >
                  <X className="h-6 w-6" />
                  Re-scan
                </button>

                {/* ✓ Accept & Save button */}
                <button
                  type="button"
                  disabled={isSubmitting || !receiptFile}
                  onClick={() => doSubmit()}
                  className="flex-1 h-14 rounded-xl bg-emerald-600 text-white border-2 border-emerald-700 hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-50 disabled:pointer-events-none flex items-center justify-center gap-2 font-bold text-lg shadow-lg transition-colors"
                >
                  {isSubmitting ? <Loader2 className="h-6 w-6 animate-spin" /> : <Check className="h-6 w-6" />}
                  {isSubmitting ? 'Saving...' : receiptFile ? 'Accept & Save' : 'Take a photo of the toll receipt first'}
                </button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}