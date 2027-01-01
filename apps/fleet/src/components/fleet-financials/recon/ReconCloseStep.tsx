/**
 * Step 8 Close (Stitch screens 10 + 11). Reads only the saved desk (WRA-07):
 * the calculator's close check, sources and corrections. No live week preview.
 *  - Open week: Fix before closing (Go to step), evidence, Close week → approval dialog.
 *  - Closed week: Closed badge, Corrections (Sign correction), Reopen → approval dialog,
 *    History, and the three outputs.
 * Close, Reopen and Sign use the existing week-close actions; the dialog chooses
 * between Send for approval and Approve it myself (reason required, logged self-approved).
 */
import React, { useMemo, useState } from 'react';
import { addDays, format, parseISO } from 'date-fns';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, CircleAlert, Loader2, Lock, Unlock } from 'lucide-react';
import { MONEY_EPS, RECON_STEP_LABELS, type CloseBlocker, type RunStepId } from '@roam/finance-core';
import { blockingCount, humanBlockerLabel, wizardStepForBlockerCode } from '../../../utils/weekCloseBlockers';
import {
  fetchWeekHistory,
  sendForApproval,
  type ReconRunPayload,
} from '../../../services/reconApi';
import { weekCloseApi, WeekCloseApiError } from '../../../services/weekCloseApi';
import { isCloseWeekEnded } from '../../../utils/closeWeekPicker';
import { useSettlementQueue } from '../../../hooks/useSettlementQueue';
import { resolvePayQueueOwed } from '../../../utils/driverSettlementsPayAmount';
import { toast } from 'sonner';
import { ReconApprovalDialog } from './ReconApprovalDialog';
import { approvalErrorMessage, assertWeekUnchanged, useReconApprovals } from './useReconApprovals';
import { formatWeekRange } from './weekListFormat';
import { ReconWeekResult } from './ReconWeekResult';
import { cn } from '../../ui/utils';
import { btn, Chip, headingFont, jd, Panel, SCard, StatusBox } from './reconLook';
import { usePhoneFrame } from '../../phone/PhoneFrame';
import { usePhoneSections } from '../../phone/PhoneSections';

const CLOSE_PARTS = [
  { id: 'close', label: 'Close week' },
  { id: 'evidence', label: 'Evidence' },
] as const;

const MONEY = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '—' : jd(n));

function collectOwedMajor(r: {
  amountOwed?: number | null;
  collectKind?: string | null;
  cashStillHeld?: number | null;
  settlementAmount?: number | null;
}): number {
  if (r.amountOwed != null && Number.isFinite(r.amountOwed)) return Math.max(0, Number(r.amountOwed));
  if (r.collectKind === 'cash_held') return Math.max(0, Number(r.cashStillHeld) || 0);
  return Math.max(0, Math.abs(Number(r.settlementAmount) || 0));
}

type CloseItem = Pick<CloseBlocker, 'code' | 'severity' | 'message'> & {
  driverId?: string | null;
  sourceId?: string | null;
  delta?: number | null;
};

export type ReconCorrection = {
  statementId: string;
  kind: string;
  driverId: string | null;
  closeReason: string | null;
  raisedAt: string | null;
  raisedAutomatically: boolean;
};

type DialogKind = 'close' | 'reopen' | 'sign_restatement' | null;

/** Driver work waiting in the week has its own list with its own buttons. */
const OWN_LIST = 'DRIVER_WORK_WAITING';

