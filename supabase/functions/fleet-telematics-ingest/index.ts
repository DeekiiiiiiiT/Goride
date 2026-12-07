/**
 * Door for the Roam Tracking server (track.roamfleet.co). It has no user login, so it sends
 * the tracking secret; this saves its day totals (one row per vehicle per day).
 *   POST /fleet-telematics-ingest/days   body: { rows: TelematicsDayRow[] }
 * The database matches tracker → vehicle and skips rows that did not change.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cleanTelematicsDays, sameSecret } from "../_shared/telematics.ts";

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const secret = (req.headers.get("x-roam-tracking-secret") || "").trim();
  const expected = (Deno.env.get("ROAM_TRACKING_SECRET") || "").trim();
  if (!sameSecret(secret, expected)) return json({ error: "Forbidden" }, 403);

  const op = new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";
  if (op !== "days") return json({ error: "Unknown operation" }, 404);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Body must be JSON" }, 400);
  }
  const cleaned = cleanTelematicsDays((body as { rows?: unknown })?.rows);
  if ("error" in cleaned) return json({ error: cleaned.error }, 400);
  if (!cleaned.rows.length) return json({ saved: 0, dropped: cleaned.dropped, unmatched: [] }, 200);

  const url = Deno.env.get("SUPABASE_URL") || "";
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !key) return json({ error: "server_misconfigured" }, 500);
  const db = createClient(url, key, { auth: { persistSession: false } });

  const { data, error } = await db.rpc("telematics_save_days", { p_rows: cleaned.rows });
  if (error) {
    console.error("[telematics-ingest] save failed:", error.message);
    return json({ error: "save_failed" }, 500);
  }
  const out = (data ?? {}) as { saved?: number; unmatched?: string[] };
  return json({ saved: out.saved ?? 0, dropped: cleaned.dropped, unmatched: out.unmatched ?? [] }, 200);
});
