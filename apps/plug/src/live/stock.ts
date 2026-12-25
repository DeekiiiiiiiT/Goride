import { useCallback, useEffect, useState } from 'react';
import { plugSend, publicGet } from '../api';
import { supabasePlugApp } from '../authClient';
import { vehicleId } from '../shell/facts';
import type { ShopPhoto } from './photo';
import { farLabel, inBox, metresTo, money as inMoney, telLink as ring, whatsappLink as chat, type Pin } from '../app/country';
import { currentPack } from '../app/store';

/** Stock from Roam Plug Partners. Plan: docs/plans/plug-store-stock.md. */
export type Hours = Record<string, [string, string] | null>;
export type Shop = { place: string; name: string; business?: string | null; address: string | null; parish: string | null; lat: number; lng: number; phone: string | null; whatsapp: string | null; hours: Hours | null; days: number | null; /** The shop front, once Roam checked it. */ photo?: ShopPhoto | null };
export type StockRow = { id: string; partId: string | null; name: string; brand: string | null; number: string | null; condition: 'new' | 'used' | 'rebuilt'; type: 'genuine' | 'aftermarket' | null; price: number | null; fits: true | null; /** The small picture of the shop's own part. */ photo?: string | null; shop: Shop };
export type Car = { variant: string | null; year: number | null; label: string };
export type { Pin };

export const money = (price: number | null) => (price == null ? 'Ask for the price' : inMoney(price, currentPack()));
export const conditionLabel = (row: Pick<StockRow, 'condition'>) => ({ new: 'New', used: 'Used', rebuilt: 'Rebuilt' })[row.condition];
export const typeLabel = (row: Pick<StockRow, 'type'>) => (row.type === 'genuine' ? 'Genuine' : row.type === 'aftermarket' ? 'Aftermarket' : null);
export const makerLine = (row: Pick<StockRow, 'brand' | 'number'>) => [row.brand || (row.number ? null : 'No brand'), row.number].filter(Boolean).join(' · ');

/** Where the phone is, for sorting on the phone only. It is never sent. Too vague, or not in the country being looked at, counts as not known. */
export function myPin(): Pin | null {
  const lat = Number(sessionStorage.getItem('plug-lat') ?? NaN);
  const lng = Number(sessionStorage.getItem('plug-lng') ?? NaN);
  const accuracy = Number(sessionStorage.getItem('plug-accuracy') ?? 0);
  if (!(accuracy > 0) || accuracy === 999 || accuracy > 5000) return null;
  const pack = currentPack();
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (!pack || inBox({ lat, lng }, pack)) ? { lat, lng } : null;
}

export const kmTo = (from: Pin, to: Pin) => metresTo(from, to) / 1000;
/** "1.2 km", or the parish when we don't know where the phone is. */
export function whereLabel(shop: Pick<Shop, 'lat' | 'lng' | 'parish'>, pin: Pin | null): string {
  if (!pin) return shop.parish || '';
  return farLabel(metresTo(pin, shop), currentPack()?.distanceUnit);
}
/** Nearest first when we know where the phone is. Otherwise as the server sent them: cheapest first, no price last. */
export const nearestFirst = (rows: StockRow[], pin: Pin | null) => (pin ? [...rows].sort((a, b) => kmTo(pin, a.shop) - kmTo(pin, b.shop)) : rows);

/** After 14 days without a sale, a delivery or a count, the shop may be out. */
export function changedLabel(days: number | null): string {
  if (days == null || days > 14) return 'Call first';
  return days <= 0 ? 'Updated today' : days === 1 ? 'Updated yesterday' : `Updated ${days} days ago`;
}

export const telLink = (phone: string | null) => ring(phone, currentPack());
export const whatsappLink = (number: string | null) => chat(number, currentPack());
/** Letters and numbers that count towards the 3 a search needs. */
export const enough = (q: string) => q.replace(/[\s\-./]/g, '').length >= 3;

