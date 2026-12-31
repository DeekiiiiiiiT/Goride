import { useSyncExternalStore } from 'react';
import { COPY, FORGOT } from '../mineCopy';
import type { ShopPhoto } from '../live/photo';
import { clockIn, money, type Pack } from './country';
import type { Due } from './carBook';
import type { JobPhoto } from './jobPhotos';
import type { Tint } from './kinds';
import { keep, read } from './store';

/** Ordering a service from a mechanic. Plan: docs/plans/plug-mechanics.md §9.1. Roam's list of services comes from the server; only the pictures are here. */
export type Size = 'car' | 'suv' | 'pickup';
export type OpenNow = { open: boolean; /** When that changes. */ at: string | null } | null;
export type Offer = { service: string; name: string; mode: 'set' | 'look'; car: number | null; suv: number | null; pickup: number | null; parts: 'included' | 'bring' | 'none' | null; note: string | null };
export type Garage = { place: string; name: string; business: string | null; address: string | null; parish: string | null; lat: number; lng: number; phone: string | null; whatsapp: string | null; country: string; timeZone: string; open: OpenNow; photo: ShopPhoto | null; /** It takes orders now. */ taking: boolean; problems: boolean; fee: number | null; feeOff: boolean; first: string | null; answerBy: string | null; services: Offer[] };
export type GarageRow = { place: string; name: string; parish: string | null; lat: number; lng: number; photo: ShopPhoto | null; open: OpenNow; timeZone: string; /** What's known of the price: set prices and the checking fee. */ total: number | null; look: boolean; fee: number | null; first: string | null };
export type Offered = { problems: boolean; services: { code: string; name: string }[] };

type Pic = { icon: string; tint: Tint };
const LOOKS: Record<string, Pic> = {
  oil_filter: { icon: 'oil-drum', tint: 'amber' }, tyre_repair: { icon: 'parts/tyre_repair', tint: 'slate' }, new_tyres: { icon: 'parts/tyre_new', tint: 'green' }, brakes: { icon: 'stop-sign', tint: 'red' }, battery: { icon: 'battery', tint: 'green' }, balancing: { icon: 'parts/balance', tint: 'blue' }, alignment: { icon: 'triangular-ruler', tint: 'orange' },
  ac_gas: { icon: 'snowflake', tint: 'cyan' }, computer_check: { icon: 'laptop', tint: 'blue' }, lights_wipers: { icon: 'light-bulb', tint: 'amber' }, suspension: { icon: 'parts/suspension', tint: 'orange' }, rotate_tyres: { icon: 'repeat-button', tint: 'blue' }, brake_fluid: { icon: 'parts/brake_fluid', tint: 'red' }, air_filter: { icon: 'parts/air_filter', tint: 'slate' },
  cabin_filter: { icon: 'parts/cabin_filter', tint: 'green' }, coolant: { icon: 'parts/coolant_part', tint: 'cyan' }, gearbox_oil: { icon: 'gear', tint: 'slate' }, spark_plugs: { icon: 'parts/spark_plugs', tint: 'violet' }, belts: { icon: 'parts/belt', tint: 'violet' }, buy_check: { icon: 'magnifying-glass-tilted-left', tint: 'blue' },
  engine: { icon: 'parts/sys_engine', tint: 'slate' }, steering: { icon: 'parts/steering', tint: 'slate' }, electrics: { icon: 'electric-plug', tint: 'amber' }, exhaust: { icon: 'parts/exhaust', tint: 'slate' }, leak: { icon: 'droplet', tint: 'cyan' }, other: { icon: 'toolbox', tint: 'violet' },
};
export const serviceLook = (code: string): Pic => LOOKS[code] || { icon: 'wrench', tint: 'slate' };
export const PROBLEM: Pic = { icon: 'warning', tint: 'orange' };
/** Where on the car it's wrong. */
export type Area = 'engine' | 'brakes' | 'tyres' | 'steering' | 'lights' | 'ac' | 'gearbox' | 'leak' | 'warning_light' | 'wont_start' | 'noise' | 'other';
export type Problem = { area: Area; words: string; canDrive: boolean; photos: JobPhoto[] };
/** While they're still filling it in. */
export type ProblemDraft = { area: Area | null; words: string; /** Not said yet: a car that won't start can't. */ canDrive: boolean | null; photos: JobPhoto[]; /** Taken off, but kept in case they want it back. */ off?: boolean };
export const drives = (d: Pick<ProblemDraft, 'area' | 'canDrive'>) => d.canDrive ?? d.area !== 'wont_start';
/** Finished, or nothing. */
export function problemOf(d: ProblemDraft | null | undefined): Problem | null {
  const words = d?.words.trim() || '';
  return d && d.area && !d.off && words.length >= 5 ? { area: d.area, words, canDrive: drives(d), photos: d.photos } : null;
}
export const AREAS: { id: Area; label: string; look: Pic }[] = [
  { id: 'engine', label: 'Engine', look: { icon: 'parts/sys_engine', tint: 'slate' } }, { id: 'brakes', label: 'Brakes', look: { icon: 'stop-sign', tint: 'red' } }, { id: 'tyres', label: 'Tyres', look: { icon: 'wheel', tint: 'slate' } }, { id: 'steering', label: 'Steering', look: { icon: 'parts/steering', tint: 'blue' } },
  { id: 'lights', label: 'Lights', look: { icon: 'light-bulb', tint: 'amber' } }, { id: 'ac', label: 'A/C', look: { icon: 'snowflake', tint: 'cyan' } }, { id: 'gearbox', label: 'Gearbox', look: { icon: 'gear', tint: 'slate' } }, { id: 'leak', label: 'A leak', look: { icon: 'droplet', tint: 'cyan' } },
  { id: 'warning_light', label: 'Warning light', look: { icon: 'warning', tint: 'amber' } }, { id: 'wont_start', label: "Won't start", look: { icon: 'battery', tint: 'green' } }, { id: 'noise', label: 'A noise', look: { icon: 'megaphone', tint: 'orange' } }, { id: 'other', label: 'Something else', look: { icon: 'toolbox', tint: 'violet' } },
];
export const areaOf = (area: string) => AREAS.find((a) => a.id === area) || AREAS[AREAS.length - 1];
/** Which of Roam's services a job in the car's plan is. The other way round is service_kind.log_codes. */
const BOOKS: Record<string, string> = { oil: 'oil_filter', oil_filter: 'oil_filter', tires: 'new_tyres', rotate_tires: 'rotate_tyres', brakes: 'brakes', brake_hose: 'brakes', brake_fluid: 'brake_fluid', battery: 'battery', lights: 'lights_wipers', wipers: 'lights_wipers', suspension: 'suspension', air_filter: 'air_filter', cabin_filter: 'cabin_filter', coolant_flush: 'coolant', coolant_part: 'coolant', transmission: 'gearbox_oil', spark_plugs: 'spark_plugs', belt: 'belts', timing_belt: 'belts' };
export const bookable = (job: string): string | null => BOOKS[job] || null;
/** What the car's plan says is late or soon, as services. */
export const dueServices = (plan: Pick<Due, 'code' | 'state'>[]) => [...new Set(plan.filter((d) => d.state !== 'ok').map((d) => BOOKS[d.code]).filter(Boolean))];
export const MOST_JOBS = 5;

