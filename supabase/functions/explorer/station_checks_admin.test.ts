import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { Hono } from "npm:hono@4.3.11";
import { attachStationCheckRoutes, dbRole, plainError, type StationCheckDeps } from "./station_checks_admin.ts";

const CHECK = "5c000000-0000-4000-8000-0000000000aa";

function makeApp(roles: string[], rpc: (fn: string, args: Record<string, unknown>) => { data: unknown; error: { message: string } | null }) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const audits: string[] = [];
  const deps: StationCheckDeps = {
    // deno-lint-ignore no-explicit-any
    admin: () => ({ schema: () => ({ rpc: async (fn: string, args: Record<string, unknown>) => { if (fn === "country_at") return { data: args.p_lat === 40 ? null : "JM", error: null }; calls.push([fn, args]); return rpc(fn, args); } }) }) as any,
    requirePlatformAdmin: async () => ({ id: "u1", email: "x", role: "platform_owner" }),
    roleNames: async () => roles,
    signPhoto: async (k) => `signed:${k}`,
    audit: async (_a, action) => { audits.push(action); },
  };
  const app = new Hono();
  attachStationCheckRoutes(app, deps);
  return { app, calls, audits };
}

const post = (app: Hono, path: string, body: unknown) =>
  app.request(path, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });

Deno.test("role comes from the database; none → 403", async () => {
  assertEquals(dbRole(["platform_analyst", "platform_owner"]), "platform_owner");
  assertEquals(dbRole(["fleet_owner"]), null);
  const { app } = makeApp([], () => ({ data: {}, error: null }));
  const res = await app.request("/admin/station-checks");
  assertEquals(res.status, 403);
});

Deno.test("analyst can look but not act (403)", async () => {
  const { app, calls } = makeApp(["platform_analyst"], () => ({ data: { counts: {}, rows: [], total: 0 }, error: null }));
  assertEquals((await app.request("/admin/station-checks")).status, 200);
  const res = await post(app, `/admin/station-checks/${CHECK}/not-a-station`, { reason: "yard tank" });
  assertEquals(res.status, 403);
  assertEquals(calls.filter(([fn]) => fn === "resolve_station_check").length, 0);
});

Deno.test("support can act; the action calls resolve_station_check only, with the reason", async () => {
  const { app, calls, audits } = makeApp(["platform_support"], () => ({ data: { place_id: "buds", fills: 1, reports: 0 }, error: null }));
  const res = await post(app, `/admin/station-checks/${CHECK}/link`, { placeId: "buds", addAlias: true, reason: "canopy matches" });
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true, resolution: "linked", placeId: "buds", fills: 1, reports: 0 });
  assertEquals(calls.map(([fn]) => fn), ["resolve_station_check"]);
  assertEquals(calls[0][1].p_options, { add_alias: true, widen_fence: false, move_pin: false });
  assertEquals(audits, ["fuel.station_check.linked"]);
});

Deno.test("reason, station, name and brand are required", async () => {
  const { app } = makeApp(["platform_owner"], () => ({ data: {}, error: null }));
  assertEquals((await post(app, `/admin/station-checks/${CHECK}/link`, { placeId: "buds" })).status, 400);
  assertEquals((await post(app, `/admin/station-checks/${CHECK}/link`, { reason: "x" })).status, 400);
  assertEquals((await post(app, `/admin/station-checks/${CHECK}/add`, { reason: "x", name: "P" })).status, 400);
});

