/**
 * Cross-function fuel week seal — used by monolith week_close after fuel extraction.
 * Retries + timeout + Idempotency-Key (ADR-0019). Silent skip is not allowed.
 */
import { buildSealIdempotencyKey, WeekSealLogError } from "./week_seal_log.ts";
import { requireServiceKey, serviceKey } from "../_shared/serviceKey.ts";

const SEAL_TIMEOUT_MS = 15_000;
const SEAL_ATTEMPTS = 3;
/** A seal of this week that is already running is waited for: its answer is replayed once it is done. */
const SEAL_RUNNING_WAITS = 12;
const SEAL_RUNNING_WAIT_MS = 3_000;
const SEAL_BACKOFF_MS = [400, 1200, 2500];

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export async function sealFuelWeekViaHttp(opts: {
  organizationId: string;
  weekKey: string;
  actorId?: string;
  force?: boolean;
  asOf?: string;
  amountsByDriver?: Record<string, unknown>;
  idempotencyKey?: string;
  correlationId?: string;
}): Promise<{ published: number }> {
  const base =
    Deno.env.get("FLEET_FUEL_URL") ||
    `${Deno.env.get("SUPABASE_URL") ?? ""}/functions/v1/fleet-fuel`;
  const key = serviceKey();
  if (!base || !key) {
    throw new Error("sealFuelWeekViaHttp: missing FLEET_FUEL_URL/SUPABASE_URL or service role key");
  }

  const idempotencyKey =
    opts.idempotencyKey ||
    buildSealIdempotencyKey(opts.organizationId, opts.weekKey, "fuel");
  const correlationId = opts.correlationId || crypto.randomUUID();
  const url = `${base.replace(/\/$/, "")}/internal/seal-fuel-week`;
  let lastErr: Error | null = null;
  let waits = 0;

  for (let attempt = 1; attempt <= SEAL_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {

          "x-service-key": requireServiceKey(),
          apikey: key,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
          "X-Request-Id": correlationId,
        },
        body: JSON.stringify(opts),
        signal: AbortSignal.timeout(SEAL_TIMEOUT_MS),
      });
      const text = await res.text();
      let body: { published?: number; error?: string; code?: string } = {};
      try {
        body = JSON.parse(text);
      } catch {
        /* ignore */
      }
      if (res.status === 409 && body.code === "CLOSE_IN_PROGRESS") {
        // Still running after all that: said as that, so the close leaves the running seal's row alone.
        if (waits++ >= SEAL_RUNNING_WAITS) throw new WeekSealLogError("CLOSE_IN_PROGRESS", body.error ?? "This week is still being sealed.", 409);
        attempt--; // waiting is not a failed try
        await sleep(SEAL_RUNNING_WAIT_MS);
        continue;
      }
      if (!res.ok) {
        throw new Error(body.error || `fleet-fuel seal failed HTTP ${res.status}: ${text.slice(0, 200)}`);
      }
      return { published: Number(body.published) || 0 };
    } catch (e) {
      if (e instanceof WeekSealLogError) throw e;
      lastErr = e instanceof Error ? e : new Error(String(e));
      console.warn(
        `[sealFuelWeekViaHttp] attempt ${attempt}/${SEAL_ATTEMPTS} failed`,
        opts.weekKey,
        lastErr.message,
      );
      if (attempt < SEAL_ATTEMPTS) {
        await sleep(SEAL_BACKOFF_MS[attempt - 1] ?? 2000);
      }
    }
  }

  throw new Error(
    lastErr?.message ||
      `fleet-fuel seal failed after ${SEAL_ATTEMPTS} attempts`,
  );
}
