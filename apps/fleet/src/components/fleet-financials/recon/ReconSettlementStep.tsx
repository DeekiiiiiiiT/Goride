/**
 * Step 7 Settlement preview (Stitch "step_7_settlement_preview_loaded", 18 Dec).
 * Who owes whom this week. Pay / Collect / Write off open over this step (owner, 24 Dec), so the
 * user never leaves the week. Closing is the next step.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, format, parseISO } from 'date-fns';
import { MONEY_EPS, periodEndForAnchor } from '@roam/finance-core';
import { usePermissions } from '../../../hooks/usePermissions';
import { WeekMoneyDialogs, type WeekMoneyAction } from './WeekMoneyDialogs';
import { noticeWords, openCheckPayment, useDriverNotices } from '../settlements/DriverNotices';
import { KeptMoneyPopup, useKeptMoney, type KeptAction } from '../settlements/KeptMoney';
import type { ReconRunPayload } from '../../../services/reconApi';
import { useSettlementQueue } from '../../../hooks/useSettlementQueue';
import { settlementCommandsApi } from '../../../services/settlementCommandsApi';
import { useReconApprovals } from './useReconApprovals';
import { resolvePayQueueOwed } from '../../../utils/driverSettlementsPayAmount';
import { computeSettlementLaneMetrics } from '../../../utils/settlementLaneMetrics';
import { humanBlockerLabel } from '../../../utils/weekCloseBlockers';
import { formatWeekRange } from './weekListFormat';
import { ChevronDown, ExternalLink, TriangleAlert } from 'lucide-react';
import { cn } from '../../ui/utils';
import { useIsMobile } from '../../ui/use-mobile';
import { DriverAvatar, headingFont, jd, Money, rowBtn, StatusBox, tableCls, btn } from './reconLook';
import { PhoneHelp } from '../../phone/PhoneFrame';
import { PhoneStats } from '../../phone/PhoneStats';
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
  const { can } = usePermissions();
  const canCollect = can('settlements.collect');
  const canPay = can('settlements.pay');
  const [action, setAction] = useState<WeekMoneyAction | null>(null);
  const closeAction = useCallback(() => setAction(null), []);
  const qc = useQueryClient();
  const keptQuery = useKeptMoney(canCollect);
  const [keptAction, setKeptAction] = useState<KeptAction | null>(null);
  const notices = useDriverNotices();
  const [correctionsOpen, setCorrectionsOpen] = useState<Set<string>>(() => new Set());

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
        /** What the server lets this week settle (a cash-held week can owe less than the cash held). */
        serverOwed: number;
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
        serverOwed: 0,
        breakdown: null,
      };
      if (r.driverName) cur.name = String(r.driverName);
      if (r.collectKind !== 'cash_held') cur.owed += collectOwedMajor(r);
      else cur.held += collectOwedMajor(r);
      cur.serverOwed += Math.max(0, -(Number(r.settlementAmount) || 0));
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
        serverOwed: 0,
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

  const openSettlements = () =>
    onNavigate?.('driver-settlements', {
      startYmd: weekKey,
      endYmd: periodEndForAnchor(weekKey),
    });

  const start = (kind: WeekMoneyAction['kind'], d: (typeof drivers)[number]) => {
    const amount =
      kind === 'pay' ? d.fleet : kind === 'write_off' ? Math.min(d.held, d.serverOwed) : d.owed > MONEY_EPS ? d.owed : d.held;
    setAction({
      kind,
      driverId: d.driverId,
      driverName: d.name,
      weekKey,
      weekEnd: periodEnd,
      amount,
      expected: kind === 'pay' ? d.fleet : d.serverOwed,
      label: d.owed > MONEY_EPS ? 'Driver owes' : 'Cash held',
    });
  };

  const toggleCorrections = (driverId: string) =>
    setCorrectionsOpen((prev) => {
      const next = new Set(prev);
      if (next.has(driverId)) next.delete(driverId);
      else next.add(driverId);
      return next;
    });

  const intro = (
    <>
      <PhoneHelp text="Who owes whom for this week. Pay or collect here. A bank payout stays open until it clears. Closing is the next step." />
      <p className="text-[15px] leading-6 text-[#475569] max-md:hidden dark:text-slate-300">
        Who owes whom for the week of {formatWeekRange(weekKey)}. Pay or collect here. A bank payout stays
        open until it clears. Closing is the next step.
      </p>
      <button type="button" onClick={() => openSettlements()} className={cn(btn.secondary, 'w-full sm:w-auto')}>
        <ExternalLink className="h-4 w-4" aria-hidden /> Open in Driver Settlements
      </button>
    </>
  );

  const left = drivers.filter(
    (d) => d.owed > MONEY_EPS || d.fleet > MONEY_EPS || d.held > MONEY_EPS || awaitingDriverIds.has(d.driverId),
  );
  const tiles = (values: { fleet?: number; owe?: number; held?: number } | null) => (
    <PhoneStats
      items={[
        { label: 'Fleet owes', value: values ? MONEY(values.fleet) : '—', tone: 'brand' },
        { label: 'Drivers owe', value: values ? MONEY(values.owe) : '—', tone: 'bad' },
        { label: 'Cash held', value: values ? MONEY(values.held) : '—' },
        { label: 'Drivers left', value: values ? String(left.length) : '—' },
      ]}
    >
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
    </PhoneStats>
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

  const shown = left;

  /** Money this driver already sent, more than their weeks needed then. */
  const keptFor = (driverId: string) => (keptQuery.data || []).find((k) => (k.driverIds || [k.driverId]).includes(driverId) && k.kept > MONEY_EPS);

  /** What this driver says they sent for this week, still to be checked. */
  const noticesFor = (driverId: string) => notices.items.filter((n) => n.driverIds.includes(driverId) && n.weeks.some((w) => w.week === weekKey));

  const actions = (d: (typeof shown)[number], full: boolean) => (
    <div className={cn('flex flex-wrap gap-2', full ? '' : 'justify-end')}>
      {canCollect
        ? noticesFor(d.driverId).map((n) => (
            <button key={n.id} type="button" data-testid="recon-check-payment" onClick={() => openCheckPayment(n)} className={cn(btn.primary, full ? '!h-12 w-full' : '!h-11 !px-4 !text-[14px]')}>
              Check payment
            </button>
          ))
        : null}
      {(() => {
        const kept = d.serverOwed > MONEY_EPS && canCollect ? keptFor(d.driverId) : undefined;
        if (!kept) return null;
        return (
          <button
            type="button"
            data-testid="recon-use-kept"
            onClick={() => setKeptAction({ kind: 'use', item: kept, week: weekKey, owed: d.serverOwed })}
            className={cn(rowBtn.soft, full && '!h-12 w-full')}
          >
            Use {jd(Math.min(kept.kept, d.serverOwed))} already received
          </button>
        );
      })()}
      {/* A bank payout leaves the amount open until it clears: never offer a second one meanwhile. */}
      {d.fleet > MONEY_EPS && canPay && movementsQuery.isSuccess && !awaitingDriverIds.has(d.driverId) ? (
        <button type="button" onClick={() => start('pay', d)} className={cn(full ? rowBtn.soft : cn(btn.primary, '!h-11 !px-4 !text-[14px]'), full && '!h-12 min-w-0 flex-1')}>
          Pay
        </button>
      ) : null}
      {(d.owed > MONEY_EPS || d.held > MONEY_EPS) && canCollect ? (
        <button type="button" onClick={() => start('collect', d)} className={cn(full ? rowBtn.soft : rowBtn.secondary, full && '!h-12 min-w-0 flex-1')}>
          {noticesFor(d.driverId).length ? 'Log something else' : 'Collect'}
        </button>
      ) : null}
      {d.held > MONEY_EPS && d.serverOwed > MONEY_EPS && canApprove && can('settlements.write_off') ? (
        <button
          type="button"
          data-testid="recon-write-off"
          onClick={() => start('write_off', d)}
          className={cn(rowBtn.danger, full && '!h-12 min-w-0 flex-1')}
        >
          Write off
        </button>
      ) : null}
    </div>
  );

  const extra = (d: (typeof shown)[number]) => (
    <>
      {noticesFor(d.driverId).map((n) => (
        <p key={n.id} data-testid="recon-says-sent" className="mt-1 text-[14px] font-semibold text-[#0369a1] dark:text-sky-300">Says they sent {noticeWords(n)}</p>
      ))}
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
    <div className="space-y-5 max-md:space-y-3">
      <WeekMoneyDialogs action={action} onClose={closeAction} />
      {keptAction ? (
        <KeptMoneyPopup
          action={keptAction}
          onClose={() => setKeptAction(null)}
          onSaved={() => void qc.invalidateQueries({ queryKey: ['recon-settlement-movements'] })}
        />
      ) : null}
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
              className="rounded-[20px] border border-[#eef0f6] bg-white p-3 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] dark:border-slate-800 dark:bg-slate-900"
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
              <div className="empty:hidden">{extra(d)}</div>
              <div className="mt-2">{actions(d, true)}</div>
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
    </div>
  );
}
