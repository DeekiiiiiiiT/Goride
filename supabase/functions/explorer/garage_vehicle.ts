import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export type OwnVehicle = { id: string; catalog_variant_id: string | null };

export const NOT_YOURS = { error: "That vehicle is not in your garage" };

/** A vehicle the person has now. Someone else's, or one they removed, is null. */
export async function ownVehicle(sb: SupabaseClient, userId: string, vehicleId: unknown): Promise<OwnVehicle | null> {
  if (typeof vehicleId !== "string" || !vehicleId) return null;
  const { data, error } = await sb.schema("explorer").from("user_vehicle").select("id, catalog_variant_id")
    .eq("id", vehicleId).eq("user_id", userId).is("removed_at", null).maybeSingle();
  if (error) throw error;
  return data as OwnVehicle | null;
}

/** Takes a vehicle out of the garage. Its reminders stop and its plate, chassis and engine number are wiped, all in one step; its fuel, odometer and service history stays. */
export async function removeVehicle(sb: SupabaseClient, userId: string, vehicleId: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(vehicleId)) return false;
  const { data, error } = await sb.schema("explorer").rpc("remove_vehicle", { p_user: userId, p_id: vehicleId });
  if (error) throw error;
  return data === true;
}

/**
 * The export keeps `user_vehicle` to what is in the garage: the app falls back to that list for
 * "1 active". Removed ones get their own key, so their logs can still be matched to a vehicle.
 */
export function splitVehicles<T extends { removed_at?: string | null }>(rows: T[]): { user_vehicle: T[]; removed_vehicle: T[] } {
  return {
    user_vehicle: rows.filter((row) => !row.removed_at),
    removed_vehicle: rows.filter((row) => row.removed_at),
  };
}
