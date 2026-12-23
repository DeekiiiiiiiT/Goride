import { useMemo, useState } from 'react';
import { format, addDays } from 'date-fns';
import { Calendar as CalendarIcon, Check, ChevronDown } from 'lucide-react';
import type { DateRange } from 'react-day-picker';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { Calendar } from '../ui/calendar';
import { cn } from '../ui/utils';
import { useIsMobile } from '../ui/use-mobile';
import {
  generatePeriodWeekOptions,
  findPeriodWeekOptionByRange,
  type PeriodWeekOption,
} from '../../utils/periodWeekOptions';
import { MoneyPopup, btn, headingFont, periodLabel } from '../money/moneyLook';

const SETTLEMENT_WINDOW_COUNT = 8;
/** Settlement windows open/close Monday 4:00 AM (statement dates stay Mon–Sun). */
const SETTLEMENT_DISPLAY_HOUR = 4;

export type EarningsPeriodValue = {
  startDate: string;
  endDate: string;
};

type Props = {
  value: EarningsPeriodValue;
  onChange: (next: EarningsPeriodValue) => void;
  className?: string;
};

function ymdToLocalDate(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1, 0, 0, 0, 0);
}

/** Full Monday 4:00 AM → next Monday 4:00 AM label (tooltip). */
function settlementWindowFullLabel(startDate: string, endDate: string): string {
  const start = ymdToLocalDate(startDate);
  start.setHours(SETTLEMENT_DISPLAY_HOUR, 0, 0, 0);
  const end = addDays(ymdToLocalDate(endDate), 1);
  end.setHours(SETTLEMENT_DISPLAY_HOUR, 0, 0, 0);
  const stamp = (d: Date) => format(d, 'EEE MMM d, yyyy h:mm a');
  return `${stamp(start)} to ${stamp(end)}`;
}

export function generateEarningsSettlementWindows(count = SETTLEMENT_WINDOW_COUNT): PeriodWeekOption[] {
  return generatePeriodWeekOptions(count).map((w) => ({
    ...w,
    label: periodLabel(w.startDate, w.endDate),
  }));
}

const WINDOW_NOTE = 'Each window opens Monday at 4:00 AM and closes the next Monday at 4:00 AM.';
const CUSTOM_NOTE = 'Pick a start and end date for the custom period.';

/** Phone: full-width calendar with days big enough for a finger. */
const PHONE_CALENDAR = {
  months: 'w-full',
  month: 'w-full space-y-3',
  caption: 'relative flex h-12 items-center justify-center',
  caption_label: 'text-[17px] font-bold text-[#0b1026]',
  nav: 'absolute inset-x-0 top-0 flex h-12 items-center justify-between',
  nav_button_previous: 'static',
  nav_button_next: 'static',
  nav_button: 'inline-flex h-12 w-12 items-center justify-center rounded-full text-[#0b1026] hover:bg-[#f5f6fe]',
  table: 'w-full border-collapse',
  head_row: 'flex w-full',
  head_cell: 'flex-1 text-center text-[13px] font-semibold text-[#475569]',
  row: 'mt-1 flex w-full',
  cell: 'h-12 flex-1 p-0 text-center [&:has([aria-selected])]:bg-[#e0e7ff] first:rounded-l-2xl last:rounded-r-2xl [&:has(.day-range-start)]:rounded-l-2xl [&:has(.day-range-end)]:rounded-r-2xl',
  day: 'h-12 w-full rounded-2xl p-0 text-[15px] text-[#0b1026]',
  day_selected: '',
  day_today: 'font-bold !text-[#4f46e5]',
  day_outside: 'day-outside text-[#64748b]',
  day_range_start: 'day-range-start !bg-gradient-to-r !from-[#4f46e5] !to-[#0ea5e9] !text-white',
  day_range_end: 'day-range-end !bg-gradient-to-r !from-[#4f46e5] !to-[#0ea5e9] !text-white',
  day_range_middle: 'font-semibold',
};

/**
 * The picker itself (two tabs: settlement windows, custom range). Used in the desktop pop-over,
 * the phone "Choose period" sheet and the Earnings phone filter sheet.
 */
