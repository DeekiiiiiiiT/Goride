import { assertEquals } from "jsr:@std/assert@1";
import { buildTrackerRows, type RoamTrackerCar, secretEmail, trackerKind } from "./tracker_admin.ts";

const NOW = Date.parse("2026-12-06T21:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const car = (trackerId: string, plate: string, company = "Deeki T Fleet"): RoamTrackerCar => ({
  trackerId,
  vehicleId: plate,
  orgId: "org1",
  company,
  plate,
  make: "Toyota",
  model: "C-HR",
  year: 2019,
});

Deno.test("tracker on a car: company, plate, car and the 10 min / 24 h state rules", () => {
  const { rows } = buildTrackerRows(
    [car("60918244", "5404LK"), car("864636060412875", "5179KZ"), car("864636060398211", "7731KX")],
    [
      { id: 1, uniqueId: "60918244", name: "Test phone" },
      { id: 2, uniqueId: "864636060412875", name: "5179KZ box" },
      { id: 3, uniqueId: "864636060398211", name: "7731KX box" },
    ],
    [
      { deviceId: 1, fixTime: ago(2) },
      { deviceId: 2, fixTime: ago(180) },
      { deviceId: 3, fixTime: ago(60 * 30) },
    ],
    NOW,
  );
  const by = Object.fromEntries(rows.map((r) => [r.trackerId, r]));
  assertEquals(by["60918244"].state, "online");
  assertEquals(by["60918244"].kind, "phone");
  assertEquals(by["60918244"].name, "Test phone");
  assertEquals(by["60918244"].car, "Toyota C-HR 2019");
  assertEquals(by["864636060412875"].state, "last_seen");
  assertEquals(by["864636060412875"].kind, "hardware");
  assertEquals(by["864636060398211"].state, "offline");
});

Deno.test("on the tracking server but on no car = Not on a car; on a car but not on the server = Not connected", () => {
  const { rows, counts } = buildTrackerRows(
    [car("352093081234567", "2210LM", "Kingston Rides Ltd")],
    [{ id: 9, uniqueId: "864636060455102", name: "Spare box 1" }],
    [{ deviceId: 9, fixTime: ago(1) }],
    NOW,
  );
  const spare = rows.find((r) => r.trackerId === "864636060455102")!;
  assertEquals(spare.vehicleId, null);
  assertEquals(spare.state, "online");
  const unconnected = rows.find((r) => r.trackerId === "352093081234567")!;
  assertEquals(unconnected.state, "not_connected");
  assertEquals(counts, { online: 1, lastSeen: 0, offline: 0, notOnCar: 1 });
});

Deno.test("never reported = never; problems first, then by plate", () => {
  const { rows } = buildTrackerRows(
    [car("60918244", "5404LK"), car("864636060398211", "7731KX"), car("111111111111111", "1000AA")],
    [
      { id: 1, uniqueId: "60918244" },
      { id: 3, uniqueId: "864636060398211" },
      { id: 4, uniqueId: "111111111111111" },
      { id: 5, uniqueId: "SPARE01" },
    ],
    [{ deviceId: 1, fixTime: ago(2) }, { deviceId: 3, fixTime: ago(60 * 48) }],
    NOW,
  );
  assertEquals(rows.map((r) => r.trackerId), ["864636060398211", "111111111111111", "SPARE01", "60918244"]);
  assertEquals(rows[1].state, "never");
});

Deno.test("tracking server down: Roam's cars still listed as Can't reach", () => {
  const { rows, counts } = buildTrackerRows([car("60918244", "5404LK")], null, null, NOW);
  assertEquals(rows.length, 1);
  assertEquals(rows[0].state, "cant_reach");
  assertEquals(counts, { online: 0, lastSeen: 0, offline: 0, notOnCar: 0 });
});

Deno.test("saved type wins; secret email never includes the password", () => {
  assertEquals(trackerKind("60918244", { roamKind: "hardware" }), "hardware");
  assertEquals(trackerKind("864636060455102", null), "hardware");
  assertEquals(secretEmail("Roam-Reader@roamfleet.co:pw:x"), "roam-reader@roamfleet.co");
  assertEquals(secretEmail(""), null);
});

// ---- the routes, with sign-in, the database and the tracking server stood in ----
import { Hono } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { registerTrackerAdminRoutes, type TrackerDb, type TrackingServer } from "./tracker_admin_routes.ts";

const BASE = "/make-server-37f42386/fleet-admin/trackers";
function routeApp(role: string, over: { setUp?: boolean; cars?: RoamTrackerCar[] } = {}) {
  const calls = { ensure: [] as string[][], set: [] as Array<string | null>[] };
  const server: TrackingServer = {
    isSetUp: () => over.setUp ?? true,
    list: async () => (over.setUp === false ? null : { devices: [], positions: [] }),
    ensure: async (id, name, kind) => {
      calls.ensure.push([id, name, kind]);
      return { id: 1, uniqueId: id, name };
    },
  };
  const db: TrackerDb = {
    cars: async () => over.cars ?? [],
    companies: async () => [],
    freeVehicles: async () => [],
    setTracker: async (t, v) => {
      calls.set.push([t, v]);
      return { changed: true };
    },
  };
  const app = new Hono();
  registerTrackerAdminRoutes(app as never, {} as SupabaseClient, {
    server,
    db,
    guard: async () => ({ id: "u", email: "a@b.c", role, isPlatformRole: role.startsWith("platform"), roles: [role] }),
  });
  const post = (path: string, body: unknown) =>
    app.request(BASE + path, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
  return { app, calls, post };
}

Deno.test("review 5: platform_analyst can look but not change; fleet_ops can change", async () => {
  const a = routeApp("platform_analyst");
  const read = await (await a.app.request(BASE)).json();
  assertEquals(read.canEdit, false);
  for (const [path, body] of [["", { trackerId: "60918244", vehicleId: "5404LK" }], ["/60918244/move", { vehicleId: "5404LK" }], ["/60918244/take-off", {}], ["/60918244/connect", {}]]) {
    const res = await a.post(path as string, body);
    assertEquals(res.status, 403);
  }
  assertEquals(a.calls.set.length + a.calls.ensure.length, 0);

  const o = routeApp("fleet_ops");
  assertEquals((await (await o.app.request(BASE)).json()).canEdit, true);
  assertEquals((await o.post("/60918244/take-off", {})).status, 200);
});

Deno.test("review 6: adding a tracker again to the car it is already on reconnects it, no error", async () => {
  const car: RoamTrackerCar = { trackerId: "60918244", vehicleId: "5404LK", orgId: "o1", company: "Deeki T Fleet", plate: "5404LK", make: null, model: null, year: null };
  const { post, calls } = routeApp("fleet_admin", { cars: [car] });
  const res = await post("", { trackerId: "60918244", vehicleId: "5404LK", kind: "phone" });
  assertEquals(res.status, 200);
  assertEquals(calls.ensure, [["60918244", "5404LK", "phone"]]);
  assertEquals(calls.set.length, 0);
});

Deno.test("review 9: no manager login saved → says not set up, not server down", async () => {
  const body = await (await routeApp("fleet_admin", { setUp: false }).app.request(BASE)).json();
  assertEquals(body.trackingNotSetUp, true);
  assertEquals(body.trackingServerUp, false);
});
