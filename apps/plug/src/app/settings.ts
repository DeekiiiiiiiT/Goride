import { useSyncExternalStore } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { Pack, Pin } from './country';

/** What someone chose under Settings. Kept on this phone only. */
export type Theme = 'light' | 'dark' | 'phone';
export type Maps = 'google' | 'waze' | 'apple';
export type Unit = Pack['distanceUnit'];
type Chosen = { theme: Theme; maps: Maps; /** Null follows the country. */ unit: Unit | null };
const KEYS = { theme: 'plug-theme', maps: 'plug-maps', unit: 'plug-unit' } as const;
const one = <T extends string>(key: string, of: readonly T[]): T | null => { try { const v = localStorage.getItem(key); return of.includes(v as T) ? v as T : null; } catch { return null; } };
let chosen: Chosen = { theme: one(KEYS.theme, ['light', 'dark', 'phone'] as const) || 'light', maps: one(KEYS.maps, ['google', 'waze', 'apple'] as const) || 'google', unit: one(KEYS.unit, ['km', 'mi'] as const) };
const heard = new Set<() => void>();
export const getChosen = () => chosen;
export const useChosen = () => useSyncExternalStore((tell) => { heard.add(tell); return () => heard.delete(tell); }, getChosen);
export const onChosen = (tell: () => void) => { heard.add(tell); };
export function choose(next: Partial<Chosen>) {
  chosen = { ...chosen, ...next };
  for (const [key, value] of Object.entries(next)) { try { if (value) localStorage.setItem(KEYS[key as keyof Chosen], value); } catch { /* private mode */ } }
  dress(); heard.forEach((tell) => tell());
}
const PhoneBars = registerPlugin<{ setLook(o: { lightPage: boolean }): Promise<void>; locationAllowed(): Promise<{ on: boolean }> }>('PhoneBars'); // android/.../PhoneBarsPlugin.java
/** Location was allowed before. Never asks. */
export const placeAllowed = async () => (Capacitor.isPluginAvailable('PhoneBars') ? (await PhoneBars.locationAllowed()).on : (await navigator.permissions?.query({ name: 'geolocation' }))?.state === 'granted');
const night = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
/** Light or dark, now and when the phone itself changes. */
export function dress() {
  const dark = chosen.theme === 'dark' || (chosen.theme === 'phone' && Boolean(night?.matches));
  document.documentElement.classList.toggle('dark', dark);
  barsOn(dark);
}
const barsOn = (dark: boolean) => { if (Capacitor.isPluginAvailable('PhoneBars')) void PhoneBars.setLook({ lightPage: !dark }).catch(() => undefined); };
/** A page that's dark even in the light look. Gives back how to undo it. */
export function darkPage() { barsOn(true); return dress; }
night?.addEventListener?.('change', dress);

/** The way there, in the app they chose. Waze only knows driving. */
export function wayTo(to: Pin, { walk = false, from }: { walk?: boolean; from?: Pin | null } = {}): string {
  const at = `${to.lat},${to.lng}`;
  if (chosen.maps === 'apple') return `https://maps.apple.com/?daddr=${at}${from ? `&saddr=${from.lat},${from.lng}` : ''}&dirflg=${walk ? 'w' : 'd'}`;
  if (chosen.maps === 'waze' && !walk && !from) return `https://waze.com/ul?ll=${at}&navigate=yes`;
  return `https://www.google.com/maps/dir/?api=1&destination=${at}${from ? `&origin=${from.lat},${from.lng}` : ''}&travelmode=${walk ? 'walking' : 'driving'}`;
}

/** The odometer is always kept in kilometres. */
const MILE = 1.609344;
export const kmLabel = (km: number, unit: Unit = 'km') => `${Math.round(unit === 'mi' ? km / MILE : km).toLocaleString('en-US')} ${unit}`;
export const fromKm = (km: number, unit: Unit = 'km') => Math.round(unit === 'mi' ? km / MILE : km);
export const toKm = (n: number, unit: Unit = 'km') => Math.round(unit === 'mi' ? n * MILE : n);
