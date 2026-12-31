import type { BusinessStatus, Condition, Move, MoveKind, PartType, Role } from './types';

/** The open business's country: its money sign and clock. Jamaica's until it is known. */
export type Place = { sign: string; zone: string };
const JAMAICA: Place = { sign: 'J$', zone: 'America/Jamaica' };
let place = JAMAICA;
export const setPlace = (p: Place | null | undefined) => { place = p ?? JAMAICA; };
export const sign = () => place.sign;
const money2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/** J$4,500 (cents only when there are any). */
export function money(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  const n = Number(v);
  const s = Math.abs(n);
  return `${n < 0 ? '−' : ''}${place.sign}${Number.isInteger(s) ? whole.format(s) : money2.format(s)}`;
}
export const count = (n: number) => whole.format(n);
export const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;

const parts = (d: Date, o: Intl.DateTimeFormatOptions) =>
  Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: place.zone, ...o }).formatToParts(d).map((p) => [p.type, p.value]));

/** Sat 19 Dec 2026 */
export function day(v: string | Date, withYear = true, o: Intl.DateTimeFormatOptions = {}): string {
  const p = parts(new Date(v), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', ...o });
  return `${p.weekday} ${p.day} ${p.month}${withYear ? ` ${p.year}` : ''}`;
}
/** 3:40 pm */
export function time(v: string | Date): string {
  const p = parts(new Date(v), { hour: 'numeric', minute: '2-digit', hour12: true });
  return `${p.hour}:${p.minute} ${String(p.dayPeriod).toLowerCase()}`;
}
export const isoDay = (v: string | Date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: place.zone }).format(new Date(v));
const thisYear = (v: string | Date) => isoDay(v).slice(0, 4) === isoDay().slice(0, 4);
export const dayTime = (v: string) => `${day(v, !thisYear(v))}, ${time(v)}`;
/** Today → 2:40 pm; before that → Mon 21 Dec, 2:40 pm */
export const when = (v: string) => (isoDay(v) === isoDay() ? time(v) : dayTime(v));

export const isRealDay = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(noon(v).getTime()) && noon(v).toISOString().slice(0, 10) === v;
/** A day on its own, in no one's clock. */
const noon = (iso: string) => new Date(`${iso}T12:00:00Z`);
const DATE = { timeZone: 'UTC' };
/** The same day a year later. 29 February gives 28 February, as the database does. */
export const yearFrom = (iso: string) => { const [y, m, d] = iso.split('-'); return `${Number(y) + 1}-${m}-${m === '02' && d === '29' ? '28' : d}`; };
export const addDays = (iso: string, n: number) => new Date(noon(iso).getTime() + n * 86400000).toISOString().slice(0, 10);
export const dayOf = (iso: string, withYear = false) => day(noon(iso), withYear, DATE);
/** 12 Aug 2026 (the year only when it isn't this one, unless asked for) */
export function date(iso: string, withYear = !iso.startsWith(isoDay().slice(0, 4))): string {
  const p = parts(noon(iso), { day: 'numeric', month: 'short', year: 'numeric', ...DATE });
  return `${p.day} ${p.month}${withYear ? ` ${p.year}` : ''}`;
}
/** 1 – 22 Dec, 28 Nov – 3 Dec, 28 Dec 2025 – 3 Jan 2026 */
export function span(from: string, to: string): string {
  if (from === to) return date(from);
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))} – ${date(to)}`;
  return `${date(from, from.slice(0, 4) !== to.slice(0, 4))} – ${date(to)}`;
}
/** Monday to Sunday of the week holding this day. */
export function weekOf(iso = isoDay()): { from: string; to: string } {
  const p = parts(noon(iso), { weekday: 'short', ...DATE });
  const from = addDays(iso, -['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday));
  return { from, to: addDays(from, 6) };
}
/** 08:00 → 8:00 am */
export function clock(v: string): string {
  const [h, m] = v.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

export const initials = (name: string) => {
  const w = name.trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] ?? '?') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
};

export const roleName: Record<Role, string> = { owner: 'Owner', manager: 'Manager', staff: 'Staff' };
export const statusName: Record<BusinessStatus, string> = { waiting: 'Waiting for check', approved: 'Approved', suspended: 'Suspended', closed: 'Closed' };
export const statusBadge: Record<BusinessStatus, string> = { waiting: 'badge-low', approved: 'badge-ok', suspended: 'badge-out', closed: 'badge-plain' };
export const conditionName: Record<Condition, string> = { new: 'New', used: 'Used', rebuilt: 'Rebuilt' };
export const partTypeName: Record<PartType, string> = { genuine: 'Genuine', aftermarket: 'Aftermarket' };
export const PARISHES = ['Kingston', 'St Andrew', 'St Thomas', 'Portland', 'St Mary', 'St Ann', 'Trelawny', 'St James', 'Hanover', 'Westmoreland', 'St Elizabeth', 'Manchester', 'Clarendon', 'St Catherine'];

export const kindIcon: Record<MoveKind, string> = { sold: 'shopping_cart', received: 'move_to_inbox', returned: 'undo', transfer_out: 'swap_horiz', transfer_in: 'swap_horiz', correction: 'edit', faulty_out: 'delete', faulty_fixed: 'build', undo: 'history' };
export const kindColour: Record<MoveKind, string> = { sold: 'text-warning', received: 'text-success', returned: 'text-primary', transfer_out: 'text-accent', transfer_in: 'text-accent', correction: 'text-muted', faulty_out: 'text-danger', faulty_fixed: 'text-success', undo: 'text-muted' };
const undone: Record<MoveKind, string> = { sold: 'sale', received: 'delivery', returned: 'return', transfer_out: 'shop move', transfer_in: 'shop move', correction: 'count fix', faulty_out: 'faulty parts', faulty_fixed: 'faulty fix', undo: 'undo' };

/** The words for one move. `item` is left out on the item's own page. */
export function moveTitle(m: Move, shopName: (id: string | null) => string, withItem = true): string {
  const n = count(Math.abs(m.qty));
  const what = withItem ? ` ${m.item.name}` : '';
  switch (m.kind) {
    case 'sold': return `Sold ${n}${what}`;
    case 'received': return `Received ${n}${what}`;
    case 'returned': return `Took back ${n}${what}${m.reason ? ` · ${m.reason}` : ''}${m.bucket === 'faulty' ? ' · Kept as faulty' : ''}`;
    case 'transfer_out': return `Moved ${n}${what} to ${shopName(m.otherShopId)}`;
    case 'transfer_in': return `Moved ${n}${what} from ${shopName(m.otherShopId)}`;
    case 'correction': return `${m.countId || m.reason === 'Shelf count' ? 'Shelf count' : 'Count fixed'}${withItem ? ` · ${m.item.name}` : ''} · ${m.qty > 0 ? '+' : '−'}${n}`;
    case 'faulty_out': return `${m.reason ?? 'Took out'} · ${n} faulty${what}`;
    case 'faulty_fixed': return `Fixed ${n}${what}`;
    case 'undo': return `Undid a ${undone[m.undoes?.kind ?? 'undo']}${withItem ? ` · ${m.item.name}` : ''} · ${m.qty > 0 ? '+' : '−'}${n}`;
  }
}
export function carYears(c: { yearFrom: number | null; yearTo: number | null }): string {
  if (!c.yearFrom) return '';
  return c.yearTo ? (c.yearTo === c.yearFrom ? String(c.yearFrom) : `${c.yearFrom}–${c.yearTo}`) : `${c.yearFrom} – now`;
}
