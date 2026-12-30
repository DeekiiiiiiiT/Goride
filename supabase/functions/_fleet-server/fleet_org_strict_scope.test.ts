/**
 * Switchable company isolation + shared catalogue reads.
 * Switch OFF = legacy main behaviour. Switch ON = company data strict,
 * shared catalogue readable by every company, shared records writable only
 * by platform staff. The switch is `strict_org_isolation` (feature flag).
 *
 * Run: deno test --allow-read --allow-env supabase/functions/_fleet-server/fleet_org_strict_scope.test.ts
 */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { Hono } from "npm:hono@4.3.11";
import {
  belongsToOrg,
  belongsToOrgStrict,
  filterByOrg,
  filterByOrgSafe,
  filterByOrgStrict,
  filterRecordsByOrganizationId,
  recordVisibleToOrg,
} from "./org_scope.ts";
import {
  isSharedCatalogueKind,
  isStrictOrgIsolationEnabled,
  SHARED_CATALOGUE_KINDS,
  setStrictOrgIsolationForTests,
  sharedCatalogueKindForPrefix,
} from "./org_scope_policy.ts";
import { recordInTenantScope } from "./tenant_route_scope.ts";
import { canMutateFeatureFlag } from "./rush_rollout_admin.ts";
import { FEATURE_FLAGS } from "./feature_flags.ts";
import { featureFlagCache } from "./memory_cache.ts";
import type { RbacUser } from "./rbac_middleware.ts";

const ORG_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const ORG_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

function user(role: RbacUser["resolvedRole"], organizationId: string | null): RbacUser {
  return {
    userId: "user-1",
    email: "u@roam.test",
    rawRole: role,
    resolvedRole: role,
    organizationId,
  };
}

async function scopeResult(
  rbacUser: RbacUser,
  records: Record<string, unknown>[],
  kwargs: { kind?: string; forWrite?: boolean } = {},
) {
  const app = new Hono<{ Variables: { rbacUser: RbacUser } }>();
  app.get("/scope", (c) => {
    c.set("rbacUser", rbacUser);
    return c.json({
      legacy: filterByOrg(records, c, kwargs as never),
      strict: filterByOrgStrict(records, c, kwargs as never),
      own: belongsToOrg(records[0], c, kwargs as never),
      ownStrict: belongsToOrgStrict(records[0], c, kwargs as never),
    });
  });
  const res = await app.request("/scope");
  assertEquals(res.status, 200);
  return await res.json() as {
    legacy: Record<string, unknown>[];
    strict: Record<string, unknown>[];
    own: boolean;
    ownStrict: boolean;
  };
}

function withSwitch<T>(on: boolean, fn: () => T | Promise<T>): Promise<T> | T {
  setStrictOrgIsolationForTests(on);
  try {
    const out = fn();
    if (out && typeof (out as Promise<T>).then === "function") {
      return (out as Promise<T>).finally(() => setStrictOrgIsolationForTests(false));
    }
    setStrictOrgIsolationForTests(false);
    return out;
  } catch (err) {
    setStrictOrgIsolationForTests(false);
    throw err;
  }
}

