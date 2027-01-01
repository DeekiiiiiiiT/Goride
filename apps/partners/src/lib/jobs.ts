import { addDays, day, isoDay, time } from './format';
import { serviceIcon, SIZES, type Size } from './services';

/** Orders customers send a garage from Roam Plug. Here they're jobs. Plan: docs/plans/plug-mechanics.md §6, §9.2. */
export type JobState = 'asked' | 'offered' | 'accepted' | 'at_shop' | 'working' | 'ready' | 'done' | 'refused' | 'no_answer' | 'no_reply' | 'cancelled' | 'shop_cancelled' | 'no_show' | 'taken_back' | 'lapsed' | 'shop_left' | 'closed_by_roam';
export type Condition = 'new' | 'used' | 'rebuilt' | 'bring';
export type Urgency = 'unsafe' | 'soon' | 'wait';
/** The links last ten minutes. */
export type OrderPhoto = { id: string; big: string; small: string; width: number; height: number };
export type PriceList = { id: string; no: number; state: 'open' | 'answered'; sentAt: string; answeredAt: string | null; by: string | null; jobs: (JobLine & { photos: OrderPhoto[] })[] };
export type JobLine = { id: string; kind: string; name: string; words: string; price: number; partsPrice: number | null; workPrice: number | null; parts: 'included' | 'bring' | 'none' | null; note: string | null; condition: Condition | null; urgency: Urgency | null; answer?: 'waiting' | 'yes' | 'no'; replaces: string | null; replaced: boolean; done: 'yes' | 'no' | null; why: string | null; billed: number | null; /** The price list it was agreed on. Null: it was ordered. */ list: string | null };
export type JobEvent = { what: string; who: 'customer' | 'shop' | 'roam' | 'clock'; name: string | null; time: string | null; at: string };
export type Job = {
  id: string; code: string; state: JobState; shopId: string; customer: string | null; phone: string | null; plate: string | null; /** An hour past the time and not here. */ late: boolean; comeAt: string; answerBy: string | null; offer: { at: string; by: 'shop' | 'customer'; until: string } | null;
  car: { make: string; model: string; year: number | null; size: Size }; jobs: JobLine[]; wants: { kind: string; name: string }[]; problem: { area: string; words: string | null; canDrive: boolean | null } | null; fee: number | null; feeOff: boolean; feeTaken: boolean | null;
  agreed: number; bill: number | null; paid: PaidHow | null; odometer: number | null; reason: string | null; pricesOpen: boolean; askedAt: string; endedAt: string | null; movedAt: string; events?: JobEvent[]; /** On its own page only. */ photos?: OrderPhoto[]; lists?: PriceList[];
};
export type PaidHow = 'cash' | 'card' | 'transfer' | 'not_paid';
export type JobList = { now: string; orders: Job[]; more: boolean; taking?: boolean; /** Somebody's phone gets alerts for new orders. */ phones?: boolean };
export type JobCounts = { new?: number; newest?: string | null; answerBy?: string | null; coming?: number; today?: number; here?: number; waiting?: number; ready?: number; newTime?: number };
export type JobTimes = { days: { day: string; open: boolean; free: boolean }[]; day: string; times: { at: string; free: boolean }[] };

export type Lane = 'new' | 'coming' | 'here' | 'ready';
export const LANES: { key: Lane; name: string; icon: string; empty: string }[] = [{ key: 'new', name: 'New', icon: 'hourglass_top', empty: 'No new orders' }, { key: 'coming', name: 'Coming', icon: 'calendar_today', empty: 'Nobody booked' }, { key: 'here', name: 'At the shop', icon: 'build', empty: 'No cars here' }, { key: 'ready', name: 'Ready', icon: 'check_circle', empty: 'None ready' }];
const LANE: Partial<Record<JobState, Lane>> = { asked: 'new', offered: 'coming', accepted: 'coming', at_shop: 'here', working: 'here', ready: 'ready' };
export const laneOf = (o: Pick<Job, 'state'>) => LANE[o.state] ?? null;
/** What needs answering first is first: the one that ends soonest, then the earliest time. */
export const inLane = (all: Job[], lane: Lane) => all.filter((o) => laneOf(o) === lane).sort((a, b) => (lane === 'new' ? Date.parse(a.answerBy ?? a.comeAt) - Date.parse(b.answerBy ?? b.comeAt) : Date.parse(a.comeAt) - Date.parse(b.comeAt)));
/** The clock decides: one whose time to answer is up is gone before the server is asked again. */
export const stillOpen = (all: Job[], now: number) => all.filter((o) => o.state !== 'asked' || !o.answerBy || Date.parse(o.answerBy) > now);
/** By this device's clock: a till's clock can be wrong, and it must not hide a customer. */
export function byThisClock<T extends Pick<Job, 'answerBy' | 'offer'>>(all: T[], serverNow: string, now: number): T[] {
  const off = now - Date.parse(serverNow); const move = (v: string) => new Date(Date.parse(v) + off).toISOString();
  return Math.abs(off) < 5000 ? all : all.map((o) => ({ ...o, answerBy: o.answerBy && move(o.answerBy) }));
}
/** A clock a few seconds slow isn't put right, so 30:01 is 30 minutes, not 31. */
export const minutesLeft = (o: Pick<Job, 'answerBy'>, now: number) => { const left = Date.parse(o.answerBy ?? '') - now; return left > 0 ? Math.max(1, Math.ceil((left - 5000) / 60000)) : 0; };
/** How much of the time to answer is left, for the ring. */
export const shareLeft = (o: Pick<Job, 'answerBy' | 'askedAt'>, now: number) => (o.answerBy ? Math.min(1, Math.max(0, (Date.parse(o.answerBy) - now) / Math.max(1, Date.parse(o.answerBy) - Date.parse(o.askedAt)))) : 0);

