/**
 * Roam Tracking, "Where is it now" (docs/roam-tracking-where-is-it-now-plan.md).
 * The server answer (fleet-fuel GET /telematics/now) and the plain words the screens show for it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../services/api';

export type TrackerState = 'online' | 'last_seen' | 'offline' | 'not_reporting';

export type VehicleNow = {
  vehicleId: string;
  trackerId: string;
  state: TrackerState;
  lastFixAt: string | null;
  lat: number | null;
  lng: number | null;
  speedKmh: number | null;
  engineOn: boolean | null;
  heading: number | null;
};

export type TrackingNowAnswer = { vehicles: VehicleNow[]; checkedAt: string };

const TZ = 'America/Jamaica';

/** "1:42 PM" */
export function clockLabel(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
}

/** "Fri 4 Dec" */
export function dayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ });
}

/** "Fri 4 Dec, 6:10 PM" */
export function dayClockLabel(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${dayLabel(iso)}, ${clockLabel(iso)}`;
}

function minutesAgo(iso: string, nowMs: number): number {
  return Math.max(0, Math.round((nowMs - Date.parse(iso)) / 60_000));
}

/** "25 min ago", "3 h ago" */
export function agoLabel(iso: string, nowMs: number): string {
  const min = minutesAgo(iso, nowMs);
  if (min < 60) return `${min} min ago`;
  return `${Math.floor(min / 60)} h ago`;
}

/** The chip on the card and the overlay. */
export function chipLabel(now: VehicleNow | null, nowMs: number): string {
  if (!now) return 'No tracker';
  if (now.state === 'online') return 'Online';
  if (now.state === 'not_reporting' || !now.lastFixAt) return 'Not reporting yet';
  if (now.state === 'last_seen') return `Last seen ${agoLabel(now.lastFixAt, nowMs)}`;
  return `Offline since ${dayLabel(now.lastFixAt)}`;
}

/** The shorter chip in the vehicles list. */
export function listChipLabel(now: VehicleNow, nowMs: number): string {
  if (now.state === 'online') return 'Online';
  if (now.state === 'not_reporting' || !now.lastFixAt) return 'Not reporting yet';
  if (now.state === 'last_seen') return agoLabel(now.lastFixAt, nowMs);
  const days = Math.max(1, Math.floor((nowMs - Date.parse(now.lastFixAt)) / 86_400_000));
  return `Offline ${days} day${days === 1 ? '' : 's'}`;
}

export function engineLabel(engineOn: boolean | null): string {
  if (engineOn == null) return '—';
  return engineOn ? 'On' : 'Off';
}

export function speedLabel(kmh: number | null): string {
  return kmh == null ? '—' : `${kmh} km/h`;
}

/** Last report: the clock when it is today-ish (Online / Last seen), the day and clock when Offline. */
export function lastReportLabel(now: VehicleNow): string {
  if (!now.lastFixAt) return '—';
  return now.state === 'offline' ? dayClockLabel(now.lastFixAt) : clockLabel(now.lastFixAt);
}

/** Every tracked vehicle of this company, read once per page (the server keeps it 30 s). */
export function useTrackingNow(enabled = true) {
  const [answer, setAnswer] = useState<TrackingNowAnswer | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!enabled) return;
    const mine = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const next = await api.getTelematicsNow();
      if (mine === seq.current) setAnswer(next);
    } catch (e) {
      if (mine === seq.current) setError(e instanceof Error ? e.message : 'The tracking server isn’t answering right now.');
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    void load();
  }, [load]);

  return { answer, loading, error, reload: load };
}
