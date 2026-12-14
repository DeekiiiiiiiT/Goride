import { assertEquals } from "jsr:@std/assert@1";
import {
  buildFleetBalances,
  buildFleetCardAccount,
  liveMonthAfter,
  cardFeeFromEntry,
  type FleetTopup,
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
      netCharge: 40404.8,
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
    summary: { previousBalance: -712.79, vendorCharges: 40000, fees: 352, gct: 52.8, appliedInterest: 0, payments: -40000, closingBalance: -307.99 },
  }, NOW);
  if ("error" in withSummary) throw new Error(withSummary.error);
  assertEquals(withSummary.month, "2026-11");
  assertEquals(withSummary.details?.cards.length, 1);
  assertEquals(withSummary.summary?.closingBalance, -307.99);
  assertEquals(statementMonthAgrees(withSummary), true);
});

Deno.test("a different invoice for the same month is refused", () => {
  const r = mergeStatementMonth(nov(), { companyCode: "00001234", invoiceNo: "09999999", periodStart: "2026-11-01", summary: { closingBalance: 0 } }, NOW);
  assertEquals("error" in r, true);
});

Deno.test("fleet balance = prepaid − fuel − J$500 per card per month; reversed top-ups don't count", () => {
  const t1 = parseTopupBody({ organizationId: "org-a", date: "2026-11-01", amount: 50000, method: "Bank transfer" }, { id: "u", name: "staff" }, NOW) as FleetTopup;
  const t2 = parseTopupBody({ organizationId: "org-a", date: "2026-11-02", amount: 999 }, { id: "u", name: "staff" }, NOW) as FleetTopup;
  t2.reversed = { reason: "typed wrong", by: "staff", at: NOW };
  const [a] = buildFleetBalances([nov()], [t1, t2], { "00001234": 500 });
  assertEquals(a.prepaid, 50000);
  assertEquals(a.fuel, 40000);
  assertEquals(a.cardCharges, 500);
  assertEquals(a.balance, 9500);
  assertEquals(a.cards[0].months[0], { month: "2026-11", fuel: 40000, litres: 180.84, fills: 8, cardCharge: 500 });
  assertEquals(a.topups.length, 2);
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

Deno.test("fleet card account: Nov statement final, Dec so far from weekly fills, running balance", () => {
  const t1 = parseTopupBody({ organizationId: "org-a", date: "2026-10-28", amount: 50000 }, { id: "u", name: "s" }, NOW) as FleetTopup;
  const t2 = parseTopupBody({ organizationId: "org-a", date: "2026-12-02", amount: 10000 }, { id: "u", name: "s" }, NOW) as FleetTopup;
  const other = parseTopupBody({ organizationId: "org-b", date: "2026-12-02", amount: 777 }, { id: "u", name: "s" }, NOW) as FleetTopup;
  const acct = buildFleetCardAccount({
    orgId: "org-a",
    months: [nov()],
    topups: [t1, t2, other],
    cardPrice: 500,
    roamCardCodes: ["00001234RN1111"],
    fills: [
      { cardCode: "00001234RN1111", date: "2026-11-20", amount: 5000, litres: 20, station: "OLD" },
      { cardCode: "00001234RN1111", date: "2026-12-03", amount: 4000, litres: 18, station: "RUBIS" },
      { cardCode: "00001234RN1111", date: "2026-12-05", amount: 3000, litres: 13, station: "TOTAL" },
    ],
    todayYmd: "2026-12-06",
  });
  assertEquals(acct.statements.length, 2);
  const [dec, novRow] = acct.statements;
  assertEquals(novRow, { month: "2026-11", final: true, start: 50000, topups: 0, fuel: 40000, cardCharges: 500, end: 9500, cards: [{ cardCode: "00001234RN1111", reg: "RN1111", fuel: 40000, fills: 8, litres: 180.84 }] });
  assertEquals(dec.final, false);
  assertEquals(dec.start, 9500);
  assertEquals(dec.topups, 10000);
  assertEquals(dec.fuel, 7000);
  assertEquals(dec.end, 12000);
  assertEquals(acct.balance, 12000);
  assertEquals(acct.prepaid, 60000);
  assertEquals(acct.lastTopup, { date: "2026-12-02", amount: 10000 });
  assertEquals(acct.thisMonth, { month: "2026-12", fuel: 7000, fills: 2, litres: 31, cardCharges: 500, cards: 1 });
  assertEquals(acct.cards[0].lastUsed, { date: "2026-12-05", station: "TOTAL" });
});

Deno.test("no statement yet: this month only", () => {
  const acct = buildFleetCardAccount({ orgId: "o", months: [], topups: [], cardPrice: 500, roamCardCodes: ["00001234RN2"], fills: [], todayYmd: "2026-12-06" });
  assertEquals(acct.balance, -500);
  assertEquals(acct.statements.length, 1);
  assertEquals(liveMonthAfter([], "2026-12-06"), "2026-12");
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
