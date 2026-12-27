import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import { busPage } from "../../../scripts/lib/busFakePage.mjs";
import { doubtReading, fareOf, priced, readBuses } from "./bus_read.ts";

const at = (name: string, i = 0) => ({ name, area: "St. Zed", lat: 18 + i / 100, lng: -77 });
const STOPS = { stop_a: at("Alpha {Mall]"), stop_b: at('Beta "B" Road', 1), stop_c: at("Gamma", 2), stop_far: { name: "Broken", area: "St. Zed", lat: 1806078, lng: -76.8 }, stop_unused: at("Unused", 3) };
const bus = (id: string, more = {}) => ({ id, stops: ["stop_a", "stop_b"], cash: 100, card: 50, ...more });
const many = (n: number, more = {}) => Array.from({ length: n }, (_, i) => bus(`Z${i}`, more));

Deno.test("buses, stops and fares are read as written", () => {
  const r = readBuses(busPage(STOPS, [bus("7Ax", { c1: 20, c2: 25 }), bus("900", { type: "Rural Stage Carriage Route", cash: "$1,200", card: "-", stops: ["stop_a", "stop_st_nowhere", "stop_c"] }), bus("8", { type: "Premium Express Routes", cash: "" }), bus("9", { type: "Express Routes" }), bus("901", { type: "Express Carriage Route (Rural)" })]));
  assertEquals(r.routes.map((x) => [x.number, x.kind, x.fares.cash, x.fares.card, x.fares.c1, x.fares.c2]), [["7Ax", "city", 100, 50, 20, 25], ["900", "country", 1200, null, null, null], ["8", "premium", null, 50, null, null], ["9", "express", 100, 50, null, null], ["901", "country", 100, 50, null, null]]);
  assertEquals(r.stops.map((s) => s.key), ["stop_a", "stop_b", "stop_c", "stop_st_nowhere"]); // the ones no bus uses are left out
  assertEquals(r.stops[0], { key: "stop_a", name: "Alpha {Mall]", area: "St. Zed", lat: 18, lng: -77 });
  assertEquals(r.stops[1].name, 'Beta "B" Road');
  assertEquals(r.stops[3], { key: "stop_st_nowhere", name: "St Nowhere", area: null, lat: null, lng: null });
});
Deno.test("a broken pin is no pin, and the same stop twice in a row is once", () => {
  const r = readBuses(busPage(STOPS, [bus("1", { stops: ["stop_a", "stop_a", "stop_far", "stop_a"] })]));
  assertEquals([r.stops.find((s) => s.key === "stop_far")?.lat, r.stops.find((s) => s.key === "stop_far")?.lng], [null, null]);
  assertEquals(r.routes[0].stops, ["stop_a", "stop_far", "stop_a"]);
});
Deno.test("a page that isn't whole is never used", () => {
  const whole = busPage(STOPS, many(160));
  assertThrows(() => readBuses(whole.slice(0, whole.lastIndexOf("Z130"))), Error, "cut off");
  assertThrows(() => readBuses("<html>Down for repairs</html>"), Error, "changed");
  assertThrows(() => readBuses(whole.replaceAll('"fares"', '"prices"')), Error, "changed");
  assertThrows(() => readBuses(whole.replace('"adultCash":"$100"', '"cash":"$100"')), Error, "changed");
  for (const bad of [{ type: "Boat" }, { stops: ["stop_a"] }, { stops: ["stop_a", "stop_a"] }, { cash: "ask" }, { id: "" }, { id: "z3" }]) assertThrows(() => readBuses(busPage(STOPS, [...many(5), bus("X", bad)])), Error, "changed");
});
Deno.test("a fare is a number or nothing", () => {
  assertEquals(["$100", " $1,250 ", "J$70", "$99.50", "-", "", "–"].map(fareOf), [100, 1250, 70, 99.5, null, null, null]);
  for (const v of ["$1,00", "free", null, undefined, 100]) assertThrows(() => fareOf(v));
});
Deno.test("a whole page that looks wrong is kept aside", () => {
  const of = (n: number, more = {}) => readBuses(busPage(STOPS, many(n, more))), none = { routes: 0, fares: 0 }, had = { routes: 160, fares: 160 };
  assertEquals(priced(of(3, { cash: "-", card: "-" })), 0);
  assertEquals([doubtReading(of(150), none), doubtReading(of(144), had)], [null, null]);
  assertEquals(doubtReading(of(149), none), "It has 149 buses. We expected at least 150, so we changed nothing");
  assertEquals(doubtReading(of(143), had), "It has 143 buses. It had 160 before, so we changed nothing");
  assertEquals(doubtReading(of(160, { cash: "-", card: "-" }), had), "Only 0 buses have a fare. 160 did before, so we changed nothing");
  assertEquals(doubtReading(of(160, { cash: 9 }), had), "Bus Z0 has a fare of $9, so we changed nothing");
  assertEquals(doubtReading(of(160, { c2: 5001 }), had), "Bus Z0 has a fare of $5,001, so we changed nothing");
});
