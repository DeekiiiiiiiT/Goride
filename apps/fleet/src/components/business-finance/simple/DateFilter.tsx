/**
 * Date filter — "This week / Last week / This month / Custom" (Stitch Screens 1, 5).
 * Custom opens a two-month range picker in the page (no browser pop-up).
 */
import React from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { resolvePeriod } from '../periodRange';
import type { PeriodPreset } from '../types';
import { bf, rangeLabel } from './bfUi';

export type SimplePreset = 'this_week' | 'last_week' | 'this_month' | 'custom';

export type SimplePeriod = { preset: SimplePreset; from: string; to: string };

const LABELS: Array<[SimplePreset, string]> = [
  ['this_week', 'This week'],
  ['last_week', 'Last week'],
  ['this_month', 'This month'],
  ['custom', 'Custom'],
];

export function periodFor(preset: Exclude<SimplePreset, 'custom'>): SimplePeriod {
  const p = resolvePeriod(preset as PeriodPreset);
  return { preset, from: p.startYmd, to: p.endYmd };
}

/** A saved from/to pair, named as This week / Last week / This month when it matches one. */
export function periodFromRange(from: string, to: string): SimplePeriod {
  for (const preset of ['this_week', 'last_week', 'this_month'] as const) {
    const p = periodFor(preset);
    if (p.from === from && p.to === to) return p;
  }
  return { preset: 'custom', from, to };
}

function ymdOf(y: number, m: number, d: number): string {
  const dt = new Date(Date.UTC(y, m, d, 12));
  return dt.toISOString().slice(0, 10);
}

function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return ymdOf(y, m - 1, d + n);
}

