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
import { BarIcon, NotOnPhone, PhoneActions, PhoneFixed } from '../../phone/PhoneFrame';

type Props = {
  period: BusinessFinancePeriod;
  onPreset: (p: PeriodPreset) => void;
  onCustomStart: (v: string) => void;
  onCustomEnd: (v: string) => void;
  fuelTypeFilter: string;
  onFuelType: (v: string) => void;
  fuelTypeOptions: string[];
  bodyTypeFilter: string;
  onBodyType: (v: string) => void;
  bodyTypeOptions: string[];
  onExport: () => void;
};

export function FuelAnalyticsToolbar({
  period,
  onPreset,
  onCustomStart,
  onCustomEnd,
  fuelTypeFilter,
  onFuelType,
  fuelTypeOptions,
  bodyTypeFilter,
  onBodyType,
  bodyTypeOptions,
  onExport,
}: Props) {
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white px-3 py-3 dark:border-slate-800 dark:bg-slate-900 max-md:contents">
      <PhoneFixed>
      <div className="space-y-0.5 max-md:w-full max-md:min-w-0">
        <label className="max-md:sr-only text-[11px] text-slate-500">Period</label>
        <DatesPeriodButton
          start={period.startYmd}
          end={period.endYmd}
          testId="fuel-analytics-period"
          onDates={(from, to) => {
            onCustomStart(from);
            onCustomEnd(to);
            onPreset('custom');
          }}
        />
      </div>
      </PhoneFixed>
      <PhoneFilters
        active={bodyTypeFilter !== 'all' || fuelTypeFilter !== 'all'}
        onClear={() => {
          onBodyType('all');
          onFuelType('all');
        }}
      >
      <div className="pan-fields">
      <div className="space-y-0.5 max-md:w-full max-md:min-w-0">
        <label className="text-[11px] text-slate-500">Vehicle Group</label>
        <Select value={bodyTypeFilter} onValueChange={onBodyType}>
          <SelectTrigger className="min-h-11 w-full md:w-[200px]">
            <SelectValue placeholder="All groups" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Vehicle Groups</SelectItem>
            {bodyTypeOptions.map((b) => (
              <SelectItem key={b} value={b}>
                {b}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-0.5 max-md:w-full max-md:min-w-0">
        <label className="text-[11px] text-slate-500">Fuel Type</label>
        <Select value={fuelTypeFilter} onValueChange={onFuelType}>
          <SelectTrigger className="min-h-11 w-full md:w-[180px]">
            <SelectValue placeholder="All types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Fuel Types</SelectItem>
            {fuelTypeOptions.map((t) => (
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
        className="min-h-11 ml-auto bg-indigo-600 hover:bg-indigo-600"
        onClick={onExport}
      >
        <Download className="h-4 w-4 mr-2" />
        Export Data
      </Button></NotOnPhone>
    </div>
  );
}
