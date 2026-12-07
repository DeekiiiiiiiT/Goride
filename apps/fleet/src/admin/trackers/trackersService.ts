/** Roam Fleet Admin → Trackers: calls to fleet-core /fleet-admin/trackers. */
import { API_ENDPOINTS } from '../../services/apiConfig';
import { withProductLineHeaders } from '../../config/productLine';
import { supabaseAnonFunctionHeaders } from '@roam/api-client';

export type TrackerKind = 'hardware' | 'phone';
export type TrackerRowState = 'online' | 'last_seen' | 'offline' | 'never' | 'not_connected' | 'cant_reach';

export type TrackerRow = {
  trackerId: string;
  name: string | null;
  kind: TrackerKind;
  vehicleId: string | null;
  orgId: string | null;
  company: string | null;
  plate: string | null;
  car: string | null;
  state: TrackerRowState;
  lastReportAt: string | null;
};

export type TrackerCounts = { online: number; lastSeen: number; offline: number; notOnCar: number };
export type TrackersRead = {
  rows: TrackerRow[];
  counts: TrackerCounts;
  trackingServerUp: boolean;
  /** The tracking login isn't saved on the server yet (not the same as the tracking server being down). */
  trackingNotSetUp?: boolean;
  /** False for roles that may only look (platform_analyst). */
  canEdit?: boolean;
};
export type TrackerCompany = { id: string; name: string };
export type FreeVehicle = { vehicleId: string; plate: string | null; make: string | null; model: string | null; year: number | null };

const BASE = () => `${API_ENDPOINTS.admin}/fleet-admin/trackers`;

function headers(token: string, json = false): Record<string, string> {
  return withProductLineHeaders(
    supabaseAnonFunctionHeaders({
      Authorization: `Bearer ${token}`,
      ...(json ? { 'Content-Type': 'application/json' } : {}),
    }),
  );
}

async function call<T>(token: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE()}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: headers(token, body !== undefined),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  return data as T;
}

export const fetchTrackers = (token: string) => call<TrackersRead>(token, '');
export const fetchTrackerCompanies = async (token: string) =>
  (await call<{ companies: TrackerCompany[] }>(token, '/companies')).companies ?? [];
export const fetchFreeVehicles = async (token: string, orgId: string) =>
  (await call<{ vehicles: FreeVehicle[] }>(token, `/free-vehicles?org=${encodeURIComponent(orgId)}`)).vehicles ?? [];
export const addTracker = (
  token: string,
  body: { trackerId: string; name: string; kind: TrackerKind; vehicleId: string | null },
) => call<{ ok: true }>(token, '', body);
export const moveTracker = (token: string, trackerId: string, vehicleId: string) =>
  call<{ ok: true }>(token, `/${encodeURIComponent(trackerId)}/move`, { vehicleId });
export const takeOffTracker = (token: string, trackerId: string) =>
  call<{ ok: true }>(token, `/${encodeURIComponent(trackerId)}/take-off`, {});
export const connectTracker = (token: string, trackerId: string, kind: TrackerKind) =>
  call<{ ok: true }>(token, `/${encodeURIComponent(trackerId)}/connect`, { kind });

/** "2 min ago", "3 h ago", else "Thu 3 Dec · 8:40 AM" (Jamaica time). */
export function lastReportLabel(iso: string | null, nowMs = Date.now()): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '—';
  const min = Math.max(0, Math.round((nowMs - t) / 60_000));
  if (min < 1) return 'Just now';
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.round(min / 60)} h ago`;
  const d = new Date(t);
  const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'America/Jamaica' });
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Jamaica' });
  return `${day.replace(',', '')} · ${time}`;
}
