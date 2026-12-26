import { useMemo, useState } from 'react';
import { ChevronDown, MoreHorizontal, Undo2, User } from 'lucide-react';
import { PhoneRow } from '../../business-finance/PhoneRow';
import { PhoneActionSheet, type PhoneSheetAction } from '../../drivers/look/PhoneActionSheet';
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
import { DriverAvatar, StateEmpty, StateLoading, jd, moneyTone, rowBtn } from './settlementsLook';

/** "bank_transfer" → "Bank transfer". */
export function methodLabel(method?: string | null): string {
  const s = String(method || '').replace(/_/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

const card = 'overflow-hidden rounded-[20px] border border-[#e9ecf5] bg-white shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)]';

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

/** Who a payment is for: tap to open the driver. */
export function PhoneDriver({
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
      className="flex min-h-12 w-full min-w-0 items-center gap-3 text-left disabled:cursor-default"
      onClick={() => row.driverId && onOpenDriver?.(row.driverId)}
      disabled={!row.driverId}
    >
      <DriverAvatar id={row.driverId || row.driverName || row.id} name={row.driverName || row.driverId || '?'} size={40} />
      <span className="min-w-0">
        <span className="block truncate text-[15px] font-bold leading-5 text-[#0b1026] dark:text-slate-50">
          {row.driverName || row.driverId || 'Unknown driver'}
        </span>
        <span className="mt-0.5 block text-[13px] leading-[18px] text-[#64748b] dark:text-slate-400">{sub}</span>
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
  const [menuFor, setMenuFor] = useState<SettlementMovementRow | null>(null);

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
      <ul className="space-y-3">
        {rows.map((row) => (
          <li key={row.id}>
            <div className={cn(card, 'p-3')}>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <PhoneDriver
                    row={row}
                    onOpenDriver={onOpenDriver}
                    sub={[movementWeekLabel(row), movementKindLabel(row.kind), methodLabel(row.method)].filter(Boolean).join(' · ')}
                  />
                </div>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className={cn('text-[15px] font-bold leading-5 tabular-nums', amountTone)}>{jd(row.amount)}</span>
                  <MovementStatusChip status={row.status || 'Pending'} />
                </span>
              </div>
              {String(row.status || '').toLowerCase() === 'pending' ? (
                <p className="mt-1 text-[13px] leading-[18px] text-[#64748b]">The statement clears this too</p>
              ) : null}
              <div className="mt-2 grid grid-cols-2 gap-3">
                {String(row.status || '').toLowerCase() === 'pending' ? (
                  <button type="button" className={cn(rowBtn.soft, '!h-12 w-full')} onClick={() => onVerify?.(row)}>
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
            </div>
          </li>
        ))}
      </ul>
    );
  }

  const menu: PhoneSheetAction[] = menuFor
    ? [
        ...(onOpenDriver && menuFor.driverId
          ? [{ key: 'driver', label: 'Open driver', icon: <User className="h-5 w-5" />, tint: 'bg-[#e0e7ff] text-[#4f46e5]', onSelect: () => onOpenDriver(menuFor.driverId as string) }]
          : []),
        ...(onRequestUndo
          ? [{ key: 'undo', label: 'Undo', icon: <Undo2 className="h-5 w-5" />, tint: 'bg-[#ffe4e6] text-[#e11d48]', danger: true, onSelect: () => onRequestUndo(menuFor) }]
          : []),
      ]
    : [];

  return (
    <>
    <ul className="space-y-3">
      {groups.map(([anchor, list]) => {
        const open = !closed.has(anchor);
        const label = anchor === '_none' ? 'Untagged week' : weekLabel(anchor, periodEndForAnchor(anchor));
        const total = list.reduce((s, r) => s + Math.abs(Number(r.amount) || 0), 0);
        const cash = mode === 'collect' && anchor !== '_none' ? weekCashByAnchor?.[anchor] : undefined;
        const n = list.length;
        return (
          <li key={anchor}>
            <div className={card}>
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
                className="flex min-h-12 w-full items-center gap-3 bg-[#f5f6fe] px-4 py-2 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-bold leading-5 text-[#0b1026] dark:text-slate-50">{label}</span>
                  <span className="block text-[13px] leading-[18px] tabular-nums text-[#475569] dark:text-slate-400">
                    {mode === 'pay' ? `${n} payout${n !== 1 ? 's' : ''}` : `${n} receipt${n !== 1 ? 's' : ''}`} · {jd(total)}
                  </span>
                  {cash ? <WeekCashLine cash={cash} className="!gap-y-0 !text-[13px] !leading-[18px]" /> : null}
                </span>
                <ChevronDown className={cn('h-5 w-5 shrink-0 text-[#475569] transition-transform', open && 'rotate-180')} aria-hidden />
              </button>
              {open ? (
                <ul className="divide-y divide-[#f0f2f8]">
                  {list.map((row) => (
                    <li key={row.id}>
                      <PhoneRow
                        lead={<DriverAvatar id={row.driverId || row.driverName || row.id} name={row.driverName || row.driverId || '?'} size={36} />}
                        title={row.driverName || row.driverId || 'Unknown driver'}
                        sub={[movementDateLabel(row.date), movementKindLabel(row.kind), methodLabel(row.method)].filter(Boolean).join(' · ')}
                        value={jd(row.amount)}
                        valueClass={mode === 'collect' ? moneyTone.good : amountTone}
                        under={<MovementStatusChip status={row.status} />}
                        trail={
                          <button
                            type="button"
                            aria-label={`More actions for ${row.driverName || 'this payment'}, ${jd(row.amount)}`}
                            onClick={() => setMenuFor(row)}
                            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[#475569]"
                          >
                            <MoreHorizontal className="h-5 w-5" aria-hidden />
                          </button>
                        }
                      />
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
    <PhoneActionSheet
      open={menuFor != null}
      onOpenChange={(o) => !o && setMenuFor(null)}
      title={menuFor ? `${menuFor.driverName || 'Payment'} · ${jd(menuFor.amount)}` : 'Payment'}
      actions={menu}
    />
    </>
  );
}
