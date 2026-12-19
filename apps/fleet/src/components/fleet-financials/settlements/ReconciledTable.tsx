import React from 'react';
import { PenLine } from 'lucide-react';
import { MONEY_EPS } from '@roam/finance-core';
import { OVERPAID_BADGE_TOOLTIP, SETTLED_NOT_SIGNED_TOOLTIP, settledSignedLabel } from '../../../utils/settlementDeskUx';
import { useWindowedRows } from './useWindowedRows';
import { cn } from '../../ui/utils';
import { weekLabel } from './MovementHistoryTable';
import { DriverAvatar, MChip, StateEmpty, StateLoading, jd, moneyTone, tableCls } from './settlementsLook';

function rowKey(r: Pick<ReconciledTableRow, 'driverId' | 'periodAnchor'>) {
  return `${r.driverId}|${r.periodAnchor}`;
}

export function rowOverpaidAmount(r: {
  overpaidAmount?: number;
  metadata?: Record<string, unknown> | null;
}): number {
  const direct = Number(r.overpaidAmount) || 0;
  if (direct > MONEY_EPS) return direct;
  const fc = (r.metadata?.financeCore || {}) as Record<string, unknown>;
  return Number(fc.overpaidAmount) || 0;
}

export function OverpaidChip({ amount }: { amount: number }) {
  if (amount <= MONEY_EPS) return null;
  return (
    <span title={OVERPAID_BADGE_TOOLTIP}>
      <MChip tone="violet">Overpaid {jd(amount)}</MChip>
    </span>
  );
}

/** Settled · signed (emerald) / Settled · not signed (sky). */
export function SettledChip({ signed }: { signed: boolean }) {
  return signed ? (
    <MChip tone="emerald">{settledSignedLabel(true)}</MChip>
  ) : (
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#e0f2fe] px-2.5 py-0.5 text-[13px] font-semibold leading-5 text-[#0369a1] dark:bg-sky-950/50 dark:text-sky-300">
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {settledSignedLabel(false)}
    </span>
  );
}

export type ReconciledTableRow = {
  driverId: string;
  driverName?: string;
  periodAnchor: string;
  periodEnd: string;
  earningsGross: number;
  fleetShare: number;
  driverShare: number;
  tipsPaidToDriver?: number;
  tipsWithheld?: number;
  payoutNet: number;
  cashCollected: number;
  cashReturned?: number;
  tripCount: number;
  overpaidAmount?: number;
  cashSourceMismatch?: number;
  /** Close Week freeze — Settled · signed vs Settled · not signed. */
  periodFrozen?: boolean;
  metadata?: Record<string, unknown> | null;
};

export type ReconciledTableProps = {
  rows: ReconciledTableRow[];
  loading: boolean;
  onOpenDriver?: (id: string) => void;
  onOpenPeriod: (r: ReconciledTableRow) => void;
  /** Settled · not signed → Close Week for that period. */
  onOpenCloseWeek?: (periodAnchor: string) => void;
};

const COL_SPAN = 13;

const num = cn(tableCls.td, 'whitespace-nowrap text-right tabular-nums');

