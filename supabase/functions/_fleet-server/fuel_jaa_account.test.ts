import { assertEquals } from "jsr:@std/assert@1";
import {
  cardFeeFromEntry,
  mergeStatementMonth,
  parseTopupBody,
  statementMonthAgrees,
  type StatementMonth,
} from "./fuel_jaa_account.ts";

const NOW = "2026-12-06T12:00:00.000Z";

function nov(): StatementMonth {
  const m = mergeStatementMonth(null, {
    companyCode: "00001234",
    invoiceNo: "01000001",
    periodStart: "2026-11-01",
    periodEnd: "2026-11-30",
    details: {
      fileName: "StatementDetails.xls",
      fuelTotal: 40000,
      feesTotal: 404.8,
      paymentsTotal: 40000,
      netCharge: 44697.68,
      litres: 180.84,
      cards: [{ cardCode: "00001234RN1111", reg: "RN1111", organizationId: "org-a", fuelAmount: 40000, litres: 180.84, fills: 8, jaaFee: 404.8, fuelBudget: 10000 }],
    },
  }, NOW);
  if ("error" in m) throw new Error(m.error);
  return m;
}

Deno.test("Details then Summary fill one month and agree", () => {
  const withSummary = mergeStatementMonth(nov(), {
    companyCode: "00001234",
    invoiceNo: "01000001",
    periodStart: "2026-11-01",
    periodEnd: "2026-11-30",
    summary: { previousBalance: -640.25, vendorCharges: 40000, fees: 352, gct: 52.8, appliedInterest: 0, payments: -40000, closingBalance: -235.45 },
  }, NOW);
  if ("error" in withSummary) throw new Error(withSummary.error);
  assertEquals(withSummary.month, "2026-11");
  assertEquals(withSummary.details?.cards.length, 1);
  assertEquals(withSummary.summary?.closingBalance, -235.45);
  assertEquals(statementMonthAgrees(withSummary), true);
});

Deno.test("a different invoice for the same month is refused", () => {
  const r = mergeStatementMonth(nov(), { companyCode: "00001234", invoiceNo: "09999999", periodStart: "2026-11-01", summary: { closingBalance: 0 } }, NOW);
  assertEquals("error" in r, true);
});

Deno.test("top-up needs a fleet, a date and a positive amount", () => {
  assertEquals("error" in parseTopupBody({ date: "2026-11-01", amount: 5 }, { id: "u", name: "s" }, NOW), true);
  assertEquals("error" in parseTopupBody({ organizationId: "o", amount: 5 }, { id: "u", name: "s" }, NOW), true);
  assertEquals("error" in parseTopupBody({ organizationId: "o", date: "2026-11-01", amount: 0 }, { id: "u", name: "s" }, NOW), true);
});

Deno.test("a fee fuel entry becomes Roam's card fee; other entries are left alone", () => {
  const fee = cardFeeFromEntry({
    id: "e1",
    date: "2026-10-01",
    amount: 404.8,
    organizationId: "org-a",
    metadata: { jaaRowKind: "fee", jaaReceiptNumber: "R1", jaaCardCode: "00001234RN1111", jaaCompanyCode: "00001234", jaaVendorRaw: "CARD SERVICE FEE" },
  });
  assertEquals(fee?.receipt, "R1");
  assertEquals(fee?.amount, 404.8);
  assertEquals(fee?.fromOrganizationId, "org-a");
  assertEquals(cardFeeFromEntry({ id: "e2", metadata: { jaaRowKind: "approved_fuel" } }), null);
});

Deno.test("LEDGER-05: the same top-up saved twice is found; a different reference is not", async () => {
  const { findSameTopup } = await import("./fuel_jaa_account.ts");
  const base = {
    id: "a", organizationId: "org1", date: "2026-12-01", amount: 20000, method: "Bank transfer",
    reference: "", note: "", recordedBy: "x", recordedAt: "2026-12-01T00:00:00Z", reversed: null,
  };
  const again = { ...base, id: "b", date: "2026-12-03", reference: "FT123" };
  if (findSameTopup([base], again)?.id !== "a") throw new Error("should link to the first save");
  const otherRef = { ...again, id: "c" };
  if (findSameTopup([{ ...base, reference: "FT999" }], otherRef) !== null) throw new Error("different refs are separate");
  if (findSameTopup([base], { ...again, date: "2026-12-09" }) !== null) throw new Error("a week apart is separate");
  if (findSameTopup([{ ...base, reversed: { reason: "x", by: "y", at: "z" } }], again) !== null) throw new Error("reversed is ignored");
  if (findSameTopup([base], { ...again, organizationId: "org2" }) !== null) throw new Error("other fleet is separate");
});
