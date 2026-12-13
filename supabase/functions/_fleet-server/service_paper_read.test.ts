import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import {
  dateOf,
  legacyInvoiceFields,
  linesSum,
  moneyOf,
  paperFingerprint,
  parsePaperRead,
  readFlags,
} from "./service_paper_read.ts";

const BIG_SHOP = {
  paperKind: "invoice",
  date: { value: "2026-12-03", sure: true },
  shop: { value: "Big Shop", sure: true },
  invoiceNumber: { value: "00417", sure: true },
  odometer: { value: "201,480", sure: true },
  currency: { value: "J$", sure: true },
  subtotal: { value: 14500, sure: true },
  tax: { value: 0, sure: false },
  discount: { value: null, sure: false },
  total: { value: "J$14,500.00", sure: true },
  credits: [],
  plates: ["5179 KZ"],
  lines: [
    { kind: "part", rawText: "BATTERY 70B24L EFB", description: "Battery", sizeText: "70B24L", qty: 1, amount: 11500 },
    { kind: "part", rawText: "BRAKE PADS FRONT", description: "Brake pads (front)", qty: 1, amount: 2500 },
    { kind: "labour", rawText: "LABOUR", description: "Labour", qty: 1, amount: 500 },
  ],
  serviceType: "repair",
  notes: "Battery and front brake pads replaced.",
  gaps: [],
};

Deno.test("parsePaperRead: a clean bill reads every field", () => {
  const r = parsePaperRead("```json\n" + JSON.stringify(BIG_SHOP) + "\n```");
  assertEquals(r.date, "2026-12-03");
  assertEquals(r.shop, "Big Shop");
  assertEquals(r.odometer, 201480);
  assertEquals(r.currency, "JMD");
  assertEquals(r.total, 14500);
  assertEquals(r.plates, ["5179KZ"]);
  assertEquals(r.lines.length, 3);
  assertEquals(r.lines[0].sizeText, "70B24L");
  assertEquals(r.confidence.total, "read");
  assertEquals(r.confidence.tax, "not_sure");
  assertEquals(r.confidence.discount, "not_read");
  assertEquals(readFlags(r, { carPlate: "5179KZ" }), []);
});

Deno.test("parsePaperRead: unreadable values are blank, never guessed", () => {
  const r = parsePaperRead(JSON.stringify({
    date: { value: "31/02/2026" },
    total: { value: "about fifteen thousand" },
    odometer: { value: 0 },
    gaps: ["The total is cut off at the edge of the photo."],
  }));
  assertEquals(r.date, null);
  assertEquals(r.total, null);
  assertEquals(r.odometer, null);
  assertEquals(r.confidence.total, "not_read");
  assertEquals(r.gaps, ["The total is cut off at the edge of the photo."]);
  assertEquals(readFlags(r), ["no_prices"]);
});

Deno.test("parsePaperRead: no JSON at all throws", () => {
  assertThrows(() => parsePaperRead("I can't read this"));
});

Deno.test("readFlags: lines that don't add to the total", () => {
  const r = parsePaperRead(JSON.stringify({
    ...BIG_SHOP,
    lines: [
      { kind: "part", rawText: "BATTERY", amount: 9900 },
      { kind: "part", rawText: "PADS", amount: 2500 },
      { kind: "labour", rawText: "LABOUR", amount: 500 },
    ],
  }));
  assertEquals(linesSum(r), 12900);
  assertEquals(readFlags(r), ["total_mismatch"]);
});

Deno.test("readFlags: tax printed apart from the lines is not a mismatch", () => {
  const r = parsePaperRead(JSON.stringify({
    ...BIG_SHOP,
    tax: { value: 2175 },
    total: { value: 16675 },
  }));
  assertEquals(readFlags(r), []);
});

Deno.test("readFlags: credits lower the total", () => {
  const r = parsePaperRead(JSON.stringify({
    ...BIG_SHOP,
    credits: [{ label: "Old battery trade-in", amount: 1500 }],
    total: { value: 13000 },
  }));
  assertEquals(r.credits, [{ label: "Old battery trade-in", amount: -1500 }]);
  assertEquals(linesSum(r), 13000);
  assertEquals(readFlags(r), []);
});

Deno.test("readFlags: quote, US$, two cars, wrong car, driver paid more", () => {
  const quote = parsePaperRead(JSON.stringify({ ...BIG_SHOP, paperKind: "quote" }));
  assertEquals(readFlags(quote), ["quote"]);
  assertEquals(quote.total, null); // a quote is not a bill: no total, no fingerprint
  assertEquals(paperFingerprint(quote), null);
  assertEquals(readFlags(parsePaperRead(JSON.stringify({ ...BIG_SHOP, currency: { value: "US$" } }))), ["not_jmd"]);
  const two = parsePaperRead(JSON.stringify({ ...BIG_SHOP, plates: ["5179KZ", "5404LK"] }));
  assertEquals(readFlags(two), ["two_cars"]);
  assertEquals(readFlags(parsePaperRead(JSON.stringify(BIG_SHOP)), { carPlate: "1505LM" }), ["not_drivers_car"]);
  assertEquals(readFlags(parsePaperRead(JSON.stringify(BIG_SHOP)), { driverPaid: 20000 }), ["paid_more_than_bill"]);
});

Deno.test("parsePaperRead: an inspection sheet carries no money", () => {
  const r = parsePaperRead(JSON.stringify({
    paperKind: "inspection",
    total: { value: 5000 },
    lines: [{ kind: "job", rawText: "Front pads at 3mm", amount: 2500 }],
  }));
  assertEquals(r.total, null);
  assertEquals(r.lines[0].kind, "finding");
  assertEquals(r.lines[0].amount, null);
  assertEquals(readFlags(r), []);
});

Deno.test("paperFingerprint: only when all four parts were read", () => {
  const r = parsePaperRead(JSON.stringify(BIG_SHOP));
  assertEquals(paperFingerprint(r), "big shop|2026-12-03|14500.00|00417");
  assertEquals(paperFingerprint({ ...r, invoiceNumber: null }), null);
  assertEquals(paperFingerprint({ ...r, total: null }), null);
});

Deno.test("helpers: money and dates", () => {
  assertEquals(moneyOf("J$14,500.00"), 14500);
  assertEquals(moneyOf("US$96"), 96);
  assertEquals(moneyOf("—"), null);
  assertEquals(dateOf("2026-12-03"), "2026-12-03");
  assertEquals(dateOf("2026-13-01"), null);
});

Deno.test("legacyInvoiceFields: old callers get cost and vendor", () => {
  const legacy = legacyInvoiceFields(parsePaperRead(JSON.stringify(BIG_SHOP)));
  assertEquals(legacy.cost, 14500);
  assertEquals(legacy.vendor, "Big Shop");
  assertEquals(legacy.type, "repair");
});
