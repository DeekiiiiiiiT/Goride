import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { useWindowedRows } from './useWindowedRows';
import { periodEndForAnchor } from '@roam/finance-core';
import type { WeekCashSummary } from '../../../utils/settlementWeekCashSummary';
import { cn } from '../../ui/utils';
import { Textarea } from '../../ui/textarea';
import {
  ConfirmPopup,
  DriverAvatar,
  MChip,
  StateEmpty,
  StateLoading,
  headingFont,
  jd,
  labelCls,
  moneyTone,
  rowBtn,
  tableCls,
} from './settlementsLook';

export function weekLabel(anchor: string, end: string) {
  try {
    return `${format(parseISO(`${anchor}T12:00:00`), 'MMM d')} – ${format(parseISO(`${end}T12:00:00`), 'MMM d, yyyy')}`;
  } catch {
    return `${anchor} – ${end}`;
  }
}

function ymdKey(value: unknown): string {
  return String(value || '').slice(0, 10);
}

/** "Nov 2 – Nov 8, 2026" for a movement (end derived when it collapsed to Monday). */
export function movementWeekLabel(row: { periodAnchor?: string; periodEnd?: string }): string {
  const start = ymdKey(row.periodAnchor);
  if (!start) return '—';
  const rawEnd = ymdKey(row.periodEnd || start);
  const end = !rawEnd || rawEnd === start ? periodEndForAnchor(start) : rawEnd;
  return weekLabel(start, end);
}

/** "6 Nov 2026" from a yyyy-MM-dd (or ISO) date. */
export function movementDateLabel(value?: string): string {
  if (!value) return '—';
  try {
    return format(parseISO(`${String(value).slice(0, 10)}T12:00:00`), 'd MMM yyyy');
  } catch {
    return String(value).slice(0, 10);
  }
}

