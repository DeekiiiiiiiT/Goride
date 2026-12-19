import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { periodEndForAnchor } from '@roam/finance-core';
import type { WeekCashSummary } from '../../../utils/settlementWeekCashSummary';
import { cn } from '../../ui/utils';
import {
  MovementStatusChip,
  WeekCashLine,
  movementDateLabel,
  movementKindLabel,
  movementWeekLabel,
  weekLabel,
  type SettlementMovementRow,
} from './MovementHistoryTable';
import { DriverAvatar, MCard, StateEmpty, StateLoading, headingFont, jd, moneyTone, rowBtn } from './settlementsLook';

export type MovementHistoryListProps = {
  rows: SettlementMovementRow[];
  mode?: 'collect' | 'pay' | 'all';
  onOpenDriver?: (driverId: string) => void;
  onVerify?: (row: SettlementMovementRow) => void;
  onRequestUndo?: (row: SettlementMovementRow) => void;
  emptyTitle?: string;
  emptyHint?: string;
  /** Collect: passenger / returned / held by week. */
  weekCashByAnchor?: Record<string, WeekCashSummary>;
  /** First load still running: placeholder cards instead of the empty message. */
  loading?: boolean;
};

function DriverButton({
  row,
  onOpenDriver,
  sub,
}: {
  row: SettlementMovementRow;
  onOpenDriver?: (driverId: string) => void;
  sub: string;
}) {
  return (
    <button
      type="button"
      className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default"
      onClick={() => row.driverId && onOpenDriver?.(row.driverId)}
      disabled={!row.driverId}
    >
      <DriverAvatar id={row.driverId || row.driverName || row.id} name={row.driverName || row.driverId || '?'} size={48} />
      <span className="min-w-0">
        <span className="block truncate text-[17px] font-bold leading-6 text-[#0b1026] dark:text-slate-50" style={headingFont}>
          {row.driverName || row.driverId || 'Unknown driver'}
        </span>
        <span className="block text-[14px] leading-5 text-[#475569] dark:text-slate-400">{sub}</span>
      </span>
    </button>
  );
}

/** Phone cards for Awaiting clear (flat) and Cash logged / Paid out (grouped by week). */
export function MovementHistoryList({
  rows,
  mode = 'all',
  onOpenDriver,
  onVerify,
  onRequestUndo,
  emptyTitle = 'Nothing here yet',
  emptyHint = 'Movements will show up after you Collect or Pay.',
  weekCashByAnchor,
  loading = false,
}: MovementHistoryListProps) {
  const flat = Boolean(onVerify);
  const [closed, setClosed] = useState<Set<string>>(() => new Set());

  const groups = useMemo(() => {
    const map = new Map<string, SettlementMovementRow[]>();
    for (const row of rows) {
      const a = String(row.periodAnchor || '').slice(0, 10) || '_none';
      const list = map.get(a) ?? [];
      list.push(row);
      map.set(a, list);
    }
    return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [rows]);

  if (rows.length === 0 && loading) {
    return <StateLoading label="Loading payments…" />;
  }

  if (rows.length === 0) {
    return <StateEmpty icon={flat ? 'hourglass_empty' : 'receipt_long'} title={emptyTitle} message={emptyHint} />;
  }

  const amountTone = mode === 'pay' ? moneyTone.fleet : mode === 'collect' ? moneyTone.held : moneyTone.ink;

  if (flat) {
    return (
      <ul className="space-y-4">
        {rows.map((row) => (
          <li key={row.id}>
            <MCard className="!p-5">
              <div className="flex items-start justify-between gap-3">
                <DriverButton
                  row={row}
                  onOpenDriver={onOpenDriver}
                  sub={`${movementWeekLabel(row)} · ${movementKindLabel(row.kind)}`}
                />
                <MovementStatusChip status={row.status || 'Pending'} />
              </div>
              <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#eef0f6] pt-4 dark:border-slate-800">
                <span className="min-w-0 truncate text-[15px] text-[#475569] dark:text-slate-300">{row.method || '—'}</span>
                <span className={cn('shrink-0 text-[24px] font-extrabold tabular-nums', amountTone)} style={headingFont}>
                  {jd(row.amount)}
                </span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3">
                {String(row.status || '').toLowerCase() === 'pending' ? (
                  <button type="button" className={cn(rowBtn.secondary, '!h-12 w-full')} onClick={() => onVerify?.(row)}>
                    Verify clear
                  </button>
                ) : (
                  <span />
                )}
                {onRequestUndo ? (
                  <button type="button" className={cn(rowBtn.danger, '!h-12 w-full')} onClick={() => onRequestUndo(row)}>
                    Undo
                  </button>
                ) : null}
              </div>
            </MCard>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <ul className="space-y-4">
      {groups.map(([anchor, list]) => {
        const open = !closed.has(anchor);
        const label = anchor === '_none' ? 'Untagged week' : weekLabel(anchor, periodEndForAnchor(anchor));
        const total = list.reduce((s, r) => s + Math.abs(Number(r.amount) || 0), 0);
        const cash = mode === 'collect' && anchor !== '_none' ? weekCashByAnchor?.[anchor] : undefined;
        const n = list.length;
        return (
          <li key={anchor}>
            <MCard className="!p-5">
              <button
                type="button"
                aria-expanded={open}
                onClick={() =>
                  setClosed((prev) => {
                    const next = new Set(prev);
                    if (next.has(anchor)) next.delete(anchor);
                    else next.add(anchor);
                    return next;
                  })
                }
                className="flex min-h-[44px] w-full items-center justify-between gap-3 text-left"
              >
                <span className="text-[20px] font-bold leading-7 text-[#0b1026] dark:text-slate-50" style={headingFont}>
                  {label}
                </span>
                <ChevronDown className={cn('h-5 w-5 shrink-0 text-[#475569] transition-transform', open && 'rotate-180')} aria-hidden />
              </button>
              {cash ? <WeekCashLine cash={cash} className="mt-2" /> : null}
              <p className="mt-2 text-right text-[14px] tabular-nums text-[#475569] dark:text-slate-400">
                {mode === 'pay' ? `${n} payout${n !== 1 ? 's' : ''}` : `${n} receipt${n !== 1 ? 's' : ''}`} · {jd(total)}
              </p>
              {open ? (
                <ul className="mt-3 space-y-3">
                  {list.map((row) => (
                    <li key={row.id} className="rounded-2xl bg-[#f5f6fe] p-4 dark:bg-slate-800/60">
                      <div className="flex items-start justify-between gap-3">
                        <DriverButton
                          row={row}
                          onOpenDriver={onOpenDriver}
                          sub={`${movementDateLabel(row.date)} · ${movementKindLabel(row.kind)}${row.method ? ` · ${row.method}` : ''}`}
                        />
                        <MovementStatusChip status={row.status} />
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-3">
                        <span className={cn('text-[22px] font-extrabold tabular-nums', mode === 'collect' ? moneyTone.good : amountTone)} style={headingFont}>
                          {jd(row.amount)}
                        </span>
                        {onRequestUndo ? (
                          <button type="button" className={rowBtn.danger} onClick={() => onRequestUndo(row)}>
                            Undo
                          </button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
            </MCard>
          </li>
        );
      })}
    </ul>
  );
}
