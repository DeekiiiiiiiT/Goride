/**
 * Rush rollout admin RBAC + service line sync.
 * Run: deno test --no-check rush_rollout_admin.test.ts (from this directory)
 */
/// <reference lib="deno.ns" />
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  applyOrgServiceLines,
  canMutateFeatureFlag,
  isRushRolloutFlag,
  parseServiceLinesInput,
  primaryBusinessTypeFromServiceLines,
  pickRushModules,
} from "./rush_rollout_admin.ts";
import { planRefusal } from "./plan_refusal.ts";
import { canChangePlans } from "./plan_routes.ts";
import { rushModuleOverridesForServiceLines } from "./enterprise_modules.ts";
import type { RbacUser } from "./rbac_middleware.ts";

function user(partial: Partial<RbacUser> & Pick<RbacUser, "resolvedRole" | "rawRole">): RbacUser {
  return {
    userId: "u1",
    email: "t@example.com",
    organizationId: "org-a",
    ...partial,
  };
}

Deno.test("isRushRolloutFlag identifies rush rollout keys", () => {
  assertEquals(isRushRolloutFlag("rush_ui"), true);
  assertEquals(isRushRolloutFlag("strict_auth"), false);
});

Deno.test("fleet_owner cannot mutate rush rollout flags", () => {
  const fleetOwner = user({ resolvedRole: "fleet_owner", rawRole: "fleet_owner", organizationId: "org-a" });
  const result = canMutateFeatureFlag(fleetOwner, "rush_courier_link");
  assertEquals(result.allowed, false);
});

Deno.test("platform_support cannot mutate rush rollout flags", () => {
  const support = user({ resolvedRole: "platform_support", rawRole: "platform_support" });
  const result = canMutateFeatureFlag(support, "rush_trip_projection");
  assertEquals(result.allowed, false);
});

Deno.test("platform_owner can mutate rush rollout flags", () => {
  const owner = user({ resolvedRole: "platform_owner", rawRole: "platform_owner" });
  const result = canMutateFeatureFlag(owner, "rush_trip_projection");
  assertEquals(result.allowed, true);
});

Deno.test("only the platform owner and support can change a switch, whatever the company role is called", () => {
  const roles: Array<[RbacUser["resolvedRole"], string, boolean]> = [
    ["platform_owner", "platform_owner", true], ["platform_owner", "superadmin", true], ["platform_support", "platform_support", true],
    ["platform_analyst", "platform_analyst", false], ["platform_catalog_editor", "platform_catalog_editor", false],
    ["fleet_owner", "fleet_owner", false], ["fleet_owner", "admin", false], ["fleet_manager", "manager", false],
    ["fleet_accountant", "fleet_accountant", false], ["fleet_viewer", "viewer", false], ["driver", "driver", false], ["unassigned", "fleet_admin", false],
  ];
  for (const [resolvedRole, rawRole, allowed] of roles) {
    for (const flag of ["strict_org_filter", "strict_org_isolation", "recon_v2"]) {
      assertEquals(canMutateFeatureFlag(user({ resolvedRole, rawRole }), flag).allowed, allowed, `${rawRole} ${flag}`);
    }
  }
});

Deno.test("fleet_owner cannot change a switch, not even for their own company", () => {
  const fleetOwner = user({ resolvedRole: "fleet_owner", rawRole: "fleet_owner", organizationId: "org-a" });
  const result = canMutateFeatureFlag(fleetOwner, "strict_org_filter");
  assertEquals(result.allowed, false);
  assertEquals(result.reason, "Only the platform owner and support can change feature switches.");
});

Deno.test("platform_support can change a switch that is not a rush rollout one", () => {
  const support = user({ resolvedRole: "platform_support", rawRole: "platform_support" });
  assertEquals(canMutateFeatureFlag(support, "strict_org_filter").allowed, true);
});

Deno.test("parseServiceLinesInput validates lines", () => {
  assertEquals(parseServiceLinesInput(["rideshare", "rush_delivery"]), ["rideshare", "rush_delivery"]);
  assertEquals(parseServiceLinesInput(["invalid"]), null);
  assertEquals(parseServiceLinesInput([]), null);
});

Deno.test("primaryBusinessTypeFromServiceLines", () => {
  assertEquals(primaryBusinessTypeFromServiceLines(["rideshare"]), "rideshare");
  assertEquals(primaryBusinessTypeFromServiceLines(["rush_delivery"]), "delivery");
  assertEquals(primaryBusinessTypeFromServiceLines(["rideshare", "rush_delivery"]), "rideshare");
});

Deno.test("rushModuleOverridesForServiceLines enables all rush keys when delivery selected", () => {
  const mods = rushModuleOverridesForServiceLines(["rideshare", "rush_delivery"], {});
  assertEquals(mods.rush_couriers, true);
  assertEquals(mods.rush_deliveries, true);
  assertEquals(mods.rush_courier_settlements, true);
  assertEquals(pickRushModules(mods).rush_supply_health, true);
});

Deno.test("rushModuleOverridesForServiceLines disables rush keys without delivery", () => {
  const mods = rushModuleOverridesForServiceLines(["rideshare"], { rush_couriers: true });
  assertEquals(mods.rush_couriers, false);
});

Deno.test("a company's services change through the one database step, and its 'no' comes back in words", async () => {
  const sent: unknown[] = [];
  const db = (answer: { data: unknown; error: unknown }, unread: unknown = null) => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: unread ? null : { enabled_modules: { other: true } }, error: unread }) }) }) }),
    rpc: (fn: string, args: Record<string, unknown>) => (sent.push([fn, args.p_lines, args.p_may_not, (args.p_modules as Record<string, boolean>).other]), Promise.resolve(answer)),
  }) as never;
  const saved = { serviceLines: ["rideshare", "rental"], businessType: "rideshare", enabledModules: {}, dueOn: null };
  assertEquals(await applyOrgServiceLines(db({ data: saved, error: null }), "o", ["rideshare", "rental"], "Roam", "Ask Roam"), saved);
  assertEquals(sent, [["svc_plan_set_lines", ["rideshare", "rental"], "Ask Roam", true]]);
  const no = await applyOrgServiceLines(db({ data: null, error: { message: "PLAN:stuck", details: "Close every rental first." } }), "o", ["rideshare"], "Roam").catch((e) => e);
  const said = planRefusal(no);
  assertEquals([said?.status, said?.body.error], [409, "Close every rental first."]);
  assertEquals(planRefusal({ message: "PLAN:not_allowed", details: "x" })?.status, 403);
  // The switches couldn't be read: nothing is saved over them.
  sent.length = 0;
  const unread = await applyOrgServiceLines(db({ data: saved, error: null }, { message: "down" }), "o", ["rideshare"], "Roam").catch((e) => e);
  assertEquals([unread.message, sent.length], ["down", 0]);
});

Deno.test("only Roam's package editors may change a package, a price or a company's plan", () => {
  for (const role of ["platform_owner", "superadmin", "fleet_admin"]) assertEquals(canChangePlans({ role, roles: [] } as never), true, role);
  for (const role of ["fleet_ops", "fleet_support", "fleet_analyst", "fleet_viewer", "platform_support", "platform_analyst", ""]) assertEquals(canChangePlans({ role, roles: [role] } as never), false, role);
});
