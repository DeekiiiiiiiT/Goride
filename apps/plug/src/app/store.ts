import { useEffect, useState, useSyncExternalStore } from 'react';
import { publicGet } from '../api';
import { clockCountry, inBox, type Country, type Pack, type Pin } from './country';
import { getChosen, onChosen, placeAllowed } from './settings';

/** Where the person is and which country they look at. Kept on the phone only. There is never a made-up location: no phone location and no town chosen means we don't know. */
export type Town = Pin & { id: string; name: string; area: string | null };
export type FixState = 'idle' | 'asking' | 'on' | 'off';
type State = {
  driving: boolean;
  fix: (Pin & { accuracy: number }) | null;
  fixState: FixState;
  town: Town | null;
  countries: Country[] | null;
  countriesFailed: boolean;
  code: string | null;
  pack: Pack | null;
  packFailed: boolean;
  /** The phone is in a country that isn't live, and this is what its clock calls it. */
  away: { code: string | null; name: string | null } | null;
  /** Another live country than the one chosen: we ask once before changing. */
  moved: Country | null;
};
export function read<T>(key: string): T | null { try { return JSON.parse(localStorage.getItem(key) || 'null') as T | null; } catch { return null; } }
export function keep(key: string, value: unknown): boolean { try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } }

const K = { mode: 'plug-driving', town: 'plug-town', code: 'plug-country', list: 'plug-countries', pack: (code: string) => `plug-pack-${code}`, asked: 'plug-country-asked', /** Chosen while in a country that isn't live: they're only looking around. */ look: 'plug-country-look' };
const code0 = read<string>(K.code);
/** The country's pack, in the distance they chose. */
const mine = <T extends Pack | null>(pack: T): T => { const { unit } = getChosen(); return pack && unit && unit !== pack.distanceUnit ? { ...pack, distanceUnit: unit } : pack; };
let state: State = {
  driving: read<boolean>(K.mode) === true, fix: null, fixState: 'idle', town: read<Town>(K.town), countries: read<Country[]>(K.list), countriesFailed: false,
  code: code0, pack: mine(code0 ? read<Pack>(K.pack(code0)) : null), packFailed: false, away: null, moved: null,
};
const heard = new Set<() => void>();
function set(next: Partial<State>) { state = { ...state, ...next }; heard.forEach((tell) => tell()); }
export const getRoad = () => state;
export const useRoad = () => useSyncExternalStore((tell) => { heard.add(tell); return () => heard.delete(tell); }, getRoad);
onChosen(() => { if (state.pack && getChosen().unit) set({ pack: mine(state.pack) }); });
/** For the few places that write money or phone numbers outside a screen. */
export const currentPack = () => state.pack;
/** Only for tests. */
export const setPack = (pack: Pack | null) => set({ pack, code: pack?.code ?? null });

/** Whether they've ever said if they're a driver or a pedestrian. */
export const saidHow = () => read<boolean>(K.mode) !== null;
export function setDriving(driving: boolean) { keep(K.mode, driving); set({ driving }); }
/** The point to look from: the phone, unless a town was picked. A phone in another country is no place to look from. */
export const centreOf = (s: Pick<State, 'town' | 'fix' | 'pack'>): Pin | null => s.town || (s.fix && (!s.pack || inBox(s.fix, s.pack)) ? s.fix : null);
export function setTown(town: Town | null) { keep(K.town, town); set({ town }); }

