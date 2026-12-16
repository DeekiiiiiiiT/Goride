/**
 * Tenant isolation for routes that accept browser-supplied keys, prefixes,
 * batch ids and record ids.
 *
 * Run: deno test --allow-read --allow-env tenant_route_scope.test.ts
 */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { Hono } from "npm:hono@4.3.11";
import { requirePermission, type RbacUser } from "./rbac_middleware.ts";
import { setStrictOrgIsolationForTests } from "./org_scope_policy.ts";
import {
  batchBelongsToCaller,
  checkInDriverAllowed,
  otherTenantRecord,
  recordInTenantScope,
  scopeBulkDeleteRows,
  validateBulkDeleteKeys,
} from "./tenant_route_scope.ts";

const ORG_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const ORG_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

function row(key: string, org: string | null) {
  return {
    key,
    value: org ? { id: key.split(":").pop(), organizationId: org } : { id: key.split(":").pop() },
  };
}

const residual = await Deno.readTextFile(
  new URL("./register_residual_monolith_routes.tsx", import.meta.url),
);
const ledgerEntriesSource = await Deno.readTextFile(
  new URL("./ledger_entries_routes.ts", import.meta.url),
);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Source of one route registration, up to the next top-level `app.` line. */
function routeSource(source: string, method: string, path: string): string {
  const re = new RegExp(`app\\.${method}\\(\\s*"${escapeRegExp(path)}"`);
  const match = re.exec(source);
  assert(match, `missing route ${method.toUpperCase()} ${path}`);
  const start = match.index;
  const next = source.indexOf("\n  app.", start + match[0].length);
  return source.slice(start, next > start ? next : undefined);
}

// ---------------------------------------------------------------------------
// Tenant decision rules
// ---------------------------------------------------------------------------

Deno.test("own company: bulk preview keeps its own rows and hides the other company", () => {
  const rows = [row("trip:a-1", ORG_A), row("trip:b-1", ORG_B), row("trip:a-2", ORG_A)];
  const result = scopeBulkDeleteRows(rows, "trip:", ORG_A);
  assertEquals(result.ok, true);
  if (result.ok) {
    assertEquals(result.rows.map((r) => r.key), ["trip:a-1", "trip:a-2"]);
  }
});

Deno.test("own company: bulk preview allows its own specific key prefix", () => {
  const result = scopeBulkDeleteRows([row("trip:a-1", ORG_A)], "trip:a-1", ORG_A);
  assertEquals(result.ok, true);
});

Deno.test("other company: bulk preview refuses its specific prefix with 403", () => {
  const result = scopeBulkDeleteRows([row("trip:b-1", ORG_B)], "trip:b-1", ORG_A);
  assertEquals(result.ok, false);
  if (!result.ok) {
    assertEquals(result.status, 403);
  }
});

Deno.test("own company: bulk execute accepts its own keys", () => {
  const keys = ["trip:a-1", "transaction:a-2"];
  const values = [{ organizationId: ORG_A }, { organizationId: ORG_A }];
  assertEquals(validateBulkDeleteKeys(keys, values, ORG_A).ok, true);
});

Deno.test("other company: bulk execute refuses a mixed key batch with 403 and deletes nothing", () => {
  const store = new Map<string, Record<string, unknown>>([
    ["trip:a-1", { organizationId: ORG_A }],
    ["trip:b-1", { organizationId: ORG_B }],
  ]);
  const keys = ["trip:a-1", "trip:b-1"];
  const values = keys.map((key) => store.get(key));
  const scopeCheck = validateBulkDeleteKeys(keys, values, ORG_A);
  assertEquals(scopeCheck.ok, false);
  if (!scopeCheck.ok) assertEquals(scopeCheck.status, 403);

  // Mirrors the route: delete only after the whole batch passes validation.
  if (scopeCheck.ok) {
    for (const key of keys) store.delete(key);
  }
  assert(store.has("trip:a-1"), "own record is not deleted on a refused batch");
  assert(store.has("trip:b-1"), "other company's record is not deleted");
});

