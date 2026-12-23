import { addDays, isoDay, isRealDay, weekOf } from './format';

type Days = { from: string; to: string };
export type SalesRange = 'today' | 'week' | 'month' | 'last-month' | '30-days' | 'picked';
/** The dates on screen, and the ones they're compared with (plan §16.6 rule P1-13). */
export type SalesDates = Days & { range: SalesRange; label: string | null; before: Days };
export const RANGES: { value: Exclude<SalesRange, 'picked'>; label: string }[] = [
  { value: 'today', label: 'Today' }, { value: 'week', label: 'This week' }, { value: 'month', label: 'This month' }, { value: 'last-month', label: 'Last month' }, { value: '30-days', label: 'Last 30 days' },
];
export const MOST_DAYS = 366;
export const daysIn = (d: Days) => Math.round((Date.parse(d.to) - Date.parse(d.from)) / 86400000) + 1;

const pad = (n: number) => String(n).padStart(2, '0');
/** A day of the month `ago` months back, or that month's last day when it's shorter. */
function monthsBack(iso: string, ago: number, day: number): string {
  const n = Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1 - ago; const y = Math.floor(n / 12); const m = (n % 12) + 1;
  return `${y}-${pad(m)}-${pad(Math.min(day, new Date(Date.UTC(y, m, 0)).getUTCDate()))}`;
}
export function salesDates(p: { range: string | null; from: string | null; to: string | null }, today = isoDay()): SalesDates {
  const make = (range: SalesRange, d: Days, before: Days): SalesDates => ({ range, label: RANGES.find((r) => r.value === range)?.label ?? null, ...d, before });
  const justBefore = (d: Days): Days => ({ from: addDays(d.from, -daysIn(d)), to: addDays(d.from, -1) });
  if (isRealDay(p.from) && isRealDay(p.to) && p.from <= p.to && daysIn({ from: p.from, to: p.to }) <= MOST_DAYS) { const d = { from: p.from, to: p.to }; return make('picked', d, justBefore(d)); }
  if (p.range === 'today') return make('today', { from: today, to: today }, justBefore({ from: today, to: today }));
  if (p.range === 'week') { const from = weekOf(today).from; return make('week', { from, to: today }, { from: addDays(from, -7), to: addDays(today, -7) }); }
  if (p.range === 'last-month') return make('last-month', { from: monthsBack(today, 1, 1), to: monthsBack(today, 1, 31) }, { from: monthsBack(today, 2, 1), to: monthsBack(today, 2, 31) });
  if (p.range === '30-days') { const d = { from: addDays(today, -29), to: today }; return make('30-days', d, justBefore(d)); }
  return make('month', { from: monthsBack(today, 0, 1), to: today }, { from: monthsBack(today, 1, 1), to: monthsBack(today, 1, Number(today.slice(8))) });
}
/** +12, −5, or null when there's nothing fair to compare with. */
export function change(now: number | null, before: number | null | undefined): number | null {
  if (now === null || before === null || before === undefined || before <= 0) return null;
  return Math.round(((now - before) / before) * 100);
}
