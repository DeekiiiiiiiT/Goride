/** Nearby, search and towns without a database. The database's side: supabase/tests/plug_nearby_checks.sql. */
import { assertEquals } from "jsr:@std/assert@1";
import { Hono } from "https://deno.land/x/hono@v4.3.11/mod.ts";
import { registerNearbyRoutes } from "./nearbyRoutes.ts";

function setup(broken = "", wait: number | null = null, near: Record<string, unknown>[] = [{ id: "a" }], tolls: Record<string, unknown>[] = []) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const app = new Hono();
  registerNearbyRoutes(app, { salt: "s", jaa: (rows) => Promise.resolve(rows.map((r) => ({ ...r, jaa_prices: {} }))), rpc: (_schema, fn, args) => {
    if (fn !== "take_token") calls.push({ fn, args });
    return Promise.resolve(fn === broken ? { data: null, error: { message: "secret detail" } } : { data: fn === "take_token" ? wait : fn === "plug_place" ? null : fn === "plug_tolls" ? tolls : near, error: null });
  } });
  return { get: (path: string) => app.request(path), calls };
}
Deno.test("bad questions are refused before the database is asked", async () => {
  const { get, calls } = setup();
  for (const path of ["/v1/nearby", "/v1/nearby?country=JM", "/v1/nearby?country=JM&lat=95&lng=1", "/v1/nearby?country=Jamaica&lat=1&lng=1", "/v1/nearby?country=JM&lat=1&lng=1&types=A;drop", "/v1/nearby?country=JM&lat=1&lng=1&metres=-1", "/v1/search?country=JM&q=a", `/v1/search?country=JM&q=${"a".repeat(81)}`, "/v1/towns", "/v1/towns?country=JM&from=x", "/v1/ways?country=JM&from=JM0101", "/v1/ways?country=JM&from=JM0101&to=a%27b", "/v1/go?country=JM&lat=5", "/v1/help?country=JM"]) {
    const r = await get(path); assertEquals([path, r.status, r.headers.get("cache-control")], [path, 400, "no-store"]); await r.body?.cancel();
  }
  assertEquals(calls, []);
});
Deno.test("a point is rounded to about 1 km, and distance is held to about 10 km", async () => {
  const { get, calls } = setup();
  const r = await get("/v1/nearby?country=jm&lat=18.012377&lng=-76.797713&types=atm&metres=9999999");
  assertEquals([r.status, r.headers.get("cache-control"), await r.json()], [200, "public, max-age=60", { rows: [{ id: "a", jaa_prices: {} }], next: null }]);
  assertEquals(calls[0].args, { p_country: "JM", p_lat: 18.01, p_lng: -76.8, p_types: ["atm"], p_has: [], p_must: [], p_metres: 10900 });
  await (await get("/v1/search?country=JM&q=%20main%20")).body?.cancel();
  assertEquals(calls.slice(1).map((c) => [c.fn, c.args.p_words]), [["plug_towns", "main"], ["plug_search", "main"], ["plug_taxis", "main"]]);
});
Deno.test("none close: the nearest one is looked for once", async () => {
  const none = setup("", null, []);
  await (await none.get("/v1/nearby?country=JM&lat=18&lng=-77&types=gas_station&has=fuel_pump&metres=6900")).body?.cancel();
  assertEquals(none.calls.map((c) => [c.args.p_types, c.args.p_metres, c.args.p_limit]), [[["gas_station"], 6900, undefined], [["gas_station"], 50000, 200]]);
  const some = setup(); await (await some.get("/v1/nearby?country=JM&lat=18&lng=-77&types=atm&metres=1400")).body?.cancel(); assertEquals(some.calls.length, 1);
});
Deno.test("another mechanic or parts store is never told of, only partners", async () => {
  const rows = [{ id: "a", type: "mechanic_garage" }, { id: "b", type: "mechanic_garage", garage: true }, { id: "c", type: "parts_store", shop: false }, { id: "d", type: "parts_store", shop: true }, { id: "e", type: "atm" }], { get } = setup("", null, rows), ids = (r: { id: string }[]) => r.map((x) => x.id);
  assertEquals(ids((await (await get("/v1/nearby?country=JM&lat=18&lng=-77&types=mechanic_garage")).json()).rows), ["b", "d", "e"]);
  assertEquals(ids((await (await get("/v1/search?country=JM&q=main")).json()).places), ["b", "d", "e"]);
});
Deno.test("tolls are all given, and one near somebody says its price", async () => {
  const toll = { prices: [{ id: "class1", cash: 380 }], trips: [] }, { get, calls } = setup("", null, [{ id: "t", type: "toll_plaza" }], [{ id: "t", type: "toll_plaza", toll }]);
  assertEquals((await (await get("/v1/toll-prices?country=JM")).json()).rows, [{ id: "t", type: "toll_plaza", toll }]); assertEquals(calls.map((c) => c.args), [{ p_country: "JM" }]);
  assertEquals((await (await get("/v1/nearby?country=JM&lat=18&lng=-77&types=toll_plaza")).json()).rows[0].toll, toll);
  const bad = await get("/v1/toll-prices"); assertEquals(bad.status, 400); await bad.body?.cancel();
});
Deno.test("routes and help ask the database the right thing", async () => {
  const { get, calls } = setup();
  for (const path of ["/v1/go?country=JM&lat=18.0421&lng=-77.5087", "/v1/go?country=JM&from=JM040512", "/v1/ways?country=JM&from=JM040512&to=JM040302", "/v1/towns?country=JM&from=JM040512", "/v1/towns?country=JM", "/v1/routes/r.ab", "/v1/buses/b.ab", "/v1/all-routes?country=JM", "/v1/go?country=JM&from=JM040512&buses=1", "/v1/ways?country=JM&from=JM040512&to=JM040302&buses=1", "/v1/towns?country=JM&from=JM040512&buses=1", "/v1/help?country=JM&lat=18.0421&lng=-77.5087"]) await (await get(path)).body?.cancel();
  assertEquals(calls.map((c) => c.fn), ["plug_go", "plug_go", "plug_ways", "plug_destinations", "plug_towns", "plug_route", "plug_bus", "plug_all_routes", "plug_go_all", "plug_ways_all", "plug_destinations_all", "plug_help"]);
  assertEquals([calls[0].args, calls[1].args.p_from, calls[2].args.p_to, calls[11].args.p_lat], [{ p_country: "JM", p_from: null, p_lat: 18.04, p_lng: -77.51 }, "JM040512", "JM040302", 18.04]);
  assertEquals(await (await get(`/v1/routes/${"x".repeat(81)}`)).json(), { route: null });
});
Deno.test("not found, too many, broken", async () => {
  assertEquals(await (await setup().get("/v1/place-page/x")).json(), { place: null });
  const many = await setup("", 41).get("/v1/towns?country=JM"); assertEquals([many.status, many.headers.get("retry-after")], [429, "41"]); await many.body?.cancel();
  const down = await setup("plug_nearby").get("/v1/nearby?country=JM&lat=1&lng=1"); assertEquals([down.status, await down.json()], [500, { error: "Couldn't load places" }]);
});
