import React from 'react';
import { Check } from 'lucide-react';
import { cn } from '@roam/ui';
import type { DriverEarningsPeriod } from '@roam/types/rides';

export type HomePeriod = Extract<DriverEarningsPeriod, 'today' | 'week'>;

type Props = {
  period: HomePeriod;
  onPeriodChange: (period: HomePeriod) => void;
  className?: string;
};

/** Cockpit segmented capsule: Today / Work week (Stitch home_*_instrument_cluster). */
export function DriverHomePeriodToggle({ period, onPeriodChange, className }: Props) {
  return (
    <div className={cn('ck-segment', className)} role="group" aria-label="Period">
      {(['today', 'week'] as const).map((p) => (
        <button key={p} type="button" aria-pressed={period === p} onClick={() => onPeriodChange(p)}>
          {period === p ? <Check className="h-4 w-4" aria-hidden /> : null}
          {p === 'today' ? 'Today' : 'Work week'}
        </button>
      ))}
    </div>
  );
}

/** "Mon 14 – Sun 20 Dec 2026" for the Jamaica work week that starts on `mondayIso` (YYYY-MM-DD). */
export function workWeekRangeLabel(mondayIso: string): string {
  const [y, m, d] = mondayIso.split('-').map(Number);
  if (!y || !m || !d) return '';
  const start = new Date(Date.UTC(y, m - 1, d));
  const end = new Date(Date.UTC(y, m - 1, d + 6));
  const day = (dt: Date) => {
    const wd = dt.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
    return `${wd} ${dt.getUTCDate()}`;
  };
  const month = (dt: Date) => dt.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
  const tail = `${month(end)} ${end.getUTCFullYear()}`;
  return month(start) === month(end)
    ? `${day(start)} – ${day(end)} ${tail}`
    : `${day(start)} ${month(start)} – ${day(end)} ${tail}`;
}
