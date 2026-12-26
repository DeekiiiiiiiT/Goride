import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { apart, type Book, lookAtFile, readFare, splitVia, townKey } from "./route_file.ts";

const T = (id: string, name: string, area: string, lat: number, lng: number) => ({ id, name, area, lat, lng });
const book = (more: Partial<Book> = {}): Book => ({
  towns: [T("M", "Mandeville", "Manchester", 18.04, -77.5), T("C", "Christiana", "Manchester", 18.17, -77.49), T("S", "Spalding", "Clarendon", 18.16, -77.44), T("B", "Montego Bay Business District", "Saint James", 18.47, -77.92), T("H", "Hopewell", "Hanover", 18.45, -78.03), T("P", "Porus", "Manchester", 18.03, -77.41)],
  names: [], types: [{ slug: "route_taxi", name: "Route Taxi", short: "Route taxi" }, { slug: "rural_stage", name: "Rural Stage Carriage", short: "Rural taxi" }], routes: [], rows: {}, ...more,
});
const row = (n: number, from: string, to: string, fare: unknown, type: unknown = null, area = "Manchester") => ({ n, area, from, to, fare, type });

Deno.test("names, via and fares are read the same however they are typed", () => {
  assertEquals(townKey("St. Ann''s Bay"), townKey("Saint Anns Bay"));
  assertEquals(splitVia("Downtown Via Tower Street"), { town: "Downtown", via: "Tower Street" });
  assertEquals(splitVia("Olivia"), { town: "Olivia", via: null });
  assertEquals([readFare("J$1,260"), readFare(260), readFare(""), readFare("Route Taxis"), readFare(0)], [1260, 260, null, null, null]);
  assertEquals([apart("chapleton", "chapelton"), apart("abc", "xyz")], [2, 3]);
});

Deno.test("a new route goes one way, to check; the same row twice counts once", () => {
  const l = lookAtFile([row(2, "Christiana", "Mandeville", 260), row(3, "Christiana", "Mandeville", 260)], book());
  assertEquals(l.counts, { rows: 2, added: 1, changed: 0, same: 1, unreadable: 0, left: 0 });
  assertEquals(l.routes, [{ id: null, type: "route_taxi", type_sure: false, a: "C", b: "M", via: null, goes: ["ab"], fares: { ab: 260 } }]);
});

Deno.test("listed from both ends: one route, both ways", () => {
  const l = lookAtFile([row(2, "Christiana", "Mandeville", 260), row(3, "Mandeville", "Christiana", 250)], book());
  assertEquals([l.counts.added, l.routes[0].goes, l.routes[0].fares], [1, ["ab", "ba"], { ab: 260, ba: 250 }]);
});

Deno.test("the kinds file fills in what the fares file didn't say", () => {
  const known = { id: "r1", type: "route_taxi", sure: false, a: "C", b: "M", via: null, ab: { state: "to_check", fare: 260 }, ba: { state: "unknown", fare: null } };
  const l = lookAtFile([row(2, "Christiana", "Mandeville", null, "Rural Stage Carriages")], book({ routes: [known] }));
  assertEquals([l.counts.added, l.counts.changed, l.routes[0].id, l.routes[0].type, l.routes[0].type_sure], [0, 1, "r1", "rural_stage", true]);
  // Known to be a route taxi: a rural one is another route.
  assertEquals(lookAtFile([row(2, "Christiana", "Mandeville", null, "Rural Stage Carriage")], book({ routes: [{ ...known, sure: true }] })).counts.added, 1);
});

Deno.test("another fare is asked about, and nothing changes until it is answered", () => {
  const known = { id: "r1", type: "route_taxi", sure: true, a: "M", b: "C", via: null, ab: { state: "published", fare: 250 }, ba: { state: "unknown", fare: null } };
  const file = [row(2, "Mandeville", "Christiana", 260)], first = lookAtFile(file, book({ routes: [known] }));
  assertEquals([first.routes, first.rows, first.asks.length, first.asks[0].kind], [[], [], 1, "fare"]);
  const id = first.asks[0].id;
  assertEquals(lookAtFile(file, book({ routes: [known] }), { fares: { [id]: "new" } }).routes[0].fares, { ab: 260 });
  const ours = lookAtFile(file, book({ routes: [known] }), { fares: { [id]: "ours" } });
  assertEquals([ours.routes, ours.rows[0].outcome, ours.asks], [[], "kept_ours", []]);
});

Deno.test("two fares for one route in one file are asked about too", () => {
  const l = lookAtFile([row(2, "Mandeville", "Christiana", 250), row(3, "Mandeville", "Christiana", 260)], book());
  assertEquals([l.routes[0].fares, l.asks[0].kind], [{ ab: 250 }, "fare"]);
});

Deno.test("a name is asked about once, with the towns it may be; a chosen one is remembered", () => {
  const file = [row(2, "Hopewell", "Montego Bay", 200, null, "St. James"), row(3, "Porus", "Montego Bay", 300, null, "St. James")], l = lookAtFile(file, book());
  const ask = l.asks.find((x) => x.kind === "name" && x.name === "Montego Bay");
  assertEquals(ask?.kind === "name" && [ask.rows, ask.maybe[0].id], [2, "B"]);
  const done = lookAtFile(file, book(), { names: { "saintjames|montegobay": "B" } });
  assertEquals(done.names, [{ area: "saintjames", spelling: "Montego Bay", key: "montegobay", pcode: "B" }]);
  // Hopewell is in another parish but close to Montego Bay. Porus is far away, so it is asked about.
  assertEquals([done.counts.added, done.asks.map((x) => x.kind === "name" && x.name)], [1, ["Porus"]]);
  // Next time nobody is asked.
  assertEquals(lookAtFile(file.slice(0, 1), book({ names: [{ area: "saintjames", key: "montegobay", id: "B" }] })).asks, []);
});

Deno.test("left out and unreadable rows are listed, never dropped", () => {
  const l = lookAtFile([row(2, "Nowhere Hill", "Mandeville", 100), row(3, "Porus", "Mandeville", null), row(4, "", "Mandeville", 90), row(5, "", "", null)], book(), { names: { "manchester|nowherehill": null } });
  assertEquals(l.rows.map((r) => [r.n, r.outcome]), [[2, "no_town"], [3, "unreadable"], [4, "unreadable"]]);
  assertEquals(l.asks.map((x) => x.kind === "row" && x.why), ["fare", "town"]);
  assertEquals(lookAtFile([row(3, "Porus", "Mandeville", null)], book(), { fixed: { "3": 180 } }).routes[0].fares, { ab: 180 });
});

Deno.test("loading the same file again adds nothing", () => {
  const file = [row(2, "Christiana", "Mandeville", 260), row(3, "Porus", "Mandeville", 140)], first = lookAtFile(file, book());
  const again = lookAtFile(file, book({ rows: Object.fromEntries(first.rows.map((r) => [r.key, r.outcome])) }));
  assertEquals([again.counts.added, again.counts.changed, again.counts.same, again.routes], [0, 0, 2, []]);
});
