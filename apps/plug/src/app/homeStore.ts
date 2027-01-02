import { useSyncExternalStore } from 'react';
import { plugSend } from '../api';
import { COPY, FORGOT } from '../mineCopy';
import { useAuth } from '../auth';
import { kindOf, type Look } from './kinds';
import { keep, read } from './store';

/** Each person's own Home: which buttons and cards. "Driver or pedestrian" only fills in the first one and is never asked about again. docs/plans/plug-home-and-signup.md §4.2, §5. */
export type Started = 'foot' | 'drive';
export type Home = { started: Started; ids: string[]; trip: boolean; car: boolean; /** They changed it, so our newer starting Homes don't touch it. */ changed: boolean; at: number };
/** `who`: whose it is, once they have signed in. `unsent`: changed here and the server doesn't know yet. */
type Kept = Home & { who?: string; unsent?: boolean };

/** The one button that isn't a kind of place. */
export const FIND_PART = 'find_part';
/** Three to start with and room for two more. Home and Nearby show the same ones. */
export const MOST = 5;
const FIRST: Record<Started, Pick<Home, 'ids' | 'trip' | 'car'>> = { foot: { ids: ['taxi', 'bus', 'atm'], trip: true, car: false }, drive: { ids: ['fuel', 'atm', 'tolls'], trip: false, car: true } };
export const firstHome = (started: Started, at = 0): Home => ({ started, ...FIRST[started], ids: [...FIRST[started].ids], changed: false, at });
/** Someone who never changed theirs gets our newest starting one. */
export const asShown = (h: Home): Home => (h.changed ? h : { ...h, ...firstHome(h.started, h.at) });

/** A button's picture and name. Nothing for a kind Dominion has switched off. */
export const buttonOf = (id: string): Look | null => {
  if (id === FIND_PART) return { label: 'Find a part', icon: 'nut-and-bolt', tint: 'slate' };
  const k = id === 'parts' ? undefined : kindOf(id); return k ? { label: id === 'bus' ? 'Bus' : k.label, icon: k.icon, tint: k.tint } : null;
};

/** The ones they can see change place; the ones switched off keep theirs, for when they come back. */
export function moveId(ids: string[], shown: string[], id: string, by: 1 | -1): string[] {
  const at = shown.indexOf(id), to = at + by; if (at < 0 || to < 0 || to >= shown.length) return ids;
  const next = [...ids], a = next.indexOf(id), b = next.indexOf(shown[to]); [next[a], next[b]] = [next[b], next[a]]; return next;
}
export function addId(ids: string[], shown: string[], id: string): string[] {
  if (shown.length >= MOST || ids.includes(id)) return ids;
  return [...(ids.length >= MOST ? shown : ids), id];
}
export const dropId = (ids: string[], shown: string[], id: string): string[] => (shown.length <= 1 ? ids : ids.filter((x) => x !== id));

const KEY = `${COPY}home`, SHEET = `${COPY}add-sheet`, FUEL = `${COPY}then-fuel`;
const OLD_MODE = 'plug-driving';
/** This phone had the app before today, so its first open isn't a new one. */
export const wasHere = read<boolean>('plug-started') === true || read<boolean>(OLD_MODE) !== null;
function begin(): Kept | null {
  const kept = read<Kept>(KEY); if (kept) return kept;
  // The app before this one kept how they travel. It fills in the starting Home, once.
  const old = read<boolean>(OLD_MODE); if (old === null) return null;
  const has = read<boolean>('plug-has-car') === true, first = firstHome(old ? 'drive' : 'foot');
  const home: Kept = has && !first.car ? { ...first, car: true, changed: true, at: Date.now() } : first;
  keep(KEY, home); keep(OLD_MODE, null); if (old && !has) keep(SHEET, 'due');
  return home;
}
let home: Kept | null = begin();
const heard = new Set<() => void>();
function put(next: Kept | null) { home = next; shown = next && asShown(next); keep(KEY, next); heard.forEach((tell) => tell()); }
let shown: Home | null = home && asShown(home);
export const getHome = () => shown;
export const useHome = () => useSyncExternalStore((tell) => { heard.add(tell); return () => heard.delete(tell); }, getHome);
if (typeof window !== 'undefined') window.addEventListener(FORGOT, () => { home = null; shown = null; heard.forEach((tell) => tell()); });
/** Whether they've ever said if they're a driver or a pedestrian. */
export const saidHow = () => home !== null;

