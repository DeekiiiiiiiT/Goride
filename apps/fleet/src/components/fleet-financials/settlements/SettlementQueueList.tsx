import { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, ChevronDown } from 'lucide-react';
import { Checkbox } from '../../ui/checkbox';
import { cn } from '../../ui/utils';
import type { SettlementQueueRow } from '../../../hooks/useSettlementQueue';
import {
  AgingBucketChip,
  buildDriverRollups,
  canCollect,
  canPay,
  collectKindLabel,
  isCashHeldRow,
  sealHealthBadge,
  settlementQueueOwedMajor,
  settlementRowBlockReason,
  settlementRowKey,
  settlementWeekLabel,
} from './SettlementQueueTable';
import { DriverAvatar, MChip, StateEmpty, StateLoading, jd, moneyTone, rowBtn } from './settlementsLook';

export type SettlementQueueListProps = {
  rows: SettlementQueueRow[];
  mode: 'collect' | 'pay';
  loading?: boolean;
  selected: Set<string>;
  selectMode: boolean;
  onSelectModeChange: (on: boolean) => void;
  onToggle: (key: string) => void;
  onToggleDriverWeeks: (keys: string[], select: boolean) => void;
  onCollect?: (row: SettlementQueueRow) => void;
  onPay?: (row: SettlementQueueRow) => void;
  onWriteOff?: (row: SettlementQueueRow) => void;
  onWeekClosed?: (row: SettlementQueueRow) => void;
  onOpenDriver?: (driverId: string) => void;
  showingCount?: number;
  totalCount?: number;
  showingAmount?: number;
  totalAmount?: number;
};

function Money({ label, n, tone }: { label: string; n: number; tone: keyof typeof moneyTone }) {
  return (
    <span className="whitespace-nowrap text-[13px] leading-[18px] text-[#475569] dark:text-slate-300">
      {label} <span className={cn('font-semibold tabular-nums', Math.abs(n) < 0.005 ? moneyTone.ink : moneyTone[tone])}>{jd(n)}</span>
    </span>
  );
}

