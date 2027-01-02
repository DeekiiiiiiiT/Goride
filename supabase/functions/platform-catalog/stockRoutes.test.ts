/** Roam Plug's stock calls without a database. What each answer may hold is checked in supabase/tests/plug_store_stock_checks.sql. */
import { assert, assertEquals } from "jsr:@std/assert@1";
import { Hono } from "https://deno.land/x/hono@v4.3.11/mod.ts";
import { registerStockRoutes, whoAsks } from "./stockRoutes.ts";

const P = "7e57a000-0000-4000-8000-000000000101";
type Call = { fn: string; args: Record<string, unknown> };
function setup(answers: Record<string, unknown> = {}, broken = "") {
  const calls: Call[] = [], keys: string[] = [];
  const app = new Hono();
  registerStockRoutes(app, { salt: "s", rpc: (fn, args) => {
    if (fn === "take_token") keys.push(String(args.p_key)); else calls.push({ fn, args });
    return Promise.resolve(fn === broken ? { data: null, error: { message: "secret detail" } } : { data: fn in answers ? answers[fn] : fn === "take_token" ? null : { rows: [], next: null }, error: null });
  } });
  return { get: (path: string, headers: Record<string, string> = {}) => app.request(path, { headers }), post: (path: string, b: unknown) => app.request(path, { method: "POST", body: JSON.stringify(b) }), calls, keys };
}

Deno.test("bad questions are refused before the database or the limit is touched", async () => {
  const { get, post, calls, keys } = setup();
  for (const [path, status] of [["/parts/1", 404], [`/parts/x${P}/shops`, 404], [`/parts/${P}/shops?variant=1`, 400], [`/parts/${P}/shops?year=20`, 400], ["/car-stock", 400], [`/car-stock?variant=${P}&year=1e3`, 400],
    ["/find-parts", 400], ["/find-parts?q=ab", 400], ["/find-parts?q=a-%20b", 400], [`/find-parts?q=${"a".repeat(81)}`, 400], ["/find-parts?q=pads&after=-1", 400], ["/find-parts?q=pads&after=9999", 400]] as const) {
    const r = await get(path);
    assertEquals([path, r.status], [path, status]);
    assert((await r.json()).error); assertEquals(r.headers.get("cache-control"), "no-store");
  }
  assertEquals((await post("/nobody-had", { q: "ab" })).status, 400); assertEquals((await post("/nobody-had", null)).status, 400);
  for (const b of [{}, { kind: "sale" }, { kind: ["look"] }, null]) assertEquals((await post("/shops/abc/count", b)).status, 400);
  assertEquals((await post("/nobody-had", { partId: "1" })).status, 404); assertEquals((await post("/nobody-had", { partId: null })).status, 404); assertEquals((await get("/shops/abc/parts/1/photos")).status, 404);
  assertEquals([calls, keys], [[], []]);
});

Deno.test("answers are kept 30 seconds at most, and pass the right question on", async () => {
  const { get, calls } = setup({ plug_shop: { name: "S" }, plug_part: { part_id: P } });
  for (const path of [`/parts/${P}`, `/parts/${P}/shops?variant=${P}&year=2017&label=1`, `/car-stock?variant=${P}`, "/find-parts?q=%20brake%20pad%20&after=50", "/shops/abc", "/shops/abc/parts"]) {
    const r = await get(path); assertEquals([path, r.status, r.headers.get("cache-control")], [path, 200, "public, max-age=30"]);
  }
  assertEquals(calls.map((c) => c.fn), ["plug_part", "plug_part_shops", "plug_car_stock", "plug_find", "plug_shop", "plug_find"]);
  assertEquals(calls[1].args, { p_part: P, p_car: P, p_year: 2017, p_label: true });
  assertEquals(calls[3].args, { p_place: null, p_query: "brake pad", p_car: null, p_year: null, p_label: false, p_after: 50 });
  assertEquals(calls[5].args, { p_place: "abc", p_query: null, p_car: null, p_year: null, p_label: false, p_after: 0 });
});

Deno.test("a shop's parts for one's own vehicle, and the one tapped", async () => {
  const { get, calls } = setup(), args = { p_place: "abc", p_query: null, p_car: null, p_year: null, p_label: false, p_after: 0, p_item: null };
  for (const q of ["", `&variant=${P}&year=2017&label=1&q=pads&item=${P}&after=50`, "&item=x"]) { const r = await get(`/shops/abc/parts?mine=1${q}`); assertEquals(r.status, 200); await r.body?.cancel(); }
  assertEquals(calls, [{ fn: "plug_shop_parts", args }, { fn: "plug_shop_parts", args: { p_place: "abc", p_query: "pads", p_car: P, p_year: 2017, p_label: true, p_after: 50, p_item: P } }, { fn: "plug_shop_parts", args }]);
  const gone = await setup({ plug_shop_parts: null }).get("/shops/abc/parts?mine=1"); assertEquals(gone.status, 404); await gone.body?.cancel();
});