Deno.test("add: the moved pin is sent on; a pin in no country is refused", async () => {
  const brandId = "5c000000-0000-4000-8000-000000000001";
  const { app, calls } = makeApp(["platform_owner"], () => ({ data: { place_id: "new", fills: 1, reports: 0 }, error: null }));
  const add = (extra: Record<string, unknown>) => post(app, `/admin/station-checks/${CHECK}/add`, { reason: "x", name: "Multipet", brandId, ...extra });
  assertEquals((await add({ lat: 17.9460625, lng: -77.0730781 })).status, 200);
  assertEquals(calls[0][1].p_options, { name: "Multipet", brand_id: brandId, lat: 17.9460625, lng: -77.0730781 });
  assertEquals((await add({})).status, 200);
  assertEquals(calls[1][1].p_options, { name: "Multipet", brand_id: brandId });
  for (const bad of [{ lat: 40, lng: -77 }, { lat: 18 }, { lat: "18", lng: "-77" }]) assertEquals((await add(bad)).status, 400);
  assertEquals(calls.length, 2);
});

Deno.test("checklist refusal comes back in plain words; closed check is 409", async () => {
  const a = makeApp(["platform_owner"], () => ({ data: null, error: { message: "Not ready to verify. Missing: Brand, Pin checked" } }));
  const r1 = await post(a.app, `/admin/station-checks/${CHECK}/verify`, { reason: "x" });
  assertEquals([r1.status, (await r1.json()).error], [400, "Not ready to verify. Missing: Brand, Pin checked"]);
  const b = makeApp(["platform_owner"], () => ({ data: null, error: { message: "This station check is already closed" } }));
  assertEquals((await post(b.app, `/admin/station-checks/${CHECK}/verify`, { reason: "x" })).status, 409);
  assertEquals(plainError("permission denied for table x"), "Couldn't save. Nothing was changed.");
});

Deno.test("a response carrying a company, driver or car is refused", async () => {
  const { app } = makeApp(["platform_owner"], () => ({ data: { counts: {}, rows: [{ id: "x", organization_id: "org" }], total: 1 }, error: null }));
  assertEquals((await app.request("/admin/station-checks")).status, 500);
});

Deno.test("unknown filter is refused", async () => {
  const { app } = makeApp(["platform_owner"], () => ({ data: {}, error: null }));
  assertEquals((await app.request("/admin/station-checks?why=everything")).status, 400);
});

Deno.test("Try again: support may, analyst may not; it wakes the failed releases only", async () => {
  const a = makeApp(["platform_analyst"], () => ({ data: 2, error: null }));
  assertEquals((await post(a.app, "/admin/station-checks/retry-releases", {})).status, 403);
  const s = makeApp(["platform_support"], () => ({ data: 2, error: null }));
  const res = await post(s.app, "/admin/station-checks/retry-releases", {});
  assertEquals(await res.json(), { ok: true, retried: 2 });
  assertEquals(s.calls.map(([fn]) => fn), ["station_check_release_retry"]);
  assertEquals(s.audits, ["fuel.station_check.retry_releases"]);
});

Deno.test("find a station by name: short words return nothing; % and _ are literal", async () => {
  const seen: string[] = [];
  const table = {
    select: () => table,
    in: () => table,
    ilike: (_c: string, v: string) => { seen.push(v); return table; },
    order: () => table,
    limit: async () => ({ data: [{ id: "buds", name: "Buds 100%", status: "verified", address: null, parish_name: "St Catherine" }], error: null }),
  };
  const deps: StationCheckDeps = {
    // deno-lint-ignore no-explicit-any
    admin: () => ({ schema: () => ({ from: () => table }) }) as any,
    requirePlatformAdmin: async () => ({ id: "u1", email: "x", role: "platform_owner" }),
    roleNames: async () => ["platform_analyst"],
    signPhoto: async (k) => k,
    audit: async () => {},
  };
  const app = new Hono();
  attachStationCheckRoutes(app, deps);
  assertEquals(await (await app.request("/admin/station-checks/stations?q=b")).json(), { stations: [] });
  const res = await app.request("/admin/station-checks/stations?q=100%25_");
  assertEquals(res.status, 200);
  assertEquals(seen, ["%100\\%\\_%"]);
  assertEquals((await res.json()).stations[0], { id: "buds", name: "Buds 100%", status: "verified", address: null, parish: "St Catherine" });
});
