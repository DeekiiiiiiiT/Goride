// cache-bust: force recompile — 2026-02-10
import React, { useState, useEffect, useRef } from 'react';
import {
  Loader2,
  Receipt,
  Fuel,
  Wrench,
  CheckCircle2,
  Check,
  Ticket,
  Camera,
  Plus,
  ChevronRight,
  ScanLine,
} from "lucide-react";
import { format, isValid, startOfWeek, endOfWeek, isWithinInterval, parseISO } from "date-fns";
import { resolveVehicleIdForDriver } from '../../utils/resolveDriverVehicleId';
import { collectDriverAliasIds, resolveCanonicalDriverIdentity } from '@roam/types/driverIdentity';
import { toast } from "sonner";
import { useAuth } from '../../contexts/AuthContext';
import { useDriver } from '../../contexts/DriverContext';
import { useCurrentDriver } from '../../hooks/useCurrentDriver';
import { api , type MyCashToll } from '../../services/api';
import { uploadEvidenceFile } from '../../services/uploadEvidence';
import { FinancialTransaction, TransactionCategory } from '../../types/data';
import { StationProfile } from '../../types/station';
import { isTollCategory } from '../../utils/tollCategoryHelper';
import { buildCashTollQueuePayload } from '../../utils/buildCashTollQueuePayload';
import { resolveFuelEntryStationDisplay } from '../../utils/fuelStationDisplay';
import { derivePricePerLiter } from './expenses/FuelCashInputs';
import { ReceiptUploader } from './expenses/ReceiptUploader';
import { useOffline } from '../providers/OfflineProvider';
import { NeedsSignalNote, useNeedsSignal } from '../offline/NeedsSignal';
import { useSavedBlock, useSavedBlockOrg, DAYS } from '../../hooks/useSavedBlock';
import { SavedCopyNote, hasFigures } from '../offline/SavedCopyNote';
import { tollDependsOn } from '../../services/offline/tripLink';
import { offlineBlobStore } from '../../services/offlineBlobStore';
import { useFuelSplitPaymentEnabled } from '../../hooks/useFuelSplitPaymentEnabled';
import { FuelPhotoFlow } from './fuel-photo/FuelPhotoFlow';
import { FuelNeedsLookSheet, type NeedsLookFill } from './fuel-photo/FuelNeedsLookSheet';
import { FuelFillChip, FuelPhoneHeldRows, FuelPhoneWaitingCard, fuelQueueCount } from './fuel-photo/FuelListBits';
import {
  Chip,
  CategoryTile,
  EXPENSE_FILTERS,
  EXPENSE_KIND,
  ExpenseRow,
  ExpenseRowsLoading,
  ExpenseStatusChip,
  filterLabel,
  logWord,
  type ExpenseFilter,
  type ExpenseKind,
} from './expenses/ExpenseListParts';
import { ArcGauge } from '../cockpit/ArcGauge';
import { CockpitEmpty } from '../cockpit/CockpitState';
import { jmd } from '../cockpit/money';
import { weekRange } from '../cockpit/weekRange';
import { InfoTip } from '../cockpit/InfoTip';
import { AmountCard, CancelButton, CK_INPUT, DateField, Field, StepHeader, TimeField, VehicleChip } from './expenses/ExpenseStepParts';
import { fillChipForServerFill } from './fuel-photo/fuelPhotoFill';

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
  /** Maintenance / Other receipt (fuel never types numbers: photos only, 12 Dec owner). */
  | 'entry_details'
  | 'toll_scan'
  | 'toll_review';

function initialViewForCameraResume(
  resume: ExpenseLoggerProps['cameraResume'],
): { viewState: ViewState; category: string } | null {
  if (!resume) return null;
  if (resume === 'toll') {
    return { viewState: 'toll_scan', category: 'Tolls' };
  }
  // Any fuel resume (odometer, pump or receipt photo) picks the fill back up in the photos-first flow.
  return { viewState: 'photo_first', category: 'Fuel' };
}

/** Overall fuel/expense submit deadline (uploads + save). */
const SUBMIT_DEADLINE_MS = 90_000;
/** Expenses list: rows shown before "Show all". */
const LIST_PREVIEW_ROWS = 5;

import { loadLastOdometer, loadStations, saveLastOdometer, saveStations } from '../../services/offline/fuelSavedCopies';

