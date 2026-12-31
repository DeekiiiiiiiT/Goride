import type { Access, BizShop, BusinessStatus, Car, Cleanup, Condition, Hours, PartType } from './types';

const TZ = 'America/Jamaica';
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }); const cents = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** J$4,500 (cents only when there are any). */
export const money = (v: number | null) => (v === null ? 'Ask the shop' : `J$${Number.isInteger(Number(v)) ? whole.format(Number(v)) : cents.format(Number(v))}`);
/** In the money an order was made in. */
export const cash = (v: number, sign: string) => `${sign}${Number.isInteger(Number(v)) ? whole.format(Number(v)) : cents.format(Number(v))}`;
/** Tue 5 Jan, 2:10 PM, on the shop's clock. */
export function moment(v: string, timeZone = TZ): string { const p = parts(new Date(v), { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }); return `${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute} ${p.dayPeriod}`; }
export const count = (n: number) => whole.format(n);
export const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;

const parts = (d: Date, o: Intl.DateTimeFormatOptions) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, ...o }).formatToParts(d).map((p) => [p.type, p.value]));
export const isoDay = (v: string | Date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(v));
const noon = (iso: string) => new Date(`${iso}T12:00:00-05:00`);
export const addDays = (iso: string, n: number) => isoDay(new Date(noon(iso).getTime() + n * 86400000));
/** 26 Dec 2026 */
export function date(v: string): string { const p = parts(new Date(v), { day: 'numeric', month: 'short', year: 'numeric' }); return `${p.day} ${p.month} ${p.year}`; }
/** 10:32 AM */
export function time(v: string): string { const p = parts(new Date(v), { hour: 'numeric', minute: '2-digit', hour12: true }); return `${p.hour}:${p.minute} ${p.dayPeriod}`; }
/** Today, Yesterday, 22 Dec 2026 */
export function dayWord(v: string): string { const d = isoDay(v); return d === isoDay() ? 'Today' : d === addDays(isoDay(), -1) ? 'Yesterday' : date(v); }
/** Today, 9:05 AM; 24 Dec 2026 */
export const lastHere = (v: string | null) => (!v ? 'Not yet' : isoDay(v) === isoDay() ? `Today, ${time(v)}` : dayWord(v));
/** Today, Yesterday, Sun 27 Dec, Sun 27 Dec 2025: the heading over a day in the log. */
export function dayHead(v: string): string {
  const w = dayWord(v); if (w === 'Today' || w === 'Yesterday') return w;
  const p = parts(new Date(v), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  return `${p.weekday} ${p.day} ${p.month}${p.year === isoDay().slice(0, 4) ? '' : ` ${p.year}`}`;
}
/** Monday to Sunday of the week holding this day. */
export function weekOf(iso = isoDay()): { from: string; to: string } {
  const from = addDays(iso, -['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts(noon(iso), { weekday: 'short' }).weekday)); return { from, to: addDays(from, 6) };
}
export const initials = (name: string) => { const w = name.trim().split(/\s+/).filter(Boolean); return ((w[0]?.[0] ?? '?') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase(); };

export const accessName: Record<Access, string> = { owner: 'Owner', support: 'Support', viewer: 'Viewer' };
export const accessWhat: Record<Access, string> = { owner: 'Everything', support: 'Help people and check shops', viewer: 'Look only' };
export const accessIcon: Record<Access, string> = { owner: 'key', support: 'headset_mic', viewer: 'visibility' };
export const statusName: Record<BusinessStatus, string> = { waiting: 'Waiting', approved: 'Approved', suspended: 'Suspended', closed: 'Closed' };
export const conditionName: Record<Condition, string> = { new: 'New', used: 'Used', rebuilt: 'Rebuilt' };
export const partTypeName: Record<PartType, string> = { genuine: 'Genuine', aftermarket: 'Aftermarket' };
export const PARISHES = ['Kingston', 'St Andrew', 'St Thomas', 'Portland', 'St Mary', 'St Ann', 'Trelawny', 'St James', 'Hanover', 'Westmoreland', 'St Elizabeth', 'Manchester', 'Clarendon', 'St Catherine'];
export const KINDS: { id: string; name: string; thing: string; ready: boolean }[] = [{ id: 'auto_parts', name: 'Auto parts', thing: 'part', ready: true }, { id: 'mechanics', name: 'Mechanics', thing: 'wrench', ready: true }, { id: 'facilities', name: 'Facilities', thing: 'building', ready: false }, { id: 'online_services', name: 'Online services', thing: 'laptop', ready: false }];
export const kindsOf = (s?: Record<string, boolean>) => KINDS.filter((k) => s?.[k.id]).map((k) => k.name).join(', ') || '—';
export const cleanupLine = (c?: Cleanup | null) => (!c ? null : c.deletedAt ? `Deleted ${date(c.deletedAt)}` : c.stuck ? "Deleting didn't finish" : c.deleting ? 'Being deleted' : c.deletesOn ? `Will be deleted ${date(c.deletesOn)}` : null);
export function carYears(c: Car): string { return !c.yearFrom ? '' : c.yearTo ? (c.yearTo === c.yearFrom ? String(c.yearFrom) : `${c.yearFrom}–${c.yearTo}`) : `${c.yearFrom} – now`; }

const DAYS: [string, string][] = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
/** 17:00 → 5:00 PM */
export function clock(v: string): string { const [h, m] = v.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h % 24 < 12 ? 'AM' : 'PM'}`; }
/** Mon–Fri 8:00 AM – 5:00 PM, one line for each run of days with the same hours. */
export function hoursLines(h: Hours | null): string[] {
  if (!h || !Object.keys(h).length) return [];
  const runs: { from: string; to: string; v: string }[] = [];
  for (const [d, label] of DAYS) { const x = h[d]; const v = x ? `${clock(x[0])} – ${clock(x[1])}` : 'Closed'; const last = runs[runs.length - 1]; if (last?.v === v) last.to = label; else runs.push({ from: label, to: label, v }); }
  return runs.map((g) => `${g.from === g.to ? g.from : `${g.from}–${g.to}`} ${g.v}`);
}
/** Is it open now? Hours past midnight belong to the day they began. */
export function openLine(h: Hours | null, now = new Date()): string {
  if (!h || !Object.keys(h).length) return 'No hours yet';
  const p = parts(now, { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); const at = `${p.hour}:${p.minute}`;
  const i = DAYS.findIndex(([, l]) => l === p.weekday); const today = h[DAYS[i][0]]; const before = h[DAYS[(i + 6) % 7][0]];
  if (before && before[1] < before[0] && at < before[1]) return `Open until ${clock(before[1])}`;
  if (today && today[0] === today[1]) return 'Open all day';
  if (today && at >= today[0] && (today[1] < today[0] || at < today[1])) return `Open until ${clock(today[1])}`;
  if (today && at < today[0]) return `Opens at ${clock(today[0])}`;
  return 'Closed now';
}
export const placeLine = (s: Pick<BizShop, 'address' | 'parish'>) => [s.address, s.parish].filter(Boolean).join(', ');
