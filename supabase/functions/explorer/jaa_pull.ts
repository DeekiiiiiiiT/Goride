/**
 * One pull of JAA's Fuel Prices file with the saved login (docs/plans/dominion-jaa.md §17), from the button or the schedule.
 * The database signs in and reads the file (places.jaa_fetch_report); this only reads the CSV. No password passes here.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { ReportError, readReport } from "./jaa_report.ts";

type DbError = { message?: string; code?: string };
export type PullResult = { run?: string; outcome: "saved" | "same" | "held" | "failed"; message: string | null; result: Record<string, unknown> | null };

const WHY: Record<string, string> = {
  refused: "JAA didn't accept the saved login. Save it again in JAA settings.",
  changed: "JAA's page has changed, so Roam can't read it. Upload the file by hand for now.",
  new_login: "The JAA login was changed while Roam was signing in. Try again.",
  site_down: "JAA's site didn't answer. Try again later.",
};

// deno-lint-ignore no-explicit-any
export async function runJaaPull(db: Pick<SupabaseClient<any, any, any>, "rpc">, actor: string): Promise<PullResult | { error: DbError }> {
  const start = await db.rpc("jaa_pull_start", { p_actor: actor });
  if (start.error) return { error: start.error };
  const run = start.data as string;
  const failed = async (message: string): Promise<PullResult> => {
    const { error } = await db.rpc("jaa_pull_fail", { p_run: run, p_message: message });
    if (error) console.error("[jaa] pull not closed", error.code);
    return { outcome: "failed", message, result: null };
  };
  try {
    const got = await db.rpc("jaa_fetch_report", { p_run: run });
    if (got.error) {
      console.error("[jaa] fetch", got.error.code);
      return await failed(WHY.site_down);
    }
    const { csv, reason } = got.data as { csv?: string; reason?: string };
    if (typeof csv !== "string") return await failed(WHY[reason ?? ""] ?? WHY.site_down);
    const done = await db.rpc("jaa_pull_finish", { p_run: run, p_rows: readReport(csv) });
    if (done.error) {
      console.error("[jaa] finish", done.error);
      return await failed("Couldn't save the prices. Nothing was changed.");
    }
    return done.data as PullResult;
  } catch (err) {
    if (err instanceof ReportError) return await failed(err.message);
    console.error("[jaa] pull", err);
    return await failed("Couldn't get the prices. Nothing was changed.");
  }
}
