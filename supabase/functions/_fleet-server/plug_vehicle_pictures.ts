/** Roam Plug's cars and the shared picture library: the same look-up Roam Fleet uses, for explorer.user_vehicle.
 *  The database marks the cars to look up (picture_look_at); this runs with the picture worker, every minute. */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { mapVehicleColor } from "../_shared/vehiclePictures/color.ts";
import { buildLook, type CatalogRow } from "../_shared/vehiclePictures/lookKey.ts";
import { createProductionPictureLookupDeps, type PictureLookupDeps, runPictureLookup } from "./vehicle_picture_lookup.ts";

/** New pictures one person can cause in a day, by changing cars. Fleet's limit is for a whole company. */
export const PERSON_DAY_MAX = 3;
const MOST = 50;
const TRY_AGAIN_MS = 24 * 60 * 60 * 1000;

type PlugCar = { id: string; user_id: string; catalog_variant_id: string; color: string };

/** Who caused a picture, for the daily limit only: it can't be read back as a person. */
async function limitName(userId: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`plug-picture:${userId}`)));
  return `plug:${[...bytes.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Looks up every car that is due. Returns how many got a picture, ready or on its way. */
export async function askForPlugPictures(
  supabase: SupabaseClient,
  deps: PictureLookupDeps = createProductionPictureLookupDeps(supabase),
): Promise<number> {
  const cars = () => supabase.schema("explorer").from("user_vehicle");
  const { data, error } = await cars().select("id,user_id,catalog_variant_id,color")
    .lte("picture_look_at", deps.now().toISOString()).is("removed_at", null)
    .not("catalog_variant_id", "is", null).not("color", "is", null)
    .order("picture_look_at").limit(MOST);
  if (error) throw error;
  let found = 0;
  for (const car of (data ?? []) as PlugCar[]) {
    // Only while it's still that car in that colour: a change in between asks again by itself.
    const save = async (patch: Record<string, unknown>) => {
      const { error: saveError } = await cars().update(patch).eq("id", car.id).eq("catalog_variant_id", car.catalog_variant_id).eq("color", car.color);
      if (saveError) throw saveError;
    };
    let got = false;
    try {
      await runPictureLookup({
        ...deps,
        loadSettings: async () => ({ ...(await deps.loadSettings()), vehicle_picture_org_daily_max: PERSON_DAY_MAX }),
        db: {
          ...deps.db,
          setVehiclePictureId: async (_id, pictureId) => { await save({ picture_id: pictureId, picture_look_at: null }); got = true; },
        },
      }, { vehicleId: car.id, organizationId: await limitName(car.user_id), vehicleCatalogId: car.catalog_variant_id, colorStandard: mapVehicleColor(car.color), kickWorker: false });
    } catch (e) {
      console.error("[plug_vehicle_pictures]", e instanceof Error ? e.message : (e as { message?: string })?.message || "failed");
    }
    // No picture to be had today (pictures off, a colour or a car we can't draw yet): look again tomorrow.
    if (got) found += 1;
    else await save({ picture_look_at: new Date(deps.now().getTime() + TRY_AGAIN_MS).toISOString() });
  }
  return found;
}

export type PlugCarWaiting = { make: string; model: string; color: string; cars: number; why: "making" | "failed" | "which_car" | "colour" | "details" };

/** Dominion's list: the car, its colour, how many people have it and what it waits for. Nothing about who. */
export async function plugCarsWaiting(supabase: SupabaseClient, catalogRows: (ids: string[]) => Promise<Map<string, CatalogRow>>): Promise<PlugCarWaiting[]> {
  const { data, error } = await supabase.schema("explorer").rpc("cars_without_picture");
  if (error) throw error;
  const rows = (data ?? []) as { make: string | null; model: string | null; color: string; catalog_id: string | null; status: string | null; cars: number }[];
  const catalogs = await catalogRows(rows.map((r) => r.catalog_id ?? "").filter(Boolean));
  // Two versions of one car can look the same: one line for both.
  const lines = new Map<string, PlugCarWaiting>();
  for (const r of rows) {
    const color = mapVehicleColor(r.color), car = r.catalog_id ? catalogs.get(r.catalog_id) : undefined;
    const why = !r.catalog_id ? "which_car" : r.status === "failed" ? "failed" : !color ? "colour" : !car || "error" in buildLook(car, color) ? "details" : "making";
    const line = { make: r.make ?? "", model: r.model ?? "", color: color ?? r.color, why } as const, key = JSON.stringify(line).toLowerCase();
    lines.set(key, { ...line, cars: Number(r.cars) + (lines.get(key)?.cars ?? 0) });
  }
  return [...lines.values()].sort((a, b) => b.cars - a.cars);
}
