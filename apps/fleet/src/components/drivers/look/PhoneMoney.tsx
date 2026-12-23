/** Phone pieces shared by the driver page's money lists. */
import React from 'react';
import { Download } from 'lucide-react';
import { btn } from '../../money/moneyLook';
import { PhoneActions } from '../../phone/PhoneFrame';
import { PhoneFilters } from '../../phone/PhoneStats';
import { PeriodWeekDropdown } from '../../ui/PeriodWeekDropdown';
import type { PeriodWeekOption } from '../../../utils/periodWeekOptions';
import { Seg } from './F';

export type GroupBy = 'daily' | 'weekly' | 'monthly';

/** The list's choices behind the top-bar filter icon: how to group it, and Export. */
export function PhoneListOptions({
  groupBy,
  onGroupBy,
  groupLabel,
  onExport,
  exportLabel,
  exportOff = false,
  week,
}: {
  groupBy?: GroupBy;
  onGroupBy?: (g: GroupBy) => void;
  groupLabel?: string;
  onExport: () => void;
  exportLabel: string;
  exportOff?: boolean;
  /** The settlement week the page's numbers follow. */
  week?: React.ReactNode;
}) {
  return (
    <PhoneFilters title="View and export" doneLabel="Done" active={groupBy !== undefined && groupBy !== 'weekly'}>
      {week ? (
        <div>
          <p className="mb-2 text-[14px] font-semibold text-[#0b1026]">Settlement week</p>
          {week}
        </div>
      ) : null}
      {groupBy && onGroupBy ? (
        <div className="rfd rfd-skin">
          <p className="mb-2 text-[14px] font-semibold text-[#0b1026]">Group by</p>
          <Seg
            wide
            ariaLabel={groupLabel || 'Group by'}
            value={groupBy}
            onChange={onGroupBy}
            options={[
              { value: 'daily', label: 'Day' },
              { value: 'weekly', label: 'Week' },
              { value: 'monthly', label: 'Month' },
            ]}
          />
        </div>
      ) : null}
      <button type="button" className={`${btn.secondary} w-full`} onClick={onExport} disabled={exportOff}>
        <Download className="h-4 w-4" aria-hidden />
        {exportLabel}
      </button>
    </PhoneFilters>
  );
}

/** The settlement week as a calendar icon in the top bar, for the money views that follow it. */
export function PhoneWeekIcon(props: WeekProps) {
  return (
    <PhoneActions order={1}>
      <PhoneWeekPick
        {...props}
        className="!h-12 !w-12 justify-center !rounded-full !border-0 !bg-transparent !px-0 [&>span]:hidden [&>svg]:!h-[22px] [&>svg]:!w-[22px] [&>svg]:!text-slate-800 [&>svg:last-child]:hidden"
      />
    </PhoneActions>
  );
}

type WeekProps = { from: string; to: string; onSelect: (w: PeriodWeekOption) => void };

export function PhoneWeekPick({ from, to, onSelect, className = 'w-full' }: WeekProps & { className?: string }) {
  return (
    <div className="rfd">
      <PeriodWeekDropdown
        variant="rfd"
        ariaLabel="Settlement week"
        menuTitle="Settlement week"
        selectedStart={from}
        selectedEnd={to}
        onSelect={onSelect}
        weekCount={24}
        allowCustomRange
        placeholder="Choose a week"
        buttonClassName={className}
      />
    </div>
  );
}
