import type { Tint } from './kinds';
import { kmLabel, type Unit } from './settings';

/** The person's one vehicle and everything about it, as GET /my-vehicle gives it. */
export type Due = { code: string; name: string; km: number | null; months: number | null; lastOn: string | null; lastKm: number | null; dueOn: string | null; dueKm: number | null; leftKm: number | null; leftDays: number | null; state: 'late' | 'soon' | 'ok' };
export type Service = { id: string; jobs: string[]; name: string | null; odometer: number | null; done_on: string; done_by: 'shop' | 'me' | null; shop: string | null; cost: number | null; receipt: boolean; created_at: string; /** Its money sign, when it isn't the one of the country they look at. */ money?: string | null; /** From an order in Roam Plug. */ order_id?: string | null };
export type Fill = { id: string; litres: number; amount: number; price_per_litre: number; grade: string | null; odometer: number; station_id: string | null; station: string | null; /** The company's. Missing from a server of before. */ logo?: string | null; created_at: string };
/** What was paid for besides fuel and services. */
export type Cost = { id: string; kind: 'part' | 'wash' | 'parking' | 'toll' | 'other'; name: string | null; place: string | null; paid_on: string; amount: number; money?: string | null; /** The hold it was for. */ hold_ask_id?: string | null; created_at: string };
export type PaperRow = { id: string; kind: 'fitness' | 'registration' | 'insurance' | 'licence' | 'other'; label: string | null; due_on: string | null; remind_days: number[] };
export type Car = { id: string; nickname: string | null; year: number | null; make: string | null; model: string | null; /** Sedan, SUV and so on, from its papers. */ body?: string | null; plate: string | null; chassis: string | null; color: string | null; fuel: string | null; cc: number | null; grade: string | null; /** The pump it fills at, when its maker makes that clear. Missing from a server of before. */ pump?: string | null; catalogId: string | null; adding: boolean; /** known = its ID label proved the version. car = its papers name the car. */ state?: 'known' | 'car' | 'setting_up'; /** Its ID label is still to come. */ finish?: boolean; /** Where its ID label stands. */ label?: string; /** Its studio picture. Missing from a server of before. */ picture?: { url: string | null; coming: boolean }; /** Its maker's. Missing from a server of before. */ makerLogo?: string | null; /** The plan is the one for any car. */ general?: boolean; scanned: boolean; odometer: number | null; addedOn: string };
export type MyVehicle = { vehicle: null } | { vehicle: Car; plan: Due[]; services: Service[]; fills: Fill[]; /** Missing from a server of before, or a copy saved then. */ costs?: Cost[]; papers: PaperRow[] };
export type Mine = Extract<MyVehicle, { vehicle: Car }>;

export const carName = (c: Pick<Car, 'nickname' | 'year' | 'make' | 'model'>) => c.nickname || carLine(c) || 'My vehicle';
export const carLine = (c: Pick<Car, 'year' | 'make' | 'model'>) => [c.year, c.make, c.model].filter(Boolean).join(' ');
export const engineLine = (cc: number | null | undefined, fuel: string | null | undefined) => [cc ? `${(cc / 1000).toFixed(1)} L` : null, fuel ? (/petrol|gasoline/i.test(fuel) ? 'Gas' : fuel[0].toUpperCase() + fuel.slice(1).toLowerCase()) : null].filter(Boolean).join(' · ');

/** Today on this phone, as 2026-12-25. */
export const dayOf = (at: Date | string = new Date()) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const daysTo = (day: string, today = dayOf()) => Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000);

