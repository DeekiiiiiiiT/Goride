import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { registerFleetWaitingRoutes } from "./fleet_car_answers.ts";
import { withPrivacyGuard } from "./research_privacy.ts";
import { supersedePendingRequestsForVehicle, upsertPendingFromKvVehicle } from "./vehicle_catalog_pending_queries.ts";

type Row = Record<string, unknown>;
const id = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;
const JOB = id(1), REQ = id(2), G = id(3), X = id(4), OLD = id(5), ORG = "org-1", PLATE = "TEST01";

/** A small stand-in for the database: enough of its filters to run the real queries. */
function base(start: Record<string, Row[]>, fail: (table: string, what: string) => boolean = () => false) {
  const tables = structuredClone(start); let made = 100;
  const from = (table: string) => {
    let what = "select", patch: Row = {}, most = Infinity, order: [string, boolean] | null = null; const tests: Array<(r: Row) => boolean> = [];
    const run = () => {
      if (fail(table, what)) return { data: null, error: { message: "down", code: "XX000" } };
      const rows = (tables[table] ??= []);
      if (what === "insert") {
        if (table === "vehicle_catalog_pending_requests" && rows.some((r) => r.status === "pending" && r.fleet_vehicle_id === patch.fleet_vehicle_id && r.organization_id === patch.organization_id)) return { data: null, error: { message: "duplicate", code: "23505" } };
        rows.push({ id: id(made), created_at: String(made++), ...patch }); return { data: null, error: null };
      }
      let hit = rows.filter((r) => tests.every((t) => t(r)));
      if (what === "update") hit.forEach((r) => Object.assign(r, patch));
      if (order) hit = [...hit].sort((a, b) => String(a[order![0]]).localeCompare(String(b[order![0]])) * (order![1] ? 1 : -1));
      return { data: structuredClone(hit.slice(0, most)), error: null };
    };
    const q: Record<string, unknown> = {
      select: () => q, insert: (r: Row) => { what = "insert"; patch = r; return q; }, update: (r: Row) => { what = "update"; patch = r; return q; },
      eq: (k: string, v: unknown) => { tests.push((r) => r[k] === v); return q; }, neq: (k: string, v: unknown) => { tests.push((r) => r[k] !== v); return q; }, is: (k: string, v: unknown) => { tests.push((r) => (r[k] ?? null) === v); return q; },
      in: (k: string, v: unknown[]) => { tests.push((r) => v.includes(r[k])); return q; }, ilike: (k: string, v: string) => { const re = new RegExp(`^${v.replaceAll("%", ".*")}$`, "i"); tests.push((r) => re.test(String(r[k] ?? ""))); return q; },
      order: (k: string, o?: { ascending?: boolean }) => { order = [k, o?.ascending !== false]; return q; }, limit: (n: number) => { most = n; return q; },
      maybeSingle: () => { const r = run(); return Promise.resolve({ ...r, data: r.data?.[0] ?? null }); }, then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, no),
    };
    return q;
  };
  const rpc = (fn: string, args: { p_request: string; p_car: Row }) => {
    if (fail(fn, "rpc")) return Promise.resolve({ data: null, error: { message: "down" } });
    const r = tables.vehicle_catalog_pending_requests.find((x) => x.id === args.p_request)!, made = id(50);
    tables.vehicle_catalog.push({ id: made, status: "active", make: args.p_car.make, model: args.p_car.model, chassis_code: args.p_car.chassis_code, production_start_year: args.p_car.from_year, production_end_year: args.p_car.to_year });
    Object.assign(r, { status: "approved", resolved_vehicle_catalog_id: made });
    return Promise.resolve({ data: { id: made }, error: null });
  };
  return { tables, db: { from, rpc } as never };
}
const version = (vid: string, more: Row = {}) => ({ id: vid, make: "Toyota", model: "Roomy", status: "active", chassis_code: "M900A", trim_series: "G", engine_displacement_cc: 996, fuel_type: "Petrol", production_start_year: 2016, production_end_year: 2024, ...more });
const request = (rid: string, plate: string, more: Row = {}) => ({ id: rid, organization_id: ORG, fleet_vehicle_id: plate, status: "pending", created_at: "1", proposed_make: "TOYOTA", proposed_model: "Roomy", proposed_year: 2020, proposed_trim_series: "G", proposed_body_type: null, proposed_vehicle_class: "car", proposed_facts: { frame: "M900A", cc: 996 }, ...more });
function desk(over: Record<string, Row[]> = {}, o: { role?: string | null; saveFails?: boolean; fail?: (t: string, w: string) => boolean; cars?: Record<string, Row> } = {}) {
  const b = base({ catalog_research_job: [{ id: JOB, origin: "fleet", job_type: "vehicle", pending_request_id: REQ }], vehicle_catalog: [version(G), version(X, { trim_series: "X" }), version(OLD, { retired_at: "2026-01-01" })], vehicle_catalog_pending_requests: [request(REQ, PLATE)], dominion_audit_log: [], ...over }, o.fail);
  const cars: Record<string, Row> = o.cars ?? { [PLATE]: { id: PLATE, organizationId: ORG, status: "Inactive", catalogStatus: "pending_catalog" } }, after: string[] = [];
  const routes = new Map<string, (c: unknown) => Promise<{ body: Row; status: number }>>(), add = (m: string) => (path: string, fn: never) => { routes.set(`${m} ${path.split("/fleet-waiting")[1]}`, fn); };
  registerFleetWaitingRoutes(withPrivacyGuard({ get: add("GET"), post: add("POST") } as never), b.db, {
    read: (p) => Promise.resolve(cars[p] ?? null), save: (p, car, c) => { if (o.saveFails) return Promise.reject(new Error("down")); cars[p] = { ...car, vehicle_catalog_id: c, catalogStatus: "matched" }; return Promise.resolve(); }, after: (_c, p) => { after.push(p); return Promise.resolve(); },
  });
  const role = o.role === undefined ? "platform_owner" : o.role;
  const call = (route: string, body: Row = {}, find = "", job = JOB) => routes.get(route)!({
    req: { path: "", param: () => job, query: () => find, json: () => Promise.resolve(body), header: (n?: string) => (n === "Authorization" ? `Bearer ${btoa("{}")}.${btoa(JSON.stringify({ aal: "aal2", sub: "s" }))}.x` : null) },
    get: (k: string) => (k === "rbacUser" && role ? { id: "staff", resolvedRole: role, role } : undefined), json: (x: unknown, status = 200) => ({ body: x, status }),
  });
  return { call, cars, after, ...b, row: (n = 0) => b.tables.vehicle_catalog_pending_requests[n] };
}

