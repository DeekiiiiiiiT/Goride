import { useQuery } from "@tanstack/react-query";
import { API_ENDPOINTS } from "../../../services/apiConfig";
import { supabase } from "../../../utils/supabase/client";

export type State = "unknown" | "to_check" | "ready" | "published" | "taken_down";
export type Way = "ab" | "ba";
export type Town = { id: string; name: string; area: string | null; lat: number; lng: number };
export type Taxi = { slug: string; name: string; short_name: string; icon: string };
export type Ready = Record<"map" | "money" | "clock" | "phone" | "areas" | "emergency" | "towns" | "places" | "papers", boolean>;
export type Country = {
  code: string; name: string; status: "building" | "live" | "off"; min_lat: number | null; max_lat: number | null; min_lng: number | null; max_lng: number | null; has_land_border: boolean; currency: string | null; money_sign: string | null; fuel_low: number | null; fuel_high: number | null;
  time_zone: string | null; week_starts_on: number; distance_unit: "km" | "mi"; area_name: string | null; area_name_plural: string | null; areas: string[]; dial_code: string | null; phone_example: string | null; emergency: { kind: string; number: string }[];
  papers: string[]; updated_at: string; ready: Ready; places: number; routes: number; waiting: number; transport: Taxi[];
};
export type Home = { total: number; published: number; to_check: number; ready: number; no_stand: number; no_fare: number; towns: { id: string; name: string; total: number; published: number }[]; fares: number; suggestions: number; reports: number };
export type ListRow = { route: string; way: Way; type: string; from: string; to: string; via: string | null; fare: number | null; state: State; waiting: boolean };
export type Stand = { id: string; name: string; type: string; lat: number; lng: number; on_map: boolean; address?: string | null; metres?: number | null };
export type WayInfo = { state: State; live_fare: number | null; checked_on: string | null; fare_next: number | null; fare_from: string | null; fare_checked: boolean; missing: ("kind" | "stand" | "fare")[]; stands: Stand[]; /** Taxis pick people up anywhere in the community: no stand. */ anywhere?: boolean; /** The Transport Authority's fare today, used or not. */ official?: { fare: number; from: string } | null; stand_fare?: { fare: number; at: string } | null };
export type Change = { id: number; way: Way | null; what: string; was: string | null; now: string | null; reason: string | null; by: string | null; at: string };
export type Route = { id: string; country: string; type: string; type_sure: boolean; via: string | null; seen: string; a: Town; b: Town; ways: Record<Way, WayInfo>; history: Change[] };
export type FareAsk = { route: string; way: Way; type: string; from: string; to: string; via: string | null; ours: number | null; paid: number; low: number; high: number; people: number; far_off: boolean; first_at: string; last_at: string; seen: string };
export type PlaceAsk = { /** Off Roam Plug until somebody decides. */ hidden?: boolean; place: string; name: string; type: string; area: string | null; phone: string | null; people: number; last_at: string; said: { what: string; grade: string | null; price: number | null; note: string | null; at: string }[] };
export type Idea = { ids: string[]; people: number; from: string; to: string; types: string[]; fares: number[]; notes: string[]; first_at: string };

export class RoadError extends Error {
  constructor(message: string, readonly status: number, readonly body: Record<string, unknown> = {}) { super(message); }
}
export async function getToken() { return (await supabase.auth.getSession()).data.session?.access_token ?? null; }
export const desk = { apiBase: API_ENDPOINTS.explorer, getToken };

export async function road<T = { ok: true }>(path: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_ENDPOINTS.explorer}/admin${path}`, { method, headers: { Authorization: `Bearer ${await getToken()}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new RoadError("No signal. Nothing was changed", 0); }
  const answer = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new RoadError(typeof answer.error === "string" ? answer.error : "That didn't work. Try again", response.status, answer);
  return answer as T;
}
export const useRoadQuery = <T,>(path: string | null) => useQuery({ queryKey: ["road", path], enabled: path !== null, queryFn: () => road<T>(path!), networkMode: "always", retry: 1, staleTime: 10_000 });
export const useCountries = () => { const query = useRoadQuery<{ countries: Country[] }>("/countries"); return { ...query, countries: query.data?.countries }; };
/** The words for an error anyone can read. */
export const words = (err: unknown) => (err instanceof Error && err.message ? err.message : "That didn't work. Try again");