export function partIcon(name: string): string {
  const n = name.toLowerCase();
  if (/brake|disc|rotor|clutch/.test(n)) return 'album';
  if (/filter/.test(n)) return 'filter_alt';
  if (/batter/.test(n)) return 'battery_charging_full';
  if (/spark|plug|coil|alternator|starter|fuse/.test(n)) return 'bolt';
  if (/oil|fluid|coolant|grease/.test(n)) return 'water_drop';
  if (/bulb|light|lamp/.test(n)) return 'lightbulb';
  if (/tyre|tire|wheel|rim/.test(n)) return 'tire_repair';
  return 'settings';
}

/** The car that's open, with its year. A signed-out person may have picked one too. */
export async function openCar(): Promise<Car | null> {
  const fallback = (): Car | null => {
    const variant = sessionStorage.getItem('plug-catalog');
    const year = Number(sessionStorage.getItem('plug-year')) || null;
    return variant ? { variant, year, label: [year, sessionStorage.getItem('plug-make'), sessionStorage.getItem('plug-model')].filter(Boolean).join(' ') || 'Your car' } : null;
  };
  const { data } = await supabasePlugApp.auth.getSession();
  if (!data.session) return fallback();
  try {
    type Row = { id: string; nickname?: string | null; year?: number | null; make?: string | null; model?: string | null; catalog_variant_id?: string | null };
    const body = await Promise.race([plugSend<{ vehicles?: Row[] }>('/garage', 'GET'), new Promise<never>((_, no) => window.setTimeout(() => no(new Error('slow')), 6000))]);
    const cars = body.vehicles || [];
    const car = cars.find((row) => row.id === vehicleId()) || cars[0];
    return car ? { variant: car.catalog_variant_id || null, year: Number(car.year) || null, label: car.nickname || [car.year, car.make, car.model].filter(Boolean).join(' ') || 'Your car' } : null;
  } catch {
    return fallback();
  }
}
/** undefined while we look. */
export function useCar(): Car | null | undefined {
  const [car, setCar] = useState<Car | null>();
  useEffect(() => {
    let on = true;
    const look = () => { void openCar().then((next) => { if (on) setCar(next); }); };
    look();
    window.addEventListener('plug-refresh', look);
    return () => { on = false; window.removeEventListener('plug-refresh', look); };
  }, []);
  return car;
}
export const carQuery = (car: Car | null | undefined) => (car?.variant ? `variant=${encodeURIComponent(car.variant)}${car.year ? `&year=${car.year}` : ''}` : '');

export function usePin(): Pin | null {
  const [pin, setPin] = useState(myPin);
  useEffect(() => {
    const look = () => setPin(myPin());
    window.addEventListener('plug-located', look);
    look();
    return () => window.removeEventListener('plug-located', look);
  }, []);
  return pin;
}

export type Asked<T> = { data: T | null; error: string | null; status: number; again: () => void };
/** Asks the server, and again when the phone is back online or the app is opened again. Old stock is never kept after a failure. */
/** Our words: the first of the server's two limits only says "rate_limited". */
export const TOO_FAST = 'Wait a minute, then try again';
export function useAsk<T>(path: string | null): Asked<T> {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: string | null; status: number }>({ path: null, data: null, error: null, status: 0 });
  const [turn, setTurn] = useState(0);
  const again = useCallback(() => setTurn((n) => n + 1), []);
  useEffect(() => {
    if (!path) return;
    let on = true;
    let at = Date.now();
    publicGet<T>(path)
      .then((data) => { if (on) setState({ path, data, error: null, status: 200 }); })
      .catch((err: Error & { status?: number }) => { if (on) setState({ path, data: null, error: err.status === 429 ? TOO_FAST : err.status === 400 ? err.message : "Couldn't load shops", status: err.status || 0 }); });
    const back = () => { if (document.visibilityState === 'visible' && Date.now() - at > 30_000) { at = Date.now(); again(); } };
    window.addEventListener('online', again);
    document.addEventListener('visibilitychange', back);
    return () => { on = false; window.removeEventListener('online', again); document.removeEventListener('visibilitychange', back); };
  }, [path, turn, again]);
  const mine = state.path === path;
  return { data: mine ? state.data : null, error: mine ? state.error : null, status: mine ? state.status : 0, again: useCallback(() => { setState((s) => ({ ...s, path: null })); again(); }, [again]) };
}