Deno.test("the card shows the car and what fits, never whose it is", async () => {
  const d = desk(), got = await d.call("GET /:job"), car = got.body.car as Row, choices = got.body.choices as Row[];
  assertEquals([got.status, car.make, car.frame, car.cc, car.engine, choices.map((c) => c.id)], [200, "TOYOTA", "M900A", 996, null, [G, X]]);
  assertEquals([choices[0].cant_be, (choices[1].checks as Row[])[0]], [false, { what: "Trim", ok: false }]);
  for (const own of [PLATE, ORG, REQ]) assertEquals(JSON.stringify(got.body).includes(own), false);
});
Deno.test("finding another car looks through that maker only", async () => {
  const d = desk({ vehicle_catalog: [version(G), version(X, { model: "Tank", chassis_code: "M910A" }), version(OLD, { make: "Daihatsu", model: "Tank" })] });
  assertEquals(((await d.call("GET /:job", {}, "tank m910")).body.choices as Row[]).map((c) => c.id), [X]);
});
Deno.test("it's this car: the car is ready, its Active or Inactive is left alone, and a second answer is refused", async () => {
  const d = desk(), got = await d.call("POST /:job/this-car", { catalogId: G });
  assertEquals([got.status, got.body, d.cars[PLATE].vehicle_catalog_id, d.cars[PLATE].status, d.row().status, d.row().resolved_by, d.after, d.tables.dominion_audit_log.length], [200, { ready: 1 }, G, "Inactive", "approved", "staff", [PLATE], 1]);
  assertEquals((await d.call("POST /:job/this-car", { catalogId: X })).body.code, "answered");
  assertEquals(d.cars[PLATE].vehicle_catalog_id, G);
});
Deno.test("a car that can't be it is refused and says why; a retired one and a made-up one too", async () => {
  const d = desk({ vehicle_catalog: [version(G, { chassis_code: "M910A", engine_displacement_cc: 1496 }), version(OLD, { retired_at: "2026-01-01" })] });
  const got = await d.call("POST /:job/this-car", { catalogId: G });
  assertEquals([got.status, got.body.code, String(got.body.error).includes("frame, size")], [422, "no_fit", true]);
  assertEquals((await d.call("POST /:job/this-car", { catalogId: OLD })).body.code, "no_car");
  assertEquals((await d.call("POST /:job/this-car", { catalogId: "x" })).status, 422);
  assertEquals([d.row().status, d.cars[PLATE].vehicle_catalog_id], ["pending", undefined]);
});
Deno.test("the car didn't save: the request waits again and can be answered", async () => {
  const d = desk({}, { saveFails: true }), got = await d.call("POST /:job/this-car", { catalogId: G });
  assertEquals([got.status, got.body.code, d.row().status, d.row().resolved_vehicle_catalog_id, d.after], [500, "not_saved", "pending", null, []]);
});
Deno.test("a car that is gone, moved to another company or already matched closes its request", async () => {
  for (const [cars, code] of [[{}, "gone"], [{ [PLATE]: { organizationId: "org-2" } }, "gone"], [{ [PLATE]: { organizationId: ORG, vehicle_catalog_id: X, catalogStatus: "matched" } }, "answered"]] as Array<[Record<string, Row>, string]>) {
    const d = desk({}, { cars });
    assertEquals([(await d.call("POST /:job/this-car", { catalogId: G })).body.code, d.row().status], [code, "superseded"]);
  }
});
Deno.test("other waiting cars go with it only when nothing else fits them", async () => {
  const cars = Object.fromEntries([PLATE, "SAME", "NOTRIM", "OTHER", "NOFRAME"].map((p) => [p, { id: p, organizationId: ORG, catalogStatus: "pending_catalog" }]));
  const d = desk({ vehicle_catalog_pending_requests: [request(REQ, PLATE), request(id(11), "SAME"), request(id(12), "NOTRIM", { proposed_trim_series: null }), request(id(13), "OTHER", { proposed_trim_series: "X" }), request(id(14), "NOFRAME", { proposed_facts: {} })] }, { cars });
  assertEquals((await d.call("POST /:job/this-car", { catalogId: G })).body, { ready: 2 });
  assertEquals(d.tables.vehicle_catalog_pending_requests.map((r) => r.status), ["approved", "approved", "pending", "pending", "pending"]);
});
Deno.test("new version: it goes in the catalogue and answers the car; one that isn't this car is refused", async () => {
  const body = { make: "Toyota", model: "Roomy", chassisCode: "M900A", fromYear: 2016, toYear: 2020, cc: 996 };
  const d = desk({ vehicle_catalog: [] }), got = await d.call("POST /:job/new-version", body);
  assertEquals([got.status, got.body, d.cars[PLATE].vehicle_catalog_id, d.row().status], [200, { ready: 1 }, id(50), "approved"]);
  const e = desk({ vehicle_catalog: [] });
  for (const wrong of [{ chassisCode: "M910A" }, { fromYear: 2021, toYear: null }, { make: "Daihatsu" }, { cc: 1496 }]) assertEquals((await e.call("POST /:job/new-version", { ...body, ...wrong })).status, 422);
  assertEquals([e.tables.vehicle_catalog.length, e.row().status], [0, "pending"]);
});
Deno.test("send it back needs a reason, and the reason is kept for the fleet", async () => {
  const d = desk();
  assertEquals([(await d.call("POST /:job/send-back", { reason: " " })).status, d.row().status], [422, "pending"]);
  assertEquals((await d.call("POST /:job/send-back", { reason: "Check the  chassis number" })).body, { sent_back: true });
  assertEquals([d.row().status, d.row().rejection_reason], ["rejected", "Check the chassis number"]);
  assertEquals((await d.call("POST /:job/send-back", { reason: "Again" })).body.code, "answered");
});
Deno.test("staff who can only look can't answer, and nobody else can look", async () => {
  const look = desk({}, { role: "platform_analyst" });
  assertEquals([(await look.call("GET /:job")).status, (await look.call("POST /:job/this-car", { catalogId: G })).status, (await look.call("POST /:job/new-version")).status, (await look.call("POST /:job/send-back", { reason: "Check it" })).status, look.row().status], [200, 403, 403, 403, "pending"]);
  for (const role of ["fleet_owner", "driver", null]) assert((await desk({}, { role }).call("GET /:job")).status >= 401);
});
Deno.test("a Roam Plug card, a card that isn't there and a database that is down", async () => {
  assertEquals((await desk({ catalog_research_job: [{ id: JOB, origin: "plug", job_type: "vehicle", pending_request_id: REQ }] }).call("GET /:job")).status, 404);
  assertEquals((await desk().call("GET /:job", {}, "", "nope")).status, 404);
  const down = await desk({}, { fail: (t) => t === "vehicle_catalog" }).call("GET /:job");
  assertEquals([down.status, down.body.error], [500, "That didn't work. Try again"]);
});

