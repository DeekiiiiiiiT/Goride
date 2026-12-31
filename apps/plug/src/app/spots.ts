import { useCallback, useEffect, useMemo, useState } from 'react';
import { publicGet } from '../api';
import type { Hours } from '../live/stock';
import { confidenceLabel, gradeLabel, pricedGrades, quoteAge, readPumpQuote, type JaaPrices } from '../live/pumpPrice';
import { metresTo, openLine, type Pack, type Pin } from './country';
import { EVERYDAY, kindOf, type Kind } from './kinds';
import { keep, read } from './store';
import type { Trip } from './trips';

export type Spot = Pin & { id: string; name: string; type: string; address: string | null; area: string | null; /** The exact spot in a few letters. Any map finds it. */ plus_code?: string | null; country: string | null; phone: string | null; shop: boolean; /** A mechanic in Roam Plug Partners. Missing from an older server. */ garage?: boolean; hours: Hours | null; has: string[]; prices: Record<string, unknown>; price_updated_at: string | null; jaa_prices?: JaaPrices; /** The taxis that leave from this stand. */ routes?: Trip[]; /** The front of the stand, and its sign or landmark. */ photo?: string | null; photo2?: string | null; /** The taxi park it's in. */ park?: string | null; /** The company, and its logo. */ brand?: string | null; logo?: string | null; /** Where it is: an ATM at a gas station. */ at?: { id: string; name: string; type: string } | null; /** Kinds of place that are at this one. */ here?: string[]; /** The places themselves, on its own page. */ inside?: { id: string; name: string; type: string; logo: string | null }[] };
export type Seen = Spot & { metres: number; open: { open: boolean; more: string } | null };
export type Find = { show: string[]; open: boolean; far: number; must: string[] };

export const readFind = (p: URLSearchParams): Find => ({ show: (p.get('show') || '').split(',').filter(kindOf), open: p.get('open') === '1', far: Math.max(0, Number(p.get('far')) || 0), must: (p.get('must') || '').split(',').filter((s) => MUST.includes(s)) });
export function writeFind(p: URLSearchParams, f: Find): URLSearchParams {
  const next = new URLSearchParams(p);
  const put = (k: string, v: string) => (v ? next.set(k, v) : next.delete(k));
  put('show', f.show.join(',')); put('open', f.open ? '1' : ''); put('far', f.far ? String(f.far) : ''); put('must', f.must.join(',')); next.delete('p');
  return next;
}
export const MUST = ['restroom', 'atm', 'parking'];
export const filtersOn = (f: Find) => (f.open ? 1 : 0) + (f.far ? 1 : 0) + f.must.length;

/** The question to the server. The point is rounded to about 1 km, so the exact place never leaves the phone; asking for a little more makes up for it. */
export function nearbyPath(code: string, at: Pin, find: Find): string {
  const asked = find.show.map(kindOf).filter(Boolean) as Kind[], kinds = asked.length ? asked : EVERYDAY.map(kindOf).filter(Boolean) as Kind[];
  const all = (of: (k: Kind) => string[]) => [...new Set(kinds.flatMap(of))].sort().join(',');
  const q = new URLSearchParams({ country: code, lat: at.lat.toFixed(2), lng: at.lng.toFixed(2), types: all((k) => k.types), metres: String(find.far ? find.far + 900 : 50_000) });
  const has = all((k) => k.has); if (has) q.set('has', has);
  if (find.must.length) q.set('must', [...find.must].sort().join(','));
  return `/nearby?${q}`;
}
export function seenFrom(rows: Spot[], at: Pin, find: Find, pack: Pack | null, now = Date.now()): Seen[] {
  return rows.map((s) => ({ ...s, metres: metresTo(at, s), open: openLine(s.hours, pack?.timeZone, now) }))
    .filter((s) => (!find.far || s.metres <= find.far) && (!find.open || s.open?.open))
    .sort((a, b) => a.metres - b.metres || a.name.localeCompare(b.name));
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
export function useNearby(code: string | null, at: Pin | null, find: Find, pack: Pack | null, copy?: string) {
  const path = code && at ? nearbyPath(code, at, find) : null;
  const ask = useServer<{ rows: Spot[] }>(path, copy);
  const key = JSON.stringify(find);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => (ask.data && at ? seenFrom(ask.data.rows, at, find, pack) : null), [ask.data, at?.lat, at?.lng, key, pack]);
  return { ...ask, rows };
}

const short: Record<string, string> = { e10_87: '87', e10_90: '90', diesel: 'Diesel', ulsd: 'ULSD' };
export const gradeName = (grade: string) => short[grade] || gradeLabel(grade);
/** The pump prices, each with who said so and how long ago. */
export const fuelSigns = (s: Pick<Spot, 'prices' | 'jaa_prices' | 'price_updated_at'>) => pricedGrades(s.prices, s.jaa_prices).map((grade) => {
  const quote = readPumpQuote(s.prices, grade, s.jaa_prices);
  return { grade, name: gradeName(grade), price: quote.price!, said: [confidenceLabel(quote), quoteAge(quote, s.price_updated_at)].filter(Boolean).join(' · ') };
});
export const agoLabel = (at: number, now = Date.now()) => { const m = Math.round((now - at) / 60_000); return m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