export function chooseCountry(code: string) {
  if (code !== state.code) setTown(null);
  const { fix, countries } = state;
  keep(K.code, code); keep(K.asked, null); keep(K.look, fix && countries && !countries.some((c) => inBox(fix, c)) ? code : null);
  set({ code, pack: mine(read<Pack>(K.pack(code))), away: null, moved: null });
  void loadPack(code);
}
async function loadPack(code: string) {
  try {
    const { country } = await publicGet<{ country: Pack }>(`/countries/${code}`);
    keep(K.pack(code), country);
    if (state.code === code) set({ pack: mine(country), packFailed: false });
  } catch { if (state.code === code) set({ packFailed: !state.pack }); }
}
/** Which country, once we know the live ones and whether the phone says where it is. */
function settle() {
  const { countries, fix, fixState, code } = state;
  if (!countries || fixState === 'asking') return;
  if (fix) {
    const at = countries.find((c) => inBox(fix, c));
    if (at) {
      keep(K.look, null);
      if (!code) return chooseCountry(at.code);
      set({ away: null, moved: at.code !== code && read<string>(K.asked) !== at.code ? at : null });
    } else if (code && read<string>(K.look) === code) {
      set({ away: null, moved: null });
    } else {
      // The clock can still say home: a country that is live is not the one they're in.
      const guess = clockCountry();
      set({ away: guess && !countries.some((c) => c.code === guess.code) ? guess : { code: null, name: null } });
    }
    return;
  }
  if (!code) {
    const guess = clockCountry();
    if (guess && countries.some((c) => c.code === guess.code)) chooseCountry(guess.code);
  }
}
export function stayHere() { if (state.moved) keep(K.asked, state.moved.code); set({ moved: null }); }

let loading: Promise<void> | null = null;
export function loadCountries(): Promise<void> {
  loading ??= publicGet<{ countries: Country[] }>('/countries')
    .then(({ countries }) => { keep(K.list, countries); set({ countries, countriesFailed: false }); settle(); })
    .catch(() => set({ countriesFailed: !state.countries }))
    .finally(() => { loading = null; });
  return loading;
}
let begun = false;
export function begin() {
  if (begun) return;
  begun = true;
  settle();
  void loadCountries();
  if (state.code) void loadPack(state.code);
  // Already allowed: any page can say how far things are. It never asks by itself.
  void placeAllowed().then((on) => { if (on && state.fixState === 'idle') void locate(); }).catch(() => undefined);
  window.addEventListener('online', () => { void loadCountries(); if (state.code) void loadPack(state.code); });
}

/** Asks the phone where it is. The older pages read the same answer from the session. */
export function locate(/** Not a spot from half a minute ago: they may have walked. */ now = false): Promise<boolean> {
  if (!navigator.geolocation) { set({ fixState: 'off' }); settle(); return Promise.resolve(false); }
  if (state.fixState !== 'on') set({ fixState: 'asking' });
  return new Promise((done) => navigator.geolocation.getCurrentPosition((pos) => {
    const { latitude: lat, longitude: lng, accuracy } = pos.coords;
    sessionStorage.setItem('plug-lat', String(lat)); sessionStorage.setItem('plug-lng', String(lng)); sessionStorage.setItem('plug-accuracy', String(accuracy));
    set({ fix: { lat, lng, accuracy }, fixState: 'on' });
    window.dispatchEvent(new Event('plug-located'));
    settle(); done(true);
  }, () => {
    if (!state.fix) { sessionStorage.setItem('plug-accuracy', '999'); set({ fixState: 'off' }); window.dispatchEvent(new Event('plug-located')); } else set({ fixState: 'on' });
    settle(); done(false);
  }, { enableHighAccuracy: true, timeout: 12_000, maximumAge: now ? 0 : 30_000 }));
}

const packs = new Map<string, Promise<Pack | null>>();
/** The pack of a place's own country, which may not be the one being looked at. */
export function usePackOf(code: string | null | undefined): Pack | null {
  const here = useRoad().pack;
  const [other, setOther] = useState<Pack | null>(null);
  const same = !code || code === here?.code;
  useEffect(() => {
    if (same || !code) return undefined;
    let on = true;
    if (!packs.has(code)) packs.set(code, publicGet<{ country: Pack }>(`/countries/${code}`).then((b) => b.country).catch(() => { packs.delete(code); return null; }));
    void packs.get(code)!.then((p) => { if (on) setOther(p); });
    return () => { on = false; };
  }, [code, same]);
  return same ? here : other?.code === code ? mine(other) : null;
}
