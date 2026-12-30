import { publicPost } from '../api';
import { weekStart } from './country';
import { getHome, wasHere } from './homeStore';
import { currentPack, getRoad, keep, read } from './store';

/** How many people get started and come back: a number for the day, never who, which phone or where. The phone itself remembers what it already said, so nothing counts twice. */
const KEY = 'plug-used';
type Said = { /** The day this phone first opened Roam Plug, or "before" when it had the app before we counted. */ first: string; told: string[] };
const DAY = 86_400_000;
const dayAt = (now: number) => { const zone = currentPack()?.timeZone; return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', ...(zone ? { timeZone: zone } : {}) }).format(now); };
/** What this phone has to say today. */
export function toSay(said: Said, today: string): string[] {
  const out: string[] = [], since = Math.round((Date.parse(today) - Date.parse(said.first)) / DAY);
  if (said.first !== 'before' && !said.told.includes('first_open')) out.push('first_open');
  if (!said.told.includes(`open ${today}`)) out.push(`open ${today}`);
  if (since >= 7 && since < 14 && !said.told.includes('back_week_2')) out.push('back_week_2');
  return out;
}
const kept = (): Said => { const k = read<Said>(KEY); return k && typeof k.first === 'string' && Array.isArray(k.told) ? k : { first: wasHere ? 'before' : dayAt(Date.now()), told: [] }; };
// Noted the moment the app opens: someone who leaves at once was still a first open.
if (!read<Said>(KEY)) keep(KEY, kept());
let going = false;
/** Never waited for. One that didn't get through is said the next time the app opens. */
export async function sayUsed(): Promise<void> {
  const home = getHome(); if (!home || going) return;
  going = true;
  try {
    const said = kept(); keep(KEY, said); const today = dayAt(Date.now());
    for (const one of toSay(said, today)) {
      const what = one.split(' ')[0];
      if (!await publicPost('/used', { what, way: home.started, country: getRoad().code, ...(what === 'back_week_2' ? { first: weekStart(currentPack() ?? { timeZone: 'UTC', weekStartsOn: 1 }, Date.parse(`${said.first}T12:00:00Z`)) } : {}) })) continue;
      said.told = [...said.told.filter((t) => !t.startsWith('open ')), ...(said.told.filter((t) => t === `open ${today}`)), one]; keep(KEY, said);
    }
  } catch { /* a lost count is fine */ } finally { going = false; }
}
