/** Give a waiting Fleet car its catalogue car: the car first, then the extras that may fail without undoing it. */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import * as kv from "./kv_store.tsx";
import { executeMaintenanceBootstrap } from "./maintenance_bootstrap_core.ts";
import { canonicalOdometerForVehicle } from "./canonical_vehicle_odometer.ts";
import { runPictureLookupAfterCatalogLink } from "./vehicle_picture_catalog_hook.ts";
import { reportInBackground } from "../_shared/reportServerError.ts";

type Car = Record<string, unknown>;

export async function readFleetCar(fleetId: string): Promise<Car | null> {
  const raw = await kv.get(`vehicle:${fleetId}`);
  return raw && typeof raw === "object" ? raw as Car : null;
}

/** Ready to use. Its Active / Inactive stays as it is: the fleet decides that. */
export async function saveFleetCarMatch(fleetId: string, car: Car, catalogId: string): Promise<void> {
  await kv.set(`vehicle:${fleetId}`, { ...car, vehicle_catalog_id: catalogId, catalogStatus: "matched" });
}

/** Its picture and its service plan. Each is tried by itself and reported when it fails; the match stands either way. */
export async function afterFleetCarMatch(supabase: SupabaseClient, c: Context, fleetId: string, car: Car, catalogId: string): Promise<void> {
  const before = String(car.vehicle_catalog_id ?? "").trim() || null;
  try {
    await runPictureLookupAfterCatalogLink(supabase, fleetId, catalogId, before, "matched");
  } catch (err) {
    reportInBackground(err, { where: "fleet car matched: picture" });
  }
  try {
    const odometer = Number((car as { metrics?: { odometer?: number } }).metrics?.odometer ?? 0) || 0;
    await executeMaintenanceBootstrap({
      supabase, organizationId: String(car.organizationId ?? ""), vehicleId: fleetId, catalogId,
      currentOdo: await canonicalOdometerForVehicle(supabase, fleetId, odometer, c),
    });
  } catch (err) {
    reportInBackground(err, { where: "fleet car matched: service plan" });
  }
}