type Pic = { icon: string; tint: Tint };
const LOOKS: Record<string, Pic> = {
  oil: { icon: 'oil-drum', tint: 'amber' }, oil_filter: { icon: 'oil-drum', tint: 'orange' }, air_filter: { icon: 'cloud-with-rain', tint: 'slate' }, cabin_filter: { icon: 'leaf-fluttering-in-wind', tint: 'green' }, spark_plugs: { icon: 'high-voltage', tint: 'amber' }, fuel_filter: { icon: 'fuel-pump', tint: 'red' },
  tires: { icon: 'wheel', tint: 'slate' }, rotate_tires: { icon: 'repeat-button', tint: 'blue' }, tire_pressure: { icon: 'wheel', tint: 'cyan' }, brakes: { icon: 'stop-sign', tint: 'red' }, brake_fluid: { icon: 'droplet', tint: 'red' }, brake_hose: { icon: 'stop-sign', tint: 'orange' }, fluids: { icon: 'droplet', tint: 'cyan' },
  coolant_part: { icon: 'snowflake', tint: 'cyan' }, coolant_flush: { icon: 'snowflake', tint: 'blue' }, lights: { icon: 'light-bulb', tint: 'amber' }, wipers: { icon: 'cloud-with-rain', tint: 'blue' }, battery: { icon: 'battery', tint: 'green' }, transmission: { icon: 'gear', tint: 'slate' }, differential_oil: { icon: 'gear', tint: 'amber' },
  timing_belt: { icon: 'gear', tint: 'violet' }, belt: { icon: 'gear', tint: 'blue' }, suspension: { icon: 'nut-and-bolt', tint: 'slate' }, other: { icon: 'toolbox', tint: 'violet' },
};
export const jobLook = (code: string): Pic => LOOKS[code] || { icon: 'wrench', tint: 'slate' };
/** Spelt our way. */
export const ours = (name: string) => name.replace(/\btire/g, 'tyre').replace(/\bTire/g, 'Tyre');
/** The jobs most people log. Everything else is under More. */
export const JOBS: { id: string; label: string; codes: string[] }[] = [
  { id: 'oil', label: 'Oil and filter', codes: ['oil', 'oil_filter'] }, { id: 'cabin', label: 'Cabin filter', codes: ['cabin_filter'] }, { id: 'tyres', label: 'New tyres', codes: ['tires'] }, { id: 'brakes', label: 'Brakes', codes: ['brakes'] }, { id: 'battery', label: 'Battery', codes: ['battery'] },
];
/** "Oil and filter, Brakes", from what was ticked. */
export function serviceTitle(s: Pick<Service, 'jobs' | 'name'>, plan: Pick<Due, 'code' | 'name'>[]): string {
  const left = new Set(s.jobs), names: string[] = [];
  for (const j of JOBS) if (j.codes.every((c) => left.has(c))) { names.push(j.label); j.codes.forEach((c) => left.delete(c)); }
  for (const code of left) names.push(code === 'other' ? s.name || 'Something else' : ours(plan.find((p) => p.code === code)?.name || (code[0].toUpperCase() + code.slice(1)).replace(/_/g, ' ')));
  return names.join(', ') || 'Service';
}

