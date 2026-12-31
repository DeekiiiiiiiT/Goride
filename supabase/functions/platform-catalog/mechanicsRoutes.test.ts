/** Finding a mechanic, without a database. What each answer holds is checked in supabase/tests/partners_mechanics_services_checks.sql. */
import { assert, assertEquals } from "jsr:@std/assert@1";
import { Hono } from "https://deno.land/x/hono@v4.3.11/mod.ts";
import { registerMechanicsRoutes } from "./mechanicsRoutes.ts";

function setup(answers: Record<string, unknown> = {}, broken = "") {
  const calls: { fn: string; args: Record<string, unknown> }[] = [], keys: string[] = [];
  const app = new Hono();
  registerMechanicsRoutes(app, { salt: "s", rpc: (fn, args) => {
    if (fn === "take_token") keys.push(String(args.p_key)); else calls.push({ fn, args });
    return Promise.resolve(fn === broken ? { data: null, error: { message: "secret detail" } } : { data: fn in answers ? answers[fn] : fn === "take_token" ? null : { rows: [] }, error: null });
  } });
  return { get: (path: string) => app.request(path), calls, keys };
}

Deno.test("mechanics: bad questions never reach the database or the limit", async () => {
  const { get, calls, keys } = setup();
  for (const path of ["/mechanics/services", "/mechanics/services?country=jm", "/mechanics/shops?country=JM", "/mechanics/shops?services=oil", "/mechanics/shops?country=JM&services=a1", "/mechanics/shops?country=JM&services=aa,bb,cc,dd,ee,ff", "/mechanics/shops?country=JM&services=oil&size=van",
    "/mechanics/shops?country=JM&services=oil&lat=91", "/mechanics/shops?country=JM&services=oil&lat=1e1", "/mechanics/shops?country=JM&services=oil&after=-1", "/shops/abc/times?day=2026-13-40", "/shops/abc/times?day=today"]) {
    const r = await get(path); assertEquals([path, r.status], [path, 400]); assert((await r.json()).error);
  }
  assertEquals([calls, keys], [[], []]);
});

Deno.test("mechanics: the question is passed on, with the spot rounded", async () => {
  const { get, calls } = setup({ plug_garage: { name: "G" }, plug_times: { days: [] } });
  for (const path of ["/mechanics/services?country=JM", "/mechanics/shops?country=JM&services=oil_filter,brakes,brakes&problem=1&size=suv&lat=18.012345&lng=-76.798765&sort=price&not=p1&after=20", "/shops/abc/services", "/shops/abc/times?day=2027-01-05"]) {
    const r = await get(path); assertEquals([path, r.status, r.headers.get("cache-control")], [path, 200, path.startsWith("/shops/") ? "no-store" : "public, max-age=60"]); await r.body?.cancel();
  }
  assertEquals(calls.map((c) => c.args), [{ p_country: "JM" }, { p: { country: "JM", services: ["oil_filter", "brakes"], problem: true, size: "suv", lat: 18.012, lng: -76.799, sort: "price", not: "p1", after: 20 } }, { p_place: "abc" }, { p_place: "abc", p_day: "2027-01-05" }]);
});

Deno.test("mechanics: not there, too many, broken", async () => {
  for (const path of ["/shops/abc/services", "/shops/abc/times"]) { const r = await setup({ plug_garage: null, plug_times: null }).get(path); assertEquals([path, r.status], [path, 404]); await r.body?.cancel(); }
  const many = await setup({ take_token: 9 }).get("/mechanics/services?country=JM"); assertEquals([many.status, many.headers.get("retry-after")], [429, "9"]); await many.body?.cancel();
  const down = await setup({}, "plug_services").get("/mechanics/services?country=JM"); assertEquals([down.status, await down.json()], [500, { error: "Couldn't load mechanics" }]);
});
