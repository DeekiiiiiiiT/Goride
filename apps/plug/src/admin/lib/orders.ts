import type { Order, OrderEvent, OrderState } from '../../app/orderWords';
import type { ThingName } from '../ui/kit';

/** Orders to a mechanic, Roam's side. Plan: docs/plans/plug-mechanics.md §9.3 and R49, R50. The words are here. */
export type Reason = 'charged_more' | 'not_done' | 'damaged' | 'not_safe' | 'rude' | 'other';
export type Outcome = 'sorted' | 'shop_fault' | 'not_shop' | 'cant_tell' | 'withdrawn';
export type OrderRow = { id: string; code: string; state: OrderState; shop: string; car: Pick<Order['car'], 'make' | 'model' | 'year'>; what: string; /** Empty: they said what's wrong instead of picking a service. */ kind: string | null; bill: number | null; money: string; at: string };
type Spot = { id: string; shop: string; business: string; businessId: string };
export type OrdersHome = { sent: number; yes: number; no: number; missed: number; done: number; cancelled: number; complaints: number; shops: (Spot & { sent: number; missed: number })[]; off: (Spot & { parish: string; offAt: string; byRoam: boolean })[] };
/** customer: only with a complaint, and until it's forgotten. */
export type RoamOrder = Omit<Order, 'shop' | 'events' | 'name' | 'phone' | 'plate' | 'open' | 'savedCar' | 'asking' | 'problem'> & {
  acceptedAt: string | null; arrivedAt: string | null; readyAt: string | null; events: OrderEvent[]; shop: { id: string | null; name: string; area: string | null; businessId: string | null };
  customer: { name: string | null; phone: string | null; plate: string | null } | null; problem: { area: string; words?: string | null; canDrive: boolean } | null;
};
export type OneOrder = RoamOrder & { complaintId: string | null; erased: boolean };
export type ComplaintRow = { id: string; orderId: string; code: string; shop: string; reason: Reason; at: string; outcome: Outcome | null; closedAt: string | null };
export type Complaint = { id: string; reason: Reason; words: string | null; note: string | null; at: string; outcome: Outcome | null; closedAt: string | null; closedBy: string | null; erased: boolean; order: RoamOrder; shop: { phone: string | null; ordersOn: boolean; byRoam: boolean; open: boolean; business: string; businessId: string; status: string } | null };

