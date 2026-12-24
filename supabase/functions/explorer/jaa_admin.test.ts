/**
 * The JAA list (docs/plans/dominion-jaa.md): reading JAA's file and the Dominion routes. The real guard
 * with only the role faked; the database functions are faked and every call is recorded.
 */
import { assert, assertEquals, assertThrows } from "jsr:@std/assert";
import { Hono } from "npm:hono@4.3.11";
import { fuelCanFrom } from "./fuel_guard.ts";
import { cell, registerJaaAdmin } from "./jaa_admin.ts";
import { csvRows, MAX_FILE, readReport, reportDate, ReportError } from "./jaa_report.ts";

const HEAD = "region_name,market_company_name,fuel_vendor_name,address,fuel_type_name,fuel_price,fuel_price_date,fuel_vendor_avg_price,report_avg_price";
const line = (o: Partial<Record<"parish" | "company" | "station" | "address" | "fuel" | "price" | "date", string>> = {}) =>
  [o.parish ?? "Clarendon      ", o.company ?? "COOL OASIS        ", o.station ?? "COOL OASIS MAY PEN   ", `"${o.address ?? "30 PAISLEY AVENUE                  \r\nMAY PEN,                       \r\n"}"`,
    o.fuel ?? "E10 - 87", o.price ?? "205.3000", o.date ?? "12/18/2026 00:00:00", "205.0800", "229.6557"].join(",");
const file = (...lines: string[]) => `\uFEFF${[HEAD, ...lines].join("\r\n")}\r\n`;

Deno.test("file: padding, line breaks inside an address and JAA's dates are read", () => {
  assertEquals(readReport(file(line(), line({ fuel: "ULSD", price: "260" }))), [
    { company: "COOL OASIS", station: "COOL OASIS MAY PEN", address: "30 PAISLEY AVENUE, MAY PEN", parish: "Clarendon", fuel: "E10 - 87", price: "205.3000", price_date: "2026-12-18" },
    { company: "COOL OASIS", station: "COOL OASIS MAY PEN", address: "30 PAISLEY AVENUE, MAY PEN", parish: "Clarendon", fuel: "ULSD", price: "260", price_date: "2026-12-18" },
  ]);
  assertEquals(readReport(file(line({ address: "" })))[0].address, "");
  assertEquals(csvRows('a,"b ""c"", d"\n\n1,2'), [["a", 'b "c", d'], ["1", "2"]]);
});

Deno.test("file: month first, real days only", () => {
  assertEquals(reportDate("1/2/2026"), "2026-01-02");
  for (const bad of ["18/12/2026 00:00:00", "02/30/2026", "2026-12-18", "12/18/26", ""]) assertEquals(reportDate(bad), null, bad);
});

Deno.test("file: anything odd refuses the whole file, in plain words", () => {
  const cases: [string, string, string][] = [
    ["another file", "name,lat,lng\nX,1,2", "This isn't JAA's Fuel Prices file"],
    ["no rows", file(), "no prices"],
    ["a column twice", file(line()).replace("report_avg_price", "fuel_price"), "This isn't JAA's"],
    ["cut short", file(line()).slice(0, -120), "cut short"],
    ["row too short", file(line(), "Clarendon,RUBIS"), "Row 3 is broken"],
    ["no station", file(line({ station: "  " })), "Row 2 has no brand"],
    ["words for a price", file(line({ price: "n/a" })), "a price Roam can't read"],
    ["zero", file(line({ price: "0.0000" })), "a price Roam can't read"],
    ["day first", file(line({ date: "18/12/2026 00:00:00" })), "a date Roam can't read"],
    ["huge", file(...Array(5001).fill(line())), "too big"],
  ];
  for (const [name, csv, words] of cases) {
    const err = assertThrows(() => readReport(csv), ReportError, undefined, name);
    assert(err.message.includes(words), `${name}: ${err.message}`);
  }
});

// ---- Routes ------------------------------------------------------------------------------------
type Calls = { name: string; args: Record<string, unknown> }[];
const ID = "11111111-1111-4111-8111-111111111111";
const BRAND = "22222222-2222-4222-8222-222222222222";

