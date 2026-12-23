import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { usePhone } from '../lib/device';
import { date, dayOf, money, span } from '../lib/format';
import type { SalesBar } from '../lib/types';
import { cx } from './kit';

type Unit = 'day' | 'week' | 'month';
export const unitOf = (days: number): Unit => (days <= 31 ? 'day' : days <= 92 ? 'week' : 'month');
const monthOf = (iso: string) => date(iso, true).replace(/^\d+ /, '');
const nameOf = (b: SalesBar, unit: Unit) => (unit === 'day' ? dayOf(b.from) : unit === 'week' ? span(b.from, b.to) : monthOf(b.from));

/** Sales over time. One bar is always named; touch, point at or arrow to another one to read it. */
export function Bars({ bars, unit }: { bars: SalesBar[]; unit: Unit }) {
  const phone = usePhone(); const [picked, setPicked] = useState<string | null>(null);
  const most = Math.max(...bars.map((b) => b.sales), 0); const n = bars.length;
  const best = bars.reduce((m, b, i) => (b.sales > bars[m].sales ? i : m), 0); const found = bars.findIndex((b) => b.from === picked); const on = found < 0 ? best : found;
  const pick = (i: number) => setPicked(bars[Math.max(0, Math.min(n - 1, i))].from);
  const point = (e: PointerEvent<HTMLDivElement>) => { if (e.type === 'pointermove' && e.pointerType !== 'mouse' && !e.buttons) return; const r = e.currentTarget.getBoundingClientRect(); pick(Math.floor(((e.clientX - r.left) / r.width) * n)); };
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const to = { ArrowLeft: on - 1, ArrowRight: on + 1, Home: 0, End: n - 1 }[e.key]; if (to === undefined) return;
    e.preventDefault(); pick(to); (e.currentTarget.children[Math.max(0, Math.min(n - 1, to))] as HTMLElement).focus();
  };
  const at = ((on + 0.5) / n) * 100;
  const marks = bars.map((_, i) => i).filter((i) => i === 0 || (phone || unit === 'week' ? i === n - 1 : unit === 'month' ? true : i % 7 === 0 || (i === n - 1 && (i % 7 > 3 || n < 7))));
  const under = (b: SalesBar) => (unit === 'month' ? monthOf(b.from) : date(unit === 'week' && b === bars[n - 1] ? b.to : b.from));
  return (
    <div>
      <div className="relative h-8"><span className="num absolute top-0 whitespace-nowrap rounded-full border border-primary bg-raised px-3 py-1 text-[12px] font-medium" style={{ left: `${at}%`, transform: `translateX(-${at}%)` }}>{nameOf(bars[on], unit)} · {money(bars[on].sales)}</span></div>
      <div role="group" aria-label={`Sales each ${unit}`} className="flex h-32 touch-pan-y items-end md:h-40" onPointerDown={point} onPointerMove={point} onKeyDown={keys}>
        {bars.map((b, i) => (
          <button key={b.from} type="button" aria-label={`${nameOf(b, unit)}: ${money(b.sales)}`} aria-pressed={i === on} tabIndex={i === on ? 0 : -1} onFocus={() => pick(i)} className="flex h-full min-w-0 flex-1 items-end justify-center rounded-md px-px md:px-1">
            {b.sales > 0 ? <span className={cx('block w-full max-w-14 rounded-t-[4px] bg-primary', i === on ? 'shadow-[var(--app-shadow-glow)]' : 'opacity-60')} style={{ height: `${Math.max((b.sales / most) * 100, 2)}%` }} /> : null}
          </button>))}
      </div>
      <div aria-hidden="true" className="relative mt-2 h-4 border-t border-line text-[12px] text-muted">{marks.map((i) => { const x = ((i + 0.5) / n) * 100; return <span key={i} className="absolute top-1.5 whitespace-nowrap" style={i === 0 ? { left: 0 } : i === n - 1 ? { right: 0 } : { left: `${x}%`, transform: 'translateX(-50%)' }}>{under(bars[i])}</span>; })}</div>
    </div>
  );
}