Deno.test("not found, too many, and broken: one plain sentence each", async () => {
  for (const path of [`/parts/${P}`, `/parts/${P}/shops`, "/shops/abc", "/shops/abc/parts"]) {
    const r = await setup({ plug_part: null, plug_part_shops: null, plug_shop: null, plug_find: null }).get(path); assertEquals([path, r.status], [path, 404]); await r.body?.cancel();
  }
  const many = await setup({ take_token: 41 }).get("/find-parts?q=pads");
  assertEquals([many.status, many.headers.get("retry-after"), await many.json()], [429, "41", { error: "Wait a minute, then try again" }]);
  const down = await setup({}, "plug_find").get("/find-parts?q=pads");
  assertEquals([down.status, await down.json()], [500, { error: "Couldn't load shops" }]);
});

Deno.test("nobody had it: kept only when that's true", async () => {
  const none = setup(); assertEquals((await none.post("/nobody-had", { q: "akebono", variant: P, name: "x" })).status, 200);
  assertEquals(none.calls.at(-1), { fn: "plug_nobody_had", args: { p_query: "akebono", p_car: P } });
  const part = (shops: unknown[], swaps: unknown[]) => setup({ plug_part_shops: { shops, swaps } });
  const gone = part([], []); await gone.post("/nobody-had", { partId: P, variant: P }); assertEquals(gone.calls.at(-1), { fn: "plug_nobody_had_part", args: { p_part: P, p_car: P } });
  for (const has of [part([1], []), part([], [1]), setup({ plug_part_shops: null })]) { assertEquals((await has.post("/nobody-had", { partId: P })).status, 200); assertEquals(has.calls.map((c) => c.fn), ["plug_part_shops"]); }
  const some = setup({ plug_find: { rows: [1], next: null } }); await some.post("/nobody-had", { q: "akebono" }); assertEquals(some.calls.map((c) => c.fn), ["plug_find"]);
});

Deno.test("who asks: a typed-in address changes nothing, and it's never kept as it is", async () => {
  const w = (h: Record<string, string>) => whoAsks(new Headers(h));
  assertEquals(w({ "cf-connecting-ip": "1.2.3.4", "x-forwarded-for": "9.9.9.9" }), "1.2.3.4");
  assertEquals(w({ "x-forwarded-for": "9.9.9.9, 1.2.3.4" }), "1.2.3.4"); assertEquals(w({}), "unknown");
  assertEquals(w({ "cf-connecting-ip": "2001:0DB8:a:b:1:2:3:4" }), "2001:db8:a:b"); assertEquals(w({ "cf-connecting-ip": "2001:db8::1" }), "2001:db8:0:0");
  const { get, keys } = setup();
  await get("/find-parts?q=pads", { "cf-connecting-ip": "1.2.3.4", "x-forwarded-for": "9.9.9.9" }); await get("/find-parts?q=oil filter", { "cf-connecting-ip": "1.2.3.4", "x-forwarded-for": "8.8.8.8" });
  assertEquals(keys[0], keys[1]); assert(/^plug-stock:[0-9a-f]{24}$/.test(keys[0]));
});

Deno.test("photos of a part, and counting: its own limit, the same answer always, nothing that joins two shops", async () => {
  const s = setup({ plug_item_photos: [{ big: "b", small: "s" }] });
  const r = await s.get(`/shops/abc/parts/${P}/photos`); assertEquals([r.status, await r.json()], [200, { photos: [{ big: "b", small: "s" }] }]); assertEquals(s.calls[0].args, { p_place: "abc", p_item: P });
  const gone = await setup({ plug_item_photos: null }).get(`/shops/abc/parts/${P}/photos`); assertEquals(gone.status, 404); await gone.body?.cancel();
  const c = setup(); const says: unknown[] = [];
  for (const [place, kind] of [["abc", "look"], ["abc", "call"], ["xyz", "look"], ["abc", "look"]]) { const a = await c.post(`/shops/${place}/count`, { kind }); says.push([a.status, await a.json(), a.headers.get("cache-control")]); }
  assertEquals(new Set(says.map((x) => JSON.stringify(x))).size, 1); assertEquals(says[0], [200, { ok: true }, "no-store"]);
  const who = c.calls.map((x) => x.args.p_who); assertEquals(new Set(who).size, 3); assertEquals(who[0], who[3]);
  assert(c.keys.every((k) => k.startsWith("plug-count:"))); assert(!JSON.stringify(c.calls).includes("unknown"));
});