/** What Close shows and allows, from the saved desk only. Exported for tests. */
export function closeStepState(input: {
  closeCheck: ReconRunPayload['closeCheck'];
  runState: string;
  weekEnded: boolean;
  calculatorPaused: boolean;
}): {
  closed: boolean;
  waiting: boolean;
  failed: boolean;
  items: CloseItem[];
  blocking: number;
  canClose: boolean;
  why: string | null;
} {
  const closed = input.runState === 'closed';
  const cc = input.closeCheck;
  const waiting = !cc || cc.status === 'none';
  const failed = cc?.status === 'error';
  const items: CloseItem[] =
    cc?.status === 'ok'
      ? cc.blockers.map((b) => ({
          code: b.code,
          severity: b.severity === 'warn' ? 'warn' : 'block',
          message: b.message || b.code,
          driverId: b.driver_id,
          sourceId: b.source_id,
          delta: b.delta,
        }))
      : [];
  const blocking = failed ? 1 : blockingCount(items as CloseBlocker[]);
  let why: string | null = null;
  if (closed) why = 'This week is closed.';
  else if (!input.weekEnded) why = 'Close opens after the week ends.';
  else if (input.calculatorPaused) why = 'The calculator is paused. Close stays off until it is running again.';
  else if (waiting) why = 'Waiting for the calculator to check this week.';
  else if (failed) why = "Could not load this week's checks.";
  else if (blocking > 0) why = `Fix ${blocking} ${blocking === 1 ? 'item' : 'items'} first.`;
  return { closed, waiting, failed, items, blocking, canClose: why === null, why };
}

