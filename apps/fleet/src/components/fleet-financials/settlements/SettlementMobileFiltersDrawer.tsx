import { Switch } from '../../ui/switch';
import { PeriodPickerBody } from '../../earnings/EarningsPeriodFilter';
import { SettlePopup, btn } from './settlementsLook';

export type SettlementMobileFiltersDrawerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  weekFrom: string;
  weekTo: string;
  allOpen: boolean;
  /** Search lives on the page; kept for old callers. */
  search?: string;
  onWeekFromChange: (value: string) => void;
  onWeekToChange: (value: string) => void;
  onAllOpenChange: (value: boolean) => void;
  onSearchChange?: (value: string) => void;
  onReset: () => void;
};

/** Phone filter sheet: All open switch, then the settlement week list (or a custom range). */
export function SettlementMobileFiltersDrawer({
  open,
  onOpenChange,
  weekFrom,
  weekTo,
  allOpen,
  onWeekFromChange,
  onWeekToChange,
  onAllOpenChange,
  onReset,
}: SettlementMobileFiltersDrawerProps) {
  return (
    <SettlePopup
      open={open}
      onOpenChange={onOpenChange}
      title="Settlement week"
      footer={
        <button type="button" className={btn.secondary} onClick={onReset}>
          Reset filters
        </button>
      }
    >
      <label htmlFor="settlements-all-open-phone" className="mb-4 flex min-h-[56px] cursor-pointer items-center justify-between gap-3 rounded-2xl bg-[#f5f6fe] px-4 py-3 dark:bg-slate-800/60">
        <span>
          <span className="block text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">All open</span>
          <span className="block text-[13px] text-[#64748b] dark:text-slate-400">Every open week, dates ignored</span>
        </span>
        <Switch id="settlements-all-open-phone" checked={allOpen} onCheckedChange={onAllOpenChange} />
      </label>
      {open ? (
        <PeriodPickerBody
          value={{ startDate: weekFrom, endDate: weekTo }}
          windowCount={16}
          startOnList
          onPick={(next) => {
            if (!next.startDate || !next.endDate) return;
            onAllOpenChange(false);
            onWeekFromChange(next.startDate);
            onWeekToChange(next.endDate);
            onOpenChange(false);
          }}
          onClose={() => onOpenChange(false)}
        />
      ) : null}
    </SettlePopup>
  );
}
