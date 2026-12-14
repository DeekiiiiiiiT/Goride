import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { addYears, endOfMonth, format, startOfMonth } from 'date-fns';
import { Calendar as CalendarIcon, Check, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { DateRange } from 'react-day-picker';
import { cn } from './utils';
import { useIsMobile } from './use-mobile';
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
  /**
   * Opt-in look. 'rfd' = the Roam Fleet driver page (48px trigger, rounded menu with a
   * "This week" chip on desktop, bottom sheet with Apply on phones). Needs driversLook.css
   * loaded by the caller. Default keeps the original compact look everywhere else.
   */
  variant?: 'default' | 'rfd';
  /** Heading shown at the top of the menu ('rfd' variant only). */
  menuTitle?: string;
  /** Accessible name for the trigger ('rfd' variant only). */
  ariaLabel?: string;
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
  variant = 'default',
  menuTitle = 'Settlement week',
  ariaLabel,
}: PeriodWeekDropdownProps) {
  const rfd = variant === 'rfd';
  const isMobile = useIsMobile();
  /** 'rfd' on a phone: a bottom sheet where a tap picks and "Apply range" commits. */
  const sheet = rfd && isMobile;
  const [draftWeekId, setDraftWeekId] = useState<string | null>(null);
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
        next.left = rfd
          ? Math.max(8, Math.min(r.left, window.innerWidth - 368))
          : Math.min(r.left, window.innerWidth - 296);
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
  }, [open, menuAlign, panel, rfd]);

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

  // 'rfd' only: Escape closes the menu / sheet, and the sheet starts on the applied week.
  useEffect(() => {
    if (!rfd || !open) return;
    setDraftWeekId(matched?.id ?? null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setPanel('weeks');
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rfd, open]);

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

  const customPanel = (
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
  );

  if (rfd) {
    // Only the rolling presets have a "this week" row (week-0 is the week holding today).
    const thisWeekId = optionsOverride ? undefined : 'week-0';
    const customLabel =
      isCustomSelected && selectedStart && selectedEnd
        ? `Custom: ${fmtYmd(selectedStart, 'MMM d')} – ${fmtYmd(selectedEnd, 'MMM d, yyyy')}`
        : 'Custom range…';
    const draftWeek = options.find((o) => o.id === draftWeekId);
    const pickWeek = (period: PeriodWeekOption) => {
      if (sheet) {
        setDraftWeekId(period.id);
        return;
      }
      close();
      onSelect(period);
    };
    const applyDraftWeek = () => {
      if (!draftWeek) return;
      close();
      onSelect(draftWeek);
    };
    const weekRows = options.map((period) => {
      const isSel = sheet ? draftWeekId === period.id : matched?.id === period.id;
      const isThisWeek = period.id === thisWeekId;
      return (
        <button
          key={period.id}
          type="button"
          role="option"
          aria-selected={isSel}
          onClick={() => pickWeek(period)}
          className={cn(
            'flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] transition-colors md:min-h-12',
            isSel
              ? 'bg-indigo-50 font-semibold text-[var(--rfd-primary)] dark:bg-indigo-500/15 dark:text-indigo-200'
              : 'text-[var(--rfd-ink)] hover:bg-[var(--rfd-hover)]',
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'h-2 w-2 shrink-0 rounded-full',
              isSel || isThisWeek ? 'bg-[var(--rfd-primary)]' : 'bg-slate-300 dark:bg-slate-600',
            )}
          />
          <span className="min-w-0 flex-1 truncate">{period.label}</span>
          {isThisWeek ? <span className="rfd-chip rfd-chip-info shrink-0 !text-[12px]">This week</span> : null}
          {isSel ? <Check className="h-[18px] w-[18px] shrink-0" aria-hidden="true" /> : null}
        </button>
      );
    });
    const customButton = allowCustomRange ? (
      <button
        type="button"
        role="option"
        aria-selected={isCustomSelected}
        onClick={openCustomPanel}
        className={cn(
          'rfd-btn rfd-btn-secondary rfd-btn-sm w-full',
          isCustomSelected && '!border-[var(--rfd-primary)] !text-[var(--rfd-primary)]',
        )}
      >
        <CalendarIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 truncate">{customLabel}</span>
      </button>
    ) : null;

    return (
      <div className={cn('relative', className)}>
        <button
          ref={triggerRef}
          type="button"
          title={title}
          disabled={disabled}
          aria-label={ariaLabel ? `${ariaLabel}: ${displayLabel}` : undefined}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => {
            if (disabled) return;
            if (open) {
              close();
              return;
            }
            setPanel('weeks');
            setOpen(true);
          }}
          className={cn(
            'flex h-11 w-full items-center gap-2.5 rounded-[14px] border-[1.5px] border-[var(--rfd-border)] bg-[var(--rfd-card)] px-4 text-[15px] font-semibold text-[var(--rfd-ink)] transition-colors hover:bg-[var(--rfd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rfd-primary)] md:h-12',
            open && 'border-[var(--rfd-primary)] text-[var(--rfd-primary)] ring-[3px] ring-indigo-500/15',
            disabled && 'pointer-events-none cursor-not-allowed opacity-50',
            buttonClassName,
          )}
        >
          <CalendarIcon className="h-[18px] w-[18px] shrink-0 text-[var(--rfd-muted)]" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-left">{displayLabel}</span>
          <ChevronDown
            className={cn('h-[18px] w-[18px] shrink-0 text-[var(--rfd-muted)] transition-transform', open && 'rotate-180')}
            aria-hidden="true"
          />
        </button>

        {open &&
          !disabled &&
          createPortal(
            sheet ? (
              <>
                <div
                  className="fixed inset-0 z-[199] bg-slate-900/40"
                  aria-hidden
                  data-period-week-backdrop
                  onClick={close}
                />
                <div
                  ref={menuRef}
                  data-period-week-menu
                  role="dialog"
                  aria-modal="true"
                  aria-label={menuTitle}
                  className="rfd flex max-h-[88dvh] flex-col rounded-t-[28px] bg-[var(--rfd-card)] pb-[max(16px,env(safe-area-inset-bottom,0px))] shadow-[0_-12px_40px_-12px_rgb(15_23_42/0.35)]"
                  style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 200 }}
                >
                  <span aria-hidden="true" className="mx-auto mt-3 h-1.5 w-11 rounded-full bg-slate-300 dark:bg-slate-600" />
                  <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-3">
                    <h2 className="rfd-h3 !text-[20px]">{menuTitle}</h2>
                    <button type="button" className="rfd-icon-btn" aria-label="Close" onClick={close}>
                      <X className="h-5 w-5" aria-hidden="true" />
                    </button>
                  </div>
                  {panel === 'weeks' ? (
                    <>
                      <div role="listbox" aria-label={menuTitle} className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3">
                        {weekRows}
                        {customButton ? <div className="pt-2">{customButton}</div> : null}
                      </div>
                      <div className="mt-2 space-y-2 border-t border-[var(--rfd-line)] px-4 pt-4">
                        <button
                          type="button"
                          className="rfd-btn rfd-btn-primary w-full"
                          disabled={!draftWeek}
                          onClick={applyDraftWeek}
                        >
                          Apply range
                        </button>
                        <button type="button" className="rfd-btn rfd-btn-secondary w-full" onClick={close}>
                          Close
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="min-h-0 flex-1 overflow-y-auto px-1">{customPanel}</div>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="fixed inset-0 z-[199]" aria-hidden data-period-week-backdrop onClick={close} />
                <div
                  ref={menuRef}
                  data-period-week-menu
                  className={cn(
                    'rfd overflow-hidden rounded-3xl border border-[var(--rfd-line)] bg-[var(--rfd-card)] p-2 shadow-[0_24px_60px_-12px_rgb(15_23_42/0.28)]',
                    panel === 'custom' ? 'w-auto' : 'w-[360px] max-w-[calc(100vw-16px)]',
                  )}
                  style={menuStyle}
                  role="listbox"
                  aria-label={menuTitle}
                >
                  {panel === 'weeks' ? (
                    <>
                      <p className="px-3 pb-1 pt-2 text-[14px] font-semibold text-[var(--rfd-body)]">{menuTitle}</p>
                      <div className="max-h-[min(440px,60vh)] space-y-0.5 overflow-y-auto">{weekRows}</div>
                      {customButton ? (
                        <div className="mt-1 border-t border-[var(--rfd-line)] px-1 pt-2">{customButton}</div>
                      ) : null}
                    </>
                  ) : (
                    customPanel
                  )}
                </div>
              </>
            ),
            document.body,
          )}
      </div>
    );
  }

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
                customPanel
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
