import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FuelLayout } from '../components/fuel/FuelLayout';
import { distanceLabel, usePumpChecks } from '../components/fuel/pump-check/pumpCheck';
import { Button } from '../components/ui/button';
import { Plus, RefreshCw, History, Loader2 } from 'lucide-react';
import { FuelCardList } from '../components/fuel/FuelCardList';
import { FuelCardModal } from '../components/fuel/FuelCardModal';
import { FuelCardAssignModal } from '../components/fuel/FuelCardAssignModal';
import { FuelLogModal } from '../components/fuel/FuelLogModal';
import { FuelLogTable, FUEL_LOGS_OPEN_VIEW_KEY } from '../components/fuel/FuelLogTable';
import { FuelConfiguration } from '../components/fuel/FuelConfiguration';
import {
  FuelIntegrityDesk,
  FuelIntegrityWeekActions,
  type FuelIntegritySubtab,
} from '../components/fuel/integrity/FuelIntegrityDesk';
import { BucketReconciliationView } from '../components/fuel/BucketReconciliationView';
import { MileageAdjustmentModal } from '../components/fuel/MileageAdjustmentModal';
import { AddFuelChoiceDialog } from '../components/fuel/AddFuelChoiceDialog';
import { fuelSaveErrorMessage } from '../utils/fuelSaveErrorMessage';
import {
  classifyFuelLogEdit,
  findAwaitingCashTxForFillGroup,
} from '../utils/fuelLogEditGate';
import { SplitCashResolveDialog } from '../components/fuel/SplitCashResolveDialog';
import { AdminSplitFillModal } from '../components/fuel/AdminSplitFillModal';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '../components/ui/sheet';
import {
  toEntryYmd,
  currentFuelWeekRange,
  resolveFuelActivityEarliestMonday,
  buildFuelReconciliationWeekOptions,
  fuelListWindow,
  fuelWeekBoundsFromPeriodId,
  generateFuelWeekOptions,
} from '../utils/fuelWeekPeriod';
import { useFleetTimezone, ymdToLocalDate } from '../utils/timezoneDisplay';
import { type PeriodWeekOption } from '../utils/periodWeekOptions';
import { format, parseISO, startOfWeek } from 'date-fns';
import { DisputeResolutionModal } from '../components/fuel/DisputeResolutionModal';
import { FuelReimbursementTable } from '../components/fuel/FuelReimbursementTable';
import { SubmitExpenseModal } from '../components/fuel/SubmitExpenseModal';
import { usePermissions } from '../hooks/usePermissions';
import { useInvalidateFuelReviewQueueCounts } from '../hooks/useFuelReviewQueueCounts';
import { fuelReviewQueueLookbackRange, FUEL_REVIEW_QUEUE_TX_PAGE_SIZE, FUEL_REVIEW_QUEUE_TX_MAX_PAGES } from '../utils/fuelReviewQueueLookback';
import { fuelService } from '../services/fuelService';
import { settlementService } from '../services/settlementService';
import { purgeFuelExpense, saveFuelExpense } from '../services/fuelExpenseMutationService';
import { FuelDisputeService } from '../services/fuelDisputeService';
import { api } from '../services/api';
import { RoamCardAccount } from '../components/fuel/RoamCardAccount';
import { FuelReconciliationDashboard } from '../components/fuel/reconciliation/FuelReconciliationDashboard';
import { useFuelSettlementReopenGate } from '../components/fuel/reconciliation/useFuelSettlementReopenGate';
import { useFuelForceClientMoneyDialog } from '../components/fuel/reconciliation/useFuelForceClientMoneyDialog';
import { deriveFuelReconciliationPeriods, enrichLandingPeriodsWithFlagCounts } from '../utils/fuelPeriodStatus';
import { listFuelLeakageReviewedWeeks } from '../utils/fuelLeakageReviewStore';
import { fetchTripsForFuelWeekPaged } from '../utils/fetchTripsForFuelWeek';
import { useFuelPeriods, FUEL_PERIODS_KEY } from '../hooks/useFuelPeriods';
import {
  mergeServerFirstLandingPeriods,
  serverLandingCoveringWeekStarts,
  serverLeakageReviewedWeekStarts,
  serverLockedWeekStarts,
  weekStartYmd,
} from '../utils/fuelPeriodServerMerge';
import { parseDataQualityVehicleReviews, reviewedVehicleIdSet } from '../utils/fuelDataQualityReview';
import { fuelPeriodFinalizeIdempotencyKey } from '../utils/fuelPeriodIdempotency';
import { fuelFinalizeProgressLabel, interpretFuelFinalizeJobResult } from '../utils/fuelFinalizeJobResult';
import { currentFuelSnapshotVersion } from '../utils/fuelPreparedSnapshot';
import {
  hasDistinctSecondApprove,
  needsHumanSecondApprover,
  resolveFuelAutoCloseDualApprovalMode,
  resolveFuelDualApprovalUiMode,
  resolveFuelSecondApproverThreshold,
  FUEL_SECOND_APPROVER_THRESHOLD,
} from '../utils/fuelDualApproval';
import {
  buildFuelFlagDeskRows,
  isFuelFillFlagWeekCleared,
  resolveOpenFlagCodeForAccept,
  listOpenFlagCodesForEntry,
  classifyFuelFillFlags,
} from '../utils/fuelFillFlagClassify';
import { buildStationMedianOutlierIdSet } from '../utils/fuelAnalyticsAggregates';
import {
  dispositionMapFromRows,
  upsertDispositionIntoMap,
} from '../utils/fuelFlagDisposition';
import { shouldCreateUnverifiedVendor } from '../utils/fuelUnverifiedVendorGate';
import { mergeFuelCardWithAssignmentHistory } from '../utils/mergeFuelCardWithAssignmentHistory';
import { supabase } from '../utils/supabase/client';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { Checkbox } from '../components/ui/checkbox';
import { Label } from '../components/ui/label';
import { Textarea } from '../components/ui/textarea';
import { toast } from 'sonner';
import { DateRange } from 'react-day-picker';
import type { FuelCard, FuelEntry, FuelScenario, MileageAdjustment, FuelDispute, WeeklyFuelReport, FinalizedFuelReport, JaaProgram } from '../types/fuel';
import type { FinancialTransaction } from '../types/data';
import type { Trip } from '../types/data';
import type { Vehicle } from '../types/vehicle';
import { FuelReconBusyProvider, useFuelReconBusy } from '../components/fuel/reconciliation/fuelReconBusyLock';
import { FuelServiceLineProvider, useFuelServiceLine } from '../contexts/FuelServiceLineContext';
import {
  computeFuelLineConservation,
  fuelEntryMatchesLineFilter,
} from '../utils/fuelServiceLineFilter';
import { countUnlinkedCardCharges } from '../utils/jaaFuelStatementMatcher';
import { fuelCardMatchesLine } from '../utils/fuelCardServiceLine';
import { integrityVehiclesForLine } from '../utils/fuelIntegrityServiceLine';
import { FuelPhoneWaitingCard, FuelReviewTiles, useFuelPhoneOutbox } from '../components/fuel/phone-fills/FuelPhoneWaitingCard';
import { fuelFillEditRight, fuelFillLockMessage, isPendingTabRow, isStationGateHeld, isStationHeldQueueRow } from '@roam/fuel-core';
import {
  FuelNeedsLookPanel,
  isFillNeedingLook,
  isPhoneFillBeingRead,
  isPhoneFillNeedingLook,
} from '../components/fuel/phone-fills/FuelNeedsLookPanel';
import { BarIcon, PhoneActions, PhoneAlert, PhoneFooter, PhoneHelp, usePhoneFrame } from '../components/phone/PhoneFrame';

export function FuelManagement(props: {
  defaultTab?: string;
  /** Vehicles ⋯ → Log fuel: open the Log fuel pop-up with this car picked, then call onLogFuelOpened. */
  logFuelForVehicleId?: string | null;
  onLogFuelOpened?: () => void;
  onViewDriverLedger?: (driverId: string) => void;
  onTabChange?: (tab: string) => void;
  /** When true, omit FuelLayout H1 — Week Reconciliation hub owns chrome. */
  embedded?: boolean;
  /** Monday week start (yyyy-MM-dd) from Close Week Review / deep link. */
  initialWeekStart?: string;
  /** Skip fuel period landing (Week Recon wizard embed). */
  hideReconLanding?: boolean;
  /** R2-16: Week Recon embed — lock fuel lens to this service line. */
  serviceLine?: 'rideshare' | 'rush_delivery';
  /** Week Reconciliation step 5 (WRA-01): sections layout, Finalize fuel finishes the step. */
  deskSections?: boolean;
  summaryTarget?: HTMLElement | null;
  onDeskFinalized?: () => void | Promise<void>;
}) {
  return (
    <FuelReconBusyProvider>
      <FuelServiceLineProvider>
        <FuelManagementInner {...props} />
      </FuelServiceLineProvider>
    </FuelReconBusyProvider>
  );
}

