/** Days and times in Rentals are always Jamaica's, whatever the device says. Jamaica is five hours behind UTC all year. */
import type { Mix, RentalRow } from '../../services/rentalsService';

const TZ = 'America/Jamaica';
const HOUR = 3_600_000;
const DAY = 86_400_000;

/** yyyy-mm-dd in Jamaica. */
export const dayOf = (at: string | number | Date): string => new Date(new Date(at).getTime() - 5 * HOUR).toISOString().slice(0, 10);
/** Minutes past midnight in Jamaica. */
export const minutesOf = (at: string | number | Date): number => {
  const d = new Date(new Date(at).getTime() - 5 * HOUR);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
export const atTime = (day: string, minutes: number): string => new Date(Date.parse(`${day}T00:00:00-05:00`) + minutes * 60_000).toISOString();
export const today = () => dayOf(Date.now());
export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const daysApart = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
/** Monday of that week. */
export const weekStart = (day: string) => addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, ...o });
const partsDay = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
const partsYear = fmt({ day: 'numeric', month: 'short', year: 'numeric' });
const asDate = (v: string) => (v.length === 10 ? new Date(`${v}T12:00:00-05:00`) : new Date(v));
const clean = (s: string) => s.replace(',', '').replace('Sept', 'Sep');

/** "Sat 9 Jan", with the year when it isn't this one. */
export function dayText(v: string): string {
  const d = asDate(v);
  const year = dayOf(d).slice(0, 4);
  return clean(partsDay.format(d)) + (year === today().slice(0, 4) ? '' : ` ${year}`);
}
/** "30 Nov 2028" */
export const dateText = (v: string) => clean(partsYear.format(asDate(v)));
/** "8:00 AM" */
export const clockText = (minutes: number) => `${Math.floor(minutes / 60) % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${minutes % 1440 < 720 ? 'AM' : 'PM'}`;
export const timeText = (v: string) => clockText(minutesOf(v));
export const whenText = (v: string) => `${dayText(v)}, ${timeText(v)}`;
export const monthText = (day: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${day}T12:00:00Z`));
/** "Sat 9 – Sat 16 Jan" */
export function rangeText(a: string, b: string): string {
  const x = dayText(a), y = dayText(b);
  const mx = x.split(' ').slice(2).join(' '), my = y.split(' ').slice(2).join(' ');
  return `${mx === my ? x.split(' ').slice(0, 2).join(' ') : x} – ${y}`;
}

/** J$53,000, with cents only when there are some. A real minus sign. */
export function money(minor: number | null | undefined): string {
  if (minor == null || !Number.isFinite(minor)) return '—';
  const v = Math.abs(minor) / 100;
  return `${minor < 0 ? '−' : ''}J$${v.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })}`;
}
/** What a person typed, in cents; null when it isn't an amount. */
export function minorOf(typed: string): number | null {
  const t = typed.replace(/[J$,\s]/gi, '');
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null;
  const n = Math.round(Number(t) * 100);
  return Number.isSafeInteger(n) ? n : null;
}
export const typedOf = (minor: number | null | undefined) => (minor == null ? '' : (minor / 100).toLocaleString('en-US', { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 }));

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
/** "1 week + 3 days" */
export const mixText = (m: Mix) =>
  [m.months ? plural(m.months * 30, 'day') : '', m.weeks ? plural(m.weeks, 'week') : '', m.days ? plural(m.days, 'day') : ''].filter(Boolean).join(' + ');

export type ShownStatus = RentalRow['status'] | 'overdue';
export const shownStatus = (r: Pick<RentalRow, 'status' | 'overdue'>): ShownStatus => (r.overdue ? 'overdue' : r.status);
export const STATUS_NAME: Record<ShownStatus, string> = { booked: 'Booked', out: 'Out', overdue: 'Overdue', returned: 'Returned', closed: 'Closed', cancelled: 'Cancelled', no_show: 'Not picked up' };
export const rNumber = (n: number) => `R-${n}`;
export const carText = (c: { plate?: string | null; name: string }) => [c.plate, c.name].filter(Boolean).join(' ');
export const FUEL = ['Empty', '1/8', '1/4', '3/8', 'Half', '5/8', '3/4', '7/8', 'Full'];
export const initials = (name: string) => name.trim().split(/\s+/).filter(Boolean).map((w) => w[0]!.toUpperCase()).filter((_, i, a) => i === 0 || i === a.length - 1).join('');
export const METHOD_NAME = { cash: 'Cash', card: 'Card machine', transfer: 'Bank transfer' } as const;
