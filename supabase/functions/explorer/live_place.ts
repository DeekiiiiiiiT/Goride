import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

/** The place an id stands for now. Two places joined into one: an old link, save or report means the one that was kept. */
export async function livePlaceId(sb: SupabaseClient, id: string): Promise<string> {
  const { data, error } = await sb.schema("places").rpc("live_id", { p_id: id });
  if (error) throw error;
  return typeof data === "string" ? data : id;
}
