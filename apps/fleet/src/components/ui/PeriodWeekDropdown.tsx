import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { addYears, endOfMonth, format, startOfMonth } from 'date-fns';
import { Calendar as CalendarIcon, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import type { DateRange } from 'react-day-picker';
import { cn } from './utils';
import { Calendar } from './calendar';
import { Button } from './button';
import {
  generatePeriodWeekOptions,
  findPeriodWeekOptionByRange,
  type PeriodWeekOption,
  ENTIRE_PERIOD_OPTION_ID,
  ALL_TIME_PERIOD_OPTION,
  CUSTOM_RANGE_OPTION_ID,
} from '../../utils/periodWeekOptions';

function fmtYmd(ymd: string, fmt: string) {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  return format(new Date(y, m - 1, d), fmt);
}

function ymdToDate(ymd?: string): Date | undefined {
  if (!ymd) return undefined;
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return undefined;
  return new Date(y, m - 1, d);
}

export interface PeriodWeekDropdownProps {
  /** yyyy-MM-dd — when set with selectedEnd, highlights matching preset row */
  selectedStart?: string;
  selectedEnd?: string;
  onSelect: (period: PeriodWeekOption) => void;
  weekCount?: number;
  /** When set, these options replace rolling week presets (e.g. weeks for a chosen date range). */
  optionsOverride?: PeriodWeekOption[];
  /** IANA fleet timezone — anchors the rolling week presets to the fleet-tz calendar day. */
  timezone?: string;
  /** Context label on the trigger when no specific week is highlighted (e.g. overall range). Must not be set when a week row is selected, or it hides the selected week label. */
  headerLabel?: string;
  /** Prepends “Entire selected period” to clear a week drill-down. */
  prependEntireOption?: boolean;
  /** Prepends “All time” (empty start/end) for shared ledger period clearing (R-08). */
  prependAllTimeOption?: boolean;
  /** Appends “Custom range…” with a calendar for any start/end (beyond rolling week presets). */
  allowCustomRange?: boolean;
  /** Align the floating menu to the trigger’s start (left) or end (right). */
  menuAlign?: 'start' | 'end';
  className?: string;
  buttonClassName?: string;
  placeholder?: string;
  /** When true, the control is non-interactive (e.g. primary date preset is not “All time”). */
  disabled?: boolean;
  /** Native tooltip when disabled */
  title?: string;
}

export function PeriodWeekDropdown({
  selectedStart,
  selectedEnd,
  onSelect,
  weekCount = 12,
  optionsOverride,
  timezone,
  headerLabel,
  prependEntireOption = false,
  prependAllTimeOption = false,
  allowCustomRange = false,
  menuAlign = 'start',
  className,
  buttonClassName,
  placeholder = 'Select week period',
  disabled = false,
  title,
}: PeriodWeekDropdownProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuStyleRef = useRef<React.CSSProperties>({});
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<'weeks' | 'custom'>('weeks');
  const [draftRange, setDraftRange] = useState<DateRange | undefined>();
  // Month the day calendar shows; the month grid above jumps it straight to any month.
  const [viewMonth, setViewMonth] = useState<Date>(() => startOfMonth(new Date()));
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});

  // Portal + fixed coords so the menu isn’t clipped by AppLayout overflow-auto / right edge.
  // Do NOT listen to capture-phase scroll: scrolling the menu list (or Sheet body) used to
  // call setMenuStyle in a tight loop and freeze the tab.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const el = triggerRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const gap = 4;
      const next: React.CSSProperties = {
        position: 'fixed',
        top: r.bottom + gap,
        zIndex: 200,
      };
      if (menuAlign === 'end') {
        next.right = Math.max(8, window.innerWidth - r.right);
        next.left = 'auto';
      } else {
        next.left = Math.min(r.left, window.innerWidth - 296);
        next.right = 'auto';
      }
      const prev = menuStyleRef.current;
      if (
        prev.top === next.top &&
        prev.left === next.left &&
        prev.right === next.right &&
        prev.zIndex === next.zIndex
      ) {
        return;
      }
      menuStyleRef.current = next;
      setMenuStyle(next);
    };
    place();
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('resize', place);
    };
  }, [open, menuAlign, panel]);

  const options = useMemo(() => {
    let base = optionsOverride ?? generatePeriodWeekOptions(weekCount, timezone);
    if (prependEntireOption) {
      const entire: PeriodWeekOption = {
        id: ENTIRE_PERIOD_OPTION_ID,
        label: 'Entire selected period',
        startDate: '',
        endDate: '',
      };
      base = [entire, ...base];
    }
    if (prependAllTimeOption) {
      base = [ALL_TIME_PERIOD_OPTION, ...base];
    }
    return base;
  }, [optionsOverride, weekCount, prependEntireOption, prependAllTimeOption, timezone]);

  const matched = useMemo(() => {
    if ((prependEntireOption || prependAllTimeOption) && !selectedStart && !selectedEnd) {
      return options[0];
    }
    return findPeriodWeekOptionByRange(options, selectedStart, selectedEnd);
  }, [prependEntireOption, prependAllTimeOption, options, selectedStart, selectedEnd]);

  const isCustomSelected = allowCustomRange && !matched && Boolean(selectedStart && selectedEnd);

  const displayLabel =
    headerLabel && headerLabel.trim().length > 0
      ? headerLabel
      : (matched?.label ??
        (selectedStart && selectedEnd
          ? `${fmtYmd(selectedStart, 'MMM d, yyyy')} – ${fmtYmd(selectedEnd, 'MMM d, yyyy')}`
          : placeholder));

  // Seed calendar when opening custom panel (or when already on a custom selection)
  useEffect(() => {
    if (!open || panel !== 'custom') return;
    setDraftRange({
      from: ymdToDate(selectedStart),
      to: ymdToDate(selectedEnd),
    });
    setViewMonth(startOfMonth(ymdToDate(selectedStart) ?? new Date()));
  }, [open, panel, selectedStart, selectedEnd]);

  const close = () => {
    setOpen(false);
    setPanel('weeks');
  };

  const goToWeeks = () => setPanel('weeks');

  const openCustomPanel = () => {
    setDraftRange({
      from: ymdToDate(selectedStart),
      to: ymdToDate(selectedEnd),
    });
    setPanel('custom');
  };

  /** Picks a whole month in one click and shows it below, so days can still be changed. */
  const pickMonth = (monthIndex: number) => {
    const first = new Date(viewMonth.getFullYear(), monthIndex, 1);
    setViewMonth(first);
    setDraftRange({ from: first, to: endOfMonth(first) });
  };

  const applyCustomRange = () => {
    if (!draftRange?.from) return;
    const from = draftRange.from;
    const to = draftRange.to ?? draftRange.from;
    onSelect({
      id: CUSTOM_RANGE_OPTION_ID,
      label: `${format(from, 'MMM d, yyyy')} – ${format(to, 'MMM d, yyyy')}`,
      startDate: format(from, 'yyyy-MM-dd'),
      endDate: format(to, 'yyyy-MM-dd'),
    });
    close();
  };

  return (
    <div className={cn('relative', className)}>
      <button
        ref={triggerRef}
        type="button"
        title={title}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          if (open) {
            close();
            return;
          }
          // Always land on week list first — custom calendar is opt-in via “Custom range…”.
          setPanel('weeks');
          setOpen(true);
        }}
        className={cn(
          'flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors',
          matched || isCustomSelected
            ? 'border-indigo-300 bg-indigo-50 dark:bg-indigo-900/25 text-indigo-800 dark:text-indigo-200'
            : 'border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-500',
          disabled && 'opacity-50 cursor-not-allowed pointer-events-none',
          buttonClassName,
        )}
      >
        <CalendarIcon className="h-3.5 w-3.5 shrink-0 opacity-70" />
        <span className="truncate max-w-[200px] sm:max-w-[260px]">{displayLabel}</span>
        <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 opacity-60 transition-transform', open && 'rotate-180')} />
      </button>

      {open &&
        !disabled &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[199]" aria-hidden data-period-week-backdrop onClick={close} />
            <div
              ref={menuRef}
              data-period-week-menu
              className={cn(
                'overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-800',
                panel === 'custom' ? 'w-auto' : 'w-72 max-h-80',
              )}
              style={menuStyle}
              role="listbox"
            >
              {panel === 'weeks' ? (
                <>
                  <div className="border-b border-slate-100 px-3 py-2 dark:border-slate-700">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Week periods
                    </p>
                  </div>
                  <div className="max-h-60 overflow-y-auto py-1">
                    {options.map((period) => {
                      const isSel = matched?.id === period.id;
                      return (
                        <button
                          key={period.id}
                          type="button"
                          role="option"
                          aria-selected={isSel}
                          onClick={() => {
                            // Close first so scroll listeners unmount before parent re-fetch/reflow
                            close();
                            onSelect(period);
                          }}
                          className={cn(
                            'flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs transition-colors',
                            isSel
                              ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-200'
                              : 'text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-700/50',
                          )}
                        >
                          <span
                            className={cn(
                              'h-2 w-2 shrink-0 rounded-full',
                              isSel ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600',
                            )}
                          />
                          <span className="font-medium">{period.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  {allowCustomRange && (
                    <div className="border-t border-slate-100 dark:border-slate-700">
                      <button
                        type="button"
                        role="option"
                        aria-selected={isCustomSelected}
                        onClick={openCustomPanel}
                        className={cn(
                          'flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-xs font-semibold transition-colors',
                          isCustomSelected
                            ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-200'
                            : 'text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-900/20',
                        )}
                      >
                        <CalendarIcon className="h-3.5 w-3.5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">
                          {isCustomSelected && selectedStart && selectedEnd
                            ? `Custom: ${fmtYmd(selectedStart, 'MMM d')} – ${fmtYmd(selectedEnd, 'MMM d, yyyy')}`
                            : 'Custom range…'}
                        </span>
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="p-3 space-y-3 min-w-[280px]">
                  <button
                    type="button"
                    onClick={goToWeeks}
                    className="flex w-full items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-700/40 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <ChevronLeft className="h-3.5 w-3.5 shrink-0" />
                    Back to week periods
                  </button>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Pick a custom date range
                  </p>
                  <MonthGrid
                    view={viewMonth}
                    range={draftRange}
                    onYear={(step) => setViewMonth((m) => startOfMonth(addYears(m, step)))}
                    onMonth={pickMonth}
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Pick a month above for the whole month, or pick days below.
                  </p>
                  <Calendar
                    mode="range"
                    numberOfMonths={1}
                    fixedWeeks
                    month={viewMonth}
                    onMonthChange={(m) => setViewMonth(startOfMonth(m))}
                    selected={draftRange}
                    onSelect={setDraftRange}
                    className="p-0"
                  />
                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      size="sm"
                      className="flex-1 h-8 text-xs bg-indigo-600 hover:bg-indigo-700 text-white"
                      disabled={!draftRange?.from}
                      onClick={applyCustomRange}
                    >
                      Apply range
                    </Button>
                    <Button size="sm" variant="outline" className="h-8 text-xs" onClick={close}>
                      Close
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Year bar plus 12 month buttons: reach any month in one or two clicks. */
export function MonthGrid({
  view,
  range,
  onYear,
  onMonth,
}: {
  view: Date;
  range?: DateRange;
  onYear: (step: number) => void;
  onMonth: (monthIndex: number) => void;
}) {
  const year = view.getFullYear();
  const now = new Date();
  // A month is "picked" when the range is exactly that whole month.
  const pickedMonth =
    range?.from && range.to &&
    range.from.getDate() === 1 &&
    range.from.getFullYear() === range.to.getFullYear() &&
    range.from.getMonth() === range.to.getMonth() &&
    range.to.getDate() === endOfMonth(range.from).getDate()
      ? range.from
      : null;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <button
          type="button"
          aria-label="Previous year"
          onClick={() => onYear(-1)}
          className="flex h-11 w-11 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">{year}</span>
        <button
          type="button"
          aria-label="Next year"
          onClick={() => onYear(1)}
          className="flex h-11 w-11 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        {MONTHS.map((name, i) => {
          const picked = pickedMonth && pickedMonth.getFullYear() === year && pickedMonth.getMonth() === i;
          const shown = !picked && view.getMonth() === i;
          const isNow = now.getFullYear() === year && now.getMonth() === i;
          return (
            <button
              key={name}
              type="button"
              aria-pressed={Boolean(picked)}
              onClick={() => onMonth(i)}
              className={cn(
                'h-11 rounded-md border text-sm font-medium transition-colors',
                picked
                  ? 'border-indigo-600 bg-indigo-600 text-white'
                  : shown
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-500/60 dark:bg-indigo-500/15 dark:text-indigo-200'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700',
                isNow && !picked && 'ring-2 ring-inset ring-indigo-300 dark:ring-indigo-500/60',
              )}
            >
              {name}
            </button>
          );
        })}
      </div>
    </div>
  );
}
