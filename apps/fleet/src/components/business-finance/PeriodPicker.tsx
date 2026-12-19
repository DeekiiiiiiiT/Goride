/**
 * Shared date filter: Month · Quarter · Year · Custom, with back/next arrows.
 * Custom opens a box with the Fuel page's week list beside an open calendar.
 * Used by Statements and Expense Hub.
 */
import { useMemo, useState } from 'react';
import { endOfMonth, format, startOfMonth } from 'date-fns';
import type { DateRange } from 'react-day-picker';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { customPeriod, daysBetween, periodContaining, periodTitle, rangeLabel, shiftPeriod, type ReportPeriod } from '@roam/finance-core';
import { Dialog, Segmented } from './statements/stLook';
import { cx, r } from './statements/stLook';
import { Calendar } from '../ui/calendar';
import { MonthGrid } from '../ui/PeriodWeekDropdown';
import { weekChoices, type WeekChoice } from './statements/statementsCustomWeeks';

type Kind = 'month' | 'quarter' | 'year' | 'custom';
const KINDS: Array<{ value: Kind; label: string }> = [
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
  { value: 'year', label: 'Year' },
  { value: 'custom', label: 'Custom' },
];

const YMD = /^\d{4}-\d{2}-\d{2}$/;

function ymdDate(ymd: string): Date | undefined {
  if (!YMD.test(ymd)) return undefined;
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function CustomDialog({ period, today, onClose, onApply, applyLabel = 'Show statements' }: {
  period: ReportPeriod;
  today: string;
  onClose: () => void;
  onApply: (p: ReportPeriod) => void;
  applyLabel?: string;
}) {
  const [range, setRange] = useState<DateRange | undefined>(() => ({ from: ymdDate(period.from), to: ymdDate(period.to) }));
  const [month, setMonth] = useState<Date>(() => startOfMonth(ymdDate(period.from) ?? new Date()));
  const weeks = useMemo(() => weekChoices(today), [today]);
  const from = range?.from ? format(range.from, 'yyyy-MM-dd') : '';
  // One day picked so far counts as a one-day range.
  const to = range?.to ? format(range.to, 'yyyy-MM-dd') : from;
  const ok = YMD.test(from) && YMD.test(to) && from <= to && to <= today && daysBetween(from, to) <= 400;
  const pickedWeek = weeks.find((w) => w.from === from && w.to === to);
  const todayDate = ymdDate(today);

  const pickWeek = (w: WeekChoice) => {
    setRange({ from: ymdDate(w.from), to: ymdDate(w.to) });
    setMonth(startOfMonth(ymdDate(w.from) ?? new Date()));
  };

  /** Whole month in one click (to today for this month), like the Fuel page's custom range. */
  const pickMonth = (monthIndex: number) => {
    const first = new Date(month.getFullYear(), monthIndex, 1);
    if (todayDate && first > todayDate) return;
    const last = endOfMonth(first);
    setMonth(first);
    setRange({ from: first, to: todayDate && last > todayDate ? todayDate : last });
  };

  /** A full range is already picked: the next click starts a new one (not stretch the old). */
  const pickDays = (next: DateRange | undefined, day: Date) => {
    if (range?.from && range?.to) {
      setRange({ from: day, to: undefined });
      return;
    }
    setRange(next);
  };

  return (
    <Dialog
      title="Pick your own dates"
      subtitle="Pick a week, or pick any days on the calendar. Up to 400 days."
      onClose={onClose}
      width={720}
      testId="period-custom-dialog"
      footer={
        <>
          <button type="button" className={cx(r.btn, 'max-md:hidden')} onClick={onClose}>Cancel</button>
          <button type="button" className={cx(r.btnPrimary, 'max-md:w-full')} disabled={!ok} onClick={() => onApply(customPeriod(from, to))}>{applyLabel}</button>
        </>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,240px)_minmax(0,1fr)] gap-4">
        <div className="min-w-0">
          <p className={cx(r.label, 'mb-2')}>Weeks</p>
          <div className="max-h-[188px] sm:max-h-[332px] overflow-y-auto rounded-xl border border-[#e2e8f0] dark:border-slate-700" role="listbox" aria-label="Weeks">
            {weeks.map((w) => {
              const on = pickedWeek?.id === w.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  role="option"
                  aria-selected={on}
                  onClick={() => pickWeek(w)}
                  className={cx(
                    'flex w-full min-h-[44px] items-center gap-2.5 px-3 py-2 text-left text-[13px] transition-colors border-b border-[#f1f5f9] last:border-b-0 dark:border-[#22222e]',
                    on
                      ? 'bg-[#eef2ff] text-[#3730a3] font-semibold dark:bg-[#818cf8]/15 dark:text-[#c7d2fe]'
                      : 'hover:bg-[#f8fafc] dark:hover:bg-[#1e1e2a]',
                  )}
                >
                  <span className={cx('h-2 w-2 shrink-0 rounded-full', on ? 'bg-[#10b981]' : 'bg-[#cbd5e1] dark:bg-[#475569]')} />
                  <span className="min-w-0">
                    <span className="block truncate">{w.label}</span>
                    {w.toToday ? <span className={cx(r.small, r.muted, 'block')}>This week so far</span> : null}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="min-w-0">
          <p className={cx(r.label, 'mb-2')}>Or pick a month or days</p>
          <div className="rounded-xl border border-[#eef0f6] dark:border-slate-700 p-3 space-y-3">
            <MonthGrid
              view={month}
              range={range}
              onYear={(step) => setMonth((m) => startOfMonth(new Date(m.getFullYear() + step, m.getMonth(), 1)))}
              onMonth={pickMonth}
            />
            <div className="flex justify-center">
            <Calendar
              mode="range"
              numberOfMonths={1}
              fixedWeeks
              weekStartsOn={1}
              month={month}
              onMonthChange={setMonth}
              selected={range}
              onSelect={pickDays}
              disabled={todayDate ? { after: todayDate } : undefined}
              toDate={todayDate}
              className="p-0"
            />
            </div>
          </div>
        </div>
      </div>
      <p className={cx(r.small, 'mt-4')} data-testid="period-custom-summary">
        {from ? `${rangeLabel(from, to)} · ${daysBetween(from, to) + 1} day${from === to ? '' : 's'}` : 'Pick a week or a first day.'}
      </p>
      {!ok && from ? <p className={cx(r.small, r.red, 'mt-1')}>Pick up to 400 days, no later than today.</p> : null}
    </Dialog>
  );
}


/** The Month · Quarter · Year · Custom bar with arrows, and its Custom box. */
export function PeriodPicker({ period, today, onChange, testId, applyLabel, stacked = false }: {
  period: ReportPeriod;
  today: string;
  onChange: (p: ReportPeriod) => void;
  testId?: string;
  /** Words on the Custom box's main button, e.g. Show expenses. */
  applyLabel?: string;
  /** Phone period sheet: full-width choice, then the arrows row under it. */
  stacked?: boolean;
}) {
  const [custom, setCustom] = useState(false);
  const nextDisabled = period.kind === 'custom' || period.fullTo >= today;
  const setKind = (k: Kind) => {
    if (k === 'custom') {
      setCustom(true);
      return;
    }
    onChange(periodContaining(k, period.to, today));
  };
  return (
    <div className={stacked ? 'flex flex-col gap-4' : 'contents'}>
      <Segmented<Kind> value={period.kind === 'week' ? 'month' : (period.kind as Kind)} options={KINDS} onChange={setKind} full={stacked} />
      <div className={cx('items-center gap-1', stacked ? 'flex justify-between' : 'inline-flex')}>
        <button type="button" className={r.round} aria-label="Previous period" onClick={() => onChange(shiftPeriod(period, -1, today))} disabled={period.kind === 'custom'}>
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className={cx(r.label, 'px-2 min-w-[120px] text-center')} data-testid={testId}>
          {periodTitle(period)}
        </span>
        <button type="button" className={r.round} aria-label="Next period" onClick={() => onChange(shiftPeriod(period, 1, today))} disabled={nextDisabled}>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
      {custom ? (
        <CustomDialog
          period={period}
          today={today}
          applyLabel={applyLabel}
          onClose={() => setCustom(false)}
          onApply={(p) => {
            setCustom(false);
            onChange(p);
          }}
        />
      ) : null}
    </div>
  );
}

/** A from/to pair as the matching month, quarter or year, else Custom. */
export function periodFromRange(from: string, to: string, today: string): ReportPeriod {
  for (const k of ['month', 'quarter', 'year'] as const) {
    const p = periodContaining(k, from, today);
    if (p.from === from && (p.to === to || p.fullTo === to)) return p;
  }
  return customPeriod(from, to);
}
