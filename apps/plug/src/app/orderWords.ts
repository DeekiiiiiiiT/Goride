import type { Pack } from './country';
import { clockAt, dayAt, serviceLook, whenLine, type Area, type JobPick, type Size } from './jobs';
import type { ShopPhoto } from '../live/photo';

/** An order to a mechanic, the customer's side. Plan: docs/plans/plug-mechanics.md §4 and §9.1 (M8, M10). The words for every state are here. */
export type OrderState = 'asked' | 'offered' | 'accepted' | 'at_shop' | 'working' | 'ready' | 'done' | 'refused' | 'cancelled' | 'shop_cancelled' | 'no_answer' | 'no_reply' | 'no_show' | 'shop_left' | 'taken_back' | 'closed_quietly';
export type OrderJob = { id: string; kind: string; name: string; words: string; price: number; partsPrice: number | null; workPrice: number | null; parts: 'included' | 'bring' | 'none' | null; note: string | null; condition: 'new' | 'used' | 'rebuilt' | 'bring' | null; urgency: 'unsafe' | 'soon' | 'wait' | null; answer: 'waiting' | 'yes' | 'no'; replaces: string | null; replaced: boolean; done: 'yes' | 'no' | null; why: string | null; billed: number | null; /** The price list it came from. None: picked when they ordered. */ list: string | null };
/** The links last ten minutes. */
export type OrderPhoto = { id: string; big: string; small: string; width: number; height: number };
export type PriceList = { id: string; no: number; state: 'open' | 'answered'; sentAt: string; answeredAt: string | null; jobs: (OrderJob & { photos: OrderPhoto[] })[] };
export type WrongReason = 'charged_more' | 'not_done' | 'damaged' | 'not_safe' | 'rude' | 'other';
export type OrderEvent = { what: string; who: 'customer' | 'shop' | 'clock' | 'roam'; time: string | null; at: string };
export type Order = {
  id: string; code: string; state: OrderState; what: string; comeAt: string; answerBy: string | null; offer: { at: string; by: 'shop' | 'customer'; until: string } | null;
  car: { make: string; model: string; year: number | null; size: Size }; jobs: OrderJob[]; wants: { kind: string; name: string }[]; problem: { area: Area; words: string | null; canDrive: boolean } | null;
  fee: number | null; feeOff: boolean; /** Said once there's a bill. */ feeTaken: boolean | null; agreed: number; bill: number | null; paid: 'cash' | 'card' | 'transfer' | 'not_paid' | 'not_said' | null; reason: string | null; /** A price list waits for their ticks. */ pricesOpen: boolean;
  askedAt: string; endedAt: string | null; movedAt: string; timeZone: string; country: string; money: string;
  /** Only on one order's own page. */ photos?: OrderPhoto[]; lists?: PriceList[]; ifDone?: number;
  open: boolean; plate: string | null; savedCar: boolean; /** We asked if they have their car back. */ asking: boolean; name: string | null; phone: string | null;
  /** From when the car is there until 30 days after. */ canReport?: boolean; /** The last thing they told Roam about it. */ report?: { reason: WrongReason; words: string | null; at: string; outcome: string | null; closedAt: string | null } | null;
  shop: { name: string; place?: string; address?: string | null; parish?: string | null; lat?: number; lng?: number; phone?: string | null; whatsapp?: string | null; photo?: ShopPhoto | null; onPlug?: boolean }; events: OrderEvent[] | null;
};

const OPEN: OrderState[] = ['asked', 'offered', 'accepted', 'at_shop', 'working', 'ready'];
/** A clock that ran out while the page is open. "No answer" itself only ever comes from the server: a yes can land in the last second. */
export const isOpen = (s: OrderState) => OPEN.includes(s);
export const carWords = (c: Pick<Order['car'], 'make' | 'model' | 'year'>) => [c.year, c.make, c.model].filter(Boolean).join(' ');
/** Whoever is waiting on someone. The page asks again sooner then. */
export const waits = (o: Pick<Order, 'state' | 'offer' | 'pricesOpen'>) => o.state === 'asked' || o.state === 'offered' || Boolean(o.offer) || o.pricesOpen;

