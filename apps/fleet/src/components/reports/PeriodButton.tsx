/**
 * The Reports date button (calendar icon · period name · dates · ▾) with back/next arrows.
 * Opens the Reports "Choose a period" box. Used by Transaction Logs.
 */
import { useState } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { jamaicaDay, periodContaining, periodTitle, rangeLabel, shiftPeriod, type ReportPeriod } from '@roam/finance-core';
import { listDates, periodFromDates } from './periodFromDates';
import { PeriodPicker } from './PeriodPicker';
import { cx, r } from './reportsUi';

/** Phone: this year's dates go without the year, so they fit beside the arrows. */
export const phoneRangeLabel = (from: string, to: string, today: string) => rangeLabel(from, to).split(` ${today.slice(0, 4)}`).join('');

export function PeriodButton({
  period,
  today,
  onChange,
  applyLabel,
  testId,
}: {
  period: ReportPeriod;
  today: string;
  onChange: (p: ReportPeriod) => void;
  applyLabel?: string;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const nextDisabled = period.kind === 'custom' || period.fullTo >= today;
  return (
    <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid={testId}
        className="min-w-0 flex-1 sm:flex-none min-h-[48px] px-4 rounded-xl bg-[#ffffff] border border-[#c7c4d8] flex items-center gap-3 hover:bg-[#f2f3ff] transition-colors text-left dark:bg-[#16161f] dark:border-[#2a2a35] dark:text-[#f8fafc]"
      >
        <CalendarDays className={cx('w-5 h-5 shrink-0 max-md:hidden', r.muted)} />
        <span className="min-w-0 flex-1">
          <span className={cx(r.label, 'block leading-tight truncate')}>{periodTitle(period)}</span>
          <span className={cx(r.xs, r.muted, 'block leading-tight font-normal truncate')}><span className="max-md:hidden">{rangeLabel(period.from, period.to)}</span>
            <span className="md:hidden">{phoneRangeLabel(period.from, period.to, today)}</span>
          </span>
        </span>
        <ChevronDown className={cx('w-4 h-4 ml-1 shrink-0', r.muted)} />
      </button>
      <button type="button" className={r.round} aria-label="Previous period" onClick={() => onChange(shiftPeriod(period, -1, today))} disabled={period.kind === 'custom'}>
        <ChevronLeft className="w-4 h-4" />
      </button>
      <button type="button" className={r.round} aria-label="Next period" onClick={() => onChange(shiftPeriod(period, 1, today))} disabled={nextDisabled}>
        <ChevronRight className="w-4 h-4" />
      </button>
      {open ? (
        <PeriodPicker
          period={period}
          compare="none"
          today={today}
          showCompare={false}
          applyLabel={applyLabel}
          onClose={() => setOpen(false)}
          onApply={(p) => {
            setOpen(false);
            onChange(p);
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * The same button for pages that keep plain from/to days (Analytics, Transaction Logs).
 * Week / Month / Quarter / Year hand back the whole period (to its last day); Custom as picked.
 */
export function DatesPeriodButton({
  start,
  end,
  onDates,
  applyLabel = 'Show',
  testId,
}: {
  start?: string;
  end?: string;
  onDates: (from: string, to: string) => void;
  applyLabel?: string;
  testId?: string;
}) {
  const today = jamaicaDay(new Date().toISOString());
  const period = start && end ? periodFromDates(start, end, today) : periodContaining('week', today, today);
  return (
    <PeriodButton
      period={period}
      today={today}
      applyLabel={applyLabel}
      testId={testId}
      onChange={(p) => {
        const d = listDates(p);
        onDates(d.from, d.to);
      }}
    />
  );
}