function FuelManagementInner({
  defaultTab = 'logs',
  logFuelForVehicleId,
  onLogFuelOpened,
  onViewDriverLedger,
  onTabChange,
  embedded = false,
  initialWeekStart,
  hideReconLanding = false,
  serviceLine,
  deskSections,
  summaryTarget,
  onDeskFinalized,
}: {
  defaultTab?: string;
  /** Vehicles ⋯ → Log fuel: open the Log fuel pop-up with this car picked, then call onLogFuelOpened. */
  logFuelForVehicleId?: string | null;
  onLogFuelOpened?: () => void;
  onViewDriverLedger?: (driverId: string) => void;
  onTabChange?: (tab: string) => void;
  embedded?: boolean;
  initialWeekStart?: string;
  hideReconLanding?: boolean;
  serviceLine?: 'rideshare' | 'rush_delivery';
  /** Week Reconciliation step 5 (WRA-01): sections layout, Finalize fuel finishes the step. */
  deskSections?: boolean;
  summaryTarget?: HTMLElement | null;
  onDeskFinalized?: () => void | Promise<void>;
}) {
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const invalidateReviewQueueCounts = useInvalidateFuelReviewQueueCounts();
  const { runExclusive, setMessage } = useFuelReconBusy();
  const { confirmIfNeeded: confirmSettlementReopen, dialog: settlementReopenDialog } =
    useFuelSettlementReopenGate();
  const { confirmIfMismatch: confirmForceClientMoney, dialog: forceClientMoneyDialog } =
    useFuelForceClientMoneyDialog();
  const { apiFilter, showTabs, unattributedOnly, setUnattributedOnly, setLine, line, unlinkedCardChargesOnly, setUnlinkedCardChargesOnly } = useFuelServiceLine();
  const [activeTab, setActiveTab] = useState(
    defaultTab === 'flags' ? 'integrity' : defaultTab,
  );
  const lastFuelDataLoadAtRef = useRef(0);

  // R2-16: Week Recon embed locks the fuel lens to the run's service line.
  // Prefer prop over URL tabs so filtering works even when line tabs are off.
  const effectiveApiFilter = serviceLine ?? apiFilter;
  useEffect(() => {
    if (!serviceLine) return;
    const tab = serviceLine === 'rush_delivery' ? 'delivery' : 'rideshare';
    if (line !== tab) setLine(tab);
  }, [serviceLine, line, setLine]);

  useEffect(() => {
    setActiveTab(defaultTab === 'flags' ? 'integrity' : defaultTab);
  }, [defaultTab]);

  const [integritySubtab, setIntegritySubtab] = useState<FuelIntegritySubtab>('fill-flags');
  const [integrityPreferredVehicleId, setIntegrityPreferredVehicleId] = useState<string | null>(
    null,
  );
  const [integrityTripsLoading, setIntegrityTripsLoading] = useState(false);

  const fleetTz = useFleetTimezone();

  // Shared active fuel week (Mon–Sun) — Logs / Recon / Reimbursements default from this.
  // Logs may temporarily diverge via allowCustomRange; recon week change resets logs override.
  const [activeFuelWeek, setActiveFuelWeek] = useState<DateRange | undefined>(() => {
    const hint = String(initialWeekStart || '').split('T')[0];
    if (/^\d{4}-\d{2}-\d{2}$/.test(hint)) {
      const from = ymdToLocalDate(hint);
      const to = ymdToLocalDate(hint);
      to.setDate(to.getDate() + 6);
      return { from, to };
    }
    const range = currentFuelWeekRange();
    return { from: range.from, to: range.to };
  });
  const [logCustomOverride, setLogCustomOverride] = useState(false);
  const [logDateRangeOverride, setLogDateRangeOverride] = useState<DateRange | undefined>(undefined);

  // Close Week / hub deep-link — apply Monday week when hint arrives or changes
  useEffect(() => {
    const hint = String(initialWeekStart || '').split('T')[0];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(hint)) return;
    const from = ymdToLocalDate(hint);
    const to = ymdToLocalDate(hint);
    to.setDate(to.getDate() + 6);
    setLogCustomOverride(false);
    setLogDateRangeOverride(undefined);
    setActiveFuelWeek({ from, to });
  }, [initialWeekStart]);

  // Align active week to fleet TZ once timezone is known
  useEffect(() => {
    if (!fleetTz) return;
    const range = currentFuelWeekRange(fleetTz);
    setActiveFuelWeek((prev) => {
      if (logCustomOverride) return prev;
      const nextStart = toEntryYmd(range.from);
      const prevStart = prev?.from ? toEntryYmd(prev.from) : '';
      if (nextStart === prevStart) return prev;
      return { from: range.from, to: range.to };
    });
  }, [fleetTz, logCustomOverride]);

  const reconciliationDateRange = activeFuelWeek;

  const logDateRange = logCustomOverride ? logDateRangeOverride : activeFuelWeek;

  const [activityMinDate, setActivityMinDate] = useState<string | null>(null);

  const fuelFetchWindow = useMemo(() => {
    const week = currentFuelWeekRange(fleetTz || undefined);
    const selectedStart = reconciliationDateRange?.from
      ? toEntryYmd(reconciliationDateRange.from)
      : toEntryYmd(week.from);
    const selectedEnd = reconciliationDateRange?.to
      ? toEntryYmd(reconciliationDateRange.to)
      : toEntryYmd(week.to);
    const currentEnd = toEntryYmd(week.to);

    // Logs/tx window = selected week only (+ fuelListWindow pad). Do NOT expand to
    // activityMinDate — that paged the entire history and saturated HTTP/1.1 (ROAM-FLEET-10).
    // Recon landing uses SQL periods; older weeks do not need every fill in memory.
    const endDate = selectedEnd > currentEnd ? selectedEnd : currentEnd;
    const base = fuelListWindow({ startYmd: selectedStart, endYmd: endDate });

    if (logCustomOverride && logDateRangeOverride?.from) {
      const customStart = toEntryYmd(logDateRangeOverride.from);
      const customEnd = toEntryYmd(logDateRangeOverride.to || logDateRangeOverride.from);
      return {
        startDate: customStart < base.startDate ? customStart : base.startDate,
        endDate: customEnd > base.endDate ? customEnd : base.endDate,
      };
    }
    return base;
  }, [reconciliationDateRange, logCustomOverride, logDateRangeOverride, fleetTz]);

  const setLogDateRange = (range: DateRange | undefined) => {
    const activeStart = activeFuelWeek?.from ? toEntryYmd(activeFuelWeek.from) : '';
    const activeEnd = activeFuelWeek?.to ? toEntryYmd(activeFuelWeek.to) : '';
    const nextStart = range?.from ? toEntryYmd(range.from) : '';
    const nextEnd = range?.to ? toEntryYmd(range.to) : '';
    const matchesActive = nextStart === activeStart && nextEnd === activeEnd;
    if (matchesActive || !range?.from) {
      setLogCustomOverride(false);
      setLogDateRangeOverride(undefined);
      if (range?.from) setActiveFuelWeek(range);
      return;
    }
    setLogCustomOverride(true);
    setLogDateRangeOverride(range);
  };

  const setReimbursementDateRange = (range: DateRange | undefined) => {
    if (range?.from) setActiveFuelWeek(range);
  };

  const reconciliationPeriodStart = reconciliationDateRange?.from
    ? format(reconciliationDateRange.from, 'yyyy-MM-dd')
    : undefined;
  const reconciliationPeriodEnd = reconciliationDateRange?.to
    ? format(reconciliationDateRange.to, 'yyyy-MM-dd')
    : reconciliationPeriodStart;

  const handleReconciliationPeriodSelect = (period: PeriodWeekOption) => {
    if (!period.startDate || !period.endDate) return;
    const [sy, sm, sd] = period.startDate.split('-').map(Number);
    const [ey, em, ed] = period.endDate.split('-').map(Number);
    const next = {
      from: new Date(sy, sm - 1, sd),
      to: new Date(ey, em - 1, ed),
    };
    setActiveFuelWeek(next);
    // Changing recon week resets logs custom override back to shared week
    setLogCustomOverride(false);
    setLogDateRangeOverride(undefined);
  };

  // Fuel Card State
  const [cards, setCards] = useState<FuelCard[]>([]);
  const [cardsLoading, setCardsLoading] = useState(true);
  const [cardsLoadError, setCardsLoadError] = useState<string | null>(null);
  const [jaaPrograms, setJaaPrograms] = useState<JaaProgram[]>([]);
  const [isCardModalOpen, setIsCardModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<FuelCard | null>(null);
  const [assigningCard, setAssigningCard] = useState<FuelCard | null>(null);

  const selfServePrograms = useMemo(
    () => jaaPrograms.filter((p) => p.mode === 'self_serve'),
    [jaaPrograms],
  );

  const isRoamManagedCard = useCallback(
    (card: FuelCard | null | undefined) => {
      if (!card?.jaaCompanyCode) return false;
      const cc = String(card.jaaCompanyCode).replace(/\D/g, '');
      return jaaPrograms.some(
        (p) => p.mode === 'roam_managed' && String(p.companyCode).replace(/\D/g, '') === cc,
      );
    },
    [jaaPrograms],
  );

  // Fuel Log State
  const [logs, setLogs] = useState<FuelEntry[]>([]);
  const [flagDispositions, setFlagDispositions] = useState<
    import('../utils/fuelFlagDisposition').FuelFlagDispositionMap
  >(() => new Map());
  const [flagDispositionsTruncated, setFlagDispositionsTruncated] = useState(false);
  const [fuelDataTruncated, setFuelDataTruncated] = useState(false);
  const [transactionsTruncated, setTransactionsTruncated] = useState(false);
  const [isLogModalOpen, setIsLogModalOpen] = useState(false);
  /** Car picked for a new fill opened from the Vehicles list. */
  const [logVehicleId, setLogVehicleId] = useState<string | undefined>(undefined);
  // Vehicles ⋯ → Log fuel lands here: the same Log fuel pop-up as the Log fuel button, car already picked.
  useEffect(() => {
    if (!logFuelForVehicleId) return;
    setEditingLog(null);
    setLogVehicleId(logFuelForVehicleId);
    setIsLogModalOpen(true);
    onLogFuelOpened?.();
  }, [logFuelForVehicleId, onLogFuelOpened]);
  // Once an open pop-up closes (saved or cancelled), the next Log fuel starts with no car picked.
  // Only on open → closed: on the first render the pop-up is still closed while the car is being set.
  const logWasOpenRef = useRef(false);
  useEffect(() => {
    if (logWasOpenRef.current && !isLogModalOpen) setLogVehicleId(undefined);
    logWasOpenRef.current = isLogModalOpen;
  }, [isLogModalOpen]);
  const [editingLog, setEditingLog] = useState<FuelEntry | null>(null);
  /** When Edit is opened from Flags desk — write `corrected` on save for these codes (R-3). */
  const [deskEditOpenCodes, setDeskEditOpenCodes] = useState<{
    entryId: string;
    codes: string[];
  } | null>(null);
  const [isAddFuelChoiceOpen, setIsAddFuelChoiceOpen] = useState(false);
  const [splitResolveTx, setSplitResolveTx] = useState<FinancialTransaction | null>(null);
  const [isResolvingSplit, setIsResolvingSplit] = useState(false);
  const [isSplitFillModalOpen, setIsSplitFillModalOpen] = useState(false);

  // Reimbursement State
  const [transactions, setTransactions] = useState<FinancialTransaction[]>([]);
  const [isSubmitExpenseModalOpen, setIsSubmitExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<FinancialTransaction | null>(null);
  const [deleteConfirmationId, setDeleteConfirmationId] = useState<string | null>(null);
  // Delete card from the ⋯ menu asks first (it used to delete straight away).
  const [cardToDelete, setCardToDelete] = useState<string | null>(null);
  const [deletingCard, setDeletingCard] = useState(false);
  const [deleteLogConfirmationId, setDeleteLogConfirmationId] = useState<string | null>(null);
  const [cascadeDelete, setCascadeDelete] = useState(true);
  const [deleteLogReason, setDeleteLogReason] = useState('');

  // Adjustment State
  const [adjustments, setAdjustments] = useState<MileageAdjustment[]>([]);
  const [isAdjustmentModalOpen, setIsAdjustmentModalOpen] = useState(false);
  const [adjustmentDefaults, setAdjustmentDefaults] = useState<{ vehicleId?: string, date?: Date }>({});

  // Dispute State
  const [disputes, setDisputes] = useState<FuelDispute[]>([]);
  const [selectedDispute, setSelectedDispute] = useState<FuelDispute | null>(null);
  const [isResolutionModalOpen, setIsResolutionModalOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  /** First fuel-logs fetch finished (even if empty) — avoids empty-state flash on recon. */
  const [fuelLogsHydrated, setFuelLogsHydrated] = useState(false);
  const [fuelLogsLoadError, setFuelLogsLoadError] = useState<string | null>(null);
  const [secondApproverThreshold, setSecondApproverThreshold] = useState(
    FUEL_SECOND_APPROVER_THRESHOLD,
  );
  const [autoCloseDualApprovalMode, setAutoCloseDualApprovalMode] = useState<
    'skip' | 'service_approve'
  >('skip');
  const [dualApprovalUiMode, setDualApprovalUiMode] = useState<'human' | 'service_only'>('human');


  // Assignment Data
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  // Fuel log photos-first: fills waiting on drivers' phones + driver names for the review panel.
  const phoneOutbox = useFuelPhoneOutbox();
  const phone = usePhoneFrame() !== null;
  /** Phone: the Review Queue list picked by hand; until then, the one with work in it. */
  const [pickedQueue, setPickedQueue] = useState<'look' | 'ready' | null>(null);
  const queuePart = pickedQueue ?? (transactions.some(isFillNeedingLook) ? 'look' : 'ready');
  const driverNameById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const d of drivers) {
      const name = String(d?.name || d?.driverName || '');
      if (!name) continue;
      for (const id of [d?.id, d?.driverId, d?.userId, d?.user_id]) if (id) map[String(id)] = name;
    }
    return map;
  }, [drivers]);
  /** Plate + "Make Model" for the phone-fill rows (Stitch screens 1 and 2). */
  const phoneFillVehicles = useMemo(() => {
    const map: Record<string, { plate?: string; car?: string }> = {};
    for (const v of vehicles) {
      if (!v?.id) continue;
      const car = [v.make, v.model].filter(Boolean).join(' ').trim();
      map[String(v.id)] = { plate: v.licensePlate || v.plate || undefined, car: car || undefined };
    }
    return map;
  }, [vehicles]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [scenarios, setScenarios] = useState<FuelScenario[]>([]);
  const [finalizedReports, setFinalizedReports] = useState<FinalizedFuelReport[]>([]);

  // WRA-41: the week Week Reconciliation opened the Fuel step for. It always belongs on this
  // screen's list (even outside its usual window, or with no fuel), so the step shows that week
  // instead of "This week is no longer on the list". It goes through the normal path below, so its
  // lock, reviews and flag counts come from the server like every other week.
  const deskWeekStart = useMemo(() => {
    const raw = deskSections && hideReconLanding ? String(initialWeekStart || '').split('T')[0] : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return '';
    // Always the Monday of that week, so it lines up with the screen's own Monday-based weeks.
    return format(startOfWeek(parseISO(raw), { weekStartsOn: 1 }), 'yyyy-MM-dd');
  }, [deskSections, hideReconLanding, initialWeekStart]);

  // Week list starts at first real fuel activity (not a hard-coded Dec 2025 launch date)
  const reconciliationWeekOptions = useMemo(() => {
    const earliest = resolveFuelActivityEarliestMonday(
      [activityMinDate, ...logs.map((e) => e.date)],
      finalizedReports.map((f) => f.weekStart),
      fleetTz || undefined,
    );
    const options = buildFuelReconciliationWeekOptions(earliest, fleetTz || undefined);
    if (deskWeekStart && !options.some((o) => o.startDate === deskWeekStart)) {
      const { startDate, endDate, label } = fuelWeekBoundsFromPeriodId(deskWeekStart);
      options.push({ id: startDate, label, startDate, endDate });
      // Same order as the rest of the list (newest first).
      options.sort((a, b) => (a.startDate < b.startDate ? 1 : a.startDate > b.startDate ? -1 : 0));
    }
    return options;
  }, [activityMinDate, logs, finalizedReports, fleetTz, deskWeekStart]);

  // Instant landing: query last ~52 weeks from "now" — do not wait for activity bounds.
  // The Week Reconciliation week is always inside the range, so its server row (lock, reviews) loads.
  const landingPeriodRange = useMemo(() => {
    const opts = generateFuelWeekOptions(52, fleetTz || undefined);
    let from = opts[opts.length - 1]?.startDate;
    let to = opts[0]?.startDate;
    if (deskWeekStart && from && to) {
      if (deskWeekStart < from) from = deskWeekStart;
      if (deskWeekStart > to) to = deskWeekStart;
    }
    return { from, to };
  }, [fleetTz, deskWeekStart]);

  const [periodsQueryReady, setPeriodsQueryReady] = useState(false);
  useEffect(() => {
    if (activeTab !== 'reconciliation') {
      setPeriodsQueryReady(false);
      return;
    }
    setPeriodsQueryReady(Boolean(landingPeriodRange.from && landingPeriodRange.to));
  }, [activeTab, landingPeriodRange.from, landingPeriodRange.to]);

  const {
    data: serverFuelPeriods = [],
    isPending: serverPeriodsPending,
    isError: serverPeriodsError,
  } = useFuelPeriods({
    from: landingPeriodRange.from,
    to: landingPeriodRange.to,
    // Flags desk needs lock status; recon also needs periods after recompute.
    enabled:
      Boolean(landingPeriodRange.from && landingPeriodRange.to) &&
      (activeTab === 'integrity' ||
        (activeTab === 'reconciliation' && periodsQueryReady)),
  });

  // P-3: when SQL covers every week option, land server-only (no browser derive).
  // Hollow open shells (ensure without materialize) do not count as covering.
  const fuelReconPeriods = useMemo(() => {
    const coveringWeekStarts = serverLandingCoveringWeekStarts(serverFuelPeriods);
    const serverByWeek = new Map(
      serverFuelPeriods.map((r) => [weekStartYmd(r.weekStart), r] as const),
    );
    const leakageReviewedWeeks = serverLeakageReviewedWeekStarts(serverFuelPeriods);
    for (const w of listFuelLeakageReviewedWeeks()) {
      if (!serverByWeek.has(w)) leakageReviewedWeeks.add(w);
    }
    const dataQualityReviewedByWeek = new Map<string, Set<string>>();
    for (const r of serverFuelPeriods) {
      const wk = weekStartYmd(r.weekStart);
      const ids = reviewedVehicleIdSet(
        parseDataQualityVehicleReviews(r.dataQualityVehicleReviews),
      );
      if (ids.size) dataQualityReviewedByWeek.set(wk, ids);
    }
    const needDeriveGaps = reconciliationWeekOptions.some(
      (w) => !coveringWeekStarts.has(w.startDate),
    );
    if (!needDeriveGaps) {
      return enrichLandingPeriodsWithFlagCounts(
        mergeServerFirstLandingPeriods(serverFuelPeriods, []),
        logs,
        flagDispositions,
      );
    }
    // The Week Reconciliation week is kept even with no fuel, but only once every fill has loaded (a failed or
    // cut-short load must never show a week with fuel as empty), so the step never opens on a half-loaded week.
    const keepDeskWeek =
      Boolean(deskWeekStart) && fuelLogsHydrated && !fuelLogsLoadError && !fuelDataTruncated;
    const derived =
      vehicles.length > 0 || logs.length > 0 || keepDeskWeek
        ? deriveFuelReconciliationPeriods({
            weekOptions: reconciliationWeekOptions,
            vehicles,
            fuelEntries: logs,
            disputes,
            finalizedReports,
            scenarios,
            liveReportsByWeek: undefined,
            leakageReviewedWeeks,
            lockedWeekStarts: serverLockedWeekStarts(serverFuelPeriods),
            dataQualityReviewedByWeek,
            dispositions: flagDispositions,
            keepWeekStarts: keepDeskWeek ? new Set([deskWeekStart]) : undefined,
          }).filter((d) => !coveringWeekStarts.has(d.startDate))
        : [];
    return enrichLandingPeriodsWithFlagCounts(
      mergeServerFirstLandingPeriods(serverFuelPeriods, derived),
      logs,
      flagDispositions,
    );
  }, [
    reconciliationWeekOptions,
    vehicles,
    logs,
    disputes,
    finalizedReports,
    scenarios,
    serverFuelPeriods,
    flagDispositions,
    deskWeekStart,
    fuelLogsHydrated,
    fuelLogsLoadError,
    fuelDataTruncated,
  ]);

  const reconLandingLoading =
    fuelReconPeriods.length === 0 &&
    (activeTab !== 'reconciliation' ||
      !periodsQueryReady ||
      serverPeriodsPending ||
      !fuelLogsHydrated);

  const outstandingFuelPeriods = useMemo(
    () => fuelReconPeriods.filter((p) => p.status === 'outstanding' && !p.locked),
    [fuelReconPeriods],
  );
  const inProgressFuelPeriods = useMemo(
    () => fuelReconPeriods.filter((p) => p.status === 'in_progress' && !p.locked),
    [fuelReconPeriods],
  );
  const completedFuelPeriods = useMemo(
    () => fuelReconPeriods.filter((p) => p.locked || p.status === 'completed'),
    [fuelReconPeriods],
  );

  const flagsPeriodOptions = useMemo(() => {
    const lockedByWeek = new Map(
      serverFuelPeriods.map((r) => [
        weekStartYmd(r.weekStart),
        isFuelFillFlagWeekCleared(r),
      ] as const),
    );
    return reconciliationWeekOptions.map((w) => ({
      weekStart: w.startDate,
      weekEnd: w.endDate,
      label: w.label,
      locked: lockedByWeek.get(w.startDate) === true,
    }));
  }, [reconciliationWeekOptions, serverFuelPeriods]);

  const [flagsWeekStart, setFlagsWeekStart] = useState<string | null>(null);
  const flagsSelectedWeekStart =
    flagsWeekStart || reconciliationPeriodStart || flagsPeriodOptions[0]?.weekStart || null;

  useEffect(() => {
    if (!flagsWeekStart && flagsPeriodOptions[0]?.weekStart) {
      setFlagsWeekStart(reconciliationPeriodStart || flagsPeriodOptions[0].weekStart);
    }
  }, [flagsPeriodOptions, reconciliationPeriodStart, flagsWeekStart]);

  // "Was it at the pump?": this week's fills on cars with a tracker, checked while Fuel Integrity is open.
  const flagsPumpIds = useMemo(() => {
    if (activeTab !== 'integrity' || !flagsSelectedWeekStart) return [];
    const opt = flagsPeriodOptions.find((p) => p.weekStart === flagsSelectedWeekStart);
    const weekEnd = opt?.weekEnd || reconciliationPeriodEnd || flagsSelectedWeekStart;
    const tracked = new Set((vehicles as Vehicle[]).filter((v) => v?.gpsTrackerId).map((v) => v.id));
    if (!tracked.size) return [];
    return logs
      .filter((e) => {
        const d = String(e.date || '').slice(0, 10);
        return e.vehicleId && tracked.has(e.vehicleId) && d >= flagsSelectedWeekStart && d <= weekEnd;
      })
      .map((e) => e.id);
  }, [activeTab, flagsSelectedWeekStart, flagsPeriodOptions, reconciliationPeriodEnd, logs, vehicles]);
  const { checks: flagsPumpChecks } = usePumpChecks(flagsPumpIds);
  const flagsNotAtPump = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of Object.values(flagsPumpChecks)) {
      if (c.result === 'not_at_pump') m.set(c.entryId, `Car not at the pump: ${distanceLabel(c.nearestM)} away`);
    }
    return m;
  }, [flagsPumpChecks]);

  const flagsDeskRows = useMemo(() => {
    if (!flagsSelectedWeekStart) return [];
    const opt = flagsPeriodOptions.find((p) => p.weekStart === flagsSelectedWeekStart);
    const weekEnd = opt?.weekEnd || reconciliationPeriodEnd || flagsSelectedWeekStart;
    const weekLocked = Boolean(opt?.locked);
    const outlierIds = buildStationMedianOutlierIdSet(
      logs,
      weekEnd,
      undefined,
      flagsSelectedWeekStart,
      weekEnd,
    );
    const plateByVehicleId = new Map<string, string>();
    for (const v of vehicles as Vehicle[]) {
      if (v?.id) {
        plateByVehicleId.set(
          v.id,
          (v as { licensePlate?: string }).licensePlate || v.id.slice(0, 8),
        );
      }
    }
    const driverNameById = new Map<string, string>();
    for (const d of drivers as Array<{
      id?: string;
      driverId?: string;
      name?: string;
      firstName?: string;
      lastName?: string;
    }>) {
      const id = d.id || d.driverId;
      if (!id) continue;
      const name =
        d.name || [d.firstName, d.lastName].filter(Boolean).join(' ') || 'Unknown driver';
      driverNameById.set(id, name);
    }
    return buildFuelFlagDeskRows(logs, {
      weekStartYmd: flagsSelectedWeekStart,
      weekEndYmd: weekEnd,
      weekLocked,
      outlierEntryIds: outlierIds,
      dispositions: flagDispositions,
      notAtPump: flagsNotAtPump,
      plateByVehicleId,
      driverNameById,
    });
  }, [
    flagsNotAtPump,
    flagsSelectedWeekStart,
    flagsPeriodOptions,
    reconciliationPeriodEnd,
    logs,
    vehicles,
    drivers,
    flagDispositions,
  ]);

  // Hydrate dispositions scoped to the active week’s entry IDs (R-2 — never org-wide clip).
  useEffect(() => {
    if (activeTab !== 'integrity' && activeTab !== 'reconciliation') return;
    let cancelled = false;
    const weekStart =
      activeTab === 'reconciliation'
        ? reconciliationPeriodStart
        : flagsSelectedWeekStart;
    const weekEndOpt =
      activeTab === 'reconciliation'
        ? reconciliationPeriodEnd
        : flagsPeriodOptions.find((p) => p.weekStart === flagsSelectedWeekStart)?.weekEnd ||
          reconciliationPeriodEnd ||
          flagsSelectedWeekStart;
    if (!weekStart || !weekEndOpt) return;
    const entryIds = logs
      .filter((e) => {
        const d = toEntryYmd(e.date);
        return d >= weekStart && d <= weekEndOpt;
      })
      .map((e) => e.id)
      .filter(Boolean);
    if (entryIds.length === 0) {
      setFlagDispositions(new Map());
      setFlagDispositionsTruncated(false);
      return;
    }
    void api
      .listFuelFlagDispositions({ entryIds })
      .then((res) => {
        if (cancelled) return;
        setFlagDispositions(dispositionMapFromRows(res.dispositions));
        setFlagDispositionsTruncated(Boolean(res.truncated));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    flagsSelectedWeekStart,
    flagsPeriodOptions,
    reconciliationPeriodStart,
    reconciliationPeriodEnd,
    logs,
  ]);

  // Dual-approval prefs for landing badges + finalize gate (org-scoped)
  useEffect(() => {
    if (activeTab !== 'reconciliation') return;
    let cancelled = false;
    void api
      .getPreferences()
      .then((prefs) => {
        if (cancelled) return;
        const p = prefs as {
          fuelSecondApproverThreshold?: number;
          fuelAutoCloseDualApprovalMode?: string;
          fuelDualApprovalUiMode?: string;
        };
        setSecondApproverThreshold(
          resolveFuelSecondApproverThreshold(p?.fuelSecondApproverThreshold),
        );
        setAutoCloseDualApprovalMode(
          resolveFuelAutoCloseDualApprovalMode(p?.fuelAutoCloseDualApprovalMode),
        );
        setDualApprovalUiMode(resolveFuelDualApprovalUiMode(p?.fuelDualApprovalUiMode));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  // If selection falls outside activity-based options (e.g. old Dec weeks), snap to current week
  useEffect(() => {
    if (!reconciliationWeekOptions.length || !reconciliationPeriodStart) return;
    const ok = reconciliationWeekOptions.some((o) => o.startDate === reconciliationPeriodStart);
    if (ok) return;
    const range = currentFuelWeekRange(fleetTz || undefined);
    setActiveFuelWeek({ from: range.from, to: range.to });
    setLogCustomOverride(false);
    setLogDateRangeOverride(undefined);
  }, [reconciliationWeekOptions, reconciliationPeriodStart, fleetTz]);

  // Phase 3: Bucket View State
  const [selectedBucketVehicle, setSelectedBucketVehicle] = useState<Vehicle | null>(null);
  const [isBucketSheetOpen, setIsBucketSheetOpen] = useState(false);

  // P-9: defer trips until bucket sheet opens — landing must not wait on trip waterfall.
  // Wizard trips come from the week already loaded for gap and stop-to-stop.
  useEffect(() => {
    if (activeTab !== 'reconciliation' || !periodsQueryReady || !isBucketSheetOpen) return;
    const fetchTripsForRange = async () => {
        if (!reconciliationDateRange?.from) return;
        try {
            const startDate = toEntryYmd(reconciliationDateRange.from);
            const endDate = toEntryYmd(reconciliationDateRange.to || reconciliationDateRange.from);
            const { trips: weekTrips, tripsTruncated } = await fetchTripsForFuelWeekPaged(
              startDate,
              endDate,
            );
            setTrips(weekTrips);
            if (tripsTruncated) setFuelDataTruncated(true);
        } catch (e) {
            console.error("Failed to fetch trips for range", e);
        }
    };
    fetchTripsForRange();
  }, [activeTab, periodsQueryReady, reconciliationDateRange, isBucketSheetOpen]);

  const integrityDateRange = useMemo((): DateRange | undefined => {
    if (!flagsSelectedWeekStart) return undefined;
    const opt = flagsPeriodOptions.find((p) => p.weekStart === flagsSelectedWeekStart);
    const weekEnd = opt?.weekEnd || flagsSelectedWeekStart;
    return {
      from: ymdToLocalDate(flagsSelectedWeekStart),
      to: ymdToLocalDate(weekEnd),
    };
  }, [flagsSelectedWeekStart, flagsPeriodOptions]);

  // Integrity Stop-to-stop tab needs trips for the selected week (same fetch as bucket sheet).
  useEffect(() => {
    if (activeTab !== 'integrity' || integritySubtab !== 'stop-to-stop') return;
    if (!flagsSelectedWeekStart) return;
    let cancelled = false;
    const run = async () => {
      setIntegrityTripsLoading(true);
      try {
        const opt = flagsPeriodOptions.find((p) => p.weekStart === flagsSelectedWeekStart);
        const weekEnd =
          opt?.weekEnd || reconciliationPeriodEnd || flagsSelectedWeekStart;
        const { trips: weekTrips, tripsTruncated } = await fetchTripsForFuelWeekPaged(
          flagsSelectedWeekStart,
          weekEnd,
        );
        if (cancelled) return;
        setTrips(weekTrips);
        if (tripsTruncated) setFuelDataTruncated(true);
      } catch (e) {
        console.error('Failed to fetch trips for integrity stop-to-stop', e);
      } finally {
        if (!cancelled) setIntegrityTripsLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    integritySubtab,
    flagsSelectedWeekStart,
    flagsPeriodOptions,
    reconciliationPeriodEnd,
  ]);

  const loadLogsAndTransactions = useCallback(async () => {
    const { startDate, endDate } = fuelFetchWindow;
    // R6: Review Queue backlog is not week-bounded — same lookback as the nav badge.
    const txRange =
      activeTab === 'reimbursements' ? fuelReviewQueueLookbackRange() : { startDate, endDate };
    if (activeTab === 'reimbursements') {
      // Post split cash that the statement already settled, before the queue paints.
      await fuelService.ensurePostedEntries(40).catch(() => ({ healed: 0, blocked: 0 }));
    }
    try {
      const [logsData, txData] = await Promise.all([
        // Paged fetch loads the whole date window (not a single 1500-row page) under
        // the service safety ceiling; on ceiling overflow it surfaces the partial count.
        fuelService.getAllFuelEntriesInRange({ startDate, endDate }).catch((err) => {
          console.error('[FuelManagement] getAllFuelEntriesInRange failed', err);
          if (typeof err?.partialCount === 'number' && typeof err?.totalCount === 'number') {
            toast.warning(
              `Loaded ${err.partialCount} of ${err.totalCount} fills — narrow the period.`,
            );
          } else {
            toast.error('Could not load fuel entries — try logging out and back in.');
          }
          return [] as FuelEntry[];
        }),
        api.getAllTransactionsInRange({
          startDate: txRange.startDate,
          endDate: txRange.endDate,
          ...(activeTab === 'reimbursements'
            ? {
                pageSize: FUEL_REVIEW_QUEUE_TX_PAGE_SIZE,
                maxPages: FUEL_REVIEW_QUEUE_TX_MAX_PAGES,
                fuelQueue: true,
              }
            : {}),
        }).catch((err) => {
          console.error('[FuelManagement] getAllTransactionsInRange failed', err);
          return [] as FinancialTransaction[];
        }),
      ]);
      setLogs(logsData);
      const logsTotal = (logsData as FuelEntry[] & { totalCount?: number }).totalCount;
      setFuelDataTruncated(typeof logsTotal === 'number' && logsData.length < logsTotal);
      setTransactions(txData);
      setTransactionsTruncated(
        (txData as FinancialTransaction[] & { truncated?: boolean }).truncated === true,
      );
      lastFuelDataLoadAtRef.current = Date.now();
      setFuelLogsLoadError(null);
      setFuelLogsHydrated(true);
    } catch (e) {
      console.error('[FuelManagement] Dated fuel/tx load failed', e);
      setFuelLogsLoadError(e instanceof Error ? e.message : 'Failed to load fuel logs.');
      setFuelLogsHydrated(true);
    }
  }, [fuelFetchWindow, activeTab]);

  useEffect(() => {
    void loadLogsAndTransactions();
  }, [loadLogsAndTransactions]);

  // Station checks (Dominion Fuel S1): while a fill waits for Roam, the Review Queue refreshes when the
  // window gets focus, when the connection comes back, and every 30 s while the page is in view.
  const hasStationHeldFill = useMemo(
    () => activeTab === 'reimbursements' && transactions.some((t) => t.status === 'Pending' && isStationGateHeld(t)),
    [activeTab, transactions],
  );
  useEffect(() => {
    if (!hasStationHeldFill) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') void loadLogsAndTransactions();
    };
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [hasStationHeldFill, loadLogsAndTransactions]);

  /** Approve refused because Roam must check the station first: show the fill as held right away. */
  const markStationHeld = useCallback((id: string, e: unknown) => {
    if ((e as { code?: string } | null)?.code !== 'STATION_CHECK') return false;
    setTransactions((prev) =>
      prev.map((t) =>
        t.id === id ? { ...t, metadata: { ...(t.metadata || {}), stationGateHold: true, stationCheckId: t.metadata?.stationCheckId || 'opening', gateReason: 'Roam is checking this station' } } : t,
      ),
    );
    invalidateReviewQueueCounts();
    toast.info("Roam is checking this station. The fill comes back here when it's done.");
    return true;
  }, [invalidateReviewQueueCounts]);

  const [serverFilteredLogs, setServerFilteredLogs] = useState<FuelEntry[] | null>(null);
  /** S3: full-window line totals when the primary logs page is truncated. */
  const [serverLineCounts, setServerLineCounts] = useState<{
    all: number;
    rideshare: number;
    rush_delivery: number;
    unattributed: number;
  } | null>(null);
  const [serverLineCountsLoading, setServerLineCountsLoading] = useState(false);

  // When the full window is truncated, re-fetch with server serviceLine so the tab is complete.
  useEffect(() => {
    if (!fuelDataTruncated || effectiveApiFilter === 'all') {
      setServerFilteredLogs(null);
      return;
    }
    let cancelled = false;
    const { startDate, endDate } = fuelFetchWindow;
    void fuelService
      .getAllFuelEntriesInRange({ startDate, endDate, serviceLine: effectiveApiFilter })
      .then((rows) => {
        if (!cancelled) setServerFilteredLogs(rows);
      })
      .catch(() => {
        if (!cancelled) setServerFilteredLogs(null);
      });
    return () => {
      cancelled = true;
    };
  }, [fuelDataTruncated, effectiveApiFilter, fuelFetchWindow]);

  // S3: never badge from truncated logs — fetch honest per-line totals (or omit until ready).
  useEffect(() => {
    if (!showTabs || !fuelDataTruncated) {
      setServerLineCounts(null);
      setServerLineCountsLoading(false);
      return;
    }
    let cancelled = false;
    setServerLineCountsLoading(true);
    setServerLineCounts(null);
    const { startDate, endDate } = fuelFetchWindow;
    void fuelService
      .getFuelEntryLineCounts({ startDate, endDate })
      .then((counts) => {
        if (!cancelled) {
          setServerLineCounts(counts);
          setServerLineCountsLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setServerLineCounts(null);
          setServerLineCountsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [showTabs, fuelDataTruncated, fuelFetchWindow]);

  const lineConservation = useMemo(() => computeFuelLineConservation(logs), [logs]);

  const displayLogs = useMemo(() => {
    // Unlinked lens needs statement rows — skip service-line server filter.
    if (unlinkedCardChargesOnly) return logs;
    if (serverFilteredLogs && effectiveApiFilter !== 'all') return serverFilteredLogs;
    if (effectiveApiFilter === 'all') return logs;
    return logs.filter((e) => fuelEntryMatchesLineFilter(e, effectiveApiFilter));
  }, [logs, effectiveApiFilter, serverFilteredLogs, unlinkedCardChargesOnly]);

  const serviceLineCounts = useMemo(() => {
    if (!showTabs) return undefined;
    // Inside Week Reconciliation the tabs count that week's fills only, not every fill ever.
    if (deskWeekStart) {
      if (!fuelLogsHydrated || fuelLogsLoadError) return undefined;
      const { startDate, endDate } = fuelWeekBoundsFromPeriodId(deskWeekStart);
      const week = computeFuelLineConservation(
        logs.filter((e) => {
          const d = String(e.date || '').slice(0, 10);
          return d >= startDate && d <= endDate;
        }),
      );
      return { all: week.allCount, rideshare: week.rideshareCount, delivery: week.deliveryCount };
    }
    // Truncated: omit badges until server totals land — never show understated counts.
    if (fuelDataTruncated) {
      if (serverLineCountsLoading || !serverLineCounts) return undefined;
      return {
        all: serverLineCounts.all,
        rideshare: serverLineCounts.rideshare,
        delivery: serverLineCounts.rush_delivery,
      };
    }
    return {
      all: lineConservation.allCount,
      rideshare: lineConservation.rideshareCount,
      delivery: lineConservation.deliveryCount,
    };
  }, [
    showTabs,
    deskWeekStart,
    fuelLogsHydrated,
    fuelLogsLoadError,
    logs,
    fuelDataTruncated,
    serverLineCounts,
    serverLineCountsLoading,
    lineConservation,
  ]);

  const unattributedCountForUi = useMemo(() => {
    if (fuelDataTruncated && serverLineCounts) return serverLineCounts.unattributed;
    if (fuelDataTruncated) return undefined;
    return lineConservation.unattributedCount;
  }, [fuelDataTruncated, serverLineCounts, lineConservation.unattributedCount]);

  const unlinkedCardChargesCountForUi = useMemo(() => {
    return countUnlinkedCardCharges(logs);
  }, [logs]);

  // Cards multi-home — do not expect tab counts to sum to All.
  const displayCards = useMemo(() => {
    if (!showTabs || apiFilter === 'all' || unattributedOnly) return cards;
    const line = apiFilter === 'rush_delivery' ? 'rush_delivery' : 'rideshare';
    return cards.filter((c) => fuelCardMatchesLine(c, line, vehicles, drivers));
  }, [cards, showTabs, apiFilter, unattributedOnly, vehicles, drivers]);

  const integrityVehicles = useMemo(() => {
    if (!showTabs || apiFilter === 'all' || unattributedOnly) return vehicles;
    const line = apiFilter === 'rush_delivery' ? 'rush_delivery' : 'rideshare';
    return integrityVehiclesForLine(vehicles, line);
  }, [vehicles, showTabs, apiFilter, unattributedOnly]);

  const integrityVehicleIdSet = useMemo(
    () => new Set(integrityVehicles.map((v) => v.id).filter(Boolean) as string[]),
    [integrityVehicles],
  );

  const displayFlagsDeskRows = useMemo(() => {
    if (!showTabs || apiFilter === 'all' || unattributedOnly) return flagsDeskRows;
    // FuelFlagDeskRow has vehicle on entry — top-level vehicleId does not exist (was a no-op filter).
    return flagsDeskRows.filter((row) => {
      const vid = row.entry?.vehicleId;
      return Boolean(vid) && integrityVehicleIdSet.has(String(vid));
    });
  }, [flagsDeskRows, showTabs, apiFilter, unattributedOnly, integrityVehicleIdSet]);

  // Silent refresh when switching to Logs / Review / Flags if data is stale (>30s)
  useEffect(() => {
    if (activeTab !== 'logs' && activeTab !== 'reimbursements' && activeTab !== 'integrity') return;
    const age = Date.now() - lastFuelDataLoadAtRef.current;
    if (lastFuelDataLoadAtRef.current > 0 && age > 30_000) {
      void loadLogsAndTransactions();
    }
  }, [activeTab, loadLogsAndTransactions]);

  const coreLoadedRef = useRef(false);
  const reconLoadedRef = useRef(false);
  const fullLoadedRef = useRef(false);

  const loadData = useCallback(async (
    silent = false,
    opts?: { scope?: 'core' | 'recon' | 'full' },
  ) => {
      const scope =
        opts?.scope ||
        (activeTab === 'logs' || activeTab === 'reimbursements' || activeTab === 'integrity'
          ? 'core'
          : activeTab === 'reconciliation' || activeTab === 'configuration'
            ? 'recon'
            : 'full');
      if (!silent) setIsRefreshing(true);
      try {
          // Names first — Transaction Logs only needs vehicles/drivers for display.
          const vehiclesP = api.getVehicles().catch((err) => {
              console.error('[FuelManagement] getVehicles failed', err);
              toast.error('Could not load vehicles — session may have expired.');
              return [];
          });
          const driversP = api.getDrivers().catch(() => []);

          if (scope === 'core') {
              const [vData, dData] = await Promise.all([vehiclesP, driversP]);
              setVehicles(vData);
              setDrivers(dData);
              setCardsLoading(false);
              coreLoadedRef.current = true;
              if (!silent) toast.success('Data refreshed');
              return;
          }

          // Recon/config need scenarios/disputes — finalized + activity-bounds are deferred
          // until after periods arm so they do not join the mount HTTP/1.1 storm (ROAM-FLEET-10).
          const scenariosP = fuelService.getFuelScenarios().catch(() => []);
          const adjsP = fuelService.getMileageAdjustments().catch(() => []);
          const disputesP = FuelDisputeService.getAllDisputes().catch(() => []);

          if (scope === 'recon') {
              // C-6: cards are required for fill→driver attribution on the recon path.
              const cardsP = fuelService.getFuelCards().then(
                  (data) => data,
                  (err) => {
                      console.error('[FuelManagement] getFuelCards failed (recon)', err);
                      throw err;
                  },
              );
              try {
                  const [vData, dData, scenariosData, adjsData, disputesData, cardsData] =
                      await Promise.all([
                          vehiclesP,
                          driversP,
                          scenariosP,
                          adjsP,
                          disputesP,
                          cardsP,
                      ]);
                  setVehicles(vData);
                  setDrivers(dData);
                  setScenarios(scenariosData);
                  setAdjustments(adjsData);
                  setDisputes(disputesData);
                  setCards(cardsData);
                  setCardsLoadError(null);
              } catch (cardErr: any) {
                  console.error('[FuelManagement] Recon load failed', cardErr);
                  // Still load non-card recon data so the landing is usable.
                  const [vData, dData, scenariosData, adjsData, disputesData] =
                      await Promise.all([
                          vehiclesP,
                          driversP,
                          scenariosP,
                          adjsP,
                          disputesP,
                      ]);
                  setVehicles(vData);
                  setDrivers(dData);
                  setScenarios(scenariosData);
                  setAdjustments(adjsData);
                  setDisputes(disputesData);
                  setCardsLoadError(cardErr?.message || 'Failed to load cards');
              }
              setCardsLoading(false);
              coreLoadedRef.current = true;
              reconLoadedRef.current = true;
              if (!silent) toast.success('Data refreshed');
              return;
          }

          // Heal in background — must not block Card Inventory / first paint
          void fuelService.ensurePostedEntries(40).catch(() => ({ healed: 0, blocked: 0 }));

          const cardsP = fuelService.getFuelCards().then(
              (data) => data,
              (err) => {
                  console.error('[FuelManagement] getFuelCards failed', err);
                  throw err;
              },
          );
          const programsP = fuelService.getJaaPrograms().catch(() => [] as JaaProgram[]);

          // Card Inventory only needs cards (+ drivers/vehicles for Assigned To)
          try {
              const [vData, dData, cardsData, programsData] = await Promise.all([
                  vehiclesP,
                  driversP,
                  cardsP,
                  programsP,
              ]);
              setVehicles(vData);
              setDrivers(dData);
              setCards(cardsData);
              setJaaPrograms(programsData);
              setCardsLoadError(null);
              setCardsLoading(false);
          } catch (cardErr: any) {
              console.error('[FuelManagement] Card inventory load failed', cardErr);
              setCardsLoadError(cardErr?.message || 'Failed to load cards');
              setCardsLoading(false);
              // Keep previous cards if any — never pretend the inventory was empty
          }

          const [scenariosData, adjsData, disputesData] =
              await Promise.all([scenariosP, adjsP, disputesP]);

          setScenarios(scenariosData);
          setAdjustments(adjsData);
          setDisputes(disputesData);
          coreLoadedRef.current = true;
          reconLoadedRef.current = true;
          fullLoadedRef.current = true;

          if (!silent) toast.success("Data refreshed");
      } catch (e) {
          console.error("Failed to load fuel management data", e);
          toast.error("Failed to load initial data");
          setCardsLoading(false);
      } finally {
          setIsRefreshing(false);
      }
  }, [activeTab]);

  // Sequential post-paint: activity-bounds → one finalized-reports call (ROAM-FLEET-10).
  // Never parallel with recompute/periods/trips/logs on recon mount.
  useEffect(() => {
    if (activeTab === 'logs' || activeTab === 'reimbursements' || activeTab === 'integrity') return;
    if (activeTab === 'reconciliation' && !periodsQueryReady) return;
    let cancelled = false;
    const delayMs = activeTab === 'reconciliation' ? 900 : 200;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const bounds = await fuelService.getFuelActivityBounds().catch(() => ({
            minDate: null as string | null,
          }));
          if (cancelled) return;
          const minDate = bounds.minDate;
          if (minDate) {
            setActivityMinDate((prev) => (prev === minDate ? prev : minDate));
          }
          const weekStartFrom = minDate || fuelFetchWindow.startDate;
          const data = await api
            .getFinalizedReports({
              weekStartFrom,
              weekStartTo: fuelFetchWindow.endDate,
            })
            .catch(() => []);
          if (!cancelled) setFinalizedReports(Array.isArray(data) ? data : []);
        } catch {
          /* non-blocking */
        }
      })();
    }, delayMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeTab, periodsQueryReady, fuelFetchWindow.startDate, fuelFetchWindow.endDate]);

  // Tab-scoped bootstrap — logs/flags stay light; recon loads cards (C-6); cards tab loads full bundle.
  useEffect(() => {
    if (activeTab === 'logs' || activeTab === 'reimbursements' || activeTab === 'integrity') {
      if (coreLoadedRef.current || reconLoadedRef.current || fullLoadedRef.current) return;
      void loadData(true, { scope: 'core' });
      return;
    }
    if (activeTab === 'cards') {
      if (fullLoadedRef.current) return;
      void loadData(true, { scope: 'full' });
      return;
    }
    // reconciliation / configuration
    if (reconLoadedRef.current || fullLoadedRef.current) return;
    void loadData(true, { scope: 'recon' });
  }, [activeTab, loadData]);

  // When opening Add Fill from Logs, warm cards if still empty.
  useEffect(() => {
    if (!isLogModalOpen || cards.length > 0) return;
    void fuelService
      .getFuelCards()
      .then((data) => {
        setCards(data);
        setCardsLoadError(null);
      })
      .catch((err) => {
        console.error('[FuelManagement] Lazy card load failed', err);
      });
  }, [isLogModalOpen, cards.length]);

  // Lightweight refresh for fuel entries only (used after Bulk Assign)
  const refreshLogs = useCallback(async () => {
    await loadLogsAndTransactions();
  }, [loadLogsAndTransactions]);

  // Card Handlers
  const handleSaveCard = useCallback(async (card: FuelCard) => {
      try {
          const previous = cards.find((c) => c.id === card.id) || editingCard || assigningCard || null;
          const withHistory = mergeFuelCardWithAssignmentHistory(previous, card, {
            drivers: drivers as any,
            vehicles: vehicles as any,
          });
          const savedCard = await fuelService.saveFuelCard(withHistory);
          const exists = cards.some((c) => c.id === savedCard.id);
          if (exists || editingCard || assigningCard) {
              setCards(prev => prev.map(c => c.id === savedCard.id ? savedCard : c));
              toast.success(assigningCard ? "Driver assignment saved" : "Fuel card updated");
          } else {
              setCards(prev => [...prev, savedCard]);
              toast.success("Fuel card added");
          }
          setIsCardModalOpen(false);
          setEditingCard(null);
          setAssigningCard(null);
      } catch (e: any) {
          console.error(e);
          toast.error(e?.message || "Failed to save fuel card");
      }
  }, [editingCard, assigningCard, cards, drivers, vehicles]);

  const handleDeleteCard = useCallback((id: string) => {
      const card = cards.find((c) => c.id === id);
      if (isRoamManagedCard(card)) {
          toast.error("Roam-managed cards cannot be deleted here. Contact Roam admin.");
          return;
      }
      setCardToDelete(id);
  }, [cards, isRoamManagedCard]);

  const confirmDeleteCard = async () => {
      const id = cardToDelete;
      if (!id || deletingCard) return;
      setDeletingCard(true);
      try {
          await fuelService.deleteFuelCard(id);
          setCards(prev => prev.filter(c => c.id !== id));
          toast.success("Fuel card deleted");
          setCardToDelete(null);
      } catch (e: any) {
          console.error(e);
          toast.error(e?.message || "Couldn't delete the fuel card. Try again.");
      } finally {
          setDeletingCard(false);
      }
  };
  const cardToDeleteRow = cardToDelete ? cards.find((c) => c.id === cardToDelete) : undefined;

  // Log Handlers
  type GasCardAnchorSave = { _saveAsGasCardAnchor: true; fuelEntry: FuelEntry };
  const isGasCardAnchorSave = (
    v: FuelEntry | FuelEntry[] | GasCardAnchorSave,
  ): v is GasCardAnchorSave =>
    typeof v === 'object' &&
    v !== null &&
    !Array.isArray(v) &&
    '_saveAsGasCardAnchor' in v &&
    (v as GasCardAnchorSave)._saveAsGasCardAnchor === true;

  const handleSaveLog = async (entryOrEntries: FuelEntry | FuelEntry[] | GasCardAnchorSave) => {
      setIsSyncing(true);
      try {
          // Narrow once: array → gas-card anchor → single FuelEntry (§12 / R5 handleSaveLog).
          if (Array.isArray(entryOrEntries)) {
              // Bulk Mode
              const promises = entryOrEntries.map(entry => fuelService.saveFuelEntry(entry));
              const savedLogs = await Promise.all(promises);
              
              /* 
                 Phase 6: Legacy Auto-Settlement Disabled.
                 Settlement is now handled via the "Finalize" flow in Reconciliation Table.
                 (No getFuelScenarios fetch — R6-2; that call had no consumers.)
              */
              
              // Phase 7: Bulk vendor creation for entries without GPS/verified stations (R6-1).
              const vendorCreationPromises = savedLogs
                  .filter((log) => shouldCreateUnverifiedVendor(log))
                  .map((log) => {
                      const vendorName = String(log.location).trim();
                      return api.createUnverifiedVendor({
                          transactionId: log.transactionId!,
                          vendorName,
                          sourceType: 'no_gps'
                      }).catch(err => {
                          console.warn(`[Vendor Gate] Failed to create vendor for ${vendorName}:`, err);
                          return null;
                      });
                  });
              
              if (vendorCreationPromises.length > 0) {
                  await Promise.all(vendorCreationPromises);
                  console.log(`[Vendor Gate] Created ${vendorCreationPromises.length} unverified vendors from bulk entry`);
              }
              
              setLogs(prev => [...savedLogs, ...prev]);
              toast.success(`Successfully recorded ${savedLogs.length} transactions (Pending Reconciliation)`);
          } else if (isGasCardAnchorSave(entryOrEntries)) {
              // Gas Card Known fill = odometer anchor only (same as Submit Expense Gas Card)
              const saved = await fuelService.saveFuelEntry(entryOrEntries.fuelEntry);
              const softDupId = (saved as FuelEntry & { softDuplicateOf?: string }).softDuplicateOf;
              if (
                  softDupId ||
                  (saved.id !== entryOrEntries.fuelEntry.id &&
                      String(saved.paymentSource || '') !== 'Gas_Card')
              ) {
                  toast.error(
                      'Gas Card odometer log was blocked as a duplicate of another fill. Deploy the dual-pay fix or check for a true re-submit.',
                  );
                  void loadLogsAndTransactions();
                  return;
              }
              if ((saved as FuelEntry & { gateHeld?: boolean }).gateHeld) {
                  toast.error('Select a verified station so the Gas Card log posts to Transaction Logs.');
                  void loadLogsAndTransactions();
                  return;
              }
              setLogs((prev) => [saved, ...prev.filter((l) => l.id !== saved.id)]);
              toast.success('Gas Card odometer logged — waiting for Roam Fuels statement');
              setIsLogModalOpen(false);
              setEditingLog(null);
              setDeskEditOpenCodes(null);
              void loadLogsAndTransactions();
              return;
          } else {
              // Single Mode — FuelEntry after array / gas-card arms
              const entry = entryOrEntries;
              
              // Phase 1: Foundation & Persistence
              // If we are editing, we should mark it as edited in metadata
              const payload = editingLog ? {
                  ...entry,
                  correctionReason:
                      (entry as FuelEntry & { correctionReason?: string }).correctionReason ||
                      entry.metadata?.editReason ||
                      'Admin correction',
                  metadata: {
                      ...entry.metadata,
                      isEdited: true,
                      lastEditedAt: new Date().toISOString(),
                      editReason: entry.metadata?.editReason
                  }
              } : entry;

              const savedLog = await fuelService.saveFuelEntry(payload);

              const softDupId = (savedLog as FuelEntry & { softDuplicateOf?: string }).softDuplicateOf;
              const looksLikeSoftDup =
                  !!softDupId ||
                  (!editingLog &&
                      savedLog.id !== entry.id &&
                      (Number(savedLog.amount) !== Number(entry.amount) ||
                          String(savedLog.paymentSource || '') !== String(entry.paymentSource || '')));
              if (looksLikeSoftDup) {
                  toast.warning(
                      "This fill matches an existing log at the same odometer/time — no second entry was created. If cash and gas card both happened, change the time by a few minutes or check Paid By.",
                  );
                  void loadLogsAndTransactions();
                  return;
              }
              if ((savedLog as FuelEntry & { gateHeld?: boolean }).gateHeld) {
                  toast.warning(
                      "Saved to station review (Learnt) — pick a verified station so it posts to Transaction Logs.",
                  );
                  void loadLogsAndTransactions();
                  return;
              }
              
              /* 
                 Phase 6: Legacy Auto-Settlement Disabled.
                 Settlement is now handled via the "Finalize" flow in Reconciliation Table.
                 (No getFuelScenarios fetch — R6-2; that call had no consumers.)
              */

              // Phase 7: Auto-create unverified vendor if entry lacks GPS (R6-1).
              if (shouldCreateUnverifiedVendor(savedLog, { skip: Boolean(editingLog) })) {
                  const vendorName = String(savedLog.location).trim();
                  try {
                      await api.createUnverifiedVendor({
                          transactionId: savedLog.transactionId!,
                          vendorName,
                          sourceType: 'no_gps'
                      });
                      console.log(`[Vendor Gate] Created unverified vendor for: ${vendorName}`);
                  } catch (vendorError: any) {
                      console.warn('[Vendor Gate] Failed to create unverified vendor:', vendorError);
                      // Don't block the main flow - just log the error
                  }
              }

              if (editingLog) {
                  // Phase 13: Financial Ledger Sync Hardening (Step 13.1)
                  const transactionId = savedLog.transactionId;
                  const existingTx = transactions.find(t => (transactionId && t.id === transactionId) || t.metadata?.sourceId === savedLog.id);
                  
                  if (existingTx) {
                      try {
                          await api.saveTransaction({
                              ...existingTx,
                              // Preserve the sign of the original transaction while updating the magnitude
                              amount: existingTx.amount < 0 ? -Math.abs(savedLog.amount) : Math.abs(savedLog.amount),
                              date: (savedLog.date || entry.date || '').split('T')[0],
                              description: `Fuel: ${savedLog.location || 'Unknown Station'} - ${savedLog.liters}L @ $${(savedLog.amount / (savedLog.liters || 1)).toFixed(3)}/L`,
                              driverId: savedLog.driverId,
                              vehicleId: savedLog.vehicleId,
                              driverName: getDriverName(savedLog.driverId),
                              odometer: savedLog.odometer ?? undefined,
                              quantity: savedLog.liters,
                              metadata: {
                                  ...existingTx.metadata,
                                  isEdited: true,
                                  lastEditedAt: new Date().toISOString(),
                                  editReason: entry.metadata?.editReason,
                                  syncSource: 'fuel_log',
                                  odometer: savedLog.odometer,
                                  fuelVolume: savedLog.liters
                              }
                          });
                      } catch (e) {
                          console.error("Failed to sync changes to associated financial transaction", e);
                      }
                  }
                  
                  setLogs(prev => prev.map(l => l.id === savedLog.id ? savedLog : l));
                  // R-3: desk-originated edit writes `corrected` for open codes stashed at open.
                  if (
                    deskEditOpenCodes &&
                    deskEditOpenCodes.entryId === (editingLog.id || savedLog.id) &&
                    deskEditOpenCodes.codes.length > 0
                  ) {
                    const periodId =
                      serverFuelPeriods.find(
                        (r) => weekStartYmd(r.weekStart) === flagsSelectedWeekStart,
                      )?.id || null;
                    // R4-1: one narrow so metadata is typed on the union arm.
                    const src = entry as FuelEntry & { correctionReason?: string };
                    const note =
                      String(
                        src.correctionReason ||
                          src.metadata?.editReason ||
                          'Corrected via Flags desk edit',
                      ).trim() || 'Corrected via Flags desk edit';
                    for (const flagCode of deskEditOpenCodes.codes) {
                      try {
                        const classified = classifyFuelFillFlags(savedLog, {
                          dispositions: flagDispositions,
                        });
                        const severity =
                          classified.reasons.find((r) => r.code === flagCode)?.severity ||
                          'warning';
                        const res = await api.upsertFuelFlagDisposition({
                          entryId: deskEditOpenCodes.entryId,
                          flagCode,
                          action: 'corrected',
                          note,
                          periodId,
                          severity,
                        });
                        const disp = (res as { disposition?: Record<string, unknown> })
                          ?.disposition;
                        setFlagDispositions((prev) =>
                          upsertDispositionIntoMap(prev, {
                            entryId: deskEditOpenCodes.entryId,
                            flagCode: String(disp?.flagCode || flagCode),
                            action: 'corrected',
                            note,
                            actorId: disp?.actorId != null ? String(disp.actorId) : null,
                            at:
                              disp?.at != null
                                ? String(disp.at)
                                : new Date().toISOString(),
                            periodId,
                          }),
                        );
                      } catch (dispErr) {
                        console.warn(
                          '[FuelManagement] corrected disposition failed',
                          flagCode,
                          dispErr,
                        );
                      }
                    }
                    setDeskEditOpenCodes(null);
                  }
                  toast.success("Transaction updated & financial ledger synced");
              } else {
                  setLogs(prev => [savedLog, ...prev]);
                  toast.success("Transaction recorded (Pending Reconciliation)");
              }
          }
          setIsLogModalOpen(false);
          setEditingLog(null);
          setDeskEditOpenCodes(null);
          void loadLogsAndTransactions();
          // Keep names/cards warm without re-running the full recon/cards bundle.
          void loadData(true, { scope: activeTab === 'logs' ? 'core' : 'full' });
      } catch (e) {
          console.error(e);
          toast.error(fuelSaveErrorMessage(e, 'Failed to save transaction(s)'));
      } finally {
          setIsSyncing(false);
      }
  };

  const handleDeleteLog = useCallback(async (id: string) => {
      setDeleteLogConfirmationId(id);
      setCascadeDelete(true);
      setDeleteLogReason('');
  }, []);

  const handleApproveLogReview = useCallback(async (
      id: string,
      odometer: number,
      notes?: string,
  ) => {
      try {
          const updated = await api.approveExpense(id, notes, odometer);
          // RQ-08: update the one row; Transaction Logs loads its own list when opened.
          setTransactions(prev => prev.map(t => t.id === id ? updated : t));
          invalidateReviewQueueCounts();
          toast.success("Posted to Transaction Logs");
      } catch (e) {
          if (markStationHeld(id, e)) return;
          console.error(e);
          toast.error(e instanceof Error && e.message ? e.message : "Could not approve this fill");
      }
  }, [loadLogsAndTransactions, invalidateReviewQueueCounts, markStationHeld]);

  // Reimbursement Handlers
  const handleApproveReimbursement = useCallback(async (
      id: string,
      notes?: string,
      serviceLine?: 'rideshare' | 'rush_delivery',
  ) => {
      try {
          const existing = transactions.find((t) => t.id === id);
          if (existing?.metadata?.awaitingCashStatement === true) {
              toast.error('Cash amount waits for the gas card statement — cannot approve yet');
              return;
          }
          const updated = await api.approveExpense(id, notes);
          setTransactions(prev => prev.map(t => t.id === id ? updated : t));

          if (updated.category === 'Fuel' || updated.category === 'Fuel Reimbursement') {
              // RQ-08: no 180-day reload after each approve — the row above is already updated.
              if (serviceLine) {
                const fuelEntryId =
                  (updated.metadata as { fuelEntryId?: string } | undefined)?.fuelEntryId ||
                  (updated as { fuelEntryId?: string }).fuelEntryId;
                if (fuelEntryId) {
                  try {
                    await fuelService.setFuelEntriesServiceLine([String(fuelEntryId)], serviceLine);
                  } catch (e) {
                    console.error('[approve] set service line failed', e);
                    toast.warning('Approved, but service line was not saved — set it from Transaction Logs.');
                  }
                }
              }
              invalidateReviewQueueCounts();
              toast.success("Posted to Transaction Logs");
          } else {
              toast.success("Expense approved");
          }
      } catch (e) {
          if (markStationHeld(id, e)) return;
          console.error(e);
          toast.error(e instanceof Error && e.message ? e.message : "Could not approve this fill");
      }
  }, [transactions, loadLogsAndTransactions, invalidateReviewQueueCounts, markStationHeld]);

  const handleRejectReimbursement = useCallback(async (id: string, reason?: string) => {
      try {
          const updated = await api.rejectExpense(id, reason);
          setTransactions(prev => prev.map(t => t.id === id ? updated : t));
          invalidateReviewQueueCounts();
          toast.success("Fill rejected");
      } catch (e) {
          console.error(e);
          toast.error(e instanceof Error && e.message ? e.message : "Could not reject this fill");
      }
  }, [invalidateReviewQueueCounts]);

  const handleResolveSplitCash = useCallback(async (args: {
      tx: FinancialTransaction;
      action: 'accept_derived' | 'enter_cash' | 'void';
      cashAmount?: number;
      reason?: string;
  }) => {
      const { tx, action, cashAmount, reason } = args;
      const fillGroupId = String(tx.metadata?.fillGroupId || '');
      if (!fillGroupId) {
          toast.error('Missing split fill group');
          return;
      }
      try {
          const saved = await fuelService.resolveSplitFillCash({
              fillGroupId,
              action,
              cashAmount,
              reason,
          });
          const savedTx = saved.cashTransaction as unknown as FinancialTransaction;
          if (savedTx?.id) {
              setTransactions((prev) => prev.map((t) => (t.id === savedTx.id ? { ...t, ...savedTx } : t)));
          }
          for (const entry of saved.fuelEntries || []) {
              const updated = entry as unknown as FuelEntry;
              if (!updated?.id) continue;
              setLogs((prev) => prev.map((l) => (l.id === updated.id ? { ...l, ...updated } : l)));
          }
          invalidateReviewQueueCounts();
          toast.success(
              action === 'void'
                  ? 'Cash reimbursement voided'
                  : 'Cash amount set — approve it in Review Queue when ready',
          );
      } catch (e) {
          console.error(e);
          const code = e && typeof e === 'object' && 'code' in e ? String((e as { code?: string }).code) : '';
          const msg = code === 'split_cash_reason_required' || (e instanceof Error && e.message === 'split_cash_reason_required')
              ? 'Reason required (at least 8 characters)'
              : code === 'SPLIT_CASH_AWAITING_STATEMENT'
                ? 'This fill is still waiting on the gas card statement.'
                : e instanceof Error && e.message
                  ? e.message
                  : 'Failed to resolve split cash';
          toast.error(msg);
          throw e;
      }
  }, [invalidateReviewQueueCounts]);

  const openSplitResolveForEntry = useCallback(
    (entry: FuelEntry, splitSiblings?: FuelEntry[]) => {
      const gate = classifyFuelLogEdit(entry, splitSiblings || []);
      const fillGroupId =
        gate.kind === 'resolve_split_cash'
          ? gate.fillGroupId
          : String(entry.metadata?.fillGroupId || '');
      if (!fillGroupId) {
        toast.error('Missing split fill group');
        return;
      }
      const tx = findAwaitingCashTxForFillGroup(transactions, fillGroupId);
      if (!tx) {
        toast.error('Cash reimbursement for this split was not found in Review Queue');
        return;
      }
      setSplitResolveTx(tx);
    },
    [transactions],
  );

  const handleLogEdit = useCallback(
    (entry: FuelEntry, splitSiblings?: FuelEntry[]) => {
      const gate = classifyFuelLogEdit(entry, splitSiblings || []);
      if (gate.kind === 'resolve_split_cash') {
        openSplitResolveForEntry(entry, splitSiblings);
        return;
      }
      if (gate.kind === 'awaiting_card_readonly') {
        toast.info(gate.reason);
        return;
      }
      setEditingLog(entry);
      setIsLogModalOpen(true);
    },
    [openSplitResolveForEntry],
  );

    const handleSaveExpense = async (transactionData: any, shouldRefresh = true) => {
        setIsSyncing(true);
        try {
            // Gas Card manual = odometer/station anchor (same as live driver) — no reimbursement TX
            if (transactionData?._saveAsGasCardAnchor && transactionData.fuelEntry) {
                const saved = await fuelService.saveFuelEntry(transactionData.fuelEntry);
                setLogs((prev) => [saved, ...prev.filter((l) => l.id !== saved.id)]);
                if (shouldRefresh) await loadData(true);
                return;
            }

            // Edit path — shared mutation service (credit orphan + linked fill sync)
            if (editingExpense) {
                const { saved, syncedFuelEntryId } = await saveFuelExpense(transactionData, {
                    previous: editingExpense,
                    fuelEntries: logs,
                });
                if (syncedFuelEntryId) {
                    const refreshed = await fuelService.getFuelEntry(syncedFuelEntryId).catch(() => null);
                    if (refreshed) {
                        setLogs((prev) => prev.map((l) => (l.id === refreshed.id ? refreshed : l)));
                    }
                }
                setTransactions((prev) => prev.map((t) => (t.id === saved.id ? saved : t)));
                toast.success(
                    syncedFuelEntryId
                        ? 'Expense updated and linked fuel records synced'
                        : 'Expense updated',
                );
                if (shouldRefresh) await loadData(true);
                return;
            }

            const savedTx = await api.saveTransaction(transactionData);

            // Admin create: one-step Save & Approve so cash receipts do not self-queue
            if (
                transactionData?._saveAndApprove &&
                savedTx.status === 'Pending' &&
                (savedTx.category === 'Fuel' || savedTx.category === 'Fuel Reimbursement')
            ) {
                const odo = Number(savedTx.odometer);
                let approved: FinancialTransaction;
                try {
                  approved = await api.approveExpense(
                    savedTx.id,
                    'Admin Save & Approve',
                    Number.isFinite(odo) && odo > 0 ? odo : undefined,
                    savedTx.matchedStationId || savedTx.metadata?.matchedStationId
                        ? {
                            matchedStationId: savedTx.matchedStationId || savedTx.metadata?.matchedStationId,
                            stationLocation:
                                typeof savedTx.metadata?.stationLocation === 'string'
                                    ? savedTx.metadata.stationLocation
                                    : undefined,
                          }
                        : undefined,
                  );
                } catch (e) {
                  // Saved, but Roam must check the station first (Station checks): show it held, not as an error.
                  if ((e as { code?: string } | null)?.code !== 'STATION_CHECK') throw e;
                  setTransactions((prev) => [
                    { ...savedTx, metadata: { ...(savedTx.metadata || {}), stationGateHold: true, gateReason: 'Roam is checking this station' } },
                    ...prev.filter((t) => t.id !== savedTx.id),
                  ]);
                  invalidateReviewQueueCounts();
                  toast.info("Saved. Roam is checking this station; the fill comes back to approve when it's done.");
                  if (shouldRefresh) await loadData(true);
                  return;
                }
                setTransactions((prev) => [approved, ...prev.filter((t) => t.id !== approved.id)]);
                if (shouldRefresh) await loadData(true);
                return;
            }
            
            // If admin saves as 'Approved' immediately, process settlement
            if (savedTx.status === 'Approved' && (savedTx.category === 'Fuel' || savedTx.category === 'Fuel Reimbursement')) {
                const scenariosData = await fuelService.getFuelScenarios();
                 /* 
                 Phase 6: Legacy Auto-Settlement Disabled.
                 */
            }

            setTransactions(prev => [savedTx, ...prev]);
            // We don't toast here if it's bulk, the modal will toast at the end
            
            if (shouldRefresh) {
                await loadData(true);
            }
        } catch (e) {
            console.error(e);
            throw e; // Let the modal catch it
        } finally {
            setIsSyncing(false);
        }
    };

  const handleEditExpense = useCallback((tx: FinancialTransaction) => {
      setEditingExpense(tx);
      setIsSubmitExpenseModalOpen(true);
  }, []);

  const confirmDeleteLog = async () => {
      if (!deleteLogConfirmationId) return;
      
      const logEntry = logs.find(l => l.id === deleteLogConfirmationId);
      if (!logEntry) {
        setDeleteLogConfirmationId(null);
        return;
      }
      // Owner rule (6 Dec): check before anything linked is removed — the server refuses the same.
      const deleteRight = fuelFillEditRight(logEntry);
      if (deleteRight !== 'edit_delete') {
        toast.error(fuelFillLockMessage(deleteRight));
        setDeleteLogConfirmationId(null);
        return;
      }
      const reasonTrim = deleteLogReason.trim();
      if (!reasonTrim) {
        toast.error("Say why you're deleting this fill");
        return;
      }

      setIsSyncing(true);
      try {
          // 1. Discover all related records (Step 1.3/2.1)
          const cleanupMap = await fuelService.getCleanupMap(deleteLogConfirmationId);
          const transactionsToDelete = cleanupMap.relatedTransactions;
          
          // 2. Delete ledger rows first, then the fuel log (avoids orphaned links if a txn delete fails)
          // One at a time: each server delete also clears its own linked rows, so a later id
          // may already be gone ("Not found") — that is done, not a failure.
          if (cascadeDelete && transactionsToDelete.length > 0) {
              for (const tx of transactionsToDelete) {
                  try {
                      await api.deleteTransaction(tx.id);
                  } catch (txErr) {
                      const msg = txErr instanceof Error ? txErr.message : String(txErr);
                      if (!/not found/i.test(msg)) throw txErr;
                  }
              }
          }

          try {
              await fuelService.deleteFuelEntry(deleteLogConfirmationId, reasonTrim);
          } catch (entryErr) {
              // The ledger delete above may already have removed this fuel log.
              const stillThere = await fuelService.getFuelEntry(deleteLogConfirmationId);
              if (stillThere) throw entryErr;
          }
          
          let deletedTxCount = cascadeDelete ? transactionsToDelete.length : 0;

          // 3. Update Local State
          setLogs(prev => prev.filter(l => l.id !== deleteLogConfirmationId));
          if (cascadeDelete && transactionsToDelete.length > 0) {
              const txIdsToDelete = transactionsToDelete.map(tx => tx.id);
              setTransactions(prev => prev.filter(t => !txIdsToDelete.includes(t.id)));
          }
          
          // 4. Detailed UI Feedback (Step 2.3)
          const detailsText = ` (${logEntry.liters}L, $${logEntry.amount.toFixed(2)})`;
          const successMessage = cascadeDelete && deletedTxCount > 0
              ? `Fuel log and ${deletedTxCount} associated ledger records purged successfully.`
              : `Fuel log entry deleted successfully.`;
          
          toast.success(successMessage, {
              description: cascadeDelete && deletedTxCount > 0 
                  ? "The system has performed a total recall to prevent ledger imbalances."
                  : "Only the fuel log was removed. Financial records may still exist.",
              duration: 5000
          });

      } catch (e) {
          console.error("[FuelManagement] Deletion failure:", e);
          const reason = e instanceof Error && e.message ? e.message : "Unknown error";
          toast.error("Could not delete this fuel log. Some records may remain.", {
              description: reason,
          });
      } finally {
          setIsSyncing(false);
          setDeleteLogConfirmationId(null);
      }
  };

  const handleDeleteExpense = useCallback((id: string) => {
      setDeleteConfirmationId(id);
      setCascadeDelete(true);
  }, []);

  const confirmDeleteExpense = async () => {
      if (!deleteConfirmationId) return;
      
      const txToDelete = transactions.find(t => t.id === deleteConfirmationId);
      if (!txToDelete) {
          setDeleteConfirmationId(null);
          return;
      }

      setIsSyncing(true);
      try {
          const result = await purgeFuelExpense(txToDelete, { cascade: cascadeDelete });
          const txIds = result.deletedTransactionIds;
          if (result.deletedFuelEntryId) {
              setLogs((prev) => prev.filter((l) => l.id !== result.deletedFuelEntryId));
          }
          setTransactions((prev) => prev.filter((t) => !txIds.includes(t.id)));

          const detailsText = ` ($${Math.abs(txToDelete.amount).toFixed(2)})`;
          const count = txIds.length;
          
          toast.success(
            result.deletedFuelEntryId && cascadeDelete 
              ? `Ledger records and linked fuel log purged${detailsText}` 
              : `Expense removed${detailsText}`,
            {
              description: result.deletedFuelEntryId && cascadeDelete
                ? `Total of ${count} ledger records removed to prevent duplicate re-entry flags.`
                : "The individual record has been removed.",
              duration: 5000
            }
          );
      } catch (e) {
          console.error("[FuelManagement] Expense purge failure:", e);
          const detail = e instanceof Error ? e.message : String(e);
          toast.error("Delete failed", {
              description: detail,
              duration: 8000,
          });
      } finally {
          setIsSyncing(false);
          setDeleteConfirmationId(null);
      }
  };


  const handleSaveAdjustment = async (adj: MileageAdjustment) => {
      // Guard (Step 8): block adjustments dated inside an already-finalized week
      // for this vehicle. Without this, the frozen "Finalized" snapshot silently
      // desyncs from the live Reconciliation table (which always recomputes from
      // all adjustments regardless of finalization state), with no audit trail
      // and no re-finalize prompt.
      const adjDateYmd = adj.date.split('T')[0];
      const conflictingReport = finalizedReports.find(r =>
          r.vehicleId === adj.vehicleId &&
          adjDateYmd >= String(r.weekStart).split('T')[0] &&
          adjDateYmd <= String(r.weekEnd).split('T')[0]
      );
      if (conflictingReport) {
          const [y, m, d] = adjDateYmd.split('-').map(Number);
          toast.error("This week is already finalized", {
              description: `${format(new Date(y, m - 1, d), 'MMM d, yyyy')} falls inside a finalized statement for this vehicle. Re-finalize the week after saving this adjustment, or pick a different date.`,
              duration: 8000,
          });
          return;
      }

      try {
          const savedAdj = await fuelService.saveMileageAdjustment(adj);
          setAdjustments(prev => [...prev, savedAdj]);
          toast.success("Adjustment added");
          setIsAdjustmentModalOpen(false);
      } catch (e) {
          console.error(e);
          toast.error("Failed to save adjustment");
      }
  };

  const handleDisputeUpdated = (updated: FuelDispute) => {
      setDisputes(prev => prev.map(d => d.id === updated.id ? updated : d));
  };

  const handleCreateAdjustmentFromDispute = () => {
      if (!selectedDispute) return;
      setAdjustmentDefaults({
          vehicleId: selectedDispute.vehicleId,
          date: new Date(selectedDispute.weekStart)
      });
      setIsResolutionModalOpen(false);
      setIsAdjustmentModalOpen(true);
  };

  // Helper Lookups
  const getVehicleName = useCallback((id?: string) => {
      if (!id) return '';
      const v = vehicles.find(v => v.id === id);
      return v ? `${v.licensePlate} (${v.model})` : 'Unknown Vehicle';
  }, [vehicles]);

  const getDriverName = useCallback((id?: string) => {
      if (!id) return '';
      // Step 9.2: Correct Driver Lookup Utility - Search by both id and driverId for legacy/mismatch compatibility
      const d = drivers.find(d => d.id === id || d.driverId === id);
      return d ? d.name : 'Unknown Driver';
  }, [drivers]);

  const handleFinalize = async (reports: WeeklyFuelReport[]) => {
      try {
        setMessage('Checking settlement impact…');
        const reopenOk = await confirmSettlementReopen(reports);
        if (!reopenOk) {
          toast.message('Finalize cancelled — settlement left unchanged.');
          return false;
        }
      } catch (e: any) {
        console.error(e);
        toast.error(`Could not check settlement impact: ${e.message}`);
        return false;
      }

      const result = await runExclusive('Finalizing week…', async () => {
      try {
          setIsRefreshing(true);
          setMessage('Finalizing week…');

          const weekStart = String(reports[0]?.weekStart || '').split('T')[0];
          const weekEnd = String(reports[0]?.weekEnd || weekStart).split('T')[0];
          const spendEstimate = reports.reduce(
            (s, r) => s + (Number(r.totalGasCardCost) || 0),
            0,
          );

          // Ensure period + dual-approval BEFORE settlement (avoid orphan money)
          setMessage('Preparing period lock…');
          const periodRow = await api.ensureFuelReconciliationPeriod({
            weekStart,
            weekEnd,
          });
          let threshold = FUEL_SECOND_APPROVER_THRESHOLD;
          let uiMode: 'human' | 'service_only' = dualApprovalUiMode;
          try {
            const prefs = await api.getPreferences();
            threshold = resolveFuelSecondApproverThreshold(
              (prefs as any)?.fuelSecondApproverThreshold,
            );
            uiMode = resolveFuelDualApprovalUiMode((prefs as any)?.fuelDualApprovalUiMode);
          } catch {
            /* default */
          }
          if (needsHumanSecondApprover(spendEstimate, threshold, uiMode)) {
            const pack = await api.getFuelPeriodEvidencePack(periodRow.id);
            const actors = ((pack?.audit || []) as Array<{ action?: string; actor_id?: string }>)
              .filter((a) => a.action === 'second_approve')
              .map((a) => String(a.actor_id || ''));
            const { data: sessionData } = await supabase.auth.getSession();
            const me = sessionData?.session?.user?.id;
            if (!hasDistinctSecondApprove(actors, me)) {
              throw new Error(
                'A different admin must record second approval before this week can lock.',
              );
            }
          }

          const snapshotVersion = currentFuelSnapshotVersion(periodRow.id);
          if (!snapshotVersion) {
            toast.error("We couldn't prepare this week's numbers. Nothing was locked.");
            return false;
          }

          setMessage('Locking period on server…');
          const totalSpend = reports.reduce(
            (s, r) => s + (Number(r.totalGasCardCost) || 0),
            0,
          );
          const recoverIfAlreadyLocked = async (): Promise<boolean> => {
            const fresh = await api.getFuelReconciliationPeriod(periodRow.id).catch(() => null);
            const locked =
              fresh &&
              (fresh.status === 'locked' || Boolean(fresh.lockedAt || fresh.locked_at));
            if (!locked) return false;
            await queryClient.invalidateQueries({ queryKey: ['finalizedReports'] });
            await queryClient.invalidateQueries({ queryKey: ['driverFinancialPeriods'] });
            await queryClient.invalidateQueries({ queryKey: [FUEL_PERIODS_KEY] });
            toast.success('Week locked — this period is now Completed.');
            return true;
          };

          let jobRes: Awaited<ReturnType<typeof api.enqueueFuelPeriodFinalize>>;
          const enqueueArgs = {
            periodId: periodRow.id,
            version: periodRow.version || 1,
            idempotencyKey: fuelPeriodFinalizeIdempotencyKey(
              periodRow.id,
              periodRow.version || 1,
            ),
            snapshots: [],
            totalSpend,
            secondApproverThreshold: threshold,
            snapshotVersion,
          };
          try {
            jobRes = await api.enqueueFuelPeriodFinalize(enqueueArgs);
          } catch (lockErr: any) {
            if (lockErr?.code === 'SNAPSHOT_MISMATCH') {
              const forceReason = await confirmForceClientMoney(
                Array.isArray(lockErr.mismatches) ? lockErr.mismatches : [],
              );
              if (!forceReason) {
                toast.message(
                  'Finalize blocked — server mismatch. An admin can force close with a reason, or fix the week and retry.',
                );
                return false;
              }
              try {
                jobRes = await api.enqueueFuelPeriodFinalize({
                  ...enqueueArgs,
                  forceReason,
                });
              } catch (forceErr: any) {
                if (await recoverIfAlreadyLocked()) return true;
                throw forceErr;
              }
            } else if (
              lockErr?.code === 'inputs_changed' ||
              lockErr?.code === 'snapshot_stale'
            ) {
              await queryClient.invalidateQueries({ queryKey: [FUEL_PERIODS_KEY] });
              toast.message('The week changed after it was prepared. Refresh, then lock again.');
              return false;
            } else if (
              lockErr?.code === 'period_locked' ||
              lockErr?.code === 'version_conflict'
            ) {
              await queryClient.invalidateQueries({ queryKey: [FUEL_PERIODS_KEY] });
              if (await recoverIfAlreadyLocked()) return true;
              toast.message('This week changed. Showing the latest status.');
              return false;
            } else {
              if (await recoverIfAlreadyLocked()) return true;
              throw lockErr;
            }
          }
          const jobId = String((jobRes as { jobId?: string })?.jobId || '');
          if (jobId && (jobRes as { state?: string }).state !== 'succeeded') {
            try {
              jobRes = await api.pollFuelPeriodJob(jobId, (latest) => {
                setMessage(fuelFinalizeProgressLabel(latest));
              });
            } catch (pollErr) {
              if (await recoverIfAlreadyLocked()) return true;
              throw pollErr;
            }
          }
          const jobInterp = interpretFuelFinalizeJobResult(jobRes);
          if (jobInterp.incomplete) {
            if (await recoverIfAlreadyLocked()) return true;
            toast.warning(jobInterp.toastMessage);
            await queryClient.invalidateQueries({ queryKey: [FUEL_PERIODS_KEY] });
            return false;
          }

          await queryClient.invalidateQueries({ queryKey: ['finalizedReports'] });
          await queryClient.invalidateQueries({ queryKey: ['driverFinancialPeriods'] });
          await queryClient.invalidateQueries({ queryKey: [FUEL_PERIODS_KEY] });
          void api.recomputeFuelReconciliationPeriods({
            from: weekStart,
            to: weekStart,
          }).catch(() => undefined);

          toast.success(jobInterp.successMessage);

          return true;
      } catch (e: any) {
          console.error(e);
          if (await recoverIfAlreadyLocked()) return true;
          toast.error(`Finalization failed: ${e.message}`);
          return false;
      } finally {
          setIsRefreshing(false);
      }
      });
      if (result === undefined) {
        toast.message('Another action is still running — try again when it finishes.');
        return false;
      }
      return result;
  };

  // Determine Page Title and Description based on activeTab
  const reconcileFlagsWeek = (weekStart: string) => {
    const hit = flagsPeriodOptions.find((p) => p.weekStart === weekStart);
    if (!hit) return;
    handleReconciliationPeriodSelect({
      id: hit.weekStart,
      startDate: hit.weekStart,
      endDate: hit.weekEnd,
      label: hit.label,
    });
    setActiveTab('reconciliation');
    onTabChange?.('reconciliation');
  };

  let pageTitle = "Fleet Integrity Management";
  let pageDescription = "Audit fleet integrity, reconcile fuel consumption, and manage gas cards.";

  if (activeTab === 'reconciliation') {
      pageTitle = "Consumption Reconciliation";
      pageDescription = "Close each Monday–Sunday week, step by step.";
  } else if (activeTab === 'reimbursements') {
      pageTitle = "Review Queue";
      pageDescription = "Approve or reject driver fuel receipts. Create fill-ups from Transaction Logs.";
  } else if (activeTab === 'cards') {
      pageTitle = "Fuel Cards";
      pageDescription = "Manage gas cards and their assignments.";
  } else if (activeTab === 'logs') {
      pageTitle = "Transaction Logs";
      pageDescription = "Every saved fuel fill. Add fuel to log one yourself.";
  } else if (activeTab === 'integrity') {
      pageTitle = "Fuel Integrity";
      // Stitch fuel_integrity_fills_this_week_gps_km: title and week picker on one row, no subtitle.
      pageDescription = "";
  } else if (activeTab === 'configuration') {
      pageTitle = "Configuration";
      pageDescription = "Manage company and driver expense splits for fuel.";
  }

  return (
    <FuelLayout 
        title={pageTitle}
        description={pageDescription}
        embedded={embedded}
        activeTab={activeTab === 'flags' ? 'integrity' : activeTab}
        onSelectTab={onTabChange}
        // Transaction Logs and Review Queue show one week/queue at a time; an all-time count on the
        // Rideshare / Delivery tabs would not match the rows on screen, so those pages show no count.
        serviceLineCounts={
          !deskWeekStart && (activeTab === 'logs' || activeTab === 'reimbursements') ? undefined : serviceLineCounts
        }
        titleClassName={undefined}
        headerActions={
          activeTab === 'integrity' && !embedded ? (
            <FuelIntegrityWeekActions
              periods={flagsPeriodOptions}
              selectedWeekStart={flagsSelectedWeekStart}
              onSelectWeekStart={setFlagsWeekStart}
              onReconcileWeek={reconcileFlagsWeek}
            />
          ) : activeTab === 'logs' && !embedded ? (
            <Button
              size="sm"
              onClick={() => setIsAddFuelChoiceOpen(true)}
              className="hidden md:inline-flex h-12 rounded-[14px] px-5 bg-gradient-to-r from-indigo-600 to-sky-500 text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)] hover:brightness-110"
            >
              <Plus className="h-4 w-4 mr-2" />
              Add fuel
            </Button>
          ) : undefined
        }
    >
      {(activeTab !== 'configuration' && activeTab !== 'cards' && activeTab !== 'integrity') && (
        <div
          className={`flex justify-end items-center gap-3 mb-4 flex-wrap${
            activeTab === 'logs' && !embedded ? ' md:justify-end' : ''
          }${
            !isSyncing ? ' hidden md:flex' : ''
          }`}
        >
            {activeTab === 'logs' && embedded ? (
              <Button
                size="sm"
                onClick={() => setIsAddFuelChoiceOpen(true)}
                className="hidden md:inline-flex h-12 rounded-[14px] px-5 bg-gradient-to-r from-indigo-600 to-sky-500 text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)] hover:brightness-110"
              >
                <Plus className="h-4 w-4 mr-2" />
                Add fuel
              </Button>
            ) : null}
            {isSyncing && (
                <div className="flex items-center gap-2 text-xs font-bold text-amber-600 bg-amber-50 px-3 py-1.5 rounded-full border border-amber-100 animate-pulse">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    SYNCING CROSS-DOMAIN...
                </div>
            )}
            <Button 
                variant="outline" 
                size="sm" 
                onClick={() => {
                    void loadData();
                    void loadLogsAndTransactions();
                }} 
                disabled={isRefreshing}
                className={`h-11 text-slate-600 border-slate-200${
                  // Week Reconciliation step 5 has "Refresh fuel" (same reload) — one button only.
                  deskSections ? ' hidden' : ' hidden md:inline-flex'
                }`}
            >
                <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? 'animate-spin' : ''}`} />
                {isRefreshing ? 'Refreshing...' : 'Refresh Data'}
            </Button>
        </div>
      )}

      {(activeTab === 'reimbursements' || activeTab === 'logs') && !deskSections ? (
        <PhoneActions>
          <BarIcon label="Refresh Data" icon={RefreshCw} disabled={isRefreshing} onClick={() => { void loadData(); void loadLogsAndTransactions(); }} />
        </PhoneActions>
      ) : null}

      {activeTab === 'reimbursements' && (
        <>
          {transactionsTruncated && (
            <PhoneAlert id="fuel-newest-only" title="Showing the newest fills only" body="Older ones are not in this list." tone="warning">
            <div
              className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
              role="status"
            >
              Showing the newest fills only. Older ones are not in this list.
            </div>
            </PhoneAlert>
          )}
          <FuelReviewTiles
              needsLook={transactions.filter(isFillNeedingLook).length}
              waitingFills={phoneOutbox.rows.reduce((s, r) => s + (r.pendingCount || 0), 0)}
              waitingDrivers={phoneOutbox.rows.length}
              waitingStation={transactions.filter((t) => isStationHeldQueueRow(t) && !isFillNeedingLook(t) && !isPhoneFillBeingRead(t)).length}
              ready={transactions.filter((t) => isPendingTabRow(t) && !isFillNeedingLook(t) && !isPhoneFillBeingRead(t)).length}
              part={queuePart}
              onPart={setPickedQueue}
              rows={phoneOutbox.rows}
              vehicles={phoneFillVehicles}
          />
          <FuelPhoneWaitingCard rows={phoneOutbox.rows} vehicles={phoneFillVehicles} />
          {!phone || queuePart === 'look' ? (
          <FuelNeedsLookPanel
              transactions={transactions}
              driverNames={driverNameById}
              vehicles={phoneFillVehicles}
              onSaved={(updated) => setTransactions((prev) => prev.map((t) => (t.id === updated.id ? updated : t)))}
              onApprove={(id) => handleApproveReimbursement(id)}
              onApproveWithOdometer={(id, odometer) => handleApproveLogReview(id, odometer)}
              onReject={handleRejectReimbursement}
          />
          ) : null}
          {!phone || queuePart === 'ready' ? (
          <FuelReimbursementTable
              // Fills needing a look (unread photos, odometer checks) and fills still being read are
              // handled above — never approved at J$0 or without an odometer here.
              transactions={transactions.filter((t) => !isFillNeedingLook(t) && !isPhoneFillBeingRead(t))}
              logs={logs}
              onApprove={handleApproveReimbursement}
              onReject={handleRejectReimbursement}
              onEdit={can('fuel.edit_entry') ? handleEditExpense : undefined}
              onDelete={can('fuel.delete_entry') ? handleDeleteExpense : undefined}
              onViewDriverLedger={onViewDriverLedger}
              isRefreshing={isRefreshing}
              showServiceLineControls={showTabs}
              // The page's All / Rideshare / Delivery tabs are the only line lens here.
              lineFilter={apiFilter === 'rush_delivery' ? 'rush_delivery' : apiFilter === 'rideshare' ? 'rideshare' : 'all'}
              vehicles={phoneFillVehicles}
              fleetVehicles={vehicles}
              onNumbersSaved={can('fuel.edit_entry') ? (updated) => setTransactions((prev) => prev.map((t) => (t.id === updated.id ? updated : t))) : undefined}
              drivers={drivers}
              onOpenAwaitingStatement={() => {
                  sessionStorage.setItem(FUEL_LOGS_OPEN_VIEW_KEY, 'awaiting');
                  setActiveTab('logs');
                  onTabChange?.('logs');
              }}
              onBulkSetServiceLine={async (ids, line) => {
                await fuelService.setFuelEntriesServiceLine(ids, line);
                await loadLogsAndTransactions();
                invalidateReviewQueueCounts();
                toast.success(`Set service line on ${ids.length} fill(s)`);
              }}
              onViewInTransactionLogs={({ fuelEntryId, date, vehicleId }) => {
                  setActiveTab('logs');
                  onTabChange?.('logs');
                  if (fuelEntryId) {
                      // Soft highlight via session — Logs table can pick up later; refresh ensures row exists
                      sessionStorage.setItem('fuel_logs_focus_entry', fuelEntryId);
                  } else if (date || vehicleId) {
                      sessionStorage.setItem(
                          'fuel_logs_focus_entry',
                          JSON.stringify({ date, vehicleId }),
                      );
                  }
                  void loadData(true);
                  toast.info('Opening Transaction Logs…');
              }}
          />
          ) : null}
        </>
      )}

      {activeTab === 'reconciliation' && (
        <FuelReconciliationDashboard
          outstanding={outstandingFuelPeriods}
          inProgress={inProgressFuelPeriods}
          completed={completedFuelPeriods}
          loading={reconLandingLoading}
          periodsLoadError={serverPeriodsError}
          vehicles={vehicles}
          fuelEntries={effectiveApiFilter === 'all' ? logs : displayLogs}
          adjustments={adjustments}
          disputes={disputes}
          scenarios={scenarios}
          drivers={drivers}
          fuelCards={cards}
          finalizedReports={finalizedReports}
          transactions={transactions}
          isRefreshing={isRefreshing}
          dataTruncated={fuelDataTruncated}
          secondApproverThreshold={secondApproverThreshold}
          autoCloseDualApprovalMode={autoCloseDualApprovalMode}
          initialWeekStart={initialWeekStart}
          hideLanding={hideReconLanding}
          deskSections={deskSections}
          summaryTarget={summaryTarget}
          onDeskFinalized={onDeskFinalized}
          dispositions={flagDispositions}
          onOpenIntegrityStopToStop={({ weekStart, vehicleId }) => {
            setFlagsWeekStart(weekStart);
            if (vehicleId) setIntegrityPreferredVehicleId(vehicleId);
            setIntegritySubtab('stop-to-stop');
            setActiveTab('integrity');
            onTabChange?.('integrity');
            toast.info('Opening Fuel Integrity → Stop-to-stop…');
          }}
          onRefresh={() => loadData(true)}
          onFinalize={handleFinalize}
          onAddAdjustment={(defaults) => {
            setAdjustmentDefaults({
              vehicleId: defaults?.vehicleId,
              date: defaults?.date,
            });
            setIsAdjustmentModalOpen(true);
          }}
          onResolveDispute={(dispute) => { setSelectedDispute(dispute); setIsResolutionModalOpen(true); }}
          onOpenConfiguration={() => { setActiveTab('configuration'); onTabChange?.('configuration'); }}
          onOpenTransactionLogs={({ fuelEntryId, date, vehicleId }) => {
            setActiveTab('logs');
            onTabChange?.('logs');
            if (fuelEntryId) {
              sessionStorage.setItem('fuel_logs_focus_entry', fuelEntryId);
            } else if (date || vehicleId) {
              sessionStorage.setItem(
                'fuel_logs_focus_entry',
                JSON.stringify({ date, vehicleId }),
              );
            }
            void loadData(true);
            toast.info('Opening Transaction Logs…');
          }}
          onOpenReviewQueue={() => {
            setActiveTab('reimbursements');
            onTabChange?.('reimbursements');
            toast.info('Opening Review Queue…');
          }}
          onAcceptFuelException={async (entryId, note) => {
            const entry = logs.find((l) => l.id === entryId);
            if (!entry) {
              toast.error('Could not find that fill to resolve.');
              return false;
            }
            const noteTrim = note?.trim() || '';
            if (noteTrim.length < 8) {
              toast.error('Add a short note (at least 8 characters) to accept a critical flag.');
              return false;
            }
            // Desk parity — write the actual open critical code, never hardcode signal_exception.
            const flagCode = resolveOpenFlagCodeForAccept(entry, flagDispositions);
            if (!flagCode) {
              toast.error('No open critical flag left on this fill.');
              return false;
            }
            const periodId =
              serverFuelPeriods.find(
                (r) => weekStartYmd(r.weekStart) === reconciliationPeriodStart,
              )?.id || null;
            try {
              const res = await api.upsertFuelFlagDisposition({
                entryId,
                flagCode,
                action: 'accepted',
                note: noteTrim,
                periodId,
                severity: 'critical',
              });
              const disp = (res as { disposition?: Record<string, unknown> })?.disposition;
              if (disp) {
                setFlagDispositions((prev) =>
                  upsertDispositionIntoMap(prev, {
                    entryId: String(disp.entryId || entryId),
                    flagCode: String(disp.flagCode || flagCode),
                    action: 'accepted',
                    note: noteTrim,
                    actorId: disp.actorId != null ? String(disp.actorId) : null,
                    at: disp.at != null ? String(disp.at) : new Date().toISOString(),
                    periodId: periodId,
                  }),
                );
              } else {
                setFlagDispositions((prev) =>
                  upsertDispositionIntoMap(prev, {
                    entryId,
                    flagCode,
                    action: 'accepted',
                    note: noteTrim,
                    at: new Date().toISOString(),
                    periodId,
                  }),
                );
              }
              // Dual-read legacy ack only for signal_exception (same as desk).
              if (flagCode !== 'signal_exception') {
                toast.success('Flag accepted — Finalize is unlocked for this fill.');
                return true;
              }
              const updated: FuelEntry = {
                ...entry,
                correctionReason: noteTrim || 'Fuel exception acknowledged',
                metadata: {
                  ...entry.metadata,
                  reconExceptionAck: true,
                  exceptionResolvedAt: new Date().toISOString(),
                  exceptionResolveAction: 'accepted',
                  exceptionResolveNote: noteTrim || undefined,
                  auditStatus: 'Clear',
                },
              };
              const saved = await fuelService.saveFuelEntry(updated);
              const merged: FuelEntry = {
                ...updated,
                ...(saved && typeof saved === 'object' ? saved : {}),
                metadata: {
                  ...(saved?.metadata || updated.metadata),
                  reconExceptionAck: true,
                  exceptionResolvedAt:
                    saved?.metadata?.exceptionResolvedAt ||
                    updated.metadata?.exceptionResolvedAt,
                  exceptionResolveAction: 'accepted',
                  exceptionResolveNote: noteTrim || undefined,
                  // Preserve original signalTier — disposition is the source of truth.
                  signalTier: entry.metadata?.signalTier,
                },
              };
              setLogs((prev) => prev.map((l) => (l.id === entryId ? merged : l)));
              toast.success('Exception accepted — Finalize is unlocked for this fill.');
              return true;
            } catch (e: any) {
              console.error('[FuelManagement] accept exception failed', e);
              toast.error(e?.message || 'Failed to accept exception');
              return false;
            }
          }}
          onEditFuelEntry={(entryId) => {
            const entry = logs.find((l) => l.id === entryId);
            if (!entry) {
              toast.error('Could not find that fill to edit.');
              return;
            }
            setDeskEditOpenCodes(null);
            handleLogEdit(entry);
          }}
          onSelectPeriodWeek={(period) => {
            handleReconciliationPeriodSelect({
              startDate: period.startDate,
              endDate: period.endDate,
              label: period.label,
            } as any);
          }}
        />
      )}

      {activeTab === 'cards' && (
        <div className="space-y-4 max-md:space-y-0">
            <div className="flex flex-col-reverse gap-3 md:flex-row md:justify-between md:items-center">
                <PhoneHelp text={selfServePrograms.length === 0 ? 'Roam uploads the statement for Roam Fuels cards.' : 'Add your cards here, and upload your own card statement in Imports.'}>
                <div className="space-y-1 text-[13px] md:text-sm text-slate-500">
                  {selfServePrograms.length === 0
                    ? 'Statement CSV for Roam Fuels cards is uploaded by Roam.'
                    : 'Self-serve fuel cards: add your cards and upload your own statement CSV in Imports.'}
                </div>
                </PhoneHelp>
                <PhoneFooter className="rfu">
                <Button
                  className="h-12 rounded-[14px] px-5 max-md:h-[52px] max-md:w-full max-md:rounded-2xl"
                  onClick={() => {
                    setEditingCard(null);
                    setIsCardModalOpen(true);
                  }}
                >
                    <Plus className="h-4 w-4 mr-2" />
                    Add Card
                </Button>
                </PhoneFooter>
            </div>
            
            <RoamCardAccount>
              {(cardStats) => (
            <FuelCardList
                cardStats={cardStats}
                cards={displayCards}
                loading={cardsLoading}
                loadError={cardsLoadError}
                drivers={drivers}
                onEdit={(card) => { setEditingCard(card); setIsCardModalOpen(true); }}
                onAssignDriver={(card) => setAssigningCard(card)}
                onDelete={handleDeleteCard}
                isRoamManaged={isRoamManagedCard}
                getVehicleName={getVehicleName}
                getDriverName={getDriverName}
            />
              )}
            </RoamCardAccount>
        </div>
      )}

      {activeTab === 'integrity' && (
        <FuelIntegrityDesk
          periods={flagsPeriodOptions}
          selectedWeekStart={flagsSelectedWeekStart}
          onSelectWeekStart={(weekStart) => {
            setFlagsWeekStart(weekStart);
          }}
          subtab={integritySubtab}
          onSubtabChange={setIntegritySubtab}
          rows={displayFlagsDeskRows}
          loading={!fuelLogsHydrated || (activeTab === 'integrity' && serverPeriodsPending)}
          dispositionsTruncated={flagDispositionsTruncated}
          canDisposition={can('fuel.edit_entry')}
          canAcceptCritical={can('fuel.accept_unexplained')}
          vehicles={integrityVehicles as Vehicle[]}
          fuelEntries={logs}
          trips={trips}
          adjustments={adjustments}
          transactions={transactions}
          dateRange={integrityDateRange}
          periodLocked={Boolean(
            flagsPeriodOptions.find((p) => p.weekStart === flagsSelectedWeekStart)?.locked,
          )}
          preferredVehicleId={integrityPreferredVehicleId}
          tripsLoading={integrityTripsLoading}
          onRefreshStopToStop={() => {
            void loadData(true);
          }}
          onReconcileWeek={reconcileFlagsWeek}
          weekPickerMobileOnly={!embedded}
          onEditFill={(entryId) => {
            const entry = logs.find((l) => l.id === entryId);
            if (!entry) {
              toast.error('Could not find that fill to edit.');
              return;
            }
            setDeskEditOpenCodes({
              entryId,
              codes: listOpenFlagCodesForEntry(entry, flagDispositions),
            });
            handleLogEdit(entry);
          }}
          onAcceptFlag={async (row, flagCode, note, action = 'accepted', opts) => {
            if (action === 'accepted' && row.reasons.some((r) => r.code === flagCode && r.severity === 'critical') && note.trim().length < 8) {
              toast.error('Add a note (8+ characters) to accept a critical flag.');
              return;
            }
            const periodId =
              serverFuelPeriods.find(
                (r) => weekStartYmd(r.weekStart) === flagsSelectedWeekStart,
              )?.id || null;
            const severity =
              row.reasons.find((r) => r.code === flagCode)?.severity || 'warning';
            try {
              const res = await api.upsertFuelFlagDisposition({
                entryId: row.entryId,
                flagCode,
                action,
                note: note.trim() || undefined,
                periodId,
                severity,
              });
              const disp = (res as { disposition?: Record<string, unknown> })?.disposition;
              if (disp) {
                setFlagDispositions((prev) =>
                  upsertDispositionIntoMap(prev, {
                    entryId: String(disp.entryId || row.entryId),
                    flagCode: String(disp.flagCode || flagCode),
                    action:
                      action === 'escalated'
                        ? 'escalated'
                        : action === 'corrected'
                          ? 'corrected'
                          : 'accepted',
                    note: note.trim() || null,
                    actorId: disp.actorId != null ? String(disp.actorId) : null,
                    at: disp.at != null ? String(disp.at) : new Date().toISOString(),
                    periodId,
                  }),
                );
              }
              if (action === 'accepted' && flagCode === 'signal_exception') {
                const entry = logs.find((l) => l.id === row.entryId);
                if (entry) {
                  const updated: FuelEntry = {
                    ...entry,
                    metadata: {
                      ...entry.metadata,
                      reconExceptionAck: true,
                      exceptionResolvedAt: new Date().toISOString(),
                      exceptionResolveAction: 'accepted',
                      exceptionResolveNote: note.trim() || undefined,
                    },
                  };
                  await fuelService.saveFuelEntry(updated);
                  setLogs((prev) => prev.map((l) => (l.id === row.entryId ? updated : l)));
                }
              }
              if (!opts?.quiet) {
                toast.success(action === 'escalated' ? 'Flag escalated' : 'Flag accepted');
              }
            } catch (e: any) {
              if (!opts?.quiet) {
                toast.error(e?.message || 'Could not save disposition');
              }
              throw e;
            }
          }}
        />
      )}

      {activeTab === 'logs' && (
        <div className="space-y-4">
            <FuelLogTable
                entries={displayLogs}
                allEntriesForConservation={logs}
                transactions={transactions}
                vehicles={vehicles}
                onEdit={handleLogEdit}
                onResolveSplitCash={openSplitResolveForEntry}
                onDelete={handleDeleteLog}
                getVehicleName={getVehicleName}
                getDriverName={getDriverName}
                dateRange={logDateRange}
                onDateRangeChange={setLogDateRange}
                dataTruncated={fuelDataTruncated}
                transactionsTruncated={transactionsTruncated}
                isLoading={!fuelLogsHydrated}
                loadError={fuelLogsLoadError}
                onRefresh={refreshLogs}
                onAddFuel={() => setIsAddFuelChoiceOpen(true)}
                unattributedCount={unattributedCountForUi ?? 0}
                unattributedOnly={unattributedOnly}
                onUnattributedOnlyChange={setUnattributedOnly}
                unlinkedCardChargesCount={unlinkedCardChargesCountForUi}
                unlinkedCardChargesOnly={unlinkedCardChargesOnly}
                onUnlinkedCardChargesOnlyChange={setUnlinkedCardChargesOnly}
                onResolveSplitCashTx={handleResolveSplitCash}
            />
        </div>
      )}

      {activeTab === 'configuration' && (
          <FuelConfiguration
            scenarios={scenarios}
            onScenariosChange={setScenarios}
          />
      )}

      {/* Modals - Conditionally rendered to prevent mount-time effect cascades */}
      {isCardModalOpen && (
      <FuelCardModal 
            isOpen={isCardModalOpen}
            onClose={() => { setIsCardModalOpen(false); setEditingCard(null); }}
            onSave={handleSaveCard}
            initialData={editingCard}
            vehicles={vehicles}
            drivers={drivers}
            selfServePrograms={selfServePrograms.map((p) => ({
              companyCode: p.companyCode,
              displayName: p.displayName,
            }))}
            lockIdentity={false}
      />
      )}

      {assigningCard && (
        <FuelCardAssignModal
          isOpen={!!assigningCard}
          onClose={() => setAssigningCard(null)}
          onSave={handleSaveCard}
          card={assigningCard}
          drivers={drivers}
          vehicles={vehicles}
        />
      )}

      <AddFuelChoiceDialog
        open={isAddFuelChoiceOpen}
        onOpenChange={setIsAddFuelChoiceOpen}
        onChooseDriverClaim={() => {
          setEditingExpense(null);
          setIsSubmitExpenseModalOpen(true);
        }}
        onChooseKnownFill={() => {
          setEditingLog(null);
          setIsLogModalOpen(true);
        }}
        onChooseSplitFill={() => {
          setIsSplitFillModalOpen(true);
        }}
      />

      <SplitCashResolveDialog
        open={!!splitResolveTx}
        tx={splitResolveTx}
        busy={isResolvingSplit}
        onOpenChange={(open) => {
          if (!open) setSplitResolveTx(null);
        }}
        onResolve={async (args) => {
          setIsResolvingSplit(true);
          try {
            await handleResolveSplitCash(args);
            setSplitResolveTx(null);
          } finally {
            setIsResolvingSplit(false);
          }
        }}
      />

      {isSplitFillModalOpen && (
        <AdminSplitFillModal
          isOpen={isSplitFillModalOpen}
          onClose={() => setIsSplitFillModalOpen(false)}
          onSaved={async () => {
            await loadLogsAndTransactions();
            await loadData(true);
          }}
          vehicles={vehicles}
          drivers={drivers}
          cards={cards}
          isRoamManagedCard={isRoamManagedCard}
        />
      )}

      {isLogModalOpen && (
      <FuelLogModal 
            isOpen={isLogModalOpen}
            onClose={() => {
              setIsLogModalOpen(false);
              setEditingLog(null);
              setDeskEditOpenCodes(null);
              setLogVehicleId(undefined);
            }}
            onSave={handleSaveLog}
            initialData={editingLog}
            initialVehicleId={editingLog ? undefined : logVehicleId}
            vehicles={vehicles}
            drivers={drivers}
            cards={cards}
            isRoamManagedCard={isRoamManagedCard}
      />
      )}


      {isAdjustmentModalOpen && (
      <MileageAdjustmentModal 
            isOpen={isAdjustmentModalOpen}
            onClose={() => setIsAdjustmentModalOpen(false)}
            onSave={handleSaveAdjustment}
            vehicles={vehicles}
            initialVehicleId={adjustmentDefaults.vehicleId}
            initialDate={adjustmentDefaults.date}
      />
      )}

      {isResolutionModalOpen && (
      <DisputeResolutionModal 
            isOpen={isResolutionModalOpen}
            onClose={() => { setIsResolutionModalOpen(false); setSelectedDispute(null); }}
            dispute={selectedDispute}
            onSave={handleDisputeUpdated}
            onCreateAdjustment={handleCreateAdjustmentFromDispute}
      />
      )}

      {isSubmitExpenseModalOpen && (
      <SubmitExpenseModal 
            isOpen={isSubmitExpenseModalOpen}
            onClose={() => { setIsSubmitExpenseModalOpen(false); setEditingExpense(null); }}
            onSave={handleSaveExpense}
            drivers={drivers}
            vehicles={vehicles}
            initialData={editingExpense}
            canApproveFuel={can('fuel.approve')}
      />
      )}

      <AlertDialog open={!!deleteConfirmationId} onOpenChange={(open) => !open && setDeleteConfirmationId(null)}>
        <AlertDialogContent className="rfu">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Reimbursement Request?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>This action cannot be undone. This will permanently delete the expense record from the financial ledger.</p>
                
                {logs.some(l => l.transactionId === deleteConfirmationId) && (
                  <div className="flex items-start space-x-3 p-3 bg-amber-50 border border-amber-100 rounded-lg mt-2">
                    <Checkbox 
                      id="cascade-log" 
                      checked={cascadeDelete} 
                      onCheckedChange={(checked) => setCascadeDelete(!!checked)}
                      className="mt-1"
                    />
                    <div className="grid gap-1.5 leading-none">
                      <Label htmlFor="cascade-log" className="text-sm font-bold text-amber-900 cursor-pointer">
                        Delete linked fuel log entry as well
                      </Label>
                      <p className="text-xs text-amber-700">
                        If checked, the physical fuel consumption record used for mileage auditing will also be removed.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeleteExpense} className="bg-red-600 hover:bg-red-700">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!cardToDelete} onOpenChange={(open) => { if (!open && !deletingCard) setCardToDelete(null); }}>
        <AlertDialogContent className="rfu">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this fuel card?</AlertDialogTitle>
            <AlertDialogDescription>
              {cardToDeleteRow?.cardNumber ? `Card ending ${String(cardToDeleteRow.cardNumber).slice(-4)} will be removed from your cards. ` : 'This card will be removed from your cards. '}
              This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingCard}>Keep card</AlertDialogCancel>
            <AlertDialogAction
              disabled={deletingCard}
              onClick={(e) => { e.preventDefault(); void confirmDeleteCard(); }}
              className="bg-red-600 hover:bg-red-700"
            >
              {deletingCard ? 'Deleting…' : 'Delete card'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {settlementReopenDialog}
      {forceClientMoneyDialog}

      <AlertDialog open={!!deleteLogConfirmationId} onOpenChange={(open) => !open && setDeleteLogConfirmationId(null)}>
        <AlertDialogContent className="rfu">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Fuel Log Entry?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>This will remove the fuel consumption record from the audit timeline. This may affect "Stop-to-Stop" calculations for this vehicle.</p>
                <div className="space-y-1.5">
                  <Label htmlFor="delete-fill-reason" className="text-sm font-semibold text-slate-900">
                    Why are you deleting it?
                  </Label>
                  <Textarea
                    id="delete-fill-reason"
                    value={deleteLogReason}
                    onChange={(e) => setDeleteLogReason(e.target.value)}
                    placeholder="For example: logged twice, wrong car"
                    className="h-20 text-sm"
                  />
                  <p className="text-xs text-slate-500">Required. Saved in the history.</p>
                </div>
                
                {logs.find(l => l.id === deleteLogConfirmationId)?.transactionId && (
                  <div className="flex items-start space-x-3 p-3 bg-amber-50 border border-amber-100 rounded-lg mt-2">
                    <Checkbox 
                      id="cascade-expense" 
                      checked={cascadeDelete} 
                      onCheckedChange={(checked) => setCascadeDelete(!!checked)}
                      className="mt-1"
                    />
                    <div className="grid gap-1.5 leading-none">
                      <Label htmlFor="cascade-expense" className="text-sm font-bold text-amber-900 cursor-pointer">
                        Void linked reimbursement request
                      </Label>
                      <p className="text-xs text-amber-700">
                        If checked, the pending payment request in the "Reimbursements" tab will also be deleted.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                if (!deleteLogReason.trim()) {
                  e.preventDefault();
                  toast.error("Say why you're deleting this fill");
                  return;
                }
                void confirmDeleteLog();
              }}
              className="min-h-11 bg-red-600 hover:bg-red-700"
            >
              Delete Entry
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Phase 3: Odometer Bucket Sheet — widened for Timeline + Trip Manifest drill-down */}
      <Sheet open={isBucketSheetOpen} onOpenChange={setIsBucketSheetOpen}>
        <SheetContent className="rfu sm:max-w-[1100px] overflow-y-auto">
          <SheetHeader className="mb-6">
            <SheetTitle className="flex items-center gap-2">
              <History className="h-5 w-5 text-blue-600" />
              Stop-to-Stop Reconciliation
            </SheetTitle>
            <SheetDescription>
              Detailed odometer-anchored analysis for {selectedBucketVehicle?.licensePlate} ({selectedBucketVehicle?.model}). Use Explain gap to open the Unified Timeline for a stop-to-stop window.
            </SheetDescription>
          </SheetHeader>

          {selectedBucketVehicle && (
            <BucketReconciliationView
              vehicle={selectedBucketVehicle}
              fuelEntries={logs}
              trips={trips}
              transactions={transactions}
              adjustments={adjustments}
              dateRange={reconciliationDateRange}
              onClose={() => setIsBucketSheetOpen(false)}
              onRefresh={() => loadData(true)}
            />
          )}
        </SheetContent>
      </Sheet>

    </FuelLayout>
  );
}