/**
 * Who may change what in Roam Fleet Admin, and in the fuel tools Dominion staff use: every changing address, called as each role, on the real server routes.
 * Nothing leaves this test: every outside call is answered here.
 * Run: deno test --no-check --allow-read --allow-env --allow-net fleet_admin_look_only.test.ts
 */
/// <reference lib="deno.ns" />
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { Hono } from "npm:hono@4.3.11";

const STUB = "http://stub.test";
Deno.env.set("SUPABASE_URL", STUB);
Deno.env.set("SUPABASE_SECRET_KEYS", JSON.stringify({ default: "sb_secret_test" }));
Deno.env.set("SUPABASE_PUBLISHABLE_KEYS", JSON.stringify({ default: "sb_publishable_test" }));

const OWNERS = ["superadmin", "platform_owner", "fleet_admin"];
const PLATFORM_OWNERS = ["superadmin", "platform_owner"];
const CHANGERS = [...OWNERS, "platform_support", "fleet_ops"];
const LOOK_ONLY = ["platform_analyst", "fleet_admin_viewer"];
const EVERYONE = [...CHANGERS, ...LOOK_ONLY];

const TARGET = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "owner@company.test",
  app_metadata: { role: "fleet_owner" },
  user_metadata: { role: "admin", productLine: "fleet", businessType: "rideshare", accountStatus: "pending_approval" },
  identities: [],
};

