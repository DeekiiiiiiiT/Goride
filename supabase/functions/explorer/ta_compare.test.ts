import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { Book, Known } from "./route_file.ts";
import { type Board, compare, type Kept, pageRow, type Source, typeOf, type WayNow } from "./ta_compare.ts";

const T = (id: string, name: string, area = "Clarendon", lat = 18, lng = -77) => ({ id, name, area, lat, lng });
const towns = [..."ABCDEFGHIJ"].map((l) => T(l, `Zed ${l.toLowerCase()}town`)).concat(T("Z", "Portzed"));
const R = (id: string, a: string, b: string, more: Partial<Known> = {}): Known => ({ id, type: "route_taxi", sure: true, a, b, via: null, ab: { state: "to_check", fare: null }, ba: { state: "unknown", fare: null }, ...more });
const book = (routes: Known[]): Book => ({ towns, names: [], types: [{ slug: "route_taxi", name: "Route Taxi", short: "Route taxi" }, { slug: "rural_stage", name: "Rural Stage Carriage", short: "Rural taxi" }], routes, rows: {} });
const S = (id: string, more: Partial<Source> = {}): Source => ({ id, what: "notice", title: id, day: "2026-06-02", kind: "route_taxi", state: "read", why: null, mark: id, allowed: null, rates: [], rows: 50, held: false, pending: false, failing: false, read: true, ...more });
const pages = [S("list", { what: "list_page" }), S("fares", { what: "fares_page" }), S("kinds", { what: "routes_page" })];
let n = 0;
const said = (source: string, from: string, amount: number | null, start: string | null = "2026-07-01", more: { km?: number; fits?: boolean | null; via?: string; type?: string | null; to?: string; area?: string } = {}): Kept => [source, n++, more.area ?? "Clarendon", from.length === 1 ? `Zed ${from.toLowerCase()}town` : from, more.to ?? "Portzed", more.via ?? null, more.type === undefined ? "route_taxi" : more.type, start, more.km ?? null, amount, more.fits ?? null];
const way = (route: string, ours: number | null, more: { stand?: [number, string]; live?: number; way?: "ab" | "ba" } = {}): WayNow => [route, more.way ?? "ab", null, more.stand?.[0] ?? null, more.stand?.[1] ?? null, more.live ?? null, ours];
const run = (board: Partial<Board>, routes: Known[], day = "2026-12-27") => compare({ sources: [...pages, S("main")], rows: [], ways: [], ...board }, book(routes), day);
const short = (c: ReturnType<typeof compare>) => c.items.map((i) => [i.kind, i.why ?? "", i.route_id ?? "", i.amount ?? null]);

