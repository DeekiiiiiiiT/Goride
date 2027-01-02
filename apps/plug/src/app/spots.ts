import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { publicGet } from '../api';
import type { Hours } from '../live/stock';
import { confidenceLabel, gradeLabel, pricedGrades, quoteAge, quoteDays, readPumpQuote, type JaaPrices } from '../live/pumpPrice';
import { howFar, metresTo, openLine, type Pack, type Pin } from './country';
import { EVERYDAY, kindOf, SOLD, type Kind } from './kinds';
import { keep, read } from './store';
import type { Trip } from './trips';

export type Spot = Pin & { id: string; name: string; type: string; address: string | null; area: string | null; /** The exact spot in a few letters. Any map finds it. */ plus_code?: string | null; country: string | null; phone: string | null; shop: boolean; /** A mechanic in Roam Plug Partners. Missing from an older server. */ garage?: boolean; hours: Hours | null; has: string[]; prices: Record<string, unknown>; price_updated_at: string | null; toll?: Toll; jaa_prices?: JaaPrices; /** The taxis that leave from this stand. */ routes?: Trip[]; /** The front of the stand, and its sign or landmark. */ photo?: string | null; photo2?: string | null; /** The taxi park it's in. */ park?: string | null; /** The company, and its logo. */ brand?: string | null; logo?: string | null; /** Where it is: an ATM at a gas station. */ at?: { id: string; name: string; type: string } | null; /** Kinds of place that are at this one. */ here?: string[]; /** The places themselves, on its own page. */ inside?: { id: string; name: string; type: string; logo: string | null }[] };
/** What a toll charges: each kind of vehicle, and from here to another toll where it's charged that way. */
export type Toll = { prices: { id: string; label: string; who: string; about: string; tag: number | null; cash: number | null }[]; trips: { to: string; class: string; label: string; who: string; price: number }[] };
export type Seen = Spot & { metres: number; open: { open: boolean; more: string } | null };
/** Tolls are listed with the location off too: then nobody knows how far. */
export type Listed = Omit<Seen, 'metres'> & { metres: number | null };
export type Find = { show: string[]; open: boolean; far: number; must: string[] };

const FARS = [...howFar('km'), ...howFar('mi')];
export const readFind = (p: URLSearchParams): Find => {
  const f = { show: (p.get('show') || '').split(',').filter(kindOf), open: p.get('open') === '1', far: Math.max(0, Number(p.get('far')) || 0), must: (p.get('must') || '').split(',').filter((s) => MUST.includes(s)) };
  return FARS.includes(f.far) ? f : { ...f, far: 0 };
};
/** Something else to look for, as far out as before. */
export const showing = (f: Find, show: string[]): Find => ({ ...f, show });
/** How far out to look: the one they chose, or its nearest in the other unit. */
export const reachOf = (f: Find, unit?: Pack['distanceUnit']) => { const all = howFar(unit); return f.far ? all.reduce((a, b) => (Math.abs(b - f.far) < Math.abs(a - f.far) ? b : a)) : all[1]; };
/** The server never tells of anything further than this. Asked once, so another distance needs no new answer. */
const ASK = 10_900;
export function writeFind(p: URLSearchParams, f: Find): URLSearchParams {
  const next = new URLSearchParams(p);
  const put = (k: string, v: string) => (v ? next.set(k, v) : next.delete(k));
  put('show', f.show.join(',')); put('open', f.open ? '1' : ''); put('far', f.far ? String(f.far) : ''); put('must', f.must.join(',')); next.delete('p');
  return next;
}
export const MUST = ['restroom', 'atm', 'parking'];
export const filtersOn = (f: Find) => (f.open ? 1 : 0) + f.must.length;

/** The question to the server. The point is rounded to about 1 km, so the exact place never leaves the phone; asking for a little more makes up for it. */
export function nearbyPath(code: string, at: Pin, find: Find): string {
  const asked = find.show.map(kindOf).filter(Boolean) as Kind[], kinds = asked.length ? asked : EVERYDAY.map(kindOf).filter(Boolean) as Kind[];
  const all = (of: (k: Kind) => string[]) => [...new Set(kinds.flatMap(of))].sort().join(',');
  const q = new URLSearchParams({ country: code, lat: at.lat.toFixed(2), lng: at.lng.toFixed(2), types: all((k) => k.types), metres: String(ASK) });
  const has = all((k) => k.has); if (has) q.set('has', has);
  if (find.must.length) q.set('must', [...find.must].sort().join(','));
  return `/nearby?${q}`;
}
/** Only Roam's partners, for what they sell. The server says so too. */
const ours = (s: Spot) => !SOLD.includes(s.type) || s.shop || Boolean(s.garage);
/** Only tolls: all of them, wherever they are. */
export const allTolls = (f: Pick<Find, 'show'>) => f.show.length === 1 && f.show[0] === 'tolls';
export function tollsFrom(rows: Spot[], at: Pin | null, find: Find, pack: Pack | null, now = Date.now()): Listed[] {
  return rows.map((s) => ({ ...s, metres: at ? metresTo(at, s) : null, open: openLine(s.hours, pack?.timeZone, now) }))
    .filter((s) => (!find.open || s.open?.open) && find.must.every((m) => s.has.includes(m)))
    .sort((a, b) => (a.metres ?? 0) - (b.metres ?? 0) || a.name.localeCompare(b.name));
}
export function seenFrom(rows: Spot[], at: Pin, find: Find, pack: Pack | null, now = Date.now()): Seen[] {
  const reach = reachOf(find, pack?.distanceUnit);
  const all = rows.filter(ours).map((s) => ({ ...s, metres: metresTo(at, s), open: openLine(s.hours, pack?.timeZone, now) }))
    .filter((s) => !find.open || s.open?.open)
    .sort((a, b) => a.metres - b.metres || a.name.localeCompare(b.name));
  const near = all.filter((s) => s.metres <= reach);
  // None that close: the nearest one, so nobody is left with nothing.
  return near.length ? near : all.slice(0, 1);
}