Deno.test("own company: bulk execute deletes its own key only after validation", () => {
  const store = new Map<string, Record<string, unknown>>([
    ["trip:a-1", { organizationId: ORG_A }],
    ["trip:b-1", { organizationId: ORG_B }],
  ]);
  const keys = ["trip:a-1"];
  const values = keys.map((key) => store.get(key));
  const scopeCheck = validateBulkDeleteKeys(keys, values, ORG_A);
  assertEquals(scopeCheck.ok, true);
  if (scopeCheck.ok) {
    for (const key of keys) store.delete(key);
  }
  assert(!store.has("trip:a-1"), "own record is deleted");
  assert(store.has("trip:b-1"), "other company's record is untouched");
});

Deno.test("batch from another company is treated as not found and never visible", () => {
  assertEquals(batchBelongsToCaller({ id: "batch-1", organizationId: ORG_A }, ORG_A), true);
  assertEquals(batchBelongsToCaller({ id: "batch-b", organizationId: ORG_B }, ORG_A), false);
  assertEquals(batchBelongsToCaller(null, ORG_A), false);
});

Deno.test("record helpers mirror strict belongsToOrg for stamped, unstamped and platform records", () => {
  setStrictOrgIsolationForTests(true);
  try {
    assertEquals(recordInTenantScope({ organizationId: ORG_A }, ORG_A), true);
    assertEquals(recordInTenantScope({ organizationId: ORG_B }, ORG_A), false);
    assertEquals(recordInTenantScope({ organizationId: "roam-default-org" }, ORG_A), false);
    assertEquals(recordInTenantScope({ id: "legacy" }, ORG_A), false);
    assertEquals(recordInTenantScope({ organizationId: ORG_B }, null), true);
    assertEquals(recordInTenantScope({ id: "legacy" }, null), true);
    assertEquals(otherTenantRecord({ organizationId: ORG_B }, ORG_A), true);
    assertEquals(otherTenantRecord({ id: "legacy" }, ORG_A), true);
    assertEquals(otherTenantRecord(null, ORG_A), false);
  } finally {
    setStrictOrgIsolationForTests(false);
  }
});

// ---------------------------------------------------------------------------
// Permission middleware
// ---------------------------------------------------------------------------

function user(role: RbacUser["resolvedRole"], organizationId: string | null = ORG_A): RbacUser {
  return {
    userId: "user-1",
    email: "u@roam.test",
    rawRole: role,
    resolvedRole: role,
    organizationId,
  };
}

function exportApp(rbacUser: RbacUser | undefined) {
  const app = new Hono<{ Variables: { rbacUser: RbacUser } }>();
  if (rbacUser) {
    app.use("*", async (c, next) => {
      c.set("rbacUser", rbacUser);
      await next();
    });
  }
  app.post("/trips/export", requirePermission("data.export"), (c) => c.json({ ok: true }));
  return app;
}

Deno.test("exports: owner, manager and accountant with data.export are allowed", async () => {
  for (const role of ["fleet_owner", "fleet_manager", "fleet_accountant"] as const) {
    const res = await exportApp(user(role)).request("/trips/export", { method: "POST" });
    assertEquals(res.status, 200, `${role} should export`);
  }
});

Deno.test("exports: viewer and driver without data.export are refused 403", async () => {
  for (const role of ["fleet_viewer", "driver"] as const) {
    const res = await exportApp(user(role)).request("/trips/export", { method: "POST" });
    assertEquals(res.status, 403, `${role} must be refused`);
  }
});

Deno.test("exports: missing user context is refused 401", async () => {
  const res = await exportApp(undefined).request("/trips/export", { method: "POST" });
  assertEquals(res.status, 401);
});

// ---------------------------------------------------------------------------
// Route wiring (the rules above must be used by the actual handlers)
// ---------------------------------------------------------------------------

