import { assertEquals } from "jsr:@std/assert";
import { buildCanonicalFuelExpenseEvent } from "./canonical_from_ops.ts";

const base = {
  id: "f1",
  driverId: "d1",
  date: "2026-08-11",
  amount: 6045,
  type: "Card_Transaction",
  paymentSource: "Gas_Card",
};

Deno.test("approved card fill books fuel", () => {
  const ev = buildCanonicalFuelExpenseEvent({ ...base, metadata: { jaaRowKind: "approved_fuel" } });
  assertEquals(ev?.netAmount, 6045);
});

Deno.test("declined card swipe books no fuel", () => {
  assertEquals(buildCanonicalFuelExpenseEvent({ ...base, metadata: { jaaRowKind: "declined" } }), null);
});

Deno.test("card fee books no fleet fuel", () => {
  assertEquals(buildCanonicalFuelExpenseEvent({ ...base, amount: 404.8, metadata: { jaaRowKind: "fee" } }), null);
});

Deno.test("driver's typed gas-card log books no fuel (its card line does)", () => {
  assertEquals(buildCanonicalFuelExpenseEvent({ ...base, type: "Reimbursement" }), null);
  assertEquals(buildCanonicalFuelExpenseEvent({ ...base, type: "Manual_Entry" }), null);
});

Deno.test("cash fill books fuel", () => {
  const ev = buildCanonicalFuelExpenseEvent({ ...base, type: "Reimbursement", paymentSource: "RideShare_Cash" });
  assertEquals(ev?.netAmount, 6045);
});
