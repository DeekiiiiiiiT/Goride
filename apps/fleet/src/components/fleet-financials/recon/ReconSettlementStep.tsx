/**
 * Step 7 Settlement preview (Stitch "step_7_settlement_preview_loaded", 18 Dec).
 * Who owes whom this week. Pay / Collect / Write off open their pop-ups right here (R2-26);
 * "Open in Driver Settlements" opens the full cash desk on this week. Closing is the next step.
 */
import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, format, parseISO } from 'date-fns';
import { MONEY_EPS, periodEndForAnchor } from '@roam/finance-core';
import type { ReconRunPayload } from '../../../services/reconApi';
import { useSettlementQueue } from '../../../hooks/useSettlementQueue';
import { collectCashPayment, payDriverWeek } from '../../../hooks/useCashCollection';
import { settlementCommandsApi, isPeriodFrozenError } from '../../../services/settlementCommandsApi';
import { newIdempotencyKey } from '../../../services/reconApi';
import { CashWriteOffModal, type CashWriteOffSavePayload } from '../../drivers/CashWriteOffModal';
import { LogCashPaymentModal } from '../../drivers/LogCashPaymentModal';
import { RecordPayoutModal, type RecordPayoutSavePayload } from '../../drivers/RecordPayoutModal';
import { toast } from 'sonner';
import { useReconApprovals } from './useReconApprovals';
import { resolvePayQueueOwed } from '../../../utils/driverSettlementsPayAmount';
import { computeSettlementLaneMetrics } from '../../../utils/settlementLaneMetrics';
import { humanBlockerLabel } from '../../../utils/weekCloseBlockers';
import { formatWeekRange } from './weekListFormat';
import { ChevronDown, ExternalLink, TriangleAlert } from 'lucide-react';
import { cn } from '../../ui/utils';
import { useIsMobile } from '../../ui/use-mobile';
import { DriverAvatar, headingFont, jd, Money, rowBtn, StatusBox, tableCls, btn } from './reconLook';
import {
  reconDriverSettlementBreakdown,
  type ReconDriverSettlementBreakdown,
} from '../../../utils/reconDriverSettlementBreakdown';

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

