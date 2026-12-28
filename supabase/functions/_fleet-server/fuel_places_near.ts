/** Fuel stations around a spot, nearest first, and the station records behind them. */
import * as kv from "./kv_store.tsx";
import type { NearbyPlace } from "./fuel_station_check.ts";
import { getServiceClient } from "./service_client.ts";

type Rec = Record<string, unknown>;

export async function nearbyFuelPlaces(lat: number, lng: number, radiusM: number, statuses: string[]): Promise<NearbyPlace[]> {
  const { data, error } = await getServiceClient().schema("places").rpc("nearby", {
    p_lat: lat,
    p_lng: lng,
    p_radius_m: radiusM,
    p_match_profile: "fuel",
    p_statuses: statuses,
  });
  if (error) throw new Error(`nearby stations: ${error.message}`);
  return ((data || []) as Rec[]).map((r) => ({
    id: String(r.id),
    name: String(r.name || ""),
    status: String(r.status || ""),
    pin_state: String(r.pin_state || ""),
    effective_geofence_m: Number(r.effective_geofence_m) || 150,
    distance_m: Number(r.distance_m) || 0,
  }));
}

export const getStation = async (id: string) => (await kv.get(`station:${id}`)) as Rec | null;