function monthName(y: number, m: number): string {
  return new Date(Date.UTC(y, m, 1, 12)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function weeksLabel(from: string, to: string): string {
  const days = Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;
  if (days % 7 === 0) return `${days / 7} week${days === 7 ? '' : 's'}`;
  return `${days} day${days === 1 ? '' : 's'}`;
}

function Month({
  y,
  m,
  from,
  to,
  onPick,
  left,
  right,
}: {
  y: number;
  m: number;
  from: string;
  to: string;
  onPick: (ymd: string) => void;
  left?: React.ReactNode;
  right?: React.ReactNode;
}) {
  const first = new Date(Date.UTC(y, m, 1, 12));
  const lead = (first.getUTCDay() + 6) % 7; // Monday first
  const cells: Array<{ ymd: string; inMonth: boolean }> = [];
  for (let i = 0; i < 42; i++) {
    const ymd = ymdOf(y, m, 1 - lead + i);
    cells.push({ ymd, inMonth: Number(ymd.slice(5, 7)) === m + 1 });
  }
  const rows = cells.slice(0, cells[35].inMonth ? 42 : 35);
  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        {left ?? <div className="w-8 h-8" />}
        <span className={`text-[16px] leading-[24px] font-semibold ${bf.text}`}>{monthName(y, m)}</span>
        {right ?? <div className="w-8 h-8" />}
      </div>
      <div className="grid grid-cols-7 text-center mb-2">
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => (
          <span key={d} className={`${bf.label} ${bf.muted} py-1`}>{d}</span>
        ))}
      </div>
      <div className={`grid grid-cols-7 text-center gap-y-1 ${bf.small} tabular-nums`}>
        {rows.map(({ ymd, inMonth }) => {
          // Days from the next/previous month are shown faded, never marked as picked.
          const edge = inMonth && (ymd === from || ymd === to);
          const inside = inMonth && from && to && ymd > from && ymd < to;
          const day = Number(ymd.slice(8));
          return (
            <button
              key={ymd}
              type="button"
              onClick={() => onPick(ymd)}
              aria-label={ymd}
              aria-pressed={edge || Boolean(inside)}
              className={[
                'h-9 flex items-center justify-center',
                inside ? 'bg-[#e2dfff] text-[#0f0069] font-medium dark:bg-[#1e1b4b] dark:text-[#c3c0ff]' : '',
                !inMonth && !inside && !edge ? 'text-[#777587]' : '',
              ].join(' ')}
            >
              <span
                className={
                  edge
                    ? 'w-8 h-8 rounded-full bg-[#4f46e5] text-[#ffffff] font-medium flex items-center justify-center'
                    : 'w-8 h-8 rounded-full flex items-center justify-center hover:bg-[#f2f4f6] dark:hover:bg-[#1f1f2a]'
                }
              >
                {day}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function DateFilter({
  value,
  onChange,
}: {
  value: SimplePeriod;
  onChange: (next: SimplePeriod) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [draftFrom, setDraftFrom] = React.useState(value.from);
  const [draftTo, setDraftTo] = React.useState(value.to);
  const [view, setView] = React.useState(() => {
    const [y, m] = value.to.split('-').map(Number);
    return { y, m: m - 2 };
  });
  const boxRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  const openCustom = () => {
    setDraftFrom(value.from);
    setDraftTo(value.to);
    const [y, m] = value.to.split('-').map(Number);
    setView({ y, m: m - 2 });
    setOpen(true);
  };

  const pick = (ymd: string) => {
    if (!draftFrom || (draftFrom && draftTo)) {
      setDraftFrom(ymd);
      setDraftTo('');
    } else if (ymd < draftFrom) {
      setDraftTo(draftFrom);
      setDraftFrom(ymd);
    } else {
      setDraftTo(ymd);
    }
  };

  const quick = (kind: 'two_weeks' | 'last_month' | 'three_months') => {
    const thisWeek = periodFor('this_week');
    if (kind === 'two_weeks') {
      setDraftFrom(addDays(thisWeek.from, -14));
      setDraftTo(addDays(thisWeek.from, -1));
      return;
    }
    const monthStart = periodFor('this_month').from;
    const [y, m] = monthStart.split('-').map(Number);
    const months = kind === 'last_month' ? 1 : 3;
    setDraftFrom(ymdOf(y, m - 1 - months, 1));
    setDraftTo(addDays(monthStart, -1));
  };

  const norm = (v: { y: number; m: number }) => ({ y: v.y + Math.floor(v.m / 12), m: ((v.m % 12) + 12) % 12 });
  const left = norm(view);
  const right = norm({ y: left.y, m: left.m + 1 });
  const shift = (n: number) => setView(norm({ y: left.y, m: left.m + n }));
  const tooLong = Boolean(draftFrom && draftTo) && (Date.parse(`${draftTo}T12:00:00Z`) - Date.parse(`${draftFrom}T12:00:00Z`)) / 86_400_000 > 400;
  const ready = Boolean(draftFrom && draftTo) && !tooLong;

  return (
    <div className="relative flex flex-col items-end" ref={boxRef}>
      <div
        role="group"
        aria-label="Dates"
        className="inline-flex flex-wrap items-center p-1 rounded-xl bg-[#ffffff] border border-[#c7c4d8] dark:bg-[#16161f] dark:border-[#2a2a35]"
      >
        {LABELS.map(([id, label]) => {
          const on = value.preset === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              onClick={() => (id === 'custom' ? openCustom() : (setOpen(false), onChange(periodFor(id))))}
              className={[
                'min-h-[44px] sm:min-h-[36px] px-3.5 rounded-lg inline-flex items-center gap-1.5',
                bf.label,
                on ? 'bg-[#4f46e5] text-[#ffffff]' : `${bf.muted} hover:text-[#191c1e] dark:hover:text-[#f8fafc]`,
              ].join(' ')}
            >
              {id === 'custom' && on ? <CalendarDays className="w-4 h-4" aria-hidden /> : null}
              {label}
            </button>
          );
        })}
      </div>
      <span className={`${bf.small} ${bf.muted} mt-1.5`}>{rangeLabel(value.from, value.to)}</span>

      {open ? (
        <div
          role="dialog"
          aria-label="Pick dates"
          className={`${bf.card} w-[760px] max-w-[calc(100vw-2rem)] absolute right-0 top-[calc(100%+12px)] z-40 p-6 shadow-[0_12px_40px_rgba(25,28,30,0.12)]`}
        >
          <div className="flex flex-col md:flex-row gap-6">
            <div className={`w-full md:w-44 shrink-0 flex flex-col gap-2 border-b md:border-b-0 md:border-r ${bf.divider} pb-4 md:pb-0 md:pr-5`}>
              <span className={`${bf.label} ${bf.muted} px-1 py-1`}>Quick select</span>
              <button type="button" className={`${bf.btn} justify-start`} onClick={() => quick('two_weeks')}>Last 2 weeks</button>
              <button type="button" className={`${bf.btn} justify-start`} onClick={() => quick('last_month')}>Last month</button>
              <button type="button" className={`${bf.btn} justify-start`} onClick={() => quick('three_months')}>Last 3 months</button>
            </div>
            <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-6">
              <Month
                y={left.y}
                m={left.m}
                from={draftFrom}
                to={draftTo}
                onPick={pick}
                left={
                  <button type="button" aria-label="Previous month" onClick={() => shift(-1)} className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-[#f2f4f6] dark:hover:bg-[#1f1f2a]">
                    <ChevronLeft className="w-[18px] h-[18px]" />
                  </button>
                }
              />
              <Month
                y={right.y}
                m={right.m}
                from={draftFrom}
                to={draftTo}
                onPick={pick}
                right={
                  <button type="button" aria-label="Next month" onClick={() => shift(1)} className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-[#f2f4f6] dark:hover:bg-[#1f1f2a]">
                    <ChevronRight className="w-[18px] h-[18px]" />
                  </button>
                }
              />
            </div>
          </div>
          <div className={`mt-6 pt-4 border-t ${bf.divider} flex flex-col sm:flex-row sm:items-center justify-between gap-4`}>
            <span className={`${bf.body} ${bf.muted}`}>
              {tooLong ? 'Pick 400 days or fewer.' : ready ? `${rangeLabel(draftFrom, draftTo)} · ${weeksLabel(draftFrom, draftTo)}` : 'Pick the first and last day.'}
            </span>
            <div className="flex items-center gap-3 self-end sm:self-auto">
              <button type="button" className={`${bf.btn} px-5`} onClick={() => setOpen(false)}>Cancel</button>
              <button
                type="button"
                className={`${bf.btnPrimary} px-6`}
                disabled={!ready}
                onClick={() => {
                  setOpen(false);
                  onChange({ preset: 'custom', from: draftFrom, to: draftTo });
                }}
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