export const AREAS: Record<string, { name: string; icon: string }> = {
  engine: { name: 'Engine', icon: 'manufacturing' }, brakes: { name: 'Brakes', icon: 'disc_full' }, tyres: { name: 'Tyres', icon: 'trip_origin' }, steering: { name: 'Steering', icon: 'swap_calls' }, lights: { name: 'Lights', icon: 'lightbulb' }, ac: { name: 'A/C', icon: 'ac_unit' }, gearbox: { name: 'Gearbox', icon: 'settings' },
  leak: { name: 'A leak', icon: 'humidity_high' }, warning_light: { name: 'Warning light', icon: 'warning' }, wont_start: { name: "Won't start", icon: 'battery_alert' }, noise: { name: 'A noise', icon: 'volume_up' }, other: { name: 'Something else', icon: 'help' },
};
export const areaOf = (a: string) => AREAS[a] ?? AREAS.other;
export const carName = (c: Job['car']) => [c.year, c.make, c.model].filter(Boolean).join(' ');
export const sizeName = (s: Size) => SIZES.find((z) => z.key === s)?.name ?? '';
export const jobIcon = (o: Pick<Job, 'jobs' | 'wants' | 'problem'>) => (o.problem ? areaOf(o.problem.area).icon : serviceIcon(o.jobs[0]?.kind ?? o.wants[0]?.kind ?? ''));
/** What they came for, in a few words. */
export const wantsOf = (o: Pick<Job, 'jobs' | 'wants' | 'problem'>) => [o.problem && areaOf(o.problem.area).name, ...o.jobs.filter((j) => !j.list).map((j) => j.name), ...o.wants.map((w) => w.name)].filter(Boolean).join(', ');
export const orderNo = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

const near = (v: string, today = isoDay()) => (isoDay(v) === today ? 'Today' : isoDay(v) === addDays(today, 1) ? 'Tomorrow' : null);
/** Today, 3:00 pm · Tue 5 Jan, 9:00 am */
export const atTime = (v: string) => `${near(v) ?? day(v, false)}, ${time(v)}`;
/** The same inside a sentence. */
export const midTime = (v: string) => atTime(v).replace(/^T(oday|omorrow)/, 't$1');
/** For a button: Tue 9:00 am, today 9:00 am. A week or more away has its date. */
export const shortTime = (v: string) => `${near(v)?.toLowerCase() ?? (Date.parse(v) - Date.now() < 6 * 86400000 ? day(v, false).slice(0, 3) : day(v, false))} ${time(v)}`;