export function ReconCloseStep({
  run,
  onRefresh,
  onGoToStep,
  onNavigate,
}: {
  run: ReconRunPayload;
  onRefresh: () => void;
  onGoToStep?: (step: RunStepId) => void;
  onNavigate?: (page: string) => void;
}) {
  const weekKey = run.run.weekKey;
  const line = (run.run.serviceLine as 'rideshare' | 'rush_delivery') || 'rideshare';
  const version = Number(run.run.version);
  const weekEnded = isCloseWeekEnded(weekKey);
  const periodEnd = useMemo(() => format(addDays(parseISO(`${weekKey}T12:00:00`), 6), 'yyyy-MM-dd'), [weekKey]);
  const approvals = useReconApprovals();
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [riskAck, setRiskAck] = useState(false);
  const [signingId, setSigningId] = useState<string | null>(null);

  const state = closeStepState({
    closeCheck: run.closeCheck,
    runState: run.run.state,
    weekEnded,
    calculatorPaused: Boolean(run.calculator?.paused),
  });
  const corrections = ((run as { corrections?: ReconCorrection[] }).corrections ?? []) as ReconCorrection[];
  /** Closed rideshare week shows only the Week result (owner, 15 Nov 2026); delivery has no week statements yet. */
  const resultView = state.closed && line === 'rideshare';
  const onPhone = usePhoneFrame() !== null;
  const parts = usePhoneSections('Close week', CLOSE_PARTS);
  const onClosePart = resultView || parts.show('close');
  const [allOdd, setAllOdd] = useState(false);

  const queueParams = { weekFrom: weekKey, weekTo: periodEnd, minAmount: 0, pageSize: 200, groupBy: 'week' as const };
  const collectQuery = useSettlementQueue({ view: 'collect', ...queueParams });
  const payQuery = useSettlementQueue({ view: 'pay', ...queueParams });
  const drivers = useMemo(() => {
    type Row = { driverId: string; driverName?: string; amountOwed?: number | null; collectKind?: string | null; cashStillHeld?: number | null; settlementAmount?: number | null };
    const byId = new Map<string, { name: string; owed: number; fleet: number }>();
    for (const r of (collectQuery.data?.rows || []) as Row[]) {
      const id = String(r.driverId || '').trim();
      if (!id) continue;
      const cur = byId.get(id) || { name: String(r.driverName || id), owed: 0, fleet: 0 };
      cur.owed += collectOwedMajor(r);
      byId.set(id, cur);
    }
    for (const r of (payQuery.data?.rows || []) as Row[]) {
      const id = String(r.driverId || '').trim();
      if (!id) continue;
      const cur = byId.get(id) || { name: String(r.driverName || id), owed: 0, fleet: 0 };
      cur.fleet += resolvePayQueueOwed(r);
      byId.set(id, cur);
    }
    return byId;
  }, [collectQuery.data?.rows, payQuery.data?.rows]);
  // PAY-06: odd results to look at before closing. Warnings only; they never block the close.
  const oddQuery = useQuery({
    queryKey: ['week-close-odd-results', weekKey],
    queryFn: () => weekCloseApi.oddResults(weekKey),
    enabled: line === 'rideshare' && !state.closed,
    staleTime: 60_000,
    retry: false,
  });
  const oddResults = oddQuery.data ?? [];
  const fleetOwes = [...drivers.values()].reduce((n, d) => n + d.fleet, 0);
  const driversOwe = [...drivers.values()].reduce((n, d) => n + d.owed, 0);

  // Closed badge: the latest close in the week's own history.
  const historyQuery = useQuery({
    queryKey: ['recon-week-history', line, weekKey, version],
    queryFn: () => fetchWeekHistory(line, weekKey),
    enabled: state.closed,
    staleTime: 30_000,
    retry: false,
  });
  /** Done-test 8c: people who can neither prepare nor approve see no change buttons. */
  const canChange = approvals.canApprove || approvals.canPrepare;
  const closedRow = useMemo(
    () => [...(historyQuery.data ?? [])].reverse().find((i) => i.label === 'Closed the week' || i.label === 'Closed as old clean-up week'),
    [historyQuery.data],
  );
  /** Done-test 4k: a week closed by the old clean-up cannot be reopened (server: LEGACY_CLOSED). */
  const legacyClosed = closedRow?.label === 'Closed as old clean-up week';

  const sourceLabels = new Map((run.sources || []).map((s) => [s.id, s.label]));
  const isAttestedNone = (b: CloseItem) => String(b.code || '').toUpperCase() === 'SOURCE_ATTESTED_NONE';
  const blocks = state.items.filter((b) => String(b.severity || 'block') !== 'warn');
  const warnings = state.items.filter((b) => String(b.severity || 'block') === 'warn' && !isAttestedNone(b));
  const itemLabel = (b: CloseItem) => {
    if (!String(b.code || '').toUpperCase().startsWith('SOURCE_')) return humanBlockerLabel(b);
    const label = b.sourceId ? sourceLabels.get(b.sourceId) : null;
    const base = humanBlockerLabel(b);
    return label ? `${label}: ${base.charAt(0).toLowerCase()}${base.slice(1)}` : b.message || base;
  };
  const renderItem = (b: CloseItem, i: number) => {
    const step = wizardStepForBlockerCode(b.code);
    const who = b.driverId ? drivers.get(b.driverId)?.name : null;
    // Upload-input items count days, not money (30 Nov: 7 skipped days showed as "off by J$7.00").
    const codeUp = String(b.code || '').toUpperCase();
    const isSource = codeUp.startsWith('SOURCE_');
    const isCount = isSource || codeUp === 'STEP_STALE';
    const amount = isCount || b.delta == null || Math.abs(b.delta) <= MONEY_EPS ? null : MONEY(b.delta);
    const days = isSource && b.delta != null && b.delta > 0 ? Math.round(b.delta) : null;
    return (
      <li
        key={`${b.code}-${b.driverId ?? ''}-${b.sourceId ?? ''}-${i}`}
        className="flex flex-col gap-3 rounded-2xl border border-[#eef0f6] bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-700 dark:bg-slate-900"
      >
        <span className="min-w-0 text-[15px] leading-[22px] text-[#0b1026] dark:text-slate-100">
          {step ? <span className="font-semibold">{RECON_STEP_LABELS[step]}: </span> : null}
          {itemLabel(b)}
          {who ? ` — ${who}` : ''}
          {amount ? ` (off by ${amount})` : ''}
          {days ? ` (${days} day${days === 1 ? '' : 's'})` : ''}
        </span>
        {onGoToStep && step && step !== 'close' ? (
          <button type="button" onClick={() => onGoToStep(step)} className={cn(btn.secondary, 'w-full shrink-0 sm:w-auto')}>
            Go to {RECON_STEP_LABELS[step]}
          </button>
        ) : null}
      </li>
    );
  };

  const afterChange = async () => {
    approvals.refresh();
    await onRefresh();
  };

  const send = async (action: 'close' | 'reopen' | 'sign_restatement', reason: string) => {
    setBusy(true);
    try {
      await sendForApproval({
        line,
        weekKey,
        action,
        reason,
        expectedVersion: version,
        params: action === 'reopen' ? { acknowledgeSettlementRisk: riskAck } : {},
      });
      toast.success('Sent for approval');
      setDialog(null);
      await afterChange();
    } catch (e) {
      toast.error(approvalErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const selfClose = async (reason: string) => {
    setBusy(true);
    try {
      await assertWeekUnchanged(line, weekKey, version);
      const res = await weekCloseApi.close(weekKey, reason, {
        idempotencyKey: crypto.randomUUID(),
        skipPrepare: true,
        serviceLine: line,
        onProgress: setProgress,
      });
      if (res.closed) toast.success(`Week of ${formatWeekRange(weekKey)} closed — ${res.driversClosed} drivers signed`);
      else toast.error(`Could not close — ${res.driversBlocked} drivers still blocked`);
      setDialog(null);
      await afterChange();
    } catch (e) {
      toast.error(e instanceof WeekCloseApiError && e.code === 'CLOSE_IN_PROGRESS' ? 'Close is already running. Wait a moment.' : approvalErrorMessage(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const selfReopen = async (reason: string) => {
    setBusy(true);
    try {
      await assertWeekUnchanged(line, weekKey, version);
      const res = await weekCloseApi.reopen(weekKey, reason, riskAck, line);
      toast.success(`Week reopened — ${res.driversReopened} driver${res.driversReopened === 1 ? '' : 's'} unfrozen.`);
      setDialog(null);
      setRiskAck(false);
      await afterChange();
    } catch (e) {
      if (e instanceof WeekCloseApiError && e.code === 'SETTLEMENT_RISK') {
        toast.error('Money was already paid or collected this week. Tick the box to confirm, then try again.');
      } else {
        toast.error(approvalErrorMessage(e));
      }
    } finally {
      setBusy(false);
    }
  };

  /** Automatic (data) corrections: one signature, no reason, not self-approval (WRA-30). */
  const signDataCorrection = async (c: ReconCorrection) => {
    setSigningId(c.statementId);
    try {
      await assertWeekUnchanged(line, weekKey, version);
      await weekCloseApi.close(weekKey, 'Signed correction', { idempotencyKey: crypto.randomUUID(), skipPrepare: true, serviceLine: line });
      toast.success('Correction signed');
      await afterChange();
    } catch (e) {
      toast.error(approvalErrorMessage(e));
    } finally {
      setSigningId(null);
    }
  };

  const personCorrections = corrections.filter((c) => !c.raisedAutomatically);
  const dataCorrections = corrections.filter((c) => c.raisedAutomatically);

  const sourceChip = (status: string) =>
    status === 'received' ? (
      <Chip tone="emerald">Received</Chip>
    ) : status === 'attested_none' ? (
      <Chip tone="neutral">No activity</Chip>
    ) : status === 'waived' ? (
      <Chip tone="neutral">Waived</Chip>
    ) : (
      <Chip tone="amber">{status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, ' ')}</Chip>
    );

  return (
    <div className="space-y-6 max-md:flex max-md:flex-col max-md:gap-3 max-md:space-y-0" data-testid="recon-close-step">
      {resultView ? null : parts.strip}
      {state.closed ? (
        <Panel className="flex flex-col gap-3 border border-[#e2e8f0] p-4 max-md:flex-row max-md:items-center max-md:justify-between max-md:!rounded-[20px] max-md:!bg-white max-md:!p-3 max-md:shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] sm:flex-row sm:items-center sm:justify-between dark:border-slate-700">
          <div data-testid="recon-closed-badge" className="flex items-center gap-3 text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-[#475569] dark:bg-slate-900 dark:text-slate-300" aria-hidden>
              <Lock className="h-5 w-5" />
            </span>
            <span>
              Closed
              {closedRow ? (
                <> · {new Date(closedRow.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} by {closedRow.by}</>
              ) : null}
            </span>
          </div>
          {canChange && !legacyClosed ? (
            <button
              type="button"
              onClick={() => { setRiskAck(false); setDialog('reopen'); }}
              disabled={busy}
              data-testid="recon-reopen"
              className={cn(btn.danger, 'w-full max-md:!h-12 max-md:!w-auto max-md:shrink-0 max-md:!px-4 max-md:!text-[14px] sm:w-auto')}
            >
              <Unlock className="h-4 w-4" aria-hidden /> Reopen week
            </button>
          ) : null}
        </Panel>
      ) : null}

      {state.closed && corrections.length > 0 ? (
        <section className="space-y-3 rounded-[20px] border border-[#fde68a] bg-[#fffbeb] p-4 md:p-6 dark:border-amber-900 dark:bg-amber-950/30" data-testid="recon-corrections">
          <div>
            <p style={headingFont} className={cn('text-[18px] font-bold text-[#0b1026] dark:text-slate-50')}>Corrections waiting to be signed</p>
            <p className="mt-0.5 text-[14px] text-[#475569] dark:text-slate-300">The closed figures stay as they are until a correction is signed.</p>
          </div>
          <ul className="space-y-3">
            {dataCorrections.map((c) => (
              <li key={c.statementId} className="flex flex-col gap-3 rounded-2xl border border-[#eef0f6] bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-700 dark:bg-slate-900">
                <span className="text-[15px] leading-[22px] text-[#0b1026] dark:text-slate-100">
                  {c.kind} — raised automatically{c.raisedAt ? ` on ${new Date(c.raisedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}
                  {c.driverId && drivers.get(c.driverId) ? ` · ${drivers.get(c.driverId)!.name}` : ''}
                </span>
                {approvals.canApprove ? (
                  <button
                    type="button"
                    disabled={!!signingId}
                    onClick={() => void signDataCorrection(c)}
                    className={cn(btn.primary, 'w-full shrink-0 sm:w-auto')}
                  >
                    {signingId === c.statementId ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                    Sign correction
                  </button>
                ) : (
                  <span className="text-[13px] text-[#64748b]">An approver signs this.</span>
                )}
              </li>
            ))}
            {personCorrections.map((c) => (
              <li key={c.statementId} className="flex flex-col gap-3 rounded-2xl border border-[#eef0f6] bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-700 dark:bg-slate-900">
                <span className="text-[15px] leading-[22px] text-[#0b1026] dark:text-slate-100">
                  {c.kind}{c.closeReason ? ` — “${c.closeReason}”` : ''}
                  {c.driverId && drivers.get(c.driverId) ? ` · ${drivers.get(c.driverId)!.name}` : ''}
                </span>
                <button type="button" onClick={() => setDialog('sign_restatement')} className={cn(btn.primary, 'w-full shrink-0 sm:w-auto')}>
                  Sign correction
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!state.closed && onClosePart ? (
        <>
          {state.waiting ? (
            <p className="flex items-center gap-3 rounded-2xl border border-[#c7d2fe] bg-[#eef2ff] px-4 py-3 text-[15px] text-[#3730a3] dark:border-indigo-900 dark:bg-indigo-950/30 dark:text-indigo-200" data-testid="recon-close-waiting">
              <Loader2 className="h-5 w-5 shrink-0 animate-spin" aria-hidden /> Waiting for the calculator to check this week.
            </p>
          ) : null}
          {state.failed ? (
            <StatusBox tone="bad" title="Couldn't load this week's checks">
              Close stays off. Reload the week.
            </StatusBox>
          ) : null}
          {blocks.some((b) => b.code !== OWN_LIST) ? (
            <section className="space-y-3 rounded-[20px] border border-[#fecdd3] bg-[#fff1f2] p-4 md:p-5 dark:border-rose-900 dark:bg-rose-950/30" data-testid="recon-close-fix">
              <p className="flex items-center gap-2 text-[16px] font-semibold text-[#be123c] dark:text-rose-300">
                <CircleAlert className="h-5 w-5" aria-hidden /> Fix before closing
              </p>
              <ul className="space-y-3">{blocks.filter((b) => b.code !== OWN_LIST).map(renderItem)}</ul>
            </section>
          ) : null}
          {warnings.length > 0 ? (
            <section className="space-y-3 rounded-[20px] border border-[#ddd6fe] bg-[#f5f3ff] p-4 md:p-5 dark:border-violet-900 dark:bg-violet-950/30">
              <p className="flex items-center gap-2 text-[16px] font-semibold text-[#0b1026] dark:text-slate-100">
                <AlertTriangle className="h-5 w-5 text-[#4f46e5]" aria-hidden /> Worth a look (does not stop Close)
              </p>
              <ul className="space-y-3">{warnings.map(renderItem)}</ul>
            </section>
          ) : null}
        </>
      ) : null}

      {oddResults.length > 0 && onClosePart ? (
        <section className="max-md:order-2 max-md:bg-white space-y-2 rounded-[20px] border border-[#ddd6fe] bg-[#f5f3ff] p-4 md:p-5 dark:border-violet-900 dark:bg-violet-950/30" data-testid="recon-close-odd-results">
          <p className="flex items-center gap-2 text-[16px] font-semibold text-[#0b1026] dark:text-slate-100">
            <AlertTriangle className="h-5 w-5 shrink-0 text-[#4f46e5]" aria-hidden /> Odd results this week (does not stop Close)
          </p>
          <ul className="space-y-1 pl-7 max-md:pl-0">
            {(onPhone && !allOdd ? oddResults.slice(0, 3) : oddResults).map((o, i) => (
              <li key={`${o.driverId}-${o.kind}-${i}`} className="text-[15px] leading-[22px] text-[#4338ca] dark:text-indigo-300">
                <span className="font-semibold">{o.driverName || drivers.get(o.driverId)?.name || 'A driver'}:</span> {o.message}
              </li>
            ))}
          </ul>
          {onPhone && !allOdd && oddResults.length > 3 ? (
            <button type="button" onClick={() => setAllOdd(true)} className={cn(btn.secondary, 'w-full')}>Show all {oddResults.length}</button>
          ) : null}
        </section>
      ) : null}

      {resultView ? <ReconWeekResult weekKey={weekKey} version={version} /> : null}

      {!resultView && parts.show('evidence') ? (
        <section>
          <p style={headingFont} className={cn('max-md:hidden mb-3 text-[18px] font-bold text-[#0b1026] dark:text-slate-50')}>Evidence</p>
          <SCard className="!p-4 md:!p-5">
            <ul className="grid gap-x-6 sm:grid-cols-2">
              {(run.sources || [])
                .filter((s) => s.requirement !== 'not_applicable' && s.status !== 'not_applicable')
                .map((s) => (
                  <li key={s.id} className="flex min-h-[52px] items-center justify-between gap-3 border-b border-[#e9ecf5] py-2 dark:border-slate-700">
                    <span className="text-[15px] text-[#0b1026] dark:text-slate-100">{s.label}</span>
                    {sourceChip(String(s.status))}
                  </li>
                ))}
            </ul>
            {(run.attribution?.rowCount ?? 0) > 0 ? (
              <p className="mt-3 text-[14px] text-[#b45309]">
                {run.attribution!.rowCount} shared row{run.attribution!.rowCount === 1 ? '' : 's'} still need a service line.
              </p>
            ) : null}
          </SCard>
        </section>
      ) : null}

      {!state.closed ? onClosePart ? (
        <Panel className="flex flex-col gap-4 border border-[#e0e7ff] p-4 max-md:order-1 max-md:!bg-white sm:flex-row sm:items-center sm:justify-between md:p-5 dark:border-slate-700">
          <div className="min-w-0">
            <p style={headingFont} className={cn('text-[16px] font-bold leading-6 text-[#0b1026] dark:text-slate-50')}>
              {drivers.size} driver{drivers.size === 1 ? '' : 's'} · Fleet owes {MONEY(fleetOwes)} · Drivers owe {MONEY(driversOwe)}
            </p>
            <p className={cn('mt-0.5 text-[14px]', state.canClose ? 'text-[#059669]' : 'text-[#4338ca] dark:text-indigo-300')}>
              {state.canClose ? (
                <span className="flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4" aria-hidden /> Every step is done and every driver ties.</span>
              ) : state.why}
            </p>
          </div>
          {canChange ? (
            <button
              type="button"
              disabled={!state.canClose || busy}
              onClick={() => setDialog('close')}
              data-testid="recon-close-week"
              className={cn(btn.primary, 'w-full shrink-0 sm:w-auto')}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Lock className="h-4 w-4" aria-hidden />}
              {busy && progress ? progress : state.blocking > 0 ? `Fix ${state.blocking} item${state.blocking === 1 ? '' : 's'}` : 'Close week'}
            </button>
          ) : null}
        </Panel>
      ) : null : resultView || !onClosePart ? null : (
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          {[
            { page: 'driver-settlements', label: 'Open Driver Settlements' },
            { page: 'business-finance', label: 'Open Business P&L' },
            { page: 'transaction-list', label: 'Open Ledgers' },
          ].map((o) => (
            <button key={o.page} type="button" onClick={() => onNavigate?.(o.page)} className={cn(btn.secondary, 'w-full sm:w-auto')}>
              {o.label}
            </button>
          ))}
        </div>
      )}

      <ReconApprovalDialog
        open={dialog === 'close'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Close the week of ${formatWeekRange(weekKey)}?`}
        summary={`${drivers.size} driver${drivers.size === 1 ? '' : 's'} · Fleet owes ${MONEY(fleetOwes)}`}
        detail="Locks every step and freezes each driver's week. Changes after this need a correction."
        confirmLabel="Approve & lock week"
        canApprove={approvals.canApprove}
        otherApprovers={approvals.otherApprovers}
        ownerSkipsReason={approvals.isCompanyOwner}
        busy={busy}
        onSend={(reason) => send('close', reason)}
        onSelfApprove={selfClose}
      />
      <ReconApprovalDialog
        open={dialog === 'sign_restatement'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Sign the correction for ${formatWeekRange(weekKey)}?`}
        summary={`${personCorrections.length} correction${personCorrections.length === 1 ? '' : 's'} on a closed week`}
        detail="Replaces the closed figures with the corrected ones."
        confirmLabel="Approve & sign"
        canApprove={approvals.canApprove}
        otherApprovers={approvals.otherApprovers}
        ownerSkipsReason={approvals.isCompanyOwner}
        busy={busy}
        onSend={(reason) => send('sign_restatement', reason)}
        onSelfApprove={selfClose}
      />
      <ReconApprovalDialog
        open={dialog === 'reopen'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Reopen the week of ${formatWeekRange(weekKey)}?`}
        summary="Reopening unlocks every step so you can change uploads, tolls, fuel and pay."
        detail="The week result disappears until you close the week again. Money already paid to or collected from drivers stays recorded."
        confirmLabel="Approve & reopen"
        canApprove={approvals.canApprove}
        otherApprovers={approvals.otherApprovers}
        ownerSkipsReason={approvals.isCompanyOwner}
        busy={busy}
        onSend={(reason) => send('reopen', reason)}
        onSelfApprove={selfReopen}
        extra={
          <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-2xl border border-[#fde68a] bg-[#fffbeb] p-4 text-[14px] leading-5 text-[#78350f] dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#4f46e5]" checked={riskAck} onChange={(e) => setRiskAck(e.target.checked)} />
            <span>If money was already paid or collected this week, I understand reopening can let it be paid or collected twice.</span>
          </label>
        }
      />
    </div>
  );
}
