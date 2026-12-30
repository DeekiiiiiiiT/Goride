/** Door for the week calculator. The database job has no Google login, so this door signs the call. */

import {
  googleIdToken,
  readServiceAccount,
  reconWorkerUri,
} from "../_fleet-server/recon_worker_google.ts";
import { withErrorReports } from "../_shared/reportServerError.ts";

function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

Deno.serve(withErrorReports("fleet-recon-cron", async (req) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "POST only" }), { status: 405 });
  }
  const secret = (req.headers.get("x-fleet-cron-secret") || "").trim();
  const expected = (Deno.env.get("FLEET_CRON_SECRET") || Deno.env.get("CRON_SECRET") || "").trim();
  if (!expected || !secret || !sameSecret(secret, expected)) {
    return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 });
  }
  const sa = readServiceAccount();
  if (!sa) {
    return new Response(JSON.stringify({ error: "server_misconfigured" }), { status: 500 });
  }
  const body = await req.json().catch(() => ({})) as { nightly?: boolean; alertsOnly?: boolean };
  try {
    const uri = await reconWorkerUri(sa);
    const idToken = await googleIdToken(sa, uri);
    const res = await fetch(`${uri}/tick`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json",
      },
      // Rev 24: while the calculator is paused the database still wakes it, alerts-only.
      body: JSON.stringify({ nightly: body.nightly === true, alertsOnly: body.alertsOnly === true }),
    });
    const text = await res.text();
    return new Response(text || "{}", {
      status: res.status,
      headers: { "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[fleet-recon-cron]", e instanceof Error ? e.message : e);
    return new Response(JSON.stringify({ error: "wake_failed" }), { status: 502 });
  }
}));
