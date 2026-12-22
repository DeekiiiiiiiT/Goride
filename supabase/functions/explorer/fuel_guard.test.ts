/**
 * Dominion Fuel revamp S2 — the one guard, the customer-data rule, the price routes and the verify gate.
 * Every route here uses the real guard (fuel_guard.ts) with only the database role faked.
 */
import { assert, assertEquals } from "jsr:@std/assert";
import { Hono } from "npm:hono@4.3.11";
import { customerKeys, fuelCanFrom, reporterCode, stripCustomer } from "./fuel_guard.ts";
import { registerPriceEngineAdmin } from "./price_engine_admin.ts";
import { registerPlaceAdmin } from "./place_admin.ts";

type Calls = Array<{ name: string; args: Record<string, unknown> }>;

/** Bearer <role> → that database role; "Bearer none" → signed in with no Dominion role. */
function can() {
  return fuelCanFrom({
    requirePlatformAdmin: async (c) => {
      const who = (c.req.header("Authorization") || "").replace("Bearer ", "");
      if (!who) return c.json({ error: "Sign in" }, 401);
      return { id: `user-${who}`, email: `${who}@local.test` };
    },
    roleNames: async (id) => {
      const role = id.replace("user-", "");
      return role === "none" ? [] : [role];
    },
  });
}

function query(result: unknown) {
  const q: Record<string, unknown> = {};
  for (const k of ["select", "eq", "neq", "in", "order", "limit", "range", "ilike", "or", "is", "not", "gte", "lte"]) q[k] = () => q;
  q.maybeSingle = () => Promise.resolve(result);
  q.single = () => Promise.resolve(result);
  q.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result).then(ok, bad);
  return q;
}

function sbWith(calls: Calls, opts: { rows?: unknown; one?: unknown; rpc?: (name: string) => unknown } = {}) {
  const schema = {
    from: () => {
      const q = query({ data: opts.rows ?? [], error: null, count: 0 }) as Record<string, unknown>;
      q.maybeSingle = () => Promise.resolve({ data: opts.one ?? null, error: null });
      q.single = () => Promise.resolve({ data: opts.one ?? null, error: null });
      q.update = () => query({ data: null, error: null });
      q.insert = () => query({ data: { id: "new-1" }, error: null });
      return q;
    },
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      return Promise.resolve({ data: opts.rpc ? opts.rpc(name) : null, error: null });
    },
  };
  return { schema: () => schema, from: schema.from, rpc: schema.rpc } as never;
}