/** Plain words for a movement kind. */
export function movementKindLabel(kind?: string): string {
  const k = String(kind || '').toLowerCase();
  if (k === 'collect' || k === 'cash' || k === 'cash_receipt') return 'Cash receipt';
  if (k === 'pay' || k === 'payout') return 'Payout';
  if (k === 'write_off') return 'Write-off';
  if (k === 'reverse') return 'Undo';
  if (k === 'verify') return 'Bank clear';
  if (!k) return 'Movement';
  const s = k.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Status chip: Pending = violet, Cleared / Verified = sky (Stitch), Failed = rose. */
export function MovementStatusChip({ status }: { status?: string }) {
  const s = String(status || 'Cleared');
  const k = s.toLowerCase();
  const label = s.charAt(0).toUpperCase() + s.slice(1);
  if (k === 'pending') return <MChip tone="violet">{label}</MChip>;
  if (k === 'failed' || k === 'rejected' || k === 'reversed') return <MChip tone="rose">{label}</MChip>;
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#e0f2fe] px-2.5 py-0.5 text-[13px] font-semibold leading-5 text-[#0369a1] dark:bg-sky-950/50 dark:text-sky-300">
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

/** Kind pill: soft lavender, never wraps. */
export function KindPill({ kind }: { kind?: string }) {
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[#eef0fb] px-3 py-0.5 text-[13px] font-medium leading-6 text-[#0b1026] dark:bg-slate-800 dark:text-slate-200">
      {movementKindLabel(kind)}
    </span>
  );
}

/** Passenger / Returned / Still held for a week (Cash logged). */
export function WeekCashLine({ cash, className }: { cash: WeekCashSummary; className?: string }) {
  return (
    <p className={cn('flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[14px] tabular-nums leading-5', className)}>
      <span className="text-[#475569] dark:text-slate-300">
        Passenger <span className="font-semibold text-[#0b1026] dark:text-slate-100">{jd(cash.passenger)}</span>
      </span>
      <span aria-hidden className="text-[#cbd5e1] max-md:hidden">
        ·
      </span>
      <span className={cn('font-medium', moneyTone.good)}>Returned {jd(cash.returned)}</span>
      <span aria-hidden className="text-[#cbd5e1] max-md:hidden">
        ·
      </span>
      <span className={cn('font-medium', moneyTone.held)}>Still held {jd(cash.stillHeld)}</span>
    </p>
  );
}

/** Unified Done-tab movement row (pay + collect). */
export type SettlementMovementRow = {
  id: string;
  kind: 'collect' | 'pay' | 'write_off' | 'reverse' | 'verify' | string;
  driverId?: string;
  driverName?: string;
  amount: number;
  method?: string;
  status?: string;
  date?: string;
  periodAnchor?: string;
  periodEnd?: string;
  reference?: string;
  description?: string;
  approvalState?: string;
  /** Legacy dual-write / pre-migration transaction id when reversing via bridge. */
  sourceTransactionId?: string;
  metadata?: Record<string, unknown> | null;
};

export type MovementHistoryTableProps = {
  rows: SettlementMovementRow[];
  mode?: 'collect' | 'pay' | 'all';
  onOpenDriver?: (driverId: string) => void;
  onVerify?: (row: SettlementMovementRow) => void;
  /** Called after operator confirms undo with a required reason. */
  onUndo: (row: SettlementMovementRow, reason: string) => void;
  /** Optional external reason dialog — when provided, parent owns the dialog. */
  onRequestUndo?: (row: SettlementMovementRow) => void;
  /** Collect: passenger / returned / still held by week (Cash logged tab). */
  weekCashByAnchor?: Record<string, WeekCashSummary>;
  /** First load still running: placeholder rows instead of the empty message. */
  loading?: boolean;
};

function groupByPeriod(rows: SettlementMovementRow[]) {
  const map = new Map<
    string,
    { key: string; label: string; total: number; rows: SettlementMovementRow[] }
  >();
  for (const row of rows) {
    const start = ymdKey(row.periodAnchor);
    const rawEnd = ymdKey(row.periodEnd || start);
    // If end collapsed to Monday (movements API), derive Sunday for the label.
    const end = start && (!rawEnd || rawEnd === start) ? periodEndForAnchor(start) : rawEnd;
    const key = start || '_none';
    const label = start ? weekLabel(start, end || start) : 'Untagged week';
    let g = map.get(key);
    if (!g) {
      g = { key, label, total: 0, rows: [] };
      map.set(key, g);
    }
    g.rows.push(row);
    g.total += Math.abs(Number(row.amount) || 0);
  }
  return [...map.values()].sort((a, b) => b.key.localeCompare(a.key));
}

const COLS = 8;

/**
 * Cash logged / Paid out history (collect + pay movements), grouped by Settlement Week.
 * Awaiting clear (onVerify given) shows one flat row per movement, as in Stitch.
 */
export function MovementHistoryTable({
  rows,
  mode = 'all',
  onOpenDriver,
  onVerify,
  onUndo,
  onRequestUndo,
  weekCashByAnchor,
  loading = false,
}: MovementHistoryTableProps) {
  const groups = useMemo(() => groupByPeriod(rows), [rows]);
  const flat = Boolean(onVerify);
  const emptyCopy = flat
    ? 'After you Collect or Pay by bank, it waits here until the bank confirms it cleared.'
    : mode === 'pay'
      ? 'No cleared payouts in this range.'
      : mode === 'collect'
        ? 'No cash logged in this range. Log cash receipts show here by Settlement Week.'
        : 'No cash collections or payouts in this range.';
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [undoTarget, setUndoTarget] = useState<SettlementMovementRow | null>(null);
  const [undoReason, setUndoReason] = useState('');

  // N-12: flatten period headers + expanded children, then window (no MAX_SAFE_INTEGER bandage).
  type FlatItem =
    | { kind: 'header'; group: (typeof groups)[number] }
    | { kind: 'row'; groupKey: string; row: SettlementMovementRow };

  const flatItems = useMemo((): FlatItem[] => {
    const out: FlatItem[] = [];
    if (flat) {
      for (const g of groups) for (const row of g.rows) out.push({ kind: 'row', groupKey: g.key, row });
      return out;
    }
    for (const g of groups) {
      out.push({ kind: 'header', group: g });
      if (expanded.has(g.key)) {
        for (const row of g.rows) out.push({ kind: 'row', groupKey: g.key, row });
      }
    }
    return out;
  }, [groups, expanded, flat]);

  const { visible, padTop, padBottom, windowed, onScroll, maxHeightClass } =
    useWindowedRows(flatItems);

  const toggle = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const requestUndo = (row: SettlementMovementRow) => {
    if (onRequestUndo) {
      onRequestUndo(row);
      return;
    }
    setUndoTarget(row);
    setUndoReason('');
  };

  const confirmUndo = () => {
    if (!undoTarget) return;
    const reason = undoReason.trim();
    if (!reason) return;
    onUndo(undoTarget, reason);
    setUndoTarget(null);
    setUndoReason('');
  };

  const amountTone = mode === 'pay' ? moneyTone.fleet : mode === 'collect' ? moneyTone.held : moneyTone.ink;
  const countWord = (n: number) =>
    mode === 'pay' ? `${n} payout${n !== 1 ? 's' : ''}` : `${n} receipt${n !== 1 ? 's' : ''}`;

  const undoDialog = !onRequestUndo ? (
    <ConfirmPopup
      open={!!undoTarget}
      onOpenChange={(o) => !o && setUndoTarget(null)}
      title="Undo this movement?"
      confirmLabel="Undo"
      danger
      confirmDisabled={!undoReason.trim()}
      onConfirm={confirmUndo}
      testId="movement-undo"
    >
      <p>This posts a reversal. The original record stays. A reason is needed.</p>
      <div>
        <label htmlFor="undo-reason" className={labelCls}>
          Reason
        </label>
        <Textarea
          id="undo-reason"
          value={undoReason}
          onChange={(e) => setUndoReason(e.target.value)}
          placeholder="Why is this being reversed?"
          rows={3}
          className="min-h-[96px] rounded-[14px] border-[1.5px] border-[#d7dbe8] text-[15px]"
        />
      </div>
    </ConfirmPopup>
  ) : null;

  if (loading && groups.length === 0) return <StateLoading label="Loading payments…" />;
  if (groups.length === 0) {
    return (
      <>
        <StateEmpty
          icon={flat ? 'hourglass_empty' : 'receipt_long'}
          title={flat ? 'Nothing awaiting bank clear' : mode === 'pay' ? 'No payouts yet' : mode === 'collect' ? 'No cash logged yet' : 'Nothing here yet'}
          message={emptyCopy}
        />
        {undoDialog}
      </>
    );
  }

  return (
    <>
      <div className={tableCls.wrap}>
        <div
          className={cn(tableCls.scroll, 'overflow-y-auto', maxHeightClass)}
          onScroll={windowed ? onScroll : undefined}
        >
          <table className={tableCls.table}>
            <thead className={cn(tableCls.head, 'sticky top-0 z-10')}>
              <tr>
                {!flat ? <th className={cn(tableCls.th, 'w-14 !pr-0')} aria-label="Open week" /> : null}
                <th className={tableCls.th}>Driver</th>
                <th className={tableCls.th}>{flat ? 'Week' : 'Date'}</th>
                <th className={tableCls.th}>Kind</th>
                <th className={cn(tableCls.th, 'text-right')}>Amount</th>
                <th className={tableCls.th}>Method</th>
                <th className={tableCls.th}>Status</th>
                <th className={cn(tableCls.th, 'text-right')}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {padTop > 0 ? (
                <tr aria-hidden>
                  <td colSpan={COLS} style={{ height: padTop, padding: 0, border: 0 }} />
                </tr>
              ) : null}
              {visible.map((item) => {
                if (item.kind === 'header') {
                  const g = item.group;
                  const open = expanded.has(g.key);
                  const cash = mode === 'collect' ? weekCashByAnchor?.[g.key] : undefined;
                  return (
                    <tr
                      key={`h:${g.key}`}
                      className="cursor-pointer border-t border-[#eef0f6] bg-white hover:bg-[#f8f9fe] dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/60"
                      tabIndex={0}
                      aria-expanded={open}
                      onClick={() => toggle(g.key)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggle(g.key);
                        }
                      }}
                    >
                      <td className={cn(tableCls.td, '!pr-0 align-top')}>
                        <span className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[#475569] dark:text-slate-300">
                          {open ? <ChevronDown className="h-5 w-5" aria-hidden /> : <ChevronRight className="h-5 w-5" aria-hidden />}
                        </span>
                      </td>
                      <td colSpan={5} className={cn(tableCls.td, 'align-top')}>
                        <p className="text-[18px] font-bold leading-7 text-[#0b1026] dark:text-slate-50" style={headingFont}>
                          {g.label}
                        </p>
                        {cash ? <WeekCashLine cash={cash} className="mt-1" /> : null}
                      </td>
                      <td
                        colSpan={2}
                        className={cn(tableCls.td, 'whitespace-nowrap text-right align-top text-[15px] font-semibold tabular-nums text-[#0b1026] dark:text-slate-100')}
                      >
                        {countWord(g.rows.length)} · {jd(g.total)}
                      </td>
                    </tr>
                  );
                }
                const row = item.row;
                const st = String(row.status || '').toLowerCase();
                return (
                  <tr key={row.id} className={cn(tableCls.row, !flat && 'bg-[#fbfbff] dark:bg-slate-900/60')}>
                    {!flat ? <td className={cn(tableCls.td, '!pr-0')} /> : null}
                    <td className={tableCls.td}>
                      <button
                        type="button"
                        className="inline-flex min-h-[44px] items-center gap-3 rounded-xl text-left font-semibold text-[#0b1026] hover:text-[#4f46e5] disabled:cursor-default dark:text-slate-100"
                        onClick={() => row.driverId && onOpenDriver?.(row.driverId)}
                        disabled={!row.driverId}
                      >
                        <DriverAvatar id={row.driverId || row.driverName || row.id} name={row.driverName || row.driverId || '?'} size={40} />
                        <span className="truncate">{row.driverName || row.driverId || '—'}</span>
                      </button>
                    </td>
                    <td className={cn(tableCls.td, 'whitespace-nowrap text-[#475569] dark:text-slate-300')}>
                      {flat ? movementWeekLabel(row) : movementDateLabel(row.date)}
                    </td>
                    <td className={tableCls.td}>
                      <KindPill kind={row.kind} />
                    </td>
                    <td className={cn(tableCls.td, 'whitespace-nowrap text-right font-semibold tabular-nums', amountTone)}>{jd(row.amount)}</td>
                    <td className={cn(tableCls.td, 'whitespace-nowrap text-[#475569] dark:text-slate-300')}>{row.method || '—'}</td>
                    <td className={tableCls.td}>
                      <MovementStatusChip status={row.status} />
                      {onVerify && st === 'pending' ? (
                        <p className="mt-1 text-[13px] leading-[18px] text-[#64748b] dark:text-slate-400">The statement clears this too</p>
                      ) : null}
                    </td>
                    <td className={cn(tableCls.td, 'text-right')}>
                      <div className="flex flex-nowrap justify-end gap-2">
                        {onVerify && st !== 'verified' && st !== 'cleared' ? (
                          <button type="button" className={rowBtn.secondary} onClick={() => onVerify(row)}>
                            Verify clear
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className={flat ? rowBtn.danger : rowBtn.secondary}
                          title="Undo — needs a reason"
                          onClick={() => requestUndo(row)}
                        >
                          Undo
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {padBottom > 0 ? (
                <tr aria-hidden>
                  <td colSpan={COLS} style={{ height: padBottom, padding: 0, border: 0 }} />
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
      {undoDialog}
    </>
  );
}