Deno.test("switch ON: company data strict, shared catalogue readable and read-only", async () => {
  await withSwitch(true, async () => {
    const companyData = [
      { id: "own", organizationId: ORG_A },
      { id: "other", organizationId: ORG_B },
      { id: "old-missing" },
      { id: "old-placeholder", organizationId: "roam-default-org" },
    ];
    assertEquals(recordVisibleToOrg(companyData[0], ORG_A), true);
    assertEquals(recordVisibleToOrg(companyData[1], ORG_A), false);
    assertEquals(recordVisibleToOrg(companyData[2], ORG_A), false);
    assertEquals(recordVisibleToOrg(companyData[3], ORG_A), false);
    assertEquals(recordInTenantScope(companyData[2], ORG_A), false);
    assertEquals(recordInTenantScope(companyData[3], ORG_A), false);

    const scoped = await scopeResult(user("fleet_owner", ORG_A), companyData);
    assertEquals(scoped.legacy.map((r) => r.id), ["own"]);
    assertEquals(scoped.strict.map((r) => r.id), ["own"]);
    assertEquals(scoped.own, true);
    assertEquals(scoped.ownStrict, true);

    // Shared catalogue: unstamped record is readable by every company...
    const shared = [
      { id: "shared-plaza", name: "Shared Plaza" },
      { id: "own-plaza", organizationId: ORG_A },
      { id: "other-plaza", organizationId: ORG_B },
    ];
    assertEquals(recordVisibleToOrg(shared[0], ORG_A, { kind: "toll_plazas" }), true);
    assertEquals(recordVisibleToOrg(shared[0], ORG_B, { kind: "toll_plazas" }), true);
    assertEquals(recordVisibleToOrg(shared[2], ORG_A, { kind: "toll_plazas" }), false);
    // ...but cannot be changed/deleted by a company.
    assertEquals(recordVisibleToOrg(shared[0], ORG_A, { kind: "toll_plazas", forWrite: true }), false);

    const companyRead = await scopeResult(user("fleet_owner", ORG_A), shared, { kind: "toll_plazas" });
    assertEquals(companyRead.legacy.map((r) => r.id), ["shared-plaza", "own-plaza"]);
    assertEquals(companyRead.own, true);
    assertEquals(companyRead.strict.map((r) => r.id), ["shared-plaza", "own-plaza"]);
    assertEquals(companyRead.ownStrict, true);

    const companyWrite = await scopeResult(user("fleet_owner", ORG_A), shared, {
      kind: "toll_plazas",
      forWrite: true,
    });
    assertEquals(companyWrite.own, false, "company cannot mutate a shared plaza");
    assertEquals(companyWrite.ownStrict, false);

    // Platform staff can read and mutate the shared record.
    const platformRead = await scopeResult(user("platform_owner", null), shared, { kind: "toll_plazas" });
    assertEquals(platformRead.own, true);
    assertEquals(platformRead.ownStrict, true);
    const platformWrite = await scopeResult(user("platform_owner", null), shared, {
      kind: "toll_plazas",
      forWrite: true,
    });
    assertEquals(platformWrite.own, true);
    assertEquals(platformWrite.ownStrict, true);
    const platformInside = await scopeResult(user("platform_support", ORG_A), shared, {
      kind: "toll_plazas",
      forWrite: true,
    });
    assertEquals(platformInside.own, true);
    assertEquals(platformInside.ownStrict, true);
  });
});

Deno.test("switch ON: platform with no company sees everything; inside a company is scoped", async () => {
  await withSwitch(true, async () => {
    const records = [
      { id: "own", organizationId: ORG_A },
      { id: "other", organizationId: ORG_B },
      { id: "old" },
    ];
    const scoped = await scopeResult(user("platform_owner", null), records);
    assertEquals(scoped.legacy.map((r) => r.id), ["own", "other", "old"]);
    assertEquals(scoped.strict.map((r) => r.id), ["own", "other", "old"]);
    assertEquals(scoped.own, true);
    assertEquals(scoped.ownStrict, true);
    // An id-only caller with no id is a mistake, never "every company".
    assertEquals(filterRecordsByOrganizationId(records, null).length, 0);

    const inside = await scopeResult(user("platform_support", ORG_A), records);
    assertEquals(inside.legacy.map((r) => r.id), ["own"]);
    assertEquals(inside.strict.map((r) => r.id), ["own"]);
    assertEquals(filterRecordsByOrganizationId(records, ORG_A).map((r) => r.id), ["own"]);
    assertEquals(filterRecordsByOrganizationId(records, ORG_B).map((r) => r.id), ["other"]);
  });
});

