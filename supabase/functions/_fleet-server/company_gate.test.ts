/**
 * No company, no company data. Run: deno test --no-check company_gate.test.ts
 */
/// <reference lib="deno.ns" />
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { Context } from "npm:hono@4.3.11";
import { companyGate, routePathOf } from "./company_gate.ts";
import { getRoles } from "./product_admin_guard.ts";
import { belongsToOrg, filterByOrg, filterRecordsByOrganizationId, seesEveryCompany } from "./org_scope.ts";

const nobody = { organizationId: null, rawRole: "", resolvedRole: "unassigned", trustedRoles: [] as string[] };
const loneDriver = { ...nobody, rawRole: "driver", resolvedRole: "driver", trustedRoles: ["driver"] };
const P = "/make-server-37f42386";

Deno.test("a login with no company is refused on company data", () => {
  for (const path of [
    `${P}/dashboard/stats`, `${P}/budgets`, `${P}/fuel-disputes`, `${P}/batches`, `${P}/driver-metrics`,
    `${P}/admin/station-gate-evidence`, `${P}/fleet-admin/customers`, `${P}/scan-receipt`, `${P}/upload`,
    "/fleet-fuel/fuel-entries", "/fleet-toll/toll-info", "/fleet-ops/maintenance-logs", "/fleet-pay/anything",
    `${P}/some-route-added-next-year`,
  ]) {
    for (const caller of [nobody, loneDriver]) {
      assertEquals(companyGate(caller, "GET", path, false), "needs_company", path);
      assertEquals(companyGate(caller, "POST", path, true), "needs_company", path);
    }
  }
});

Deno.test("joining a company and own-account steps stay open", () => {
  for (const [method, path] of [
    ["POST", `${P}/fleet-owner/provision`], ["GET", `${P}/workforce/invites/mine`],
    ["POST", `${P}/workforce/invites/accept`], ["POST", `${P}/workforce/invites/abc-1/accept`],
    ["POST", `${P}/workforce/join-requests`], ["GET", `${P}/fleet-tag/lookup/roam`],
    ["GET", `${P}/driver-roam-tag/me`], ["POST", `${P}/update-password`], ["GET", `${P}/check-ins/eligibility`],
    ["GET", `${P}/team/access`], ["GET", `${P}/team/staff/invites/mine`], ["POST", `${P}/team/staff/invites/accept`],
    ["POST", `${P}/team/ownership-transfer/t1/accept`], ["POST", `${P}/fleet-admin/staff/accept`],
  ] as const) assertEquals(companyGate(loneDriver, method, path, false), "allow", path);
});

Deno.test("only the exact address and method is open", () => {
  assertEquals(companyGate(loneDriver, "GET", `${P}/workforce/invites`, false), "needs_company");
  assertEquals(companyGate(loneDriver, "GET", `${P}/workforce/join-requests`, false), "needs_company");
  assertEquals(companyGate(loneDriver, "POST", `${P}/workforce/invites/a/b/accept`, false), "needs_company");
  assertEquals(companyGate(loneDriver, "GET", `${P}/vehicles/ping`, false), "needs_company");
  assertEquals(companyGate(loneDriver, "GET", `${P}/team/staff`, false), "needs_company");
  assertEquals(companyGate(loneDriver, "POST", `${P}/team/staff/invites`, false), "needs_company");
});

Deno.test("Roam staff with no company need two-step; inside a company they work as before", () => {
  const owner = { ...nobody, rawRole: "platform_owner", resolvedRole: "platform_owner" };
  assertEquals(companyGate(owner, "GET", `${P}/trips`, false), "needs_two_step");
  assertEquals(companyGate(owner, "GET", `${P}/trips`, true), "allow");
  assertEquals(companyGate({ ...owner, organizationId: "o1" }, "GET", `${P}/trips`, false), "allow");
});

Deno.test("product staff reach only their admin areas", () => {
  const staff = { ...nobody, trustedRoles: ["fleet_admin_viewer", "dash_admin"] };
  assertEquals(companyGate(staff, "GET", `${P}/fleet-admin/customers`, false), "allow");
  assertEquals(companyGate(staff, "GET", `${P}/trips`, true), "needs_company");
});

Deno.test("addresses are read the same through every server name", () => {
  assertEquals(routePathOf("/functions/v1/fleet-core/make-server-37f42386/ping"), "/ping");
  assertEquals(routePathOf("/fleet-ops/ping/"), "/ping");
  assertEquals(routePathOf("/make-server-37f42386/fleet-admin/drivers"), "/fleet-admin/drivers");
  assertEquals(routePathOf("/fleet-tag/me"), "/fleet-tag/me");
});

Deno.test("an admin role a person wrote on their own profile is ignored", () => {
  assertEquals(getRoles({ app_metadata: {}, user_metadata: { role: "fleet_admin" } } as Parameters<typeof getRoles>[0]), []);
  assertEquals(getRoles({ app_metadata: { role: "fleet_admin" } }), ["fleet_admin"]);
});

Deno.test("scope helpers give a caller with no company nothing", () => {
  const rows = [{ id: "1", organizationId: "a" }, { id: "2" }];
  const ctx = (user: unknown) => ({ get: (k: string) => (k === "rbacUser" ? user : undefined) }) as unknown as Context;
  const staff = ctx({ userId: "s", resolvedRole: "platform_owner", rawRole: "platform_owner", organizationId: null });
  for (const c of [ctx(undefined), ctx(null), ctx({ userId: "d", resolvedRole: "driver", rawRole: "driver", organizationId: null })]) {
    assertEquals(filterByOrg(rows, c), []);
    assertEquals(belongsToOrg(rows[0], c), false);
    assertEquals(seesEveryCompany(c), false);
  }
  assertEquals(filterByOrg(rows, staff).length, 2);
  assertEquals(belongsToOrg(rows[0], staff), true);
  assertEquals(filterRecordsByOrganizationId(rows, ""), []);
});
