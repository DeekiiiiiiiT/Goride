/**
 * Date filter — "This week / Last week / This month / Custom" (Stitch Screens 1, 5; phone file 13 screen 18).
 * Desktop: the segmented bar, and Custom opens a two-month range picker in the page (no browser pop-up).
 * Phone/tablet: one 52px date button that opens the Dates bottom sheet (quick select rows, then Weeks / Calendar).
 */
import React from 'react';
import { CalendarDays, Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { resolvePeriod } from '../periodRange';
import type { PeriodPreset } from '../types';
import { btn, MoneyPopup } from '../bfLook';
import { useIsCompact } from '../../ui/use-mobile';
import { cn } from '../../ui/utils';
import { weekChoices } from '../statements/statementsCustomWeeks';
import { rangeLabel } from './bfUi';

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

/** "Last week · Mon 2 Nov – Sun 8 Nov 2026" (the phone date button). */
export function periodButtonLabel(p: SimplePeriod): string {
  const name = LABELS.find(([id]) => id === p.preset)?.[1] ?? 'Custom';
  return `${name} · ${rangeLabel(p.from, p.to)}`;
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

const muted = 'text-[#64748b] dark:text-slate-400';
const ink = 'text-[#0b1026] dark:text-slate-50';
const roundBtn =
  'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f8f9fe] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';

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
      <div className="flex items-center justify-between mb-3">
        {left ?? <div className="w-11 h-11" />}
        <span className={cn('text-[16px] leading-6 font-semibold', ink)}>{monthName(y, m)}</span>
        {right ?? <div className="w-11 h-11" />}
      </div>
      <div className="grid grid-cols-7 text-center mb-1">
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => (
          <span key={d} className={cn('text-[12px] font-semibold py-1', muted)}>{d}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 text-center gap-y-1 text-[14px] tabular-nums">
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
              className={cn(
                'h-11 flex items-center justify-center',
                inside && 'bg-[#e0e7ff] text-[#3730a3] font-semibold dark:bg-indigo-950/60 dark:text-indigo-200',
                !inMonth && !inside && !edge && 'text-[#94a3b8]',
                inMonth && !inside && !edge && ink,
              )}
            >
              <span
                className={cn(
                  'w-10 h-10 rounded-full flex items-center justify-center',
                  edge ? 'bg-[#4f46e5] text-white font-semibold' : 'hover:bg-[#f5f6fe] dark:hover:bg-slate-800',
                )}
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

/** Draft range shared by the desktop box and the phone sheet. */
function useDraft(value: SimplePeriod) {
  const [draftFrom, setDraftFrom] = React.useState(value.from);
  const [draftTo, setDraftTo] = React.useState(value.to);
  const reset = (v: SimplePeriod) => {
    setDraftFrom(v.from);
    setDraftTo(v.to);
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
  const tooLong = Boolean(draftFrom && draftTo) && (Date.parse(`${draftTo}T12:00:00Z`) - Date.parse(`${draftFrom}T12:00:00Z`)) / 86_400_000 > 400;
  const ready = Boolean(draftFrom && draftTo) && !tooLong;
  return { draftFrom, draftTo, setDraftFrom, setDraftTo, reset, pick, tooLong, ready };
}

const norm = (v: { y: number; m: number }) => ({ y: v.y + Math.floor(v.m / 12), m: ((v.m % 12) + 12) % 12 });

/** Phone/tablet: the Dates bottom sheet (Stitch phone screen 18). */
function DatesSheet({ value, onChange, onClose }: { value: SimplePeriod; onChange: (next: SimplePeriod) => void; onClose: () => void }) {
  const d = useDraft(value);
  const [custom, setCustom] = React.useState(value.preset === 'custom');
  const [tab, setTab] = React.useState<'weeks' | 'calendar'>('calendar');
  const [view, setView] = React.useState(() => {
    const [y, m] = value.to.split('-').map(Number);
    return norm({ y, m: m - 1 });
  });
  const weeks = React.useMemo(() => weekChoices(resolvePeriod('today' as PeriodPreset).endYmd), []);
  const pickedWeek = weeks.find((w) => w.from === d.draftFrom && w.to === d.draftTo);

  return (
    <MoneyPopup open onOpenChange={(o) => (!o ? onClose() : undefined)} title="Dates" description={periodButtonLabel(value)}>
      <div className="space-y-5" data-testid="bf-dates-sheet">
        <div>
          <p className={cn('mb-2 text-[13px] font-semibold', muted)}>Quick select</p>
          <div role="radiogroup" aria-label="Quick select" className="rounded-2xl bg-[#f5f6fe] p-1.5 dark:bg-slate-800/60">
            {LABELS.map(([id, label]) => {
              const on = id === 'custom' ? custom : !custom && value.preset === id;
              const range = id === 'custom' ? 'Pick your own days' : rangeLabel(periodFor(id).from, periodFor(id).to);
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    if (id === 'custom') {
                      d.reset(value);
                      setCustom(true);
                      return;
                    }
                    onChange(periodFor(id));
                    onClose();
                  }}
                  className={cn(
                    'flex min-h-[52px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors',
                    on ? 'bg-white shadow-[0_6px_16px_-10px_rgba(79,70,229,0.5)] dark:bg-slate-900' : 'hover:bg-white/70 dark:hover:bg-slate-900/60',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className={cn('block text-[15px] font-semibold', ink)}>{label}</span>
                    <span className={cn('block text-[13px]', muted)}>{range}</span>
                  </span>
                  {on && id !== 'custom' ? <span className="rounded-full bg-[#e0e7ff] px-2 py-0.5 text-[12px] font-semibold text-[#4338ca]">Selected</span> : null}
                  <span
                    aria-hidden
                    className={cn(
                      'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
                      on ? 'bg-[#4f46e5] text-white' : 'border-2 border-[#cbd5e1] dark:border-slate-600',
                    )}
                  >
                    {on ? <Check className="h-3.5 w-3.5" /> : null}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {custom ? (
          <div>
            <div role="tablist" aria-label="Pick dates by" className="flex gap-6 border-b border-[#e9ecf5] dark:border-slate-800">
              {(['weeks', 'calendar'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={cn('relative min-h-[44px] text-[15px] font-semibold', tab === t ? 'text-[#4338ca] dark:text-indigo-300' : muted)}
                >
                  {t === 'weeks' ? 'Weeks' : 'Calendar'}
                  {tab === t ? <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] rounded-full bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9]" /> : null}
                </button>
              ))}
            </div>
            <div className="mt-4">
              {tab === 'weeks' ? (
                <div role="listbox" aria-label="Weeks" className="overflow-hidden rounded-2xl border border-[#eef0f6] dark:border-slate-800">
                  {weeks.map((w) => {
                    const on = pickedWeek?.id === w.id;
                    return (
                      <button
                        key={w.id}
                        type="button"
                        role="option"
                        aria-selected={on}
                        onClick={() => {
                          d.setDraftFrom(w.from);
                          d.setDraftTo(w.to);
                        }}
                        className={cn(
                          'flex min-h-[52px] w-full items-center gap-3 border-b border-[#f0f2f8] px-4 text-left text-[14px] last:border-b-0 dark:border-slate-800',
                          on ? 'bg-[#f5f6fe] font-semibold text-[#3730a3] dark:bg-indigo-950/40 dark:text-indigo-200' : ink,
                        )}
                      >
                        <span className="min-w-0 flex-1">
                          {w.label}
                          {w.toToday ? <span className={cn('block text-[12px] font-normal', muted)}>This week so far</span> : null}
                        </span>
                        {on ? <Check className="h-4 w-4 shrink-0" aria-hidden /> : null}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <Month
                  y={view.y}
                  m={view.m}
                  from={d.draftFrom}
                  to={d.draftTo}
                  onPick={d.pick}
                  left={
                    <button type="button" aria-label="Previous month" onClick={() => setView((v) => norm({ y: v.y, m: v.m - 1 }))} className={roundBtn}>
                      <ChevronLeft className="w-[18px] h-[18px]" />
                    </button>
                  }
                  right={
                    <button type="button" aria-label="Next month" onClick={() => setView((v) => norm({ y: v.y, m: v.m + 1 }))} className={roundBtn}>
                      <ChevronRight className="w-[18px] h-[18px]" />
                    </button>
                  }
                />
              )}
            </div>
            <p className={cn('mt-3 text-[14px]', d.tooLong ? 'text-[#be123c]' : muted)} aria-live="polite">
              {d.tooLong ? 'Pick 400 days or fewer.' : d.ready ? `${rangeLabel(d.draftFrom, d.draftTo)} · ${weeksLabel(d.draftFrom, d.draftTo)}` : 'Pick the first and last day.'}
            </p>
            <div className="mt-4 flex gap-3">
              <button type="button" className={cn(btn.secondary, 'flex-1')} onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className={cn(btn.primary, 'flex-1')}
                disabled={!d.ready}
                onClick={() => {
                  onChange({ preset: 'custom', from: d.draftFrom, to: d.draftTo });
                  onClose();
                }}
              >
                Apply dates
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </MoneyPopup>
  );
}

export function DateFilter({
  value,
  onChange,
}: {
  value: SimplePeriod;
  onChange: (next: SimplePeriod) => void;
}) {
  const phone = useIsCompact();
  const [open, setOpen] = React.useState(false);
  const d = useDraft(value);
  const [view, setView] = React.useState(() => {
    const [y, m] = value.to.split('-').map(Number);
    return { y, m: m - 2 };
  });
  const boxRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open || phone) return;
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
  }, [open, phone]);

  if (phone) {
    return (
      <>
        <button
          type="button"
          className={cn(btn.secondary, 'min-w-0 flex-1 !justify-start')}
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          data-testid="bf-date-button"
        >
          <CalendarDays className="h-5 w-5 shrink-0 text-[#4f46e5]" aria-hidden />
          <span className="truncate">{periodButtonLabel(value)}</span>
        </button>
        {open ? <DatesSheet value={value} onChange={onChange} onClose={() => setOpen(false)} /> : null}
      </>
    );
  }

  const openCustom = () => {
    d.reset(value);
    const [y, m] = value.to.split('-').map(Number);
    setView({ y, m: m - 2 });
    setOpen(true);
  };

  const quick = (kind: 'two_weeks' | 'last_month' | 'three_months') => {
    const thisWeek = periodFor('this_week');
    if (kind === 'two_weeks') {
      d.setDraftFrom(addDays(thisWeek.from, -14));
      d.setDraftTo(addDays(thisWeek.from, -1));
      return;
    }
    const monthStart = periodFor('this_month').from;
    const [y, m] = monthStart.split('-').map(Number);
    const months = kind === 'last_month' ? 1 : 3;
    d.setDraftFrom(ymdOf(y, m - 1 - months, 1));
    d.setDraftTo(addDays(monthStart, -1));
  };

  const left = norm(view);
  const right = norm({ y: left.y, m: left.m + 1 });
  const shift = (n: number) => setView(norm({ y: left.y, m: left.m + n }));
  const quickBtn = cn(btn.secondary, '!h-11 !justify-start !px-4 text-[14px]');

  return (
    <div className="relative flex flex-col items-end" ref={boxRef}>
      <div
        role="group"
        aria-label="Dates"
        className="inline-flex flex-wrap items-center gap-1 rounded-full border border-[#eef0f6] bg-white p-1 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] dark:border-slate-800 dark:bg-slate-900"
      >
        {LABELS.map(([id, label]) => {
          const on = value.preset === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              onClick={() => (id === 'custom' ? openCustom() : (setOpen(false), onChange(periodFor(id))))}
              className={cn(
                'min-h-[44px] px-4 rounded-full inline-flex items-center gap-1.5 text-[14px] font-semibold transition',
                on
                  ? 'bg-[#e0e7ff] text-[#3730a3] dark:bg-indigo-950/60 dark:text-indigo-200'
                  : 'text-[#475569] hover:bg-[#f5f6fe] dark:text-slate-300 dark:hover:bg-slate-800',
              )}
            >
              {id === 'custom' && on ? <CalendarDays className="w-4 h-4" aria-hidden /> : null}
              {label}
            </button>
          );
        })}
      </div>
      <span className={cn('text-[13px] mt-1.5', muted)}>{rangeLabel(value.from, value.to)}</span>

      {open ? (
        <div
          role="dialog"
          aria-label="Pick dates"
          className="absolute right-0 top-[calc(100%+12px)] z-40 w-[760px] max-w-[calc(100vw-2rem)] rounded-[28px] border border-[#eef0f6] bg-white p-6 shadow-[0_30px_60px_-20px_rgba(15,23,42,0.35)] dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex flex-col md:flex-row gap-6">
            <div className="w-full md:w-44 shrink-0 flex flex-col gap-2 border-b md:border-b-0 md:border-r border-[#eef0f6] dark:border-slate-800 pb-4 md:pb-0 md:pr-5">
              <span className={cn('px-1 py-1 text-[13px] font-semibold', muted)}>Quick select</span>
              <button type="button" className={quickBtn} onClick={() => quick('two_weeks')}>Last 2 weeks</button>
              <button type="button" className={quickBtn} onClick={() => quick('last_month')}>Last month</button>
              <button type="button" className={quickBtn} onClick={() => quick('three_months')}>Last 3 months</button>
            </div>
            <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-6">
              <Month
                y={left.y}
                m={left.m}
                from={d.draftFrom}
                to={d.draftTo}
                onPick={d.pick}
                left={
                  <button type="button" aria-label="Previous month" onClick={() => shift(-1)} className={roundBtn}>
                    <ChevronLeft className="w-[18px] h-[18px]" />
                  </button>
                }
              />
              <Month
                y={right.y}
                m={right.m}
                from={d.draftFrom}
                to={d.draftTo}
                onPick={d.pick}
                right={
                  <button type="button" aria-label="Next month" onClick={() => shift(1)} className={roundBtn}>
                    <ChevronRight className="w-[18px] h-[18px]" />
                  </button>
                }
              />
            </div>
          </div>
          <div className="mt-6 pt-4 border-t border-[#eef0f6] dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <span className={cn('text-[14px]', d.tooLong ? 'text-[#be123c]' : muted)}>
              {d.tooLong ? 'Pick 400 days or fewer.' : d.ready ? `${rangeLabel(d.draftFrom, d.draftTo)} · ${weeksLabel(d.draftFrom, d.draftTo)}` : 'Pick the first and last day.'}
            </span>
            <div className="flex items-center gap-3 self-end sm:self-auto">
              <button type="button" className={btn.secondary} onClick={() => setOpen(false)}>Cancel</button>
              <button
                type="button"
                className={btn.primary}
                disabled={!d.ready}
                onClick={() => {
                  setOpen(false);
                  onChange({ preset: 'custom', from: d.draftFrom, to: d.draftTo });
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