Deno.test("switch OFF: exact legacy main behaviour (unstamped visible, old strict flag still honoured)", async () => {
  await withSwitch(false, async () => {
    const records = [
      { id: "own", organizationId: ORG_A },
      { id: "other", organizationId: ORG_B },
      { id: "old-missing" },
      { id: "old-placeholder", organizationId: "roam-default-org" },
    ];
    assertEquals(recordVisibleToOrg(records[2], ORG_A), true);
    assertEquals(recordVisibleToOrg(records[3], ORG_A), true);
    assertEquals(recordVisibleToOrg(records[1], ORG_A), false);
    assertEquals(recordInTenantScope(records[2], ORG_A), true);
    assertEquals(recordInTenantScope(records[3], ORG_A), true);

    const scoped = await scopeResult(user("fleet_owner", ORG_A), records);
    assertEquals(scoped.legacy.map((r) => r.id), ["own", "old-missing", "old-placeholder"]);
    assertEquals(scoped.own, true);
    // Strict helper keeps its old main rule even when the new switch is OFF.
    assertEquals(scoped.strict.map((r) => r.id), ["own"]);

    const platform = new Hono<{ Variables: { rbacUser: RbacUser } }>();
    platform.get("/x", (c) => {
      c.set("rbacUser", user("platform_owner", ORG_A));
      return c.json({
        strict: filterByOrgStrict(records, c).map((r) => r.id),
        ownStrict: belongsToOrgStrict(records[2], c),
      });
    });
    const platformRes = await (await platform.request("/x")).json() as { strict: string[]; ownStrict: boolean };
    assertEquals(platformRes.strict, ["own", "other", "old-missing", "old-placeholder"]);
    assertEquals(platformRes.ownStrict, true);

    // Legacy strict_org_filter still drives filterByOrgSafe when the new switch is OFF.
    featureFlagCache.set("flag:strict_org_filter", { enabled: true, updatedAt: new Date().toISOString() }, 60_000);
    const app = new Hono<{ Variables: { rbacUser: RbacUser; strictOrgIsolation: boolean } }>();
    app.get("/safe", async (c) => {
      c.set("rbacUser", user("fleet_owner", ORG_A));
      c.set("strictOrgIsolation", false);
      return c.json((await filterByOrgSafe(records, c)).map((r) => r.id));
    });
    const safe = await (await app.request("/safe")).json() as string[];
    assertEquals(safe, ["own"]);
    featureFlagCache.invalidate("flag:strict_org_filter");
  });
});

