import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, BarChart3, Check, ChevronDown, Loader2, Lock } from 'lucide-react';
import { RECON_STEP_LABELS, RECON_STEP_ORDER, serverStepForBlockerCode, type RunStepId } from '@roam/finance-core';
import { humanBlockerLabel } from '../../../utils/weekCloseBlockers';
import {
  completeRunStep,
  fetchRun,
  fetchWeekProjectionStatus,
  isReconUnavailable,
  ReconApiError,
  retryFailedProjection,
  type ReconRunPayload,
} from '../../../services/reconApi';
import { ReconSourcesStep } from './ReconSourcesStep';
import { completeTollsAfterSeal } from './completeTollsAfterSeal';
import { ReconAttributionStep } from './ReconAttributionStep';
import { ReconCodRemittanceBanner } from './ReconCodRemittanceBanner';
import { ReconTagAccountStep } from './ReconTagAccountStep';
import { ReconTripsEarningsStep } from './ReconTripsEarningsStep';
import { ReconSettlementStep } from './ReconSettlementStep';
import { ReconCloseStep } from './ReconCloseStep';
import { ReconStepBoundary } from './ReconStepBoundary';
import { PastWeeksReturnLink } from '../settlements/past-weeks/PastWeeksReturnLink';
import { ReconCalculatorBanner } from './ReconCalculatorBanner';
import { ReconPendingApprovalBanner } from './ReconPendingApprovalBanner';
import { approvalsForWeek, useReconApprovals } from './useReconApprovals';
import { formatWeekRange, formatWeekTitle } from './weekListFormat';
import { api } from '../../../services/api';
import {
  RECON_WEEK_CHANGED_EVENT,
  RECON_WEEK_SAVED_EVENT,
  clearReconWeekContext,
  getReconWeekContext,
  setReconWeekContext,
} from '../../../services/reconWeekContext';
import { WATCH_AFTER_SAVE_MS, WATCH_EVERY_MS, reconRunSaveWatchRefetchInterval } from './reconRunSaveWatch';
import { useAuth } from '../../auth/AuthContext';
import { hasAnyJwtRole } from '@roam/auth-client';
import { cn } from '../../ui/utils';
import { Skeleton } from '../../ui/skeleton';
import { ListSkeleton } from '../../ui/LoadingSkeletons';
import {
  btn,
  FailStrip,
  headingFont,
  IconCircle,
  jd,
  KeyRow,
  Panel,
  ProgressLine,
  SCard,
  SettlePopup,
  SideCard,
  StatusBox,
  StepTitle,
  TickRow,
} from './reconLook';
import { toast } from 'sonner';
import { useTollV2Desk } from './tolls-v2/useTollV2Desk';
import { TOLL_V2_WEEKS_KEY } from './tolls-v2/useTollV2Weeks';
import { resolveTollsStepVariant, TOLLS_STEP_QUESTION } from './tolls-v2/resolveTollsStep';
import { WaitingThisWeek } from '../../../plan/WaitingWork';
import { BarIcon, NotOnPhone, OnPhone, PageAlerts, PhoneActions, PhoneAlert, PhoneFixed, PhoneFooter, PhonePartsOff, PhoneTitle } from '../../phone/PhoneFrame';

const FuelManagementLazy = lazy(() =>
  import('../../../pages/FuelManagement').then((m) => ({ default: m.FuelManagement })),
);
const ReconTollsV2StepLazy = lazy(() =>
  import('./tolls-v2/ReconTollsV2Step').then((m) => ({ default: m.ReconTollsV2Step })),
);
const ReconTollsV2DeliveryCardLazy = lazy(() =>
  import('./tolls-v2/ReconTollsV2DeliveryCard').then((m) => ({ default: m.ReconTollsV2DeliveryCard })),
);

function stepFromQuery(): RunStepId {
  if (typeof window === 'undefined') return 'sources';
  const raw = new URLSearchParams(window.location.search).get('step');
  if (raw && (RECON_STEP_ORDER as readonly string[]).includes(raw)) return raw as RunStepId;
  return 'sources';
}

/** Steps with nothing to review when empty — auto-complete and skip past them. */
function isEmptyAutoSkip(run: ReconRunPayload, stepId: RunStepId): boolean {
  if (stepId === 'attribution') return (run.attribution?.rowCount ?? 0) === 0;
  return false;
}

function stepStatus(run: ReconRunPayload, stepId: RunStepId): string {
  return run.evaluation.steps.find((s) => s.id === stepId)?.status ?? 'locked';
}

/** The one question each step answers (Stitch headers). */
const STEP_QUESTION: Record<RunStepId, string> = {
  sources: 'Are all the files for this week in?',
  attribution: 'Which service line does each shared toll and fuel row belong to?',
  tolls: 'Does every toll match a trip, a refund or a dispute?',
  tag_account: 'Does the toll tag account balance for the week?',
  fuel: 'Is every fuel fill matched and priced?',
  trips_earnings: 'Do the trips and earnings match the platform statements?',
  settlement_preview: 'What does each driver get paid or owe?',
  close: 'Is the week ready to lock?',
};

type StepLockedBy = { kind: 'source' | 'step'; id: string; label: string };

function parseLockedBy(raw: unknown): StepLockedBy | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as { kind?: string; id?: string; label?: string };
  if (o.kind !== 'source' && o.kind !== 'step') return undefined;
  const label = String(o.label || '').trim();
  if (!label) return undefined;
  return { kind: o.kind, id: String(o.id || ''), label };
}

/** Plain status for the step rail — locked steps say what they are waiting on. */
function stepRailCaption(status: string, lockedBy: StepLockedBy | undefined): string {
  if (status === 'locked') {
    if (lockedBy?.label) return `Waiting on ${lockedBy.label}`;
    return 'Locked';
  }
  if (status === 'in_progress') return 'In progress';
  if (status === 'ready') return 'Ready';
  if (status === 'complete') return 'Complete';
  if (status === 'stale') return 'Stale — re-review';
  return status.replace(/_/g, ' ');
}

function AttributionRail({ run }: { run: ReconRunPayload }) {
  const u = run.attribution?.rowCount ?? 0;
  const amt = run.attribution?.amountMajor ?? 0;
  return (
    <div data-testid="recon-summary-split">
      <SideCard title="Service line split">
        <KeyRow label="Unattributed rows" value={u} tone={u > 0 ? 'warn' : undefined} />
        <KeyRow label="Unattributed amount" value={jd(amt)} />
        {u > 0 ? <p className="mt-2 text-[13px] text-[#64748b] dark:text-slate-400">Assign shared toll and fuel in the attribution step.</p> : null}
      </SideCard>
    </div>
  );
}

