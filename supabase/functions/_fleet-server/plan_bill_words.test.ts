/** The words on a bill (docs/plans/fleet-packages-by-line.md, A6 and F5). */
import { assert, assertEquals } from "jsr:@std/assert@1";
import { billFor, billRows, jmd } from "./plan_bill_words.ts";
import { billPdf } from "./plan_bill_file.ts";

Deno.test("each line says what it is for, and a part month is taken off", () => {
  assertEquals(billRows([
    { kind: "vehicles", serviceLine: "rideshare", vehicles: 10, eachMinor: 120000, minor: 1200000 },
    { kind: "vehicles", serviceLine: "rental", vehicles: 1, eachMinor: 108000, minor: 108000 },
    { kind: "extra", name: "Inventory", chargedBy: "car", count: 11, eachMinor: 35000, minor: 385000 },
    { kind: "part", days: 12, of: 31, fullMinor: 1693000, minor: -1037646 },
    { kind: "add", why: "up", name: "Starter to Standard", from: "2031-01-12", days: 20, of: 31, oldMinor: 300000, newMinor: 600000, months: 12, minor: 193548 },
  ]), [
    { what: "Rideshare, 10 cars × J$1,200", minor: 1200000 },
    { what: "Rental, 1 car × J$1,080", minor: 108000 },
    { what: "Inventory, 11 cars × J$350", minor: 385000 },
    { what: "Only 12 of 31 days", minor: -1037646 },
    { what: "Starter to Standard, from 12 January", small: "J$3,000 more a month, 20 of 31 days", minor: 193548 },
  ]);
  assertEquals(jmd(-1037646), "-J$10,376.46");
  assertEquals(billRows([{ kind: "year", months: 10, monthMinor: 1200000, of: [{ kind: "vehicles", vehicles: 10, eachMinor: 120000 }], minor: 12000000 }]), [{ what: "12 months for the price of 10", small: "10 cars × J$1,200. J$12,000 a month", minor: 12000000 }]);
});
Deno.test("what a bill is for", () => {
  assertEquals([billFor({ kind: "month", from: "2031-02-01", to: "2031-02-28" }), billFor({ kind: "month", from: "2031-01-20", to: "2031-01-31" }), billFor({ kind: "year", from: "2031-02-01", to: "2032-01-31" }), billFor({ kind: "last", from: "2031-01-01", to: "2031-01-31" })],
    ["February 2031", "20 to 31 January 2031", "A year from February 2031", "Last bill, January 2031"]);
});
Deno.test("the printed bill opens, owed, paid and cancelled", async () => {
  const b = { number: "RF-000001", kind: "month", from: "2031-02-01", to: "2031-02-28", package: "Rideshare Standard", madeOn: "2031-02-01", dueOn: "2031-02-15", totalMinor: 1200000, taxMinor: 0, needMinor: 1200000, state: "waiting", lines: [{ kind: "vehicles", vehicles: 10, eachMinor: 120000, minor: 1200000 }], payments: [] };
  for (const x of [b, { ...b, needMinor: 0, state: "paid", payments: [{ receivedOn: "2031-02-03", reference: "T1", minor: 1200000 }] }, { ...b, state: "cancelled" }]) {
    const pdf = await billPdf("Test Fleet", x, { bank: "Test Bank", branch: "Test", name: "Test", number: "000 111", type: "Savings" });
    assert(pdf.length > 1000 && new TextDecoder().decode(pdf.slice(0, 5)) === "%PDF-");
  }
});

Deno.test("a year with six prices stays inside the printed page, and loses nothing", async () => {
  const { Doc } = await import("./reports_render.ts");
  const of = ["rideshare", "rental"].flatMap((serviceLine) => [[10, 120000], [15, 108000], [5, 96000]].map(([vehicles, eachMinor]) => ({ kind: "vehicles", serviceLine, vehicles, eachMinor, minor: vehicles * eachMinor })));
  const small = billRows([{ kind: "year", months: 10, monthMinor: 6600000, of, minor: 66000000 }])[0].small ?? "";
  const d = new Doc({ fleetName: "Test", title: "RF-000001", period: { from: "2031-02-01", to: "2032-01-31" }, status: { state: "final", openWeeks: [] }, madeOn: "2031-02-01" } as never);
  await d.init();
  const lines = d.wrap(small, 400, 8.5);
  assert(d.font.widthOfTextAtSize(small, 8.5) > 515 && lines.length > 1 && lines.every((l) => d.font.widthOfTextAtSize(l, 8.5) <= 400));
  assertEquals(lines.join(" "), small);
});
