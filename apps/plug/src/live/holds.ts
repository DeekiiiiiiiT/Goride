import { clockIn } from '../app/country';
import type { Hours } from './stock';

/** Ask a shop to hold a part, the customer's side. Plan: docs/plans/plug-store-stock.md §16. */
export type HoldState = 'waiting' | 'held' | 'no' | 'no_answer' | 'shop_left' | 'cancelled' | 'let_go' | 'picked_up' | 'ran_out';
export type Hold = {
  id: string; state: HoldState; part: string; brand: string | null; partId: string | null; itemId: string; photo?: string | null; qty: number; price: number | null;
  /** The day they said they'll come. */ day: string; answerBy: string | null; until: string | null; reason: 'sold' | 'not_enough' | 'cant_hold' | 'not_sure' | null; at: string;
  shop: { place: string; name: string; address: string | null; parish: string | null; lat: number; lng: number; phone: string | null; whatsapp: string | null; hours: Hours | null; timeZone: string; /** Its money and phone rules. */ country: string };
};
/** What the shop's page says about asking. None: it can't be asked. `from`: when it can answer again. */
export type Asks = { now: boolean; tomorrow: boolean; from: string | null };

export const REASON: Record<NonNullable<Hold['reason']>, string> = { sold: 'Just sold', not_enough: 'Not that many', cant_hold: "They can't hold it", not_sure: "Not sure it's the right part" };
export const TITLE: Record<HoldState, string> = {
  waiting: 'Waiting for the shop', held: 'Held for you', no: 'They said no', no_answer: "The shop didn't answer", shop_left: "The shop isn't on Roam Plug now", cancelled: 'Cancelled', let_go: 'The shop let it go', picked_up: 'Picked up', ran_out: 'Your hold ran out',
};
/** In the list, where there is little room. */
export const SHORT: Record<Exclude<HoldState, 'waiting' | 'held'>, [icon: string, words: string]> = { no: ['close', 'They said no'], no_answer: ['schedule', 'No answer'], shop_left: ['close', 'Ended'], cancelled: ['close', 'Cancelled'], let_go: ['close', 'Let go'], picked_up: ['check', 'Picked up'], ran_out: ['schedule', 'Ran out'] };
export const isOpen = (state: HoldState) => state === 'waiting' || state === 'held';

/** The state by the clock now: 30 minutes or an end can pass while the page is open. A copy from before a lost signal can't know what the shop said since. */
export function stateNow(h: Pick<Hold, 'state' | 'answerBy' | 'until'>, now: number, old = false): HoldState {
  if (h.state === 'waiting' && !old && h.answerBy && Date.parse(h.answerBy) <= now) return 'no_answer';
  if (h.state === 'held' && h.until && Date.parse(h.until) <= now) return 'ran_out';
  return h.state;
}
export const minutesLeft = (h: Pick<Hold, 'answerBy'>, now: number) => (h.answerBy ? Math.max(1, Math.ceil((Date.parse(h.answerBy) - now) / 60_000)) : 0);

const dayKey = (at: number, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
const clock = (minute: number) => `${Math.floor(minute / 60) % 12 || 12}${minute % 60 ? `:${String(minute % 60).padStart(2, '0')}` : ''} ${minute % 1440 < 720 ? 'AM' : 'PM'}`;
/** "today", "tomorrow", "Fri 2 Jan", by the shop's own calendar. */
function dayWords(at: number, timeZone: string, now: number): string {
  const key = dayKey(at, timeZone);
  if (key === dayKey(now, timeZone)) return 'today';
  if (key === dayKey(now + 86_400_000, timeZone)) return 'tomorrow';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).formatToParts(at).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.day} ${p.month}`;
}
/** "5 PM today". A hold for a day ends at midnight, but the shop shuts before that: the time to be there by is when it closes. */
export function untilWords(h: Pick<Hold, 'until' | 'shop'>, now: number): string {
  if (!h.until) return '';
  const { timeZone, hours } = h.shop; const end = Date.parse(h.until); const at = clockIn(timeZone, end);
  if (at.minute !== 0) return `${clock(at.minute)} ${dayWords(end, timeZone, now)}`;
  const last = end - 1000; const day = dayWords(last, timeZone, now); const open = hours?.[['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][clockIn(timeZone, last).day]];
  if (open && open[1] !== '24:00' && open[1] > open[0]) {
    const close = Number(open[1].slice(0, 2)) * 60 + Number(open[1].slice(3, 5));
    if (day !== 'today' || clockIn(timeZone, now).minute < close) return `${clock(close)} ${day}`;
  }
  return `the end of ${day}`;
}
/** When the shop can be asked again: "8 AM", "8 AM tomorrow", "8 AM Mon 28 Dec". */
export function fromWords(from: string, timeZone: string, now: number): string {
  const at = Date.parse(from); const day = dayWords(at, timeZone, now);
  return `${clock(clockIn(timeZone, at).minute)}${day === 'today' ? '' : ` ${day}`}`;
}