export function ReconRunPage({
  line,
  weekKey,
  onBack,
  onNavigate,
  onStepChange,
  onOpenRemittance,
  onSwitchToRideshare,
}: {
  line: 'rideshare' | 'rush_delivery';
  weekKey: string;
  onBack: () => void;
  onNavigate?: (
    page: string,
    opts?: { startYmd: string; endYmd?: string; driverId?: string },
  ) => void;
  onStepChange?: (step: RunStepId) => void;
  onOpenRemittance?: () => void;
  onSwitchToRideshare?: () => void;
}) {
  const { session } = useAuth();
  const canResumeCalculator = session?.user
    ? hasAnyJwtRole(session.user, ['fleet_admin', 'platform_owner', 'superadmin'])
    : false;
  const [activeStep, setActiveStep] = useState<RunStepId>(() => stepFromQuery());
  const queryClient = useQueryClient();
  const runQueryKey = useMemo(() => ['recon-run', line, weekKey] as const, [line, weekKey]);
  // Tolls: the new toll system is the only one (the old one is removed: docs/toll-old-system-removal-audit.md).
  const tollsStepVariant = resolveTollsStepVariant(line);
  const tollV2DeskQuery = useTollV2Desk(weekKey, true);
  const tollsSealed = tollV2DeskQuery.data?.sealed === true;
  const [advancing, setAdvancing] = useState(false);
  /** Right-column slot a step panel can fill with its own totals card (Stitch). */
  const [stepSummaryEl, setStepSummaryEl] = useState<HTMLDivElement | null>(null);
  const [stepSheetOpen, setStepSheetOpen] = useState(false);
  /** Phone: the week's numbers are a screen of their own, opened from the top bar. */
  const [numbersOpen, setNumbersOpen] = useState(false);
  useEffect(() => setNumbersOpen(false), [activeStep, weekKey]);
  const summaryRef = useRef<HTMLElement | null>(null);
  const approvals = useReconApprovals();
  const autoSkipKey = useRef<string | null>(null);
  const autoSkipInFlight = useRef(false);
  const deliveryTollsSealedKey = useRef<string | null>(null);
  const deliveryTollsFinishInFlight = useRef(false);

  /** WRA-54 / WRA-69: after a saved change, poll until the calculator's final publish. */
  const watchUntilRef = useRef(0);
  /** Run version after the save (X-Recon-Week-Version or cached run at save time). */
  const versionAtSaveRef = useRef<number | null>(null);
  const runQuery = useQuery({
    queryKey: runQueryKey,
    queryFn: () => fetchRun(line, weekKey),
    staleTime: 0,
    retry: false,
    refetchInterval: (query) =>
      reconRunSaveWatchRefetchInterval(query.state.data, {
        watchUntilMs: watchUntilRef.current,
        versionAtSave: versionAtSaveRef.current,
      }, Date.now()),
  });

  useEffect(() => {
    const onSaved = () => {
      const cached = queryClient.getQueryData<ReconRunPayload>(runQueryKey);
      const fromContext = getReconWeekContext()?.version;
      versionAtSaveRef.current =
        fromContext != null && Number.isFinite(fromContext)
          ? fromContext
          : (cached?.run?.version ?? null);
      watchUntilRef.current = Date.now() + WATCH_AFTER_SAVE_MS;
      // Restart the interval (it stopped when the last answer looked settled).
      window.setTimeout(() => void queryClient.refetchQueries({ queryKey: runQueryKey }), 1500);
    };
    window.addEventListener(RECON_WEEK_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(RECON_WEEK_SAVED_EVENT, onSaved);
  }, [queryClient, runQueryKey]);

  const statusQuery = useQuery({
    queryKey: ['recon-projection', line, weekKey],
    queryFn: () => fetchWeekProjectionStatus(line, weekKey),
    refetchInterval: (query) => {
      const status = query.state.data;
      if (status && (status.pendingDrivers > 0 || status.failedDrivers > 0)) return 5000;
      return false;
    },
  });

  const pendingDrivers = statusQuery.data?.pendingDrivers;
  const prevPending = useRef<number | null>(null);
  useEffect(() => {
    if (pendingDrivers == null) return;
    const prev = prevPending.current;
    prevPending.current = pendingDrivers;
    if (prev == null || prev === 0 || pendingDrivers !== 0) return;
    void queryClient.refetchQueries({ queryKey: runQueryKey });
    const timer = window.setTimeout(() => {
      void queryClient.refetchQueries({ queryKey: runQueryKey });
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [pendingDrivers, queryClient, runQueryKey]);

  const gateByStep = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of runQuery.data?.evaluation.steps ?? []) map.set(s.id, s.status);
    return map;
  }, [runQuery.data]);

  const lockedByStep = useMemo(() => {
    const map = new Map<string, StepLockedBy>();
    for (const s of runQuery.data?.evaluation.steps ?? []) {
      const lb = parseLockedBy(s.lockedBy);
      if (lb) map.set(s.id, lb);
    }
    return map;
  }, [runQuery.data]);

  // WRA-27: toll / fuel / settlement changes made on this page carry this week's version.
  const openRun = runQuery.data?.run;
  useEffect(() => {
    if (!openRun?.id) return;
    setReconWeekContext({ runId: openRun.id, version: Number(openRun.version), closed: openRun.state === 'closed' });
  }, [openRun?.id, openRun?.version, openRun?.state]);
  useEffect(() => {
    const id = openRun?.id;
    return () => clearReconWeekContext(id);
  }, [openRun?.id]);
  const [weekChanged, setWeekChanged] = useState<string | null>(null);
  useEffect(() => {
    const onChanged = (e: Event) => setWeekChanged(String((e as CustomEvent<{ code?: string }>).detail?.code || 'WEEK_CHANGED'));
    window.addEventListener(RECON_WEEK_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(RECON_WEEK_CHANGED_EVENT, onChanged);
  }, []);

  /** Apply mutation payload immediately, then refetch so gates/rails stay in sync. */
  const refreshRun = useCallback(
    async (payload?: ReconRunPayload) => {
      if (payload?.run && Array.isArray(payload.sources)) {
        queryClient.setQueryData(runQueryKey, payload);
      }
      await queryClient.invalidateQueries({ queryKey: ['recon-weeks'] });
      // A toll file just imported (step 1's toll upload / Uber re-import) changes the weeks list too.
      void queryClient.invalidateQueries({ queryKey: TOLL_V2_WEEKS_KEY });
      await queryClient.refetchQueries({ queryKey: runQueryKey });
    },
    [queryClient, runQueryKey],
  );

  const setStep = useCallback(
    (step: RunStepId) => {
      setActiveStep(step);
      onStepChange?.(step);
      if (typeof window === 'undefined') return;
      const qs = new URLSearchParams(window.location.search);
      qs.set('line', line);
      qs.set('week', weekKey);
      qs.set('step', step);
      const path = `/week-reconciliation?${qs.toString()}`;
      window.history.replaceState({ page: 'week-reconciliation', step }, '', path);
    },
    [line, weekKey, onStepChange],
  );

  // A closed week opened without a step lands on Close (badge + History).
  const openState = runQuery.data?.run.state;
  useEffect(() => {
    if (openState !== 'closed' || typeof window === 'undefined') return;
    if (new URLSearchParams(window.location.search).get('step')) return;
    setActiveStep('close');
  }, [openState, line, weekKey]);

  // Reset step when opening a different week/line.
  useEffect(() => {
    setActiveStep(stepFromQuery());
    autoSkipKey.current = null;
  }, [line, weekKey]);

  const evaluated = runQuery.data?.evaluation.steps;
  const nextStepId = useMemo(() => {
    const idx = RECON_STEP_ORDER.indexOf(activeStep);
    if (idx < 0 || idx >= RECON_STEP_ORDER.length - 1) return null;
    // Without Driver pay the week ends with the matching: nothing but hidden steps left means this is the last one.
    const rest = RECON_STEP_ORDER.slice(idx + 1);
    if (evaluated && rest.every((id) => evaluated.find((s) => s.id === id)?.hidden)) return null;
    return RECON_STEP_ORDER[idx + 1] ?? null;
  }, [activeStep, evaluated]);

  const activeGate = gateByStep.get(activeStep) ?? 'locked';
  // Backend keeps later steps locked until this step is explicitly completed.
  // Close week uses its own confirm flow — no generic Continue there.
  // Empty attribution auto-skips — don't show a Continue CTA on that blank screen.
  const hideContinueForEmptySkip =
    activeStep === 'attribution' && (runQuery.data?.attribution?.rowCount ?? 0) === 0;
  const canMarkComplete =
    activeStep !== 'close' &&
    !hideContinueForEmptySkip &&
    (activeGate === 'ready' || activeGate === 'stale');
  const canSkipToNext =
    activeStep !== 'close' &&
    !hideContinueForEmptySkip &&
    activeGate === 'complete' &&
    !!nextStepId;

  /** Complete current (if needed), then auto-complete empty skippable steps; land on first real work. */
  const completeThroughSkips = useCallback(
    async (fromStep: RunStepId, startRun: ReconRunPayload): Promise<ReconRunPayload> => {
      let payload = startRun;
      let cursor: RunStepId | null = fromStep;

      while (cursor && cursor !== 'close') {
        const status = stepStatus(payload, cursor);
        if (status === 'locked') break;

        if (status === 'ready' || status === 'stale') {
          payload = await completeRunStep(line, weekKey, cursor, {
            expectedVersion: payload.run.version,
          });
        } else if (status !== 'complete') {
          break;
        }

        const idx = RECON_STEP_ORDER.indexOf(cursor);
        const following = (RECON_STEP_ORDER[idx + 1] ?? null) as RunStepId | null;
        if (!following || following === 'close') break;
        if (!isEmptyAutoSkip(payload, following)) break;
        cursor = following;
      }

      return payload;
    },
    [line, weekKey],
  );

  /**
   * Land on the next openable step after `afterStep` (not from the top of the
   * rail — Upload inputs staying "in progress" must not yank you back to step 1).
   */
  const landAfterAdvance = useCallback(
    (payload: ReconRunPayload, fallback: RunStepId, afterStep?: RunStepId) => {
      const isOpenable = (id: RunStepId) => {
        const st = stepStatus(payload, id);
        return st === 'ready' || st === 'in_progress' || st === 'stale';
      };
      const startIdx = afterStep
        ? Math.max(0, RECON_STEP_ORDER.indexOf(afterStep) + 1)
        : 0;
      const forward = RECON_STEP_ORDER.slice(startIdx);
      const target =
        forward.find(isOpenable) ??
        (isOpenable(fallback) ? fallback : null) ??
        // Nothing ahead unlocked — stay on the step just finished when complete
        (afterStep && stepStatus(payload, afterStep) === 'complete' ? afterStep : fallback);
      setStep(target);
    },
    [setStep],
  );

  // Auto-skip empty Assign service lines so the user never sits on a blank step.
  useEffect(() => {
    const run = runQuery.data;
    if (!run || autoSkipInFlight.current) return;
    if (activeStep !== 'attribution') return;
    if ((run.attribution?.rowCount ?? 0) > 0) return;

    const status = stepStatus(run, 'attribution');
    if (status === 'locked' || status === 'in_progress') return;

    const key = `${line}:${weekKey}:attribution:0`;
    if (autoSkipKey.current === key || autoSkipInFlight.current) return;
    autoSkipInFlight.current = true;

    let cancelled = false;
    (async () => {
      setAdvancing(true);
      try {
        const payload = await completeThroughSkips('attribution', run);
        if (cancelled) return;
        await refreshRun(payload);
        if (cancelled) return;
        autoSkipKey.current = key;
        landAfterAdvance(payload, 'tolls', 'attribution');
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof ReconApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Could not skip empty step';
        toast.error(msg);
      } finally {
        autoSkipInFlight.current = false;
        // Always clear: refreshRun above changes runQuery.data, which re-runs this effect and
        // marks this pass cancelled — skipping the reset left Continue spinning for ever.
        setAdvancing(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeStep, completeThroughSkips, landAfterAdvance, line, refreshRun, runQuery.data, weekKey]);

  const continueLabelStep = useMemo(() => {
    if (!nextStepId || !runQuery.data) return null;
    // Preview the first non-empty destination for the button label.
    if (isEmptyAutoSkip(runQuery.data, nextStepId)) {
      const idx = RECON_STEP_ORDER.indexOf(nextStepId);
      return RECON_STEP_ORDER[idx + 1] ?? nextStepId;
    }
    return nextStepId;
  }, [nextStepId, runQuery.data]);

  /** Fuel Finalize (step 5) → complete the Fuel step once the server sees the locked week. */
  const handleFuelFinalized = useCallback(async () => {
    setAdvancing(true);
    try {
      // Locking queues a recheck of the week; until it runs the server still holds the "fuel not locked"
      // check saved before the lock and refuses the step. Wait for the recheck, then finish.
      let waitingToast: string | number | undefined;
      let payload: ReconRunPayload;
      try {
        payload = await completeTollsAfterSeal({
          stepId: 'fuel',
          fetchRun: () => fetchRun(line, weekKey),
          completeTolls: (expectedVersion) => completeRunStep(line, weekKey, 'fuel', { expectedVersion }),
          onWaiting: () => {
            waitingToast = toast.loading('Checking the locked week…', {
              description: 'Roam is rechecking the week with the locked fuel. This takes a moment.',
            });
          },
        });
      } finally {
        if (waitingToast !== undefined) toast.dismiss(waitingToast);
      }
      // The helper hands back the week as it is when the step cannot be finished (e.g. it is locked).
      if (stepStatus(payload, 'fuel') !== 'complete') {
        await refreshRun(payload);
        throw new Error('The Fuel step is not open to finish yet');
      }
      await refreshRun(payload);
      landAfterAdvance(payload, nextStepId ?? 'trips_earnings', 'fuel');
      toast.success('Fuel finalized', { description: 'Moved you to the next open week step.' });
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Could not complete the Fuel step';
      // After the recheck, a refusal means a real fuel problem is still open on the week.
      const msg = /actionable/i.test(raw) ? 'A fuel problem is still open on this week' : raw;
      toast.error('Fuel is locked, but the step did not complete', { description: `${msg}. Use Continue below.` });
    } finally {
      setAdvancing(false);
    }
  }, [landAfterAdvance, line, nextStepId, refreshRun, weekKey]);

  /** Tolls embed Finish → mark run step complete and open next ready left-rail step. */
  const handleTollsPeriodFinished = useCallback(async () => {
    setAdvancing(true);
    try {
      // Sealing queues a recheck of every driver week; until it runs the server still sees the toll problems
      // saved before the seal and refuses the step. Wait for the recheck, then finish (fresh read each try).
      let waitingToast: string | number | undefined;
      let payload: ReconRunPayload;
      try {
        payload = await completeTollsAfterSeal({
          fetchRun: () => fetchRun(line, weekKey),
          completeTolls: (expectedVersion) => completeRunStep(line, weekKey, 'tolls', { expectedVersion }),
          onWaiting: () => {
            waitingToast = toast.loading('Checking the sealed week…', {
              description: 'Roam is rechecking every driver with the sealed tolls. This takes a moment.',
            });
          },
        });
      } finally {
        if (waitingToast !== undefined) toast.dismiss(waitingToast);
      }
      if (stepStatus(payload, 'tolls') !== 'complete' && stepStatus(payload, 'tolls') !== 'locked') {
        payload = await completeThroughSkips('tolls', payload);
      } else if (nextStepId && isEmptyAutoSkip(payload, nextStepId)) {
        payload = await completeThroughSkips(nextStepId, payload);
      }
      await refreshRun(payload);
      landAfterAdvance(payload, nextStepId ?? 'tag_account', 'tolls');
      toast.success('Tolls complete', {
        description: 'Moved you to the next open week step.',
      });
    } catch (err) {
      const raw =
        err instanceof ReconApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Could not open the next week step';
      // After the recheck, a refusal means a real toll problem is still open on the week.
      const msg = /actionable/i.test(raw)
        ? 'Tolls are sealed, but a toll problem is still open on this week. Check the Tolls step for rows that need a fix.'
        : raw;
      toast.error(msg);
      throw err instanceof Error ? err : new Error(msg);
    } finally {
      setAdvancing(false);
    }
  }, [
    completeThroughSkips,
    landAfterAdvance,
    line,
    nextStepId,
    refreshRun,
    weekKey,
  ]);

  // Toll v2: once the company week's tolls are sealed, complete step 3 (both lines; one try per page load).
  // One path only: the seal button doesn't complete the step itself, so a refused or dropped completion
  // (P3-R4 check: 409 right after the seal) is retried the next time the week is opened.
  useEffect(() => {
    const run = runQuery.data;
    if (!run) return;
    if (!tollV2DeskQuery.data?.sealed) return;
    const tollsSt = stepStatus(run, 'tolls');
    if (tollsSt === 'complete' || tollsSt === 'locked') return;

    const key = `${line}:${weekKey}:tolls:sealed`;
    if (deliveryTollsSealedKey.current === key || deliveryTollsFinishInFlight.current) return;
    // The try is recorded before it starts: the call itself refreshes the run, which re-runs this effect,
    // and a failed completion must not toast again on every later refresh.
    deliveryTollsSealedKey.current = key;
    deliveryTollsFinishInFlight.current = true;

    void (async () => {
      try {
        await handleTollsPeriodFinished();
      } catch {
        // handleTollsPeriodFinished already toasts; the next page load tries again
      } finally {
        deliveryTollsFinishInFlight.current = false;
      }
    })();
  }, [
    handleTollsPeriodFinished,
    line,
    runQuery.data,
    tollV2DeskQuery.data?.sealed,
    weekKey,
  ]);

  const lineLabelText = line === 'rideshare' ? 'Rideshare' : 'Delivery';
  const eyebrow = `${formatWeekTitle(weekKey)} · ${lineLabelText} · ${formatWeekRange(weekKey)}`;

  /** Desktop "Week steps" rail and the phone step picker share these rows. */
  const railRows = (
    steps: readonly RunStepId[],
    stepState: (id: RunStepId) => { status: string; caption: string } | null,
    onPick?: (id: RunStepId) => void,
    forPhone = false,
  ) =>
    steps.map((stepId, i) => {
      const st = stepState(stepId);
      const status = st?.status ?? 'locked';
      const active = stepId === activeStep;
      return (
        <button
          key={stepId}
          type="button"
          onClick={() => onPick?.(stepId)}
          disabled={!onPick}
          data-testid={forPhone ? `recon-step-phone-${stepId}` : `recon-step-${stepId}`}
          aria-current={active ? 'step' : undefined}
          className={cn(
            'flex min-h-[56px] w-full items-center gap-3 rounded-2xl px-3 py-2 text-left transition',
            active
              ? 'bg-[#eef0fd] ring-1 ring-[#c7d2fe] dark:bg-indigo-950/50 dark:ring-indigo-900'
              : 'hover:bg-[#f5f6fe] dark:hover:bg-slate-800',
          )}
        >
          <span
            className={cn(
              'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-bold',
              status === 'complete'
                ? 'bg-[#e0e7ff] text-[#4f46e5] dark:bg-indigo-950 dark:text-indigo-300'
                : active
                  ? 'bg-gradient-to-br from-[#4f46e5] to-[#0ea5e9] text-white'
                  : 'border border-[#e2e8f0] bg-white text-[#475569] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
            )}
          >
            {status === 'complete' ? <Check className="h-4 w-4" aria-hidden /> : i + 1}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className={cn('truncate text-[15px]', active ? 'font-semibold text-[#4338ca] dark:text-indigo-300' : 'text-[#0b1026] dark:text-slate-100')}>
              {i + 1}. {RECON_STEP_LABELS[stepId]}
            </span>
            {st ? (
              <span
                className={cn(
                  'truncate text-[13px]',
                  status === 'complete'
                    ? 'font-medium text-[#059669]'
                    : status === 'locked'
                      ? 'text-[#64748b]'
                      : 'font-semibold text-[#4f46e5] dark:text-indigo-300',
                )}
              >
                {st.caption}
              </span>
            ) : (
              <Skeleton className="mt-1 h-3 w-20" />
            )}
          </span>
          {status === 'locked' && !active && st ? <Lock className="h-4 w-4 shrink-0 text-[#94a3b8]" aria-hidden /> : null}
        </button>
      );
    });

  /** The phone header and the desktop rail each have one; the phone copy gets its own test id. */
  const backButtonFor = (testId: string) => (
    <button type="button" onClick={onBack} className={cn(btn.secondary, 'w-fit')} data-testid={testId}>
      <ArrowLeft className="h-4 w-4" aria-hidden /> All weeks
    </button>
  );
  const backButton = (
    <>
      {/* Phone: Back is in the top bar, beside the week. */}
      <PhoneTitle title={formatWeekTitle(weekKey)} onBack={onBack} level={1} />
      <NotOnPhone>{backButtonFor('recon-all-weeks')}</NotOnPhone>
    </>
  );

  const telematicsTileFor = (testId: string) => (
    <div
      className="rounded-[20px] border border-dashed border-[#cbd5e1] px-5 py-4 text-[#475569] dark:border-slate-700 dark:text-slate-400"
      aria-disabled="true"
      data-testid={testId}
    >
      <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-200">Telematics</p>
      <p className="text-[13px]">Coming soon</p>
    </div>
  );
  const telematicsTile = telematicsTileFor('recon-telematics-tile');

  if (runQuery.isLoading) {
    // First load: keep the back button, step rail and header; only the step body and summary wait.
    return (
      <div className="space-y-4" data-testid="recon-week-desk-loading" aria-busy="true">
        <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)_300px]">
          <nav className="space-y-4" aria-label="Steps">
            <PastWeeksReturnLink onReturn={() => onNavigate?.('driver-settlements')} />
            {backButton}
            <SCard className="hidden !p-4 lg:block">
              <div className="flex items-center justify-between px-2 pb-2">
                <span className="text-[17px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
                  Week steps
                </span>
              </div>
              <div className="space-y-1">{railRows(RECON_STEP_ORDER, () => null)}</div>
            </SCard>
          </nav>
          <SCard className="min-w-0">
            <StepTitle eyebrow={eyebrow} title={RECON_STEP_LABELS[activeStep]} question={STEP_QUESTION[activeStep]} hideTitleOnPhone />
            <div className="mt-6 max-md:mt-0">
              <ListSkeleton rows={3} itemClassName="h-28 rounded-2xl" />
            </div>
          </SCard>
          <aside className="hidden space-y-4 lg:block">
            <SideCard title="Sources">
              <Skeleton className="h-3 w-40" />
              <Skeleton className="mt-3 h-2 w-full" />
            </SideCard>
          </aside>
        </div>
      </div>
    );
  }

  if (runQuery.data?.deskReady === false) {
    if (runQuery.data.calculatorPaused) {
      return (
        <div className="space-y-4">
          {backButton}
          <StatusBox
            tone="bad"
            title="Week calculator is paused by an admin."
            action={
              canResumeCalculator ? (
                <a href="/admin" className={btn.primary}>
                  Open Week calculator
                </a>
              ) : null
            }
          >
            {canResumeCalculator ? 'Resume it to fill this week in.' : 'Ask a product admin to resume it.'}
          </StatusBox>
        </div>
      );
    }
    return (
      <div className="space-y-4">
        {backButton}
        <div data-testid="recon-week-preparing">
          <SCard className="flex items-center gap-3">
            <Loader2 className="h-5 w-5 shrink-0 animate-spin text-[#4f46e5]" aria-hidden />
            <p className="text-[15px] text-[#475569] dark:text-slate-300">Preparing this week. The calculator will fill this in shortly.</p>
          </SCard>
        </div>
      </div>
    );
  }

  if (runQuery.isError && isReconUnavailable(runQuery.error)) {
    return (
      <div className="space-y-4">
        {backButton}
        <StatusBox tone="info" title="Reconciliation runs are not available on this environment yet." />
      </div>
    );
  }

  if (!runQuery.data) {
    return (
      <div className="space-y-4">
        {backButton}
        <FailStrip onRetry={() => void runQuery.refetch()}>Could not load this week.</FailStrip>
      </div>
    );
  }

  const run = runQuery.data;

  const advanceToNext = async () => {
    if (!nextStepId && !canMarkComplete) return;
    if (!canMarkComplete && !canSkipToNext) return;
    setAdvancing(true);
    // Decides from the given copy of the week, so a retry uses the fresh copy's gates.
    const advanceFrom = async (base: ReconRunPayload): Promise<ReconRunPayload> => {
      const st = stepStatus(base, activeStep);
      if (st === 'ready' || st === 'stale') return completeThroughSkips(activeStep, base);
      if (st !== 'complete') return base;
      // Already complete — still chain past empty following steps if needed.
      const following = nextStepId;
      if (following && isEmptyAutoSkip(base, following) && stepStatus(base, following) !== 'complete') {
        return completeThroughSkips(following, base);
      }
      return base;
    };
    try {
      let payload: ReconRunPayload;
      try {
        payload = await advanceFrom(run);
      } catch (err) {
        // The background recalculation (about 2 min after any change) moves the week's
        // version, so the page's copy is refused. Read the week fresh and try once more;
        // the server checks the step again against the current numbers.
        if (!(err instanceof ReconApiError && err.status === 409) || /closed/i.test(err.message)) throw err;
        payload = await advanceFrom(await fetchRun(line, weekKey));
      }
      await refreshRun(payload);
      landAfterAdvance(payload, nextStepId ?? activeStep, activeStep);
    } catch (err) {
      const msg =
        err instanceof ReconApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Could not continue to the next step';
      toast.error(msg);
    } finally {
      setAdvancing(false);
    }
  };

  // WRA-19: steps that do not apply to this line are not shown.
  const hiddenSteps = new Set(
    run.evaluation.steps.filter((s) => s.hidden).map((s) => s.id),
  );
  const visibleSteps = RECON_STEP_ORDER.filter((id) => !hiddenSteps.has(id));
  const activeIndex = visibleSteps.indexOf(activeStep);
  const previousStepId = activeIndex > 0 ? visibleSteps[activeIndex - 1] : null;
  // A closed week: the Close step always opens (badge, History, corrections); nothing waits on files.
  const weekClosed = run.run.state === 'closed';
  /** Closed rideshare week on step 8 = the Week result page (Stitch): no right column, no card, no footer. */
  const weekResultView = weekClosed && line === 'rideshare' && activeStep === 'close';
  const activeLocked = activeGate === 'locked' && activeStep !== 'sources' && !(weekClosed && activeStep === 'close');
  const activeLockedBy = lockedByStep.get(activeStep);
  const lineLabel = lineLabelText;
  const requiredSources = run.sources.filter((s) => s.requirement === 'required');
  const receivedRequired = requiredSources.filter(
    (s) => s.status === 'received' || s.status === 'attested_none' || s.status === 'waived',
  ).length;
  const sourcesPct = requiredSources.length ? (receivedRequired / requiredSources.length) * 100 : 0;

  const stepState = (stepId: RunStepId) => {
    const status = gateByStep.get(stepId) ?? 'locked';
    const tollsLocked = stepId === 'tolls' && tollsSealed && status !== 'locked';
    const caption = tollsLocked ? 'Tolls locked' : weekClosed ? 'Closed' : stepRailCaption(status, lockedByStep.get(stepId));
    return { status, caption };
  };
  const stepTitle = weekResultView ? 'Week result' : RECON_STEP_LABELS[activeStep];
  const stepQuestion =
    activeStep === 'fuel' && !weekResultView
      ? null
      : weekResultView
        ? `${formatWeekTitle(weekKey)} · ${lineLabel}`
        : activeStep === 'tolls'
          ? TOLLS_STEP_QUESTION
          : STEP_QUESTION[activeStep];

  return (
    <div className="space-y-4" data-testid="recon-week-desk">
      {/* Phone: back, the week, and one button that opens the step list. */}
      <div className="space-y-3 empty:hidden lg:hidden">
        <PastWeeksReturnLink onReturn={() => onNavigate?.('driver-settlements')} />
        <PhoneTitle title={formatWeekTitle(weekKey)} onBack={onBack} level={1} />
        {numbersOpen && !weekResultView ? <PhoneTitle title="All numbers" onBack={() => setNumbersOpen(false)} level={2} /> : null}
        {!weekResultView && !numbersOpen ? (
          <PhoneActions>
            <BarIcon label="See all numbers" icon={BarChart3} onClick={() => setNumbersOpen(true)} />
          </PhoneActions>
        ) : null}
        <NotOnPhone>{backButtonFor('recon-all-weeks-phone')}</NotOnPhone>
        <NotOnPhone><div>
          <p className="text-[24px] font-extrabold leading-8 text-[#0b1026] dark:text-slate-50" style={headingFont}>
            {formatWeekTitle(weekKey)}
          </p>
          <p className="text-[14px] text-[#475569] dark:text-slate-400">
            {lineLabel} · {formatWeekRange(weekKey)}
          </p>
          {!run.calculator?.paused ? <ReconCalculatorBanner calculator={run.calculator ?? null} /> : null}
        </div></NotOnPhone>
        <PhoneFixed>
        <button
          type="button"
          onClick={() => setStepSheetOpen(true)}
          data-testid="recon-step-picker"
          className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-[16px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-left text-[15px] font-semibold text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
        >
          <span className="truncate">
            Step {Math.max(1, activeIndex + 1)} of {visibleSteps.length} · {stepTitle}
          </span>
          <ChevronDown className="h-5 w-5 shrink-0 text-[#475569]" aria-hidden />
        </button>
        <OnPhone><p className="mt-1 text-[13px] text-[#475569]">{lineLabel} · {formatWeekRange(weekKey)}</p></OnPhone>
        </PhoneFixed>
      </div>

      <div className={cn('grid gap-6', weekResultView ? 'lg:grid-cols-[260px_minmax(0,1fr)]' : 'lg:grid-cols-[260px_minmax(0,1fr)_300px]')}>
        {/* Left: All weeks + Week steps (desktop) */}
        <nav className="hidden space-y-4 lg:block" aria-label="Steps">
          <PastWeeksReturnLink onReturn={() => onNavigate?.('driver-settlements')} />
          {backButton}
          <SCard className="!p-4">
            <div className="flex items-center justify-between gap-2 px-2 pb-2">
              <span className="text-[17px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
                Week steps
              </span>
              <span className="rounded-full bg-[#e0e7ff] px-2.5 py-0.5 text-[13px] font-semibold text-[#4338ca] dark:bg-indigo-950 dark:text-indigo-300">
                Step {Math.max(1, activeIndex + 1)} of {visibleSteps.length}
              </span>
            </div>
            <div className="space-y-1">{railRows(visibleSteps, stepState, setStep)}</div>
          </SCard>
          {telematicsTile}
        </nav>

        {/* Middle: the step */}
        <PhonePartsOff off={numbersOpen && !weekResultView}>
        <section className={cn('min-w-0', numbersOpen && !weekResultView && 'max-md:hidden', !weekResultView && !activeLocked && 'max-md:!rounded-none max-md:!border-0 max-md:!bg-transparent max-md:!p-0 max-md:!shadow-none', !weekResultView && 'max-md:p-4 rounded-[24px] border border-[#eef0f6] bg-white p-5 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] md:p-7 dark:border-slate-800 dark:bg-slate-900')}>
          {run.calculator?.paused ? <ReconCalculatorBanner calculator={run.calculator} /> : null}
          <div className="mb-5 empty:hidden max-md:hidden"><PageAlerts /></div>

          <div className="mb-5 max-md:empty:hidden">
            <ReconPendingApprovalBanner
              items={approvalsForWeek(approvals.items, line, weekKey)}
              me={approvals.me}
              canApprove={approvals.canApprove}
              onChanged={() => {
                approvals.refresh();
                void refreshRun();
              }}
            />
          </div>

          <header className={cn('mb-6 space-y-3', line !== 'rush_delivery' && 'max-md:hidden')}>
            <StepTitle
              eyebrow={<span className="hidden lg:inline">{eyebrow}</span>}
              title={stepTitle}
              hideTitleOnPhone
              question={stepQuestion}
              right={
                !run.calculator?.paused ? (
                  <ReconCalculatorBanner calculator={run.calculator ?? null} />
                ) : null
              }
            />
            {!weekResultView ? (
              <button
                type="button"
                onClick={() => summaryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                className="inline-flex min-h-[44px] items-center rounded-[14px] bg-[#eef0fd] px-4 text-[15px] font-semibold text-[#4338ca] max-md:hidden lg:hidden dark:bg-indigo-950/50 dark:text-indigo-300"
              >
                See all numbers
              </button>
            ) : null}
            {line === 'rush_delivery' ? <ReconCodRemittanceBanner onOpenRemittance={onOpenRemittance} /> : null}
            {statusQuery.data?.line ? (
              <PhoneAlert
                id="recon-statements"
                tone={statusQuery.data.failedDrivers > 0 ? 'warning' : undefined}
                count={statusQuery.data.failedDrivers > 0}
                title={statusQuery.data.line}
                actionLabel={statusQuery.data.failedDrivers > 0 ? 'Retry failed drivers' : undefined}
                onAction={
                  statusQuery.data.failedDrivers > 0
                    ? () => void retryFailedProjection(line, weekKey).then(() => statusQuery.refetch())
                    : undefined
                }
                wide={statusQuery.data.failedDrivers > 0 ? 'header' : 'bell'}
              />
            ) : null}
          </header>

          {weekChanged ? (
            <StatusBox
              tone="warn"
              className="mb-5"
              testId="recon-week-changed"
              role="alert"
              title={
                weekChanged === 'WEEK_CLOSED'
                  ? 'This week was closed — nothing was saved. Reload the week.'
                  : 'This week changed — nothing was saved. Reload the week to see the latest.'
              }
              action={
                <button
                  type="button"
                  className={cn(btn.primary, 'w-full sm:w-auto')}
                  onClick={async () => {
                    setWeekChanged(null);
                    // Take the server's version as it is now, not our own count.
                    clearReconWeekContext();
                    await refreshRun();
                  }}
                >
                  Reload week
                </button>
              }
            />
          ) : null}

          {weekClosed ? null : <WaitingThisWeek className="mb-5" inBar={activeStep !== 'close'} week={weekKey} onDone={() => void refreshRun()} />}
          {activeLocked ? (
            <LockedStepPanel
              lockedBy={activeLockedBy}
              weekClosed={weekClosed}
              items={weekClosed ? [] : lockedStepBlockers(run.closeCheck, activeStep)}
              onGoTo={(id) => setStep(id as RunStepId)}
            />
          ) : (
            <ReconStepBoundary key={activeStep} step={activeStep}>
              {activeStep === 'attribution' && (run.attribution?.rowCount ?? 0) === 0 ? (
                <div className="flex h-40 items-center justify-center gap-2 text-[15px] text-[#475569] dark:text-slate-300">
                  <Loader2 className="h-5 w-5 animate-spin text-[#4f46e5]" aria-hidden />
                  Nothing to assign — moving on…
                </div>
              ) : null}

              {activeStep === 'sources' ? (
                <ReconSourcesStep
                  run={run}
                  onRefresh={refreshRun}
                  continueAction={
                    continueLabelStep
                      ? {
                          label: `Continue to ${RECON_STEP_LABELS[continueLabelStep]}`,
                          enabled: canMarkComplete || canSkipToNext,
                          busy: advancing,
                          onContinue: () => void advanceToNext(),
                        }
                      : null
                  }
                />
              ) : null}

              {activeStep === 'attribution' && (run.attribution?.rowCount ?? 0) > 0 ? (
                <ReconAttributionStep run={run} onRefresh={refreshRun} />
              ) : null}

              {activeStep === 'tolls' ? (
                <>
                  <Suspense fallback={<ListSkeleton rows={3} itemClassName="h-24 rounded-2xl" />}>
                    {tollsStepVariant === 'delivery' ? (
                      <ReconTollsV2DeliveryCardLazy
                        weekKey={weekKey}
                        onGoToRideshare={() => onSwitchToRideshare?.()}
                      />
                    ) : (
                      <ReconTollsV2StepLazy
                        weekKey={weekKey}
                        summaryTarget={stepSummaryEl}
                        onGoToTagAccount={() => setStep('tag_account')}
                      />
                    )}
                  </Suspense>
                </>
              ) : null}

              {activeStep === 'fuel' ? (
                <Suspense fallback={<ListSkeleton rows={3} itemClassName="h-24 rounded-2xl" />}>
                  <FuelManagementLazy
                    embedded
                    hideReconLanding
                    defaultTab="reconciliation"
                    initialWeekStart={weekKey}
                    serviceLine={line}
                    deskSections
                    summaryTarget={stepSummaryEl}
                    onDeskFinalized={handleFuelFinalized}
                    onUploadCardStatement={() => setStep('sources')}
                  />
                </Suspense>
              ) : null}

              {activeStep === 'tag_account' ? <ReconTagAccountStep run={run} onRefresh={refreshRun} /> : null}
              {activeStep === 'trips_earnings' ? <ReconTripsEarningsStep run={run} onRefresh={refreshRun} /> : null}
              {activeStep === 'settlement_preview' ? <ReconSettlementStep run={run} onNavigate={onNavigate} /> : null}
              {activeStep === 'close' ? <ReconCloseStep run={run} onRefresh={refreshRun} onGoToStep={setStep} onNavigate={(page) => onNavigate?.(page)} /> : null}
            </ReconStepBoundary>
          )}

          {/* Footer: Previous / Continue (Upload inputs has its own Continue bar). */}
          {!weekResultView && !(activeStep === 'sources' && !activeLocked) ? (
            <PhoneFooter>
            <footer className="flex gap-3 md:mt-8 md:border-t md:border-[#e9ecf5] md:pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
              {previousStepId ? (
                <button
                  type="button"
                  onClick={() => setStep(previousStepId)}
                  aria-label={`Previous: ${RECON_STEP_LABELS[previousStepId]}`}
                  className={cn(btn.secondary, 'shrink-0 max-md:only:w-full max-md:!px-4 sm:w-auto')}
                >
                  Previous<span className="max-md:hidden">: {RECON_STEP_LABELS[previousStepId]}</span>
                </button>
              ) : (
                <span className="max-md:hidden" />
              )}
              {(canMarkComplete || canSkipToNext) && (continueLabelStep || !nextStepId) && (activeStep !== 'tolls' || canSkipToNext) && activeStep !== 'sources' && !activeLocked ? (
                <button
                  type="button"
                  onClick={() => void advanceToNext()}
                  disabled={advancing}
                  data-testid="recon-continue"
                  className={cn(btn.primary, 'w-full min-w-0 max-md:!px-3 sm:w-auto')}
                >
                  {advancing ? 'Working…' : continueLabelStep ? `Continue to ${RECON_STEP_LABELS[continueLabelStep]}` : 'Done'}
                  {advancing ? null : <ArrowRight className="h-4 w-4" aria-hidden />}
                </button>
              ) : null}
            </footer>
            </PhoneFooter>
          ) : null}
        </section>
        </PhonePartsOff>

        {/* Right: summary (below the step on phones) */}
        <aside ref={summaryRef} className={weekResultView ? 'hidden' : cn('scroll-mt-24 space-y-4', !numbersOpen && 'max-md:hidden')}>
          <div data-testid="recon-summary-sources">
            <SideCard title="Sources">
              <ProgressLine
                label={`${receivedRequired} / ${requiredSources.length || '—'} required received`}
                pct={sourcesPct}
                tone={receivedRequired === requiredSources.length ? 'good' : 'warn'}
              />
            </SideCard>
          </div>
          <AttributionRail run={run} />
          <div ref={setStepSummaryEl} className="space-y-4" />
          <div className="max-md:hidden lg:hidden">{telematicsTileFor('recon-telematics-tile-phone')}</div>
        </aside>
      </div>

      <SettlePopup open={stepSheetOpen} onOpenChange={setStepSheetOpen} title="Week steps">
        <div className="space-y-1">
          {railRows(
            visibleSteps,
            stepState,
            (id) => {
              setStepSheetOpen(false);
              setStep(id);
            },
            true,
          )}
        </div>
      </SettlePopup>
    </div>
  );
}

/** WRA-24: a locked step opens read-only and says what it is waiting on. */
/**
 * Done-tests 2 / 16 (WRA-24): a locked step still shows, read-only, the saved problems it
 * will have to clear. Close lists every blocking item (same as its Close box).
 */
export function lockedStepBlockers(
  closeCheck: ReconRunPayload['closeCheck'] | undefined,
  stepId: RunStepId,
): Array<{ code: string; message: string | null }> {
  if (!closeCheck || closeCheck.status !== 'ok') return [];
  return closeCheck.blockers
    .filter((b) => String(b.severity || 'block') !== 'warn')
    .filter((b) => stepId === 'close' || serverStepForBlockerCode(String(b.code || '')) === stepId)
    .map((b) => ({ code: String(b.code), message: b.message ?? null }));
}

function LockedStepPanel({
  lockedBy,
  weekClosed = false,
  items,
  onGoTo,
}: {
  lockedBy: StepLockedBy | undefined;
  weekClosed?: boolean;
  items: Array<{ code: string; message: string | null }>;
  onGoTo: (stepId: string) => void;
}) {
  if (weekClosed) {
    return (
      <Panel className="flex flex-col items-start gap-4 p-5 max-md:!bg-transparent max-md:!p-0 md:p-6">
        <div data-testid="recon-locked-step" className="flex w-full flex-col items-start gap-4">
          <IconCircle tone="indigo">
            <Lock className="h-5 w-5" aria-hidden />
          </IconCircle>
          <div>
            <p className="text-[18px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
              This week is closed
            </p>
            <p className="mt-1 text-[15px] text-[#475569] dark:text-slate-300">
              Nothing changes here any more. The Close step shows who closed it and any corrections.
            </p>
          </div>
          <button type="button" onClick={() => onGoTo('close')} className={cn(btn.primary, 'w-full sm:w-auto')}>
            Go to Close week
          </button>
        </div>
      </Panel>
    );
  }
  const waitingOnSource = !lockedBy || lockedBy.kind === 'source';
  // The same problem for several drivers reads once, with a count.
  const grouped = new Map<string, number>();
  for (const b of items) {
    const label = humanBlockerLabel({ code: b.code, message: b.message ?? '' });
    grouped.set(label, (grouped.get(label) ?? 0) + 1);
  }
  return (
    <Panel className="p-5 max-md:!bg-transparent max-md:!p-0 md:p-6">
      <div data-testid="recon-locked-step" className="flex flex-col items-start gap-4">
        <IconCircle tone="indigo">
          <Lock className="h-5 w-5" aria-hidden />
        </IconCircle>
        <div>
          <p className="text-[18px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
            {lockedBy?.label ? `Waiting on ${lockedBy.label}` : 'This step is not open yet'}
          </p>
          <p className="mt-1 text-[15px] text-[#475569] dark:text-slate-300">
            {waitingOnSource
              ? 'This step opens once its files are in. Upload them, or mark them as no activity.'
              : 'Finish the earlier step first.'}
          </p>
        </div>
        {items.length > 0 ? (
          <div className="w-full rounded-2xl bg-white p-4 dark:bg-slate-900" data-testid="recon-locked-blockers">
            <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Still to fix here ({items.length})</p>
            <ul className="mt-1">
              {[...grouped].map(([label, n]) => (
                <TickRow key={label} tone="bad">
                  {n > 1 ? `${label} (${n})` : label}
                </TickRow>
              ))}
            </ul>
          </div>
        ) : null}
        <button type="button" onClick={() => onGoTo(waitingOnSource ? 'sources' : lockedBy!.id)} className={cn(btn.primary, 'w-full sm:w-auto')}>
          {waitingOnSource ? 'Go to Upload inputs' : `Go to ${lockedBy!.label}`}
        </button>
      </div>
    </Panel>
  );
}
