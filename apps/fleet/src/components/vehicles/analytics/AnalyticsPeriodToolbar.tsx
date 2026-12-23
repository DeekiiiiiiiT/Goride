import React from 'react';
import type { PeriodPreset, BusinessFinancePeriod } from '../../../components/business-finance/types';
import { DatesPeriodButton } from '../../reports/PeriodButton';
import { PhoneFixed } from '../../phone/PhoneFrame';

type Props = {
  period: BusinessFinancePeriod;
  preset: PeriodPreset;
  onPreset: (p: PeriodPreset) => void;
  customStart: string;
  customEnd: string;
  onCustomStart: (v: string) => void;
  onCustomEnd: (v: string) => void;
  /** Kept for callers; going back to this week is now a pick in the date box. */
  onClear?: () => void;
};

/** Analytics date bar: the Reports date button (Week · Month · Quarter · Year · Custom) with arrows. */
export function AnalyticsPeriodToolbar({ period, onPreset, onCustomStart, onCustomEnd }: Props) {
  return (
    <PhoneFixed>
    <div className="flex flex-wrap items-center gap-2 max-md:border-0 max-md:!bg-transparent max-md:p-0 rounded-xl border border-slate-200 bg-white px-3 py-3 dark:border-slate-800 dark:bg-slate-900">
      <DatesPeriodButton
        start={period.startYmd}
        end={period.endYmd}
        testId="vehicle-analytics-period"
        onDates={(from, to) => {
          onCustomStart(from);
          onCustomEnd(to);
          onPreset('custom');
        }}
      />
    </div>
    </PhoneFixed>
  );
}
