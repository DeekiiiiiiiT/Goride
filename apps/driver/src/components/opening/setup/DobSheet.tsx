import React, { useEffect, useMemo, useState } from 'react';
import {
  addMonths,
  endOfMonth,
  format,
  getDay,
  isSameDay,
  startOfDay,
  startOfMonth,
  subMonths,
  subYears,
} from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PrimaryButton, Sheet } from '../OpeningKit';

export const MIN_DRIVER_AGE = 18;
const EARLIEST = new Date(1920, 0, 1);
const MONTHS = Array.from({ length: 12 }, (_, i) => format(new Date(2000, i, 1), 'MMMM'));

/** Newest allowed birthday: exactly 18 years ago today. */
export function latestAllowedDob(today = new Date()): Date {
  return startOfDay(subYears(today, MIN_DRIVER_AGE));
}

export function isAllowedDob(date: Date, today = new Date()): boolean {
  return date <= latestAllowedDob(today) && date >= EARLIEST;
}

export function DobSheet({
  open,
  onOpenChange,
  value,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: Date | undefined;
  onDone: (d: Date) => void;
}) {
  const latest = latestAllowedDob();
  const [picked, setPicked] = useState<Date | undefined>(value);
  const [month, setMonth] = useState<Date>(startOfMonth(value ?? latest));

  useEffect(() => {
    if (open) {
      setPicked(value);
      setMonth(startOfMonth(value ?? latest));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const years = useMemo(() => {
    const out: number[] = [];
    for (let y = latest.getFullYear(); y >= EARLIEST.getFullYear(); y--) out.push(y);
    return out;
  }, [latest]);

  const cells = useMemo(() => {
    const first = startOfMonth(month);
    const lead = (getDay(first) + 6) % 7; // Monday first
    const days = endOfMonth(month).getDate();
    const out: (Date | null)[] = Array.from({ length: lead }, () => null);
    for (let d = 1; d <= days; d++) out.push(new Date(month.getFullYear(), month.getMonth(), d));
    return out;
  }, [month]);

  const canPrev = startOfMonth(subMonths(month, 1)) >= startOfMonth(EARLIEST);
  const canNext = startOfMonth(addMonths(month, 1)) <= startOfMonth(latest);

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Date of birth"
      footer={
        <PrimaryButton
          disabled={!picked}
          onClick={() => {
            if (picked) onDone(picked);
          }}
        >
          Done
        </PrimaryButton>
      }
    >
      <div className="ro-cal__nav">
        <button
          type="button"
          className="ro-iconbtn ro-iconbtn--plain"
          aria-label="Previous month"
          disabled={!canPrev}
          onClick={() => setMonth(m => subMonths(m, 1))}
        >
          <ChevronLeft size={22} aria-hidden />
        </button>
        <div className="ro-cal__selects">
          <select
            className="ro-cal__select"
            aria-label="Month"
            value={month.getMonth()}
            onChange={e => setMonth(new Date(month.getFullYear(), Number(e.target.value), 1))}
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i}>
                {m}
              </option>
            ))}
          </select>
          <select
            className="ro-cal__select"
            aria-label="Year"
            value={month.getFullYear()}
            onChange={e => {
              const y = Number(e.target.value);
              const next = new Date(y, month.getMonth(), 1);
              setMonth(next > latest ? startOfMonth(latest) : next);
            }}
          >
            {years.map(y => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          className="ro-iconbtn ro-iconbtn--plain"
          aria-label="Next month"
          disabled={!canNext}
          onClick={() => setMonth(m => addMonths(m, 1))}
        >
          <ChevronRight size={22} aria-hidden />
        </button>
      </div>
      <div className="ro-cal__grid" role="group" aria-label={format(month, 'MMMM yyyy')}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
          <span key={i} className="ro-cal__dow" aria-hidden>
            {d}
          </span>
        ))}
        {cells.map((d, i) =>
          d ? (
            <button
              key={i}
              type="button"
              className="ro-cal__day"
              disabled={!isAllowedDob(d)}
              aria-pressed={picked ? isSameDay(d, picked) : false}
              aria-label={format(d, 'd MMMM yyyy')}
              onClick={() => setPicked(d)}
            >
              {d.getDate()}
            </button>
          ) : (
            <span key={i} />
          ),
        )}
      </div>
      <p className="ro-helper" style={{ marginTop: 12 }}>
        You must be at least 18 years old to drive with Roam.
      </p>
    </Sheet>
  );
}
