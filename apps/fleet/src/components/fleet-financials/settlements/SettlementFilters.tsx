import type { ReactNode } from 'react';
import { Switch } from '../../ui/switch';
import { cn } from '../../ui/utils';
import { EarningsPeriodFilter } from '../../earnings/EarningsPeriodFilter';

export type SettlementFiltersValue = {
  weekFrom: string;
  weekTo: string;
};

export type SettlementFiltersProps = {
  weekFrom: string;
  weekTo: string;
  allOpen?: boolean;
  onWeekFromChange: (value: string) => void;
  onWeekToChange: (value: string) => void;
  onAllOpenChange?: (value: boolean) => void;
  /** Optional trailing actions (batch collect/pay) — same row. */
  trailing?: ReactNode;
};

/** Desktop period card: Period button (settlement weeks or a custom range) and the All open switch. */
export function SettlementFilters({
  weekFrom,
  weekTo,
  allOpen = false,
  onWeekFromChange,
  onWeekToChange,
  onAllOpenChange,
  trailing,
}: SettlementFiltersProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-[24px] border border-[#eef0f6] bg-white px-6 py-4 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900">
      <div className="flex min-w-0 flex-wrap items-center gap-4">
        <span className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Period</span>
        <div className={cn(allOpen && 'opacity-60')} title={allOpen ? 'Picking a period turns All open off' : undefined}>
          <EarningsPeriodFilter
            value={{ startDate: weekFrom, endDate: weekTo }}
            windowCount={16}
            startOnList
            onChange={(next) => {
              if (!next.startDate || !next.endDate) return;
              // Picking a period means scoped weeks, not "all open".
              onAllOpenChange?.(false);
              onWeekFromChange(next.startDate);
              onWeekToChange(next.endDate);
            }}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        {onAllOpenChange ? (
          <label htmlFor="settlements-all-open" className="flex min-h-[44px] cursor-pointer items-center gap-3">
            <Switch id="settlements-all-open" checked={allOpen} onCheckedChange={onAllOpenChange} aria-describedby="settlements-all-open-hint" />
            <span className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">All open</span>
            <span id="settlements-all-open-hint" className="text-[14px] text-[#64748b] dark:text-slate-400">
              {allOpen ? 'Every open week, dates ignored' : 'Selected weeks'}
            </span>
          </label>
        ) : null}
        {trailing}
      </div>
    </div>
  );
}
