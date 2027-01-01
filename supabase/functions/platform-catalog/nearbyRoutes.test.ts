/** Nearby, search and towns without a database. The database's side: supabase/tests/plug_nearby_checks.sql. */
import { assertEquals } from "jsr:@std/assert@1";
import { Hono } from "https://deno.land/x/hono@v4.3.11/mod.ts";
import { fuelNearby, registerNearbyRoutes } from "./nearbyRoutes.ts";

function setup(broken = "", wait: number | null = null) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const app = new Hono();
  registerNearbyRoutes(app, { salt: "s", jaa: (rows) => Promise.resolve(rows.map((r) => ({ ...r, jaa_prices: {} }))), rpc: (_schema, fn, args) => {
    if (fn !== "take_token") calls.push({ fn, args });
    return Promise.resolve(fn === broken ? { data: null, error: { message: "secret detail" } } : { data: fn === "take_token" ? wait : fn === "plug_place" ? null : [{ id: "a" }], error: null });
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
Deno.test("a point is rounded to about 1 km, and distance is held to 50 km", async () => {
  const { get, calls } = setup();
  const r = await get("/v1/nearby?country=jm&lat=18.012377&lng=-76.797713&types=atm&metres=9999999");
  assertEquals([r.status, r.headers.get("cache-control"), await r.json()], [200, "public, max-age=60", { rows: [{ id: "a", jaa_prices: {} }], next: null }]);
  assertEquals(calls[0].args, { p_country: "JM", p_lat: 18.01, p_lng: -76.8, p_types: ["atm"], p_has: [], p_must: [], p_metres: 50000 });
  await (await get("/v1/search?country=JM&q=%20main%20")).body?.cancel();
  assertEquals(calls.slice(1).map((c) => [c.fn, c.args.p_words]), [["plug_towns", "main"], ["plug_search", "main"], ["plug_taxis", "main"]]);
});
Deno.test("gas stations stop at about 6 km, whatever is asked; with none that close, only the nearest", () => {
  const at = { lat: 18, lng: -77 }, pump = (id: string, km: number) => ({ id, type: "gas_station", lat: 18 + km / 111.2, lng: -77 }), atm = { id: "atm", type: "atm", lat: 18.4, lng: -77 };
  assertEquals(fuelNearby([pump("a", 1), pump("b", 6.5), atm, pump("c", 8), pump("d", 40)], at).map((r) => r.id), ["a", "b", "atm"]);
  assertEquals(fuelNearby([pump("d", 40), atm, pump("c", 8)], at).map((r) => r.id), ["atm", "c"]);
  assertEquals(fuelNearby([atm], at).map((r) => r.id), ["atm"]);
});
Deno.test("none close: the nearest gas station is looked for once, and only when gas was asked for", async () => {
  const { get, calls } = setup();
  await (await get("/v1/nearby?country=JM&lat=18&lng=-77&types=gas_station&has=fuel_pump&metres=6900")).body?.cancel();
  assertEquals(calls.map((c) => [c.args.p_types, c.args.p_metres, c.args.p_limit]), [[["gas_station"], 6900, undefined], [["gas_station"], 50000, 1]]);
  calls.length = 0; await (await get("/v1/nearby?country=JM&lat=18&lng=-77&types=atm&metres=1400")).body?.cancel(); assertEquals(calls.length, 1);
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
