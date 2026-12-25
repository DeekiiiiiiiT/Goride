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

/** Takes a vehicle out of the garage. Its reminders stop; its fuel, odometer and service history stays. */
export async function removeVehicle(sb: SupabaseClient, userId: string, vehicleId: string): Promise<boolean> {
  if (!(await ownVehicle(sb, userId, vehicleId))) return false;
  // Reminders first: if either step fails, the vehicle is still there and Remove can be pressed again.
  const { error: reminderError } = await sb.schema("explorer").from("reminder").delete().eq("vehicle_id", vehicleId).eq("user_id", userId);
  if (reminderError) throw reminderError;
  const { error } = await sb.schema("explorer").from("user_vehicle").update({ removed_at: new Date().toISOString() })
    .eq("id", vehicleId).eq("user_id", userId).is("removed_at", null);
  if (error) throw error;
  return true;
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