function req(app: Hono, path: string, role: string, method = "GET", body?: unknown) {
  return app.request(path, {
    method,
    headers: { Authorization: `Bearer ${role}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

Deno.test("guard: no Dominion role is 403 in plain words", async () => {
  const app = new Hono();
  registerPriceEngineAdmin(app, { admin: () => sbWith([]), can: can() });
  const res = await req(app, "/admin/prices/review", "none");
  assertEquals(res.status, 403);
  assertEquals((await res.json()).error, "You don't have a Dominion role.");
});

Deno.test("guard: analyst reads, cannot review, fix or change settings", async () => {
  const calls: Calls = [];
  const app = new Hono();
  registerPriceEngineAdmin(app, { admin: () => sbWith(calls), can: can() });
  assertEquals((await req(app, "/admin/prices/review", "platform_analyst")).status, 200);
  assertEquals((await req(app, "/admin/prices/published", "platform_analyst")).status, 200);
  assertEquals((await req(app, "/admin/prices/waiting", "platform_analyst")).status, 200);
  assertEquals((await req(app, "/admin/prices/board", "platform_analyst")).status, 200);
  calls.length = 0; // the reads above; nothing below may reach the database
  for (const [path, method] of [
    ["/admin/prices/review/fleet/r1", "POST"],
    ["/admin/prices/review/fleet/r1/fix", "POST"],
    ["/admin/prices/review/fleet/r1/grade", "POST"],
    ["/admin/prices/recalculate-all", "POST"],
    ["/admin/prices/settings", "PATCH"],
  ]) {
    const res = await req(app, path, "platform_analyst", method, {});
    assertEquals(res.status, 403, path);
    assertEquals((await res.json()).error, "Your role can't do this.");
  }
  assertEquals(calls.length, 0);
});

Deno.test("guard: support clears reviews but cannot change settings; owner can", async () => {
  const calls: Calls = [];
  const app = new Hono();
  registerPriceEngineAdmin(app, { admin: () => sbWith(calls), can: can() });
  assertEquals((await req(app, "/admin/prices/review/fleet/r1", "platform_support", "POST", { decision: "approve" })).status, 200);
  assertEquals((await req(app, "/admin/prices/recalculate-all", "platform_support", "POST")).status, 403);
  assertEquals((await req(app, "/admin/prices/recalculate-all", "platform_owner", "POST")).status, 200);
  assertEquals(calls.map((c) => c.name), ["price_engine_review", "price_engine_recalculate_all"]);
  assertEquals(calls[0].args.p_reviewer, "user-platform_support");
});

Deno.test("guard: the overview pages need a Dominion role too", async () => {
  const app = new Hono();
  registerPriceEngineAdmin(app, { admin: () => sbWith([]), can: can() });
  for (const path of ["/admin/fuel/overview", "/admin/places/overview", "/admin/analytics/stations"]) {
    assertEquals((await req(app, path, "none")).status, 403, path);
  }
});

Deno.test("Rule 8: the review list carries no litres, amount or reporter id", async () => {
  const app = new Hono();
  const row = {
    source: "fleet", report_id: "r1", status: "review", price_per_litre: 212.5,
    reporter_key: "fleet:7d3c9a8e-0000-4000-8000-000000000001", litres: 30, amount: 6375, place_name: "Buds",
  };
  const calls: Calls = [];
  registerPriceEngineAdmin(app, { admin: () => sbWith(calls, { rpc: () => ({ total: 1, rows: [{ ...row, photo: "file:///x.png" }] }) }), can: can() });
  const res = await req(app, "/admin/prices/review?source=fleet&reason=BIG_CHANGE&grade=nope&q=%20Buds%20&page=2", "platform_owner");
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(customerKeys(body), []);
  const text = JSON.stringify(body);
  assert(!text.includes("7d3c9a8e"), "the company id must not leave the server");
  assertEquals(body.items[0].reporter_code, await reporterCode(row.reporter_key));
  assertEquals(body.items[0].price_per_litre, 212.5);
  assertEquals(body.items[0].photo, null, "a stored web address never leaves the server");
  assertEquals(body.total, 1);
  // Filters and paging happen in the database; an unknown grade is dropped, not passed on.
  assertEquals(calls[0].name, "price_review_list");
  assertEquals(calls[0].args, { p_source: "fleet", p_reason: "BIG_CHANGE", p_grade: null, p_parish: null, p_q: "Buds", p_limit: 25, p_offset: 25 });
});

Deno.test("Rule 8: a pump photo leaves only as a 10-minute link, never as its stored address", async () => {
  const app = new Hono();
  const rows = [
    { source: "fleet", report_id: "r1", price_per_litre: 210, photo: "fuel/pumps/r1.jpg" },
    { source: "fleet", report_id: "r2", price_per_litre: 211, photo: "https://old.example/storage/r2.jpg" },
    { source: "fleet", report_id: "r3", price_per_litre: 212, photo: null },
  ];
  registerPriceEngineAdmin(app, {
    admin: () => sbWith([], { rpc: () => ({ total: 3, rows }) }),
    can: can(),
    signPhoto: async (key) => `signed-10min:${key}`,
  });
  const body = await (await req(app, "/admin/prices/review", "platform_owner")).json();
  assertEquals(body.items.map((i: { photo: string | null }) => i.photo), ["signed-10min:fuel/pumps/r1.jpg", null, null]);
  assert(!JSON.stringify(body).includes("old.example"), "the stored address must not leave the server");
});

Deno.test("bulk review: support approves many, analyst can't, a grade must be real", async () => {
  const calls: Calls = [];
  const app = new Hono();
  registerPriceEngineAdmin(app, { admin: () => sbWith(calls), can: can() });
  const a = "00000000-0000-4000-8000-000000000001";
  const b = "00000000-0000-4000-8000-000000000002";
  assertEquals((await req(app, "/admin/prices/review/bulk", "platform_analyst", "POST", { items: [{ source: "fleet", id: a }], decision: "approve" })).status, 403);
  assertEquals((await req(app, "/admin/prices/review/bulk", "platform_support", "POST", { items: [{ source: "fleet", id: a }], grade: "unknown" })).status, 400);
  const ok = await req(app, "/admin/prices/review/bulk", "platform_support", "POST", {
    items: [{ source: "fleet", id: a }, { source: "plug", id: b }, { source: "fleet", id: "not-a-uuid" }],
    decision: "approve",
  });
  assertEquals(await ok.json(), { done: 2, failed: ["not-a-uuid"] });
  assertEquals(calls.map((c) => [c.name, c.args.p_decision]), [["price_engine_review", "approved"], ["price_engine_review", "approved"]]);
  calls.length = 0;
  await req(app, "/admin/prices/review/bulk", "platform_support", "POST", { items: [{ source: "fleet", id: a }], grade: "e10_90" });
  assertEquals(calls.map((c) => [c.name, c.args.p_grade]), [["price_engine_set_grade", "e10_90"]]);
});

Deno.test("reset trust: owner only, needs a reason, finds the reporter by its short code", async () => {
  const calls: Calls = [];
  const app = new Hono();
  const rows = [
    { reporter_key: "fleet:aaa", source: "fleet", trust_weight: 0.5, reports: 3 },
    { reporter_key: "fleet:bbb", source: "fleet", trust_weight: 2, reports: 9 },
  ];
  registerPriceEngineAdmin(app, { admin: () => sbWith(calls, { rows, rpc: () => 2 }), can: can() });
  const code = await reporterCode("fleet:aaa");
  assertEquals((await req(app, `/admin/prices/reporters/${code}/reset-trust`, "platform_support", "POST", { reason: "x" })).status, 403);
  assertEquals((await req(app, `/admin/prices/reporters/${code}/reset-trust`, "platform_owner", "POST", { reason: "  " })).status, 400);
  assertEquals((await req(app, `/admin/prices/reporters/R-000000/reset-trust`, "platform_owner", "POST", { reason: "x" })).status, 404);
  const ok = await req(app, `/admin/prices/reporters/${code}/reset-trust`, "platform_owner", "POST", { reason: "New phone, old mistakes" });
  assertEquals(await ok.json(), { trust: 2 });
  assertEquals(calls[0].name, "price_reporter_reset_trust");
  assertEquals(calls[0].args.p_key, "fleet:aaa");
  assertEquals(calls[0].args.p_reason, "New phone, old mistakes");
});

Deno.test("published export: a CSV with no customer data and no spreadsheet formulas", async () => {
  const app = new Hono();
  const rows = [{ place_name: "=HYPERLINK(1)", brand_name: "Rubis", parish_name: "Saint Catherine", grade: "e10_87", price_per_litre: 207.5, confidence: "high", report_count: 6, valid_until: "2026-12-25", live: true }];
  registerPriceEngineAdmin(app, { admin: () => sbWith([], { rpc: () => ({ total: 1, rows }) }), can: can() });
  const res = await req(app, "/admin/prices/published/export?grade=e10_87&outdated=0", "platform_analyst");
  assertEquals(res.status, 200);
  assertEquals(res.headers.get("Content-Type"), "text/csv; charset=utf-8");
  const csv = await res.text();
  assert(csv.startsWith('station,brand,parish,grade'));
  assert(csv.includes(`"'=HYPERLINK(1)","Rubis","Saint Catherine","Gasolene 87","207.5","high","6","2026-12-25","Live"`));
});

Deno.test("Rule 8: reporters are a short code, the same every time", async () => {
  const app = new Hono();
  const rows = [{ reporter_key: "fleet:7d3c9a8e-0000-4000-8000-000000000001", source: "fleet", trust_weight: 2, reports: 4 }];
  registerPriceEngineAdmin(app, { admin: () => sbWith([], { rows }), can: can() });
  const body = await (await req(app, "/admin/prices/reporters", "platform_analyst")).json();
  assertEquals(customerKeys(body), []);
  assert(/^R-[0-9A-F]{6}$/.test(body.items[0].reporter_code));
  assertEquals(body.items[0].reporter_code, await reporterCode(rows[0].reporter_key));
  assert((await reporterCode("fleet:a")) !== (await reporterCode("fleet:b")));
});

Deno.test("fix a price: one price per litre, never amount or litres", async () => {
  const calls: Calls = [];
  const app = new Hono();
  registerPriceEngineAdmin(app, { admin: () => sbWith(calls), can: can() });
  const missing = await req(app, "/admin/prices/review/fleet/r1/fix", "platform_support", "POST", { litres: 30, amount: 6000 });
  assertEquals(missing.status, 400);
  assertEquals((await missing.json()).error, "Enter the price per litre");
  const ok = await req(app, "/admin/prices/review/fleet/r1/fix", "platform_support", "POST", { pricePerLitre: 205.9 });
  assertEquals(ok.status, 200);
  assertEquals(calls.length, 1);
  assertEquals(calls[0].name, "price_engine_fix_price");
  assertEquals(calls[0].args.p_price, 205.9);
  assertEquals("p_litres" in calls[0].args || "p_amount" in calls[0].args, false);
});

Deno.test("customer-data rule: nested keys found and stripped", () => {
  const value = { a: [{ organization_id: 1, ok: 2, deep: { driverName: "x", litres: 3 } }], vehicle_plate: "P" };
  assertEquals(customerKeys(value).sort(), ["driverName", "litres", "organization_id", "vehicle_plate"].sort());
  assertEquals(customerKeys(stripCustomer(value)), []);
  assertEquals(stripCustomer(value) as unknown, { a: [{ ok: 2, deep: {} }] });
});

function placeApp(calls: Calls, place: Record<string, unknown>, gate: unknown) {
  const app = new Hono();
  registerPlaceAdmin(app, {
    admin: () => sbWith(calls, { one: place, rpc: (n) => (n === "verify_station" ? gate : null) }),
    requireOwner: async () => ({ id: "owner" }),
    requirePlatformAdmin: async () => ({ id: "owner" }),
    can: can(),
  });
  return app;
}

const STATION = { id: "s1", name: "Buds", place_type: "gas_station", lat: 18, lng: -77, status: "pending", pin_state: "offset" };

Deno.test("verify: a gas station goes through verify_station and returns its missing list", async () => {
  const calls: Calls = [];
  const app = placeApp(calls, STATION, { ok: false, missing: ["Brand"] });
  const res = await req(app, "/admin/register/s1/verify", "platform_support", "POST", { reason: "Looked" });
  assertEquals(res.status, 400);
  assertEquals(await res.json(), { ok: false, missing: ["Brand"] });
  assertEquals(calls.map((c) => c.name), ["verify_station"]);
  assertEquals(calls[0].args, { p_place_id: "s1", p_actor: "user-platform_support", p_reason: "Looked" });
});

Deno.test("verify: passes when the gate says ok; analyst is refused", async () => {
  const calls: Calls = [];
  const app = placeApp(calls, STATION, { ok: true });
  assertEquals((await req(app, "/admin/register/s1/verify", "platform_analyst", "POST", {})).status, 403);
  const res = await req(app, "/admin/register/s1/verify", "platform_owner", "POST", {});
  assertEquals(res.status, 200);
  assertEquals(calls.map((c) => c.name), ["verify_station"]);
});

Deno.test("bulk verify: every station through the gate, blocked ones listed with why", async () => {
  const calls: Calls = [];
  const app = placeApp(calls, STATION, { ok: false, missing: ["Pin checked"] });
  const res = await req(app, "/admin/register/bulk", "platform_support", "POST", { ids: ["s1", "s2"], action: "verify", reason: "Batch" });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.blocked, ["s1", "s2"]);
  assertEquals(body.why.s1, ["Pin checked"]);
  assertEquals(calls.filter((c) => c.name === "verify_station").length, 2);
});

Deno.test("choosing Verified in a save runs the gate; a bare duplicate is refused", async () => {
  const calls: Calls = [];
  const refused = placeApp(calls, STATION, { ok: false, missing: ["Brand"] });
  const no = await req(refused, "/admin/register/s1", "platform_owner", "PATCH", { status: "verified", name: "Buds" });
  assertEquals(no.status, 200);
  assertEquals(await no.json(), { id: "s1", ok: false, missing: ["Brand"] });
  const patch = calls.find((c) => c.name === "apply_register_update" || "p_patch" in c.args);
  if (patch) assertEquals("status" in (patch.args.p_patch as Record<string, unknown>), false);
  assertEquals(calls.filter((c) => c.name === "verify_station").length, 1);
  const dup = await req(refused, "/admin/register/s1", "platform_owner", "PATCH", { status: "duplicate" });
  assertEquals(dup.status, 400);
});

Deno.test("save with duplicateOf and bulk duplicate_of are real merges", async () => {
  const calls: Calls = [];
  const app = placeApp(calls, STATION, { ok: true });
  assertEquals((await req(app, "/admin/register/s1", "platform_owner", "PATCH", { duplicateOf: "keep-1", reason: "Same" })).status, 200);
  assertEquals((await req(app, "/admin/register/bulk", "platform_owner", "POST", { ids: ["s2", "keep-1"], action: "duplicate_of", duplicateOf: "keep-1", reason: "Same" })).status, 200);
  const merges = calls.filter((c) => c.name === "merge_place");
  assertEquals(merges.map((m) => [m.args.p_keep, m.args.p_drop]), [["keep-1", "s1"], ["keep-1", "s2"]]);
});

Deno.test("Rule 8: the review queue never carries a customer's fill", async () => {
  const app = placeApp([], STATION, { ok: true });
  const res = await req(app, "/admin/review", "platform_analyst");
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(customerKeys(body), []);
  assert(!JSON.stringify(body).includes("resolution-queue"));
});
