import type { DriverGasCard } from '../../types/driverBalances';
import { jamaicaDay } from '../../utils/jamaicaDay';
import { jmd } from '../cockpit/money';

const part = (at: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Jamaica', ...o }).format(at);
const clock = (at: number) => part(at, { hour: 'numeric', minute: '2-digit' });
const dayMonth = (at: number) => `${part(at, { day: 'numeric' })} ${part(at, { month: 'short' })}`;

/** On the tile: the time when it's from today, else the day ("6:00 AM", "24 Dec"). */
export function shortWhen(iso: string | null, now = Date.now()): string {
  const at = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(at)) return '';
  return jamaicaDay(at) === jamaicaDay(now) ? clock(at) : dayMonth(at);
}

/** In the details: "Today, 6:00 AM" or "Thu 24 Dec, 4:13 AM". */
export function longWhen(iso: string | null, now = Date.now()): string {
  const at = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(at)) return 'Not yet';
  return `${jamaicaDay(at) === jamaicaDay(now) ? 'Today' : `${part(at, { weekday: 'short' })} ${dayMonth(at)}`}, ${clock(at)}`;
}

/** Never a made-up zero: a card with nothing known is a dash. */
export function cardReadout(card: DriverGasCard): string {
  if (card.state === 'off') return 'Off';
  if (card.state === 'no_limit') return 'No limit';
  return jmd(card.left);
}

export const LIMIT_NAME = { day: 'Daily limit', week: 'Weekly limit', month: 'Monthly limit', year: 'Yearly limit' } as const;