const nextAt = () => Math.max(Date.now(), (home?.at || 0) + 1);
/** Welcome, and Start again. */
export function startHome(started: Started) { put({ ...firstHome(started, nextAt()), who: home?.who, unsent: true }); void sendHome(); }
export function changeHome(next: Partial<Pick<Home, 'ids' | 'trip' | 'car'>>) {
  if (!home) return;
  put({ ...asShown(home), ...next, changed: true, at: nextAt(), who: home.who, unsent: true }); void sendHome();
}
/** A vehicle was added: its card comes on by itself. It also says how they travel, for someone who was never asked. */
export const showCar = () => { if (!home) startHome('drive'); else if (!asShown(home).car) changeHome({ car: true }); };

let me = '', sending: Promise<void> | null = null;
const theirs = (h: Home): Kept => ({ started: h.started, ids: h.ids, trip: h.trip, car: h.car, changed: h.changed, at: h.at, who: me });
/** One at a time, and again when something changed while it went. */
async function sendHome(): Promise<void> {
  if (!me || !home || sending) return sending ?? undefined;
  // Not this account's yet: what the account already has comes first, so a slow sign-in never wipes it.
  if (home.who !== me) return meetHome(me).catch(() => undefined);
  sending = (async () => {
    while (me && home?.unsent) {
      const sent: Kept = home, who = me; const { who: _who, unsent: _unsent, ...body } = asShown(sent) as Kept;
      const { home: got } = await plugSend<{ home: Home | null }>('/me/home', 'PUT', body);
      if (me !== who) return;
      if (home === sent) put(got ? theirs(got) : { ...sent, who, unsent: false });
    }
  })().catch(() => undefined).finally(() => { sending = null; });
  return sending;
}
/** Signed in: the account's Home comes to this phone. One that was changed here while signed in is sent instead. An account with none gets the phone's. */
export async function meetHome(who: string): Promise<void> {
  me = who;
  const mineHere = home && (!home.who || home.who === who) ? home : null;
  if (mineHere?.unsent && mineHere.who === who) return sendHome();
  const { home: got } = await plugSend<{ home?: Home | null }>('/me/home', 'GET');
  if (me !== who) return undefined;
  // Changed while we asked: that one is newer, and it's on its way.
  if (home?.unsent && home.who === who) return sendHome();
  if (got && Array.isArray(got.ids)) { put(theirs(got)); return undefined; }
  if (!home) return undefined;
  put({ ...(mineHere ? home : firstHome(home.started, nextAt())), who, unsent: true }); return sendHome();
}
export const leaveHome = () => { me = ''; };

/** "Add your vehicle" comes up once by itself, for someone who said Driver. */
export const sheetDue = () => read<string>(SHEET) === 'due';
export const oweSheet = () => keep(SHEET, 'due');
export const sheetShown = () => keep(SHEET, null);
/** They were on the way to log fuel when we asked for the vehicle. Kept a day, like a scan. */
export const fuelNext = () => keep(FUEL, Date.now());
export const isFuelNext = () => Date.now() - (read<number>(FUEL) || 0) < 24 * 3600_000;
export const fuelDone = () => keep(FUEL, null);

/** A part of Home is there only while that part of the app is on. */
export function useParts() {
  const { flagOn } = useAuth(); const h = useHome();
  const shownIds = (h?.ids || []).filter((id) => buttonOf(id) && (id !== FIND_PART || flagOn('plug.parts')) && (id !== 'mechanic' || flagOn('plug.mechanics')));
  return { home: h, ids: shownIds, trip: Boolean(h?.trip) && flagOn('plug.go'), car: Boolean(h?.car) && flagOn('plug.garage'), fuel: Boolean(h?.car) && flagOn('plug.garage') && flagOn('plug.fuel_log'), can: { go: flagOn('plug.go'), garage: flagOn('plug.garage'), parts: flagOn('plug.parts'), mechanics: flagOn('plug.mechanics') } };
}
