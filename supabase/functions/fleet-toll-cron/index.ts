import { serviceKey } from "../_shared/serviceKey.ts";
import { withErrorReports } from "../_shared/reportServerError.ts";
/** Door for the toll matcher sweep. The database job has no user login. */

function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

Deno.serve(withErrorReports("fleet-toll-cron", async (req) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "POST only" }), { status: 405 });
  }
  const secret = (req.headers.get("x-fleet-cron-secret") || "").trim();
  const expected = (Deno.env.get("FLEET_CRON_SECRET") || Deno.env.get("CRON_SECRET") || "").trim();
  if (!expected || !secret || !sameSecret(secret, expected)) {
    return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 });
  }
  const base = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
  const key = serviceKey();
  if (!base || !key) {
    return new Response(JSON.stringify({ error: "server_misconfigured" }), { status: 500 });
  }
  const res = await fetch(`${base}/functions/v1/fleet-toll/internal/toll-matcher-sweep`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      // The legacy JWT stays on Authorization only so the gateway (verify_jwt = true on
      // fleet-toll until phase 3) lets the call through. The target's own /internal/* gate
      // no longer accepts that key, so send the cron secret this relay already validated.

      apikey: key,
      "X-Fleet-Cron-Secret": expected,
    },
    body: "{}",
  });
  const text = await res.text();
  return new Response(text || "{}", {
    status: res.status,
    headers: { "Content-Type": "application/json" },
  });
}));