interface FuelEntryState {
  odometerReading?: number;
  odometerProof?: File;
  odometerMethod?: string;
  paymentMethod?: 'gas_card' | 'personal_cash' | 'rideshare_cash' | 'gas_card_and_cash';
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

export function DriverExpenses({ defaultOpen = false, mode, cameraResume = null, onBack }: ExpenseLoggerProps) {
  const { user } = useAuth();
  const { isFleetDriver } = useDriver();
  const { driverRecord } = useCurrentDriver();
  const { isOnline, addToQueue, queue, processQueue, items: outboxItems } = useOffline();
  // G3-15: Maintenance and Other are typed expenses with no offline path: online only.
  const needsSignal = useNeedsSignal();
  const onlineOnlyCategory = (c: string) => c === 'Maintenance' || c === 'Other Expenses';
  const { enabled: fuelSplitEnabled, loading: fuelSplitLoading, known: fuelSplitKnown } = useFuelSplitPaymentEnabled();
  const isLogMode = mode === 'log' || (mode == null && defaultOpen);
  const cameraBoot = initialViewForCameraResume(cameraResume);
  // After the app was closed mid-fill, the photos-first flow picks the fill back up (FO-01).
  // Any fuel resume goes there too: the older fuel form (typed numbers) never opens (12 Dec owner).
  const resumeBoot =
    cameraBoot?.category === 'Fuel'
      ? { ...cameraBoot, viewState: 'photo_first' as ViewState }
      : cameraBoot;
  const pendingFuelOffline = queue.filter(
    (q) =>
      q.type === 'SUBMIT_FUEL_EXPENSE' ||
      q.type === 'SUBMIT_GAS_CARD_ANCHOR' ||
      q.type === 'SUBMIT_SPLIT_FUEL_FILL',
  ).length;
  const [listFilter, setListFilter] = useState<ExpenseFilter>('all');
  /** The list shows the newest few; "Show all" opens the rest. */
  const [showAllRows, setShowAllRows] = useState(false);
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
  const [fuelGrade, setFuelGrade] = useState('');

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
  
  const formRef = useRef<HTMLFormElement>(null);
  /** One save id per filled-in form: pressing Save again (no "saved" shown) updates the same record. */
  const pendingExpenseTxIdRef = useRef<string | null>(null);

  const [verifiedStations, setVerifiedStations] = useState<StationProfile[]>([]);


  // Any log screen (from the list's Log expense button, or a camera resume) loads the stations.
  const logging = viewState !== 'list';
  useEffect(() => {
    if (!user) return;
    if (logging) {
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
  }, [user, logging, driverRecord?.id, driverRecord?.driverId]);

  // P0.6: when waiting items finish sending, the open list reloads so they show without reopening.
  const waitingOnPhone = queue.length;
  const waitingBeforeRef = React.useRef(waitingOnPhone);
  useEffect(() => {
    const before = waitingBeforeRef.current;
    waitingBeforeRef.current = waitingOnPhone;
    if (waitingOnPhone < before && user) void fetchTransactions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waitingOnPhone]);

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
               // Fuel is never logged from a typed receipt here (photos-first flow only): keep the category.
               if (t.includes('fuel')) { /* keep */ }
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

    // Maintenance / Other (fleet drivers): a receipt photo instead of a typed amount.
    if (category !== 'Fuel' && isFleetDriver && !receiptFile) {
        const msg = 'Take a photo of the receipt first';
        setSubmitError(msg);
        toast.error(msg);
        return;
    }

    if (!isFleetDriver && !amount) {
        const msg = 'Enter the amount on the receipt';
        console.log('[DriverExpenses] Validation fail:', msg);
        setSubmitError(msg);
        toast.error(msg);
        return;
    }

    console.log('[DriverExpenses] All validation passed! Submitting to API...');
    setSubmitError(null);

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

      if (savedTx.status === 'Approved') {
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
      const msg = `Failed to submit expense: ${errMsg}`;
      setSubmitError(msg);
      toast.error(err instanceof Error ? err.message : "Failed to submit expense");
    } finally {
      clearTimeout(submitDeadline);
      if (!submitTimedOut) setIsSubmitting(false);
    }
  };

  const handleCategorySelect = async (cat: string) => {
    setCategory(cat);
    if (cat === 'Fuel') {
      setViewState('photo_first');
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

  const goBack = () => {
    switch (viewState) {
      case 'category_select': 
        if (isLogMode && onBack) {
          onBack();
        } else {
          setViewState('list'); 
        }
        break;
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
        setViewState('category_select');
        break;
      default: setViewState('list');
    }
  };

  if (viewState === 'list') {
    // Week totals per category (amounts still coming count as 0; tolls not added never count).
    const counted = combinedExpenses.filter((e) => !(e.type === 'toll' && e.status === 'Not added'));
    const totals: Record<ExpenseKind, number> = { fuel: 0, toll: 0, maintenance: 0, other: 0 };
    for (const e of counted) totals[e.type] += Math.abs(e.amount) || 0;
    const weekTotal = totals.fuel + totals.toll + totals.maintenance + totals.other;
    const heldFuel = fuelQueueCount(queue);
    const showHeld = heldFuel > 0 && (listFilter === 'all' || listFilter === 'fuel');
    const rows = listFilter === 'all' ? combinedExpenses : combinedExpenses.filter((e) => e.type === listFilter);
    const logCount = rows.length + (showHeld ? heldFuel : 0);
    const shownRows = showAllRows ? rows : rows.slice(0, LIST_PREVIEW_ROWS);
    const figuresLoading = loading && !listFetched;
    const gaugeTotal = listFilter === 'all' ? weekTotal : totals[listFilter];
    const gaugeLabel = listFilter === 'all' ? 'This week' : EXPENSE_KIND[listFilter].plural;
    const gaugeValue = !listFetched ? null : listFilter === 'all' ? (weekTotal > 0 ? 1 : 0) : weekTotal > 0 ? gaugeTotal / weekTotal : 0;
    const chooseFilter = (f: ExpenseFilter) => {
      setListFilter(f);
      setShowAllRows(false);
    };

    return (
      <div className="w-full min-w-0 max-w-full space-y-4 pb-8">
        <header>
          <h1 className="ck-head text-[32px] font-bold leading-tight ck-text">Expenses</h1>
          <p className="mt-1 text-[15px] ck-muted">{weekRange(periodStart, periodEnd)}</p>
        </header>

        {pendingFuelOffline > 0 ? (
          <FuelPhoneWaitingCard count={pendingFuelOffline} onSendNow={() => void processQueue(true)} />
        ) : null}

        <SavedCopyNote blocks={[expenseBlock]} />

        <section className="ck-glass px-6 pb-4 pt-5">
          <ArcGauge
            value={gaugeValue}
            label={gaugeLabel}
            readout={listFetched ? jmd(gaugeTotal) : '—'}
            sub={listFetched ? logWord(logCount) : undefined}
            ariaLabel={
              listFetched
                ? `${gaugeLabel} ${jmd(gaugeTotal)}, ${logWord(logCount)}`
                : `${gaugeLabel}: no figures yet`
            }
            className="mx-auto w-full max-w-[280px]"
          />
        </section>

        {listFilter === 'all' ? (
          <div className="grid grid-cols-2 gap-3">
            {(['fuel', 'toll', 'maintenance', 'other'] as ExpenseKind[]).map((k) => (
              <CategoryTile
                key={k}
                kind={k}
                amount={listFetched ? jmd(totals[k]) : '—'}
                share={listFetched && weekTotal > 0 ? totals[k] / weekTotal : null}
                selected={false}
                loading={figuresLoading}
                onSelect={() => chooseFilter(k)}
              />
            ))}
          </div>
        ) : null}

        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Show">
          {EXPENSE_FILTERS.map((f) => {
            const on = listFilter === f;
            return (
              <button
                key={f}
                type="button"
                aria-pressed={on}
                onClick={() => chooseFilter(f)}
                className={`inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-full border px-4 text-[15px] font-medium ${
                  on
                    ? 'border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] ck-accent'
                    : 'border-[var(--ck-raised-border)] ck-text hover:bg-[var(--ck-raised)]'
                }`}
              >
                {on ? <Check className="h-4 w-4" aria-hidden /> : null}
                {filterLabel(f)}
              </button>
            );
          })}
        </div>

        {figuresLoading ? (
          <section className="ck-glass overflow-hidden">
            <ExpenseRowsLoading />
          </section>
        ) : listFetched && logCount === 0 ? (
          <CockpitEmpty
            title={listFilter === 'all' ? 'No expenses this week' : `No ${EXPENSE_KIND[listFilter].plural.toLowerCase()} this week`}
            icon={listFilter === 'all' ? Receipt : EXPENSE_KIND[listFilter].icon}
          />
        ) : listFetched || showHeld ? (
          <section className="ck-glass divide-y divide-[var(--ck-glass-border)] overflow-hidden" aria-label="Expense logs">
            {showHeld ? <FuelPhoneHeldRows queue={queue} /> : null}
            {shownRows.map((expense) => {
              const chip = expense.type === 'fuel' ? fillChipForServerFill(expense.photoReadStatus) : null;
              // A cash toll sent without an amount is read from its photo (or by Fleet).
              const amountComing =
                (chip != null && chip !== 'read' && !(expense.amount > 0)) || (expense.type === 'toll' && !(expense.amount > 0));
              const day = isValid(new Date(expense.date)) ? format(new Date(expense.date), 'EEE d MMM') : '';
              const title =
                expense.type === 'fuel'
                  ? expense.stationTitle || expense.description || 'Fuel'
                  : expense.description || EXPENSE_KIND[expense.type].label;
              const meta =
                expense.type === 'fuel'
                  ? [day, expense.volume != null ? `${expense.volume} L` : null, expense.odometer != null ? `${Number(expense.odometer).toLocaleString('en-US')} km` : null]
                      .filter(Boolean)
                      .join(' · ')
                  : [day, EXPENSE_KIND[expense.type].plural].filter(Boolean).join(' · ');
              const openNeedsLook =
                chip === 'needs_look'
                  ? () =>
                      setNeedsLookFill({
                        id: expense.id,
                        // A saved copy (no signal) keeps dates as text.
                        date: new Date(expense.date),
                        odometer: expense.odometer,
                        reason: expense.needsLookReason,
                        captureId: expense.captureId,
                        paidWith: expense.paidWith || 'Cash',
                      })
                  : undefined;
              return (
                <ExpenseRow
                  key={expense.id}
                  kind={expense.type}
                  title={title}
                  meta={meta}
                  amount={amountComing ? null : jmd(Math.abs(expense.amount))}
                  onOpen={openNeedsLook}
                  openLabel={openNeedsLook ? `${title}, needs a look. Open` : undefined}
                  chips={
                    expense.type === 'fuel' ? (
                      <>
                        {chip ? <FuelFillChip chip={chip} /> : null}
                        {expense.paidWith ? <Chip tone="neutral">{expense.paidWith}</Chip> : null}
                        {expense.stationSubtitle ? (
                          <span className="min-w-0 truncate text-[12px] ck-muted" title={expense.stationSubtitle}>
                            {expense.stationSubtitle}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <ExpenseStatusChip status={expense.status} />
                    )
                  }
                />
              );
            })}
          </section>
        ) : null}

        {listFetched && !showAllRows && rows.length > LIST_PREVIEW_ROWS ? (
          <button type="button" onClick={() => setShowAllRows(true)} className="ck-btn ck-btn-secondary w-full">
            Show all {logWord(logCount)}
          </button>
        ) : null}

        <button type="button" onClick={() => setViewState('category_select')} className="ck-btn ck-btn-primary w-full">
          <Plus className="h-5 w-5" aria-hidden />
          Log expense
        </button>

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

  // Fuel log, photos first: its own screens and header.
  if (viewState === 'photo_first') {
    return (
      <div className="w-full min-w-0">
        <FuelPhotoFlow
          onBack={() => setViewState('category_select')}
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

  /** Cancel on a log screen: nothing is saved; back to this week's list. */
  const leaveLog = () => {
    tollScanGenRef.current += 1;
    setIsScanning(false);
    setSubmitError(null);
    setTollReadNote('');
    resetForm();
    setViewState('list');
  };

  const stepTitle =
    viewState === 'category_select'
      ? 'Log expense'
      : viewState === 'entry_details'
        ? 'Receipt details'
        : viewState === 'toll_scan'
          ? 'Scan toll receipt'
          : viewState === 'toll_review'
            ? 'Review toll details'
            : '';
  const stepLabel =
    viewState === 'category_select'
      ? undefined
      : category === 'Tolls'
        ? viewState === 'toll_scan'
          ? 'Step 1 of 2'
          : 'Step 2 of 2'
        : 'Step 2 of 2';
  const CategoryIcon = category === 'Maintenance' ? Wrench : Receipt;

  return (
    <div className="w-full min-w-0 max-w-full pb-8">
      <StepHeader
        title={stepTitle}
        step={stepLabel}
        onBack={goBack}
      >
        {viewState === 'entry_details' && category !== 'Fuel' ? (
          <Chip tone="mint" icon={CategoryIcon}>
            {category === 'Other Expenses' ? 'Other' : category}
          </Chip>
        ) : null}
        {viewState !== 'category_select' ? (
          <VehicleChip name={driverRecord?.assignedVehicleName || ''} plate={driverRecord?.assignedVehiclePlate || ''} />
        ) : null}
        {fuelEntry.locationMetadata ? (
          <Chip tone="mint" icon={CheckCircle2}>
            Location locked
          </Chip>
        ) : null}
      </StepHeader>

      <div>
          {viewState === 'category_select' && (
            <div className="space-y-3">
              {[
                { id: 'Fuel', label: 'Fuel', icon: Fuel },
                { id: 'Tolls', label: 'Tolls', icon: Ticket },
                { id: 'Maintenance', label: 'Maintenance', icon: Wrench },
                { id: 'Other Expenses', label: 'Other', icon: Receipt },
              ].map((item) => {
                const blocked = needsSignal && onlineOnlyCategory(item.id);
                return (
                  <button
                    type="button"
                    key={item.id}
                    disabled={blocked}
                    onClick={() => handleCategorySelect(item.id)}
                    data-testid={`expense-category-${item.id}`}
                    className="ck-glass flex min-h-[72px] w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--ck-raised)] disabled:cursor-default disabled:opacity-60"
                  >
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[color-mix(in_srgb,var(--ck-mint)_35%,transparent)] bg-[var(--ck-chip-active-bg)] ck-accent">
                      <item.icon className="h-6 w-6" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[18px] font-semibold ck-text">{item.label}</span>
                      {blocked ? <NeedsSignalNote className="mt-0.5" /> : null}
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 ck-muted" aria-hidden />
                  </button>
                );
              })}
            </div>
          )}

          {viewState === 'entry_details' && category !== 'Fuel' && (
            <form onSubmit={handleSubmit} className="space-y-4" id="expense-form" ref={formRef} noValidate>
              <ReceiptUploader
                label="Receipt photo"
                tip="Receipt photos are kept 14 days after approval, then removed. Amounts and dates stay."
                previewUrl={receiptPreview}
                isScanning={isScanning}
                onFileSelect={handleFileChange}
                onClear={() => {
                  setReceiptFile(null);
                  setReceiptPreview(null);
                }}
                draftExtras={{ viewState: 'entry_details', category }}
              />
              <Field label="Merchant or vendor" htmlFor="expense-merchant">
                <input
                  id="expense-merchant"
                  value={merchant}
                  onChange={(e) => setMerchant(e.target.value)}
                  placeholder="e.g. mechanic or parts store"
                  className={CK_INPUT}
                />
              </Field>
              <DateField id="expense-date" value={date} onChange={setDate} />
              <TimeField id="expense-time" value={time} onChange={setTime} />
              {!isFleetDriver ? (
                // Independent drivers have no fleet to read the photo: they keep the box.
                <AmountCard testId="expense-amount" value={null}>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    placeholder="0.00"
                    aria-label="Amount (J$)"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    required
                    className={`${CK_INPUT} ck-num mt-1 text-[22px] font-bold`}
                  />
                </AmountCard>
              ) : parseFloat(amount || '0') > 0 ? (
                <AmountCard testId="expense-amount" value={jmd(parseFloat(amount))} source="From receipt" />
              ) : (
                <AmountCard testId="expense-amount" value={null}>
                  <p className="text-[17px] ck-muted" role={isScanning ? 'status' : undefined}>
                    {isScanning ? 'Reading it from the receipt…' : 'From the receipt photo'}
                  </p>
                </AmountCard>
              )}
              <Field label="Notes (optional)" htmlFor="expense-notes">
                <textarea
                  id="expense-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                  className={`${CK_INPUT} h-auto min-h-[96px] py-3`}
                />
              </Field>
              {submitError ? (
                <p role="alert" className="rounded-2xl border border-[var(--ck-danger-border)] px-4 py-3 text-[14px] text-[var(--ck-danger)]">
                  {submitError}
                </p>
              ) : null}
              {needsSignal && onlineOnlyCategory(category) ? (
                <p className="flex justify-center" role="status">
                  <NeedsSignalNote text="Needs signal — this expense can't be saved on the phone" />
                </p>
              ) : null}
              <button
                type="submit"
                disabled={isSubmitting || (needsSignal && onlineOnlyCategory(category))}
                className="ck-btn ck-btn-primary w-full"
              >
                {isSubmitting ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : null}
                {isSubmitting ? 'Saving…' : 'Save expense'}
              </button>
              <CancelButton onClick={leaveLog} disabled={isSubmitting} />
            </form>
          )}

          {viewState === 'toll_scan' && (
            <div className="space-y-4">
              <div className="ck-glass p-5">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[17px] font-semibold ck-text">Toll receipt photo</p>
                  <InfoTip
                    label="About the toll receipt photo"
                    text="Get the whole receipt in the picture. We read the date, time and amount from it."
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!isScanning) void openTollCamera();
                  }}
                  disabled={isScanning}
                  aria-label="Take a photo of the toll receipt"
                  className="mt-4 flex min-h-[260px] w-full flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-[var(--ck-raised-border)] hover:bg-[var(--ck-raised)] disabled:cursor-default"
                >
                  {isScanning && receiptPreview ? (
                    <span role="status" className="flex flex-col items-center gap-3">
                      <Loader2 className="h-10 w-10 animate-spin ck-accent" aria-hidden />
                      <span className="text-[16px] font-semibold ck-text">Reading the receipt…</span>
                    </span>
                  ) : (
                    <span className="flex h-20 w-20 items-center justify-center rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-accent">
                      <Receipt className="h-10 w-10" aria-hidden />
                    </span>
                  )}
                </button>
              </div>
              {isScanning && receiptPreview ? (
                <CancelButton
                  label="Stop reading"
                  onClick={() => {
                    tollScanGenRef.current += 1;
                    setIsScanning(false);
                    setReceiptFile(null);
                    setReceiptPreview(null);
                    toast.info('Scan cancelled. Tap to try again.');
                  }}
                />
              ) : (
                <>
                  <button type="button" onClick={() => void openTollCamera()} className="ck-btn ck-btn-primary w-full">
                    <Camera className="h-5 w-5" aria-hidden />
                    Take photo
                  </button>
                  <CancelButton onClick={leaveLog} />
                </>
              )}
            </div>
          )}

          {/* Toll review — editable, works with no signal; the reader only fills empty fields (P1.1). */}
          {viewState === 'toll_review' && (
            <div className="space-y-4">
              <div className="ck-glass flex items-center gap-4 p-4">
                <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-muted">
                  {receiptPreview ? (
                    <img src={receiptPreview} alt="Toll receipt" className="h-full w-full object-cover" />
                  ) : (
                    <Receipt className="h-6 w-6" aria-hidden />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[16px] font-semibold ck-text">Receipt</p>
                  {tollReadNote === 'reading' ? (
                    <p className="flex items-center gap-1.5 text-[13px] ck-muted" role="status">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Reading…
                    </p>
                  ) : null}
                </div>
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
                  className="ck-btn ck-btn-secondary !min-h-12 shrink-0 px-4"
                >
                  <ScanLine className="h-5 w-5" aria-hidden />
                  Re-scan
                </button>
              </div>
              <DateField id="toll-date" value={date} onChange={setDate} />
              <TimeField id="toll-time" value={time} onChange={setTime} />
              <Field label="Plaza (optional)" htmlFor="toll-plaza">
                <input
                  id="toll-plaza"
                  value={plaza}
                  onChange={(e) => setPlaza(e.target.value)}
                  placeholder="e.g. Portmore"
                  className={CK_INPUT}
                />
              </Field>
              {Number(amount) > 0 ? (
                <AmountCard testId="toll-amount" value={jmd(Number(amount))} source="From receipt" />
              ) : (
                <AmountCard testId="toll-amount" value={null}>
                  <p className="text-[17px] ck-muted" role={tollReadNote === 'reading' ? 'status' : undefined}>
                    {tollReadNote === 'reading' ? 'Reading it from the receipt…' : 'From the receipt photo'}
                  </p>
                </AmountCard>
              )}
              {submitError ? (
                <p role="alert" className="rounded-2xl border border-[var(--ck-danger-border)] px-4 py-3 text-[14px] text-[var(--ck-danger)]">
                  {submitError}
                </p>
              ) : null}
              <button
                type="button"
                disabled={isSubmitting || !receiptFile}
                onClick={() => doSubmit()}
                className="ck-btn ck-btn-primary w-full"
              >
                {isSubmitting ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : null}
                {isSubmitting ? 'Saving…' : receiptFile ? 'Accept and save' : 'Take a photo of the toll receipt first'}
              </button>
              <CancelButton onClick={leaveLog} disabled={isSubmitting} />
            </div>
          )}
      </div>
    </div>
  );
}
