/** Roam Plug's own limits. Counting and checking is one step in the database, so calls at the same moment can't slip past. */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

/** False: too many of these this hour. */
export async function hitLimit(sb: SupabaseClient, userId: string, action: string, max: number): Promise<boolean> {
  const { data, error } = await sb.schema("explorer").rpc("hit_limit", { p_user: userId, p_action: action, p_max: max });
  if (error) throw error;
  return data === true;
}

/** Reading photos costs money. Roam Plug has its own share for the day and the month, apart from Roam Fleet and Roam Driver. */
export async function photosOpen(sb: SupabaseClient): Promise<boolean> {
  const { data, error } = await sb.schema("explorer").rpc("photo_reading_open");
  if (error) throw error;
  return data === true;
}
