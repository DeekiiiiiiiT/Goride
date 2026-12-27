import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { listHtml, mainNotice, makePdf, pageHtml, parishNotice } from "../../../scripts/lib/taFakeSite.mjs";
import { fits, kindOf, named, readNotice, readNotices, readPage } from "./ta_read.ts";

/** Every place, distance and fare here is made up. */
const AREAS = ["Kingston", "St Andrew", "Clarendon", "St Mary", "Kingston and St. Andrew"];
const flat = (r: { area: string | null; from: string; to: string; km: number | null; fares: { start: string; amount: number }[] }) => [r.area, r.from, r.to, r.km, ...r.fares.map((f) => `${f.start} ${f.amount}`)];

Deno.test("a page: parishes, rows, and signs written in code", () => {
  assertEquals(readPage(pageHtml([["Kingston & St. Andrew", "Upper Zed", "Lower Zed", "$160.00"], ["St. Mary", "Zed Bay", "Port Zed", "Route Taxis"]])), [
    { area: "Kingston & St. Andrew", from: "Upper Zed", to: "Lower Zed", value: "$160.00" }, { area: "St. Mary", from: "Zed Bay", to: "Port Zed", value: "Route Taxis" }]);
  assertEquals(readPage("<html><h3>Nothing here</h3></html>"), []);
});
Deno.test("a cell that is missing never takes the next row's", () => {
  const html = '<h3>St. Mary</h3><div class="locationOrigin">Zed</div><div class="locationOrigin">Wye</div><div class="locationDestination">Ex</div><div class="column">$90.00</div>';
  assertEquals(readPage(html), [{ area: "St. Mary", from: "Zed", to: "", value: "" }, { area: "St. Mary", from: "Wye", to: "Ex", value: "$90.00" }]);
});
Deno.test("the list of notices: a link without a file has no address", () => {
  const list = readNotices(listHtml([{ title: "Notice of Fare Increase - Route Taxi - St. Mary", path: "/media/", day: "July 01, 2026" }, { title: "Rural Stage Carriage & more", path: "/media/a b.pdf", day: "" }]));
  assertEquals(list, [{ title: "Notice of Fare Increase - Route Taxi - St. Mary", path: null, day: "2026-07-01" }, { title: "Rural Stage Carriage & more", path: "/media/a b.pdf", day: null }]);
  assertEquals(["Fare – Route Taxi June", "Rural Stage Fare", "Hackney Carriage", "JUTC Fare Table", "Office hours"].map(kindOf), ["route_taxi", "rural_stage", "other", "other", null]);
});
Deno.test("the main notice: long names, a parish that carries on over the page, two dates and their rules", async () => {
  const rows: (string | number | string[])[][] = Array.from({ length: 24 }, (_, i) => ["Clarendon", `Zed ${String.fromCharCode(65 + i)}hill`, "Port Zed", 3 + i]);
  rows[2] = ["Clarendon", ["Zed Housing", "Scheme"], "Port Zed", 3.5]; rows[3] = ["Clarendon", "Wye", ["Poor Zed", "Corner"], 23.5]; rows.push(["St. Mary", "Zed Bay", "Wye Bay", 6]);
  const got = await readNotice(mainNotice(rows), AREAS, "Fare Increase - Route Taxi June & July 2026");
  assertEquals([got.kind, got.rates], ["route_taxi", [{ start: "2026-06-02", base: 122, perKm: 7.56, round: 10 }, { start: "2026-07-01", base: 132, perKm: 8.64, round: 10 }]]);
  assertEquals(got.rows.length, 25);
  assertEquals(flat(got.rows[2]), ["Clarendon", "Zed Housing Scheme", "Port Zed", 3.5, "2026-06-02 150", "2026-07-01 160"]);
  assertEquals(flat(got.rows[3]).slice(0, 4), ["Clarendon", "Wye", "Poor Zed Corner", 23.5]);
  assertEquals([got.rows[23].area, got.rows[24].area], ["Clarendon", "St Mary"]);
  assertEquals(got.rows.every((r) => r.fares.every((f) => fits(r.km, f.amount, got.rates.find((x) => x.start === f.start)))), true);
});
Deno.test("a parish's notice: ORGIN, a parish on two lines, a fare in pieces, names above their fare", async () => {
  const got = await readNotice(parishNotice(["Kingston", "& St. Andrew"], [["Upper Zed", "Lower Zed", 4, 170], [["Cross Zed via", "South Camp"], "Lower Zed", 4.9, 1170], ["Wye", "Zed Mall", 8, 200]]), AREAS, "Route Taxi - Kingston");
  assertEquals(got.rows.map(flat), [["Kingston and St. Andrew", "Upper Zed", "Lower Zed", 4, "2026-07-01 170"], ["Kingston and St. Andrew", "Cross Zed via South Camp", "Lower Zed", 4.9, "2026-07-01 1170"], ["Kingston and St. Andrew", "Wye", "Zed Mall", 8, "2026-07-01 200"]]);
  assertEquals(got.rates, []);
});
Deno.test("a PDF without a table gives nothing, and too many pages is refused", async () => {
  assertEquals((await readNotice(makePdf([[[72, 700, "Office hours are 9 to 5"]]]), AREAS, "Hours")).rows, []);
  let why = "";
  await readNotice(makePdf(Array.from({ length: 61 }, () => [[72, 700, "x"]])), AREAS).catch((e) => { why = e.message; });
  assertEquals(why, "too many pages");
});
Deno.test("the rule, to the nearest ten dollars", () => {
  const july = { start: "2026-07-01", base: 132, perKm: 8.64, round: 10 };
  assertEquals([fits(8.3, 200, july), fits(8.3, 180, july), fits(null, 180, july), fits(8.3, 200, undefined)], [true, false, null, null]);
  assertEquals([named("CROSS ROADS VIA SLIPE"), named("Browns Town"), named("ST. ANN'S BAY")], ["Cross Roads via Slipe", "Browns Town", "St. Ann's Bay"]);
});