export type Chip = { look: 'ok' | 'low' | 'out' | 'link' | 'cyan' | 'plain'; text: string };
/** What it waits for. Null: its time or its price says enough. */
export function chipOf(o: Job): Chip | null {
  switch (o.state) {
    case 'asked': return { look: 'low', text: 'New' };
    case 'offered': return { look: 'low', text: 'Waiting for their OK' };
    case 'accepted': return o.offer?.by === 'customer' ? { look: 'low', text: 'Wants a new time' } : o.offer ? { look: 'low', text: 'Waiting for their OK' } : o.late ? { look: 'out', text: 'Late' } : null;
    case 'at_shop': case 'working': return o.pricesOpen ? { look: 'low', text: 'Waiting for their OK' } : o.state === 'working' ? { look: 'cyan', text: 'Working' } : o.jobs.length ? { look: 'plain', text: 'Not started' } : { look: 'link', text: 'Send prices' };
    case 'ready': return { look: 'ok', text: 'Ready' };
    case 'done': return o.paid === 'not_paid' ? { look: 'out', text: 'Not paid' } : { look: 'ok', text: PAID.find((p) => p.how === o.paid)?.name ?? 'Done' };
    case 'refused': return { look: 'plain', text: 'You said no' };
    case 'no_answer': return { look: 'out', text: 'Not answered in time' };
    case 'no_reply': return { look: 'plain', text: "They didn't answer" };
    case 'cancelled': return { look: 'plain', text: 'They cancelled' };
    case 'shop_cancelled': return { look: 'plain', text: 'You cancelled' };
    case 'no_show': return { look: 'plain', text: "Didn't come" };
    case 'taken_back': return { look: 'plain', text: 'They took the car back' };
    case 'closed_by_roam': return { look: 'plain', text: 'Closed by Roam' };
    default: return { look: 'plain', text: 'Ended' };
  }
}
export const PAID: { how: PaidHow; name: string; icon: string }[] = [{ how: 'cash', name: 'Cash', icon: 'payments' }, { how: 'card', name: 'Card', icon: 'credit_card' }, { how: 'transfer', name: 'Transfer', icon: 'sync_alt' }, { how: 'not_paid', name: 'Not paid', icon: 'money_off' }];
export const NO: { reason: string; name: string; icon: string }[] = [{ reason: 'fully_booked', name: 'Fully booked', icon: 'calendar_month' }, { reason: 'no_part', name: "Don't have the part", icon: 'deployed_code' }, { reason: 'cant_do', name: "Can't do this job", icon: 'build' }, { reason: 'not_this_car', name: "Don't work on this car", icon: 'no_crash' }];
export const CANCEL: { reason: string; name: string; icon: string }[] = [{ reason: 'part_didnt_come', name: "The part didn't come", icon: 'deployed_code' }, { reason: 'mechanic_out', name: 'The mechanic is out', icon: 'person_off' }, { reason: 'closed_that_day', name: "We're closed that day", icon: 'storefront' }, { reason: 'something_else', name: 'Something else', icon: 'more_horiz' }];
export const NOT_DONE: { value: string; label: string }[] = [{ value: 'not_needed', label: 'Not needed' }, { value: 'customer_said', label: 'Customer said leave it' }, { value: 'no_part', label: "Couldn't get the part" }, { value: 'no_time', label: 'Ran out of time' }];

const WHAT: Record<string, string> = {
  asked: 'Ordered', yes: 'said yes', offer: 'offered', new_time: 'Customer asked for', at_shop: 'checked the car in', working: 'started work', ready: 'marked it ready', not_ready: 'marked it not ready', prices: 'sent prices', prices_back: 'took the prices back', prices_yes: 'Customer ticked the prices', prices_no: 'Customer said no to the prices',
  done: 'finished it', refused: 'said no', no_answer: 'Not answered in time', no_reply: "Customer didn't answer", cancelled: 'Customer cancelled', shop_cancelled: 'cancelled it', no_show: "marked that they didn't come", taken_back: 'Customer has their car back', lapsed: 'Ended', shop_left: 'Ended', closed_by_roam: 'Roam closed it',
};
/** One line of what happened: "Paula said yes". */
export function eventWords(e: JobEvent): string {
  const t = e.time ? ` ${shortTime(e.time)}` : '';
  if (e.what === 'time_yes') return e.who === 'shop' ? `${e.name ?? 'The shop'} agreed to${t}` : `Customer took${t}`;
  if (e.what === 'time_no') return e.who === 'shop' ? `${e.name ?? 'The shop'} kept the old time` : 'Customer kept the old time';
  if (e.what === 'time_late') return 'Nobody answered about the new time';
  const w = WHAT[e.what] ?? 'changed it'; const own = /^[A-Z]/.test(w); if (e.what === 'done' && e.who !== 'shop') return 'Customer has their car back';
  return `${own ? w : `${e.name ?? (e.who === 'customer' ? 'Customer' : e.who === 'roam' ? 'Roam' : 'The shop')} ${w}`}${e.what === 'offer' || e.what === 'new_time' ? t : ''}`;
}
/** Coming, At the shop, Working, Ready: how many are reached. Null: it ended another way. */
export const STOPS = ['Coming', 'At the shop', 'Working', 'Ready'];
export const stopsDone = (o: Pick<Job, 'state'>): number | null => ({ accepted: 1, at_shop: 2, working: 3, ready: 4, done: 5 } as Partial<Record<JobState, number>>)[o.state] ?? null;