export const SIZES: { id: Size; label: string; look: Pic }[] = [{ id: 'car', label: 'Car', look: { icon: 'automobile', tint: 'blue' } }, { id: 'suv', label: 'SUV or van', look: { icon: 'sport-utility-vehicle', tint: 'blue' } }, { id: 'pickup', label: 'Pickup or bus', look: { icon: 'pickup-truck', tint: 'blue' } }];
export const sizeName = (size: Size) => SIZES.find((s) => s.id === size)!.label;
/** From the body type on the car's papers. Null: not one we know, so the person picks. */
export function sizeOf(body: string | null | undefined): Size | null {
  const b = (body || '').toLowerCase();
  if (!b) return null;
  if (/pick|truck|bus\b|coaster|lorry/.test(b)) return 'pickup';
  if (/suv|sport utility|cross|jeep|van|mpv|4x4|people/.test(b)) return 'suv';
  return /sedan|saloon|hatch|coupe|coupé|wagon|estate|convertible|cabrio|roadster|compact|fastback|liftback/.test(b) ? 'car' : null;
}
export const priceOf = (o: Offer, size: Size) => (o.mode === 'set' ? o[size] : null);
/** They do it, for a car this big. */
export const doesIt = (o: Offer, size: Size) => o.mode === 'look' || o[size] != null;
export const partsWords = (o: Pick<Offer, 'mode' | 'parts' | 'note'>) => [o.mode === 'look' ? 'Price after a look' : o.parts === 'included' ? 'Parts included' : o.parts === 'bring' ? 'You bring the part' : 'No part needed', o.note].filter(Boolean).join('. ');
/** 0 is a price too. */
export const amount = (v: number | null, pack: Pack | null) => (v === 0 ? 'Free' : money(v, pack));
/** "J$8,000", "Price after a look", and "+ price after a look" for both. */
export function sumLine(total: number | null, look: boolean, pack: Pack | null): { big: string; small: string } {
  if (total == null) return { big: 'Price after a look', small: '' };
  return { big: amount(total, pack), small: look ? '+ price after a look' : '' };
}

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 2026-12-31 on the shop's own calendar. */
export const dayAt = (at: string | number, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
export const clockAt = (at: string | number, timeZone: string) => { const { minute } = clockIn(timeZone, new Date(at).getTime()); const h = Math.floor(minute / 60), m = minute % 60; return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
/** "Today", "Tomorrow", "Sat 2 Jan". */
export function dayWord(day: string, timeZone: string, now = Date.now()): string {
  const n = Math.round((Date.parse(day) - Date.parse(dayAt(now, timeZone))) / 86_400_000);
  if (n === 0) return 'Today'; if (n === 1) return 'Tomorrow';
  const d = new Date(`${day}T12:00:00Z`); return `${DAY[d.getUTCDay()]} ${d.getUTCDate()} ${MONTH[d.getUTCMonth()]}`;
}
/** By the shop's own clock: "Today, 3:00 PM". */
export const whenLine = (at: string, timeZone: string, now = Date.now()) => `${dayWord(dayAt(at, timeZone), timeZone, now)}, ${clockAt(at, timeZone)}`;
/** Open, or when it opens. */
export const openWords = (o: OpenNow, timeZone: string, now = Date.now()): { open: boolean; text: string } | null => {
  if (!o) return null;
  if (o.open) return { open: true, text: o.at ? `Open until ${dayAt(o.at, timeZone) === dayAt(now, timeZone) ? clockAt(o.at, timeZone) : whenLine(o.at, timeZone, now)}` : 'Open' };
  return { open: false, text: o.at ? `Opens ${dayAt(o.at, timeZone) === dayAt(now, timeZone) ? clockAt(o.at, timeZone) : whenLine(o.at, timeZone, now)}` : 'Closed' };
};

/** What they're putting together: kept on this phone for a day, and gone when they sign out. */
export type JobPick = { services: string[]; /** Said by them. Until then it comes from the car's papers. */ size: Size | null; /** Trying again after this shop: it's left out. */ not: string | null; at: number;
  /** Something's wrong with the car. */ problem: ProblemDraft | null; /** Not their saved car. */ car: OtherCar | null; /** The shop the time is for. */ shop: string | null; time: string | null; name: string | null; phone: string | null; /** Whose it is, once they're signed in. */ who: string | null };
export type OtherCar = { make: string; model: string; year: string; plate: string };
const KEY = `${COPY}job`; const NONE: JobPick = { services: [], size: null, not: null, at: 0, problem: null, car: null, shop: null, time: null, name: null, phone: null, who: null };
const fresh = () => { const kept = read<JobPick>(KEY); return kept && Array.isArray(kept.services) && Date.now() - kept.at < 86_400_000 ? { ...NONE, ...kept } : NONE; };
let pick: JobPick = fresh();
const heard = new Set<() => void>();
export const getPick = () => pick;
export const pickedProblem = () => problemOf(pick.problem);
export function setPick(next: Partial<JobPick>) { pick = { ...pick, ...next, at: Date.now() }; keep(KEY, pick); heard.forEach((tell) => tell()); }
/** Take it off, or put it back as it was. */
export const flipProblem = () => { if (pick.problem) setPick({ problem: { ...pick.problem, off: !pick.problem.off } }); };
const SENT = `${COPY}job-sent`;
/** Photos still wanted: of what they're picking, and of what was just sent (for trying another shop). */
export const wantedPhotos = () => [...(pick.problem?.photos || []), ...(read<{ pick: JobPick }>(SENT)?.pick.problem?.photos || [])].map((p) => p.id);
/** Sent: the page starts empty next time. What was sent stays a day, for trying another shop. */
export function sentPick(id: string) { keep(SENT, { id, pick }); dropPick(); }
export const sentAs = (id: string): JobPick | null => { const kept = read<{ id: string; pick: JobPick }>(SENT); return kept?.id === id && Date.now() - kept.pick.at < 86_400_000 ? kept.pick : null; };
/** Someone else signed in on this phone: it isn't theirs. */
export function pickIsFor(who: string) { if (pick.who && pick.who !== who) dropPick(); else if (pick.at && pick.who !== who) setPick({ who }); }
export function dropPick() { pick = NONE; keep(KEY, null); heard.forEach((tell) => tell()); }
export const usePick = () => useSyncExternalStore((tell) => { heard.add(tell); return () => heard.delete(tell); }, getPick);
/** False: they already have five. */
export function flipJob(code: string): boolean {
  if (pick.services.includes(code)) { setPick({ services: pick.services.filter((s) => s !== code) }); return true; }
  if (pick.services.length >= MOST_JOBS) return false;
  setPick({ services: [...pick.services, code] }); return true;
}
/** Ticked at one shop. Five picked before that it doesn't do can't be seen or unticked there, so they make room. */
export function flipJobHere(code: string, here: string[]): boolean {
  if (pick.services.includes(code) || pick.services.length < MOST_JOBS) return flipJob(code);
  if (here.length >= MOST_JOBS) return false;
  setPick({ services: [...here, code] }); return true;
}
if (typeof window !== 'undefined') window.addEventListener(FORGOT, dropPick);

export function shopsPath(country: string, p: JobPick, size: Size, at: { lat: number; lng: number } | null, sort: 'near' | 'price', problem: boolean): string {
  const q = new URLSearchParams({ country, size, sort });
  if (p.services.length) q.set('services', [...p.services].sort().join(',')); if (problem) q.set('problem', '1'); if (p.not) q.set('not', p.not);
  // About 100 m: enough to put the near ones first.
  if (at) { q.set('lat', at.lat.toFixed(3)); q.set('lng', at.lng.toFixed(3)); }
  return `/mechanics/shops?${q}`;
}