const NO: Record<string, string> = { fully_booked: 'Fully booked', no_part: "They don't have the part", cant_do: "They can't do this job", not_this_car: "They don't work on this car", part_didnt_come: "The part didn't come", mechanic_out: 'The mechanic is out', closed_that_day: "They're closed that day", something_else: "They can't do it now" };
export const NOT_DONE: Record<string, string> = { no_part: "couldn't get the part", not_needed: "didn't need it", customer_said: 'you said no', no_time: 'no time' };
export type Look = { kind: 'good' | 'wait' | ''; icon: string; title: string; line: string };
export const when = (o: Pick<Order, 'timeZone'>, at: string, now: number) => whenLine(at, o.timeZone, now);
/** The same inside a sentence: "They can do today, 2:00 PM". */
export const mid = (words: string) => words.replace(/^(Today|Tomorrow|Yesterday)/, (w) => w.toLowerCase());
/** The big sign on one order. */
export function signOf(o: Order, now = Date.now()): Look {
  const at = when(o, o.comeAt, now);
  switch (o.state) {
    case 'asked': return { kind: 'wait', icon: 'hourglass_top', title: 'Waiting for the shop', line: o.answerBy ? `They answer by ${dayAt(o.answerBy, o.timeZone) === dayAt(now, o.timeZone) ? clockAt(o.answerBy, o.timeZone) : mid(when(o, o.answerBy, now))}` : '' };
    case 'offered': return { kind: 'wait', icon: 'schedule', title: 'Another time?', line: o.offer ? `They can do ${mid(when(o, o.offer.at, now))}` : '' };
    case 'accepted': return o.offer?.by === 'shop' ? { kind: 'wait', icon: 'schedule', title: 'A new time?', line: `${when(o, o.offer.at, now)} instead of ${mid(when(o, o.comeAt, now))}` }
      : { kind: 'good', icon: 'check', title: "You're booked", line: o.offer ? `${at}. You asked for ${mid(when(o, o.offer.at, now))}` : at };
    case 'at_shop': return o.pricesOpen ? { kind: 'wait', icon: 'receipt_long', title: 'Your OK is needed', line: 'They sent you prices' } : { kind: 'good', icon: 'storefront', title: 'Your car is at the shop', line: '' };
    case 'working': return o.pricesOpen ? { kind: 'wait', icon: 'receipt_long', title: 'Your OK is needed', line: 'They sent you prices' } : { kind: 'good', icon: 'build', title: "They're working on it", line: '' };
    case 'ready': return { kind: 'good', icon: 'check', title: 'Your car is ready', line: '' };
    case 'done': return { kind: 'good', icon: 'check', title: 'Done', line: o.endedAt ? when(o, o.endedAt, now) : '' };
    case 'refused': return { kind: '', icon: 'close', title: "They can't take it", line: NO[o.reason || ''] || '' };
    case 'cancelled': return { kind: '', icon: 'close', title: 'Cancelled', line: o.reason === 'time_no' ? 'You said no to the new time' : '' };
    case 'shop_cancelled': return { kind: '', icon: 'close', title: 'The shop cancelled', line: NO[o.reason || ''] || '' };
    case 'no_answer': return { kind: '', icon: 'schedule', title: "The shop didn't answer", line: '' };
    case 'no_reply': return { kind: '', icon: 'schedule', title: 'The offered time ran out', line: '' };
    case 'no_show': return { kind: '', icon: 'schedule', title: 'The time passed', line: at };
    case 'shop_left': return { kind: '', icon: 'close', title: "The shop isn't on Roam Plug now", line: '' };
    case 'taken_back': return { kind: '', icon: 'check', title: 'You took your car back', line: '' };
    default: return { kind: '', icon: 'schedule', title: 'Closed', line: 'Nothing happened on it for a long time' };
  }
}
/** The same in few words, for a list. */
export function chipOf(o: Order, now = Date.now()): { kind: 'good' | 'wait' | ''; text: string } {
  switch (o.state) {
    case 'asked': return { kind: 'wait', text: 'Waiting for the shop' };
    case 'offered': return { kind: 'wait', text: 'Another time?' };
    case 'accepted': return o.offer?.by === 'shop' ? { kind: 'wait', text: 'A new time?' } : { kind: 'good', text: when(o, o.comeAt, now) };
    case 'at_shop': return o.pricesOpen ? { kind: 'wait', text: 'Your OK is needed' } : { kind: 'good', text: 'At the shop' };
    case 'working': return o.pricesOpen ? { kind: 'wait', text: 'Your OK is needed' } : { kind: 'good', text: 'Working on it' };
    case 'ready': return { kind: 'good', text: 'Your car is ready' };
    case 'done': return { kind: 'good', text: 'Done' };
    case 'refused': return { kind: '', text: "They can't take it" };
    case 'no_answer': return { kind: '', text: 'No answer' };
    case 'no_reply': return { kind: '', text: 'Time ran out' };
    case 'no_show': return { kind: '', text: 'The time passed' };
    case 'shop_cancelled': return { kind: '', text: 'The shop cancelled' };
    case 'shop_left': return { kind: '', text: 'Ended' };
    case 'taken_back': return { kind: '', text: 'Car taken back' };
    case 'cancelled': return { kind: '', text: 'Cancelled' };
    default: return { kind: '', text: 'Closed' };
  }
}
export const STOPS = ['Accepted', 'At the shop', 'Working', 'Ready'];
/** How many of the four stops are behind them. Null: it never got going, so there's no line to show. */
export function stopsDone(o: Pick<Order, 'state' | 'offer'>): number | null {
  return { asked: 0, offered: 0, accepted: 1, at_shop: 2, working: 3, ready: 4, done: 5 }[o.state as 'asked'] ?? null;
}
/** Whole minutes left to answer, never less than 1 while it's open. */
export const minutesLeft = (until: string, now: number) => Math.max(1, Math.ceil((Date.parse(until) - now - 5000) / 60_000));

