/** Someone Roam stopped can look, but not save or send. Plan: docs/plans/plug-admin.md §6 rule 3.
 *  One gate before every call: a new one is refused until it's put on the list, so none is forgotten. */
import type { Context, Next } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export const WHY: Record<string, string> = { fake_places: "Fake places", rude: "Rude or harmful", wrong_reports: "Too many wrong reports", asked: "You asked us to" };
/** What stays open: opening the app, alerts, agreements, taking back what they sent. Deleting their own things is always open. */
const OPEN: [string, RegExp][] = [
  ["POST", /^\/join$/], ["PUT", /^\/me\/alert-settings$/], ["PUT", /^\/me\/country$/], ["PUT", /^\/me\/home$/], ["POST", /^\/phones(\/forget)?$/], ["POST", /^\/me\/alerts\/read$/], ["PUT", /^\/consent$/], ["POST", /^\/pins\/[^/]+\/withdraw$/], ["POST", /^\/orders\/[^/]+\/(cancel|have-car|time|report|prices\/[^/]+)$/], ["POST", /^\/holds\/[^/]+\/cancel$/],
];
/** True: this call saves or sends something of a person's. Staff pages and timed jobs have their own doors. */
export function savesSomething(method: string, path: string): boolean {
  if (["GET", "HEAD", "OPTIONS", "DELETE"].includes(method)) return false;
  if (/^\/(admin|plug-admin|jobs)\//.test(path)) return false;
  return !OPEN.some(([m, p]) => m === method && p.test(path));
}
/** Who the sign-in says it is. Not checked here: every call checks it properly after this. */
export function claimedUser(header: string): string | null {
  try {
    const part = header.replace(/^Bearer\s+/i, "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const id = JSON.parse(atob(part)).sub;
    return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
  } catch { return null; }
}
export async function suspendedWhy(sb: SupabaseClient, userId: string): Promise<string | null> {
  const { data, error } = await sb.schema("explorer").from("profile").select("suspended_reason").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return data?.suspended_reason ? WHY[data.suspended_reason] ?? "Suspended" : null;
}
export const refuseSuspended = (admin: () => SupabaseClient) => async (c: Context, next: Next) => {
  const path = c.req.path.replace(/^\/explorer/, "");
  const user = savesSomething(c.req.method, path) ? claimedUser(c.req.header("Authorization") || "") : null;
  if (user) {
    let why: string | null;
    try { why = await suspendedWhy(admin(), user); } catch (err) {
      console.error("[suspended]", (err as { message?: string })?.message || "failed");
      return c.json({ error: "Something went wrong. Try again.", code: "try_again" }, 503);
    }
    if (why) return c.json({ error: `Your account is suspended: ${why[0].toLowerCase()}${why.slice(1)}. You can't save or send.`, code: "suspended" }, 403);
  }
  await next();
};
