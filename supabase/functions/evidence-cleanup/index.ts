/**
 * Daily purge of expired ephemeral scan evidence.
 * Invoke via Supabase cron or: POST .../internal/evidence-cleanup with X-Fleet-Cron-Secret
 * Also tries again to delete photos of deleted accounts (explorer.file_to_delete).
 * `?photosOfNobody=count` looks for photos left by accounts deleted earlier and only counts them;
 * `=delete` deletes them. 2,000 stored photos a call: pass the answer's `next` as `after` for more.
 * `/job-alerts` (hourly) tells Sentry about failing jobs instead; it cleans nothing.
 * Retention days from enterprise.privacy.retention.deliveryPhotosDays (reader).
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import * as kv from "../_fleet-server/kv_store.tsx";
import { runEvidenceCleanup } from "../_fleet-server/evidence_storage.ts";
import { requireInternalSecret } from "../_shared/requireInternalSecret.ts";
import { withErrorReports } from "../_shared/reportServerError.ts";
import { sendJobAlerts } from "../_shared/jobAlerts.ts";
import { getSetting } from "../_shared/rushSettings/getSetting.ts";
import { serviceKey } from "../_shared/serviceKey.ts";
import { retryFilesToDelete, sweepPhotosOfNobody } from "../_shared/filesToDelete.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-fleet-cron-secret, x-rides-cron-secret",
};

type DataRetention = {
  deliveryPhotosDays: number;
  chatDays: number;
  gpsTrailDays: number;
  receiptsDays: number;
  exportRoles: string[];
  dataRequestEmail: string;
};

Deno.serve(withErrorReports("evidence-cleanup", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const denied = requireInternalSecret(req, {
    envKeys: ["FLEET_CRON_SECRET", "RIDES_CRON_SECRET"],
    headerNames: ["X-Fleet-Cron-Secret", "X-Rides-Cron-Secret"],
  });
  if (denied) {
    const body = await denied.text();
    return new Response(body, {
      status: denied.status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const url = new URL(req.url);
  const dryRun = url.searchParams.get("dryRun") === "true";

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    serviceKey(),
  );

  if (url.pathname.replace(/\/+$/, "").endsWith("/job-alerts")) {
    try {
      const said = await sendJobAlerts((fn, args) => supabase.rpc(fn, args));
      return Response.json({ success: true, ...said }, { headers: corsHeaders });
    } catch (e) {
      const message = e instanceof Error ? e.message : "failed";
      console.error("[job-alerts]", message);
      return Response.json({ error: message }, { status: 500, headers: corsHeaders });
    }
  }

  const sweep = url.searchParams.get("photosOfNobody");
  if (sweep) {
    try {
      const said = await sweepPhotosOfNobody(supabase as never, { remove: sweep === "delete" && !dryRun, after: url.searchParams.get("after") || undefined });
      return Response.json({ success: true, ...said }, { headers: corsHeaders });
    } catch (e) {
      console.error("[photos of nobody]", e instanceof Error ? e.message : "failed");
      return Response.json({ error: "failed" }, { status: 500, headers: corsHeaders });
    }
  }
  // Its own step: trouble here never stops the clean-up below.
  const accountFiles = await retryFilesToDelete(supabase as never, { dryRun }).catch((e) => {
    console.error("[files to delete]", e instanceof Error ? e.message : "failed");
    return { error: "failed" };
  });

  try {
    const retention = await getSetting<DataRetention>("enterprise.privacy.retention", {
      supabase,
    });
    const retentionDays = Math.max(1, Number(retention?.deliveryPhotosDays) || 90);
    const result = await runEvidenceCleanup(supabase, kv, { dryRun });
    return new Response(JSON.stringify({
      success: true,
      ...result,
      accountFiles,
      retentionDays,
      retentionSource: "enterprise.privacy.retention",
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
