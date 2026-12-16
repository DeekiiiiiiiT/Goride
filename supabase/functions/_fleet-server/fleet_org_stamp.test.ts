/**
 * Proof-based company stamping (dry run, batches, pause, undo).
 *
 * Run: deno test --allow-read --allow-env supabase/functions/_fleet-server/fleet_org_stamp.test.ts
 */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  buildStampSources,
  isUnstampedOrgValue,
  isUsableOrgStamp,
  OWNER_UNLINKED_DECISIONS,
  ownerDecisionForSource,
  restoreOrgFields,
  stampOrgFields,
} from "./fleet_org_stamp.ts";

const ORG_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const ORG_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

const residual = await Deno.readTextFile(
  new URL("./register_residual_monolith_routes.tsx", import.meta.url),
);

function routeSource(source: string, method: string, path: string): string {
  const escape = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`app\\.${method}\\(\\s*"${escape(path)}"`).exec(source);
  assert(match, `missing route ${method.toUpperCase()} ${path}`);
  const start = match.index;
  const next = source.indexOf("\n  app.", start + match[0].length);
  return source.slice(start, next > start ? next : undefined);
}

Deno.test("stamping helper replaces missing/placeholder fields and never overwrites a real stamp", () => {
  assertEquals(isUnstampedOrgValue(null), true);
  assertEquals(isUnstampedOrgValue(""), true);
  assertEquals(isUnstampedOrgValue("  roam-default-org "), true);
  assertEquals(isUnstampedOrgValue("ROAM-DEFAULT-ORG"), true);
  assertEquals(isUnstampedOrgValue(ORG_A), false);
  assertEquals(isUsableOrgStamp(ORG_A), true);
  assertEquals(isUsableOrgStamp("roam-default-org"), false);

  const missing = { id: "t1", amount: 10 };
  const added = stampOrgFields(missing, ORG_A);
  assertEquals(added.value.organizationId, ORG_A);
  assertEquals(added.value.amount, 10);
  assertEquals(restoreOrgFields(added.value, added.previousOrgFields), missing);

  const placeholder = {
    id: "t2",
    organizationId: "roam-default-org",
    orgId: "roam-default-org",
    metadata: { note: "keep" },
  };
  const replaced = stampOrgFields(placeholder, ORG_B);
  assertEquals(replaced.value.organizationId, ORG_B);
  assertEquals(replaced.value.orgId, ORG_B);
  assertEquals(replaced.value.metadata, { note: "keep" });
  assertEquals(restoreOrgFields(replaced.value, replaced.previousOrgFields), placeholder);

  const alreadyStamped = { id: "t3", organizationId: ORG_A };
  const untouched = stampOrgFields(alreadyStamped, ORG_B);
  assertEquals(untouched.value.organizationId, ORG_A, "existing real stamp is never overwritten");
  assertEquals(untouched.previousOrgFields.length, 0);
});

Deno.test("stamping sources cover key prefixes and fleet tables without retired views", () => {
  const sources = buildStampSources();
  const labels = new Set(sources.map((s) => s.label));
  for (const expected of [
    "table:drivers",
    "table:vehicles",
    "table:trips",
    "table:transactions",
    "table:import_batches",
    "table:fuel_entries",
    "table:payment_ledger_lines",
    "table:checkins",
    "kv:driver:",
    "kv:trip:",
    "kv:vehicle:",
    "kv:transaction:",
    "kv:fuel_entry:",
    "kv:batch:",
    "kv:finalized_report:",
    "kv:dispute-refund:",
    "kv:budget:",
  ]) {
    assert(labels.has(expected), `missing stamping source ${expected}`);
  }
  assertEquals(labels.has("table:equipment"), false);
  assertEquals(labels.has("table:inventory"), false);
  assertEquals(OWNER_UNLINKED_DECISIONS[0].prefix, "budget:");
  // Owner decisions name the company by id in the request, never by name in code.
  assert(OWNER_UNLINKED_DECISIONS.every((d) => !("companyName" in d)));
  const byTable = new Set(OWNER_UNLINKED_DECISIONS.map((d) => d.table).filter(Boolean));
  assert(byTable.has("earnings_policies"), "old earnings policies are the owner's, not shared");
  assert(byTable.has("integrations"), "the old Uber integration (credentials) is the owner's, not shared");
  assertEquals(
    ownerDecisionForSource({ kind: "table", label: "table:integrations", table: "integrations", domain: null, payload: true, linkColumns: [] })?.table,
    "integrations",
  );
  assertEquals(
    ownerDecisionForSource({ kind: "table", label: "table:toll_plazas", table: "toll_plazas", domain: null, payload: true, linkColumns: [] }),
    undefined,
  );
});

Deno.test("stamping routes require platform owner, dry run, batching, pause, cursor and undo", () => {
  const route = routeSource(
    residual,
    "post",
    "/make-server-37f42386/admin/kv/backfill-org-ids",
  );
  for (const needle of [
    "hasPlatformOwnerAccess(rbacUser)",
    "platform owner required",
    "runOrgStampBatch(supabase",
    "dryRun",
    "limit",
    "batchSize",
    "pauseMs",
    "cursor",
    "runId",
    "ownerOrganizationId",
  ]) {
    assert(route.includes(needle), `backfill route missing ${needle}`);
  }
  const legacy = routeSource(residual, "post", "/make-server-37f42386/backfill-org-ids");
  assert(legacy.includes("runOrgStampBatch(supabase"), "legacy backfill must use the proof engine");
  assert(legacy.includes("organizationId is not accepted"), "legacy backfill must refuse guessed company ids");
  const undo = routeSource(
    residual,
    "post",
    "/make-server-37f42386/admin/kv/undo-org-stamp",
  );
  for (const needle of [
    "hasPlatformOwnerAccess(rbacUser)",
    "platform owner required",
    "undoOrgStampRun(supabase",
    "runId",
    "dryRun",
  ]) {
    assert(undo.includes(needle), `undo route missing ${needle}`);
  }
});

Deno.test("stamping engine stores undo keys and refuses silent overwrites", async () => {
  const source = await Deno.readTextFile(new URL("./fleet_org_stamp.ts", import.meta.url));
  for (const needle of [
    "ORG_STAMP_UNDO_PREFIX",
    "writeUndoChunk",
    "previousPayloadOrgFields",
    "dryRun",
    "pauseMs",
    "conflicting company links",
    "no proven company link",
    "shared/global catalogue record; no company link",
    "record changed before update",
    "OWNER_UNLINKED_DECISIONS",
    "sharedKindForSource",
    "left unstamped by policy",
    "owner_decision",
  ]) {
    assert(source.includes(needle), `stamp engine missing ${needle}`);
  }
});