function appWith(calls: Calls, opts: { rpc?: (n: string) => { data?: unknown; error?: { message: string; code?: string } } } = {}) {
  const schema = {
    rpc: (name: string, args: Record<string, unknown> = {}) => {
      calls.push({ name, args });
      const a = opts.rpc?.(name) ?? {};
      return Promise.resolve({ data: a.data ?? null, error: a.error ?? null });
    },
  };
  const app = new Hono();
  registerJaaAdmin(app, {
    admin: () => ({ schema: () => schema }) as never,
    can: fuelCanFrom({
      requirePlatformAdmin: async (c) => {
        const who = (c.req.header("Authorization") || "").replace("Bearer ", "");
        return who ? { id: `user-${who}`, email: "" } : c.json({ error: "Sign in" }, 401);
      },
      roleNames: async (id) => [id.replace("user-", "")],
    }),
    nameOf: async () => "Dee",
    cron: async (r) => (r.headers.get("x-fleet-cron-secret") === "key" ? { ok: true } : { ok: false, status: 403, error: "Forbidden" }),
  });
  return app;
}
const send = (app: Hono, path: string, role: string, body?: unknown, headers: Record<string, string> = {}) =>
  app.request(path, { method: body === undefined ? "GET" : "POST", headers: { ...(role ? { Authorization: `Bearer ${role}` } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });

Deno.test("routes: signed out 401; analyst reads everything and changes nothing", async () => {
  assertEquals((await send(appWith([]), "/admin/jaa/overview", "")).status, 401);
  const calls: Calls = [];
  const app = appWith(calls, { rpc: (n) => ({ data: n === "jaa_price_state" ? [] : { rows: [], total: 0 } }) });
  for (const p of ["overview", "stations", `stations/${ID}`, "prices", "prices/export", "place/p1/prices"]) {
    assertEquals((await send(app, `/admin/jaa/${p}`, "platform_analyst")).status, 200, p);
  }
  calls.length = 0;
  for (const p of ["link", "skip", "undo", "same-as", "add"]) {
    assertEquals((await send(app, `/admin/jaa/stations/${ID}/${p}`, "platform_analyst", {})).status, 403, p);
  }
  assertEquals((await send(app, "/admin/jaa/upload", "platform_analyst", { csv: file(line()), save: true })).status, 403);
  assertEquals(calls, []);
});

Deno.test("routes: answers go to the database with who did it; its refusals come back in plain words", async () => {
  const calls: Calls = [];
  const app = appWith(calls, { rpc: () => ({ data: { ok: true } }) });
  assertEquals((await send(app, `/admin/jaa/stations/${ID}/link`, "platform_owner", { placeId: "p-1" })).status, 200);
  assertEquals(calls[0], { name: "jaa_decide", args: { p_id: ID, p_action: "link", p_place: "p-1", p_reason: null, p_note: null, p_actor: "user-platform_owner" } });
  await send(app, `/admin/jaa/stations/${ID}/skip`, "platform_owner", { reason: "drop table", note: "x" });
  assertEquals(calls[1].args.p_reason, null);
  const taken = appWith([], { rpc: () => ({ error: { message: "Someone already answered this station.", code: "P0409" } }) });
  const res = await send(taken, `/admin/jaa/stations/${ID}/undo`, "platform_owner", {});
  assertEquals([res.status, (await res.json()).error], [409, "Someone already answered this station."]);
  const broken = appWith([], { rpc: () => ({ error: { message: 'relation "x" does not exist', code: "42P01" } }) });
  const bad = await send(broken, `/admin/jaa/stations/${ID}/undo`, "platform_owner", {});
  assertEquals([bad.status, (await bad.json()).error], [500, "Couldn't undo. Nothing was changed."]);
  assertEquals((await send(app, "/admin/jaa/stations/nope/undo", "platform_owner", {})).status, 404);
});

Deno.test("routes: add needs the pin checked, a brand and a spot", async () => {
  const calls: Calls = [];
  const app = appWith(calls, { rpc: () => ({ data: { ok: true, place_id: "p9" } }) });
  const good = { name: "Rubis X", brandId: BRAND, lat: 18, lng: -77, pinChecked: true, reason: "Seen" };
  for (const over of [{ pinChecked: false }, { brandId: "x" }, { lat: "18" }]) {
    assertEquals((await send(app, `/admin/jaa/stations/${ID}/add`, "platform_owner", { ...good, ...over })).status, 400);
  }
  assertEquals(calls, []);
  const res = await send(app, `/admin/jaa/stations/${ID}/add`, "platform_owner", good);
  assertEquals((await res.json()).place_id, "p9");
  assertEquals(calls[0].args.p_actor, "user-platform_owner");
});

Deno.test("routes: a file is only checked until save is asked for, and who sent it is kept", async () => {
  const calls: Calls = [];
  const app = appWith(calls, { rpc: () => ({ data: { outcome: "ready", prices: 1 } }) });
  const csv = file(line());
  const up = (body: unknown) => send(app, "/admin/jaa/upload", "platform_support", body);
  assertEquals(await (await up({ csv, fileName: "Fuel Prices (1).csv", save: "yes" })).json(), { outcome: "ready", prices: 1 });
  await up({ csv, fileName: "Fuel Prices (1).csv", save: true });
  assertEquals(calls.map((c) => [c.name, c.args.p_save, c.args.p_file, c.args.p_actor]), [
    ["jaa_import_report", false, "Fuel Prices (1).csv", "user-platform_support"],
    ["jaa_import_report", true, "Fuel Prices (1).csv", "user-platform_support"],
  ]);
  calls.length = 0;
  for (const [body, status] of [[{}, 400], [{ csv: 5 }, 400], [{ csv: "a,b\n1,2", save: true }, 400], [{ csv: "x".repeat(MAX_FILE + 1) }, 413]] as const) {
    const res = await up(body);
    assertEquals(res.status, status);
    assert((await res.json()).error);
  }
  assertEquals(calls, []);
  const old = appWith([], { rpc: () => ({ error: { message: "This file is older than the one you have.", code: "P0001" } }) });
  const res = await send(old, "/admin/jaa/upload", "platform_owner", { csv, save: true });
  assertEquals([res.status, (await res.json()).error], [400, "This file is older than the one you have."]);
  // The public page read and its daily job are gone.
  assertEquals((await send(app, "/admin/jaa/check", "platform_owner", {})).status, 404);
  assertEquals((await send(app, "/jobs/jaa-check", "", {})).status, 404);
});

Deno.test("export: a name can't run as a formula", async () => {
  assertEquals(cell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  const app = appWith([], { rpc: () => ({ data: { rows: [{ station_name: "+BAD", price: 200, price_date: "2026-12-14", state: "filling" }] } }) });
  const csv = await (await send(app, "/admin/jaa/prices/export?fuel=diesel", "platform_analyst")).text();
  assert(csv.includes(`"'+BAD"`) && csv.includes("JAA price date") && csv.includes("Filling the gap"));
});

// ---- The saved login and pulls (§17) -------------------------------------------------------------
const as = (app: Hono, method: string, path: string, role: string, body?: unknown) =>
  app.request(path, { method, headers: role ? { Authorization: `Bearer ${role}` } : {}, body: body === undefined ? undefined : JSON.stringify(body) });
const SET = { schedule_on: true, days: [4], at_time: "07:00", skip_fuels: [], skip_parishes: ["Portland"], skip_companies: [], tell_failed: true };

Deno.test("login and settings: the owner only; the password goes to one database call and nowhere else", async () => {
  const calls: Calls = [];
  const app = appWith(calls);
  for (const role of ["platform_support", "platform_analyst"]) {
    assertEquals((await as(app, "GET", "/admin/jaa/settings", role)).status, 403);
    assertEquals((await as(app, "PUT", "/admin/jaa/settings", role, SET)).status, 403);
    assertEquals((await as(app, "PUT", "/admin/jaa/login", role, { username: "a", password: "b" })).status, 403);
    assertEquals((await as(app, "DELETE", "/admin/jaa/login", role)).status, 403);
  }
  assertEquals((await as(app, "PUT", "/admin/jaa/login", "", { username: "a", password: "b" })).status, 401);
  assertEquals(calls.length, 0);
  const res = await as(app, "PUT", "/admin/jaa/login", "platform_owner", { username: " roam ", password: " p w " });
  assertEquals(await res.json(), { ok: true });
  assertEquals(calls, [{ name: "jaa_login_save", args: { p_username: "roam", p_password: " p w ", p_actor: "user-platform_owner" } }]);
  for (const bad of [{}, { username: "a" }, { username: "", password: "b" }, { username: "a", password: 5 }, { username: "a", password: "x".repeat(201) }]) {
    assertEquals((await as(app, "PUT", "/admin/jaa/login", "platform_owner", bad)).status, 400);
  }
  assertEquals(calls.length, 1);
});

Deno.test("settings: only whole, sensible settings are saved", async () => {
  const calls: Calls = [];
  const app = appWith(calls);
  assertEquals((await as(app, "PUT", "/admin/jaa/settings", "platform_owner", { ...SET, other: 1 })).status, 200);
  assertEquals(calls[0].args.p, SET);
  for (const bad of [{ days: [] }, { days: [7] }, { days: "4" }, { at_time: "25:00" }, { at_time: "7:00" }, { schedule_on: "yes" }, { skip_fuels: [1] }, { skip_parishes: null }, { tell_failed: undefined }]) {
    assertEquals((await as(app, "PUT", "/admin/jaa/settings", "platform_owner", { ...SET, ...bad })).status, 400, JSON.stringify(bad));
  }
  assertEquals(calls.length, 1);
});

Deno.test("pull: every way it can end closes the run, and the schedule needs its key", async () => {
  const pull = async (fetched: unknown, role = "platform_support") => {
    const calls: Calls = [];
    const app = appWith(calls, {
      rpc: (n) => n === "jaa_pull_start" ? { data: ID } : n === "jaa_fetch_report" ? (fetched as { data?: unknown }) : n === "jaa_pull_finish" ? { data: { outcome: "saved", message: null, result: {} } } : {},
    });
    const res = await as(app, "POST", "/admin/jaa/pull", role, {});
    return { status: res.status, body: await res.json(), names: calls.map((c) => c.name) };
  };
  assertEquals((await pull({ data: { csv: file(line()) } }, "platform_analyst")).status, 403);
  const good = await pull({ data: { csv: file(line()) } });
  assertEquals([good.body.outcome, good.names], ["saved", ["jaa_pull_start", "jaa_fetch_report", "jaa_pull_finish"]]);
  for (const [fetched, words] of [
    [{ data: { reason: "refused" } }, "didn't accept"],
    [{ data: { reason: "changed" } }, "has changed"],
    [{ data: { reason: "new_login" } }, "Try again"],
    [{ data: { reason: "site_down" } }, "didn't answer"],
    [{ error: { message: "statement timeout", code: "57014" } }, "didn't answer"],
    [{ data: { csv: "a,b\n1,2" } }, "isn't JAA's"],
  ] as const) {
    const r = await pull(fetched);
    assertEquals([r.status, r.body.outcome, r.names.at(-1)], [200, "failed", "jaa_pull_fail"]);
    assert(r.body.message.includes(words), r.body.message);
  }
  const calls: Calls = [];
  const busy = appWith(calls, { rpc: () => ({ error: { message: "Roam is already getting the prices.", code: "P0409" } }) });
  assertEquals((await as(busy, "POST", "/admin/jaa/pull", "platform_owner", {})).status, 409);
  assertEquals((await busy.request("/jobs/jaa-pull", { method: "POST" })).status, 403);
  assertEquals(calls.length, 1);
  assertEquals((await busy.request("/jobs/jaa-pull", { method: "POST", headers: { "x-fleet-cron-secret": "key" } })).status, 409);
});

Deno.test("match up: read by an analyst, answered only with fuel.check, odd pairs refused whole", async () => {
  const calls: Calls = [];
  const app = appWith(calls, { rpc: (n) => ({ data: n === "jaa_match_list" ? { read: true, others: 0, rows: [{ id: "p1", answer: { by: "user-1" } }, { id: "p2", answer: null }] } : { matched: 1, failed: [], ok: true } }) });
  const list = await send(app, "/admin/jaa/match", "platform_analyst");
  assertEquals((await list.json()).rows, [{ id: "p1", answer: { by: "Dee" } }, { id: "p2", answer: null }]);
  assertEquals((await send(app, "/admin/jaa/match/p1/search?q=kew&brand=1", "platform_analyst")).status, 200);
  assertEquals(calls.at(-1)?.args, { p_place: "p1", p_q: "kew", p_brand: true, p_parish: false });
  calls.length = 0;
  for (const p of ["match", "match/p1/no", "match/p1/again", "match/p1/not-listed", "match/p1/undo"]) assertEquals((await send(app, `/admin/jaa/${p}`, "platform_analyst", {})).status, 403, p);
  for (const p of ["match", "match/p1/undo"]) assertEquals((await send(app, `/admin/jaa/${p}`, "", {})).status, 401, p);
  for (const pairs of [undefined, [], [{ place: "p1", site: "x" }], [{ place: "p1", site: ID }, { place: "p2", site: ID }], [{ place: "p1", site: ID }, { place: "p1", site: BRAND }], Array(501).fill({ place: "p1", site: ID })]) {
    assertEquals((await send(app, "/admin/jaa/match", "platform_owner", { pairs })).status, 400);
  }
  assertEquals((await send(app, "/admin/jaa/match/p1/no", "platform_owner", { sites: [] })).status, 400);
  assertEquals((await send(app, "/admin/jaa/match/p1/drop", "platform_owner", {})).status, 404);
  assertEquals(calls, []);
  assertEquals((await send(app, "/admin/jaa/match", "platform_owner", { pairs: [{ place: "p1", site: ID }], sameAddress: true })).status, 200);
  assertEquals(calls[0], { name: "jaa_match_save", args: { p_pairs: [{ place: "p1", site: ID }], p_same_address: true, p_actor: "user-platform_owner" } });
  await send(app, "/admin/jaa/match/p1/not-listed", "platform_owner", {});
  assertEquals(calls[1], { name: "jaa_match_act", args: { p_place: "p1", p_action: "not_listed", p_sites: [], p_actor: "user-platform_owner" } });
});

Deno.test("match up: when nothing could be matched the reason is shown", async () => {
  const app = appWith([], { rpc: () => ({ data: { matched: 0, failed: [{ place: "p1", message: "Someone just matched that station." }] } }) });
  const r = await send(app, "/admin/jaa/match", "platform_owner", { pairs: [{ place: "p1", site: ID }] });
  assertEquals([r.status, (await r.json()).error], [409, "Someone just matched that station."]);
});
