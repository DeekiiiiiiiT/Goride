/**
 * End every session a person has. supabase.auth.admin.signOut() takes the person's own token,
 * not their id, so admin screens call this instead (database function in
 * 20261210091604_fleet_admin_company_detail.sql).
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export async function signOutUserEverywhere(supabase: SupabaseClient, userId: string): Promise<void> {
  const { error } = await supabase.rpc("admin_sign_out_user_everywhere", { p_user: userId });
  if (error) throw new Error(error.message);
}
