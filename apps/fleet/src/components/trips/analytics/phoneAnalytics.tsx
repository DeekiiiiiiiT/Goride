/** Phone parts shared by Trip, Driver, Fuel and Vehicle Analytics. */
import React from 'react';
import { ChevronRight } from 'lucide-react';
import { Sparkline } from '../../ui/Sparkline';
import { cn } from '../../ui/utils';
import './phoneAnalytics.css';

export type Tone = 'good' | 'bad' | 'warn' | 'flat';
const TEXT: Record<Tone, string> = { good: 'text-emerald-700', bad: 'text-rose-700', warn: 'text-amber-700', flat: 'text-slate-500' };
const CHIP: Record<Tone, string> = {
  good: 'bg-[#d1fae5] text-[#047857]',
  bad: 'bg-[#ffe4e6] text-[#be123c]',
  warn: 'bg-[#fef3c7] text-[#92400e]',
  flat: 'bg-[#f1f5f9] text-[#334155]',
};
const CARD = 'rounded-[20px] border border-[#e9ecf5] bg-white shadow-[0_10px_24px_-18px_rgba(79,70,229,0.35)]';

export interface Change {
  text: string;
  tone: Tone;
}
/** "▲ 9%" against the period before. Null when there is nothing to compare with. */
export function change(delta: number | null | undefined, better: 'up' | 'down' | 'neither' = 'up'): Change | undefined {
  if (delta == null || !Number.isFinite(delta)) return undefined;
  const text = `${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta).toFixed(0)}%`;
  if (better === 'neither' || Math.abs(delta) < 0.5) return { text, tone: 'flat' };
  return { text, tone: delta >= 0 === (better === 'up') ? 'good' : 'bad' };
}

/** A number for the slim card, with its change beside it. */
export function WithChange({ value, change: c }: { value: string; change?: Change }) {
  return (
    <>
      {value}
      {c ? <span className={cn('ml-1.5 whitespace-nowrap text-[13px] font-semibold', TEXT[c.tone])}>{c.text}</span> : null}
    </>
  );
}