/** Phone driver cards for the Outstanding queue (one card per driver, weeks open under it). */
export function SettlementQueueList({
  rows,
  mode,
  loading,
  selected,
  selectMode,
  onSelectModeChange,
  onToggle,
  onToggleDriverWeeks,
  onCollect,
  onPay,
  onWriteOff,
  onWeekClosed,
  onOpenDriver,
  showingCount,
  totalCount,
  showingAmount,
  totalAmount,
}: SettlementQueueListProps) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const rollups = useMemo(() => buildDriverRollups(rows, mode), [rows, mode]);

  const footerOwed = useMemo(
    () => rows.reduce((s, r) => s + settlementQueueOwedMajor(r, mode), 0),
    [rows, mode],
  );
  const footerDriverOwes = useMemo(
    () => (mode === 'collect' ? rows.reduce((s, r) => s + (isCashHeldRow(r) ? 0 : settlementQueueOwedMajor(r, mode)), 0) : footerOwed),
    [rows, mode, footerOwed],
  );
  const footerCashHeld = useMemo(
    () => (mode === 'collect' ? rows.reduce((s, r) => s + (isCashHeldRow(r) ? settlementQueueOwedMajor(r, mode) : 0), 0) : 0),
    [rows, mode],
  );
  const selectedTotal = useMemo(
    () => rows.reduce((s, r) => s + (selected.has(settlementRowKey(r)) ? settlementQueueOwedMajor(r, mode) : 0), 0),
    [rows, selected, mode],
  );
  const selectedCount = useMemo(() => rows.filter((r) => selected.has(settlementRowKey(r))).length, [rows, selected]);

  const showN = showingCount ?? rows.length;
  const showM = totalCount ?? rows.length;
  const showX = showingAmount ?? footerOwed;
  const showY = totalAmount ?? footerOwed;

  if (loading && rows.length === 0) {
    return <StateLoading label="Loading the cash desk…" />;
  }

  if (!loading && rollups.length === 0) {
    return (
      <StateEmpty
        icon={mode === 'collect' ? 'savings' : 'payments'}
        title={mode === 'collect' ? 'No one owes you in this period' : 'You owe no drivers in this period'}
        message="Change the period or turn on All open if you expect open weeks."
      />
    );
  }

  const toggleOpen = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="space-y-3">
      {selectMode ? (
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 text-[14px] leading-5 tabular-nums text-[#0b1026] dark:text-slate-200" data-testid="queue-showing">
            {selectedCount} selected · {jd(selectedTotal)}
          </p>
          <button type="button" className={cn(rowBtn.secondary, '!h-12 shrink-0')} aria-pressed onClick={() => onSelectModeChange(false)}>
            Cancel
          </button>
        </div>
      ) : null}

      <ul className="space-y-3">
        {rollups.map((g) => {
          const actionable = g.weeks.filter((w) => (mode === 'collect' ? canCollect(w) : canPay(w)));
          const keys = actionable.map(settlementRowKey);
          const allSelected = keys.length > 0 && keys.every((k) => selected.has(k));
          const isOpen = expanded.has(g.driverId);
          const primaryWeek = actionable[0] || g.weeks[0];
          const name = g.driverName || g.driverId;
          const frozen = g.weeks.find((w) => w.periodFrozen || w.sealBroken);
          const seal = frozen ? sealHealthBadge(frozen) : undefined;
          const primaryBlocked = primaryWeek ? !(mode === 'collect' ? canCollect(primaryWeek) : canPay(primaryWeek)) : true;

          return (
            <li key={g.driverId}>
              <div className={cn('rounded-[20px] border border-[#e9ecf5] bg-white p-3 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] dark:border-slate-800 dark:bg-slate-900', selectMode && allSelected && 'ring-2 ring-[#818cf8]')}>
                <div className="flex items-center gap-2">
                  {selectMode ? (
                    <label className="-ml-2 inline-flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center">
                      <Checkbox
                        className="h-5 w-5 rounded-md border-[1.5px] border-[#c7cde0]"
                        checked={allSelected}
                        disabled={keys.length === 0}
                        onCheckedChange={() => onToggleDriverWeeks(keys, !allSelected)}
                        aria-label={`Select ${name}`}
                      />
                    </label>
                  ) : null}
                  <button
                    type="button"
                    className="flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left"
                    onClick={() => onOpenDriver?.(g.driverId)}
                  >
                    <DriverAvatar id={g.driverId} name={name} size={40} />
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-x-2">
                        <span className="truncate text-[15px] font-bold leading-5 text-[#0b1026] dark:text-slate-50">
                          {name}
                        </span>
                        <AgingBucketChip bucket={g.aging} />
                        {seal ? <MChip tone={seal.className}>{seal.label}</MChip> : null}
                      </span>
                      <span className="block text-[13px] leading-[18px] text-[#64748b] dark:text-slate-400">
                        {settlementWeekLabel(g.oldestPeriodAnchor, g.oldestPeriodEnd)} · {g.weekCount} week{g.weekCount === 1 ? '' : 's'}
                      </span>
                      <span className="flex flex-wrap gap-x-3">
                        {mode === 'collect' ? (
                          <>
                            <Money label="Owes" n={g.driverOwes} tone="owes" />
                            <Money label="Cash held" n={g.cashHeld} tone="held" />
                          </>
                        ) : (
                          <Money label="Fleet owes" n={g.owed} tone="fleet" />
                        )}
                      </span>
                    </span>
                  </button>
                  {selectMode ? (
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-label={isOpen ? `Hide weeks for ${name}` : `Show weeks for ${name}`}
                      onClick={() => toggleOpen(g.driverId)}
                      className="-mr-1 inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[#475569] dark:text-slate-300"
                    >
                      <ChevronDown className={cn('h-5 w-5 transition-transform', isOpen && 'rotate-180')} aria-hidden />
                    </button>
                  ) : null}
                </div>


                {!selectMode ? (
                <div className="mt-2 grid grid-cols-2 gap-3">
                  {primaryWeek ? (
                    <button
                      type="button"
                      className={cn(rowBtn.soft, '!h-12 w-full')}
                      disabled={primaryBlocked && !primaryWeek.periodFrozen}
                      title={settlementRowBlockReason(primaryWeek, mode)}
                      onClick={() => {
                        if (primaryWeek.periodFrozen) {
                          onWeekClosed?.(primaryWeek);
                          return;
                        }
                        if (mode === 'collect') {
                          if (canCollect(primaryWeek)) onCollect?.(primaryWeek);
                        } else if (canPay(primaryWeek)) onPay?.(primaryWeek);
                      }}
                    >
                      {mode === 'collect' ? <ArrowDownLeft className="h-4 w-4" aria-hidden /> : <ArrowUpRight className="h-4 w-4" aria-hidden />}
                      {mode === 'collect' ? 'Collect' : 'Pay'}
                    </button>
                  ) : null}
                  {g.weekCount > 0 ? (
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => toggleOpen(g.driverId)}
                      className={cn(rowBtn.soft, '!h-12 w-full text-[#4338ca] dark:text-indigo-300')}
                    >
                      Weeks
                      <ChevronDown className={cn('h-4 w-4 transition-transform', isOpen && 'rotate-180')} aria-hidden />
                    </button>
                  ) : null}
                </div>
                ) : null}

                {isOpen ? (
                  <ul className="mt-2 divide-y divide-[#eef0f6] border-t border-[#eef0f6]">
                    {g.weeks.map((r) => {
                      const key = settlementRowKey(r);
                      const canAct = mode === 'collect' ? canCollect(r) : canPay(r);
                      const block = settlementRowBlockReason(r, mode);
                      const owed = settlementQueueOwedMajor(r, mode);
                      const label =
                        mode === 'collect' ? (r.collectKind === 'cash_held' ? 'Cash held (before share)' : collectKindLabel(r)) : 'Pay week';
                      const tone: keyof typeof moneyTone = mode === 'pay' ? 'fleet' : isCashHeldRow(r) ? 'held' : 'owes';
                      return (
                        <li key={key} className="py-3 last:pb-0">
                          <div className="flex items-start gap-2">
                            {selectMode ? (
                              <label className="-ml-2 -mt-3 inline-flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center">
                                <Checkbox
                                  className="h-5 w-5 rounded-md border-[1.5px] border-[#c7cde0]"
                                  checked={selected.has(key)}
                                  disabled={!canAct}
                                  onCheckedChange={() => onToggle(key)}
                                  aria-label={`Select week ${r.periodAnchor}`}
                                />
                              </label>
                            ) : null}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-3">
                                <p className="min-w-0 text-[14px] leading-5 text-[#475569] dark:text-slate-300">
                                  {settlementWeekLabel(r.periodAnchor, r.periodEnd)} · {label}
                                </p>
                                <span className={cn('shrink-0 text-[15px] font-bold tabular-nums', Math.abs(owed) < 0.005 ? moneyTone.ink : moneyTone[tone])}>
                                  {jd(owed)}
                                </span>
                              </div>
                              {block ? <p className="mt-1 text-[13px] leading-[18px] text-[#b45309]">{block}</p> : null}
                              {!selectMode ? (
                                <div className={cn('mt-2 grid gap-3', mode === 'collect' && onWriteOff ? 'grid-cols-2' : 'grid-cols-1')}>
                                  {mode === 'collect' ? (
                                    <>
                                      <button
                                        type="button"
                                        className={cn(rowBtn.secondary, '!h-12 w-full')}
                                        disabled={!canAct && !r.periodFrozen}
                                        onClick={() => {
                                          if (r.periodFrozen) onWeekClosed?.(r);
                                          else if (canAct) onCollect?.(r);
                                        }}
                                      >
                                        Collect
                                      </button>
                                      {onWriteOff ? (
                                        <button
                                          type="button"
                                          className={cn(rowBtn.danger, '!h-12 w-full')}
                                          disabled={!canAct}
                                          onClick={() => canAct && onWriteOff(r)}
                                        >
                                          Write off
                                        </button>
                                      ) : null}
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      className={cn(rowBtn.secondary, '!h-12 w-full')}
                                      disabled={!canAct && !r.periodFrozen}
                                      onClick={() => {
                                        if (r.periodFrozen) onWeekClosed?.(r);
                                        else if (canAct) onPay?.(r);
                                      }}
                                    >
                                      Pay
                                    </button>
                                  )}
                                </div>
                              ) : null}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      {!selectMode ? (
        <p className="text-center text-[13px] tabular-nums text-[#475569] dark:text-slate-400" data-testid="queue-showing">
          Showing {showN} of {showM} week{showM === 1 ? '' : 's'} · {jd(showX)} of {jd(showY)}
        </p>
      ) : null}
      <p className="text-center text-[13px] tabular-nums text-[#475569] dark:text-slate-400" data-testid="queue-totals">
        {mode === 'collect'
          ? `Totals: Driver owes ${jd(footerDriverOwes)} · Cash held ${jd(footerCashHeld)}`
          : `Totals: Fleet owes ${jd(footerOwed)}`}
      </p>
    </div>
  );
}