export const URGENCY: { value: Urgency; label: string; look: 'out' | 'low' | 'plain' }[] = [{ value: 'unsafe', label: 'Unsafe to drive', look: 'out' }, { value: 'soon', label: 'Soon', look: 'low' }, { value: 'wait', label: 'Can wait', look: 'plain' }];
export const urgent = (u: Urgency | null) => URGENCY.find((x) => x.value === u) ?? URGENCY[1];
export const CONDITION: { value: Condition; label: string }[] = [{ value: 'new', label: 'New' }, { value: 'used', label: 'Used' }, { value: 'rebuilt', label: 'Rebuilt' }, { value: 'bring', label: 'They bring it' }];
export const openList = (o: Pick<Job, 'lists'>) => o.lists?.find((l) => l.state === 'open') ?? null;
/** A price being written. Kept on this device until it's sent. */
export type PriceDraft = { key: string; kind: string; words: string; price: string; part: string; work: string; condition: Condition | null; urgency: Urgency; instead: string | null; photos: { id: string; thumb: string }[] };
export const MOST_PRICES = 12;
const cents = (v: string) => Math.round(Number(v) * 100); const has = (v: string) => v.trim() !== '' && v !== '.';
/** What's missing from it, by box. */
export function priceErrors(d: PriceDraft): Record<string, string> {
  const e: Record<string, string> = {}; const all = d.words.trim();
  if (!d.kind) e.kind = 'Pick what kind of job it is'; if (all.length < 3) e.words = "Say what you'll do";
  if (!has(d.price)) e.price = 'Enter the price'; else if (Number(d.price) > 9_999_999.99) e.price = "That's too much";
  if (has(d.part) !== has(d.work)) e[has(d.part) ? 'work' : 'part'] = 'Fill in both, or neither'; else if (has(d.part) && !e.price && cents(d.part) + cents(d.work) !== cents(d.price)) e.work = 'Part and work must add up to the price';
  return e;
}
export const priceBody = (d: PriceDraft) => ({ kind: d.kind, words: d.words.trim(), price: Number(d.price), ...(has(d.part) ? { partsPrice: Number(d.part), workPrice: Number(d.work) } : {}), ...(d.condition ? { condition: d.condition } : {}), urgency: d.urgency, ...(d.instead ? { instead: d.instead } : {}), photos: d.photos.map((p) => p.id) });
/** A list that was taken back, to change and send again. */
export const draftsOf = (l: PriceList): PriceDraft[] => l.jobs.map((j) => ({ key: j.id, kind: j.kind, words: j.words, price: String(j.price), part: j.partsPrice === null ? '' : String(j.partsPrice), work: j.workPrice === null ? '' : String(j.workPrice), condition: j.condition, urgency: j.urgency ?? 'soon', instead: j.replaces, photos: j.photos.map((p) => ({ id: p.id, thumb: p.small })) }));
/** What the customer would pay if they tick all of these: the same sum as partners.order_if_done. */
export function ifAll(o: Pick<Job, 'jobs' | 'fee' | 'feeOff'>, next: { price: number; instead: string | null }[]): { agreed: number; next: number; total: number; feeOff: boolean } {
  const stand = agreedJobs(o); const kept = stand.filter((j) => !next.some((n) => n.instead === j.id)); const sum = (all: { price: number }[]) => all.reduce((n, j) => n + Math.round(j.price * 100), 0) / 100; const feeOff = !!o.fee && o.feeOff && (next.length > 0 || kept.some((j) => j.list));
  return { agreed: sum(stand), next: sum(next), feeOff, total: Math.round((sum(kept) + sum(next) + (feeOff ? 0 : o.fee ?? 0)) * 100) / 100 };
}

export type Said = { done: boolean; why: string | null; price: string };
/** Agreed and not swapped for another: what has to be said before a car is ready. */
export const agreedJobs = (o: Pick<Job, 'jobs'>) => o.jobs.filter((j) => !j.replaced);
/** The bill as the database will add it up: jobs that were done, and the fee unless what they came with was fixed. */
export function billOf(o: Pick<Job, 'jobs' | 'fee' | 'feeOff'>, said: Record<string, Said>): { total: number; feeOff: boolean } {
  const all = agreedJobs(o); const done = all.filter((j) => said[j.id]?.done); const feeOff = o.feeOff && done.some((j) => j.list);
  const cents = done.reduce((n, j) => n + Math.round((said[j.id].price.trim() === '' ? j.price : Number(said[j.id].price)) * 100), 0) + (feeOff ? 0 : Math.round((o.fee ?? 0) * 100));
  return { total: cents / 100, feeOff };
}
/** What the server is sent, or the job that still needs something. */
export function readyBody(o: Pick<Job, 'jobs'>, said: Record<string, Said>): { jobs?: Record<string, unknown>[]; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const jobs = agreedJobs(o).map((j) => {
    const s = said[j.id]; if (!s?.done) { if (!s?.why) errors[j.id] = 'Say why'; return { id: j.id, done: false, why: s?.why }; }
    const price = s.price.trim() === '' || s.price === '.' ? null : Number(s.price); if (price !== null && price > j.price) errors[j.id] = 'Send new prices to charge more';
    return { id: j.id, done: true, ...(price !== null && price !== j.price ? { price } : {}) };
  });
  return Object.keys(errors).length ? { errors } : { jobs, errors };
}