export const every = (r: Pick<Due, 'km' | 'months'>, unit: Unit) => `Every ${[r.km ? kmLabel(r.km, unit) : null, r.months ? (r.months % 12 === 0 && r.months > 12 ? `${r.months / 12} years` : r.months === 12 ? 'year' : r.months === 1 ? 'month' : `${r.months} months`) : null].filter(Boolean).join(' or ')}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dayLabel = (day: string) => { const [y, m, d] = day.slice(0, 10).split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthLabel = (month: string) => `${LONG[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
export const monthShort = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1];
/** What made it late or soon is what it says. */
export function dueChip(d: Due, unit: Unit): { text: string; kind: 'bad' | 'wait' | '' } {
  const kind = d.state === 'late' ? 'bad' as const : d.state === 'soon' ? 'wait' as const : '' as const;
  if (d.leftKm != null && d.leftKm < 0) return { text: `${kmLabel(-d.leftKm, unit)} over`, kind };
  if (d.leftDays != null && d.leftDays < 0) return { text: d.leftDays === -1 ? '1 day late' : `${-d.leftDays} days late`, kind };
  const byDay = d.leftDays != null && (d.leftKm == null || (d.state === 'soon' && d.leftDays <= 14 && d.leftKm > Math.min(500, (d.km ?? 0) / 5)));
  if (byDay) return { text: d.state === 'soon' ? (d.leftDays === 0 ? 'Today' : d.leftDays === 1 ? 'Tomorrow' : `In ${d.leftDays} days`) : dayLabel(d.dueOn!), kind };
  return { text: d.leftKm != null ? `${kmLabel(d.leftKm, unit)} left` : 'No date yet', kind };
}

export const COST: Record<Cost['kind'], { label: string; look: Pic }> = { part: { label: 'Part', look: { icon: 'nut-and-bolt', tint: 'violet' } }, wash: { label: 'Car wash', look: { icon: 'droplet', tint: 'cyan' } }, parking: { label: 'Parking', look: { icon: 'p-button', tint: 'blue' } }, toll: { label: 'Toll', look: { icon: 'vertical-traffic-light', tint: 'amber' } }, other: { label: 'Something else', look: { icon: 'receipt', tint: 'slate' } } };
export const costName = (c: Pick<Cost, 'kind' | 'name'>) => c.name || COST[c.kind].label;
export type PaperKind = PaperRow['kind'];
export const PAPER: Record<PaperKind, { label: string; look: Pic }> = { fitness: { label: 'Fitness', look: { icon: 'clipboard', tint: 'green' } }, registration: { label: 'Registration', look: { icon: 'page-facing-up', tint: 'blue' } }, insurance: { label: 'Insurance', look: { icon: 'shield', tint: 'violet' } }, licence: { label: "Driver's licence", look: { icon: 'identification-card', tint: 'cyan' } }, other: { label: 'Paper', look: { icon: 'page-facing-up', tint: 'slate' } } };
export const paperName = (p: Pick<PaperRow, 'kind' | 'label'>) => p.label || PAPER[p.kind].label;
/** Amber in the last 30 days, red only once it has ended. */
export function paperChip(due: string | null, today = dayOf()): { text: string; kind: 'bad' | 'wait' | 'good' } | null {
  if (!due) return null;
  const n = daysTo(due, today);
  return n < 0 ? { text: 'Ended', kind: 'bad' } : { text: n === 0 ? 'Today' : n === 1 ? '1 day' : `${n} days`, kind: n <= 30 ? 'wait' : 'good' };
}

/** How far on each litre: only between two fills, so the first one has none. */
export function perLitre(fills: Pick<Fill, 'odometer' | 'litres' | 'created_at'>[]): Map<string, { km: number; litres: number; rate: number }> {
  const out = new Map<string, { km: number; litres: number; rate: number }>(), old = [...fills].sort((a, b) => a.created_at.localeCompare(b.created_at));
  for (let i = 1; i < old.length; i += 1) { const km = Number(old[i].odometer) - Number(old[i - 1].odometer), litres = Number(old[i].litres); if (km > 0 && litres > 0) out.set(old[i].created_at, { km, litres, rate: km / litres }); }
  return out;
}
export const rateOf = (rows: { km: number; litres: number }[]) => { const litres = rows.reduce((n, r) => n + r.litres, 0); return litres ? rows.reduce((n, r) => n + r.km, 0) / litres : null; };
/** An ordered service keeps the money it was paid in. That can't be added to, or written as, this country's own. */
export const abroad = (s: Pick<Service, 'money'> | undefined, sign: string | undefined) => Boolean(s?.money && sign && s.money !== sign);
export type Month = { month: string; fuel: number; service: number; part: number; other: number; litres: number; fills: number; rate: number | null };
export const emptyMonth = (month: string): Month => ({ month, fuel: 0, service: 0, part: 0, other: 0, litres: 0, fills: 0, rate: null });
/** The four things Spending is split in, in the order they're drawn. */
export const PAID = ['fuel', 'service', 'part', 'other'] as const;
export type Paid = typeof PAID[number];
export const costKind = (c: Pick<Cost, 'kind'>): Paid => (c.kind === 'part' ? 'part' : 'other');
/** What a month came to: all of it, or one of the four. */
export const paidIn = (m: Month | undefined, only: Paid | 'all' = 'all') => (m ? PAID.reduce((n, k) => n + (only === 'all' || only === k ? m[k] : 0), 0) : 0);
export function months(mine: Pick<Mine, 'fills' | 'services' | 'costs'>, sign?: string): Map<string, Month> {
  const out = new Map<string, Month>(), rates = perLitre(mine.fills), of = (month: string) => { let m = out.get(month); if (!m) { m = emptyMonth(month); out.set(month, m); } return m; };
  const run = new Map<string, { km: number; litres: number }[]>();
  for (const f of mine.fills) { const key = dayOf(f.created_at).slice(0, 7), m = of(key), r = rates.get(f.created_at); m.fuel += Number(f.amount); m.litres += Number(f.litres); m.fills += 1; if (r) run.set(key, [...(run.get(key) || []), r]); }
  for (const s of mine.services) { const m = of(s.done_on.slice(0, 7)); if (!abroad(s, sign)) m.service += Number(s.cost || 0); }
  for (const c of mine.costs || []) { const m = of(c.paid_on.slice(0, 7)); if (!abroad(c, sign)) m[costKind(c)] += Number(c.amount); }
  for (const [key, rows] of run) of(key).rate = rateOf(rows);
  return out;
}
export const shiftMonth = (month: string, by: number) => { const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1)); return d.toISOString().slice(0, 7); };
/** "14.2 km per litre". */
export const rateLabel = (rate: number, unit: Unit) => (unit === 'mi' ? rate / 1.609344 : rate).toFixed(1);