export interface NumberRow {
  label: string;
  value: string;
  note?: string;
  change?: Change;
  spark?: number[];
}
/** Numbers one under the other in a single card. */
export function NumberRows({ rows, title }: { rows: NumberRow[]; title?: string }) {
  return (
    <section className={cn(CARD, 'px-4 py-1')}>
      {title ? <h3 className="pb-1 pt-3">{title}</h3> : null}
      <dl className="divide-y divide-[#eef0f6]">
        {rows.map((r) => (
          <div key={r.label} className="flex min-h-[52px] items-center gap-3 py-2">
            <dt className="min-w-0 flex-1 text-[15px] leading-5 text-[#334155]">
              {r.label}
              {r.note ? <span className="block text-[13px] leading-[18px] text-[#64748b]">{r.note}</span> : null}
            </dt>
            {r.spark ? <Sparkline values={r.spark} stroke="#6366f1" className="h-6 w-14 shrink-0" /> : null}
            <dd className="shrink-0 text-right text-[16px] font-bold leading-5 tabular-nums text-[#0b1026]">
              {r.value}
              {r.change ? <span className={cn('block text-[13px] font-semibold leading-[18px]', TEXT[r.change.tone])}>{r.change.text}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export interface PhoneRow {
  id: string;
  title: React.ReactNode;
  sub?: React.ReactNode;
  value?: React.ReactNode;
  valueSub?: React.ReactNode;
  chip?: { text: string; tone: Tone };
  onOpen?: () => void;
  openLabel?: string;
  /** A small button beside the row (⋯). */
  aside?: React.ReactNode;
}
/** A list on a phone: one compact card a row. Tap opens it. */
export function PhoneRows({ rows, label, empty }: { rows: PhoneRow[]; label: string; empty: string }) {
  if (rows.length === 0) return <EmptyNote>{empty}</EmptyNote>;
  return (
    <ul className="space-y-2.5" aria-label={label}>
      {rows.map((r) => {
        const body = (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[16px] font-semibold leading-[22px] text-[#0b1026]">{r.title}</span>
              {r.sub ? <span className="block text-[13px] leading-[18px] text-[#64748b]">{r.sub}</span> : null}
              {r.chip ? <span className={cn('mt-1 inline-block rounded-full px-2.5 py-0.5 text-[13px] font-semibold', CHIP[r.chip.tone])}>{r.chip.text}</span> : null}
            </span>
            {r.value != null ? (
              <span className="shrink-0 text-right">
                <span className="block text-[16px] font-bold leading-[22px] tabular-nums text-[#0b1026]">{r.value}</span>
                {r.valueSub ? <span className="block text-[13px] leading-[18px] text-[#64748b]">{r.valueSub}</span> : null}
              </span>
            ) : null}
            {r.onOpen && !r.aside ? <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" aria-hidden /> : null}
          </>
        );
        const box = 'flex min-h-[64px] min-w-0 flex-1 items-center gap-3 rounded-[20px] px-4 py-2.5 text-left';
        return (
          <li key={r.id} className={cn(CARD, 'flex items-center', r.aside && 'pr-1')}>
            {r.onOpen ? (
              <button type="button" className={box} onClick={r.onOpen} aria-label={r.openLabel}>{body}</button>
            ) : (
              <div className={box}>{body}</div>
            )}
            {r.aside}
          </li>
        );
      })}
    </ul>
  );
}

export function EmptyNote({ children }: { children: React.ReactNode }) {
  return <p className={cn(CARD, 'px-6 py-8 text-center text-[15px] text-[#64748b]')}>{children}</p>;
}

/** Shares of a whole: a name, a bar and a number a line. */
export function BarRows({ title, rows, empty = 'Nothing in this period.' }: { title: string; rows: Array<{ label: string; share: number; value: string; note?: string; color?: string }>; empty?: string }) {
  return (
    <section className={cn(CARD, 'px-4 py-3')}>
      <h3>{title}</h3>
      {rows.length === 0 ? <p className="py-4 text-[15px] text-[#64748b]">{empty}</p> : null}
      <ul className="mt-1 space-y-2.5 pb-1">
        {rows.map((r) => (
          <li key={r.label}>
            <span className="flex items-baseline justify-between gap-3 text-[15px] leading-[22px]">
              <span className="min-w-0 truncate text-[#334155]">{r.label}</span>
              <span className="shrink-0 font-semibold tabular-nums text-[#0b1026]">
                {r.value}
                {r.note ? <span className="ml-2 text-[13px] font-normal text-[#64748b]">{r.note}</span> : null}
              </span>
            </span>
            <span className="mt-1 block h-2 overflow-hidden rounded-full bg-[#eef0f6]">
              <span className="block h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, r.share))}%`, background: r.color ?? '#6366f1' }} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One-of-a-few choice above a list (Top 10 · Bottom 10 · All). */
export function PhoneChoice<T extends string>({ label, value, items, onChange, columns = items.length }: { label: string; value: T; items: ReadonlyArray<{ id: T; label: string }>; onChange: (v: T) => void; columns?: number }) {
  return (
    <div role="group" aria-label={label} className="grid gap-1 rounded-2xl border border-[#e9ecf5] bg-white p-1" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {items.map((i) => (
        <button
          key={i.id}
          type="button"
          aria-pressed={value === i.id}
          onClick={() => onChange(i.id)}
          className={cn('min-h-12 rounded-xl px-2 text-[15px] font-semibold', value === i.id ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600')}
        >
          {i.label}
        </button>
      ))}
    </div>
  );
}

/** When trips happen: days across, hours down, so nothing goes off the side. */
export function WeekGrid({
  title,
  days,
  rows,
  onPick,
}: {
  title?: string;
  days: readonly string[];
  /** One line per hour (or part of the day): its name and a value per day (null: not known). */
  rows: Array<{ label: string; cells: Array<{ value: number | null; name: string }> }>;
  onPick?: (row: number, day: number) => void;
}) {
  const max = Math.max(1, ...rows.flatMap((r) => r.cells.map((c) => c.value ?? 0)));
  const paint = (v: number | null) => (v ? `rgba(79, 70, 229, ${(0.15 + (v / max) * 0.85).toFixed(2)})` : '#f1f5f9');
  const cell = 'block h-12 rounded-md';
  return (
    <section className={cn(CARD, 'px-3 py-3')}>
      {title ? <h3 className="mb-2 px-1">{title}</h3> : null}
      <div className="grid gap-1" style={{ gridTemplateColumns: `52px repeat(${days.length}, minmax(0, 1fr))` }}>
        <span />
        {days.map((d) => <span key={d} className="text-center text-[13px] font-semibold text-[#475569]">{d}</span>)}
        {rows.map((r, ri) => (
          <React.Fragment key={r.label}>
            <span className="self-center text-[13px] tabular-nums text-[#64748b]">{r.label}</span>
            {r.cells.map((c, ci) =>
              onPick ? (
                <button key={c.name} type="button" data-tight aria-label={c.name} className={cell} style={{ background: paint(c.value) }} onClick={() => onPick(ri, ci)} />
              ) : (
                <span key={c.name} role="img" aria-label={c.name} className={cell} style={{ background: paint(c.value) }} />
              ),
            )}
          </React.Fragment>
        ))}
      </div>
    </section>
  );
}

/** Amounts written "$7600" by the older alert texts: Fleet shows J$. */
export const inJ = (text: string) => text.replace(/(^|[^J])\$(\d+(?:\.\d+)?)/g, (_, before, n) => `${before}J$${Number(n).toLocaleString('en-US', { minimumFractionDigits: n.includes('.') ? 2 : 0, maximumFractionDigits: 2 })}`);
