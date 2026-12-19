import { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, ChevronDown, ChevronRight } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { Checkbox } from '../../ui/checkbox';
import { cn } from '../../ui/utils';
import { agingBucket, daysOverdue, type AgingBucket } from '../../../utils/settlementAging';
import { resolvePayQueueOwed } from '../../../utils/driverSettlementsPayAmount';
import {
  isSettlementPeriodEnded,
  settlementPeriodOpenMessage,
} from '../../../utils/settlementPeriodGate';
import type { SettlementQueueRow } from '../../../hooks/useSettlementQueue';
import { useWindowedRows } from './useWindowedRows';
import { DriverAvatar, MChip, StateEmpty, StateLoading, jd, moneyTone, rowBtn, tableCls } from './settlementsLook';

function weekActionable(r: Pick<SettlementQueueRow, 'periodAnchor' | 'periodEnd'>): boolean {
  return isSettlementPeriodEnded({
    periodAnchor: r.periodAnchor,
    periodEnd: r.periodEnd,
  });
}

function weekOpenTitle(r: Pick<SettlementQueueRow, 'periodAnchor' | 'periodEnd'>): string | undefined {
  if (weekActionable(r)) return undefined;
  return settlementPeriodOpenMessage({
    periodAnchor: r.periodAnchor,
    periodEnd: r.periodEnd,
  });
}

/** Unlock missing → residual still provisional (informational; does not block Log Cash). */
function collectProvisional(r: Pick<SettlementQueueRow, 'moneyUnlocked'>): boolean {
  return r.moneyUnlocked !== true;
}

/** Close Week freeze — no money movements until reopen. */
function periodFrozenBlocked(r: Pick<SettlementQueueRow, 'periodFrozen'>): boolean {
  return r.periodFrozen === true;
}

const FROZEN_TITLE = 'This week is closed.';
const SEAL_BROKEN_TITLE =
  'Seal broken — close hash no longer matches; reopen on Close Week before Log Cash / Pay';

/** Short action-oriented chip labels — what to do, not only state. */
const CHIP_OPEN = 'Week still open — Log cash allowed';
const CHIP_PROVISIONAL = 'Fuel/tolls provisional — Log cash OK';
const CHIP_CLOSED = 'Reopen on Close Week';
const CHIP_SEAL_BROKEN = 'Seal broken — reopen';

function sealBroken(r: Pick<SettlementQueueRow, 'sealBroken'>): boolean {
  return r.sealBroken === true;
}

/** Hard block reason for disabled actions (not unlock — unlock is informational). */
export function settlementRowBlockReason(
  r: Pick<
    SettlementQueueRow,
    'periodAnchor' | 'periodEnd' | 'moneyUnlocked' | 'periodFrozen' | 'sealBroken'
  >,
  mode: 'collect' | 'pay',
): string | undefined {
  return actionTitle(r, mode);
}

export function actionTitle(
  r: Pick<
    SettlementQueueRow,
    'periodAnchor' | 'periodEnd' | 'moneyUnlocked' | 'periodFrozen' | 'sealBroken'
  >,
  mode: 'collect' | 'pay',
): string | undefined {
  if (sealBroken(r)) return SEAL_BROKEN_TITLE;
  if (periodFrozenBlocked(r)) return FROZEN_TITLE;
  // Collect / Log Cash: open week + unlock are not hard blocks (receipt-first).
  // Over-collect / stale residual are soft server guards (reason / reload) — not unlock dialogs.
  if (mode === 'pay') return weekOpenTitle(r);
  return undefined;
}

function blockReasonChip(
  r: Pick<
    SettlementQueueRow,
    'periodAnchor' | 'periodEnd' | 'moneyUnlocked' | 'periodFrozen' | 'sealBroken'
  >,
  mode: 'collect' | 'pay',
): { label: string; className: string } | undefined {
  if (sealBroken(r)) {
    return { label: CHIP_SEAL_BROKEN, className: 'text-[#be123c]' };
  }
  if (periodFrozenBlocked(r)) {
    return { label: CHIP_CLOSED, className: 'text-[#475569]' };
  }
  if (mode === 'collect' && collectProvisional(r)) {
    return { label: CHIP_PROVISIONAL, className: 'text-[#b45309]' };
  }
  if (mode === 'collect' && !weekActionable(r)) {
    return { label: CHIP_OPEN, className: 'text-[#b45309]' };
  }
  if (mode === 'pay' && !weekActionable(r)) {
    return { label: CHIP_OPEN, className: 'text-[#b45309]' };
  }
  return undefined;
}