/** One spreadsheet line. A cell that starts like a formula is kept as words. */
const cell = (v: unknown) => { const s = v == null ? '' : String(v), safe = /^[=+\-@\t]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
export function historyFile(mine: Mine, sign?: string): string {
  const rows: [string, unknown[]][] = [
    ...mine.fills.map((f): [string, unknown[]] => [dayOf(f.created_at), ['Fuel', f.station || '', f.amount, f.litres, f.odometer, '']]),
    ...mine.services.map((s): [string, unknown[]] => [s.done_on, ['Service', serviceTitle(s, mine.plan), s.cost == null ? '' : abroad(s, sign) ? `${s.money}${s.cost}` : s.cost, '', s.odometer ?? '', s.shop || (s.done_by === 'me' ? 'I did it' : '')]]),
    ...(mine.costs || []).map((c): [string, unknown[]] => [c.paid_on, [c.kind === 'part' ? 'Part' : 'Other', costName(c), abroad(c, sign) ? `${c.money}${c.amount}` : c.amount, '', '', c.place || '']]),
  ];
  return [['Date', 'Kind', 'What', 'Paid', 'Litres', 'Odometer (km)', 'Where'], ...rows.sort((a, b) => b[0].localeCompare(a[0])).map(([day, r]) => [day, ...r])].map((r) => r.map(cell).join(',')).join('\r\n');
}
/** A number someone typed: "6,244.50". */
export const typed = (v: string) => { const n = Number(v.replace(/[, ]/g, '')); return v.trim() && Number.isFinite(n) ? n : null; };

/** The fuel to point out for them: only for a car that's verified. */
export const pumpFor = (car: Pick<Car, 'adding' | 'finish' | 'label' | 'pump'> | null | undefined) => (car && carCheck(car) === 'verified' ? car.pump || null : null);
export type CarCheck = 'verified' | 'verifying' | 'setting_up';
/** What the vehicle's card says about it. Nothing while its label is still to come: the card asks for that itself. */
export function carCheck(car: Pick<Car, 'adding' | 'finish' | 'label'>): CarCheck | null {
  if (car.finish) return car.adding ? 'setting_up' : null;
  if (car.adding || car.label === 'waiting') return 'verifying';
  // no_code: the label was read and is this car's, but its maker prints no version, so there's nothing more to check.
  return car.label === 'confirmed' || car.label === 'no_code' ? 'verified' : null;
}
