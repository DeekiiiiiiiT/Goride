import { assertEquals } from "jsr:@std/assert@1";
import { Hono } from "https://deno.land/x/hono@v4.3.11/mod.ts";
import { readUsed, registerUsedRoutes } from "./usedRoutes.ts";

Deno.test("only our own words are counted, and nothing else gets through", () => {
  const say = (b: unknown) => readUsed(JSON.stringify(b));
  assertEquals(say({ what: "open", way: "foot", country: "JM", phone: "x", lat: 18 }), { p_what: "open", p_way: "foot", p_country: "JM", p_first: null });
  assertEquals(say({ what: "first_open", way: "drive" })?.p_country, null);
  assertEquals(say({ what: "back_week_2", way: "foot", first: "2026-12-21" })?.p_first, "2026-12-21");
  for (const bad of [null, [], "open", { what: "opened", way: "foot" }, { what: "open", way: "boat" }, { what: "open", way: "foot", country: "jm" }, { what: "back_week_2", way: "foot" }, { what: "back_week_2", way: "foot", first: "2026-13-45" }]) assertEquals(say(bad), null);
  assertEquals(readUsed("{"), null);
  assertEquals(readUsed(JSON.stringify({ what: "open", way: "foot", x: "y".repeat(1100) })), null);
});
Deno.test("the address is never kept as it is, and too many are refused", async () => {
  const app = new Hono(), asked: Record<string, unknown>[] = [], counted: unknown[] = [];
  let wait: number | null = null;
  registerUsedRoutes(app, { salt: "s", limit: (_f, a) => { asked.push(a); return Promise.resolve({ data: wait, error: null }); }, count: (_f, a) => { counted.push(a); return Promise.resolve({ data: null, error: null }); } });
  const send = (b: unknown) => app.request("/used", { method: "POST", headers: { "cf-connecting-ip": "203.0.113.9" }, body: JSON.stringify(b) });
  assertEquals((await send({ what: "open", way: "foot" })).status, 200);
  assertEquals(String(asked[0].p_key).includes("203.0"), false);
  assertEquals((await send({ what: "nope", way: "foot" })).status, 400);
  wait = 20;
  const no = await send({ what: "open", way: "foot" });
  assertEquals([no.status, no.headers.get("Retry-After"), counted.length], [429, "20", 1]);
});
