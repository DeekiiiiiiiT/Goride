import { addDays, count, day, dayOf, isoDay, money, time, when } from './format';
import type { Counts, Hold } from './types';

/** In stock, less what's held (plan §16.14, P1-54). */
export const freeOf = (i: Pick<Counts, 'onHand' | 'held'>) => Math.max(0, i.onHand - (i.held ?? 0));
/** The most a sale from this hold can take: its own parts and the free ones. One that ran out keeps none. */
export const mostFrom = (i: Pick<Counts, 'onHand' | 'held'>, h: Pick<Hold, 'qty' | 'ranOut'> | null) => Math.min(i.onHand, freeOf(i) + (h && !h.ranOut ? h.qty : 0));

export type Until = '2h' | 'today' | 'tomorrow' | '3days' | 'day';
export const UNTILS: { value: Until; label: string }[] = [{ value: '2h', label: '2 hours' }, { value: 'today', label: 'Today' }, { value: 'tomorrow', label: 'Tomorrow' }, { value: '3days', label: '3 days' }, { value: 'day', label: 'Pick a date' }];
export const LAST_DAY = 30;
export function untilBody(u: Until, picked: string, now = isoDay()): { hours: number } | { day: string } {
  return u === '2h' ? { hours: 2 } : { day: u === 'day' ? picked : addDays(now, u === 'today' ? 0 : u === 'tomorrow' ? 1 : 3) };
}
/** Under the chips: the day in words. */
export function untilWords(u: Until, picked: string, now = new Date()): string | null {
  if (u === '2h') return `Until ${when(new Date(now.getTime() + 2 * 3600000).toISOString())}`;
  const b = untilBody(u, picked, isoDay(now)) as { day: string };
  return b.day ? `Until the end of ${dayOf(b.day)}` : null;
}
export const dayProblem = (d: string, now = isoDay()) => (!d ? 'Pick a day.' : d < now ? 'This day has passed.' : d > addDays(now, LAST_DAY) ? `${LAST_DAY} days at most.` : null);

// A day ends at midnight, which is the next day's first moment.
const last = (h: Pick<Hold, 'until'>) => new Date(new Date(h.until).getTime() - 1000);
const wholeDay = (h: Pick<Hold, 'until'>) => time(h.until) === '12:00 am';
export const endsToday = (h: Pick<Hold, 'until'>) => isoDay(last(h)) === isoDay();
/** 4:15 pm, Today, Wed 23 Dec */
export const untilText = (h: Pick<Hold, 'until'>) => (!wholeDay(h) ? when(h.until) : endsToday(h) ? 'Today' : day(last(h), false));

export const isMissing = (h: Hold) => !h.ranOut && h.held > h.onHand;
export type HoldGroup = { name: 'Missing' | 'Ends today' | 'Later' | 'Ran out'; holds: Hold[] };
export function groupHolds(all: Hold[]): HoldGroup[] {
  const of = (h: Hold): HoldGroup['name'] => (h.ranOut ? 'Ran out' : isMissing(h) ? 'Missing' : endsToday(h) ? 'Ends today' : 'Later');
  return (['Missing', 'Ends today', 'Later', 'Ran out'] as const).map((name) => ({ name, holds: all.filter((h) => of(h) === name) })).filter((g) => g.holds.length);
}
const digits = (s: string | null) => (s ?? '').replace(/\D/g, '');
/** By customer, phone or part, on the device: a customer's name is never in an address (P1-63). */
export function findHolds(all: Hold[], words: string): Hold[] {
  const w = words.trim().toLowerCase().split(/\s+/).filter(Boolean); if (!w.length) return all;
  const n = /^[\d\s()+.-]+$/.test(words) ? digits(words) : '';
  return all.filter((h) => { const text = [h.customer, h.name, h.brand, h.partNumber].filter(Boolean).join(' ').toLowerCase(); return w.every((x) => text.includes(x)) || (n.length > 2 && digits(h.phone).includes(n)); });
}
/** What the customer gets on WhatsApp. No name in it: a link is an address too. */
export function holdText(h: Hold, business: string): string {
  const what = `${count(h.qty)} × ${[h.name, h.brand].filter(Boolean).join(', ').replace(/\s+/g, ' ')}${h.price !== null ? ` at ${money(h.price)}${h.qty > 1 ? ' each' : ''}` : ''}`;
  return h.ranOut ? `Hi, this is ${business}. We were holding ${what} for you. Do you still want ${h.qty === 1 ? 'it' : 'them'}?` : `Hi, this is ${business}. We're holding ${what} for you until ${wholeDay(h) ? `the end of ${endsToday(h) ? 'today' : day(last(h), false)}` : untilText(h)}.`;
}