Deno.test("the newest notice whose day has come wins, and a parish's own beats the main one", () => {
  const sources = [...pages, S("main"), S("own", { day: "2026-06-02", rows: 5 })], rows = [said("main", "A", 160, "2026-06-02"), said("main", "A", 170), said("own", "A", 180), said("main", "A", 190, "2027-01-01")];
  const c = run({ sources, rows, ways: [way("r", 150)] }, [R("r", "A", "Z")]);
  assertEquals(short(c), [["price", "", "r", 180], ["later", "", "r", 190]]);
  assertEquals(c.official, [{ route: "r", way: "ab", amount: 180, start: "2026-07-01" }]);
  assertEquals(short(run({ sources, rows, ways: [way("r", 150)] }, [R("r", "A", "Z")], "2026-06-10")), [["price", "", "r", 160], ["later", "", "r", 180]]);
  assertEquals(short(run({ sources, rows, ways: [way("r", 150)] }, [R("r", "A", "Z")], "2027-01-01")), [["price", "", "r", 190]]);
});
Deno.test("the same price as ours is nothing to do; the old page's price is never offered", () => {
  assertEquals(short(run({ rows: [said("main", "A", 170), said("fares", "B", 140, null, { type: null })], ways: [way("r", 170), way("q", null)] }, [R("r", "A", "Z"), R("q", "B", "Z")])), []);
});
Deno.test("a price that jumps more than the others needs a look, before and after the rest are used", () => {
  const list = [..."ABCDEF"], routes = list.map((l) => R(l, l, "Z")), rows = list.map((l) => said("main", l, l === "F" ? 210 : 168));
  assertEquals(short(run({ rows, ways: list.map((l) => way(l, 140)) }, routes)).map((x) => x[1]), ["", "", "", "", "", "odd"]);
  assertEquals(short(run({ rows, ways: list.map((l) => way(l, l === "F" ? 140 : 168)) }, routes)), [["price", "odd", "F", 210]]);
});
Deno.test("a notice that would lower most prices, or raise them too much, is held; an older one still answers; a yes lets it through", () => {
  const list = [..."ABCDEF"], routes = list.map((l) => R(l, l, "Z")), ways = list.map((l) => way(l, 140));
  const rows = [...list.map((l) => said("new", l, 100)), ...list.map((l) => said("main", l, 160, "2026-06-02"))], sources = [...pages, S("main"), S("new", { day: "2026-07-01" })];
  const c = run({ sources, rows, ways }, routes);
  assertEquals([c.held.map((h) => h.id), c.whole, c.items.filter((i) => i.kind === "price").map((i) => i.amount), c.items.filter((i) => i.kind === "held").length], [["new"], false, [160, 160, 160, 160, 160, 160], 1]);
  assertEquals(run({ sources: [...pages, S("new", { allowed: "new" })], rows, ways }, routes).held, []);
  assertEquals(run({ sources: [...pages, S("new")], rows: list.map((l) => said("new", l, 200)), ways }, routes).held.length, 1);
});
Deno.test("a price that doesn't add up, or two prices in one notice, is never offered as a price", () => {
  const july = { start: "2026-07-01", base: 132, perKm: 8.64, round: 10 };
  const a = run({ sources: [...pages, S("main", { rates: [july] }), S("own", { rows: 5 })], rows: [said("own", "A", 180, "2026-07-01", { km: 8.3 })], ways: [way("r", 160)] }, [R("r", "A", "Z")]);
  assertEquals([short(a), a.items[0].facts, a.official], [[["unsure", "", "r", 180]], { km: 8.3, should: 200 }, []]);
  const b = run({ rows: [said("main", "A", 180), said("main", "A", 200)], ways: [way("r", 160)] }, [R("r", "A", "Z")]);
  assertEquals([b.items[0].kind, b.items[0].facts?.two], ["unsure", 200]);
});
Deno.test("a fare asked at the stand after the notice began, and different, asks which one", () => {
  const go = (stand: [number, string]) => short(run({ rows: [said("main", "A", 170)], ways: [way("r", 150, { stand })] }, [R("r", "A", "Z")]))[0][1];
  assertEquals([go([180, "2026-08-01"]), go([180, "2026-05-01"]), go([170, "2026-08-01"])], ["stand", "", ""]);
});
Deno.test("the way back is its own way, and one kind's price never lands on the other's route", () => {
  const back = run({ rows: [said("main", "Portzed", 170, "2026-07-01", { to: "Zed atown" })], ways: [way("r", 150), way("r", null, { way: "ba" })] }, [R("r", "A", "Z")]);
  assertEquals(back.items.map((i) => [i.way, i.was ?? null, i.amount]), [["ba", null, 170]]);
  const two = run({ rows: [said("main", "A", 170), said("main", "A", 90, "2026-07-01", { type: "rural_stage" })], ways: [way("r", 150), way("s", 80)] }, [R("r", "A", "Z"), R("s", "A", "Z", { type: "rural_stage" })]);
  assertEquals(two.items.map((i) => [i.route_id, i.amount]).sort(), [["r", 170], ["s", 90]]);
});
Deno.test("a route we don't have is new, once for each kind and each via; a kind nobody knew is not new", () => {
  const c = run({ rows: [said("main", "A", 170), said("main", "A", 190, "2026-07-01", { via: "Hill" }), said("kinds", "A", null, null), said("fares", "B", 140, null, { type: null })] }, []);
  assertEquals(c.items.map((i) => [i.kind, i.from_name, i.type, i.via, i.amount, i.facts?.old ?? null]), [["new_route", "Zed atown", "route_taxi", null, 170, null], ["new_route", "Zed atown", "route_taxi", "Hill", 190, null], ["new_route", "Zed btown", null, null, null, 140]]);
  assertEquals(short(run({ rows: [said("kinds", "A", null, null, { type: "rural_stage" })], ways: [way("r", 150)] }, [R("r", "A", "Z", { sure: false })])), []);
});
Deno.test("a place we don't know is asked about once, with how many routes need it", () => {
  const c = run({ rows: [said("main", "Nowhere", 170), said("main", "Nowhere", 160, "2026-06-02"), said("main", "Nowhere", 170, "2026-07-01", { to: "Zed atown" }), said("kinds", "Nowhere", null, null)] }, []);
  assertEquals(c.items.map((i) => [i.kind, i.from_name, i.rows, i.key]), [["place", "Nowhere", 2, "place|clarendon|nowhere"]]);
});
Deno.test("routes count as seen, and only a full look can miss one", () => {
  const c = run({ rows: [said("kinds", "A", null, null)], ways: [] }, [R("r", "A", "Z"), R("q", "B", "Z")]);
  assertEquals([c.seen, c.whole, c.items], [["r"], true, []]);
  assertEquals([run({ sources: [...pages, S("main", { pending: true })] }, []).whole, run({ sources: pages.map((p) => ({ ...p, read: false })) }, []).whole], [false, false]);
});
Deno.test("notices we can't read are listed", () => {
  const c = run({ sources: [...pages, S("x", { state: "unknown", why: "It isn't a PDF" }), S("y", { state: "no_file" })] }, []);
  assertEquals(c.items.map((i) => [i.kind, i.print]), [["notice", "unknown"], ["notice", "no_file"]]);
});
Deno.test("a page's row", () => {
  const b = book([]);
  assertEquals(["Route Taxis", "Route taxi", "Rural Stage Carriages", "$89"].map((t) => typeOf(t, b)), ["route_taxi", "route_taxi", "rural_stage", null]);
  assertEquals(pageRow("fares_page", { area: "Clarendon", from: "Zed via Hill", to: "Wye", value: "$1,160.00" }, 3, b), { n: 3, area: "Clarendon", from_name: "Zed", to_name: "Wye", via: "Hill", type: null, start: null, km: null, amount: 1160, fits: null });
});
