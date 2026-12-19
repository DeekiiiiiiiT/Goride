import React, { useEffect, useMemo, useState } from 'react';
import {
  addDays,
  addMonths,
  endOfDay,
  endOfMonth,
  format,
  isAfter,
  isBefore,
  isSameDay,
  isSameMonth,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subDays,
} from 'date-fns';
import { CalendarDays, Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { CockpitSheet } from '../cockpit/CockpitSheet';
import { SAVED_TRIP_WEEKS } from '../../hooks/useIndependentTrips';

/** null = every saved trip (the phone keeps the last 8 weeks). */
export type TripRange = { from: Date; to: Date; preset?: TripPreset } | null;
export type TripPreset = 'last7' | 'last30' | 'month';

export function presetRange(preset: TripPreset, now = new Date()): NonNullable<TripRange> {
  const to = endOfDay(now);
  if (preset === 'last7') return { from: startOfDay(subDays(now, 6)), to, preset };
  if (preset === 'month') return { from: startOfMonth(now), to, preset };
  return { from: startOfDay(subDays(now, 29)), to, preset };
}

export function rangeLabel(range: TripRange): string {
  if (!range) return 'All saved trips';
  if (range.preset === 'last7') return 'Last 7 days';
  if (range.preset === 'last30') return 'Last 30 days';
  if (range.preset === 'month') return 'This month';
  if (isSameDay(range.from, range.to)) return format(range.from, 'EEE d MMM yyyy');
  const sameYear = range.from.getFullYear() === range.to.getFullYear();
  return `${format(range.from, sameYear ? 'EEE d MMM' : 'EEE d MMM yyyy')} – ${format(range.to, 'EEE d MMM yyyy')}`;
}

const CHIPS: { key: TripPreset | 'all'; label: string }[] = [
  { key: 'last7', label: 'Last 7 days' },
  { key: 'last30', label: 'Last 30 days' },
  { key: 'month', label: 'This month' },
  { key: 'all', label: 'All saved trips' },
];

/** Stitch trips_date_filter_range_dial: quick choices, a Monday-first month dial, one Apply. */
export function TripDateSheet({
  open,
  onOpenChange,
  value,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: TripRange;
  onApply: (range: TripRange) => void;
}) {
  const today = startOfDay(new Date());
  const earliest = startOfDay(subDays(today, SAVED_TRIP_WEEKS * 7));
  const [draft, setDraft] = useState<TripRange>(value);
  const [picking, setPicking] = useState<Date | null>(null);
  const [month, setMonth] = useState(startOfMonth(value?.to ?? today));

  useEffect(() => {
    if (!open) return;
    setDraft(value);
    setPicking(null);
    setMonth(startOfMonth(value?.to ?? new Date()));
  }, [open, value]);

  const days = useMemo(() => {
    const first = startOfWeek(startOfMonth(month), { weekStartsOn: 1 });
    const last = endOfMonth(month);
    const out: Date[] = [];
    for (let d = first; !isAfter(d, last) || out.length % 7 !== 0; d = addDays(d, 1)) out.push(d);
    return out;
  }, [month]);

  const pickDay = (d: Date) => {
    if (!picking) {
      setPicking(d);
      setDraft({ from: startOfDay(d), to: endOfDay(d) });
      return;
    }
    const [a, b] = isBefore(d, picking) ? [d, picking] : [picking, d];
    setDraft({ from: startOfDay(a), to: endOfDay(b) });
    setPicking(null);
  };

  const chipOn = (key: TripPreset | 'all') => (key === 'all' ? draft === null : draft?.preset === key);
  const inRange = (d: Date) => draft != null && !isBefore(d, startOfDay(draft.from)) && !isAfter(d, draft.to);
  const isEnd = (d: Date) => draft != null && (isSameDay(d, draft.from) || isSameDay(d, draft.to));

  return (
    <CockpitSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Choose dates"
      footer={
        <button
          type="button"
          className="ck-btn ck-btn-primary w-full"
          onClick={() => {
            onApply(draft);
            onOpenChange(false);
          }}
        >
          Apply dates
        </button>
      }
    >
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Quick dates">
        {CHIPS.map((c) => (
          <button
            key={c.key}
            type="button"
            aria-pressed={chipOn(c.key)}
            onClick={() => {
              setPicking(null);
              const next = c.key === 'all' ? null : presetRange(c.key);
              setDraft(next);
              setMonth(startOfMonth(next?.to ?? new Date()));
            }}
            className={`flex h-12 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium ${
              chipOn(c.key)
                ? 'border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] ck-accent'
                : 'border-[var(--ck-glass-border)] ck-text'
            }`}
          >
            {chipOn(c.key) ? <Check className="h-4 w-4" aria-hidden /> : null}
            {c.label}
          </button>
        ))}
      </div>

      <div className="mt-4 flex items-center justify-between">
        <p className="ck-head text-lg font-semibold ck-text" aria-live="polite">
          {format(month, 'MMMM yyyy')}
        </p>
        <div className="flex">
          <button
            type="button"
            aria-label="Previous month"
            disabled={!isAfter(month, earliest)}
            onClick={() => setMonth(addMonths(month, -1))}
            className="flex h-12 w-12 items-center justify-center rounded-full ck-text disabled:opacity-30"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Next month"
            disabled={isSameMonth(month, today)}
            onClick={() => setMonth(addMonths(month, 1))}
            className="flex h-12 w-12 items-center justify-center rounded-full ck-text disabled:opacity-30"
          >
            <ChevronRight className="h-5 w-5" aria-hidden />
          </button>
        </div>
      </div>

      <div className="mt-1 grid grid-cols-7 text-center text-xs ck-muted" aria-hidden>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
          <span key={i} className="py-2">
            {d}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1">
        {days.map((d) => {
          const out = !isSameMonth(d, month);
          const off = isAfter(d, today) || isBefore(d, earliest);
          const on = inRange(d);
          const end = isEnd(d);
          if (out) return <span key={d.toISOString()} aria-hidden />;
          return (
            <div key={d.toISOString()} className={`flex justify-center ${on && !end ? 'bg-[var(--ck-chip-active-bg)]' : ''}`}>
              <button
                type="button"
                disabled={off}
                aria-pressed={on}
                aria-label={format(d, 'EEEE d MMMM yyyy')}
                onClick={() => pickDay(d)}
                className={`ck-num flex h-11 w-11 items-center justify-center rounded-full text-[15px] ${
                  end
                    ? 'bg-[var(--ck-mint)] font-bold text-[#04130e] shadow-[0_0_16px_rgba(133,248,196,0.35)]'
                    : on
                      ? 'font-semibold ck-accent'
                      : off
                        ? 'ck-helper opacity-40'
                        : 'ck-text hover:bg-[var(--ck-raised)]'
                }`}
              >
                {format(d, 'd')}
              </button>
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex justify-center">
        <span className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[var(--ck-glass-border)] px-4 text-sm ck-text">
          <CalendarDays className="h-4 w-4 ck-accent" aria-hidden />
          {picking ? 'Pick the last day' : rangeLabel(draft)}
        </span>
      </div>
    </CockpitSheet>
  );
}