Deno.test("bulk delete routes validate the company before preview or delete", () => {
  const preview = routeSource(residual, "post", "/make-server-37f42386/bulk-delete-preview");
  assert(preview.includes("scopeBulkDeleteRows"), "bulk preview must scope rows");
  assert(preview.includes("getOrgId(c)"), "bulk preview must use the session company");
  assert(preview.includes("Forbidden"), "bulk preview must refuse other-company prefixes");

  const execute = routeSource(residual, "post", "/make-server-37f42386/bulk-delete-execute");
  assert(execute.includes("validateBulkDeleteKeys"), "bulk execute must validate keys");
  assert(execute.includes("values.push"), "bulk execute must read values before deleting");
  const checkAt = execute.indexOf("validateBulkDeleteKeys");
  const deleteAt = execute.indexOf("kv.mdel(keys.slice");
  assert(checkAt >= 0 && deleteAt > checkAt, "bulk execute must validate before any kv.mdel");
  assert(execute.includes("Forbidden"), "bulk execute must return 403");
});

Deno.test("batch delete preview and cascade require the caller's batch and return 404 otherwise", () => {
  const preview = routeSource(residual, "get", "/make-server-37f42386/batches/:id/delete-preview");
  assert(preview.includes("batchBelongsToCaller"));
  assert(preview.includes("Batch ${batchId} not found"));
  assert(/if\s*\(\s*!batchBelongsToCaller\(batchRecord, orgId\)\)/.test(preview));
  const previewCheck = preview.indexOf("batchBelongsToCaller");
  const previewRead = preview.indexOf('listByBatch("trips"');
  assert(previewCheck >= 0 && previewRead > previewCheck, "preview must check batch before reading rows");

  const remove = routeSource(residual, "delete", "/make-server-37f42386/batches/:id");
  assert(remove.includes("batchBelongsToCaller"));
  assert(/if\s*\(\s*!batchBelongsToCaller\(batchRecord, orgId\)\)/.test(remove));
  const removeCheck = remove.indexOf("batchBelongsToCaller");
  const removeCascade = remove.indexOf("deleteCanonicalLedgerByBatchId");
  assert(removeCheck >= 0 && removeCascade > removeCheck, "delete must check batch before cascade");
  assert(remove.includes("not found"), "other-company batch must look missing");

  const patch = routeSource(residual, "patch", "/make-server-37f42386/batches/:id");
  assert(!patch.includes('error: "Forbidden"'), "other-company batch patch must not reveal with 403");
  assert(
    /if\s*\(!belongsToOrg\(existing as Record<string, unknown>, c\)\)\s*\{\s*return c\.json\(\{ error: "Batch not found" \}, 404\)/.test(patch),
    "other-company batch patch returns 404",
  );
});

Deno.test("trip and ledger exports require data.export", () => {
  const trips = routeSource(residual, "post", "/make-server-37f42386/trips/export");
  assert(trips.includes("requirePermission('data.export')"));
  assert(ledgerEntriesSource.includes('requirePermission("data.export")'));
  const ledgerExport = ledgerEntriesSource.slice(
    ledgerEntriesSource.indexOf('"/make-server-37f42386/ledger/export"'),
  );
  assert(ledgerExport.includes('requirePermission("data.export")'));
});

Deno.test("trip routes derive the company from the session, never the body", () => {
  assert(!residual.includes("organizationId || rbacOrgId"), "body org must not override session org");
  const search = routeSource(residual, "post", "/make-server-37f42386/trips/search");
  const exported = routeSource(residual, "post", "/make-server-37f42386/trips/export");
  const stats = routeSource(residual, "post", "/make-server-37f42386/trips/stats");
  assert(search.includes("orgFromTripRequest"));
  assert(exported.includes("orgFromTripRequest"));
  assert(stats.includes("orgFromTripRequest"));
});

Deno.test("reset-by-date refuses other-company keys and scopes date queries", () => {
  const reset = routeSource(residual, "post", "/make-server-37f42386/reset-by-date");
  assert(reset.includes("validateBulkDeleteKeys"), "direct keys must be tenant-validated");
  assert(reset.includes('error: "Forbidden" }, scopeCheck.status'));
  assert(reset.includes('query.eq("value->>organizationId", orgId)'), "date queries must be org-scoped");
  const previewReset = routeSource(residual, "post", "/make-server-37f42386/preview-reset");
  assert(previewReset.includes('batchQuery.eq("value->>organizationId", orgId)'));
  assert(previewReset.includes('query.eq("value->>organizationId", orgId)'));
});

Deno.test("ledger delete-by-source checks the ledger rows belong to the caller", () => {
  const route = routeSource(residual, "post", "/make-server-37f42386/ledger/delete-by-source");
  assert(route.includes('from("ledger_entries")'));
  assert(route.includes("organization_id"));
  assert(route.includes("Forbidden"));
  const checkAt = route.indexOf("Forbidden");
  const deleteAt = route.indexOf("deleteCanonicalLedgerBySource");
  assert(checkAt >= 0 && deleteAt > checkAt, "org check must run before deleting ledger rows");
});

const guardedIdRoutes: Array<{ name: string; method: string; path: string; needs: string[] }> = [
  {
    name: "POST /trips refuses overwriting another company's trip ids",
    method: "post",
    path: "/make-server-37f42386/trips",
    needs: ["existingTrips.some", "otherTenantRecord"],
  },
  {
    name: "DELETE /trips scopes the wipe and ledger cleanup",
    method: "delete",
    path: "/make-server-37f42386/trips",
    needs: ['deleteQuery.eq("value->>organizationId", orgId)', 'wipeQuery.eq("organization_id", orgId)', "ledger_entries"],
  },
  {
    name: "DELETE /trips/:id refuses another company's trip",
    method: "delete",
    path: "/make-server-37f42386/trips/:id",
    needs: ["!existing || !belongsToOrg"],
  },
  {
    name: "POST /transactions refuses overwriting another company's transaction",
    method: "post",
    path: "/make-server-37f42386/transactions",
    needs: ["otherTenantRecord(previousTransaction", "Transaction not found"],
  },
  {
    name: "POST /drivers refuses overwriting another company's driver",
    method: "post",
    path: "/make-server-37f42386/drivers",
    needs: ["existingDriver", "otherTenantRecord"],
  },
  {
    name: "driver and vehicle metrics refuse other-company ids",
    method: "post",
    path: "/make-server-37f42386/driver-metrics",
    needs: ["existingMetrics", "otherTenantRecord"],
  },
  {
    name: "DELETE /vehicles/:id checks ownership",
    method: "delete",
    path: "/make-server-37f42386/vehicles/:id",
    needs: ["!existing || !belongsToOrg", "Vehicle not found"],
  },
  {
    name: "mileage adjustments upsert/delete check ownership",
    method: "delete",
    path: "/make-server-37f42386/mileage-adjustments/:id",
    needs: ["!existing || !belongsToOrg", "Adjustment not found"],
  },
  {
    name: "POST /batches refuses overwriting another company's batch",
    method: "post",
    path: "/make-server-37f42386/batches",
    needs: ["existingBatch", "otherTenantRecord"],
  },
  {
    name: "fixed expenses upsert/delete check ownership",
    method: "delete",
    path: "/make-server-37f42386/fixed-expenses/:vehicleId/:id",
    needs: ["!existing || !belongsToOrg", "Fixed expense not found"],
  },
  {
    name: "odometer current/ledger check vehicle ownership",
    method: "get",
    path: "/make-server-37f42386/odometer/current/:vehicleId",
    needs: ["denyOtherTenantVehicle"],
  },
  {
    name: "odometer backfill refuses another company body org",
    method: "post",
    path: "/make-server-37f42386/odometer/backfill",
    needs: ["requestedOrg && requestedOrg !== callerOrg", "Forbidden"],
  },
  {
    name: "odometer-history delete checks the reading and vehicle ownership",
    method: "delete",
    path: "/make-server-37f42386/odometer-history/:id",
    needs: ['fleetTable("odometer_readings")', "organization_id", "denyOtherTenantVehicle"],
  },
  {
    name: "PATCH /anchors/:id checks ownership before change",
    method: "patch",
    path: "/make-server-37f42386/anchors/:id",
    needs: ["requireAuth()", "!entry || !belongsToOrg"],
  },
  {
    name: "fuel disputes upsert/delete check ownership",
    method: "delete",
    path: "/make-server-37f42386/fuel-disputes/:id",
    needs: ["requireAuth()", "denyMissingOrOtherTenant"],
  },
  {
    name: "equipment delete checks ownership",
    method: "delete",
    path: "/make-server-37f42386/equipment/:vehicleId/:id",
    needs: ["denyMissingOrOtherTenant"],
  },
  {
    name: "templates upsert refuses other-company overwrite",
    method: "post",
    path: "/make-server-37f42386/templates",
    needs: ["denyOtherTenantOverwrite"],
  },
  {
    name: "check-ins post/review/delete are authenticated and scoped",
    method: "post",
    path: "/make-server-37f42386/check-ins",
    needs: ["requireAuth()", "denyOtherTenantOverwrite"],
  },
  {
    name: "check-ins review checks the record belongs to caller",
    method: "post",
    path: "/make-server-37f42386/check-ins/review",
    needs: ["requireAuth()", "!checkIn || !belongsToOrg"],
  },
  {
    name: "check-ins delete checks ownership",
    method: "delete",
    path: "/make-server-37f42386/check-ins/:id",
    needs: ["requireAuth()", "denyMissingOrOtherTenant"],
  },
  {
    name: "fleet sync requires a session company and refuses other-company ids",
    method: "post",
    path: "/make-server-37f42386/fleet/sync",
    needs: [
      "requireAuth({ requireOrg: true })",
      "existingDrivers",
      "existingVehicles",
      "existingTrips",
      "organization_metrics:${syncOrgId}",
      "import_metadata:${syncOrgId}",
      "import_insights:${syncOrgId}",
    ],
  },
  {
    name: "admin fuel scans/fixes require auth, backfill permission and scope rows",
    method: "get",
    path: "/make-server-37f42386/admin/scan-corrupted-types",
    needs: ['requireAuth()', 'requirePermission("data.backfill")', "recordInTenantScope"],
  },
  {
    name: "admin corrupted-type fix validates entry ids and refuses other company",
    method: "post",
    path: "/make-server-37f42386/admin/fix-corrupted-types",
    needs: ['requireAuth()', "validateBulkDeleteKeys", "Forbidden"],
  },
  {
    name: "unverified vendor transaction create checks transaction ownership",
    method: "post",
    path: "/make-server-37f42386/unverified-vendors",
    needs: ["requireAuth()", "!transaction || !belongsToOrg"],
  },
  {
    name: "unverified vendor resolve checks vendor ownership",
    method: "put",
    path: "/make-server-37f42386/unverified-vendors/:id/resolve",
    needs: ["requireAuth()", "!vendor || !belongsToOrg", "denyLinkedTransactionsOutsideTenant"],
  },
  {
    name: "unverified vendor create-station checks vendor ownership and linked transactions",
    method: "post",
    path: "/make-server-37f42386/unverified-vendors/:id/create-station",
    needs: ["requireAuth()", "!vendor || !belongsToOrg", "denyLinkedTransactionsOutsideTenant"],
  },
  {
    name: "unverified vendor delete checks vendor ownership and linked transactions",
    method: "delete",
    path: "/make-server-37f42386/unverified-vendors/:id",
    needs: ["requireAuth()", "!existingVendor || !belongsToOrg", "denyLinkedTransactionsOutsideTenant"],
  },
  {
    name: "unverified vendor transaction resolve checks vendor and transaction",
    method: "put",
    path: "/make-server-37f42386/unverified-vendors/:vendorId/transactions/:txId/resolve",
    needs: ["requireAuth()", "!vendor || !belongsToOrg", "!transaction || !belongsToOrg"],
  },
  {
    name: "upload allows signed-in company uploads and refuses anonymous form company/source",
    method: "post",
    path: "/make-server-37f42386/upload",
    needs: [
      "requireAuth({ allowAnon: true })",
      "if (!callerOrg && (formOrgId || sourceId))",
      "callerOrg && formOrgId && formOrgId !== callerOrg",
    ],
  },
  {
    name: "global backfills are restricted to platform owner",
    method: "post",
    path: "/make-server-37f42386/backfill-org-ids",
    needs: ["hasPlatformOwnerAccess(rbacUser)", "platform owner required"],
  },
  {
    name: "global KV org backfill is restricted to platform owner",
    method: "post",
    path: "/make-server-37f42386/admin/kv/backfill-org-ids",
    needs: ["hasPlatformOwnerAccess(rbacUser)", "platform owner required"],
  },
  {
    name: "legacy ledger purge is restricted to platform owner",
    method: "post",
    path: "/make-server-37f42386/ledger/purge-legacy-all",
    needs: ["hasPlatformOwnerAccess(rbacUser)", "platform owner required"],
  },
  {
    name: "fuel vehicle assignment backfill only scans caller's vehicles",
    method: "post",
    path: "/make-server-37f42386/admin/backfill-fuel-vehicle-assignments",
    needs: ['filterByOrg((await kv.getByPrefix("vehicle:")) || [], c)'],
  },
  {
    name: "fuel wallet-credit backfill only scans caller's transactions",
    method: "post",
    path: "/make-server-37f42386/fuel/backfill-wallet-credits",
    needs: ["filterByOrg(await kv.getByPrefix('transaction:'), c)"],
  },
  {
    name: "fuel rideshare backfill only scans caller's transactions",
    method: "post",
    path: "/make-server-37f42386/fuel/backfill-rideshare-payment-source",
    needs: ["filterByOrg(await kv.getByPrefix('transaction:'), c)"],
  },
  {
    name: "canonical ledger backfill scopes trips and fuel to caller",
    method: "post",
    path: "/make-server-37f42386/ledger/canonical-backfill",
    needs: [
      "filterByOrg(await kv.getByPrefix('trip:'), c)",
      "filterByOrg(await kv.getByPrefix('fuel_entry:'), c)",
      "filterByOrg(await kv.getByPrefix('transaction:'), c)",
    ],
  },
];

for (const item of guardedIdRoutes) {
  Deno.test(`tenant guard wired: ${item.name}`, () => {
    const source = routeSource(residual, item.method, item.path);
    for (const needle of item.needs) {
      assert(source.includes(needle), `${item.method.toUpperCase()} ${item.path} missing ${needle}`);
    }
  });
}

Deno.test("financials are stored and read under the caller's company key", () => {
  const getRoute = routeSource(residual, "get", "/make-server-37f42386/financials");
  assert(getRoute.includes("const key = orgId ? `organization_metrics:${orgId}` : \"organization_metrics:current\""));
  assert(!getRoute.includes('|| await kv.get("organization_metrics:current")'), "no cross-company fallback");
  const postRoute = routeSource(residual, "post", "/make-server-37f42386/financials");
  assert(postRoute.includes("requireAuth({ allowAnon: true })"));
  assert(postRoute.includes("organization_metrics:${orgId}"), "company owner writes their own key");
});

Deno.test("handover check-in: a driver files only as themselves; staff may file for any driver", () => {
  const own = ["user-ann", "drv-ann"];
  assertEquals(checkInDriverAllowed(true, own, "drv-ann"), true);
  assertEquals(checkInDriverAllowed(true, own, "user-ann"), true);
  assertEquals(checkInDriverAllowed(true, own, "drv-bob"), false);
  assertEquals(checkInDriverAllowed(true, own, ""), false);
  assertEquals(checkInDriverAllowed(true, own, undefined), false);
  assertEquals(checkInDriverAllowed(false, [], "drv-bob"), true);

  const route = routeSource(residual, "post", "/make-server-37f42386/check-ins");
  assert(route.includes("checkInDriverAllowed(true"), "check-in route must check the driver's own ids");
  assert(route.includes("You can only send a handover for yourself"));
  assert(
    route.indexOf("checkInDriverAllowed(true") < route.indexOf("kv.set(key, stamped)"),
    "driver check must run before the check-in is saved",
  );
});
