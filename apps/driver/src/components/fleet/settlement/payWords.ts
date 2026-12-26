import { addDays, format, parseISO } from 'date-fns';

/** "Mon 21 Dec" */
export const shortDay = (ymd: string) => format(parseISO(ymd.slice(0, 10)), 'EEE d MMM');

/** "14 – 20 Dec", "28 Dec – 3 Jan" */
export function shortWeek(monday: string): string {
  const s = parseISO(monday);
  const e = addDays(s, 6);
  return s.getMonth() === e.getMonth() ? `${format(s, 'd')} – ${format(e, 'd MMM')}` : `${format(s, 'd MMM')} – ${format(e, 'd MMM')}`;
}

/** The day in Jamaica, some days back. */
export const jamaicaDay = (back = 0, now = Date.now()) => new Date(now - back * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Jamaica' });

/** A time from the server as its day in Jamaica. */
export const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Jamaica' });

/** "0012 3448 21": easier to read out and to check against the bank app. */
export const groupDigits = (n: string) => n.replace(/(.{4})(?=.)/g, '$1 ');
