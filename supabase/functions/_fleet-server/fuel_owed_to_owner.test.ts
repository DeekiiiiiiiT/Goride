import { assertEquals } from "jsr:@std/assert@1";
import {
  buildOwedToOwner,
  isOwedToOwner,
  parseOwedRange,
  parseRepaidIds,
  repaidRefusal,
  stampOwnerRepaid,
} from "./fuel_owed_to_owner.ts";

const owner = (over: Record<string, unknown> = {}, meta: Record<string, unknown> = {}) => ({
  id: "f1",
  date: "2026-11-20",
  amount: 1000,
  vehicleId: "v1",
  location: "Texaco Spanish Town",
  paymentSource: "Petty_Cash",
  metadata: { companyPaidFrom: "owner", ...meta },
  ...over,
});

Deno.test("owner-paid Company paid fill is owed", () => {
  assertEquals(isOwedToOwner(owner()), true);
});

Deno.test("petty cash (missing or petty_cash) is not owed", () => {
  assertEquals(isOwedToOwner(owner({ metadata: {} })), false);
  assertEquals(isOwedToOwner(owner({}, { companyPaidFrom: "petty_cash" })), false);
});

Deno.test("other Paid By choices are not owed even with the owner flag", () => {
  assertEquals(isOwedToOwner(owner({ paymentSource: "RideShare_Cash" })), false);
  assertEquals(isOwedToOwner(owner({ paymentSource: "Gas_Card" })), false);
  // metadata Paid By wins over the stored column
  assertEquals(isOwedToOwner(owner({}, { paymentSource: "Gas_Card" })), false);
});

Deno.test("paid back and voided fills drop out", () => {
  assertEquals(isOwedToOwner(owner({}, { ownerRepaidAt: "2026-12-01T00:00:00Z" })), false);
  assertEquals(isOwedToOwner(owner({ isVoided: true })), false);
});

Deno.test("buildOwedToOwner sums on the server, sorts, dedupes, adds plates", () => {
  const out = buildOwedToOwner(
    [
      owner({ id: "b", date: "2026-11-21", amount: 1000.1 }),
      owner({ id: "a", date: "2026-11-20", amount: 999.9, location: "" , stationName: "Total Mandela" }),
      owner({ id: "a" }),
      owner({ id: "c" }, { companyPaidFrom: "petty_cash" }),
      owner({ id: "d" }, { ownerRepaidAt: "2026-12-01T00:00:00Z" }),
    ],
    { v1: "PK 1234" },
  );
  assertEquals(out.count, 2);
  assertEquals(out.total, 2000);
  assertEquals(out.rows.map((r) => r.id), ["a", "b"]);
  assertEquals(out.rows[0].location, "Total Mandela");
  assertEquals(out.rows[0].plate, "PK 1234");
});

Deno.test("repaidRefusal + stamp", () => {
  assertEquals(repaidRefusal(null), "not_found");
  assertEquals(repaidRefusal(owner({ paymentSource: "Gas_Card" })), "not_owner_paid");
  assertEquals(repaidRefusal(owner({}, { ownerRepaidAt: "x" })), "already_paid_back");
  assertEquals(repaidRefusal(owner()), null);
  const s = stampOwnerRepaid(owner(), "u1", "2026-12-06T10:00:00.000Z");
  const m = s.metadata as Record<string, unknown>;
  assertEquals(m.ownerRepaidAt, "2026-12-06T10:00:00.000Z");
  assertEquals(m.ownerRepaidBy, "u1");
  assertEquals(m.companyPaidFrom, "owner");
  assertEquals(isOwedToOwner(s), false);
});

Deno.test("date range is required and bounded", () => {
  assertEquals(parseOwedRange("2026-11-01", "2026-11-30"), { from: "2026-11-01", to: "2026-11-30" });
  assertEquals(parseOwedRange("", "2026-11-30"), null);
  assertEquals(parseOwedRange("2026-12-01", "2026-11-30"), null);
  assertEquals(parseOwedRange("2020-01-01", "2026-11-30"), null);
});

Deno.test("entryIds must be a short clean list", () => {
  assertEquals(parseRepaidIds({ entryIds: ["a", "a", " b "] }), ["a", "b"]);
  assertEquals(parseRepaidIds({ entryIds: [] }), null);
  assertEquals(parseRepaidIds({}), null);
  assertEquals(parseRepaidIds({ entryIds: ["fuel_entry:x"] }), null);
  assertEquals(parseRepaidIds({ entryIds: Array.from({ length: 201 }, (_, i) => `id${i}`) }), null);
});
