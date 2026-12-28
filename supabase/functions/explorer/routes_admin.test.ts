import { assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { Hono } from "npm:hono@4.3.11";
import { groupIdeas, readChange, readFile, readCentre, readStand, registerRoutesAdmin, Say } from "./routes_admin.ts";
import { readCountryFields, registerCountriesAdmin } from "./countries_admin.ts";

const R = "00000000-0000-4000-8000-000000000001", SEEN = "2026-12-25T10:00:00.123456+00:00";
function setup(role: string, answer: unknown = {}) {
  const asked: string[] = [];
  // deno-lint-ignore no-explicit-any
  const sb: any = { schema: () => ({ rpc: (fn: string, args: Record<string, unknown>) => { asked.push(`${fn} ${args.p_owner ?? ""}`.trim()); return Promise.resolve(answer instanceof Error ? { data: null, error: Object.assign({}, answer, { message: answer.message }) } : { data: answer, error: null }); } }) };
  const can = (c: { json: (b: unknown, s?: number) => Response }, right: string) => Promise.resolve(role === "platform_owner" || right === "fuel.view" || (role === "platform_support" && right === "stations.edit") ? { id: "me", email: "", role } : c.json({ error: "Your role can't do this." }, 403));
  const app = new Hono(), deps = { admin: () => sb, can: can as never, tell: () => Promise.resolve(), nameOf: () => Promise.resolve(null), keepPhoto: () => Promise.resolve("k"), photos: { keep: () => Promise.resolve("k"), drop: () => Promise.resolve() }, email: () => Promise.resolve("sent" as const), later: () => {} };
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
  assertEquals([readChange({ anywhere: true }), readChange({ anywhere: "yes", stands: [] })], [{ anywhere: true }, { stands: [] }]);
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

const PIN = { country: "jm", key: R, town: "JM1", name: " Main  Stand ", lat: 17.99, lng: -76.95, accuracy: 8.44, goes: [{ town: "JM2", type: "route_taxi", fare: "150", back: true }, { name: "Ensom City", type: "route_taxi", fare: "" }] };
Deno.test("a pinned stand: only what is known gets through", () => {
  const got = readStand({ ...PIN, status: "published", opening: { mon: ["05:00", "22:00"] } });
  assertEquals([got.country, got.stand.name, got.stand.accuracy, got.stand.into, "status" in got.stand], ["JM", "Main Stand", 8.4, null, false]);
  assertEquals(got.stand.goes, [{ town: "JM2", name: "", type: "route_taxi", route: null, fare: 150, back: true }, { town: null, name: "Ensom City", type: "route_taxi", route: null, fare: null, back: false }]);
  for (const bad of [{ key: "x" }, { name: "A" }, { lat: null }, { lat: 91 }, { lng: "x" }, { goes: {} }, { goes: [{ type: "route_taxi" }] }, { goes: [{ town: "JM2" }] }, { goes: [PIN.goes[0], PIN.goes[0]] }, { goes: [{ ...PIN.goes[0], fare: -1 }] }, { different: [1] }]) assertThrows(() => readStand({ ...PIN, ...bad }), Say);
});
Deno.test("a stand close by is asked about, and its photos aren't left behind", async () => {
  const run = async (body: Record<string, unknown>, answers: Record<string, unknown>, role = "platform_support") => {
    const asked: string[] = [], dropped: string[] = []; let n = 0;
    // deno-lint-ignore no-explicit-any
    const q: any = { select: () => q, eq: () => q, maybeSingle: () => Promise.resolve({ data: answers[asked.at(-1) ?? "had"] ?? null, error: null }) };
    // deno-lint-ignore no-explicit-any
    const sb: any = { schema: () => ({ from: (t: string) => { asked.push(t); return q; }, rpc: (fn: string) => { asked.push(fn); const a = answers[fn]; return Promise.resolve(a instanceof Error ? { data: null, error: a } : { data: a, error: null }); } }) };
    const app = new Hono();
    // deno-lint-ignore no-explicit-any
    registerRoutesAdmin(app, { admin: () => sb, can: ((c: any) => Promise.resolve(role === "platform_analyst" ? c.json({}, 403) : { id: "me", email: "", role })) as never, tell: () => Promise.resolve(), nameOf: () => Promise.resolve(null), keepPhoto: () => Promise.resolve("k"), photos: { keep: () => Promise.resolve("k" + ++n), drop: (k) => { dropped.push(...k); return Promise.resolve(); } } });
    const r = await app.request("/admin/stands/pin", { method: "POST", body: JSON.stringify(body) });
    return { status: r.status, body: await r.json(), asked, dropped, kept: n };
  };
  const near = [{ id: "s1" }], photos = { ...PIN, photo: "a", photo2: "b" };
  let got = await run(photos, { near_stands: near });
  assertEquals([got.status, got.body.near, got.kept], [409, near, 0]);
  got = await run(photos, { near_stands: [], save_stand: { near } });
  assertEquals([got.status, got.dropped], [409, ["k1", "k2"]]);
  got = await run({ ...photos, into: "s1" }, { save_stand: { id: "s1" }, place: { attributes: { photo_key: "own", photo2_key: "k2" } } });
  assertEquals([got.status, got.body.id, got.dropped, got.asked.includes("near_stands")], [200, "s1", ["k1"], false]);
  got = await run(photos, { stand_survey: { place_id: "s9" } });
  assertEquals([got.body, got.kept], [{ id: "s9", already: true }, 0]);
  got = await run(photos, { near_stands: [], save_stand: Object.assign(new Error("gone"), { code: "08006" }) });
  assertEquals([got.status, got.dropped], [500, []]);
  assertEquals((await run(photos, {}, "platform_analyst")).status, 403);
});

const CENTRE = { key: R, name: " Main  Terminus ", town: "JM1", lat: 17.99, lng: -76.95 };
Deno.test("a transport centre: only what is known gets through", () => {
  assertEquals(readCentre({ ...CENTRE, status: "published" }), { key: R, name: "Main Terminus", town: "JM1", lat: 17.99, lng: -76.95 });
  for (const bad of [{ key: "x" }, { name: "A" }, { town: "" }, { lat: null }, { lng: 181 }]) assertThrows(() => readCentre({ ...CENTRE, ...bad }), Say);
  assertEquals(readStand(PIN).centre, null);
  assertEquals(readStand({ ...PIN, centre: CENTRE }).centre?.name, "Main Terminus");
  assertThrows(() => readStand({ ...PIN, centre: { ...CENTRE, name: "" } }), Say);
});
Deno.test("transport centres: each call goes to its own function, and look-only staff can't", async () => {
  const run = async (method: string, path: string, body?: Record<string, unknown>, role = "platform_support") => {
    const asked: [string, Record<string, unknown>][] = [];
    // deno-lint-ignore no-explicit-any
    const q: any = { select: () => q, eq: () => q, maybeSingle: () => Promise.resolve({ data: null, error: null }) };
    // deno-lint-ignore no-explicit-any
    const sb: any = { schema: () => ({ from: () => q, rpc: (fn: string, args: Record<string, unknown>) => { asked.push([fn, args]); return Promise.resolve({ data: fn === "near_stands" ? [] : fn === "apart_stands" ? ["s8"] : { id: "p", key: R, centres: [], towns: [] }, error: null }); } }) };
    const app = new Hono();
    // deno-lint-ignore no-explicit-any
    registerRoutesAdmin(app, { admin: () => sb, can: ((c: any) => Promise.resolve(role === "platform_analyst" ? c.json({}, 403) : { id: "me", email: "", role })) as never, tell: () => Promise.resolve(), nameOf: () => Promise.resolve(null), keepPhoto: () => Promise.resolve("k"), photos: { keep: () => Promise.resolve("k"), drop: () => Promise.resolve() } });
    const r = await app.request(path, { method, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null), asked };
  };
  let got = await run("POST", "/admin/centres", { country: "jm", ...CENTRE });
  assertEquals([got.status, got.asked[0][0], got.asked[0][1]], [200, "save_centre", { p_country: "JM", p_key: R, p_actor: "me", p_centre: { name: "Main Terminus", town: "JM1", lat: 17.99, lng: -76.95 } }]);
  got = await run("PATCH", `/admin/centres/${R}`, { country: "JM", ...CENTRE, key: "other" });
  assertEquals([got.status, got.asked[0][0], got.asked[0][1].p_key], [200, "change_centre", R]);
  got = await run("DELETE", `/admin/centres/${R}?country=JM`);
  assertEquals([got.status, got.asked[0]], [200, ["drop_centre", { p_country: "JM", p_key: R }]]);
  got = await run("POST", "/admin/stands/s1/centre", { country: "JM", centre: null });
  assertEquals([got.status, got.asked[0]], [200, ["move_stand", { p_country: "JM", p_stand: "s1", p_key: null }]]);
  got = await run("POST", "/admin/stands/pin", { ...PIN, centre: CENTRE });
  assertEquals([got.status, got.asked.at(-1)![0], (got.asked.at(-1)![1].p_centre as { key: string }).key], [200, "save_centre_stand", R]);
  assertEquals([got.asked[1][1].p_not, (got.asked.at(-1)![1].p_stand as { different: string[] }).different], [["s8"], ["s8"]]);
  got = await run("GET", "/admin/stand-kit?country=JM");
  assertEquals([got.status, got.asked.map(([fn]) => fn), got.body.kit.centres], [200, ["stand_kit", "desk_centres"], []]);
  assertEquals((await run("DELETE", "/admin/centres/nope?country=JM")).status, 404);
  assertEquals((await run("POST", "/admin/centres", { country: "JM", ...CENTRE }, "platform_analyst")).status, 403);
});
