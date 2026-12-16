/**
 * Strict company visibility: unstamped/legacy placeholder rows are refused
 * for company callers; platform with no company selected stays unscoped.
 *
 * Run: deno test --allow-read --allow-env supabase/functions/_fleet-server/fleet_org_strict_scope.test.ts
 */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { Hono } from "npm:hono@4.3.11";
import {
  belongsToOrg,
  belongsToOrgStrict,
  filterByOrg,
  filterByOrgStrict,
  filterRecordsByOrganizationId,
  recordVisibleToOrg,
} from "./org_scope.ts";
import { recordInTenantScope } from "./tenant_route_scope.ts";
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

async function scopeResult(rbacUser: RbacUser, records: Record<string, unknown>[]) {
  const app = new Hono<{ Variables: { rbacUser: RbacUser } }>();
  app.get("/scope", (c) => {
    c.set("rbacUser", rbacUser);
    return c.json({
      legacy: filterByOrg(records, c),
      strict: filterByOrgStrict(records, c),
      own: belongsToOrg(records[0], c),
      ownStrict: belongsToOrgStrict(records[0], c),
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

Deno.test("strict rule: a company sees only its own stamp, never missing or placeholder", async () => {
  const records = [
    { id: "own", organizationId: ORG_A },
    { id: "other", organizationId: ORG_B },
    { id: "old-missing" },
    { id: "old-placeholder", organizationId: "roam-default-org" },
    { id: "old-null", organizationId: null },
  ];
  assertEquals(recordVisibleToOrg(records[0], ORG_A), true);
  assertEquals(recordVisibleToOrg(records[1], ORG_A), false);
  assertEquals(recordVisibleToOrg(records[2], ORG_A), false);
  assertEquals(recordVisibleToOrg(records[3], ORG_A), false);
  assertEquals(recordVisibleToOrg(records[4], ORG_A), false);
  assertEquals(recordInTenantScope(records[2], ORG_A), false);
  assertEquals(recordInTenantScope(records[3], ORG_A), false);

  const scoped = await scopeResult(user("fleet_owner", ORG_A), records);
  assertEquals(scoped.legacy.map((r) => r.id), ["own"]);
  assertEquals(scoped.strict.map((r) => r.id), ["own"]);
  assertEquals(scoped.own, true);
  assertEquals(scoped.ownStrict, true);

  const ownRecordsOnly = await scopeResult(user("fleet_owner", ORG_A), [
    { id: "old", organizationId: "roam-default-org" },
  ]);
  assertEquals(ownRecordsOnly.own, false);
  assertEquals(ownRecordsOnly.ownStrict, false);
});

Deno.test("strict rule: platform with no company selected still sees everything", async () => {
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
  assertEquals(filterRecordsByOrganizationId(records, null).length, 3);
});

Deno.test("strict rule: platform inside a selected company is scoped to that company", async () => {
  const records = [
    { id: "own", organizationId: ORG_A },
    { id: "other", organizationId: ORG_B },
    { id: "old" },
  ];
  const scoped = await scopeResult(user("platform_owner", ORG_A), records);
  assertEquals(scoped.legacy.map((r) => r.id), ["own"]);
  assertEquals(scoped.strict.map((r) => r.id), ["own"]);
  const noOrg = await scopeResult(user("fleet_owner", ORG_A), records);
  assertEquals(noOrg.legacy.map((r) => r.id), ["own"]);
  assertEquals(filterRecordsByOrganizationId(records, ORG_A).map((r) => r.id), ["own"]);
  assertEquals(filterRecordsByOrganizationId(records, ORG_B).map((r) => r.id), ["other"]);
});

Deno.test("other legacy no-company query paths use the strict company rule", async () => {
  const read = (name: string) => Deno.readTextFile(new URL(name, import.meta.url));
  const orgScope = await read("./org_scope.ts");
  assert(orgScope.includes('if (stamped == null || stamped === "") return false;'));
  assert(orgScope.includes("if (isLegacyOrgPlaceholder(stamped)) return false;"));
  assert(orgScope.includes("if (rbacUser && PLATFORM_ROLES.has(rbacUser.resolvedRole) && !orgId)"));

  const sharedOrgRecordScope = await Deno.readTextFile(
    new URL("../_shared/orgRecordScope.ts", import.meta.url),
  );
  assert(sharedOrgRecordScope.includes('if (recOrg == null || recOrg === "") return false;'));
  assert(sharedOrgRecordScope.includes("if (isLegacyOrgPlaceholder(recOrg)) return false;"));

  const baseRepo = await read("./repos/baseRepo.ts");
  assert(baseRepo.includes('.eq("organization_id", f.orgId)'));
  const kvStore = await read("./kv_store.tsx");
  assert(kvStore.includes('.eq("value->>organizationId", orgId)'));
  const fuelController = await read("./fuel_controller.tsx");
  assert(fuelController.includes("p_shared: false"));
  const maintenance = await read("./maintenance_logging_helpers.ts");
  assert(maintenance.includes('.eq("organization_id", orgId)'));
  const tripFilters = await read("./trip_search_filters.ts");
  assert(tripFilters.includes('query = query.eq("value->>organizationId", effectiveOrgId);'));
  const tollInventory = await read("./toll_inventory_controller.tsx");
  assert(tollInventory.includes("if (!belongsToOrgStrict(plaza, c)) return c.json({ error: \"Toll plaza not found\" }, 404);"));
  const tollLookups = await read("./toll_v2_import_lookups.ts");
  assert(tollLookups.includes('{ op: "eq", col: "organization_id", value: orgId }'));
  const driversRoster = await read("./drivers_roster.ts");
  assert(driversRoster.includes('query = query.eq("organization_id", orgId);'));
  const driverPeriods = await read("./driver_operational_periods.ts");
  assert(driverPeriods.includes('if (orgId) q = q.eq("organization_id", orgId);'));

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
  assert(!migration.includes("organization_id IS NULL"), "migration must stop treating null company as visible");
});
