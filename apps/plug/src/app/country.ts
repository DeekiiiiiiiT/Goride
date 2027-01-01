import type { Hours } from '../live/stock';

/** Everything that changes from country to country. It comes from the server; nothing about any one country is typed in the app. */
export type Pack = {
  code: string; name: string; box: { minLat: number; maxLat: number; minLng: number; maxLng: number };
  money: { currency: string; sign: string }; timeZone: string; weekStartsOn: number; distanceUnit: 'km' | 'mi';
  areaName: string; areaNamePlural: string; areas: string[];
  phone: { dialCode: string; pattern: string; example: string; localAreaCode: string | null };
  /** What a litre of fuel costs there. Null: nobody has said. Missing in an older copy kept on the phone. */
  fuel?: { low: number; high: number } | null;
  /** Missing in a copy kept on the phone from before these were added. */
  emergency?: { kind: 'police' | 'ambulance' | 'fire'; number: string }[]; transport?: { id: string; name: string; icon: string }[]; support?: { whatsapp: string | null; email: string | null };
};
export type Country = Pick<Pack, 'code' | 'name' | 'box'>;
export type Pin = { lat: number; lng: number };

export const inBox = (at: Pin, { box }: Pick<Country, 'box'>) => at.lat >= box.minLat && at.lat <= box.maxLat && at.lng >= box.minLng && at.lng <= box.maxLng;