export function ReconSettlementStep({
  run,
  onNavigate,
}: {
  run: ReconRunPayload;
  onNavigate?: (
    page: string,
    opts?: { startYmd: string; endYmd?: string; driverId?: string },
  ) => void;
}) {
  const weekKey = run.run.weekKey;
  const periodEnd = useMemo(
    () => format(addDays(parseISO(`${weekKey}T12:00:00`), 6), 'yyyy-MM-dd'),
    [weekKey],
  );

  const queueParams = {
    weekFrom: weekKey,
    weekTo: periodEnd,
    minAmount: 0,
    pageSize: 200,
    groupBy: 'week' as const,
  };
  const collectQuery = useSettlementQueue({ view: 'collect', ...queueParams });
  const payQuery = useSettlementQueue({ view: 'pay', ...queueParams });
  const isMobile = useIsMobile();
  const { canApprove } = useReconApprovals();
  const [correctionsOpen, setCorrectionsOpen] = useState<Set<string>>(() => new Set());
  const qc = useQueryClient();
  type Target = { driverId: string; name: string; amount: number } | null;
  const [payTarget, setPayTarget] = useState<Target>(null);
  const [collectTarget, setCollectTarget] = useState<Target>(null);
  const [writeOffTarget, setWriteOffTarget] = useState<Target>(null);

  const movementsQuery = useQuery({
    queryKey: ['recon-settlement-movements', weekKey, periodEnd],
    queryFn: () =>
      settlementCommandsApi.getMovements({
        weekFrom: weekKey,
        weekTo: periodEnd,
        kind: 'pay',
        pageSize: 200,
      }),
  });

  const awaitingDriverIds = useMemo(() => {
    const ids = new Set<string>();
    for (const row of movementsQuery.data?.rows || []) {
      if (String(row.status || '').toLowerCase() !== 'pending') continue;
      if (String(row.kind || '') !== 'pay') continue;
      const id = String(row.driverId || '').trim();
      if (id) ids.add(id);
    }
    return ids;
  }, [movementsQuery.data?.rows]);

  // Saved close check only (WRA-07): no live week preview on this step.
  const overReturnNotes = useMemo(() => {
    const cc = run.closeCheck;
    if (cc?.status !== 'ok') return [];
    return cc.blockers
      .filter((b) => String(b.code || '').toUpperCase() === 'CASH_HELD_OVER_RETURNED')
      .map((b) => ({ code: b.code, message: b.message ?? b.code, driverId: b.driver_id, persisted: b.persisted }));
  }, [run.closeCheck]);

  const settlement = useMemo(() => {
    return computeSettlementLaneMetrics(
      collectQuery.data?.rows || [],
      payQuery.data?.rows || [],
    );
  }, [collectQuery.data?.rows, payQuery.data?.rows]);

  const drivers = useMemo(() => {
    type Row = {
      driverId: string;
      driverName?: string;
      periodAnchor?: string;
      amountOwed?: number | null;
      collectKind?: string | null;
      cashStillHeld?: number | null;
      settlementAmount?: number | null;
      metadata?: Record<string, unknown> | null;
    };
    const byId = new Map<
      string,
      {
        driverId: string;
        name: string;
        owed: number;
        fleet: number;
        held: number;
        breakdown: ReconDriverSettlementBreakdown | null;
      }
    >();
    for (const r of (collectQuery.data?.rows || []) as Row[]) {
      const id = String(r.driverId || '').trim();
      if (!id) continue;
      const cur = byId.get(id) || {
        driverId: id,
        name: String(r.driverName || id),
        owed: 0,
        fleet: 0,
        held: 0,
        breakdown: null,
      };
      if (r.driverName) cur.name = String(r.driverName);
      if (r.collectKind !== 'cash_held') cur.owed += collectOwedMajor(r);
      else cur.held += collectOwedMajor(r);
      if (String(r.periodAnchor || '') === weekKey) {
        const b = reconDriverSettlementBreakdown(r);
        if (b) cur.breakdown = b;
      }
      byId.set(id, cur);
    }
    for (const r of (payQuery.data?.rows || []) as Row[]) {
      const id = String(r.driverId || '').trim();
      if (!id) continue;
      const cur = byId.get(id) || {
        driverId: id,
        name: String(r.driverName || id),
        owed: 0,
        fleet: 0,
        held: 0,
        breakdown: null,
      };
      if (r.driverName) cur.name = String(r.driverName);
      cur.fleet += resolvePayQueueOwed(r);
      if (String(r.periodAnchor || '') === weekKey) {
        const b = reconDriverSettlementBreakdown(r);
        if (b) cur.breakdown = b;
      }
      byId.set(id, cur);
    }
    return Array.from(byId.values()).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    );
  }, [collectQuery.data?.rows, payQuery.data?.rows, weekKey]);

  const loading = collectQuery.isLoading || payQuery.isLoading;
  const failed = !!(collectQuery as { isError?: boolean }).isError || !!(payQuery as { isError?: boolean }).isError;

  /** Pay / Collect / Write off all happen in Driver Settlements; this step only links there. */
  const openSettlements = (driverId?: string) =>
    onNavigate?.('driver-settlements', {
      startYmd: weekKey,
      endYmd: periodEndForAnchor(weekKey),
      ...(driverId ? { driverId } : {}),
    });

  const toggleCorrections = (driverId: string) =>
    setCorrectionsOpen((prev) => {
      const next = new Set(prev);
      if (next.has(driverId)) next.delete(driverId);
      else next.add(driverId);
      return next;
    });

  const intro = (
    <>
      <p className="text-[15px] leading-6 text-[#475569] dark:text-slate-300">
        Who owes whom for the week of {formatWeekRange(weekKey)}. Pay or collect here. A bank payout
        stays open until it clears. Closing is the next step.
      </p>
      <button type="button" onClick={() => openSettlements()} className={cn(btn.secondary, 'w-full sm:w-auto')}>
        <ExternalLink className="h-4 w-4" aria-hidden /> Open in Driver Settlements
      </button>
    </>
  );

  const tiles = (values: { fleet?: number; owe?: number; held?: number } | null) => (
    <dl className="grid grid-cols-3 gap-2 sm:gap-3">
      {[
        { label: 'Fleet owes', v: values?.fleet, cls: 'border-[#c7d2fe] bg-[#eef2ff] text-[#4338ca] dark:border-indigo-900 dark:bg-indigo-950/30 dark:text-indigo-300' },
        { label: 'Drivers owe', v: values?.owe, cls: 'border-[#fecdd3] bg-[#fff1f2] text-[#be123c] dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300' },
        { label: 'Cash held', v: values?.held, cls: 'border-[#ddd6fe] bg-[#f5f3ff] text-[#6d28d9] dark:border-violet-900 dark:bg-violet-950/30 dark:text-violet-300' },
      ].map((t) => (
        <div key={t.label} className={cn('min-w-0 rounded-2xl border px-3 py-3 sm:px-4', t.cls)}>
          <dt className="text-[13px] font-medium sm:text-[14px]">{t.label}</dt>
          <dd style={headingFont} className={cn('mt-1 truncate text-[15px] font-extrabold tabular-nums text-[#0b1026] sm:text-[22px] dark:text-slate-50')}>
            {values ? MONEY(t.v) : <span className="block h-6 w-20 animate-pulse rounded-lg bg-white/70 dark:bg-slate-700" aria-hidden />}
          </dd>
        </div>
      ))}
    </dl>
  );

  if (loading) {
    // First load: keep the intro and button; the three totals and the driver rows wait.
    return (
      <div className="space-y-5" aria-busy="true">
        {intro}
        {tiles(null)}
        <div className="space-y-3" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[76px] animate-pulse rounded-[20px] bg-[#f5f6fe] dark:bg-slate-800/60" />
          ))}
        </div>
      </div>
    );
  }

  const shown = drivers.filter(
    (d) => d.owed > MONEY_EPS || d.fleet > MONEY_EPS || d.held > MONEY_EPS || awaitingDriverIds.has(d.driverId),
  );

  const actions = (d: (typeof shown)[number], full: boolean) => (
    <div className={cn('flex gap-2', full ? 'flex-col' : 'flex-wrap justify-end')}>
      {d.fleet > MONEY_EPS ? (
        <button type="button" onClick={() => setPayTarget({ driverId: d.driverId, name: d.name, amount: d.fleet })} className={cn(full ? btn.primary : cn(btn.primary, '!h-11 !px-4 !text-[14px]'), full && 'w-full')}>
          Pay
        </button>
      ) : null}
      {d.owed > MONEY_EPS ? (
        <button type="button" onClick={() => setCollectTarget({ driverId: d.driverId, name: d.name, amount: d.owed })} className={cn(full ? btn.secondary : rowBtn.secondary, full && 'w-full')}>
          Collect
        </button>
      ) : null}
      {d.held > MONEY_EPS && canApprove ? (
        <button
          type="button"
          data-testid="recon-write-off"
          onClick={() => setWriteOffTarget({ driverId: d.driverId, name: d.name, amount: d.held })}
          className={cn(full ? btn.danger : rowBtn.danger, full && 'w-full')}
        >
          Write off
        </button>
      ) : null}
    </div>
  );

  const extra = (d: (typeof shown)[number]) => (
    <>
      {awaitingDriverIds.has(d.driverId) ? (
        <span className="mt-1 inline-flex rounded-full bg-[#fef3c7] px-2.5 py-0.5 text-[13px] font-semibold text-[#92400e]">
          Awaiting bank clear
        </span>
      ) : null}
      {d.breakdown ? (
        <div className="mt-2 space-y-2 text-[14px] text-[#475569] dark:text-slate-300">
          <p className="tabular-nums">
            This week: <span className="font-semibold text-[#0b1026] dark:text-slate-100">{MONEY(d.breakdown.thisWeek)}</span>
          </p>
          <button
            type="button"
            aria-expanded={correctionsOpen.has(d.driverId)}
            className={cn(rowBtn.soft, 'w-full justify-between sm:w-auto')}
            onClick={() => toggleCorrections(d.driverId)}
          >
            Earlier corrections ({d.breakdown.correctionCount})
            <ChevronDown className={cn('h-4 w-4 transition', correctionsOpen.has(d.driverId) && 'rotate-180')} aria-hidden />
          </button>
          {correctionsOpen.has(d.driverId) ? (
            <ul className="max-w-md space-y-1.5 rounded-2xl bg-[#f5f6fe] p-3 text-[#475569] dark:bg-slate-800/60 dark:text-slate-300">
              {d.breakdown.lines.map((line, idx) => (
                <li key={`${line.sourceWeek}-${line.kind}-${idx}`}>
                  <span>{line.sentence}</span>{' '}
                  <span className="font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">{MONEY(line.amount)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </>
  );

  const headline = (d: (typeof shown)[number]) =>
    d.fleet > MONEY_EPS ? (
      <>Fleet owes <Money n={d.fleet} tone="fleet" /></>
    ) : d.owed > MONEY_EPS ? (
      <>Driver owes <Money n={d.owed} tone="owes" /></>
    ) : d.held > MONEY_EPS ? (
      <>Cash held <Money n={d.held} tone="held" /></>
    ) : (
      <>Nothing left</>
    );

  return (
    <div className="space-y-5">
      {intro}
      {tiles({ fleet: settlement.fleetOwes, owe: settlement.driversOwe, held: settlement.cashHeld })}

      {failed ? (
        <StatusBox tone="bad" title="Couldn't load who owes whom">
          Reload the week to try again.
        </StatusBox>
      ) : null}

      {overReturnNotes.length > 0 ? (
        <section className="flex gap-3 rounded-[20px] border border-[#fecdd3] bg-[#fff1f2] p-4 dark:border-rose-900 dark:bg-rose-950/30">
          <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#e11d48]" aria-hidden />
          <ul className="space-y-1 text-[15px] leading-6 text-[#881337] dark:text-rose-200">
            {overReturnNotes.map((b, i) => (
              <li key={`${b.driverId || 'week'}-${i}`}>
                {humanBlockerLabel(b)}
                {Number.isFinite(Number(b.persisted)) ? ` (${MONEY(Number(b.persisted))})` : ''}. Pay and Collect do
                not clear this.
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {shown.length === 0 ? (
        failed ? null : (
          <StatusBox tone="good" title="All square">
            Nothing left to pay or collect for this week.
          </StatusBox>
        )
      ) : isMobile ? (
        <ul className="space-y-3">
          {shown.map((d) => (
            <li
              key={d.driverId}
              className="rounded-[24px] border border-[#eef0f6] bg-white p-4 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start gap-3">
                <DriverAvatar id={d.driverId} name={d.name} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[16px] font-semibold text-[#0b1026] dark:text-slate-50">{d.name}</p>
                  <p className="text-[14px] text-[#475569] dark:text-slate-300">{headline(d)}</p>
                  {d.held > MONEY_EPS && (d.fleet > MONEY_EPS || d.owed > MONEY_EPS) ? (
                    <p className="text-[14px] text-[#475569] dark:text-slate-300">Cash held <Money n={d.held} tone="held" /></p>
                  ) : null}
                  {d.fleet > MONEY_EPS && d.owed > MONEY_EPS ? (
                    <p className="text-[14px] text-[#475569] dark:text-slate-300">Driver owes <Money n={d.owed} tone="owes" /></p>
                  ) : null}
                </div>
              </div>
              <div className="mt-2">{extra(d)}</div>
              <div className="mt-3">{actions(d, true)}</div>
            </li>
          ))}
        </ul>
      ) : (
        <div className={tableCls.wrap}>
          <div className={tableCls.scroll}>
            <table className={cn(tableCls.table, '!min-w-[640px]')}>
              <thead className={tableCls.head}>
                <tr>
                  <th className={tableCls.th}>Driver</th>
                  <th className={cn(tableCls.th, 'text-right')}>Driver owes</th>
                  <th className={cn(tableCls.th, 'text-right')}>Fleet owes</th>
                  <th className={cn(tableCls.th, 'text-right')}>Cash held</th>
                  <th className={tableCls.th}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((d) => (
                  <tr key={d.driverId} className={tableCls.row}>
                    <td className={cn(tableCls.td, 'font-semibold')}>
                      {d.name}
                      <div className="font-normal">{extra(d)}</div>
                    </td>
                    <td className={cn(tableCls.td, 'text-right font-semibold')}>
                      {d.owed > MONEY_EPS ? <Money n={d.owed} tone="owes" /> : '—'}
                    </td>
                    <td className={cn(tableCls.td, 'text-right font-semibold')}>
                      {d.fleet > MONEY_EPS ? <Money n={d.fleet} tone="fleet" /> : '—'}
                    </td>
                    <td className={cn(tableCls.td, 'text-right font-semibold')}>
                      {d.held > MONEY_EPS ? <Money n={d.held} tone="held" /> : '—'}
                    </td>
                    <td className={tableCls.td}>{actions(d, false)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <RecordPayoutModal
        isOpen={!!payTarget}
        onClose={() => setPayTarget(null)}
        driverName={payTarget?.name || ''}
        maxAmount={payTarget?.amount || 0}
        workPeriodStart={weekKey}
        workPeriodEnd={periodEnd}
        onSave={async (payload: RecordPayoutSavePayload) => {
          if (!payTarget) return;
          try {
            const { needsApproval } = await payDriverWeek(qc, {
              driverId: payTarget.driverId,
              weekAnchor: weekKey,
              amount: Math.abs(Number(payload.amount) || 0),
              method: payload.paymentMethod,
              reference: payload.referenceNumber,
              note: payload.notes,
              expectedOutstanding: payTarget.amount,
            });
            if (needsApproval) toast.info('Sent for approval');
            else if (String(payload.paymentMethod || '') !== 'Cash') {
              toast.message('Payout logged — awaiting bank clear');
            }
            await qc.invalidateQueries({ queryKey: ['recon-run'] });
          } catch (err) {
            if (isPeriodFrozenError(err)) {
              toast.error('Reopen the week first');
              return;
            }
            toast.error(err instanceof Error ? err.message : 'Pay failed');
            throw err;
          }
        }}
      />

      <LogCashPaymentModal
        isOpen={!!collectTarget}
        onClose={() => setCollectTarget(null)}
        driverName={collectTarget?.name || ''}
        cashOwed={collectTarget?.amount || 0}
        initialAmount={collectTarget?.amount}
        initialWorkPeriodStart={`${weekKey}T12:00:00.000Z`}
        initialWorkPeriodEnd={`${periodEnd}T12:00:00.000Z`}
        allowedTypes={['payment']}
        onSave={async (payment) => {
          if (!collectTarget) return;
          await collectCashPayment(qc, {
            driverId: collectTarget.driverId,
            weekAnchor: weekKey,
            amount: Math.abs(Number(payment.amount) || 0),
            method: payment.paymentMethod,
            reference: payment.referenceNumber,
            note: payment.notes,
            expectedOutstanding: collectTarget.amount,
          });
          await qc.invalidateQueries({ queryKey: ['recon-run'] });
        }}
      />

      <CashWriteOffModal
        isOpen={!!writeOffTarget}
        onClose={() => setWriteOffTarget(null)}
        driverName={writeOffTarget?.name || ''}
        maxAmount={writeOffTarget?.amount || 0}
        workPeriodStart={weekKey}
        workPeriodEnd={periodEnd}
        weekLabel={formatWeekRange(weekKey)}
        onSave={async (payload: CashWriteOffSavePayload) => {
          if (!writeOffTarget) return;
          if (!String(payload.reason || '').trim()) throw new Error('A reason is required to write off cash.');
          try {
            await settlementCommandsApi.writeOff({
              driverId: writeOffTarget.driverId,
              weekAnchor: weekKey,
              amount: Math.abs(Number(payload.amount) || 0),
              reason: payload.reason,
              idempotencyKey: newIdempotencyKey(),
              expectedOutstanding: writeOffTarget.amount,
            });
            toast.success(`Wrote off ${MONEY(Math.abs(Number(payload.amount) || 0))} for ${writeOffTarget.name}`);
            await qc.invalidateQueries({ queryKey: ['settlements'] });
            await qc.invalidateQueries({ queryKey: ['recon-run'] });
            await collectQuery.refetch();
          } catch (err) {
            if (isPeriodFrozenError(err)) {
              toast.error('Reopen the week first');
              throw err;
            }
            toast.error(err instanceof Error ? err.message : 'Write off failed');
            throw err;
          }
        }}
      />
    </div>
  );
}