export const URGENT = { unsafe: { kind: 'bad', text: 'Unsafe to drive' }, soon: { kind: '', text: 'Soon' }, wait: { kind: '', text: 'Can wait' } } as const;
export const PART = { new: 'New part', used: 'Used part', rebuilt: 'Rebuilt part', bring: 'You bring the part' } as const;
export const openList = (o: Pick<Order, 'lists'>) => o.lists?.find((l) => l.state === 'open') || null;
/** What they'd pay with these ticked: the same sum the server makes (partners.order_if_done). A job another took the place of isn't in it, and the checking fee comes off when something from a list is done. */
export function toPay(o: Pick<Order, 'jobs' | 'lists' | 'fee' | 'feeOff'>, yes: string[]): { total: number; feeOff: boolean } {
  const all = [...o.jobs, ...(openList(o)?.jobs.filter((j) => yes.includes(j.id)) || [])], stand = all.filter((j) => !all.some((n) => n.replaces === j.id)); const feeOff = Boolean(o.fee) && o.feeOff && stand.some((j) => j.list);
  return { feeOff, total: Math.round((stand.reduce((n, j) => n + j.price, 0) + (feeOff ? 0 : o.fee || 0)) * 100) / 100 };
}

const WHAT: Record<string, string> = {
  asked: 'Order sent', yes: 'The shop said yes', refused: 'The shop said no', offer: 'The shop offered', new_time: 'You asked for', time_yes: 'New time agreed', time_no: 'Kept the time', at_shop: 'Car checked in', working: 'Work started', ready: 'Car ready', not_ready: 'Not ready yet', done: 'Done', cancelled: 'Cancelled', shop_cancelled: 'The shop cancelled',
  no_answer: 'No answer', no_reply: 'The offered time ran out', no_show: 'The time passed', taken_back: 'You took your car back', shop_left: 'The shop left Roam Plug', closed_quietly: 'Closed', prices: 'Prices sent', prices_yes: 'You agreed', prices_no: 'You said no to all', prices_back: 'Prices taken back', time_late: 'The new time ran out',
};
/** The latest first: "The shop offered Tue 5 Jan, 2:00 PM". */
export const pastOf = (o: Order, now = Date.now()) => [...(o.events || [])].reverse().map((e) => ({ words: `${WHAT[e.what] || 'Changed'}${e.time && ['offer', 'new_time', 'time_yes', 'time_no', 'yes'].includes(e.what) ? `, ${mid(when(o, e.time, now))}` : ''}`, at: when(o, e.at, now) }));

/** The same order for another shop: its services, car and words. Roam forgets the words, plate and phone of an order that never started, so those come from this phone. */
export const againOf = (o: Order, sent: JobPick | null): Partial<JobPick> => ({
  services: [...new Set([...o.jobs.filter((j) => !j.list).map((j) => j.kind), ...o.wants.map((w) => w.kind)])], size: o.car.size, not: o.shop.place || null, shop: null, time: null,
  problem: o.problem ? { area: o.problem.area, words: o.problem.words || sent?.problem?.words || '', canDrive: o.problem.canDrive,
    // The ones sent are that order's. The same pictures go again as new ones.
    photos: (sent?.problem?.photos || []).map(({ id, thumb }) => ({ id, thumb, key: crypto.randomUUID() })) } : null,
  car: o.savedCar ? null : { make: o.car.make, model: o.car.model, year: o.car.year ? String(o.car.year) : '', plate: o.plate || sent?.car?.plate || '' }, name: o.name || sent?.name || null, phone: o.phone || sent?.phone || null,
});
/** The picture for an order in a list. */
export const pictureOf = (o: Pick<Order, 'jobs' | 'wants' | 'problem'>) => (o.problem ? { icon: 'warning', tint: 'orange' as const } : serviceLook(o.jobs[0]?.kind || o.wants[0]?.kind || 'other'));
/** The money sign the order was made in, whatever country they look at now. */
export const inIts = (o: Pick<Order, 'money'>, pack: Pack | null): Pack | null => (pack ? { ...pack, money: { ...pack.money, sign: o.money } } : null);