Deno.test("one shared list, one switch, platform-only flag and switch-aware SQL", async () => {
  const expected = [
    "toll_plazas",
    "stations",
    "earnings_policies",
    "expense_categories",
    "integrations",
    "ledger_config",
    "import_metadata",
    "import_insights",
    "maintenance_job_runs",
  ];
  for (const kind of expected) {
    assert((SHARED_CATALOGUE_KINDS as readonly string[]).includes(kind), `missing shared kind ${kind}`);
    assert(isSharedCatalogueKind(kind));
  }
  assertEquals(sharedCatalogueKindForPrefix("toll_plaza:"), "toll_plazas");
  assertEquals(sharedCatalogueKindForPrefix("station:"), "stations");
  assertEquals(sharedCatalogueKindForPrefix("earnings_policy:"), "earnings_policies");
  assertEquals(sharedCatalogueKindForPrefix("integration:"), "integrations");
  assertEquals(sharedCatalogueKindForPrefix("trip:"), null);

  assertEquals(FEATURE_FLAGS.STRICT_ORG_ISOLATION, "strict_org_isolation");
  const fleetOwner = user("fleet_owner", ORG_A);
  assertEquals(canMutateFeatureFlag(fleetOwner, FEATURE_FLAGS.STRICT_ORG_ISOLATION).allowed, false);
  const platform = user("platform_support", null);
  assertEquals(canMutateFeatureFlag(platform, FEATURE_FLAGS.STRICT_ORG_ISOLATION).allowed, true);

  const read = (name: string) => Deno.readTextFile(new URL(name, import.meta.url));
  const orgScope = await read("./org_scope.ts");
  assert(orgScope.includes("./org_scope_policy.ts"));
  assert(orgScope.includes("isSharedCatalogueKind(options?.kind)"));
  const orgRecord = await Deno.readTextFile(new URL("../_shared/orgRecordScope.ts", import.meta.url));
  assert(orgRecord.includes("../_fleet-server/org_scope_policy.ts"));
  const baseRepo = await read("./repos/baseRepo.ts");
  assert(baseRepo.includes("sharedCatalogueKindForDomain(domain)"));
  assert(baseRepo.includes("isStrictOrgIsolationEnabled()"));
  const kvStore = await read("./kv_store.tsx");
  assert(kvStore.includes("sharedCatalogueKindForPrefix(prefix)"));
  assert(kvStore.includes("isStrictOrgIsolationEnabled()"));
  const tollInventory = await read("./toll_inventory_controller.tsx");
  assert(tollInventory.includes('{ kind: "toll_plazas", forWrite: true }'));
  assert(tollInventory.includes("isStrictOrgIsolationEnabled()"));
  const fuel = await read("./fuel_controller.tsx");
  assert(fuel.includes('{ kind: "stations", forWrite: true }'));
  assert(fuel.includes("isStrictOrgIsolationEnabled()"));
  const earnings = await read("./register_earnings_policy_routes.ts");
  assert(earnings.includes('{ kind: "earnings_policies", forWrite: true }'));
  const driverPeriods = await read("./driver_financial_periods.ts");
  assert(driverPeriods.includes('kind: "earnings_policies"'));
  const reconHash = await read("./recon_unit_hash.ts");
  assert(reconHash.includes('sharedCatalogueKindForDomain("earnings_policies")'));
  const residual = await read("./register_residual_monolith_routes.tsx");
  assert(residual.includes('{ kind: "integrations", forWrite: true }'));
  assert(residual.includes('app.delete("/make-server-37f42386/settings/integrations/:id"'));
  const dualWrite = await read("./fleet_table_dual_write.ts");
  assert(dualWrite.includes("sharedCatalogueKindForDomain(def.domain)"));
  const tripFilters = await read("./trip_search_filters.ts");
  assert(tripFilters.includes("isStrictOrgIsolationEnabled()"));
  const roster = await read("./drivers_roster.ts");
  assert(roster.includes("isStrictOrgIsolationEnabled()"));
  const periods = await read("./driver_operational_periods.ts");
  assert(periods.includes("isStrictOrgIsolationEnabled()"));
  const maintenance = await read("./maintenance_logging_helpers.ts");
  assert(maintenance.includes("sharedCatalogueKindForDomain(\"maintenance_job_runs\")"));
  const featureFlags = await read("./feature_flags.ts");
  assert(/STRICT_ORG_ISOLATION: "strict_org_isolation"/.test(featureFlags));
  assert(
    /name: FEATURE_FLAGS\.STRICT_ORG_ISOLATION,\s*enabled: false,\s*description:\s*"Strict company isolation with shared catalogue reads/.test(
      featureFlags,
    ),
  );

  const migration = await Deno.readTextFile(
    new URL("../../migrations/20261216090357_fleet_strict_org_rpcs.sql", import.meta.url),
  );
  for (const fn of [
    "fleet_fare_earnings_by_driver",
    "fleet_operational_rollup_by_driver",
    "fleet_period_earnings_by_driver",
    "fleet_rebuild_operational_periods",
    "fleet_trip_status_buckets_by_driver",
  ]) {
    assert(migration.includes(fn), `strict org migration missing ${fn}`);
  }
  assert(migration.includes("fleet.strict_org_isolation_enabled()"));
  assert(migration.includes("feature_flag:strict_org_isolation"));
  assert(migration.includes("NOT (SELECT fleet.strict_org_isolation_enabled())"));
});
