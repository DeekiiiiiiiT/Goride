/**
 * Dominion's strongest tools: owner or the matching right, always with the two-step login.
 * Run: deno test --no-check --allow-read --allow-env dominion_gates.test.ts
 */
/// <reference lib="deno.ns" />
import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type Context, Hono } from "npm:hono@4.3.11";
import {
  dominionNeedBlock,
  everyCompanyDataBlock,
  isOurRedirect,
  protectedOwnerBlock,
  requirePlatformOwner,
} from "./dominion_gates.ts";
import type { RbacUser } from "./rbac_middleware.ts";

const token = (aal: string) => `Bearer ${btoa("{}")}.${btoa(JSON.stringify({ aal, sub: "u1" }))}.sig`;
const person = (role: string, organizationId: string | null = null) =>
  ({ userId: "u1", email: "u1@local.test", rawRole: role, resolvedRole: role, organizationId }) as RbacUser;

async function ask(user: RbacUser | null, aal: string, check: (c: Context) => Response | null): Promise<number> {
  const app = new Hono();
  app.get("/x", (c) => {
    if (user) c.set("rbacUser" as never, user as never);
    return check(c) ?? c.text("ok");
  });
  return (await app.request("/x", { headers: { Authorization: token(aal) } })).status;
}

Deno.test("owner-only tools refuse support staff and fleet owners, and need two-step", async () => {
  const run = async (user: RbacUser, aal: string) => {
    const app = new Hono();
    app.use("*", async (c, next) => {
      c.set("rbacUser" as never, user as never);
      await next();
    });
    app.get("/x", requirePlatformOwner(), (c) => c.text("ok"));
    return (await app.request("/x", { headers: { Authorization: token(aal) } })).status;
  };
  assertEquals(await run(person("platform_owner"), "aal2"), 200);
  assertEquals(await run(person("platform_owner"), "aal1"), 403);
  assertEquals(await run(person("platform_support"), "aal2"), 403);
  assertEquals(await run(person("fleet_owner", "org-1"), "aal2"), 403);
});

Deno.test("a right lets support in only where Dominion gives support that right", async () => {
  const need = (role: string, right: Parameters<typeof dominionNeedBlock>[2]) =>
    ask(null, "aal2", (c) => dominionNeedBlock(c, person(role), right));
  assertEquals(await need("platform_support", "tolls.edit"), 200);
  assertEquals(await need("platform_support", "stations.edit"), 200);
  assertEquals(await need("platform_analyst", "tolls.edit"), 403);
  assertEquals(await need("platform_support", "staff.manage"), 403);
  assertEquals(await need("platform_owner", "staff.manage"), 200);
});

Deno.test("wiping data: a company owner on their own company, Roam only as the owner with two-step", async () => {
  assertEquals(await ask(person("fleet_owner", "org-1"), "aal1", everyCompanyDataBlock), 200);
  assertEquals(await ask(person("fleet_owner"), "aal1", everyCompanyDataBlock), 403);
  assertEquals(await ask(person("platform_support"), "aal2", everyCompanyDataBlock), 403);
  assertEquals(await ask(person("platform_owner"), "aal1", everyCompanyDataBlock), 403);
  assertEquals(await ask(person("platform_owner"), "aal2", everyCompanyDataBlock), 200);
});

Deno.test("nobody but the owner themselves may touch the owner's login", async () => {
  const owner = { id: "owner", app_metadata: { role: "platform_owner" } };
  const pretend = { id: "x", app_metadata: {}, user_metadata: { role: "platform_owner" } };
  assertEquals(await ask(null, "aal2", (c) => protectedOwnerBlock(c, "someone", owner)), 403);
  assertEquals(await ask(null, "aal2", (c) => protectedOwnerBlock(c, "owner", owner)), 200);
  assertEquals(await ask(null, "aal2", (c) => protectedOwnerBlock(c, "someone", { id: "driver" })), 200);
  assertEquals(await ask(null, "aal2", (c) => protectedOwnerBlock(c, "someone", pretend)), 200);
});

Deno.test("a reset email may only point at our own sites", () => {
  for (const ok of [
    "https://roamdominion.co/reset-password", "https://courier.roamrush.app/reset-password",
    "https://www.roamfleet.co/x", "http://localhost:3002/reset-password",
  ]) assertEquals(isOurRedirect(ok), true, ok);
  for (const bad of [
    "https://evil.example/reset", "https://roamdominion.co.evil.example/", "https://evilroamdominion.co/",
    "http://roamdominion.co/", "https://roamdominion.co@evil.example/", "javascript:alert(1)", "//evil.example", "",
  ]) assertEquals(isOurRedirect(bad), false, bad);
});

Deno.test("every strong Dominion route asks for more than staff", async () => {
  const read = async (name: string) =>
    (await Deno.readTextFile(new URL(`./${name}`, import.meta.url))).replaceAll("\r\n", "\n");
  const mono = await read("register_residual_monolith_routes.tsx");
  const routeBody = (start: string) => {
    const at = mono.indexOf(start);
    if (at < 0) throw new Error(`route not found: ${start}`);
    return mono.slice(at, at + 1500).split("\n  });")[0];
  };
  const P = `"/make-server-37f42386/`;
  for (const [route, gate] of [
    [`app.get(${P}admin/audit-log"`, "requirePlatformOwner()"],
    [`app.post(${P}admin/set-password"`, "requirePlatformOwner()"],
    [`app.get(${P}admin/export-data"`, `verifySuperadmin(c, "owner")`],
    [`app.post(${P}admin/terminate-all-sessions"`, `verifySuperadmin(c, "owner")`],
    [`app.post(${P}admin/migrate-product-lines"`, `verifySuperadmin(c, "owner")`],
    [`app.post(${P}admin/migrate-platform-settings"`, `verifySuperadmin(c, "owner")`],
    [`app.put(${P}admin/ledger-config/:businessType"`, `verifyLedgerAccess(c, "owner")`],
    [`app.post(${P}admin/toll-stations"`, `verifySuperadmin(c, "tolls.edit")`],
    [`app.put(${P}admin/toll-stations/:id"`, `verifySuperadmin(c, "tolls.edit")`],
    [`app.delete(${P}admin/toll-stations/:id"`, `verifySuperadmin(c, "tolls.edit")`],
    [`app.post(${P}admin/reset-password"`, `dominionNeedBlock(c, caller, "staff.manage")`],
    [`app.post(${P}admin/force-logout"`, `dominionNeedBlock(c, caller, "staff.manage")`],
    [`app.post(${P}admin/toggle-suspend"`, `dominionNeedBlock(c, caller, "staff.manage")`],
    [`app.post(${P}preview-reset"`, "everyCompanyDataBlock(c)"],
    [`app.post(${P}reset-by-date"`, "everyCompanyDataBlock(c)"],
    [`app.post(${P}bulk-delete-preview"`, "everyCompanyDataBlock(c)"],
    [`app.post(${P}bulk-delete-execute"`, "everyCompanyDataBlock(c)"],
  ]) assertStringIncludes(routeBody(route), gate, route);
  // supabase-js admin.signOut() wants the person's own token, so with an id it does nothing.
  assertEquals(/auth\.admin\.signOut\(/.test(mono), false);

  const migrate = await read("fleet_migrate_routes.ts");
  assertEquals(migrate.split("requireAuth(),").length, migrate.split("requirePlatformOwner(),").length);
  assertStringIncludes(await read("api_command_center.tsx"), "platformMfaRequiredResponse(c, user)");
});