/** Jamaica's own sign is stored as "J$" and shown as "$". Every other country's is shown as it is. Compare signs as they're stored, never as they're shown. */
export const shownSign = (sign: string | undefined) => (sign === 'J$' ? '$' : sign);
/** The same, inside words the server wrote. */
export const plainMoney = (words: string) => words.replace(/\bJ\$/g, '$');
/** The way this country's money is shown: "$1,850", "$178.40". */
export function money(value: number | null | undefined, pack: Pack | null, cents = false): string {
  if (!pack || value == null || !Number.isFinite(Number(value))) return '';
  const whole = !cents && Number.isInteger(Number(value));
  return `${shownSign(pack.money.sign)}${Number(value).toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

export function metresTo(from: Pin, to: Pin): number {
  const rad = (v: number) => (v * Math.PI) / 180;
  const a = Math.sin(rad(to.lat - from.lat) / 2) ** 2 + Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(rad(to.lng - from.lng) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(a)));
}
/** A straight line, so never minutes: "300 m", "1.2 km", "14 km", "0.2 mi". */
export function farLabel(metres: number, unit: Pack['distanceUnit'] = 'km'): string {
  if (unit === 'mi') { const miles = metres / 1609.344; return `${miles < 10 ? Math.max(0.1, miles).toFixed(1) : Math.round(miles)} mi`; }
  if (metres < 995) return `${Math.max(10, Math.round(metres / 10) * 10)} m`;
  return `${metres < 9950 ? (metres / 1000).toFixed(1) : Math.round(metres / 1000)} km`;
}
/** How far to look, in metres. 0 is any distance. */
export const howFar = (unit: Pack['distanceUnit'] = 'km') => [...(unit === 'mi' ? [402, 805, 1609, 3219, 8047] : [500, 1000, 2000, 5000, 10_000]), 0];
/** Gas stations: never further than the server tells. The middle one is where it starts. */
export const fuelFar = (unit: Pack['distanceUnit'] = 'km') => (unit === 'mi' ? [1609, 3219, 4828] : [2000, 4000, 6000]);
export const howFarLabel = (metres: number, unit: Pack['distanceUnit'] = 'km') => (!metres ? 'Any' : unit === 'mi' ? (metres < 1000 ? `${metres < 600 ? '¼' : '½'} mi` : `${Math.round(metres / 1609)} mi`) : metres < 1000 ? `${metres} m` : `${metres / 1000} km`);

const digits = (v: string) => v.replace(/\D/g, '');
/** A number the phone can ring anywhere: "+18765550101". People type theirs many ways; one we can't place is rung as typed. */
function dial(phone: string | null | undefined, pack: Pack | null): string | null {
  const d = digits(phone || '');
  if (d.length < 7) return null;
  if ((phone || '').trim().startsWith('+')) return `+${d}`;
  if (!pack) return d;
  const { dialCode, localAreaCode, example } = pack.phone;
  const usual = digits(example).length - (example.trim().startsWith('+') ? dialCode.length : 0);
  if (d.length === usual) return `+${dialCode}${d}`;
  if (localAreaCode && d.length === usual - localAreaCode.length) return `+${dialCode}${localAreaCode}${d}`;
  return d.length === usual + dialCode.length && d.startsWith(dialCode) ? `+${d}` : d;
}
export const telLink = (phone: string | null | undefined, pack: Pack | null) => { const n = dial(phone, pack); return n ? `tel:${n}` : null; };
export const whatsappLink = (number: string | null | undefined, pack: Pack | null) => { const n = dial(number, pack); return n?.startsWith('+') ? `https://wa.me/${n.slice(1)}` : null; };

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const mins = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clock = (time: string) => { const h = Number(time.slice(0, 2)) % 24; const m = time.slice(3, 5); return `${h % 12 || 12}${m === '00' ? '' : `:${m}`} ${h < 12 ? 'AM' : 'PM'}`; };
/** The day (0 is Sunday) and minute on that country's clock now. */
export function clockIn(timeZone: string, now: number): { day: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const of = (type: string) => parts.find((p) => p.type === type)?.value || '';
  return { day: DAYS.indexOf(of('weekday').toLowerCase()), minute: Number(of('hour')) * 60 + Number(of('minute')) };
}
const allDay = (pair: [string, string] | null | undefined) => Boolean(pair && pair[0] === '00:00' && pair[1] === '24:00');
/** Open or closed by that place's own clock, and when that changes. Null when nobody has said its hours. */
export function openLine(hours: Hours | null | undefined, timeZone: string | undefined, now = Date.now()): { open: boolean; more: string } | null {
  if (!hours || !timeZone || !Object.values(hours).some(Boolean)) return null;
  if (DAYS.every((d) => allDay(hours[d]))) return { open: true, more: 'all day' };
  const { day, minute } = clockIn(timeZone, now);
  const before = hours[DAYS[(day + 6) % 7]];
  // Open past midnight: last night's hours may still be running.
  if (before && mins(before[1]) <= mins(before[0]) && minute < mins(before[1])) return { open: true, more: `until ${clock(before[1])}` };
  const today = hours[DAYS[day]];
  if (today && minute >= mins(today[0]) && (minute < mins(today[1]) || mins(today[1]) <= mins(today[0]))) return { open: true, more: allDay(today) ? 'all day' : `until ${clock(today[1])}` };
  if (today && minute < mins(today[0])) return { open: false, more: `opens ${clock(today[0])}` };
  for (let n = 1; n <= 7; n += 1) {
    const name = DAYS[(day + n) % 7]; const next = hours[name];
    if (next) return { open: false, more: `opens ${name[0].toUpperCase()}${name.slice(1)} ${clock(next[0])}` };
  }
  return null;
}
/** The first day of this week there, for the shops' weekly numbers. */
export function weekStart(pack: Pick<Pack, 'timeZone' | 'weekStartsOn'>, now = Date.now()): string {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: pack.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now).split('-').map(Number);
  const at = new Date(Date.UTC(y, m - 1, d));
  at.setUTCDate(at.getUTCDate() - ((at.getUTCDay() + 7 - (pack.weekStartsOn % 7)) % 7));
  return at.toISOString().slice(0, 10);
}

/** The country this phone's clock is set to, as a code and a name. Only a guess, for a greeting or a first choice. */
export function clockCountry(zone = Intl.DateTimeFormat().resolvedOptions().timeZone): { code: string; name: string } | null {
  try {
    const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
    for (let a = 65; a <= 90; a += 1) for (let b = 65; b <= 90; b += 1) {
      const code = String.fromCharCode(a, b);
      const name = names.of(code);
      if (!name) continue;
      const place = new Intl.Locale(`und-${code}`) as Intl.Locale & { getTimeZones?: () => string[]; timeZones?: string[] };
      if ((place.getTimeZones?.() || place.timeZones || []).includes(zone)) return { code, name };
    }
  } catch { /* an old phone: no guess */ }
  return null;
}
