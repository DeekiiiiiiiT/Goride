import { assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { Hono } from "npm:hono@4.3.11";
import { groupIdeas, readChange, readFile, registerRoutesAdmin, Say } from "./routes_admin.ts";
import { readCountryFields, registerCountriesAdmin } from "./countries_admin.ts";

const R = "00000000-0000-4000-8000-000000000001", SEEN = "2026-12-25T10:00:00.123456+00:00";
function setup(role: string, answer: unknown = {}) {
  const asked: string[] = [];
  // deno-lint-ignore no-explicit-any
  const sb: any = { schema: () => ({ rpc: (fn: string, args: Record<string, unknown>) => { asked.push(`${fn} ${args.p_owner ?? ""}`.trim()); return Promise.resolve(answer instanceof Error ? { data: null, error: Object.assign({}, answer, { message: answer.message }) } : { data: answer, error: null }); } }) };
  const can = (c: { json: (b: unknown, s?: number) => Response }, right: string) => Promise.resolve(role === "platform_owner" || right === "fuel.view" || (role === "platform_support" && right === "stations.edit") ? { id: "me", email: "", role } : c.json({ error: "Your role can't do this." }, 403));
  const app = new Hono(), deps = { admin: () => sb, can: can as never, tell: () => Promise.resolve(), nameOf: () => Promise.resolve(null), keepPhoto: () => Promise.resolve("k"), email: () => Promise.resolve("sent" as const), later: () => {} };
  registerRoutesAdmin(app, deps);
  registerCountriesAdmin(app, deps);
  const send = async (method: string, path: string, body?: unknown) => { const r = await app.request(path, { method, body: body === undefined ? undefined : JSON.stringify(body) }); return [r.status, await r.json()] as const; };
  return { send, asked };
}

Deno.test("support checks, only the owner publishes, takes down or switches a country", async () => {
  const s = setup("platform_support");
  assertEquals((await s.send("PATCH", `/admin/routes/${R}/ab`, { seen: SEEN, fare: 200 }))[0], 200);
  assertEquals(s.asked, ["save_way false"]);
  for (const [path, body] of [[`/admin/routes/${R}/publish`, { seen: SEEN }], [`/admin/routes/${R}/ab/down`, { seen: SEEN, reason: "Closed" }], ["/admin/countries/JM/switch", { seen: SEEN, on: false }]] as const) assertEquals((await s.send("POST", path, body))[0], 403);
  assertEquals((await s.send("PUT", "/admin/scan-limit", { limit: 5 }))[0], 403);
  assertEquals((await setup("platform_analyst").send("POST", "/admin/routes", {}))[0], 403);
  assertEquals((await setup("platform_owner").send("POST", `/admin/routes/${R}/publish`, { seen: SEEN }))[0], 200);
});
Deno.test("the database's refusals keep their words; anything else never leaks", async () => {
  const known = setup("platform_owner", Object.assign(new Error("Check everything first"), { code: "PT409", details: "stand,fare" }));
  assertEquals(await known.send("POST", `/admin/routes/${R}/publish`, { seen: SEEN }), [409, { error: "Check everything first", missing: ["stand", "fare"] }]);
  const other = setup("platform_owner", Object.assign(new Error("relation secret"), { code: "42P01" }));
  assertEquals(await other.send("GET", "/admin/routes/home?country=JM"), [500, { error: "Couldn't load the routes" }]);
});
Deno.test("bad things are refused before the database", async () => {
  const s = setup("platform_owner");
  for (const [m, path, body] of [["GET", "/admin/routes/home?country=jamaica"], ["GET", "/admin/routes?country=JM&state=x"], ["GET", "/admin/routes/abc"], ["PATCH", `/admin/routes/${R}/up`, { seen: SEEN }], ["PATCH", `/admin/routes/${R}/ab`, { seen: "yesterday" }], ["PATCH", `/admin/routes/${R}/ab`, { seen: SEEN, fare: -1 }], ["POST", `/admin/routes/${R}/ab/down`, { seen: SEEN, reason: " " }], ["POST", "/admin/route-file/look", { country: "JM", rows: [] }], ["POST", "/admin/fares-to-check/" + R + "/ab", { seen: SEEN, until: SEEN, amount: null }]] as const) assertEquals((await s.send(m, path, body))[0] >= 400, true, path);
  assertEquals(s.asked, []);
  assertThrows(() => readFile({ country: "JM", rows: Array(5001).fill({}) }), Say, "5,000");
});
Deno.test("only known changes get through", () => {
  assertEquals(readChange({ via: "  Hill   Road ", state: "published", fare: "260", back: true, back_fare: "" }), { via: "Hill Road", fare: 260, back: true });
});
Deno.test("one card for a route several people asked for, and nobody named", () => {
  const idea = (id: string, user_id: string, from_name: string, fare: number | null) => ({ id, user_id, from_name, to_name: "Porus", type: null, fare, stand_note: null, created_at: "2026-12-2" + id });
  const got = groupIdeas([idea("1", "a", "May Pen", 200), idea("2", "b", "may pen", 220), idea("3", "b", "Newport", null)]);
  assertEquals(got.map((g) => [g.from, g.people, g.ids.length, g.fares]), [["May Pen", 2, 2, [200, 220]], ["Newport", 1, 1, []]]);
  assertEquals(JSON.stringify(got).includes("user"), false);
});
Deno.test("a country's fields", () => {
  assertEquals(readCountryFields({ phone_example: "246 555 0100", dial_code: "+1", currency: "bbd" }, {}), { currency: "BBD", dial_code: "1", phone_example: "246 555 0100", phone_pattern: "^[0-9]{10}$" });
  assertEquals("phone_pattern" in readCountryFields({ phone_example: "876-555-0100" }, { phone_pattern: "^(876|658)[2-9][0-9]{6}$" }), false);
  assertEquals(readCountryFields({ emergency: [{ kind: "police", number: "211" }, { kind: "fire", number: "" }], areas: ["A", "A", " "] }, {}), { emergency: [{ kind: "police", number: "211" }], areas: ["A"] });
  for (const bad of [{ box: { min_lat: 14, max_lat: 13, min_lng: 1, max_lng: 2 } }, { box: { min_lat: 14 } }, { time_zone: "Mars/One" }, { currency: "B1" }, { emergency: [{ kind: "army", number: "123" }] }, { papers: ["birth"] }, { week_starts_on: 9 }]) assertThrows(() => readCountryFields(bad, {}), Say);
});