export const REASONS: Record<Reason, [ThingName, string]> = { charged_more: ['bill', 'Charged more than agreed'], not_done: ['wrench', 'Work not done'], damaged: ['car', 'Car damaged'], not_safe: ['warning', 'Not safe'], rude: ['speech', 'Rude or unfair'], other: ['tools', 'Something else'] };
export const OUTCOMES: [Outcome, string][] = [['sorted', 'Sorted between them'], ['shop_fault', 'Shop at fault'], ['not_shop', "Not the shop's fault"], ['cant_tell', "Can't tell"], ['withdrawn', 'Withdrawn']];
export const outcomeName = (o: Outcome | null) => OUTCOMES.find(([k]) => k === o)?.[1] ?? '';
export const number = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;
export const carName = (c: Pick<Order['car'], 'make' | 'model' | 'year'>) => [c.year, c.make, c.model].filter(Boolean).join(' ');
export const STATE: Record<OrderState, ['ok' | 'low' | 'out' | 'plain', string, string]> = {
  asked: ['low', 'schedule', 'Waiting'], offered: ['low', 'schedule', 'New time offered'], accepted: ['plain', 'event_available', 'Booked'], at_shop: ['plain', 'garage', 'At the shop'], working: ['plain', 'build', 'Working'], ready: ['ok', 'check', 'Ready'], done: ['ok', 'check_circle', 'Done'],
  refused: ['plain', 'close', 'Shop said no'], no_answer: ['out', 'timer_off', 'No answer'], no_reply: ['plain', 'timer_off', 'Time ran out'], cancelled: ['plain', 'close', 'Cancelled'], shop_cancelled: ['plain', 'close', 'Shop cancelled'], no_show: ['plain', 'timer_off', "Didn't come"], shop_left: ['plain', 'close', 'Shop left'], taken_back: ['plain', 'undo', 'Car taken back'], closed_quietly: ['plain', 'lock', 'Closed'],
};
const KIND: Record<string, ThingName> = { oil_filter: 'oil', gearbox_oil: 'oil', brakes: 'stop', brake_fluid: 'drop', coolant: 'drop', leak: 'drop', battery: 'battery', electrics: 'unplugged', lights_wipers: 'bulb', ac_gas: 'cold', computer_check: 'laptop', buy_check: 'search', tyre_repair: 'wheel', new_tyres: 'wheel', balancing: 'wheel', alignment: 'wheel', rotate_tyres: 'wheel', engine: 'settings', other: 'tools' };
export const kindThing = (k: string | null): ThingName => (k ? KIND[k] ?? 'wrench' : 'warning');
export const SIZE = { car: 'Car', suv: 'SUV or van', pickup: 'Pickup or bus' };
export const NOT_DONE: Record<string, string> = { no_part: "couldn't get the part", not_needed: "didn't need it", customer_said: 'customer said no', no_time: 'no time' };
export const PAID: Record<string, string> = { cash: 'Paid cash', card: 'Paid by card', transfer: 'Paid by transfer', not_paid: 'Not paid', not_said: 'Bill' };
export const AREA: Record<string, string> = { engine: 'Engine', brakes: 'Brakes', tyres: 'Tyres', steering: 'Steering', lights: 'Lights', ac: 'A/C', gearbox: 'Gearbox', leak: 'A leak', warning_light: 'Warning light', wont_start: "Won't start", noise: 'A noise', other: 'Something else' };
const WHO = { customer: 'Customer', shop: 'Shop', roam: 'Roam', clock: '' };
const DID: Record<string, string> = { asked: 'sent the order', yes: 'said yes', refused: 'said no', offer: 'offered', new_time: 'asked for', time_yes: 'agreed the new time', time_no: 'kept the time', at_shop: 'checked the car in', working: 'started work', ready: 'said it was ready', not_ready: "said it wasn't ready", done: 'took the payment', cancelled: 'cancelled', shop_cancelled: 'cancelled', taken_back: 'took the car back', closed_quietly: 'closed the order', prices: 'sent prices', prices_yes: 'agreed prices', prices_no: 'said no to the prices', prices_back: 'took the prices back' };
const ITSELF: Record<string, string> = { no_answer: 'Nobody answered', no_reply: 'The offered time ran out', no_show: 'The time passed', time_late: 'The new time ran out', shop_left: 'The shop left Roam Plug', closed_quietly: 'Closed by itself', done: 'Finished by itself', taken_back: 'Closed by itself' };
/** What happened, oldest first. `time`: a time they offered or asked for. */
export const eventWords = (e: OrderEvent, clock: (at: string) => string) => (WHO[e.who] && DID[e.what] ? `${WHO[e.who]} ${DID[e.what]}` : ITSELF[e.what] ?? 'Changed') + (e.time && ['offer', 'new_time'].includes(e.what) ? ` ${clock(e.time)}` : '');

export type Stop = { key: string; icon: string; label: string; at: string | null; light: 'ok' | 'out' | 'off' };
/** Ordered, Yes, Car in, Prices agreed, Ready, Paid. One that stopped on the way shows where. */
export function stopsOf(o: RoamOrder): Stop[] {
  const agreed = [...o.events].reverse().find((e) => e.what === 'prices_yes')?.at ?? null; const ended = Boolean(o.endedAt) && o.state !== 'done'; const stop = (key: string, icon: string, label: string, at: string | null): Stop => ({ key, icon, label, at, light: at ? 'ok' : 'off' });
  const all = [stop('ordered', 'send', 'Ordered', o.askedAt), stop('yes', 'thumb_up', 'Yes', o.acceptedAt), stop('in', 'garage', 'Car in', o.arrivedAt), ...(agreed || o.wants.length || o.problem ? [stop('prices', 'receipt_long', 'Prices agreed', agreed)] : []), stop('ready', 'check', 'Ready', o.readyAt), stop('paid', 'payments', o.paid === 'not_paid' ? 'Not paid' : 'Paid', o.state === 'done' ? o.endedAt : null)];
  return ended ? [...all.filter((s) => s.at), { key: 'end', icon: STATE[o.state][1], label: STATE[o.state][2], at: o.endedAt, light: 'out' }] : all;
}
