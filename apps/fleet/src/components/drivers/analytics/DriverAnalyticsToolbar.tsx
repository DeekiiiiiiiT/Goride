import React from 'react';
import { Download } from 'lucide-react';
import { Button } from '../../ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../ui/select';
import { DatesPeriodButton } from '../../reports/PeriodButton';
import type { PeriodPreset, BusinessFinancePeriod } from '../../business-finance/types';
import { PhoneFilters } from '../../phone/PhoneStats';
import { BarIcon, NotOnPhone, OnPhone, PhoneActions, PhoneFixed } from '../../phone/PhoneFrame';

type Props = {
  period: BusinessFinancePeriod;
  onPreset: (p: PeriodPreset) => void;
  onCustomStart: (v: string) => void;
  onCustomEnd: (v: string) => void;
  tierFilter: string;
  onTierFilter: (v: string) => void;
  tierOptions: string[];
  onExport: () => void;
  /** Phone: more choices for the same filter sheet. */
  phoneFilters?: { active: boolean; onClear: () => void; children: React.ReactNode };
};

export function DriverAnalyticsToolbar({
  period,
  onPreset,
  onCustomStart,
  onCustomEnd,
  tierFilter,
  onTierFilter,
  tierOptions,
  onExport,
  phoneFilters,
}: Props) {
  return (
    <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end gap-2 rounded-xl border border-slate-200 bg-white px-3 py-3 dark:border-slate-800 dark:bg-slate-900 max-md:contents">
      <PhoneFixed>
      <div className="space-y-0.5 w-full sm:w-auto">
        <label className="max-md:sr-only text-[11px] text-slate-500">Period</label>
        <DatesPeriodButton
          start={period.startYmd}
          end={period.endYmd}
          testId="driver-analytics-period"
          onDates={(from, to) => {
            onCustomStart(from);
            onCustomEnd(to);
            onPreset('custom');
          }}
        />
      </div>
      </PhoneFixed>
      <PhoneFilters
        active={tierFilter !== 'all' || phoneFilters?.active}
        onClear={() => {
          onTierFilter('all');
          phoneFilters?.onClear();
        }}
      >
      <div className="pan-fields">
      <OnPhone>{phoneFilters?.children}</OnPhone>
      <div className="space-y-0.5 w-full sm:w-auto">
        <label className="text-[11px] text-slate-500">Tier<span className="max-md:hidden"> (from imports)</span></label>
        <Select value={tierFilter} onValueChange={onTierFilter}>
          <SelectTrigger className="min-h-11 w-full sm:w-[200px]">
            <SelectValue placeholder="All tiers" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Tiers</SelectItem>
            {tierOptions.map((t) => (
              <SelectItem key={t} value={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      </div>
      </PhoneFilters>
      <PhoneActions><BarIcon label="Export Data" icon={Download} onClick={onExport} /></PhoneActions>
      <NotOnPhone><Button
        type="button"
        className="min-h-11 w-full sm:w-auto sm:ml-auto bg-indigo-600 hover:bg-indigo-600"
        onClick={onExport}
      >
        <Download className="h-4 w-4 mr-2" />
        Export Data
      </Button></NotOnPhone>
    </div>
  );
}