export type Asked<T> = { data: T | null; failed: boolean; status: number; /** When this copy came, if it's an old one. */ saved: number | null; again: () => void };
/** Asks the server. With `copy`, the last answer is kept on the phone and shown when there is no signal. Never use that for a shop's stock. `any`: a copy from another spot in the same country will do. */
export function useServer<T>(path: string | null, copy?: string, any = false): Asked<T> {
  const [got, setGot] = useState<{ path: string; data: T | null; status: number; saved: number | null } | null>(null);
  const [turn, setTurn] = useState(0);
  const again = useCallback(() => { setGot(null); setTurn((n) => n + 1); }, []);
  useEffect(() => {
    if (!path) return undefined;
    let on = true;
    publicGet<T>(path).then((data) => { if (copy) keep(copy, { path, data, at: Date.now() }); if (on) setGot({ path, data, status: 200, saved: null }); })
      .catch((err: { status?: number }) => {
        const old = copy && err.status !== 404 ? read<{ path: string; data: T; at: number }>(copy) : null;
        const fits = old && (old.path === path || (any && old.path.split('&')[0] === path.split('&')[0]));
        if (on) setGot({ path, data: fits ? old.data : null, status: err.status || 0, saved: fits ? old.at : null });
      });
    const back = () => setTurn((n) => n + 1);
    window.addEventListener('online', back);
    return () => { on = false; window.removeEventListener('online', back); };
  }, [path, copy, any, turn]);
  const mine = got?.path === path ? got : null;
  return { data: mine?.data ?? null, failed: Boolean(mine && !mine.data), status: mine?.status ?? 0, saved: mine?.saved ?? null, again };
}
/** What the list shows: every toll when only tolls were picked, otherwise what is near. */
export function useListed(code: string | null, at: Pin | null, find: Find, pack: Pack | null, copy?: string): Asked<unknown> & { rows: Listed[] | null } {
  const tolls = allTolls(find), near = useNearby(tolls ? null : code, at, find, pack, copy), key = JSON.stringify(find);
  const ask = useServer<{ rows: Spot[] }>(tolls && code ? `/toll-prices?country=${code}` : null, copy && 'plug-tolls-last');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the point and the filters by what is in them
  const rows = useMemo(() => (ask.data ? tollsFrom(ask.data.rows, at, find, pack) : null), [ask.data, at?.lat, at?.lng, key, pack]);
  return tolls ? { ...ask, rows } : near;
}
export function useNearby(code: string | null, at: Pin | null, find: Find, pack: Pack | null, copy?: string) {
  const path = code && at ? nearbyPath(code, at, find) : null;
  const ask = useServer<{ rows: Spot[] }>(path, copy);
  const key = JSON.stringify(find), about = path?.replace(/&(lat|lng)=[^&]*/g, '') || '';
  // Driving on into the next square: what was here stays on screen until the next answer comes, or if none does.
  const last = useRef<{ about: string; at: Pin; rows: Spot[] } | null>(null);
  useEffect(() => { if (ask.data && at) last.current = { about, at, rows: ask.data.rows }; }, [ask.data]); // eslint-disable-line react-hooks/exhaustive-deps -- where it was asked from, not where they are now
  const kept = !ask.data && at && last.current?.about === about && metresTo(last.current.at, at) < 5000 ? last.current.rows : null;
  // Driving on with the old ones on screen: try again by itself.
  const stuck = ask.failed && Boolean(kept), { again } = ask;
  useEffect(() => { if (!stuck) return undefined; const t = setTimeout(again, 15_000); return () => clearTimeout(t); }, [stuck, again]);
  const from = ask.data?.rows || kept;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => (from && at ? seenFrom(from, at, find, pack) : null), [from, at?.lat, at?.lng, key, pack]);
  return { ...ask, failed: ask.failed && !kept, rows };
}

const short: Record<string, string> = { e10_87: '87', e10_90: '90', diesel: 'Diesel', ulsd: 'ULSD' };
export const gradeName = (grade: string) => short[grade] || gradeLabel(grade);
/** The pump prices, each with who said so and how long ago. */
export const fuelSigns = (s: Pick<Spot, 'prices' | 'jaa_prices' | 'price_updated_at'>, now = Date.now()) => pricedGrades(s.prices, s.jaa_prices).map((grade) => {
  const quote = readPumpQuote(s.prices, grade, s.jaa_prices), days = quoteDays(quote, s.price_updated_at, now);
  return { grade, name: gradeName(grade), price: quote.price!, days, /** Over a week: shown faded. */ old: days == null ? Boolean(quote.outdated) : days > 7, said: [confidenceLabel(quote), quoteAge(quote, s.price_updated_at)].filter(Boolean).join(' · ') };
});
/** The ones for a row in the list. ULSD only for a car that takes it; everyone else finds it on the station's page. */
export const rowSigns = (s: Parameters<typeof fuelSigns>[0], mine: string | null, now = Date.now()) => fuelSigns(s, now).filter((f) => ['e10_87', 'e10_90', 'diesel'].includes(f.grade) || f.grade === mine);
/** "9 d", "3 wk", "2 mo". */
export const oldLabel = (days: number) => (days < 14 ? `${days} d` : days < 60 ? `${Math.round(days / 7)} wk` : `${Math.round(days / 30)} mo`);
export const agoLabel = (at: number, now = Date.now()) => { const m = Math.round((now - at) / 60_000); return m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
