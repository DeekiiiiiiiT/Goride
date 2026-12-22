import { API_ENDPOINTS } from "../../../services/apiConfig";
import { supabase } from "../../../utils/supabase/client";

export type CheckWhy = "pending_station" | "outside_fence" | "no_station" | "gps_unclear" | "plug_pin";

export type GpsDoubt = "mock" | "no_reading" | "moving" | "apart" | "weak" | "single";

export type StationCheckRow = {
  id: string;
  why: CheckWhy;
  place_id: string | null;
  place_name: string | null;
  place_status: string | null;
  place_address: string | null;
  place_parish: string | null;
  lat: number | null;
  lng: number | null;
  spread_m: number | null;
  accuracy_m: number | null;
  first_seen: string;
  last_seen: string;
  fills: number;
  reports: number;
  pins: number;
  hand_review: number;
  nearest_id: string | null;
  nearest_name: string | null;
  nearest_status: string | null;
  nearest_m: number | null;
  nearest_address?: string | null;
  nearest_parish?: string | null;
};

export type StationCheckList = {
  counts: { open: number; oldest: string | null; fills: number; reports: number; stuck?: number; by_why: Partial<Record<CheckWhy, number>> };
  total: number;
  rows: StationCheckRow[];
  page: number;
  pageSize: number;
};

export type NearbyStation = {
  id: string;
  name: string;
  status: string;
  pinState: string | null;
  fenceM: number | null;
  distanceM: number;
  lat: number;
  lng: number;
};

export type StationCheckDetail = {
  check: {
    id: string;
    why: CheckWhy;
    lat: number | null;
    lng: number | null;
    spreadM: number | null;
    accuracyM: number | null;
    gpsDoubt?: GpsDoubt | null;
    firstSeen: string;
    lastSeen: string;
    status: "open" | "closed";
    resolution: string | null;
    resolvedAt: string | null;
    reason: string | null;
  };
  place: { id: string; name: string; status: string; address: string | null; parish_name: string | null; pin_state: string | null; brand_name: string | null; geofence_m: number | null; lat: number | null; lng: number | null } | null;
  nearby: NearbyStation[];
  photos: { url: string; at: string }[];
  waiting: { fills: number; reports: number; pins: number; handReview: number };
  verifyMissing: string[] | null;
  brands: { id: string; name: string }[];
  canCheck: boolean;
};

export type ResolveResult = { ok: true; resolution: string; placeId: string | null; fills: number; reports: number };

const OFFLINE = "You're offline. Nothing was changed.";

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error(OFFLINE);
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  let response: Response;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 30_000);
  try {
    response = await fetch(`${API_ENDPOINTS.explorer}${path}`, {
      ...init,
      signal: stop.signal,
      headers: {
        Authorization: token ? `Bearer ${token}` : "",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
      },
    });
  } catch {
    throw new Error(stop.signal.aborted ? "No answer from the server. Check the list before trying again." : OFFLINE);
  } finally {
    clearTimeout(timer);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Couldn't load station checks");
  return body as T;
}

export function fetchStationChecks(params: { why: CheckWhy | ""; sort: "most_waiting" | "oldest"; page: number }) {
  const q = new URLSearchParams();
  if (params.why) q.set("why", params.why);
  if (params.sort === "oldest") q.set("sort", "oldest");
  if (params.page > 1) q.set("page", String(params.page));
  const s = q.toString();
  return call<StationCheckList>(`/admin/station-checks${s ? `?${s}` : ""}`);
}

export function fetchStationCheck(id: string) {
  return call<StationCheckDetail>(`/admin/station-checks/${encodeURIComponent(id)}`);
}

export type FoundStation = { id: string; name: string; status: string; address: string | null; parish: string | null };

/** Stations by name: for a check with no GPS spot (so no nearby list). */
export function searchStations(q: string) {
  return call<{ stations: FoundStation[] }>(`/admin/station-checks/stations?q=${encodeURIComponent(q)}`);
}

/** "Try again" for fills that failed to go back to their company 8 times. */
export function retryReleases() {
  return call<{ ok: true; retried: number }>("/admin/station-checks/retry-releases", { method: "POST" });
}

export type ResolveAction =
  | { kind: "link"; placeId: string; addAlias: boolean; widenFence: boolean; movePin: boolean; reason: string }
  | { kind: "verify"; reason: string }
  /** lat/lng: where staff put the pin; left out = the fill's own spot. */
  | { kind: "add"; name: string; brandId: string; lat?: number; lng?: number; reason: string }
  | { kind: "not-a-station"; reason: string };

export function resolveStationCheck(id: string, action: ResolveAction) {
  const { kind, ...body } = action;
  return call<ResolveResult>(`/admin/station-checks/${encodeURIComponent(id)}/${kind}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}