export function ReconciledTable({
  rows,
  loading,
  onOpenDriver,
  onOpenPeriod,
  onOpenCloseWeek,
}: ReconciledTableProps) {
  const { visible, padTop, padBottom, windowed, onScroll, maxHeightClass } = useWindowedRows(rows);

  if (loading) return <StateLoading label="Loading reconciled weeks…" />;
  if (rows.length === 0) {
    return (
      <StateEmpty
        icon="task_alt"
        title="No reconciled weeks in this range"
        message="Closed weeks show here after the week is closed in Week Reconciliation."
      />
    );
  }

  return (
    <div className={tableCls.wrap}>
      <div className={cn(tableCls.scroll, 'overflow-y-auto', maxHeightClass)} onScroll={windowed ? onScroll : undefined}>
        <table className={cn(tableCls.table, 'min-w-[1480px]')}>
          <thead className={cn(tableCls.head, 'sticky top-0 z-10')}>
            <tr>
              <th className={tableCls.th}>Driver</th>
              <th className={tableCls.th}>Settlement Week</th>
              <th className={cn(tableCls.th, 'text-right')}>Gross</th>
              <th className={cn(tableCls.th, 'text-right')}>Fleet share</th>
              <th className={cn(tableCls.th, 'text-right')}>Driver share</th>
              <th className={cn(tableCls.th, 'text-right')}>Tips paid</th>
              <th className={cn(tableCls.th, 'text-right')}>Tips withheld</th>
              <th className={cn(tableCls.th, 'text-right')}>Net payout</th>
              <th className={cn(tableCls.th, 'text-right')}>Passenger cash</th>
              <th className={cn(tableCls.th, 'text-right')}>Cash returned</th>
              <th className={cn(tableCls.th, 'text-right')}>Trips</th>
              <th className={cn(tableCls.th, 'text-right')}>Overpaid</th>
              <th className={tableCls.th}>Status</th>
            </tr>
          </thead>
          <tbody>
            {padTop > 0 ? (
              <tr aria-hidden>
                <td colSpan={COL_SPAN} style={{ height: padTop, padding: 0, border: 0 }} />
              </tr>
            ) : null}
            {visible.map((r) => {
              const overpaid = rowOverpaidAmount(r);
              return (
                <tr
                  key={rowKey(r)}
                  className={cn(tableCls.row, 'cursor-pointer hover:bg-[#f8f9fe] dark:hover:bg-slate-800/60')}
                  tabIndex={0}
                  onClick={() => onOpenPeriod(r)}
                  onKeyDown={(e: React.KeyboardEvent) => {
                    if (e.key === 'Enter' && e.target === e.currentTarget) onOpenPeriod(r);
                  }}
                >
                  <td className={tableCls.td}>
                    <button
                      type="button"
                      className="inline-flex min-h-[44px] items-center gap-3 rounded-xl text-left font-semibold text-[#0b1026] hover:text-[#4f46e5] dark:text-slate-100"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenDriver?.(r.driverId);
                      }}
                    >
                      <DriverAvatar id={r.driverId} name={r.driverName || r.driverId} size={40} />
                      <span className="truncate">{r.driverName || r.driverId}</span>
                    </button>
                  </td>
                  <td className={cn(tableCls.td, 'whitespace-nowrap text-[#475569] dark:text-slate-300')}>{weekLabel(r.periodAnchor, r.periodEnd)}</td>
                  <td className={num}>{jd(r.earningsGross)}</td>
                  <td className={cn(num, moneyTone.fleet)}>{jd(r.fleetShare)}</td>
                  <td className={cn(num, moneyTone.good)}>{jd(r.driverShare)}</td>
                  <td className={num}>{jd(r.tipsPaidToDriver || 0)}</td>
                  <td className={num}>{jd(r.tipsWithheld || 0)}</td>
                  <td className={cn(num, 'font-bold')}>{jd(r.payoutNet)}</td>
                  <td className={num}>{jd(r.cashCollected)}</td>
                  <td className={num}>{jd(r.cashReturned || 0)}</td>
                  <td className={cn(num, 'text-[#475569] dark:text-slate-400')}>{r.tripCount}</td>
                  <td className={cn(num, 'text-[#6d28d9]')}>{overpaid > MONEY_EPS ? jd(overpaid) : '—'}</td>
                  <td className={tableCls.td}>
                    <div className="flex flex-col items-start gap-1.5">
                      {r.periodFrozen ? (
                        <SettledChip signed />
                      ) : (
                        <button
                          type="button"
                          title={SETTLED_NOT_SIGNED_TOOLTIP}
                          className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-[14px] border-[1.5px] border-[#bae6fd] bg-[#e0f2fe] px-3 text-[13px] font-semibold text-[#0369a1] transition hover:bg-[#bae6fd] dark:border-sky-900 dark:bg-sky-950/50 dark:text-sky-300"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenCloseWeek?.(r.periodAnchor);
                          }}
                        >
                          <PenLine className="h-3.5 w-3.5 shrink-0" aria-hidden />
                          {settledSignedLabel(false)}
                        </button>
                      )}
                      <OverpaidChip amount={overpaid} />
                      {Math.abs(Number(r.cashSourceMismatch) || 0) > 0.5 ? (
                        <span className="max-w-[260px] whitespace-normal text-[12px] leading-4 text-[#b45309]">
                          Cash source differs by {jd(r.cashSourceMismatch)}. Pay still works; accept it when the week is closed.
                        </span>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
            {padBottom > 0 ? (
              <tr aria-hidden>
                <td colSpan={COL_SPAN} style={{ height: padBottom, padding: 0, border: 0 }} />
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