const car = { id: PLATE, make: "Toyota", model: "Roomy", year: 2020, vin: "M900A-0123456" };
const send = (b: ReturnType<typeof base>, more: Row = {}) => upsertPendingFromKvVehicle(b.db, { organizationId: ORG, fleetVehicleId: PLATE, vehicle: { ...car, ...more }, source: "manual" });
Deno.test("one request a car: saving it again brings the same one up to date", async () => {
  const b = base({});
  assertEquals([await send(b), await send(b), await send(b, { year: 2019 })], ["sent", "sent", "sent"]);
  assertEquals(b.tables.vehicle_catalog_pending_requests.map((r) => [r.proposed_year, r.status, r.proposed_facts]), [[2019, "pending", { frame: "M900A" }]]);
});
Deno.test("a car that was sent back stays back until something about it changes", async () => {
  const b = base({}); await send(b);
  Object.assign(b.tables.vehicle_catalog_pending_requests[0], { status: "rejected" });
  assertEquals([await send(b), b.tables.vehicle_catalog_pending_requests.length], ["sent_back", 1]);
  assertEquals([await send(b, { vehicle_catalog_trim_hint: "G" }), b.tables.vehicle_catalog_pending_requests.length], ["sent", 2]);
});
Deno.test("a save that fails is never called sent", async () => {
  let said = ""; try { said = await send(base({}, (_t, w) => w === "insert")); } catch { said = "failed"; }
  assertEquals(said, "failed");
});
Deno.test("closing a car's request leaves an answered one alone", async () => {
  const b = base({ vehicle_catalog_pending_requests: [request(id(1), PLATE), request(id(2), PLATE, { status: "approved" }), request(id(3), "ELSE")] });
  await supersedePendingRequestsForVehicle(b.db, ORG, PLATE);
  assertEquals(b.tables.vehicle_catalog_pending_requests.map((r) => r.status), ["superseded", "approved", "pending"]);
});
