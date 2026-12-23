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
