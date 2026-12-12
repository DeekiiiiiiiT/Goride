/**
 * Re-post driver-share fuel offsets for finalized fuel weeks (12 Dec 2026 repair).
 *
 * Why: from 2 Sep 2026 the period lock committed week money without posting the
 * driver-share offsets, and a driver's own gas-card log was never offset because its
 * charge sits on the statement line. Both are fixed in fuel_pnl_offset.ts; this runs
 * the same code once for weeks already committed.
 *
 *   deno run -A scripts/backfill-fuel-driver-share-offsets.ts --org <uuid> --from 2026-07-27
 *   ... --apply     (default is a dry run that writes nothing)
 *
 * Credentials: SUPABASE_URL + SUPABASE_SECRET_KEY (or SUPABASE_SECRET_KEYS JSON), from the
 * environment or .env.local in the repo root.
 */
const args = Deno.args;
const arg = (k: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const apply = args.includes("--apply");
const orgId = arg("--org");
const from = arg("--from") || "2026-07-27";
if (!orgId) throw new Error("--org is required");

try {
  const text = Deno.readTextFileSync(new URL("../.env.local", import.meta.url));
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !Deno.env.get(m[1])) Deno.env.set(m[1], m[2].replace(/^"|"$/g, ""));
  }
} catch { /* env only */ }
const secret = Deno.env.get("SUPABASE_SECRET_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!Deno.env.get("SUPABASE_SECRET_KEYS") && secret) {
  Deno.env.set("SUPABASE_SECRET_KEYS", JSON.stringify({ default: secret }));
}

const { getServiceClient } = await import("../supabase/functions/_fleet-server/service_client.ts");
const { syncFuelPnlOffsetsForSnapshot, blendedDriverShareRatioFromReport } = await import(
  "../supabase/functions/_fleet-server/fuel_pnl_offset.ts"
);

const sb = getServiceClient();
const { data: rows, error } = await sb
  .from("kv_store_37f42386")
  .select("key, value")
  .like("key", "finalized_report:2026-%")
  .gte("key", `finalized_report:${from}`);
if (error) throw error;

const ctx = {
  get(key: string) {
    if (key !== "rbacUser") return undefined;
    return { userId: "fuel-offset-backfill", resolvedRole: "fleet_owner", organizationId: orgId };
  },
};

for (const row of rows || []) {
  const snap = row.value as Record<string, any>;
  const snapOrg = String(snap.orgId || snap.org_id || "");
  if (snapOrg && snapOrg !== orgId) continue;
  if (snap.moneyCommitted !== true) continue;
  const stubs = Array.isArray(snap?.metadata?.settledEntries) ? snap.metadata.settledEntries : [];
  const ratio = blendedDriverShareRatioFromReport(snap);
  const stubSum = stubs.reduce((a: number, s: any) => a + Math.abs(Number(s.amount) || 0), 0);
  const line = `${row.key} share=${Math.round(Number(snap.driverShare) || 0)} stubs=${stubs.length} expect≈${Math.round(stubSum * ratio)}`;
  if (!apply) {
    console.log(`[dry] ${line}`);
    continue;
  }
  const stats = await syncFuelPnlOffsetsForSnapshot({ ...snap, orgId, org_id: orgId }, ctx);
  console.log(`${line} -> ${JSON.stringify(stats)}`);
}
