import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DateRange } from 'react-day-picker';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { usePhoneFrame } from '../../phone/PhoneFrame';
import '../fuelLook.css';
import './fuelDeskLook.css';
import { btn } from '../../settings/settingsLook';
import { FuelPeriodStepper } from './FuelPeriodStepper';
import { createPortal } from 'react-dom';
import { FuelDeskFinalizeBar } from './FuelDeskSection';
import { FuelDeskSlides, FuelStillOpenList, openParts, type FuelSlidePart } from './FuelDeskSlides';
import { FuelDisputesEmpty, FuelPolicyBars } from './FuelSlideParts';
import { FuelWhoPaysSection } from './FuelWhoPays';
import { FuelDistanceTabs } from './FuelDistanceTabs';
import { buildWhoPaysWeek } from '../../../utils/fuelWhoPaysModel';
import { FuelWeekMoneyStrip } from './FuelWeekMoneyStrip';
import {
  FuelWizardOverflowMenu,
  type FuelWizardOverflowMenuHandle,
} from './FuelWizardOverflowMenu';
import { FuelDataQualityStep } from './FuelDataQualityStep';
import { FuelExceptionBlockersPanel } from './FuelExceptionBlockersPanel';
import { FuelUnapprovedTxBlockersPanel } from './FuelUnapprovedTxBlockersPanel';
import { homeDriverLinks, type FuelWizardDriver } from './buildFuelWizardRows';
import { useFuelWizardDerived } from './useFuelWizardDerived';
import { type FuelExceptionBlocker } from '../../../utils/fuelFinalizeGating';
import {
  reportsHaveOdometerChainUnusable,
} from '../../../utils/fuelWeekClosableGate';
import { fuelWeekStatusLabel } from '../../../utils/fuelReconGlossary';
import { rememberFuelSnapshotVersion } from '../../../utils/fuelPreparedSnapshot';
import { FUEL_SPEND_EPS } from '../../../utils/fuelMoneyEpsilon';
import {
  isUnattributedBeyondGate,
  validateDisposition,
  classifyStopToStopBucketRemediation,
  findStopToStopGapAccept,
  inventoryStopToStopWeekBlockers,
  selectOdometerBucketsClosingInWeek,
  fuelOpsSpendAmount,
  isFuelOpsLogEntry,
  isGasCardFuelEntry,
  type FuelResidualDisposition,
  type OdometerBucket,
  type StopToStopGapAccept,
} from '@roam/fuel-core';
import {
  FUEL_STEP_LABELS,
  FUEL_STEP_ORDER,
  clampFuelStepToGates,
  pickInitialFuelStep,
  type FuelStepId,
} from '../../../utils/fuelPeriodGating';
import { type FuelReconciliationPeriod } from '../../../utils/fuelPeriodStatus';
import { isEntryInInclusiveYmdRange } from '../../../utils/fuelWeekPeriod';
import { FuelSettlementPreviewStep } from './FuelSettlementPreviewStep';
import { FuelFinalizeStep } from './FuelFinalizeStep';
import { FuelDisputesStep } from './FuelDisputesStep';
import { FuelPolicyCheckStep } from './FuelPolicyCheckStep';
import { FuelLeakageStep } from './FuelLeakageStep';
import { FuelWizardStepHero } from './FuelWizardStepHero';
import {
  StopToStopRemediationSheet,
  type StopToStopAdjustmentDefaults,
} from './StopToStopRemediationSheet';
import { StopToStopTripWindowSheet } from './StopToStopTripWindowSheet';
import { MasterLogTimeline } from '../../vehicles/odometer/MasterLogTimeline';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog';
import {
  FuelPeriodWizardBodyGate,
  FuelPeriodWizardContinueFooter,
  FuelPeriodWizardHeader,
} from './FuelPeriodWizardShell';
import { useFuelWizardKeyboard } from './useFuelWizardKeyboard';
import {
  applyLocalLeakageReview,
  loadWizardStepNotes,
  materializeWizardPeriodCounts,
  persistLeakageReviewToServer,
  persistImplausibleFillsAcceptToServer,
  persistWizardStep,
  recordWizardSecondApproval,
} from './useFuelWizardActions';
import {
  hasDistinctSecondApprove,
  needsHumanSecondApprover,
  needsSecondApprover,
  FUEL_SECOND_APPROVER_THRESHOLD,
  resolveFuelDualApprovalUiMode,
  resolveFuelSecondApproverThreshold,
  type FuelDualApprovalUiMode,
} from '../../../utils/fuelDualApproval';
import { downloadCSV } from '../../../utils/export';
import { api } from '../../../services/api';
import { toast } from 'sonner';
import { useAuth } from '../../auth/AuthContext';
import { formatFuelMoney } from '../../../utils/formatFuelMoney';
import { resolveLeakageStepHero } from '../../../utils/resolveLeakageStepHero';

/**
 * Period wizard — production Consumption Reconciliation walkthrough.
 */
import type {
  FinalizedFuelReport,
  FuelCard,
  FuelDispute,
  FuelEntry,
  FuelScenario,
  MileageAdjustment,
  WeeklyFuelReport,
} from '../../../types/fuel';
import type { FinancialTransaction, Trip } from '../../../types/data';
import type { Vehicle } from '../../../types/vehicle';
import { FUEL_STEP_ICONS } from '../../../utils/fuelStepIcons';
import type { FuelWeekChecksResponse } from '../../../utils/fuelChecksModel';
import { FuelChecksSection, type FuelChecksCar } from './FuelChecks';
import { FuelFinalizeStillOpen, FuelSealRefusedBox } from './FuelFinalizeParts';
import {
  parseSealRefusal,
  sealRefusalTitle,
  stillOpenRows,
} from '../../../utils/fuelFinalizeModel';
import { loadFuelLeakageReview } from '../../../utils/fuelLeakageReviewStore';
import {
  parseDataQualityVehicleReviews,
  reviewedVehicleIdSet,
} from '../../../utils/fuelDataQualityReview';

export type { FuelWizardDriver };

interface FuelPeriodWizardProps {
  period: FuelReconciliationPeriod;
  vehicles: Vehicle[];
  trips: Trip[];
  fuelEntries: FuelEntry[];
  adjustments: MileageAdjustment[];
  disputes: FuelDispute[];
  scenarios: FuelScenario[];
  drivers: FuelWizardDriver[];
  fuelCards?: FuelCard[];
  finalizedReports: FinalizedFuelReport[];
  /** Pending fuel Expense txs — Finalize hard-block (F3). */
  transactions?: FinancialTransaction[];
  dateRange: DateRange;
  isRefreshing?: boolean;
  onBack: () => void;
  onRefresh: () => void;
  onFinalize: (reports: WeeklyFuelReport[]) => Promise<boolean | void> | boolean | void;
  onAddAdjustment: (defaults?: StopToStopAdjustmentDefaults) => void;
  onResolveDispute: (dispute: FuelDispute) => void;
  onOpenConfiguration?: () => void;
  onResetPeriod?: () => void;
  /** Jump to Transaction Logs and highlight a fill (optional). */
  onOpenTransactionLogs?: (opts: {
    fuelEntryId?: string;
    date?: string;
    vehicleId?: string;
  }) => void;
  /** Jump to Review Queue for unapproved reimbursements. */
  onOpenReviewQueue?: () => void;
  /** Accept exception in-place so Finalize can unlock without leaving recon. */
  onAcceptFuelException?: (
    entryId: string,
    note: string,
  ) => Promise<boolean | void> | boolean | void;
  /** Open edit fill overlay while staying on Fuel Management. */
  onEditFuelEntry?: (entryId: string) => void;
  /** Bumps on Reopen week — remounts wizard walkthrough from step 1. */
  sessionKey?: number;
  /** Deep-link from landing step chip (M3). */
  initialStepId?: FuelStepId;
  /** Desk disposition map — client finalize gate parity (R-1). */
  dispositions?: import('../../../utils/fuelFlagDisposition').FuelFlagDispositionMap;
  /** Open Fuel Integrity → Stop-to-stop for this week/vehicle. */
  onOpenIntegrityStopToStop?: (args: { weekStart: string; vehicleId?: string }) => void;
  /** Week Reconciliation step 5 (WRA-01): stacked sections, Finalize fuel finishes the step. */
  deskSections?: boolean;
  /** Week page right column, for the fuel money card. */
  summaryTarget?: HTMLElement | null;
  /** Called after Finalize fuel succeeds inside Week Reconciliation. */
  onDeskFinalized?: () => void | Promise<void>;
  /** Fuel checks → "Upload card statement": go to Week Reconciliation step 1. */
  onUploadCardStatement?: () => void;
}