export function PeriodPickerBody({
  value,
  onPick,
  onClose,
  windowCount = SETTLEMENT_WINDOW_COUNT,
  startOnList = false,
}: {
  value: EarningsPeriodValue;
  onPick: (next: EarningsPeriodValue) => void;
  onClose?: () => void;
  /** How many settlement weeks to list (Earnings 8, Driver Settlements 16). */
  windowCount?: number;
  /** Open on the week list even when the current period is a custom range. */
  startOnList?: boolean;
}) {
  const windows = useMemo(() => generateEarningsSettlementWindows(windowCount), [windowCount]);
  const matched = useMemo(
    () => findPeriodWeekOptionByRange(windows, value.startDate, value.endDate),
    [windows, value.startDate, value.endDate],
  );
  const phone = useIsMobile();
  const [tab, setTab] = useState<'settlement' | 'custom'>(matched || startOnList ? 'settlement' : 'custom');
  const [listOpen, setListOpen] = useState(true);
  const [draft, setDraft] = useState<DateRange | undefined>(() => ({
    from: value.startDate ? ymdToLocalDate(value.startDate) : undefined,
    to: value.endDate ? ymdToLocalDate(value.endDate) : undefined,
  }));

  const applyCustom = () => {
    if (!draft?.from) return;
    const to = draft.to ?? draft.from;
    onPick({ startDate: format(draft.from, 'yyyy-MM-dd'), endDate: format(to, 'yyyy-MM-dd') });
  };

  const tabCls = (on: boolean) =>
    cn(
      'min-h-[44px] border-b-[3px] px-1 text-[15px] font-semibold transition-colors',
      on ? 'border-[#4f46e5] text-[#0b1026] dark:text-slate-50' : 'border-transparent text-[#475569] hover:text-[#0b1026] dark:text-slate-400',
    );

  return (
    <div data-testid="period-picker">
      <div role="tablist" aria-label="Period type" className="flex gap-6 border-b border-[#eef0f6] dark:border-slate-800">
        <button type="button" role="tab" aria-selected={tab === 'settlement'} className={tabCls(tab === 'settlement')} onClick={() => setTab('settlement')}>
          Settlement window
        </button>
        <button type="button" role="tab" aria-selected={tab === 'custom'} className={tabCls(tab === 'custom')} onClick={() => setTab('custom')}>
          Custom range
        </button>
      </div>

      {tab === 'settlement' ? (
        <div className="mt-4">
          {!phone ? (
            <button
              type="button"
              aria-expanded={listOpen}
              onClick={() => setListOpen((v) => !v)}
              className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-left text-[15px] font-semibold text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
            >
              <span className="min-w-0 flex-1 truncate tabular-nums">{matched?.label ?? 'Pick a settlement window'}</span>
              <ChevronDown className={cn('h-4 w-4 shrink-0 text-[#64748b] transition-transform', listOpen && 'rotate-180')} aria-hidden />
            </button>
          ) : null}
          {listOpen || phone ? (
            <ul className={cn('overflow-hidden rounded-[16px] border border-[#e2e8f0] dark:border-slate-700', !phone && 'mt-2')}>
              {windows.map((w) => {
                const on = matched?.id === w.id;
                return (
                  <li key={w.id} className="border-b border-[#eef0f6] last:border-b-0 dark:border-slate-800">
                    <button
                      type="button"
                      aria-pressed={on}
                      title={settlementWindowFullLabel(w.startDate, w.endDate)}
                      onClick={() => onPick({ startDate: w.startDate, endDate: w.endDate })}
                      className={cn(
                        'flex min-h-[48px] w-full items-center justify-between gap-2 px-4 text-left text-[15px] tabular-nums',
                        on
                          ? 'bg-[#e0e7ff] font-semibold text-[#0b1026] dark:bg-indigo-950/60 dark:text-slate-50'
                          : 'text-[#0b1026] hover:bg-[#f8f9fe] dark:text-slate-200 dark:hover:bg-slate-800',
                      )}
                    >
                      {w.label}
                      {on ? <Check className="h-4 w-4 text-[#4f46e5]" aria-hidden /> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          <p className="mt-3 text-[13px] leading-5 text-[#475569] dark:text-slate-400">{phone ? 'Weeks run Monday 4:00 AM to Monday 4:00 AM.' : WINDOW_NOTE}</p>
          {phone && onClose ? (
            <button type="button" onClick={onClose} className={cn(btn.secondary, 'mt-5 w-full')}>
              Close
            </button>
          ) : null}
        </div>
      ) : (
        <div className="mt-3">
          <Calendar
            mode="range"
            numberOfMonths={1}
            weekStartsOn={1}
            defaultMonth={draft?.from ?? (value.startDate ? ymdToLocalDate(value.startDate) : new Date())}
            selected={draft}
            onSelect={setDraft}
            className={phone ? 'p-0' : 'mx-auto'}
            classNames={phone ? PHONE_CALENDAR : undefined}
          />
          <p id="custom-range-note" className="mt-2 text-[13px] leading-5 text-[#475569] dark:text-slate-400">
            {CUSTOM_NOTE}
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button type="button" disabled={!draft?.from} aria-describedby="custom-range-note" onClick={applyCustom} className={btn.primary}>
              Apply range
            </button>
            {onClose ? (
              <button type="button" onClick={onClose} className={btn.secondary}>
                Close
              </button>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

/** Period button. Desktop: pop-over under the button. Phone: "Choose period" bottom sheet. */
export function EarningsPeriodFilter({ value, onChange, className, windowCount, startOnList }: Props & { windowCount?: number; startOnList?: boolean }) {
  const [open, setOpen] = useState(false);
  const phone = useIsMobile();
  const label = value.startDate && value.endDate ? periodLabel(value.startDate, value.endDate) : 'Pick a period';

  const trigger = (
    <button
      type="button"
      aria-label={`Period: ${label}. Change period`}
      onClick={phone ? () => setOpen(true) : undefined}
      data-testid="period-button"
      className={cn(
        'inline-flex min-h-[52px] max-w-full items-center gap-3 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-left text-[15px] font-semibold text-[#0b1026] shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] hover:bg-[#f8f9fe] md:min-h-[48px] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100',
        className,
      )}
      style={headingFont}
    >
      <span className="min-w-0 flex-1 truncate tabular-nums">{label}</span>
      <CalendarIcon className="h-4 w-4 shrink-0 text-[#64748b]" aria-hidden />
    </button>
  );

  const pick = (next: EarningsPeriodValue) => {
    onChange(next);
    setOpen(false);
  };

  if (phone) {
    return (
      <>
        {trigger}
        <MoneyPopup open={open} onOpenChange={setOpen} title="Choose period">
          {open ? <PeriodPickerBody value={value} onPick={pick} onClose={() => setOpen(false)} windowCount={windowCount} startOnList={startOnList} /> : null}
        </MoneyPopup>
      </>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align="end"
        className="max-h-[min(var(--radix-popover-content-available-height),640px)] w-[min(100vw-2rem,360px)] overflow-y-auto rounded-[24px] border-[#eef0f6] p-4 shadow-[0_30px_60px_-20px_rgba(15,23,42,0.35)] dark:border-slate-800"
      >
        {open ? <PeriodPickerBody value={value} onPick={pick} onClose={() => setOpen(false)} windowCount={windowCount} startOnList={startOnList} /> : null}
      </PopoverContent>
    </Popover>
  );
}

/** Default = most recent settlement window (this week). */
export function initialEarningsPeriod(): EarningsPeriodValue {
  const week = generateEarningsSettlementWindows(1)[0];
  return {
    startDate: week?.startDate ?? format(new Date(), 'yyyy-MM-dd'),
    endDate: week?.endDate ?? format(new Date(), 'yyyy-MM-dd'),
  };
}

/** Period from the web address (?from=&to=), else the default window. */
export function periodFromUrl(): EarningsPeriodValue {
  if (typeof window === 'undefined') return initialEarningsPeriod();
  const sp = new URLSearchParams(window.location.search);
  const from = sp.get('from');
  const to = sp.get('to');
  const ok = (s: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
  if (ok(from) && ok(to) && from! <= to!) return { startDate: from!, endDate: to! };
  return initialEarningsPeriod();
}
