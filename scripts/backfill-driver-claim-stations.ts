/**
 * Repair fills whose phone station claim never reached the fuel log row.
 *
 * Two shapes are repaired, and both write the same verified station fields the approve path
 * writes:
 *   A. transaction not linked, fuel log row not linked  → link both
 *   B. transaction already linked, fuel log row not linked (an earlier --apply died between the
 *      two writes) → link the row only, using the transaction's matchedStationId
 *
 * A transaction and its row are prepared before either is written; the row is written first and
 * the transaction last, so a failure can never leave the transaction marked done while the row
 * is not. If AUDIT_HMAC_SECRET is not in this environment the row is linked unsigned (the secret
 * only exists on the edge server); the fill is never skipped for that reason.
 *
 * It never applies unless you pass --apply, so the first run is always a read-only dry run.
 *
 * Selection (see fuel_driver_claim_backfill.ts):
 *   Approved + Fuel/Fuel Reimbursement
 *   + driverClaim.stationId set and driverClaim.leftStation not true
 *   + no hand review or claim conflict on the fill
 *   + station:<id> exists, is verified, and is not another organisation's
 *   + at least one of the transaction / fuel log row still lacks matchedStationId
 *
 * Usage (from the repo root):
 *   deno run --allow-env --allow-net --allow-read scripts/backfill-driver-claim-stations.ts
 *   deno run --allow-env --allow-net --allow-read scripts/backfill-driver-claim-stations.ts --apply
 *
 * Options:
 *   --apply              write the fix (default is a dry run that writes nothing)
 *   --org <uuid>         only this organisation
 *   --from YYYY-MM-DD    only fills on/after this date
 *   --to YYYY-MM-DD      only fills on/before this date
 *   --limit <n>          max approved fuel transactions scanned (default/cap 5000)
 *
 * Credentials come from the environment, or from .env.local in the repo root:
 *   SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (SUPABASE_SECRET_KEY is accepted as the key).
 */

import path from "node:path";

type BackfillResult = {
  dryRun: boolean;
  scan: {
    scanned: number;
    candidates: Array<{
      transactionId: string;
      fuelEntryId: string | null;
      stationId: string;
      stationName: string;
      organizationId: string | null;
      date: string;
      amount: number;
      missing: Array<"transaction" | "fuelEntry">;
    }>;
    skipped: Array<{ transactionId: string; reason: string }>;
  };
  applied: Array<{
    transactionId: string;
    fuelEntryId: string | null;
    transactionWritten: boolean;
    fuelEntryWritten: boolean;
    signed: boolean;
  }>;
  failed: Array<{ transactionId: string; error: string }>;
};

const args = Deno.args;
const apply = args.includes("--apply");

function option(name: string): string {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? String(args[i + 1]) : "";
}

const orgId = option("--org") || null;
const dateFrom = option("--from") || null;
const dateTo = option("--to") || null;
const limit = Number(option("--limit")) || undefined;

/** Minimal .env.local reader — only used when the variables are not already exported. */
async function loadRepoEnv(): Promise<Record<string, string>> {
  if (Deno.env.get("SUPABASE_URL") && (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY"))) {
    return {};
  }
  const envPath = path.resolve(import.meta.dirname ?? ".", "..", ".env.local");
  let text = "";
  try {
    text = await Deno.readTextFile(envPath);
  } catch {
    return {};
  }
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

const fileEnv = await loadRepoEnv();
const supabaseUrl = Deno.env.get("SUPABASE_URL") || fileEnv.SUPABASE_URL || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
  Deno.env.get("SUPABASE_SECRET_KEY") ||
  fileEnv.SUPABASE_SERVICE_ROLE_KEY ||
  fileEnv.SUPABASE_SECRET_KEY ||
  "";

if (!supabaseUrl || !serviceKey) {
  console.error("Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY).");
  Deno.exit(1);
}

// The edge modules read these names; set them before the module graph is evaluated.
Deno.env.set("SUPABASE_URL", supabaseUrl);
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", serviceKey);

const { runDriverClaimStationBackfill } = await import(
  "../supabase/functions/_fleet-server/fuel_driver_claim_backfill.ts"
);

console.log(
  `backfill driver-claim stations — ${apply ? "APPLY" : "DRY RUN"} — ${supabaseUrl}` +
    `${orgId ? ` org=${orgId}` : ""}${dateFrom ? ` from=${dateFrom}` : ""}${dateTo ? ` to=${dateTo}` : ""}`,
);

let result: BackfillResult;
try {
  result = await runDriverClaimStationBackfill({
    apply,
    organizationId: orgId,
    dateFrom,
    dateTo,
    limit,
  });
} catch (e) {
  console.error(`FAILED: ${e instanceof Error ? e.message : String(e)}`);
  Deno.exit(1);
}

console.log(JSON.stringify(result, null, 2));

console.log("");
console.log(`Scanned approved fuel transactions: ${result.scan.scanned}`);
console.log(`Fills that need the station linked: ${result.scan.candidates.length}`);
for (const c of result.scan.candidates) {
  console.log(
    `  tx ${c.transactionId} → fuel_entry ${c.fuelEntryId || "(none)"} · ${c.stationName} (${c.stationId}) · ${c.date} · J$${c.amount.toLocaleString("en-US")} · missing: ${c.missing.join(", ")}`,
  );
}
if (result.scan.skipped.length) {
  console.log(`Skipped: ${result.scan.skipped.length}`);
  for (const s of result.scan.skipped) console.log(`  tx ${s.transactionId} — ${s.reason}`);
}

if (!apply) {
  console.log("");
  console.log("No changes written (dry run). Re-run with --apply to write the fixes above.");
  Deno.exit(0);
}

console.log("");
console.log(`Applied: ${result.applied.length}`);
for (const a of result.applied) {
  const wrote: string[] = [];
  if (a.fuelEntryWritten) wrote.push(`fuel_entry ${a.fuelEntryId || "(none)"}`);
  if (a.transactionWritten) wrote.push("transaction");
  console.log(
    `  tx ${a.transactionId} · wrote ${wrote.join(" then ") || "nothing"} · ${a.signed ? "signed" : "UNSIGNED (no AUDIT_HMAC_SECRET here)"}`,
  );
}
if (result.failed.length) {
  console.log(`Failed: ${result.failed.length}`);
  for (const f of result.failed) console.error(`  tx ${f.transactionId}: ${f.error}`);
}
Deno.exit(result.failed.length ? 1 : 0);