function FuelPeriodWizardInner({
  period,
  vehicles,
  trips,
  fuelEntries,
  adjustments,
  disputes,
  scenarios,
  drivers,
  fuelCards = [],
  finalizedReports,
  transactions = [],
  dateRange,
  onBack,
  onRefresh,
  onFinalize,
  onAddAdjustment,
  onResolveDispute,
  onOpenTransactionLogs,
  onOpenReviewQueue,
  onAcceptFuelException,
  onEditFuelEntry,
  onOpenConfiguration,
  onResetPeriod,
  sessionKey = 0,
  initialStepId,
  dispositions,
  onOpenIntegrityStopToStop,
  deskSections = false,
  summaryTarget,
  onDeskFinalized,
  onUploadCardStatement,
}: FuelPeriodWizardProps) {
  const { user } = useAuth();
  const [leakageReviewed, setLeakageReviewed] = useState(false);
  const [leakageReviewMeta, setLeakageReviewMeta] = useState<{
    at?: string | null;
    by?: string | null;
    note?: string | null;
  }>({});
  const [odometerChainReviewed, setOdometerChainReviewed] = useState(false);
  const [odometerChainNoteDraft, setOdometerChainNoteDraft] = useState('');
  const [unattributedReviewed, setUnattributedReviewed] = useState(false);
  const [unattributedNoteDraft, setUnattributedNoteDraft] = useState('');
  const [stopToStopGapAccepts, setStopToStopGapAccepts] = useState<StopToStopGapAccept[]>([]);
  /** Cash-desk: flagged vehicles marked reviewed this week */
  const [dqReviewedVehicleIds, setDqReviewedVehicleIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [showGapDetail, setShowGapDetail] = useState(false);
  const [showCostBreakdown, setShowCostBreakdown] = useState(false);
  const [bucketVehicleId, setBucketVehicleId] = useState<string | null>(null);
  const [remediationOpen, setRemediationOpen] = useState(false);
  const [remediationFocusBucketId, setRemediationFocusBucketId] = useState<string | null>(null);
  const [tripWindowBucket, setTripWindowBucket] = useState<OdometerBucket | null>(null);
  const [timelineBucket, setTimelineBucket] = useState<OdometerBucket | null>(null);
  const [activeStepId, setActiveStepId] = useState<FuelStepId>('data-quality');
  const [progressIndex, setProgressIndex] = useState(0);
  const [finalizing, setFinalizing] = useState(false);
  const [financeWarningAcknowledged, setFinanceWarningAcknowledged] = useState(false);
  const [secondApproveActors, setSecondApproveActors] = useState<string[]>([]);
  const [secondApproveBusy, setSecondApproveBusy] = useState(false);
  const [serverPeriodId, setServerPeriodId] = useState<string | null>(null);
  const [serverPeriodVersion, setServerPeriodVersion] = useState<number | null>(null);
  const [serverBlockers, setServerBlockers] = useState<Array<{ code: string; message: string }> | null>(null);
  const [serverImplausibleFills, setServerImplausibleFills] = useState<
    Array<{
      date: string;
      amount: number;
      liters: number;
      odometer: number | null;
      reasons: string[];
      ids: string[];
    }>
  >([]);
  const [prepareState, setPrepareState] = useState<'idle' | 'preparing' | 'ready' | 'failed'>('idle');
  const [prepareError, setPrepareError] = useState<string | null>(null);
  const [serverReports, setServerReports] = useState<any[] | null>(null);
  const [closableTick, setClosableTick] = useState(0);
  const [secondApproverThreshold, setSecondApproverThreshold] = useState(
    FUEL_SECOND_APPROVER_THRESHOLD,
  );
  const [dualApprovalUiMode, setDualApprovalUiMode] =
    useState<FuelDualApprovalUiMode>('human');
  const [exceptionBusyId, setExceptionBusyId] = useState<string | null>(null);
  const [stepNoteDraft, setStepNoteDraft] = useState('');
  const [leakageDisposition, setLeakageDisposition] = useState<FuelResidualDisposition | ''>('');
  const [stepNotes, setStepNotes] = useState<Array<{ step: string; note: string; at: string }>>([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [gateLiveMessage, setGateLiveMessage] = useState('');

  const periodLocked = period.locked;
  const secondApproverConfirmed = hasDistinctSecondApprove(secondApproveActors, user?.id);

  const weekFuelEntries = useMemo(
    () =>
      fuelEntries.filter((e) =>
        isEntryInInclusiveYmdRange(e.date, period.startDate, period.endDate),
      ),
    [fuelEntries, period.startDate, period.endDate],
  );

  // Fuel checks part (audit Part J screens 4–8): the server's waiting / missed-fill lists.
  const [weekChecks, setWeekChecks] = useState<FuelWeekChecksResponse | null>(null);
  const [checksReloadKey, setChecksReloadKey] = useState(0);
  useEffect(() => {
    setChecksReloadKey((k) => k + 1);
  }, [fuelEntries]);
  /** Driver/admin fills this week (card statement rows are money, not fills — F-07). */
  const weekFillCount = useMemo(
    () => weekFuelEntries.filter((e) => isFuelOpsLogEntry(e as never)).length,
    [weekFuelEntries],
  );
  const checksCars = useMemo((): FuelChecksCar[] => {
    const ids = [...new Set(weekFuelEntries.map((e) => String(e.vehicleId || '')).filter(Boolean))];
    return ids.map((vehicleId) => {
      const v = vehicles.find((x) => x.id === vehicleId) as
        | { licensePlate?: string; make?: string; model?: string }
        | undefined;
      const fill = weekFuelEntries.find((e) => e.vehicleId === vehicleId && e.driverId);
      const driverId = fill?.driverId ? String(fill.driverId) : undefined;
      const d = driverId ? drivers.find((x) => x.id === driverId || x.driverId === driverId) : undefined;
      return {
        vehicleId,
        plate: v?.licensePlate || vehicleId,
        makeModel: [v?.make, v?.model].filter(Boolean).join(' ') || undefined,
        driverId,
        driverName:
          d?.name || [d?.firstName, d?.lastName].filter(Boolean).join(' ') || undefined,
      };
    });
  }, [weekFuelEntries, vehicles, drivers]);

  const refreshServerClosable = useCallback(async () => {
    if (!serverPeriodId || periodLocked) return;
    const closable = await api.getFuelPeriodClosable(serverPeriodId).catch(() => null);
    if (closable) {
      setServerBlockers(Array.isArray(closable.blockers) ? closable.blockers : []);
      setServerImplausibleFills(
        Array.isArray(closable.implausibleFills) ? closable.implausibleFills : [],
      );
    }
  }, [serverPeriodId, periodLocked]);

  const prepareWeek = useCallback(async () => {
    if (!serverPeriodId) {
      rememberFuelSnapshotVersion(serverPeriodId, null);
      setPrepareState('idle');
      setServerReports(null);
      return;
    }
    setPrepareState('preparing');
    setPrepareError(null);
    try {
      // POST /compute creates or reuses a real fuel_week_snapshot (GET /snapshot does not).
      const computed = await api.computeFuelWeek(serverPeriodId);
      const reports = Array.isArray(computed?.reports) ? computed.reports : [];
      const version = Number(computed?.version) || 0;
      if (!version) {
        rememberFuelSnapshotVersion(serverPeriodId, null);
        setServerReports(null);
        setPrepareState('failed');
        setPrepareError("This week's numbers aren't ready yet. Nothing was locked.");
        return;
      }
      rememberFuelSnapshotVersion(serverPeriodId, version);
      setServerReports(reports);
      setPrepareState('ready');
    } catch {
      rememberFuelSnapshotVersion(serverPeriodId, null);
      setServerReports(null);
      setPrepareState('failed');
      setPrepareError("We couldn't prepare this week's numbers. Nothing was locked.");
    }
  }, [serverPeriodId]);

  useEffect(() => {
    void prepareWeek();
  }, [prepareWeek]);

  const weekLoading = prepareState === 'preparing';
  const weekFailed = prepareState === 'failed';
  const liveReports =
    prepareState === 'ready' && serverReports && serverReports.length > 0
      ? serverReports
      : [];

  const dispositionStamp = useMemo(() => {
    if (!dispositions) return '';
    const parts: string[] = [];
    dispositions.forEach((inner, entryId) => {
      inner.forEach((row, code) => {
        const action = String((row as { action?: string })?.action || '');
        parts.push(`${entryId}:${code}:${action}`);
      });
    });
    parts.sort();
    return parts.join('|');
  }, [dispositions]);

  useEffect(() => {
    void refreshServerClosable();
  }, [refreshServerClosable, closableTick, activeStepId, dispositionStamp]);
  const weekTrips = useMemo(
    () =>
      (trips || []).filter((t) =>
        isEntryInInclusiveYmdRange(t.date, period.startDate, period.endDate),
      ),
    [trips, period.startDate, period.endDate],
  );
  const hasDegradedInputs = false;

  const {
    vehicleSnaps,
    openDisputes,
    settlementRows,
    counts,
    gatedStates,
    strip,
    qualityRows,
    breakdownRows,
    leakageRows,
    policyRows,
    priorMedian,
    gateResult,
    closableBlockers,
    exceptionBlockers,
    unapprovedFuelTxBlockers,
    plateByVehicleId,
    canContinue,
    stepIndex,
    isLast,
    weekIsEmpty,
  } = useFuelWizardDerived({
    periodStart: period.startDate,
    periodEnd: period.endDate,
    periodLocked,
    activeStepId,
    leakageReviewed,
    odometerChainReviewed,
    unattributedReviewed,
    stopToStopGapAccepts,
    dataQualityReviewedVehicleIds: dqReviewedVehicleIds,
    vehicles,
    drivers,
    fuelEntries,
    disputes,
    scenarios,
    fuelCards,
    finalizedReports,
    liveReports,
    weekTrips,
    weekLoading,
    weekError: weekFailed,
    transactions,
    countsUnevaluated: !period.counts || Object.keys(period.counts).length === 0,
    degradedInputs: hasDegradedInputs,
    // Landing card leftover is a placeholder (full spend) until the week engine runs.
    // Once live reports exist, they are the same money on screen — do not let the stale card block Finalize.
    periodTotalSpend: liveReports.length
      ? liveReports.reduce((s, r) => s + (Number(r.totalGasCardCost) || 0), 0)
      : period.totalSpend,
    periodUnexplained: liveReports.length
      ? liveReports.reduce((s, r) => s + (Number(r.miscellaneousCost) || 0), 0)
      : period.netLeakage,
    dispositions,
  });

  // The server also checks the fills themselves; when it asks for this review, show the box too,
  // or Finalize fuel stays grey with nothing to press (30 Nov week).
  const needsOdometerChainAck =
    reportsHaveOdometerChainUnusable(liveReports) ||
    (serverBlockers ?? []).some((b) => b.code === 'odometer_chain_unusable');
  const needsUnattributedAck = isUnattributedBeyondGate(
    strip.totalSpend,
    strip.unattributedFill,
  );

  // Cash-desk + thin odometer chain: footer Continue stays locked until acks done
  const canContinueStep =
    canContinue &&
    !(activeStepId === 'data-quality' && needsOdometerChainAck && !odometerChainReviewed);

  // Fresh walkthrough on period open or after Reopen week
  useEffect(() => {
    setShowGapDetail(false);
    setShowCostBreakdown(false);
    setBucketVehicleId(null);
    setLeakageReviewMeta({});
    // Prefer locked / explicit deep-link; otherwise wait for server hydrate (H9) before pickInitial.
    if (sessionKey > 0 || periodLocked) {
      const startId: FuelStepId = periodLocked
        ? 'finalize'
        : clampFuelStepToGates(initialStepId, gatedStates);
      setActiveStepId(startId);
      setProgressIndex(
        periodLocked ? FUEL_STEP_ORDER.length - 1 : Math.max(0, FUEL_STEP_ORDER.indexOf(startId)),
      );
      setLeakageReviewed(periodLocked);
      setOdometerChainReviewed(periodLocked);
      setUnattributedReviewed(periodLocked);
      setDqReviewedVehicleIds(new Set());
      return;
    }
    if (initialStepId && FUEL_STEP_ORDER.includes(initialStepId)) {
      // M-5: deep-link cannot jump past incomplete prior steps.
      const clamped = clampFuelStepToGates(initialStepId, gatedStates);
      setActiveStepId(clamped);
      setProgressIndex(FUEL_STEP_ORDER.indexOf(clamped));
      return;
    }
    // Offline fallback until hydrate; local cache must not win over server SoT.
    const local = loadFuelLeakageReview(period.startDate);
    setLeakageReviewed(Boolean(local));
    if (local) {
      setLeakageReviewMeta({ at: local.reviewedAt, by: local.actorLabel, note: local.note });
    }
    const initial = clampFuelStepToGates(undefined, gatedStates);
    const idx = FUEL_STEP_ORDER.indexOf(initial);
    setActiveStepId(initial);
    setProgressIndex(Math.max(0, idx));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period.id, sessionKey, initialStepId]);

  const persistStep = (step: FuelStepId, note?: string) => {
    void persistWizardStep({
      serverPeriodId,
      weekStart: period.startDate,
      weekEnd: period.endDate,
      setServerPeriodId,
      step,
      note,
    });
  };

  // C-3: keep SQL counts/money in sync so auto-close is not stuck on counts_unevaluated.
  useEffect(() => {
    if (periodLocked || weekLoading || weekIsEmpty) return;
    void materializeWizardPeriodCounts({
      serverPeriodId,
      weekStart: period.startDate,
      weekEnd: period.endDate,
      setServerPeriodId,
      strip,
      vehicleCount: vehicleSnaps.length,
      degradedInputs: hasDegradedInputs,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period.id, periodLocked, weekLoading, weekIsEmpty, strip.totalSpend, strip.leakage]);

  // H8/H9 + NEW-6 + P-9: week bundle is SoT for chrome (period, step notes, second approve).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const prefs = await api.getPreferences().catch(() => null);
        if (!cancelled && prefs) {
          setSecondApproverThreshold(
            resolveFuelSecondApproverThreshold((prefs as any)?.fuelSecondApproverThreshold),
          );
          setDualApprovalUiMode(
            resolveFuelDualApprovalUiMode((prefs as any)?.fuelDualApprovalUiMode),
          );
        }

        let hit: {
          id?: string;
          version?: number;
          leakageReviewedAt?: string | null;
          leakageReviewedBy?: string | null;
          leakageReviewedNote?: string | null;
          odometerChainReviewedAt?: string | null;
          unattributedReviewedAt?: string | null;
          dataQualityVehicleReviews?: unknown;
          stopToStopGapAccepts?: unknown;
          currentStep?: string | null;
        } | null = null;
        let notes: Array<{ step: string; note: string; at: string }> = [];
        let actors: string[] = [];

        try {
          const bundle = await api.getFuelWeekBundle(period.startDate);
          if (cancelled) return;
          const p = bundle.period as Record<string, unknown> | null;
          if (p?.id) {
            hit = {
              id: String(p.id),
              // The bundle carries the week's version; dropping it left the screen with none (or a stale one).
              version: Number(p.version) || undefined,
              leakageReviewedAt: (p.leakageReviewedAt as string) || null,
              leakageReviewedBy: (p.leakageReviewedBy as string) || null,
              leakageReviewedNote: (p.leakageReviewedNote as string) || null,
              odometerChainReviewedAt: (p.odometerChainReviewedAt as string) || null,
              unattributedReviewedAt: (p.unattributedReviewedAt as string) || null,
              dataQualityVehicleReviews: p.dataQualityVehicleReviews,
              stopToStopGapAccepts: p.stopToStopGapAccepts,
              currentStep: (p.currentStep as string) || null,
            };
            notes = Array.isArray(bundle.stepNotes) ? bundle.stepNotes : [];
            actors = Array.isArray(bundle.secondApproveActorIds)
              ? bundle.secondApproveActorIds.map(String).filter(Boolean)
              : [];
          }
        } catch {
          /* fall through to list + evidence pack */
        }

        if (!hit?.id) {
          const rows = await api.listFuelReconciliationPeriods({
            from: period.startDate,
            to: period.startDate,
          });
          const row = rows.find((r) => String(r.weekStart).split('T')[0] === period.startDate);
          if (cancelled) return;
          if (row?.id) {
            hit = row;
            const loaded = await loadWizardStepNotes(row.id);
            if (cancelled) return;
            notes = loaded.notes;
            actors = loaded.actors;
          }
        }

        if (!hit?.id && !periodLocked && !cancelled) {
          try {
            const ensured = await api.ensureFuelReconciliationPeriod({
              weekStart: period.startDate,
              weekEnd: period.endDate,
            });
            const id = String((ensured as { id?: string })?.id || '');
            if (id) hit = { id };
          } catch {
            /* prepare stays idle until a period exists */
          }
        }

        if (cancelled || !hit?.id) return;
        setServerPeriodId(hit.id);
        const hitVersion = Number((hit as { version?: number }).version);
        if (Number.isFinite(hitVersion) && hitVersion > 0) {
          setServerPeriodVersion(hitVersion);
        }

        // H8: server review wins; absence clears device-only acceptance for this week.
        if (hit.leakageReviewedAt) {
          setLeakageReviewed(true);
          setLeakageReviewMeta({
            at: hit.leakageReviewedAt,
            by: hit.leakageReviewedBy,
            note: hit.leakageReviewedNote,
          });
        } else if (!periodLocked) {
          setLeakageReviewed(false);
          setLeakageReviewMeta({});
        }
        if (hit.odometerChainReviewedAt) {
          setOdometerChainReviewed(true);
        } else if (!periodLocked) {
          setOdometerChainReviewed(false);
        }
        if (hit.unattributedReviewedAt) {
          setUnattributedReviewed(true);
        } else if (!periodLocked) {
          setUnattributedReviewed(false);
        }

        const dqReviews = parseDataQualityVehicleReviews(
          (hit as { dataQualityVehicleReviews?: unknown }).dataQualityVehicleReviews,
        );
        if (periodLocked) {
          // Locked: treat all as reviewed for chip calm
          setDqReviewedVehicleIds(new Set());
        } else {
          setDqReviewedVehicleIds(reviewedVehicleIdSet(dqReviews));
        }

        const rawAccepts = (hit as { stopToStopGapAccepts?: unknown }).stopToStopGapAccepts;
        setStopToStopGapAccepts(Array.isArray(rawAccepts) ? (rawAccepts as StopToStopGapAccept[]) : []);

        // H9: restore current_step unless deep-link or locked
        if (
          !periodLocked &&
          !initialStepId &&
          hit.currentStep &&
          FUEL_STEP_ORDER.includes(hit.currentStep as FuelStepId)
        ) {
          const step = hit.currentStep as FuelStepId;
          setActiveStepId(step);
          setProgressIndex(Math.max(0, FUEL_STEP_ORDER.indexOf(step)));
        }

        setSecondApproveActors(actors);
        // U-10: seed durable notes from bundle/audit; draft for restored step if present.
        setStepNotes(notes);
        const restoredStep =
          !periodLocked &&
          !initialStepId &&
          hit.currentStep &&
          FUEL_STEP_ORDER.includes(hit.currentStep as FuelStepId)
            ? (hit.currentStep as FuelStepId)
            : initialStepId && FUEL_STEP_ORDER.includes(initialStepId)
              ? initialStepId
              : null;
        if (restoredStep) {
          const latestForDraft = [...notes].reverse().find((n) => n.step === restoredStep);
          if (latestForDraft?.note) setStepNoteDraft(latestForDraft.note);
        }
        if (hit.leakageReviewedAt) {
          setLeakageReviewed(true);
          setLeakageReviewMeta({
            at: hit.leakageReviewedAt,
            by: hit.leakageReviewedBy,
            note: hit.leakageReviewedNote,
          });
        }
        if (hit.odometerChainReviewedAt) setOdometerChainReviewed(true);
        if (hit.unattributedReviewedAt) setUnattributedReviewed(true);
      } catch {
        /* offline — local leakage cache still applies */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [period.startDate, period.endDate, sessionKey, periodLocked, initialStepId]);

  useEffect(() => {
    const current = gatedStates.find((s) => s.id === activeStepId);
    if (current?.locked) {
      const next = pickInitialFuelStep(gatedStates);
      setActiveStepId(next);
      setProgressIndex(FUEL_STEP_ORDER.indexOf(next));
    }
  }, [gatedStates, activeStepId]);

  /** Stepper marks a step done from the close checklist, not from walking past it. */
  const stepperStates = gatedStates;

  const handleContinue = () => {
    if (!canContinueStep || isLast) return;
    const noteForStep = stepNoteDraft.trim();
    if (noteForStep) {
      setStepNotes((prev) => [
        ...prev,
        { step: activeStepId, note: noteForStep, at: new Date().toISOString() },
      ]);
      setStepNoteDraft('');
    }
    const next = FUEL_STEP_ORDER[stepIndex + 1];
    const nextState = gatedStates.find((s) => s.id === next);
    if (nextState && !nextState.locked) {
      setProgressIndex(Math.max(progressIndex, stepIndex + 1));
      setActiveStepId(next);
      persistStep(next, noteForStep || undefined);
    }
  };

  const handleMarkLeakageReviewedAndContinue = () => {
    const note = stepNoteDraft.trim();
    const validated = validateDisposition({
      disposition: leakageDisposition,
      note,
      requireNoteMinLength: 8,
    });
    if (!validated.ok) {
      toast.error(
        validated.error === 'invalid_disposition'
          ? 'Choose a residual disposition before accepting.'
          : 'Add a short reason (8+ characters) before accepting unexplained fuel.',
      );
      return;
    }
    const meta = applyLocalLeakageReview({
      weekStart: period.startDate,
      note: validated.note,
      actorLabel: user?.email || user?.id || undefined,
      actorId: user?.id || user?.email || null,
    });
    setLeakageReviewed(true);
    setLeakageReviewMeta(meta);
    setStepNotes((prev) => [
      ...prev,
      { step: 'leakage-gap', note, at: new Date().toISOString() },
    ]);
    setStepNoteDraft('');
    void persistLeakageReviewToServer({
      serverPeriodId,
      weekStart: period.startDate,
      weekEnd: period.endDate,
      setServerPeriodId,
      disposition: validated.disposition,
      note: validated.note,
    }).then(() => setClosableTick((tick) => tick + 1));
    toast.success('Unexplained fuel marked reviewed');
    // Advance in this handler — do not call handleContinue (stale canContinueStep).
    const next = FUEL_STEP_ORDER[stepIndex + 1];
    if (next && activeStepId === 'leakage-gap') {
      setProgressIndex(Math.max(progressIndex, stepIndex + 1));
      setActiveStepId(next);
      persistStep(next, validated.note);
    }
  };

  const handleAcceptImplausibleFills = useCallback(
    async (note: string) => {
      try {
        await persistImplausibleFillsAcceptToServer({
          serverPeriodId,
          weekStart: period.startDate,
          weekEnd: period.endDate,
          setServerPeriodId,
          note,
        });
        setServerImplausibleFills([]);
        setClosableTick((tick) => tick + 1);
        await refreshServerClosable();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Could not accept unusual fills');
        throw err;
      }
    },
    [serverPeriodId, period.startDate, period.endDate, refreshServerClosable],
  );

  const ensurePeriodId = async (): Promise<string | null> => {
    if (serverPeriodId) return serverPeriodId;
    try {
      const ensured = await api.ensureFuelReconciliationPeriod({
        weekStart: period.startDate,
        weekEnd: period.endDate,
      });
      const id = String((ensured as { id?: string })?.id || '');
      if (id) {
        setServerPeriodId(id);
        return id;
      }
    } catch {
      /* offline */
    }
    return null;
  };

  const handleAckOdometerChain = async () => {
    const note = odometerChainNoteDraft.trim();
    if (note.length < 8) {
      toast.error('Add a short reason (8+ characters) before acknowledging thin odometer chain.');
      return;
    }
    const periodId = await ensurePeriodId();
    if (!periodId) {
      toast.error('Could not open fuel period for review.');
      return;
    }
    try {
      await api.reviewFuelPeriodOdometerChain({ periodId, note });
      setOdometerChainReviewed(true);
      setOdometerChainNoteDraft('');
      toast.success('Thin odometer chain acknowledged');
      setClosableTick((tick) => tick + 1);
    } catch (e: any) {
      toast.error(e?.message || 'Could not save odometer chain review');
    }
  };

  const handleAckUnattributed = async () => {
    const note = unattributedNoteDraft.trim();
    if (note.length < 8) {
      toast.error('Add a short reason (8+ characters) before accepting fills without odometer.');
      return;
    }
    const periodId = await ensurePeriodId();
    if (!periodId) {
      toast.error('Could not open fuel period for review.');
      return;
    }
    try {
      await api.reviewFuelPeriodUnattributed({
        periodId,
        note,
        amount: strip.unattributedFill,
      });
      setUnattributedReviewed(true);
      setUnattributedNoteDraft('');
      toast.success('Fills without odometer accepted');
      setClosableTick((tick) => tick + 1);
    } catch (e: any) {
      toast.error(e?.message || 'Could not save unattributed review');
    }
  };

  const handleMarkDataQualityVehicle = async (vehicleId: string, note?: string) => {
    if (periodLocked || !vehicleId) return;
    setDqReviewedVehicleIds((prev) => {
      const next = new Set(prev);
      next.add(vehicleId);
      return next;
    });
    const periodId = await ensurePeriodId();
    if (!periodId) {
      toast.message('Marked on this device — open period when online to sync.');
      return;
    }
    try {
      const res = await api.reviewFuelPeriodDataQualityVehicle({
        periodId,
        vehicleId,
        note,
        version: serverPeriodVersion ?? undefined,
      });
      const reviews = parseDataQualityVehicleReviews(
        (res as { dataQualityVehicleReviews?: unknown })?.dataQualityVehicleReviews,
      );
      if (reviews.length) setDqReviewedVehicleIds(reviewedVehicleIdSet(reviews));
      const nextVer = Number((res as { version?: number }).version);
      if (Number.isFinite(nextVer) && nextVer > 0) setServerPeriodVersion(nextVer);
      toast.success('Vehicle marked reviewed');
      setClosableTick((tick) => tick + 1);
    } catch (e: any) {
      toast.error(e?.message || 'Could not save this review. Try again.');
    }
  };

  const handleRecordSecondApproval = async () => {
    setSecondApproveBusy(true);
    try {
      await recordWizardSecondApproval({
        serverPeriodId,
        weekStart: period.startDate,
        weekEnd: period.endDate,
        setServerPeriodId,
        note: stepNoteDraft.trim() || undefined,
        setActors: setSecondApproveActors,
      });
    } catch (e: any) {
      toast.error(e?.message || 'Could not record second approval');
    } finally {
      setSecondApproveBusy(false);
    }
  };

  // Always re-gate from live fuelEntries via useFuelWizardDerived (not weekReports.gateResult cache).

  const openExceptionInLogs = (blocker: FuelExceptionBlocker) => {
    onOpenTransactionLogs?.({
      fuelEntryId: blocker.id,
      date: blocker.dateYmd,
      vehicleId: blocker.vehicleId,
    });
  };

  const handleAcceptException = async (blocker: FuelExceptionBlocker, note: string) => {
    if (!onAcceptFuelException) return;
    setExceptionBusyId(blocker.id);
    try {
      const ok = await onAcceptFuelException(blocker.id, note);
      if (ok === false) return;
      onRefresh();
      void prepareWeek();
      setClosableTick((tick) => tick + 1);
    } finally {
      setExceptionBusyId(null);
    }
  };

  const handleFinalizeClick = async () => {
    if (finalizeDisabled) return;
    if (stepNoteDraft.trim()) {
      setStepNotes((prev) => [
        ...prev,
        { step: 'finalize', note: stepNoteDraft.trim(), at: new Date().toISOString() },
      ]);
      setStepNoteDraft('');
    }
    setFinalizing(true);
    try {
      const ok = await onFinalize(liveReports);
      if (ok) {
        if (deskSections && onDeskFinalized) await onDeskFinalized();
        else onBack();
      }
    } finally {
      setFinalizing(false);
    }
  };

  const handleRetryWeek = () => {
    void prepareWeek();
  };

  const bucketVehicle =
    vehicles.find((v) => v.id === bucketVehicleId) ||
    vehicles.find((v) => leakageRows.some((r) => r.id === v.id)) ||
    vehicles[0];

  // Only fill windows that close in this recon week (same set as closable gate).
  const weekOdometerBuckets = useMemo(
    () =>
      selectOdometerBucketsClosingInWeek(
        liveReports.flatMap((r) => (r.odometerBuckets || []) as OdometerBucket[]),
        period.startDate,
        period.endDate,
      ),
    [liveReports, period.startDate, period.endDate],
  );

  const stopToStopBlocking = closableBlockers.some((b) =>
    String(b.code).startsWith('stop_to_stop'),
  );

  const weekS2sInventory = useMemo(
    () =>
      inventoryStopToStopWeekBlockers(weekOdometerBuckets, {
        isAccepted: (b) => Boolean(findStopToStopGapAccept(stopToStopGapAccepts, b)),
      }),
    [weekOdometerBuckets, stopToStopGapAccepts],
  );

  const weekStopToStopClear = weekS2sInventory.blockingCount === 0 && !stopToStopBlocking;

  const resolveStopToStopVehicle = (preferredId?: string | null) => {
    if (preferredId) {
      const v = vehicles.find((x) => x.id === preferredId);
      if (v) return v;
    }
    // Prefer a vehicle that still blocks Finalize (chain first).
    const focus = weekS2sInventory.focusBucket;
    if (focus?.vehicleId) {
      const v = vehicles.find((x) => x.id === focus.vehicleId);
      if (v) return v;
    }
    const broken = weekOdometerBuckets.find(
      (b) => classifyStopToStopBucketRemediation(b).kind !== 'ok',
    );
    if (broken?.vehicleId) {
      const v = vehicles.find((x) => x.id === broken.vehicleId);
      if (v) return v;
    }
    return bucketVehicle || vehicles[0];
  };

  const otherVehicleBlockingLabel = useMemo(() => {
    const currentId = (bucketVehicleId && vehicles.find((v) => v.id === bucketVehicleId)?.id) ||
      weekS2sInventory.focusBucket?.vehicleId ||
      bucketVehicle?.id;
    const otherIds = new Set<string>();
    for (const b of [...weekS2sInventory.chainWindows, ...weekS2sInventory.unacceptedOverLog]) {
      if (b.vehicleId && b.vehicleId !== currentId) otherIds.add(b.vehicleId);
    }
    if (otherIds.size === 0) return null;
    return [...otherIds]
      .map((id) => vehicles.find((v) => v.id === id)?.licensePlate || id)
      .join(', ');
  }, [weekS2sInventory, bucketVehicleId, vehicles, bucketVehicle]);

  const stopToStopSummary = useMemo(() => weekS2sInventory.weekSummary, [weekS2sInventory]);

  // Part E screen 1 / Part J 1, 3, 9, 12: one card per car, from the week's own report.
  const whoPaysWeeks = useMemo(() => {
    const fills = weekFuelEntries
      .filter((e) => isFuelOpsLogEntry(e) && fuelOpsSpendAmount(e) > 0)
      .map((e) => ({
        vehicleId: e.vehicleId,
        driverId: e.driverId,
        amount: fuelOpsSpendAmount(e),
        gasCard: isGasCardFuelEntry(e),
      }));
    const nameOf = (id: string) => {
      const d = drivers.find((x) => x.id === id || x.driverId === id);
      return d?.name || [d?.firstName, d?.lastName].filter(Boolean).join(' ') || undefined;
    };
    return liveReports.map((report) =>
      buildWhoPaysWeek({ report, vehicles, fills, driverName: nameOf(report.driverId) }),
    );
  }, [liveReports, weekFuelEntries, vehicles, drivers]);
  const whoPaysStopToStop = useCallback(
    (vehicleId: string) => {
      const windows = weekOdometerBuckets.filter((b) => b.vehicleId === vehicleId);
      if (!windows.length) return null;
      const open = [...weekS2sInventory.chainWindows, ...weekS2sInventory.unacceptedOverLog].filter(
        (b) => b.vehicleId === vehicleId,
      ).length;
      return {
        windows: windows.length,
        open,
        summary: stopToStopSummary,
        onFix: periodLocked ? undefined : () => openStopToStopRemediation({ vehicleId }),
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [weekOdometerBuckets, weekS2sInventory, stopToStopSummary, periodLocked],
  );
  const onPhone = usePhoneFrame() !== null;
  const leakageReviewRef = useRef<HTMLDivElement | null>(null);

  const openStopToStopRemediation = (opts?: {
    vehicleId?: string;
    focusBucketId?: string | null;
  }) => {
    const focusId =
      opts?.focusBucketId ||
      weekS2sInventory.focusBucket?.id ||
      null;
    const v = resolveStopToStopVehicle(
      opts?.vehicleId || weekS2sInventory.focusBucket?.vehicleId || bucketVehicleId,
    );
    if (v) setBucketVehicleId(v.id);
    setRemediationFocusBucketId(focusId);
    setRemediationOpen(true);
  };

  const bucketRemediation = {
    onOpenRemediation: (bucket: OdometerBucket) =>
      openStopToStopRemediation({ vehicleId: bucket.vehicleId, focusBucketId: bucket.id }),
    onEditFill: onEditFuelEntry
      ? (entryId: string) => onEditFuelEntry(entryId)
      : undefined,
    onFixAdjustments: (bucket: OdometerBucket) => {
      onAddAdjustment({
        vehicleId: bucket.vehicleId,
        dateFrom: bucket.startDate,
        dateTo: bucket.endDate,
        date: bucket.startDate ? new Date(`${bucket.startDate}T12:00:00`) : undefined,
      });
    },
    onReviewTrips: (bucket: OdometerBucket) => {
      setTripWindowBucket(bucket);
    },
  };

  const leakageStepHero = resolveLeakageStepHero({
    leakage: strip.leakage,
    leakageReviewed,
    stopToStopBlocking,
    stopToStopSummary,
    leakageMoneyLabel: formatFuelMoney(strip.leakage),
    leakageReviewNote: leakageReviewMeta.note,
    leakageReviewBy: leakageReviewMeta.by,
    leakageReviewAt: leakageReviewMeta.at,
  });

  const stepHero = (() => {
    switch (activeStepId) {
      case 'data-quality':
        return exceptionBlockers.length > 0
          ? {
              title: 'Exception fills must be cleared',
              body: `${exceptionBlockers.length} fill(s) are marked Exception and will block Finalize. Resolve them here — accept if OK, or edit the numbers.`,
            }
          : needsOdometerChainAck && !odometerChainReviewed
            ? {
                title: 'Thin odometer chain',
                body: 'Not enough odometered fills to measure tank timing. Acknowledge below to continue — categories stay as-is; timing carves stay $0.',
              }
          : (() => {
              const flaggedLeft = qualityRows.filter(
                (r) =>
                  !dqReviewedVehicleIds.has(r.id) &&
                  (r.healthStatus === 'Amber' ||
                    r.healthStatus === 'Red' ||
                    r.odometerIncomplete),
              ).length;
              return flaggedLeft === 0
                ? {
                    title: 'Data looks clear',
                    body: 'No flagged cars left on this step. Tap Continue to move forward.',
                  }
                : {
                    title: 'Review flagged vehicles',
                    body: `Look at the ${flaggedLeft} flagged car${flaggedLeft === 1 ? '' : 's'} below. If nothing looks wrong or you've added your notes, mark each reviewed, then tap Continue.`,
                  };
            })();
      case 'adjustments-disputes':
        return openDisputes.length === 0
          ? {
              title: 'No open disputes',
              body: 'You can add a mileage adjustment if needed, then continue.',
              actionLabel: periodLocked ? undefined : 'Add adjustment',
              onAction: periodLocked ? undefined : onAddAdjustment,
            }
          : {
              title: 'Resolve open disputes',
              body: `${openDisputes.length} dispute(s) must be resolved before you can leave this step.`,
            };
      case 'policy-check':
        return {
          title: 'Confirm fuel policies',
          body: 'Each vehicle below shows the coverage rules for this week. Change assignments in Fleet Policy Configuration if needed.',
          actionLabel: onOpenConfiguration ? 'Open policies' : undefined,
          onAction: onOpenConfiguration,
        };
      case 'leakage-gap': {
        return {
          title: leakageStepHero.title,
          body: leakageStepHero.body,
          actionLabel:
            leakageStepHero.action === 'mark_reviewed'
              ? 'Mark reviewed & continue'
              : leakageStepHero.action === 'fix_stop_to_stop'
                ? 'Fix stop-to-stop blockers'
                : undefined,
          onAction:
            leakageStepHero.action === 'mark_reviewed'
              ? handleMarkLeakageReviewedAndContinue
              : leakageStepHero.action === 'fix_stop_to_stop'
                ? () => openStopToStopRemediation()
                : undefined,
        };
      }
      case 'settlement-preview':
        return {
          title: 'Confirm settle-up for this week',
          body: 'Cash from earnings is a credit; driver’s fuel share is a charge. Net this week is what settles on pay.',
        };
      case 'finalize':
        return periodLocked
          ? {
              title: 'Week is locked',
              body: 'This period is finalized. Use Reopen week above to unlock it.',
              actionLabel: onResetPeriod ? 'Reopen week' : undefined,
              onAction: onResetPeriod,
            }
          : unapprovedFuelTxBlockers.length > 0
            ? (() => {
                const holds = unapprovedFuelTxBlockers.filter((b) => b.holdReason === 'station_hold')
                  .length;
                const actionable = unapprovedFuelTxBlockers.length - holds;
                if (actionable > 0) {
                  return {
                    title: 'Can’t finalize yet',
                    body: `Approve or reject ${actionable} Pending fuel receipt(s) in Review Queue${
                      holds > 0 ? ` (${holds} more await Station Database)` : ''
                    } — then Finalize.`,
                    actionLabel: onOpenReviewQueue ? 'Open Review Queue' : undefined,
                    onAction: onOpenReviewQueue,
                  };
                }
                return {
                  title: 'Can’t finalize yet',
                  body: `${holds} fuel receipt(s) await station match in Station Database. Review Queue cannot clear them.`,
                };
              })()
          : exceptionBlockers.length > 0
            ? {
                title: 'Can’t finalize yet',
                body: `Resolve the ${exceptionBlockers.length} exception fill(s) listed below in this week — then Finalize.`,
              }
            : gateResult.hasOverExplainedBlockers
            ? {
                title: 'Can’t finalize — over-explained week',
                body: `Unexplained fuel is ${
                  gateResult.overExplainedBlockers[0]?.pctOfSpend != null
                    ? `${gateResult.overExplainedBlockers[0].pctOfSpend}% of spend`
                    : 'beyond spend'
                }. Modelled category costs exceed gas-card spend — fix odometer / efficiency / distance inputs. This cannot be accepted away.`,
              }
            : gateResult.hasUnderExplainedBlockers && !leakageReviewed
            ? {
                title: 'Can’t finalize — under-explained week',
                body: `Unexplained fuel is ${
                  gateResult.underExplainedBlockers[0]?.pctOfSpend != null
                    ? `${gateResult.underExplainedBlockers[0].pctOfSpend}% of spend`
                    : 'beyond spend'
                }. Fuel spend is not fully explained — investigate missing litres / gaps, then accept Unexplained with a typed reason.`,
              }
            : hasDegradedInputs
            ? {
                title: 'We couldn’t load trip distances for this week',
                body: 'Your numbers haven’t changed. Try again.',
                actionLabel: 'Try again',
                onAction: handleRetryWeek,
              }
            : {
                title: 'Ready to lock this week',
                body: 'Finalize posts pending fuel to settlements and freezes this week. If driver payouts already exist and the leftover would change, you will confirm Reopen settlement first.',
              };
      default:
        return { title: '', body: '' };
    }
  })();

  const serverBlockMessages = (serverBlockers || []).map((blocker) => blocker.message).filter(Boolean);
  const listedBlockerCount = serverBlockers != null ? serverBlockers.length : closableBlockers.length;

  const finalizeDisabled =
    finalizing ||
    periodLocked ||
    prepareState !== 'ready' ||
    liveReports.length === 0 ||
    serverBlockers == null ||
    serverBlockMessages.length > 0 ||
    (deskSections
      ? !financeWarningAcknowledged
      : !!gateResult.hasBlockingWarnings && !financeWarningAcknowledged) ||
    (needsHumanSecondApprover(
      strip.totalSpend,
      secondApproverThreshold,
      dualApprovalUiMode,
    ) &&
      !secondApproverConfirmed);

  const finalizeBlockedReason = (() => {
    if (periodLocked) return 'This week is already locked.';
    if (finalizing) return 'Finalizing…';
    if (prepareState === 'preparing') return "Building this week's numbers…";
    if (prepareState === 'failed') return prepareError || "We couldn't prepare this week's numbers. Nothing was locked.";
    if (liveReports.length === 0) return 'No fuel spend for this week yet.';
    if (serverBlockers == null) return 'Checking whether this week can be locked.';
    if (serverBlockMessages.length > 0) return serverBlockMessages[0];
    if ((deskSections || gateResult.hasBlockingWarnings) && !financeWarningAcknowledged) {
      return 'Check the review box above before Finalize.';
    }
    if (
      needsHumanSecondApprover(
        strip.totalSpend,
        secondApproverThreshold,
        dualApprovalUiMode,
      ) &&
      !secondApproverConfirmed
    ) {
      return `Spend is above ${formatFuelMoney(secondApproverThreshold)} — a different admin must record second approval.`;
    }
    return null;
  })();

  // When closable/hard gates block, don't claim "Ready to lock" in the coach card.
  // Explicit type so both arms share optional actionDisabled (R5-2).
  type StepHeroResolved = {
    title: string;
    body: string;
    actionLabel?: string;
    onAction?: () => void;
    actionDisabled?: boolean;
  };
  const stepHeroResolved: StepHeroResolved =
    activeStepId === 'finalize' && finalizeBlockedReason && !periodLocked
      ? {
          title: 'Can’t finalize yet',
          body: finalizeBlockedReason,
          ...(prepareState === 'failed'
            ? { actionLabel: 'Try again' as const, onAction: handleRetryWeek }
            : {}),
        }
      : stepHero;

  const exportSettlementCsv = () => {
    void downloadCSV(
      settlementRows.map((r) => ({
        plate: r.plate,
        cashFromEarnings: r.cashFromEarnings,
        driverShare: r.driverShare,
        netPay: r.netPay,
        status: r.status || '',
      })),
      `fuel-settlement-${period.startDate}.csv`,
    );
  };

  // Keyboard queue: j/k navigate, a accept unexplained, Enter continue
  useFuelWizardKeyboard({
    activeStepId,
    qualityRowCount: qualityRows.length,
    openDisputeCount: openDisputes.length,
    leakageRowCount: leakageRows.length,
    settlementRowCount: settlementRows.length,
    exceptionBlockerCount: exceptionBlockers.length,
    periodLocked,
    leakageReviewed,
    canContinue: canContinueStep,
    isLast,
    setQueueIndex,
    onMarkLeakageReviewed: handleMarkLeakageReviewedAndContinue,
    onContinue: handleContinue,
    onEditExceptionAt: (qi) => {
      if (exceptionBlockers.length > 0 && onEditFuelEntry) {
        const b = exceptionBlockers[qi % exceptionBlockers.length];
        if (b?.id) onEditFuelEntry(b.id);
      }
    },
    onOpenQualityRowLogs: (qi) => {
      if (onOpenTransactionLogs) {
        const row = qualityRows[qi];
        if (row?.id) onOpenTransactionLogs({ vehicleId: row.id });
      }
    },
  });

  const continueLabel =
    activeStepId === 'leakage-gap'
      ? 'Continue to Settle-up'
      : activeStepId === 'settlement-preview'
        ? 'Continue to Finalize'
        : 'Continue';

  const moneyStripProps = {
    gasCard: strip.gasCard,
    cashFromEarnings: strip.cashFromEarnings,
    companyPaid: strip.companyPaid,
    totalSpend: strip.totalSpend,
    company: strip.company,
    driver: strip.driver,
    leakage: strip.leakage,
    windowTiming: strip.windowTiming,
    unattributedFill: strip.unattributedFill,
    driverFromUnexplained: strip.driverFromUnexplained,
    priorMedian,
    liveReports,
    scenarios,
    checks: weekChecks
      ? {
          waiting: weekChecks.awaiting.length,
          totalFills: Math.max(weekFillCount, weekChecks.awaiting.length),
          possibleFills: weekChecks.possibleFills.filter((p) => !p.closed).length,
        }
      : undefined,
  };

  const statusLabel = fuelWeekStatusLabel({
    locked: periodLocked,
    sqlStatus: period.sqlStatus,
    locking: finalizing,
    blockerCount:
      weekLoading || periodLocked || finalizing
        ? listedBlockerCount
        : finalizeDisabled
          ? Math.max(listedBlockerCount, 1)
          : listedBlockerCount,
    ready:
      !weekLoading &&
      !periodLocked &&
      !finalizing &&
      !finalizeDisabled &&
      liveReports.length > 0,
  });

  const overflowRef = useRef<FuelWizardOverflowMenuHandle>(null);

  const selectStep = (id: FuelStepId) => {
    const idx = FUEL_STEP_ORDER.indexOf(id);
    const state = stepperStates.find((s) => s.id === id);
    if (!state || state.locked) return;
    setActiveStepId(id);
    if (idx > progressIndex) setProgressIndex(idx);
    persistStep(id, stepNoteDraft.trim() || undefined);
  };

  const leakageStepNode = (
              <FuelLeakageStep
                leakage={strip.leakage}
                homeMissing={vehicleSnaps.some((snap) => Boolean(snap.report?.metadata?.homeMissing))}
                homeDrivers={homeDriverLinks(vehicleSnaps, vehicles, drivers, 'missing')}
                streetHomeDrivers={homeDriverLinks(vehicleSnaps, vehicles, drivers, 'street')}
                periodId={period.id}
                onSaveLeftoverOverride={async (override) => {
                  await api.reviewFuelPeriodLeftoverOverride({
                    periodId: period.id,
                    ...override,
                  });
                }}
                totalSpend={strip.totalSpend}
                leakageRows={leakageRows}
                queueIndex={queueIndex}
                vehicleSnaps={vehicleSnaps.map((snap) => {
                  const calc = snap.report?.metadata?.rideShareCalc as
                    | { totalLitersInPeriod?: number; observedEfficiency?: number }
                    | undefined;
                  const meta = snap.report?.metadata as {
                    referenceKmPerLiter?: number | null;
                    referenceDegraded?: boolean;
                    referenceReason?: string;
                    clockAssumed?: boolean;
                    kmSources?: Array<{ category?: string; km?: number; confidence?: string; note?: string }>;
                    routingHealth?: { ok?: boolean; message?: string };
                    openPriorWeeks?: string[];
                    varianceBalance?: {
                      creditIn?: number;
                      runningBalance?: number;
                      billable?: number;
                      driverAdded?: number;
                    };
                  } | undefined;
                  return {
                    vehicleId: snap.vehicleId,
                    misc: snap.misc,
                    report: {
                      actualFuelLiters: calc?.totalLitersInPeriod,
                      efficiency: calc?.observedEfficiency,
                      referenceKmPerLiter: meta?.referenceKmPerLiter,
                      referenceDegraded: meta?.referenceDegraded,
                      referenceReason: meta?.referenceReason,
                      clockAssumed: meta?.clockAssumed,
                      kmSources: meta?.kmSources,
                      routingHealth: meta?.routingHealth,
                      openPriorWeeks: meta?.openPriorWeeks,
                      varianceBalance: meta?.varianceBalance,
                    },
                  };
                })}
                weekStart={period.startDate}
                weekEnd={period.endDate}
                fuelEntries={fuelEntries}
                trips={weekTrips}
                showGapDetail={showGapDetail}
                onToggleGapDetail={() => {
                  setShowGapDetail((v) => {
                    const next = !v;
                    if (next && !bucketVehicleId) {
                      const target = resolveStopToStopVehicle(null);
                      if (target) setBucketVehicleId(target.id);
                    }
                    return next;
                  });
                }}
                bucketVehicle={bucketVehicle || null}
                vehicles={vehicles}
                periodLocked={periodLocked}
                onBucketVehicleChange={setBucketVehicleId}
                adjustments={adjustments}
                dateRange={dateRange}
                onRefresh={onRefresh}
                transactions={transactions}
                leakageDisposition={leakageDisposition}
                onLeakageDispositionChange={setLeakageDisposition}
                acceptNote={stepNoteDraft}
                onAcceptNoteChange={setStepNoteDraft}
                onAcceptNoteBlur={() =>
                  persistStep(activeStepId, stepNoteDraft.trim() || undefined)
                }
                unattributedFill={strip.unattributedFill}
                needsUnattributedAck={needsUnattributedAck}
                unattributedReviewed={unattributedReviewed}
                unattributedNote={unattributedNoteDraft}
                onUnattributedNoteChange={setUnattributedNoteDraft}
                onAckUnattributed={() => void handleAckUnattributed()}
                stopToStopBlocking={stopToStopBlocking}
                stopToStopSummary={stopToStopSummary}
                onFixStopToStop={() => openStopToStopRemediation()}
                showDispositionForm={leakageStepHero.showDispositionForm}
                bucketRemediation={bucketRemediation}
                onMarkLeakageReviewed={handleMarkLeakageReviewedAndContinue}
              />
  );

  const finalizeStepNode = (
              <FuelFinalizeStep
                desk={deskSections}
                periodLocked={periodLocked}
                exceptionBlockers={exceptionBlockers}
                unapprovedFuelTxBlockers={unapprovedFuelTxBlockers}
                onOpenReviewQueue={onOpenReviewQueue}
                plateByVehicleId={plateByVehicleId}
                exceptionBusyId={exceptionBusyId}
                onAcceptException={
                  onAcceptFuelException
                    ? handleAcceptException
                    : async () => undefined
                }
                onEditFill={
                  onEditFuelEntry
                    ? (b) => onEditFuelEntry(b.id)
                    : onOpenTransactionLogs
                      ? openExceptionInLogs
                      : undefined
                }
                hasBlockingWarnings={gateResult.hasBlockingWarnings}
                hasExceptionBlockers={gateResult.hasExceptionBlockers}
                hasUnapprovedFuelTxBlockers={gateResult.hasUnapprovedFuelTxBlockers}
                financeWarningAcknowledged={financeWarningAcknowledged}
                onFinanceWarningChange={setFinanceWarningAcknowledged}
                needsSecondApprover={needsSecondApprover(strip.totalSpend, secondApproverThreshold)}
                secondApproverThreshold={secondApproverThreshold}
                secondApproverConfirmed={secondApproverConfirmed}
                secondApproveBusy={secondApproveBusy}
                dualApprovalUiMode={dualApprovalUiMode}
                onRecordSecondApproval={() => void handleRecordSecondApproval()}
                settlementRows={settlementRows}
                closableBlockMessages={serverBlockMessages}
                implausibleFills={serverImplausibleFills}
                onAcceptImplausibleFills={handleAcceptImplausibleFills}
                stopToStopSummary={stopToStopSummary}
                onFixStopToStop={() => openStopToStopRemediation()}
                onOpenIntegrityStopToStop={
                  onOpenIntegrityStopToStop
                    ? () => {
                        const target = resolveStopToStopVehicle(bucketVehicleId);
                        onOpenIntegrityStopToStop({
                          weekStart: period.startDate,
                          vehicleId: target?.id,
                        });
                      }
                    : undefined
                }
                provenance={{
                  tripCount: weekTrips.length,
                  tripsTimedOut: false,
                  deadheadTimedOut: false,
                  personalAllowanceTimedOut: false,
                  brainTimedOut: false,
                  fuelCardsLoaded: (fuelCards || []).length,
                  fuelCardsMissing: false,
                  vehicleCount: vehicles.length,
                }}
              />
  );

  const overlays = (
    <>
      <StopToStopRemediationSheet
        open={remediationOpen}
        onOpenChange={setRemediationOpen}
        vehicleLabel={
          resolveStopToStopVehicle(bucketVehicleId)?.licensePlate ||
          resolveStopToStopVehicle(bucketVehicleId)?.id ||
          'Vehicle'
        }
        vehicleId={resolveStopToStopVehicle(bucketVehicleId)?.id || ''}
        buckets={weekOdometerBuckets}
        fuelEntries={fuelEntries}
        periodLocked={periodLocked}
        periodId={serverPeriodId}
        periodVersion={serverPeriodVersion}
        gapAccepts={stopToStopGapAccepts}
        onGapAcceptsChange={(next, version) => {
          setStopToStopGapAccepts(next);
          if (version != null && Number.isFinite(version)) {
            setServerPeriodVersion(version);
          }
        }}
        focusBucketId={remediationFocusBucketId}
        onEditFill={(entryId) => {
          if (onEditFuelEntry) onEditFuelEntry(entryId);
          else toast.error('Fill editor is not available.');
        }}
        onReviewAdjustments={(defaults) => onAddAdjustment(defaults)}
        onReviewTrips={(bucket) => setTripWindowBucket(bucket)}
        onInspectTimeline={(bucket) => setTimelineBucket(bucket)}
        onRecheck={() => {
          void prepareWeek();
          onRefresh();
        }}
        weekStopToStopClear={weekStopToStopClear}
        otherVehicleBlockingLabel={otherVehicleBlockingLabel}
        onReturnToFinalize={() => {
          setRemediationOpen(false);
          setActiveStepId('finalize');
          setProgressIndex(FUEL_STEP_ORDER.length - 1);
        }}
      />

      <StopToStopTripWindowSheet
        open={!!tripWindowBucket}
        onOpenChange={(open) => {
          if (!open) setTripWindowBucket(null);
        }}
        bucket={tripWindowBucket}
        trips={weekTrips}
        vehicleLabel={
          (tripWindowBucket &&
            vehicles.find((v) => v.id === tripWindowBucket.vehicleId)?.licensePlate) ||
          tripWindowBucket?.vehicleId ||
          'Vehicle'
        }
        drivers={drivers.map((d) => ({
          id: d.id,
          name:
            d.name ||
            [d.firstName, d.lastName].filter(Boolean).join(' ').trim() ||
            d.id,
        }))}
        vehicles={vehicles.map((v) => ({
          id: v.id,
          plate: v.licensePlate || v.id,
        }))}
        periodLocked={periodLocked}
        onChanged={() => {
          void prepareWeek();
          onRefresh();
        }}
      />

      <Dialog open={!!timelineBucket} onOpenChange={(open) => !open && setTimelineBucket(null)}>
        <DialogContent className="rfu max-w-[calc(100%-2rem)] sm:max-w-[1100px] w-[95vw] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Gap timeline —{' '}
              {timelineBucket
                ? vehicles.find((v) => v.id === timelineBucket.vehicleId)?.licensePlate ||
                  timelineBucket.vehicleId
                : ''}
            </DialogTitle>
            <DialogDescription>
              {timelineBucket
                ? `${timelineBucket.startOdometer.toLocaleString()} → ${timelineBucket.endOdometer.toLocaleString()} km · ${timelineBucket.startDate} → ${timelineBucket.endDate}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          {timelineBucket ? (
            <MasterLogTimeline
              vehicleId={timelineBucket.vehicleId}
              embedded
              initialDateRange={{
                from: timelineBucket.startDate,
                to: timelineBucket.endDate,
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

    </>
  );

  // Week Reconciliation step 5 (WRA-01): same data, gates and actions, laid out as
  // sections. No inner stepper, no coach card, no second "Settlement preview".
  if (deskSections) {
    // Part J screen 11: the last Finalize was refused (F-05) and nothing locked.
    const sealRefusal = periodLocked ? null : parseSealRefusal(period.fuelSealError);
    const refusedDrivers = (sealRefusal?.driverIds || []).map((id) => {
      const d = drivers.find((x) => x.id === id || x.driverId === id);
      const full = d?.name || [d?.firstName, d?.lastName].filter(Boolean).join(' ') || 'A driver';
      return { full, first: d?.firstName || full.split(/\s+/)[0] };
    });
    // Part J screen 10: every blocker the lock check returns, in plain words.
    const finalizeRows =
      periodLocked || serverBlockers == null
        ? null
        : stillOpenRows(serverBlockers, {
            checks: weekChecks,
            plateOf: (id) => plateByVehicleId[id] || id,
          });
    const checkCount =
      exceptionBlockers.length +
      unapprovedFuelTxBlockers.length +
      (weekChecks ? weekChecks.possibleFills.filter((p) => !p.closed).length : 0);
    const waitingCount = weekChecks?.awaiting.length ?? 0;
    // Owner 15 Nov 2026: one part at a time (FuelDeskSlides). Status of each part:
    const flaggedCarsLeft = qualityRows.filter(
      (r) =>
        !dqReviewedVehicleIds.has(r.id) &&
        (r.healthStatus === 'Amber' || r.healthStatus === 'Red' || r.odometerIncomplete),
    ).length;
    const chainAckLeft = needsOdometerChainAck && !odometerChainReviewed;
    const slideStatus = {
      checks:
        checkCount > 0
          ? { text: `${checkCount} to fix`, tone: 'fix' as const }
          : waitingCount > 0
            ? { text: `${waitingCount} waiting`, tone: 'review' as const }
            : flaggedCarsLeft > 0 || chainAckLeft
            ? { text: 'Review', tone: 'review' as const }
            : { text: 'Done', tone: 'done' as const },
      disputes:
        openDisputes.length > 0
          ? { text: `${openDisputes.length} open`, tone: 'fix' as const }
          : { text: 'Nothing open', tone: 'done' as const },
      policy: { text: 'Check', tone: 'info' as const },
      // Review only when an accept is really needed (unexplained fuel), else this part is done.
      distance: stopToStopBlocking
        ? { text: 'To fix', tone: 'fix' as const }
        : leakageStepHero.showDispositionForm && !leakageReviewed
          ? { text: 'Review', tone: 'review' as const }
          : { text: 'Done', tone: 'done' as const },
      finalize: periodLocked
        ? { text: 'Locked', tone: 'done' as const }
        : sealRefusal
          ? { text: 'Not locked', tone: 'fix' as const }
          : finalizeBlockedReason
          ? { text: 'Not ready', tone: 'locked' as const }
          : { text: 'Ready', tone: 'done' as const },
    };
    const wrapFuelChecks = (children: React.ReactNode) =>
      serverPeriodId ? (
        <FuelChecksSection
          periodId={serverPeriodId}
          weekStart={period.startDate}
          locked={periodLocked}
          cars={checksCars}
          otherFills={{
            count: Math.max(0, weekFillCount - (weekChecks?.awaiting.length ?? 0)),
            total: strip.totalSpend,
          }}
          reloadKey={checksReloadKey}
          fuelCards={fuelCards}
          actorId={user?.id}
          onUploadCardStatement={onUploadCardStatement}
          onChanged={() => {
            void prepareWeek();
            onRefresh();
          }}
          onChecksLoaded={setWeekChecks}
        >
          {children}
        </FuelChecksSection>
      ) : (
        <div className="space-y-4">{children}</div>
      );
    const slideParts: FuelSlidePart[] = [
      {
        id: 'checks',
        title: 'Fuel checks',
        short: 'Fuel checks',
        description: 'Fills that need a look before the week can lock.',
        status: slideStatus.checks,
        testId: 'recon-fuel-section-checks',
        content: (
          wrapFuelChecks(
            <>
            <FuelUnapprovedTxBlockersPanel blockers={unapprovedFuelTxBlockers} onOpenReviewQueue={onOpenReviewQueue} />
            <FuelExceptionBlockersPanel
              blockers={exceptionBlockers}
              plateByVehicleId={plateByVehicleId}
              busyId={exceptionBusyId}
              onAcceptException={onAcceptFuelException ? handleAcceptException : async () => undefined}
              onEditFill={
                onEditFuelEntry
                  ? (b) => onEditFuelEntry(b.id)
                  : onOpenTransactionLogs
                    ? openExceptionInLogs
                    : undefined
              }
            />
            <FuelDataQualityStep
              rows={qualityRows}
              breakdownRows={breakdownRows}
              periodLocked={periodLocked}
              showBreakdown={showCostBreakdown}
              onToggleBreakdown={() => setShowCostBreakdown((v) => !v)}
              onAddAdjustment={onAddAdjustment}
              needsOdometerChainAck={needsOdometerChainAck}
              odometerChainReviewed={odometerChainReviewed}
              odometerChainNote={odometerChainNoteDraft}
              onOdometerChainNoteChange={setOdometerChainNoteDraft}
              onAckOdometerChain={() => void handleAckOdometerChain()}
              reviewedVehicleIds={dqReviewedVehicleIds}
              onMarkReviewed={(id) => void handleMarkDataQualityVehicle(id)}
              weekFuelEntries={weekFuelEntries}
              weekStartYmd={period.startDate}
              weekEndYmd={period.endDate}
              dispositions={dispositions}
            />
            </>,
          )
        ),
      },
      {
        id: 'disputes',
        title: 'Disputes and adjustments',
        short: 'Disputes',
        description: 'Driver disputes and distance adjustments for this week.',
        status: slideStatus.disputes,
        testId: 'recon-fuel-section-disputes',
        content:
          openDisputes.length > 0 ? (
            <FuelDisputesStep
              openDisputes={openDisputes}
              periodLocked={periodLocked}
              onResolveDispute={onResolveDispute}
              onAddAdjustment={onAddAdjustment}
              plateOf={(id) => plateByVehicleId[id] || 'Car'}
            />
          ) : (
            <FuelDisputesEmpty periodLocked={periodLocked} onAddAdjustment={onAddAdjustment} />
          ),
      },
      {
        id: 'policy',
        title: 'Fuel policy',
        short: 'Fuel policy',
        description: 'Who pays for each kind of driving.',
        status: slideStatus.policy,
        testId: 'recon-fuel-section-policy',
        content: <FuelPolicyBars policyRows={policyRows} />,
      },
      {
        id: 'distance',
        title: 'Distance and who pays',
        short: 'Distance and who pays',
        description: 'How the car was driven this week, and how the fuel cost is split.',
        status: slideStatus.distance,
        testId: 'recon-fuel-section-distance',
        content: ({ goTo }) => {
          const reviewNeeded = Boolean(leakageStepHero.showDispositionForm && !leakageReviewed);
          const driverTotal = whoPaysWeeks.reduce(
            (sum, w) => sum + w.cars.reduce((s, car) => s + (Number(car.driver) || 0), 0),
            0,
          );
          return (
            <FuelDistanceTabs
              whoPaysSub={whoPaysWeeks.length ? `Driver pays ${formatFuelMoney(driverTotal, 2)}` : 'No fuel'}
              checksSub={stopToStopBlocking ? 'To fix' : reviewNeeded ? 'Review' : 'All add up'}
              checksNeedAttention={stopToStopBlocking || reviewNeeded}
              whoPays={(openChecks) => (
                <FuelWhoPaysSection
                  weeks={whoPaysWeeks}
                  review={periodLocked ? null : { needed: reviewNeeded, onMarkReviewed: openChecks }}
                  chainReview={
                    periodLocked
                      ? null
                      : {
                          needed: needsOdometerChainAck && !odometerChainReviewed,
                          onMarkReadingsReviewed: () => goTo('checks'),
                        }
                  }
                  // Fill windows live on the Odometer checks tab.
                  stopToStopFor={() => null}
                />
              )}
              checks={
                <div ref={leakageReviewRef}>
                  {React.cloneElement(leakageStepNode, { section: 'checks' })}
                </div>
              }
              more={React.cloneElement(leakageStepNode, { section: 'more' })}
            />
          );
        },
      },
      {
        id: 'finalize',
        title: 'Finalize fuel',
        short: 'Finalize',
        description: "Lock this week's fuel so pay can be worked out.",
        status: slideStatus.finalize,
        testId: 'recon-fuel-section-finalize',
        content: ({ goTo }) => (
          <div className="space-y-5">
            {sealRefusal ? (
              <FuelSealRefusedBox
                title={sealRefusalTitle(
                  sealRefusal,
                  refusedDrivers.map((d) => d.first),
                )}
                driverLines={
                  sealRefusal.phase === 'statement'
                    ? refusedDrivers.map((d) => `${d.full}: the fuel statement was not written`)
                    : []
                }
                totals={{ fuelBought: strip.totalSpend, driverPays: strip.driver, companyKeeps: strip.company }}
                canRetry={!finalizeDisabled}
                retrying={finalizing}
                onTryAgain={() => void handleFinalizeClick()}
              />
            ) : null}
            {periodLocked ? null : finalizeRows ? (
              <FuelFinalizeStillOpen rows={finalizeRows} onGo={goTo} />
            ) : (
              <FuelStillOpenList
                items={openParts([
                  { id: 'checks' as const, title: 'Fuel checks', status: slideStatus.checks },
                  { id: 'disputes' as const, title: 'Disputes and adjustments', status: slideStatus.disputes },
                  { id: 'policy' as const, title: 'Fuel policy', status: slideStatus.policy },
                  { id: 'distance' as const, title: 'Distance and who pays', status: slideStatus.distance },
                  { id: 'finalize' as const, title: 'Finalize fuel', status: slideStatus.finalize },
                ])}
                onGo={goTo}
              />
            )}
            {finalizeStepNode}
            <FuelDeskFinalizeBar
              blockedReason={finalizeBlockedReason}
              finalizing={finalizing}
              locked={periodLocked}
              onFinalize={() => void handleFinalizeClick()}
              openCount={finalizeRows?.length ?? 0}
              refused={Boolean(sealRefusal)}
            />
          </div>
        ),
      },
    ];
    const refreshButton = (
      <button type="button" onClick={onRefresh} className={onPhone ? `${btn.secondary} w-full` : btn.secondary}>
        <RefreshCw className="h-4 w-4" aria-hidden />
        Refresh fuel
      </button>
    );
    return (
      <div className="rfu space-y-5" data-testid="recon-fuel-panel">
        {onPhone ? null : <div className="flex flex-wrap items-center justify-end gap-3">{refreshButton}</div>}
        {prepareState === 'preparing' ? (
          <p role="status" className="text-[15px] text-[#475569] dark:text-slate-400">
            Building this week&apos;s numbers…
          </p>
        ) : null}
        {prepareState === 'failed' ? (
          <div className="flex flex-col gap-3 rounded-2xl border border-[#fde68a] bg-[#fffbeb] p-4 text-[15px] text-[#78350f] sm:flex-row sm:items-center sm:justify-between dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            <p>{prepareError}</p>
            <button type="button" className={btn.secondary} onClick={handleRetryWeek}>
              Try again
            </button>
          </div>
        ) : null}
        <FuelPeriodWizardBodyGate
          loading={weekLoading}
          error={weekFailed}
          empty={weekIsEmpty}
          updating={false}
          onRetry={handleRetryWeek}
        >
          <FuelDeskSlides key={period.startDate} parts={slideParts} />
        </FuelPeriodWizardBodyGate>
        {onPhone ? refreshButton : null}
        {overlays}
        {summaryTarget ? createPortal(<FuelWeekMoneyStrip {...moneyStripProps} variant="rail" />, summaryTarget) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-28 md:pb-8">
      <div className="flex items-start justify-between gap-3">
        <FuelPeriodWizardHeader
          period={period}
          periodLocked={periodLocked}
          statusLabel={statusLabel}
          onBack={onBack}
        />
        <div className="shrink-0 pt-1">
          <FuelWizardOverflowMenu
            ref={overflowRef}
            periodLocked={periodLocked}
            onRefresh={onRefresh}
            onResetPeriod={onResetPeriod}
            stepNoteDraft={stepNoteDraft}
            onStepNoteChange={setStepNoteDraft}
            onStepNoteBlur={() =>
              persistStep(activeStepId, stepNoteDraft.trim() || undefined)
            }
          />
        </div>
      </div>

      <FuelPeriodWizardBodyGate
        loading={weekLoading}
        error={weekFailed}
        empty={weekIsEmpty}
        updating={false}
        onRetry={handleRetryWeek}
      >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1.65fr)_minmax(280px,1fr)] md:items-start md:gap-5">
        <div className="space-y-4">
          {/* Stitch B order: coach → money → steps → queue */}
          <FuelWizardStepHero
            title={stepHeroResolved.title}
            body={stepHeroResolved.body}
            actionLabel={stepHeroResolved.actionLabel}
            onAction={stepHeroResolved.onAction}
            actionDisabled={stepHeroResolved.actionDisabled}
            focusKey={activeStepId}
          />

          {prepareState === 'preparing' ? (
            <p className="text-sm text-slate-600">Building this week&apos;s numbers…</p>
          ) : null}
          {prepareState === 'failed' ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
              <p>{prepareError}</p>
              <button type="button" className={`${btn.secondary} mt-2`} onClick={handleRetryWeek}>
                Try again
              </button>
            </div>
          ) : null}

          <div className="md:hidden">
            <FuelWeekMoneyStrip {...moneyStripProps} variant="collapsed" />
          </div>

          <FuelPeriodStepper
            states={stepperStates}
            activeStepId={activeStepId}
            onSelect={selectStep}
            labels={FUEL_STEP_LABELS}
            icons={FUEL_STEP_ICONS}
          />

          <div className="sr-only" aria-live="assertive" aria-atomic="true">
            {gateLiveMessage}
          </div>

          <div className="space-y-3">
            {activeStepId === 'data-quality' && (
              <div className="space-y-4">
                <FuelUnapprovedTxBlockersPanel
                  blockers={unapprovedFuelTxBlockers}
                  onOpenReviewQueue={onOpenReviewQueue}
                />
                <FuelExceptionBlockersPanel
                  blockers={exceptionBlockers}
                  plateByVehicleId={plateByVehicleId}
                  busyId={exceptionBusyId}
                  onAcceptException={
                    onAcceptFuelException
                      ? handleAcceptException
                      : async () => undefined
                  }
                  onEditFill={
                    onEditFuelEntry
                      ? (b) => onEditFuelEntry(b.id)
                      : onOpenTransactionLogs
                        ? openExceptionInLogs
                        : undefined
                  }
                />
                <FuelDataQualityStep
                  rows={qualityRows}
                  breakdownRows={breakdownRows}
                  periodLocked={periodLocked}
                  showBreakdown={showCostBreakdown}
                  onToggleBreakdown={() => setShowCostBreakdown((v) => !v)}
                  onAddAdjustment={onAddAdjustment}
                  needsOdometerChainAck={needsOdometerChainAck}
                  odometerChainReviewed={odometerChainReviewed}
                  odometerChainNote={odometerChainNoteDraft}
                  onOdometerChainNoteChange={setOdometerChainNoteDraft}
                  onAckOdometerChain={() => void handleAckOdometerChain()}
                  reviewedVehicleIds={dqReviewedVehicleIds}
                  onMarkReviewed={(id) => void handleMarkDataQualityVehicle(id)}
                  weekFuelEntries={weekFuelEntries}
                  weekStartYmd={period.startDate}
                  weekEndYmd={period.endDate}
                  dispositions={dispositions}
                />
              </div>
            )}

            {activeStepId === 'adjustments-disputes' && (
              <FuelDisputesStep
                openDisputes={openDisputes}
                periodLocked={periodLocked}
                onResolveDispute={onResolveDispute}
                onAddAdjustment={onAddAdjustment}
              />
            )}

            {activeStepId === 'policy-check' && <FuelPolicyCheckStep policyRows={policyRows} />}

            {activeStepId === 'leakage-gap' && (
              leakageStepNode
            )}

            {activeStepId === 'settlement-preview' && (
              <FuelSettlementPreviewStep rows={settlementRows} onExport={exportSettlementCsv} />
            )}

            {activeStepId === 'finalize' && (
              finalizeStepNode
            )}
          </div>

          <p className="flex items-center justify-center gap-1.5 py-2 text-center text-xs text-slate-400 md:justify-start">
            <ShieldCheck className="h-4 w-4" aria-hidden />
            Reopening a locked week reverses the fuel charges posted for that week. It asks for a reason.
          </p>
        </div>

        <div className="hidden md:sticky md:top-4 md:block">
          <FuelWeekMoneyStrip {...moneyStripProps} variant="rail" />
        </div>
      </div>

      {overlays}

      <FuelPeriodWizardContinueFooter
        isLast={isLast}
        canContinue={canContinueStep}
        activeStepId={activeStepId}
        leakageReviewed={leakageReviewed}
        stopToStopBlocking={stopToStopBlocking}
        moneyNeedsAccept={leakageStepHero.moneyNeedsAccept}
        continueLabel={continueLabel}
        onContinue={handleContinue}
        onAddNote={() => overflowRef.current?.openNote()}
        onFinalize={() => void handleFinalizeClick()}
        finalizeDisabled={finalizeDisabled}
        finalizing={finalizing}
        finalizeBlockedReason={finalizeBlockedReason}
      />
      </FuelPeriodWizardBodyGate>
    </div>
  );
}

export function FuelPeriodWizard(props: FuelPeriodWizardProps) {
  return <FuelPeriodWizardInner {...props} />;
}
