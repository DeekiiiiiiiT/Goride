/**
 * The Driver app as installed on Android, with a pretend trip recorder and GPS. What the recorder "saved while
 * the screen was locked" is put in by the check; it stays over a reload, as the real file does.
 */
import type { Page } from '@playwright/test';
import { androidPhone, type Phone } from '../../phone-signin/androidApp';

export type Point = { lat: number; lon: number; timestamp: number; accuracy: number };
type State = {
  trip: string | null;
  points: Point[];
  recording: boolean;
  /** The location permission. */
  allowed: boolean;
  locationOn: boolean;
  /** Where the phone is now; null = it can't say. */
  here: { lat: number; lon: number } | null;
  /** How long the phone takes to find itself. */
  slowMs?: number;
};

export const START = { lat: 18.0, lon: -76.8 };
/** 10 seconds of driving, straight north: 100 m (36 km/h). */
const STEP = 0.1 / 111.195;

/** A point every 10 seconds from `minutesAgo`, leaving out the minutes in `hole`. */
export function drive(minutesAgo: number, o: { hole?: [number, number]; until?: number } = {}): Point[] {
  const from = Date.now() - minutesAgo * 60_000;
  const out: Point[] = [];
  for (let i = 0; i <= (o.until ?? minutesAgo) * 6; i++) {
    const minute = i / 6;
    if (o.hole && minute > o.hole[0] && minute < o.hole[1]) continue;
    out.push({ lat: START.lat + i * STEP, lon: START.lon, timestamp: from + i * 10_000, accuracy: 8 });
  }
  return out;
}

export class TripPhone {
  constructor(readonly page: Page, readonly phone: Phone) {}
  state = (): Promise<State> => this.page.evaluate(() => (window as any).__trip());
  set = (patch: Partial<State>) => this.page.evaluate((p) => (window as any).__setTrip(p), patch);
  calls = (method: string) => this.phone.calls('TripRecorder', method);

  /**
   * The driver has been away for `minutes` (locked, or in Maps) and the recorder kept these points; then the
   * phone closed the app and the driver opens it again.
   */
  async cameBackAfter(minutes: number, points: Point[], here: State['here'] = points[points.length - 1] ?? null) {
    await this.page.waitForTimeout(1_500);
    await this.set({ points, here });
    await this.page.addInitScript(
      ({ startedAt, once }) => {
        const raw = localStorage.getItem('current_trip_session');
        if (!raw || localStorage.getItem('__aged') === once) return;
        localStorage.setItem('__aged', once);
        localStorage.setItem('current_trip_session', JSON.stringify({ ...JSON.parse(raw), startTime: startedAt, route: [], startCoords: null }));
      },
      { startedAt: Date.now() - minutes * 60_000, once: String(Date.now()) },
    );
    await this.page.reload();
  }
}

/** Call before the first page.goto. */
export async function tripPhone(page: Page): Promise<TripPhone> {
  await page.addInitScript((start) => {
    const w = window as any;
    const read = () =>
      JSON.parse(localStorage.getItem('__trip') ?? 'null') ??
      { trip: null, points: [], recording: false, allowed: true, locationOn: true, here: start };
    const write = (s: unknown) => localStorage.setItem('__trip', JSON.stringify(s));
    w.__trip = read;
    w.__setTrip = (p: object) => write({ ...read(), ...p });
    const permission = () => ({ location: read().allowed ? 'granted' : 'denied', coarseLocation: read().allowed ? 'granted' : 'denied' });
    w.__answer = (plugin: string, method: string, o: any) => {
      const s = read();
      if (plugin === 'TripRecorder') {
        if (method === 'start') {
          if (!s.allowed) return { error: { message: 'No location permission', code: 'NO_PERMISSION' } };
          const first = s.trip !== o.tripId;
          write({
            ...s,
            trip: o.tripId,
            recording: true,
            points: first ? (s.here ? [{ ...s.here, timestamp: Date.now(), accuracy: 8 }] : []) : s.points,
          });
          return { data: {} };
        }
        if (method === 'getPoints') {
          const points = s.trip === o.tripId ? s.points : [];
          return { data: { points: points.slice(o.after), next: points.length, recording: s.recording, locationOn: s.locationOn, allowed: s.allowed } };
        }
        if (method === 'discard' && (!o.tripId || o.tripId === s.trip)) write({ ...s, trip: null, points: [], recording: false });
        return { data: {} };
      }
      if (plugin === 'Geolocation') {
        if (/Permissions$/.test(method)) return s.locationOn ? { data: permission() } : { error: { message: 'Location is off', code: 'OS-PLUG-GLOC-0007' } };
        if (method === 'getCurrentPosition') {
          if (!s.allowed || !s.locationOn || !s.here) return { error: { message: 'No location', code: 'OS-PLUG-GLOC-0002' } };
          return { ms: s.slowMs, data: { timestamp: Date.now(), coords: { latitude: s.here.lat, longitude: s.here.lon, accuracy: 8 } } };
        }
      }
      return undefined;
    };
  }, START);
  return new TripPhone(page, await androidPhone(page, { trips: true }));
}