/** U-3: Closed / Seal broken badge before Pay fails. */
export function sealHealthBadge(
  r: Pick<SettlementQueueRow, 'periodFrozen' | 'sealBroken'>,
): { label: string; className: 'rose' | 'neutral' } | undefined {
  if (sealBroken(r)) {
    return {
      label: 'Seal broken',
      className: 'rose',
    };
  }
  if (periodFrozenBlocked(r)) {
    return {
      label: 'Closed',
      className: 'neutral',
    };
  }
  return undefined;
}

function blockReasonDomId(scope: string, key: string): string {
  return `sq-block-${scope}-${key.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

/** Log Cash (Collect): any non-frozen, seal-intact week — unlock / week-ended not required. */
export function canCollect(
  r: Pick<
    SettlementQueueRow,
    'periodAnchor' | 'periodEnd' | 'moneyUnlocked' | 'periodFrozen' | 'sealBroken'
  >,
): boolean {
  return !periodFrozenBlocked(r) && !sealBroken(r);
}

export function canPay(
  r: Pick<SettlementQueueRow, 'periodAnchor' | 'periodEnd' | 'periodFrozen' | 'sealBroken'>,
): boolean {
  return weekActionable(r) && !periodFrozenBlocked(r) && !sealBroken(r);
}

/** Row label: before-share float vs residual after share (driver-share-first). */
export function collectKindLabel(r: Pick<SettlementQueueRow, 'collectKind'>): string {
  return r.collectKind === 'cash_held' ? 'Cash held (before share)' : 'Driver owes (after share)';
}

const MONEY = (n: number | null | undefined) => jd(n);

export function settlementWeekLabel(anchor: string, end: string) {
  try {
    return `${format(parseISO(`${anchor}T12:00:00`), 'MMM d')} – ${format(parseISO(`${end}T12:00:00`), 'MMM d, yyyy')}`;
  } catch {
    return `${anchor} – ${end}`;
  }
}

function weekLabel(anchor: string, end: string) {
  return settlementWeekLabel(anchor, end);
}

export function settlementRowKey(r: Pick<SettlementQueueRow, 'driverId' | 'periodAnchor'>) {
  return `${r.driverId}|${r.periodAnchor}`;
}

function rowKey(r: Pick<SettlementQueueRow, 'driverId' | 'periodAnchor'>) {
  return settlementRowKey(r);
}

export function settlementQueueOwedMajor(r: SettlementQueueRow, mode: 'collect' | 'pay'): number {
  // Pay: settlementAmount is already residual — ignore amountOwed so a bad queue cannot understate.
  if (mode === 'pay') return resolvePayQueueOwed(r);
  if (r.amountOwed != null && Number.isFinite(r.amountOwed)) return Math.max(0, Number(r.amountOwed));
  if (r.amountOwedMinor != null) return Math.max(0, (Number(r.amountOwedMinor) || 0) / 100);
  return Math.max(0, Math.abs(Number(r.settlementAmount) || 0));
}

/** @deprecated Prefer settlementQueueOwedMajor — kept for local call sites. */
function owedMajor(r: SettlementQueueRow, mode: 'collect' | 'pay'): number {
  return settlementQueueOwedMajor(r, mode);
}

export const AGING_TONE: Record<AgingBucket, 'emerald' | 'amber' | 'rose'> = {
  '0-30': 'emerald',
  '31-60': 'amber',
  '61-90': 'rose',
  '90+': 'rose',
};

/** Aging chip (0-30 / 31-60 / 61-90 / 90+ days since the week ended). */
export function AgingBucketChip({ bucket }: { bucket: AgingBucket }) {
  return <MChip tone={AGING_TONE[bucket]}>{bucket}</MChip>;
}

export type DriverRollup = {
  driverId: string;
  driverName?: string;
  /** Total exposure (driverOwes + cashHeld in collect; fleet owes in pay). */
  owed: number;
  /** Collect: residual after share. */
  driverOwes: number;
  /** Collect: passenger cash still with driver (before share). */
  cashHeld: number;
  oldestPeriodEnd: string;
  oldestPeriodAnchor: string;
  weekCount: number;
  /** Collect week counts by kind (U-2). */
  collectWeekCount: number;
  cashHeldWeekCount: number;
  aging: AgingBucket;
  weeks: SettlementQueueRow[];
};

export function isCashHeldRow(r: Pick<SettlementQueueRow, 'collectKind'>): boolean {
  return r.collectKind === 'cash_held';
}

/** U-2: "6 collect · 2 cash held" when kinds mix. */
function weeksCountLabel(g: DriverRollup, mode: 'collect' | 'pay'): string {
  if (mode !== 'collect') return String(g.weekCount);
  const a = g.collectWeekCount;
  const b = g.cashHeldWeekCount;
  if (a > 0 && b > 0) return `${a} collect · ${b} cash held`;
  if (b > 0 && a === 0) return `${b} cash held`;
  if (a > 0) return `${a} collect`;
  return String(g.weekCount);
}

export function buildDriverRollups(rows: SettlementQueueRow[], mode: 'collect' | 'pay'): DriverRollup[] {
  const map = new Map<string, DriverRollup>();
  for (const r of rows) {
    const owed = owedMajor(r, mode);
    let g = map.get(r.driverId);
    if (!g) {
      g = {
        driverId: r.driverId,
        driverName: r.driverName,
        owed: 0,
        driverOwes: 0,
        cashHeld: 0,
        oldestPeriodEnd: r.periodEnd,
        oldestPeriodAnchor: r.periodAnchor,
        weekCount: 0,
        collectWeekCount: 0,
        cashHeldWeekCount: 0,
        aging: agingBucket(r.periodEnd),
        weeks: [],
      };
      map.set(r.driverId, g);
    }
    g.owed += owed;
    g.weekCount += 1;
    if (mode === 'collect') {
      if (isCashHeldRow(r)) {
        g.cashHeld += owed;
        g.cashHeldWeekCount += 1;
      } else {
        g.driverOwes += owed;
        g.collectWeekCount += 1;
      }
    } else {
      g.driverOwes += owed;
    }
    g.weeks.push(r);
    if (String(r.periodEnd) < String(g.oldestPeriodEnd)) {
      g.oldestPeriodEnd = r.periodEnd;
      g.oldestPeriodAnchor = r.periodAnchor;
      g.aging = agingBucket(r.periodEnd);
    }
    if (!g.driverName && r.driverName) g.driverName = r.driverName;
  }
  for (const g of map.values()) {
    g.weeks.sort((a, b) => String(b.periodAnchor).localeCompare(String(a.periodAnchor)));
  }
  return [...map.values()].sort((a, b) => {
    const age = daysOverdue(b.oldestPeriodEnd) - daysOverdue(a.oldestPeriodEnd);
    if (age) return age;
    const exposure = (b.driverOwes + b.cashHeld) - (a.driverOwes + a.cashHeld);
    if (mode === 'collect' && exposure) return exposure;
    return (a.driverName || a.driverId).localeCompare(b.driverName || b.driverId, undefined, {
      sensitivity: 'base',
    });
  });
}

export type SettlementQueueTableProps = {
  rows: SettlementQueueRow[];
  mode: 'collect' | 'pay';
  loading?: boolean;
  selected: Set<string>;
  onToggle: (key: string) => void;
  onToggleAll: () => void;
  onCollect?: (row: SettlementQueueRow) => void;
  onPay?: (row: SettlementQueueRow) => void;
  onWriteOff?: (row: SettlementQueueRow) => void;
  /** Frozen week — open Close Week guidance instead of Pay/Collect. */
  onWeekClosed?: (row: SettlementQueueRow) => void;
  onOpenDriver?: (driverId: string) => void;
  /** Default true — one row per driver with expandable weeks. */
  groupByDriver?: boolean;
  /** Totals for “showing N of M · $X of $Y”. */
  showingCount?: number;
  totalCount?: number;
  showingAmount?: number;
  totalAmount?: number;
};

export function SettlementQueueTable({
  rows,
  mode,
  loading,
  selected,
  onToggle,
  onToggleAll,
  onCollect,
  onPay,
  onWriteOff,
  onWeekClosed,
  onOpenDriver,
  groupByDriver = true,
  showingCount,
  totalCount,
  showingAmount,
  totalAmount,
}: SettlementQueueTableProps) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const rollups = useMemo(
    () => (groupByDriver ? buildDriverRollups(rows, mode) : null),
    [rows, mode, groupByDriver],
  );

  const actionableRows = useMemo(
    () => rows.filter((r) => (mode === 'collect' ? canCollect(r) : canPay(r))),
    [rows, mode],
  );
  const weekKeys = useMemo(() => actionableRows.map(rowKey), [actionableRows]);
  const allSelected = weekKeys.length > 0 && weekKeys.every((k) => selected.has(k));
  const someSelected = weekKeys.some((k) => selected.has(k)) && !allSelected;

  const footerOwed = useMemo(
    () => rows.reduce((s, r) => s + owedMajor(r, mode), 0),
    [rows, mode],
  );
  const footerDriverOwes = useMemo(
    () =>
      mode === 'collect'
        ? rows.reduce((s, r) => s + (isCashHeldRow(r) ? 0 : owedMajor(r, mode)), 0)
        : footerOwed,
    [rows, mode, footerOwed],
  );
  const footerCashHeld = useMemo(
    () =>
      mode === 'collect'
        ? rows.reduce((s, r) => s + (isCashHeldRow(r) ? owedMajor(r, mode) : 0), 0)
        : 0,
    [rows, mode],
  );

  const flatWindow = useWindowedRows(groupByDriver ? [] : rows);
  // P-5: flatten expanded rollups into a single row list, then window (fixed 52px rows).
  type FlatRollupItem =
    | { kind: 'header'; rollup: DriverRollup }
    | { kind: 'week'; rollupId: string; row: SettlementQueueRow };

  const flatRollupItems = useMemo((): FlatRollupItem[] => {
    if (!groupByDriver || !rollups?.length) return [];
    const out: FlatRollupItem[] = [];
    for (const g of rollups) {
      out.push({ kind: 'header', rollup: g });
      if (expanded.has(g.driverId)) {
        for (const r of g.weeks) out.push({ kind: 'week', rollupId: g.driverId, row: r });
      }
    }
    return out;
  }, [groupByDriver, rollups, expanded]);

  const rollupWindow = useWindowedRows(flatRollupItems);
  const windowed = groupByDriver ? rollupWindow : flatWindow;
  const colSpan = (groupByDriver ? 9 : 7) - (mode === 'collect' ? 0 : 1);

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const showN = showingCount ?? rows.length;
  const showM = totalCount ?? rows.length;
  const showX = showingAmount ?? footerOwed;
  const showY = totalAmount ?? footerOwed;

  if (loading) return <StateLoading label="Loading the cash desk…" />;
  if (rows.length === 0) {
    return (
      <StateEmpty
        icon={mode === 'collect' ? 'savings' : 'payments'}
        title={mode === 'collect' ? 'No one owes you in this period' : 'You owe no drivers in this period'}
        message="Change the period or turn on All open if you expect open weeks."
      />
    );
  }

  const check = (props: {
    checked: boolean | 'indeterminate';
    disabled?: boolean;
    onChange: () => void;
    label: string;
    describedBy?: string;
  }) => (
    <label
      className={cn('inline-flex h-11 w-11 items-center justify-center rounded-xl', props.disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-[#f5f6fe] dark:hover:bg-slate-800')}
      onClick={(e) => e.stopPropagation()}
    >
      <Checkbox
        className="h-5 w-5 rounded-md border-[1.5px] border-[#c7cde0]"
        checked={props.checked}
        disabled={props.disabled}
        onCheckedChange={props.onChange}
        aria-label={props.label}
        aria-describedby={props.describedBy}
      />
    </label>
  );

  const driverCell = (driverId: string, name: string, seal?: { label: string; className: 'rose' | 'neutral' }, stop = false) => (
    <div className="flex min-w-0 items-center gap-2">
      <button
        type="button"
        className="inline-flex min-h-[44px] min-w-0 items-center gap-3 rounded-xl text-left font-semibold text-[#0b1026] hover:text-[#4f46e5] dark:text-slate-100"
        onClick={(e) => {
          if (stop) e.stopPropagation();
          onOpenDriver?.(driverId);
        }}
      >
        <DriverAvatar id={driverId} name={name} size={40} />
        <span className="truncate">{name}</span>
      </button>
      {seal ? <MChip tone={seal.className}>{seal.label}</MChip> : null}
    </div>
  );

  const reason = (id: string, text?: string) =>
    text ? (
      <p id={id} className="max-w-[16rem] text-right text-[13px] leading-[18px] text-[#b45309]">
        {text}
      </p>
    ) : null;

  const weekButtons = (r: SettlementQueueRow, reasonId: string) => {
    const canAct = mode === 'collect' ? canCollect(r) : canPay(r);
    const openTitle = actionTitle(r, mode);
    const frozenOrBroken = periodFrozenBlocked(r) || sealBroken(r);
    if (frozenOrBroken) {
      return (
        <button type="button" className={rowBtn.secondary} aria-describedby={reasonId} onClick={() => onWeekClosed?.(r)}>
          {sealBroken(r) ? 'Seal broken' : 'Week closed'}
        </button>
      );
    }
    if (mode === 'collect') {
      return (
        <>
          <button
            type="button"
            className={rowBtn.secondary}
            disabled={!canCollect(r)}
            aria-describedby={!canCollect(r) && openTitle ? reasonId : undefined}
            onClick={() => canCollect(r) && onCollect?.(r)}
          >
            Collect
          </button>
          <button
            type="button"
            className={rowBtn.danger}
            disabled={!canAct}
            aria-describedby={!canAct && openTitle ? reasonId : undefined}
            onClick={() => canAct && onWriteOff?.(r)}
          >
            Write off
          </button>
        </>
      );
    }
    return (
      <button
        type="button"
        className={rowBtn.secondary}
        disabled={!canAct}
        aria-describedby={!canAct && openTitle ? reasonId : undefined}
        onClick={() => canAct && onPay?.(r)}
      >
        Pay
      </button>
    );
  };

  const weekAmount = (r: SettlementQueueRow) => {
    const amt = owedMajor(r, mode);
    if (mode === 'pay') return <span className={cn('font-semibold', moneyTone.fleet)}>Fleet owes {MONEY(amt)}</span>;
    return isCashHeldRow(r) ? (
      <span className={cn('font-semibold', moneyTone.held)}>Cash held {MONEY(amt)}</span>
    ) : (
      <span className={cn('font-semibold', moneyTone.owes)}>Driver owes {MONEY(amt)}</span>
    );
  };

  const owesCls = (n: number, tone: keyof typeof moneyTone) =>
    cn(tableCls.td, 'whitespace-nowrap text-right font-semibold tabular-nums', Math.abs(n) < 0.005 ? moneyTone.ink : moneyTone[tone]);

  return (
    <div className="space-y-3">
      <p className="text-right text-[15px] tabular-nums text-[#475569] dark:text-slate-300" data-testid="queue-showing">
        Showing {showN} of {showM} week{showM === 1 ? '' : 's'} · {MONEY(showX)} of {MONEY(showY)}
      </p>
      <div className={tableCls.wrap}>
        <div
          className={cn(tableCls.scroll, 'overflow-y-auto', windowed.maxHeightClass)}
          onScroll={windowed.windowed ? windowed.onScroll : undefined}
        >
          <table className={tableCls.table}>
            <thead className={cn(tableCls.head, 'sticky top-0 z-10')}>
              <tr>
                <th className={cn(tableCls.th, 'w-16 !pr-0')}>
                  {check({
                    checked: allSelected ? true : someSelected ? 'indeterminate' : false,
                    onChange: onToggleAll,
                    label: 'Select all',
                  })}
                </th>
                {groupByDriver ? <th className={cn(tableCls.th, 'w-12 !px-0')} aria-label="Open weeks" /> : null}
                <th className={tableCls.th}>Driver</th>
                <th className={tableCls.th}>{groupByDriver ? 'Oldest week' : 'Settlement Week'}</th>
                {groupByDriver ? <th className={tableCls.th}>Weeks</th> : null}
                <th className={tableCls.th}>Aging</th>
                {mode === 'collect' ? (
                  <>
                    <th className={cn(tableCls.th, 'text-right')}>Driver owes</th>
                    <th className={cn(tableCls.th, 'text-right')}>Cash held</th>
                  </>
                ) : (
                  <th className={cn(tableCls.th, 'text-right')}>Fleet owes</th>
                )}
                <th className={cn(tableCls.th, 'text-right')}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {groupByDriver && rollups ? (
                <>
                  {rollupWindow.padTop > 0 ? (
                    <tr aria-hidden>
                      <td colSpan={colSpan} style={{ height: rollupWindow.padTop, padding: 0, border: 0 }} />
                    </tr>
                  ) : null}
                  {rollupWindow.visible.map((item) => {
                    if (item.kind === 'header') {
                      const g = item.rollup;
                      const open = expanded.has(g.driverId);
                      const actionableWeeks = g.weeks.filter((w) => (mode === 'collect' ? canCollect(w) : canPay(w)));
                      const weekKeysForDriver = actionableWeeks.map(rowKey);
                      const firstActionable = actionableWeeks[0] || null;
                      const firstCollectable = actionableWeeks.find((w) => canCollect(w)) || null;
                      const frozenSample = g.weeks.find((w) => sealBroken(w) || periodFrozenBlocked(w)) || null;
                      const parentSeal = sealHealthBadge(frozenSample || { periodFrozen: false, sealBroken: false });
                      const driverAllSelected =
                        weekKeysForDriver.length > 0 && weekKeysForDriver.every((k) => selected.has(k));
                      const parentOpenTitle = firstActionable
                        ? undefined
                        : actionTitle(frozenSample || g.weeks[0] || { periodAnchor: '', periodEnd: g.oldestPeriodEnd }, mode);
                      const headerReasonId = blockReasonDomId('h', g.driverId);
                      const headerBlocked = Boolean(parentOpenTitle);
                      const showWeekClosed =
                        Boolean(frozenSample) && (mode === 'collect' ? !firstCollectable : !firstActionable);
                      const name = g.driverName || g.driverId;
                      return (
                        <tr
                          key={`h:${g.driverId}`}
                          className={cn(tableCls.row, 'cursor-pointer hover:bg-[#f8f9fe] dark:hover:bg-slate-800/60')}
                          tabIndex={0}
                          aria-expanded={open}
                          onClick={() => toggleExpand(g.driverId)}
                          onKeyDown={(e) => {
                            if (e.target !== e.currentTarget) return;
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              toggleExpand(g.driverId);
                            }
                          }}
                        >
                          <td className={cn(tableCls.td, '!pr-0')}>
                            {check({
                              checked: driverAllSelected,
                              disabled: weekKeysForDriver.length === 0,
                              onChange: () => {
                                const allOn = weekKeysForDriver.every((k) => selected.has(k));
                                for (const k of weekKeysForDriver) {
                                  if (allOn) {
                                    if (selected.has(k)) onToggle(k);
                                  } else if (!selected.has(k)) {
                                    onToggle(k);
                                  }
                                }
                              },
                              label: `Select all weeks for ${name}`,
                              describedBy: weekKeysForDriver.length === 0 && headerBlocked ? headerReasonId : undefined,
                            })}
                          </td>
                          <td className={cn(tableCls.td, '!px-0')}>
                            <span className="inline-flex h-11 w-11 items-center justify-center text-[#475569] dark:text-slate-300">
                              {open ? <ChevronDown className="h-5 w-5" aria-hidden /> : <ChevronRight className="h-5 w-5" aria-hidden />}
                            </span>
                          </td>
                          <td className={tableCls.td}>{driverCell(g.driverId, name, parentSeal, true)}</td>
                          <td className={cn(tableCls.td, 'whitespace-nowrap text-[#475569] dark:text-slate-300')}>
                            {weekLabel(g.oldestPeriodAnchor, g.oldestPeriodEnd)}
                          </td>
                          <td className={cn(tableCls.td, 'whitespace-nowrap text-[#475569] dark:text-slate-300')}>{weeksCountLabel(g, mode)}</td>
                          <td className={tableCls.td}>
                            <AgingBucketChip bucket={g.aging} />
                          </td>
                          {mode === 'collect' ? (
                            <>
                              <td className={owesCls(g.driverOwes, 'owes')}>{MONEY(g.driverOwes)}</td>
                              <td className={owesCls(g.cashHeld, 'held')}>{MONEY(g.cashHeld)}</td>
                            </>
                          ) : (
                            <td className={owesCls(g.owed, 'fleet')}>{MONEY(g.owed)}</td>
                          )}
                          <td className={tableCls.td} onClick={(e) => e.stopPropagation()}>
                            <div className="flex flex-col items-end gap-1">
                              {showWeekClosed && frozenSample ? (
                                <button
                                  type="button"
                                  className={rowBtn.secondary}
                                  aria-describedby={headerBlocked ? headerReasonId : undefined}
                                  onClick={() => onWeekClosed?.(frozenSample)}
                                >
                                  {sealBroken(frozenSample) ? 'Seal broken' : 'Week closed'}
                                </button>
                              ) : mode === 'collect' ? (
                                <button
                                  type="button"
                                  className={rowBtn.secondary}
                                  disabled={!firstCollectable}
                                  aria-describedby={!firstCollectable && headerBlocked ? headerReasonId : undefined}
                                  onClick={() => firstCollectable && onCollect?.(firstCollectable)}
                                >
                                  <ArrowDownLeft className="h-4 w-4" aria-hidden />
                                  Collect
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className={rowBtn.secondary}
                                  disabled={!firstActionable}
                                  aria-describedby={!firstActionable && headerBlocked ? headerReasonId : undefined}
                                  onClick={() => firstActionable && onPay?.(firstActionable)}
                                >
                                  <ArrowUpRight className="h-4 w-4" aria-hidden />
                                  Pay
                                </button>
                              )}
                              {reason(headerReasonId, parentOpenTitle)}
                            </div>
                          </td>
                        </tr>
                      );
                    }

                    // item.kind === 'week' — lavender panel row under its driver
                    const r = item.row;
                    const k = rowKey(r);
                    const canAct = mode === 'collect' ? canCollect(r) : canPay(r);
                    const openTitle = actionTitle(r, mode);
                    const chip = blockReasonChip(r, mode);
                    const seal = sealHealthBadge(r);
                    const reasonId = blockReasonDomId('w', k);
                    return (
                      <tr key={`w:${item.rollupId}:${k}`} className="bg-white dark:bg-slate-900">
                        <td className="px-5 py-1.5 !pr-0 align-middle">
                          {check({
                            checked: selected.has(k),
                            disabled: !canAct,
                            onChange: () => canAct && onToggle(k),
                            label: `Select ${r.driverName} ${r.periodAnchor}`,
                            describedBy: !canAct && openTitle ? reasonId : undefined,
                          })}
                        </td>
                        <td colSpan={colSpan - 1} className="py-1.5 pr-5">
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-[#f5f6fe] px-5 py-3 dark:bg-slate-800/60">
                            <span className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">
                              {mode === 'collect' ? collectKindLabel(r) : 'Week'}
                            </span>
                            <span className="whitespace-nowrap text-[15px] text-[#475569] dark:text-slate-300">
                              week {weekLabel(r.periodAnchor, r.periodEnd)}
                            </span>
                            <AgingBucketChip bucket={agingBucket(r.periodEnd)} />
                            {seal ? <MChip tone={seal.className}>{seal.label}</MChip> : null}
                            {chip && !seal ? <span className={cn('text-[13px] font-medium', chip.className)}>{chip.label}</span> : null}
                            <span className="ml-auto whitespace-nowrap text-[15px] tabular-nums">{weekAmount(r)}</span>
                            <div className="flex flex-col items-end gap-1">
                              <div className="flex gap-2">{weekButtons(r, reasonId)}</div>
                              {reason(reasonId, openTitle)}
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {rollupWindow.padBottom > 0 ? (
                    <tr aria-hidden>
                      <td colSpan={colSpan} style={{ height: rollupWindow.padBottom, padding: 0, border: 0 }} />
                    </tr>
                  ) : null}
                </>
              ) : (
                <>
                  {flatWindow.padTop > 0 ? (
                    <tr aria-hidden>
                      <td colSpan={colSpan} style={{ height: flatWindow.padTop, padding: 0, border: 0 }} />
                    </tr>
                  ) : null}
                  {flatWindow.visible.map((r) => {
                    const k = rowKey(r);
                    const bucket = agingBucket(r.periodEnd);
                    const amt = owedMajor(r, mode);
                    const held = mode === 'collect' && isCashHeldRow(r);
                    const canAct = mode === 'collect' ? canCollect(r) : canPay(r);
                    const openTitle = actionTitle(r, mode);
                    const chip = blockReasonChip(r, mode);
                    const seal = sealHealthBadge(r);
                    const reasonId = blockReasonDomId('f', k);
                    return (
                      <tr key={k} className={tableCls.row}>
                        <td className={cn(tableCls.td, '!pr-0')}>
                          {check({
                            checked: selected.has(k),
                            disabled: !canAct,
                            onChange: () => canAct && onToggle(k),
                            label: `Select ${r.driverName}`,
                            describedBy: !canAct && openTitle ? reasonId : undefined,
                          })}
                        </td>
                        <td className={tableCls.td}>{driverCell(r.driverId, r.driverName || r.driverId, seal)}</td>
                        <td className={cn(tableCls.td, 'text-[#475569] dark:text-slate-300')}>
                          <span className="whitespace-nowrap">{weekLabel(r.periodAnchor, r.periodEnd)}</span>
                          {chip && !seal ? <span className={cn('ml-2 text-[13px] font-medium', chip.className)}>{chip.label}</span> : null}
                        </td>
                        <td className={tableCls.td}>
                          <AgingBucketChip bucket={bucket} />
                        </td>
                        {mode === 'collect' ? (
                          <>
                            <td className={owesCls(held ? 0 : amt, 'owes')}>{held ? '—' : MONEY(amt)}</td>
                            <td className={owesCls(held ? amt : 0, 'held')}>{held ? MONEY(amt) : '—'}</td>
                          </>
                        ) : (
                          <td className={owesCls(amt, 'fleet')}>{MONEY(amt)}</td>
                        )}
                        <td className={tableCls.td}>
                          <div className="flex flex-col items-end gap-1">
                            <div className="flex gap-2">{weekButtons(r, reasonId)}</div>
                            {reason(reasonId, openTitle)}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {flatWindow.padBottom > 0 ? (
                    <tr aria-hidden>
                      <td colSpan={colSpan} style={{ height: flatWindow.padBottom, padding: 0, border: 0 }} />
                    </tr>
                  ) : null}
                </>
              )}
            </tbody>
            <tfoot>
              <tr className={tableCls.foot}>
                <td colSpan={groupByDriver ? 6 : 4} className="px-5 py-5 text-[17px]">
                  Totals ({rows.length} week{rows.length !== 1 ? 's' : ''})
                </td>
                {mode === 'collect' ? (
                  <>
                    <td className={cn('whitespace-nowrap px-5 py-5 text-right tabular-nums', moneyTone.owes)}>{MONEY(footerDriverOwes)}</td>
                    <td className={cn('whitespace-nowrap px-5 py-5 text-right tabular-nums', moneyTone.held)}>{MONEY(footerCashHeld)}</td>
                  </>
                ) : (
                  <td className={cn('whitespace-nowrap px-5 py-5 text-right tabular-nums', moneyTone.fleet)}>{MONEY(footerOwed)}</td>
                )}
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
