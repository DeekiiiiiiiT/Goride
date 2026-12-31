import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

/** Fire-and-forget worker kick via SQL (pg_net). Never throws: what it follows is already saved, and the minute cron looks again. */
export async function kickVehiclePictureWorker(supabase: SupabaseClient): Promise<void> {
  try {
    const { error } = await supabase.rpc("kick_vehicle_picture_worker");
    if (error) console.warn("[vehicle_picture_kick] worker:", error.message);
  } catch (e) {
    console.warn("[vehicle_picture_kick] worker:", e instanceof Error ? e.message : "failed");
  }
}

export async function kickVehiclePictureFill(
  supabase: SupabaseClient,
  afterId: string | null,
): Promise<void> {
  const { error } = await supabase.rpc("kick_vehicle_picture_fill", {
    p_after_id: afterId,
  });
  if (error) console.warn("[vehicle_picture_kick] fill:", error.message);
}