const b64 = (v: unknown) => btoa(JSON.stringify(v)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
/** A two-step sign-in carrying these roles. The stub answers "who is this?" from the token itself. */
const bearer = (roles: string[]) => `Bearer ${b64({ alg: "none" })}.${b64({ aal: "aal2", sub: roles.join("+"), roles })}.sig`;

/** People inside a company, with the older role name still saved on their login. The company itself says what they are. */
const COMPANY_PEOPLE: Record<string, string> = {
  fleet_owner: "admin", fleet_manager: "manager", fleet_accountant: "fleet_accountant", fleet_viewer: "viewer",
  enterprise_owner: "admin", driver: "driver",
};
const COMPANY = Object.keys(COMPANY_PEOPLE).map((role) => `company:${role}`);
function companyFacts(url: URL): unknown[] {
  const who = (column: string) => url.searchParams.get(column)?.match(/^eq\.company:(.+)$/)?.[1];
  const table = url.pathname.split("/").pop();
  const owner = who("owner_id"), member = who("user_id");
  if (table === "organizations" && owner?.endsWith("_owner")) return [{ id: TARGET.id, product_line: owner.split("_")[0] }];
  if (table === "user_roles" && member && !member.endsWith("_owner") && member !== "driver") {
    return [{ id: "seat-1", status: "active", scope_id: TARGET.id, granted_at: "2026-01-01", roles: { name: member } }];
  }
  if (table === "fleet_workforce_memberships" && member === "driver") return [{ organization_id: TARGET.id, service_line: "rideshare", status: "active" }];
  return [];
}

/** Changes that reached the database, the sign-in service or the outside world. */
let changes: string[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
globalThis.fetch = (input: string | URL | Request, init?: RequestInit) => {
  const req = new Request(input, init);
  const url = new URL(req.url);
  if (url.pathname === "/auth/v1/user" && req.method === "GET") {
    const { sub, roles } = JSON.parse(atob(req.headers.get("Authorization")!.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return Promise.resolve(json({ id: sub, email: `${sub}@staff.test`, app_metadata: { role: COMPANY_PEOPLE[roles[0].replace("company:", "")] ?? roles[0], roles }, user_metadata: {} }));
  }
  // Asking what the company has is a POST too, but that function can only read.
  if (req.method !== "GET" && req.method !== "HEAD" && url.pathname !== "/rest/v1/rpc/svc_plan_state") changes.push(`${req.method} ${url.pathname}`);
  if (url.pathname === "/auth/v1/admin/users") return Promise.resolve(json({ users: url.searchParams.get("page") === "2" ? [] : [TARGET] }));
  if (url.pathname.startsWith("/auth/v1/admin/users/")) return Promise.resolve(json(TARGET));
  return Promise.resolve(json(req.method === "GET" ? companyFacts(url) : []));
};

// The routes are loaded after the stub is in place, so no client can be built on the real fetch.
const { registerResidualMonolithRoutes } = await import("./register_residual_monolith_routes.tsx");
const { default: fuelApp } = await import("./fuel_controller.tsx");
const core = new Hono();
registerResidualMonolithRoutes(core as unknown as Parameters<typeof registerResidualMonolithRoutes>[0]);

const P = "/make-server-37f42386";
type Address = [method: string, path: string];
const isChange = (r: { method: string }) => ["POST", "PUT", "PATCH", "DELETE"].includes(r.method);
const unique = (list: Address[]) => [...new Map(list.map((a) => [a.join(" "), a])).values()];
const real = (path: string) => path.replace(/:orgId|:userId/g, TARGET.id).replace(/:trackerId/g, "ABC1234").replace(/:[A-Za-z]+(\{[^}]*\})?/g, "x1");

const fleetAdmin = unique(core.routes.filter((r) => isChange(r) && r.path.startsWith(`${P}/fleet-admin/`)).map((r) => [r.method, r.path]));
const settings: Address[] = [["PUT", `${P}/admin/platform-settings`], ["POST", `${P}/admin/terminate-all-sessions`]];
const gasCards = unique(
  fuelApp.routes.filter((r: { method: string; path: string }) => isChange(r) && /\/(jaa-|fuel-cards|fleet-fuel-topups)/.test(r.path)).map((r: { method: string; path: string }) => [r.method, r.path]),
);

async function call(app: { request: (path: string, init: RequestInit) => Response | Promise<Response> }, [method, path]: Address, roles: string[], extra: Record<string, unknown> = {}) {
  changes = [];
  const res = await app.request(real(path), {
    method,
    headers: { ...(roles.length ? { Authorization: bearer(roles) } : {}), "Content-Type": "application/json", "X-Roam-Settings-Segment": "fleet", "X-Product-Line": "fleet" },
    body: JSON.stringify({ reason: "test", email: TARGET.email, userId: TARGET.id, suspend: true, password: "a-long-password", serviceLines: ["rideshare"], trackerId: "ABC1234", vehicleId: "car-1", ...extra }),
  });
  return { status: res.status, text: await res.text(), changes };
}

const quiet = { sanitizeOps: false, sanitizeResources: false };

Deno.test({ name: "look-only roles are refused on every changing Fleet Admin address, and nothing is changed", ...quiet, fn: async () => {
  assert(fleetAdmin.length >= 25, `found only ${fleetAdmin.length} Fleet Admin addresses`);
  assert(gasCards.length >= 20, `found only ${gasCards.length} gas card addresses`);
  const wrong: string[] = [];
  for (const [app, list] of [[core, fleetAdmin], [core, settings], [fuelApp, gasCards]] as const) {
    for (const address of list) {
      // Taking up your own invite is not an admin change: it works from the invite, not from a role.
      if (address[1] === `${P}/fleet-admin/staff/accept`) continue;
      for (const role of LOOK_ONLY) {
        const r = await call(app, address, [role]);
        if (r.status !== 403 || r.changes.length) wrong.push(`${role} ${address.join(" ")} → ${r.status} ${r.changes.join(", ")}`);
      }
    }
  }
  assertEquals(wrong, []);
} });

/** Roles each address accepts. A Fleet Admin address missing here is still covered by the test above. */
const MAY_CHANGE: Record<string, string[]> = {
  "POST /fleet-admin/customers/:userId/approve": CHANGERS,
  "POST /fleet-admin/customers/:userId/reject": CHANGERS,
  "POST /fleet-admin/customers/:userId/suspend": CHANGERS,
  "POST /fleet-admin/customers/:userId/reactivate": CHANGERS,
  "POST /fleet-admin/customers/:userId/sign-out": CHANGERS,
  "DELETE /fleet-admin/customers/:userId": [...OWNERS, "platform_support"],
  "PATCH /fleet-admin/organizations/:orgId/service-lines": CHANGERS,
  "POST /fleet-admin/reset-password": CHANGERS,
  "POST /fleet-admin/force-logout": CHANGERS,
  "POST /fleet-admin/toggle-suspend": CHANGERS,
  "POST /fleet-admin/set-password": [...OWNERS, "platform_support"],
  "POST /fleet-admin/storage/cleanup": CHANGERS,
  "POST /fleet-admin/trackers": CHANGERS,
  "POST /fleet-admin/trackers/:trackerId/move": CHANGERS,
  "POST /fleet-admin/trackers/:trackerId/take-off": CHANGERS,
  "POST /fleet-admin/trackers/:trackerId/connect": CHANGERS,
  "POST /fleet-admin/recon-worker/on": OWNERS,
  "POST /fleet-admin/recon-worker/off": OWNERS,
  "PUT /fleet-admin/toll-platforms": OWNERS,
  "POST /fleet-admin/staff/invite": OWNERS,
  "PATCH /fleet-admin/staff/:userId": OWNERS,
  "DELETE /fleet-admin/staff/:userId": OWNERS,
  "POST /fleet-admin/staff/:userId/resend": OWNERS,
  "DELETE /fleet-admin/staff/:userId/invite": OWNERS,
  "PUT /admin/platform-settings": OWNERS,
  "POST /admin/terminate-all-sessions": PLATFORM_OWNERS,
};

Deno.test({ name: "roles that should change things still can, and only those", ...quiet, fn: async () => {
  const wrong: string[] = [];
  for (const [key, allowed] of Object.entries(MAY_CHANGE)) {
    const [method, path] = key.split(" ");
    assert(core.routes.some((r) => r.method === method && r.path === P + path), `${key} is not a server address`);
    for (const role of EVERYONE) {
      const r = await call(core, [method, P + path], [role]);
      if ((r.status !== 403) !== allowed.includes(role)) wrong.push(`${role} ${key} → ${r.status} ${r.text.slice(0, 120)}`);
    }
  }
  assertEquals(wrong, []);
} });

Deno.test({ name: "gas cards: the owner gets through; on the older addresses support does too", ...quiet, fn: async () => {
  const older = gasCards.filter(([, path]) => /\/(admin\/jaa-promote|jaa-programs|jaa-unmatched|jaa-csv-imports)/.test(path));
  assertEquals(older.length, 9);
  for (const address of gasCards) assert((await call(fuelApp, address, ["platform_owner"])).status !== 403, `owner refused on ${address.join(" ")}`);
  for (const address of older) assert((await call(fuelApp, address, ["platform_support"])).status !== 403, `support refused on ${address.join(" ")}`);
} });

Deno.test({ name: "look-only roles still open the pages, and a changing role on the same login wins", ...quiet, fn: async () => {
  for (const role of EVERYONE) {
    for (const path of ["/fleet-admin/customers", "/fleet-admin/staff", "/fleet-admin/trackers", "/fleet-admin/toll-platforms", "/admin/platform-settings"]) {
      const r = await core.request(P + path, { headers: { Authorization: bearer([role]), "X-Roam-Settings-Segment": "fleet" } });
      await r.body?.cancel();
      assert(r.status !== 403, `${role} could not open ${path}`);
    }
  }
  const approve: Address = ["POST", `${P}/fleet-admin/customers/:userId/approve`];
  assertEquals((await call(core, approve, ["platform_analyst", "fleet_ops"])).status, 200);
  assertEquals((await call(core, approve, ["platform_analyst", "fleet_admin_viewer"])).status, 403);
} });

/** Fuel addresses an analyst may call although they are not a GET: nothing is written. */
const FUEL_ONLY_LOOKS = ["/admin/verify-record-forensics", "/admin/stress-test-evidence-bridge"];
/** Retired: answers "gone" to everyone. */
const FUEL_RETIRED = ["/admin/backfill-fuel-integrity"];
/** Look up the record first, then check the person: fuel.approve, and the fill's own driver. */
const FUEL_RECORD_FIRST = ["/fuel/split-fill/:fillGroupId/resolve", "/fuel/driver-fill/:transactionId/numbers"];

Deno.test({ name: "look-only roles are refused on every fuel address that changes something", ...quiet, fn: async () => {
  const skip = [...FUEL_ONLY_LOOKS, ...FUEL_RETIRED, ...FUEL_RECORD_FIRST];
  const all = unique(fuelApp.routes.filter(isChange).map((r: { method: string; path: string }) => [r.method, r.path]));
  for (const path of skip) assert(all.some(([, p]) => p.endsWith(path)), `${path} is not a fuel address`);
  const fuel = all.filter(([, path]) => !skip.some((x) => path.endsWith(x)));
  assert(fuel.length >= 90, `found only ${fuel.length} fuel addresses`);
  const wrong: string[] = [];
  for (const address of fuel) {
    for (const role of LOOK_ONLY) {
      const r = await call(fuelApp, address, [role]);
      // 401: addresses for timers and the browser helper, which never take a person's sign-in.
      if (![401, 403].includes(r.status) || r.changes.length) wrong.push(`${role} ${address.join(" ")} → ${r.status} ${r.changes.join(", ")}`);
    }
  }
  for (const path of [...FUEL_ONLY_LOOKS, ...FUEL_RETIRED, ...FUEL_RECORD_FIRST]) {
    const r = await call(fuelApp, all.find(([, p]) => p.endsWith(path))!, ["platform_analyst"]);
    if (r.changes.length) wrong.push(`${path} changed ${r.changes.join(", ")}`);
  }
  assertEquals(wrong, []);
} });

/** Fuel upkeep tools: the platform owner and support. Nobody who only works in Fleet Admin. */
const FUEL_UPKEEP = [
  "/admin/backfill-fuel-org", "/finalized-reports/migrate-driver-keys", "/fuel-pnl-offset-backfill/backfill", "/admin/purge-synthetic",
  "/admin/backfill-payment-sources", "/admin/reconcile-ledger-orphans", "/admin/confirm-provisional", "/admin/dismiss-hand-review",
  "/admin/backfill-hmac-signatures", "/stations/migrate-status", "/migrations/:key", "/parent-companies",
];

Deno.test({ name: "fuel upkeep: the platform owner and support still can, and only those", ...quiet, fn: async () => {
  const list = [...FUEL_UPKEEP.map((p) => [fuelApp, p] as const), [core, "/admin/fuel-audit/resolve"] as const, [core, "/audit-config"] as const];
  const wrong: string[] = [];
  for (const [app, path] of list) {
    const full = app.routes.find((r: { method: string; path: string }) => r.method === "POST" && (r.path === path || r.path === P + path))?.path;
    assert(full, `${path} is not a server address`);
    for (const role of EVERYONE) {
      const r = await call(app, ["POST", full], [role]);
      const allowed = [...PLATFORM_OWNERS, "platform_support"].includes(role);
      if ((r.status !== 403) !== allowed || (!allowed && r.changes.length)) wrong.push(`${role} ${path} → ${r.status} ${r.text.slice(0, 120)}`);
    }
  }
  assertEquals(wrong, []);
} });

Deno.test({ name: "storage clean-up: fleet ops may check what would go, and only the page's canPurge roles may run it", ...quiet, fn: async () => {
  const cleanup: Address = ["POST", `${P}/fleet-admin/storage/cleanup`];
  for (const role of EVERYONE) {
    const looks = LOOK_ONLY.includes(role);
    assertEquals((await call(core, cleanup, [role], { dryRun: true })).status === 403, looks, `${role} check`);
    assertEquals((await call(core, cleanup, [role], { dryRun: false })).status === 403, looks || role === "fleet_ops", `${role} run`);
    const page = await core.request(`${P}/fleet-admin/storage/overview`, { headers: { Authorization: bearer([role]) } });
    assertEquals((await page.json()).canPurge, !looks && role !== "fleet_ops", `${role} canPurge`);
  }
} });

const SWITCH_ROLES = [...PLATFORM_OWNERS, "platform_support"];
const NOT_SWITCH_ROLES = ["platform_analyst", "fleet_admin", "fleet_ops", "fleet_admin_viewer", ...COMPANY];

Deno.test({ name: "feature switches: only the platform owner and support may change one, and a refusal stores nothing", ...quiet, fn: async () => {
  // "initialize" is called on its own: in the full server the ":name" address, listed first, answers for it.
  const alone = new Hono();
  for (const r of core.routes.filter((r) => r.path.endsWith("/admin/feature-flags/initialize"))) alone.on(r.method, r.path, r.handler);
  const at = (name: string): Address => ["POST", `${P}/admin/feature-flags/${name}`];
  const cases: Array<[app: Hono, address: Address, allowed: string[]]> = [
    [core, at("strict_org_isolation"), SWITCH_ROLES],
    [core, at("strict_org_filter"), SWITCH_ROLES],
    [core, at("recon_v2"), SWITCH_ROLES],
    [core, at("rush_ui"), PLATFORM_OWNERS],
    [alone, at("initialize"), SWITCH_ROLES],
  ];
  const wrong: string[] = [];
  for (const [app, address, allowed] of cases) {
    for (const role of [...SWITCH_ROLES, ...NOT_SWITCH_ROLES]) {
      // enabledForOrgs: a company owner may not switch it for their own company either.
      const r = await call(app, address, [role], { enabled: true });
      const own = await call(app, address, [role], { enabled: false, enabledForOrgs: address[1].endsWith("isolation") ? undefined : [TARGET.id] });
      const good = allowed.includes(role)
        ? r.status === 200 && r.changes.some((c) => c.includes("kv_store")) && own.status === 200
        : [r, own].every((x) => x.status === 403 && !x.changes.length) &&
          // Company staff get as far as the switch rule itself; a driver is stopped before it.
          (!role.startsWith("company:") || role === "company:driver" || r.text.includes("Only the platform owner and support"));
      if (!good) wrong.push(`${role} ${address[1]} → ${r.status}/${own.status} ${r.text.slice(0, 120)} ${r.changes.join(", ")}`);
    }
    const out = await call(app, address, [], { enabled: true });
    if (out.status !== 401 || out.changes.length) wrong.push(`signed out ${address[1]} → ${out.status}`);
  }
  assertEquals(wrong, []);
} });

Deno.test({ name: "feature switches: every other address that writes one refuses companies and look-only staff too", ...quiet, fn: async () => {
  const addresses = unique(core.routes.filter((r) => isChange(r) && /feature-flags|\/tiered-kill/.test(r.path)).map((r) => [r.method, r.path]));
  assert(addresses.length >= 4, `found only ${addresses.length} switch addresses`);
  const wrong: string[] = [];
  for (const address of addresses) {
    for (const role of NOT_SWITCH_ROLES) {
      const r = await call(core, address, [role], { enabled: true, killed: true });
      if (r.status !== 403 || r.changes.length) wrong.push(`${role} ${address.join(" ")} → ${r.status} ${r.changes.join(", ")}`);
    }
  }
  assertEquals(wrong, []);
} });

Deno.test({ name: "feature switches: the removed emergency address is refused for everyone and can never save a switch by that name", ...quiet, fn: async () => {
  assertEquals(core.routes.filter((r) => r.path.includes("emergency-disable")), []);
  const wrong: string[] = [];
  for (const name of ["emergency-disable", "emergency%2Ddisable"]) {
    const address: Address = ["POST", `${P}/admin/feature-flags/${name}`];
    for (const extra of [{}, { enabled: true }, { enabled: false }, { enabled: true, enabledForOrgs: [TARGET.id], description: "x" }, { enabled: "yes" }]) {
      for (const role of [...SWITCH_ROLES, ...NOT_SWITCH_ROLES]) {
        const r = await call(core, address, [role], extra);
        if (r.status !== (SWITCH_ROLES.includes(role) ? 410 : 403) || r.changes.length) wrong.push(`${role} ${name} ${JSON.stringify(extra)} → ${r.status} ${r.changes.join(", ")}`);
      }
      const out = await call(core, address, [], extra);
      if (out.status !== 401 || out.changes.length) wrong.push(`signed out ${name} → ${out.status}`);
    }
  }
  assertEquals(wrong, []);
} });

Deno.test({ name: "feature switches: reading them works as before", ...quiet, fn: async () => {
  const read = async (path: string, role: string) => {
    const res = await core.request(P + path, { headers: { Authorization: bearer([role]) } });
    await res.text();
    return res.status;
  };
  for (const role of [...SWITCH_ROLES, "platform_analyst", "company:fleet_owner"]) {
    assertEquals([role, await read("/admin/feature-flags", role), await read("/admin/feature-flags/recon_v2", role)], [role, 200, 404], "404: let in, and no such switch is saved here");
  }
} });
