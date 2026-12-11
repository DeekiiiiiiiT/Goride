/**
 * InDrive trip whose fee came off the driver's bonus balance ("Paid by bonus").
 *
 * deno test --no-check supabase/functions/_fleet-server/canonical_from_ops_indrive_bonus_fee.test.ts
 */
import { assertEquals } from "jsr:@std/assert@1";
import { buildCanonicalTripFareEventsFromTrip, isIndriveBonusPaidTrip } from "./canonical_from_ops.ts";

const ORG = "11111111-2222-4333-8444-555555555555";
const DRIVER = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

function trip(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "manual_abc123",
    driverId: DRIVER,
    organizationId: ORG,
    platform: "InDrive",
    paymentMethod: "Cash",
    status: "Completed",
    date: "2026-11-29T14:00:00.000Z",
    amount: 2410,
    cashCollected: 2410,
    netPayout: 0,
    ...overrides,
  };
}

function fare(events: Record<string, unknown>[]) {
  return events.find((e) => e.eventType === "fare_earning") as Record<string, unknown>;
}

Deno.test("bonus-paid trip — gross = net = fare, fee rides as metadata.bonusFee", () => {
  const ev = fare(buildCanonicalTripFareEventsFromTrip(trip({
    indriveFeePaidFrom: "bonus",
    indriveNetIncome: 2410,
    indriveServiceFee: 293.78,
    indriveServiceFeePercent: 12.19,
  })));
  assertEquals(ev.grossAmount, 2410);
  assertEquals(ev.netAmount, 2410);
  const meta = ev.metadata as Record<string, unknown>;
  assertEquals(meta.bonusFee, 293.78);
  assertEquals(meta.feePaidFrom, "bonus");
});

Deno.test("normal InDrive trip — fee is gross − net, no bonusFee", () => {
  const ev = fare(buildCanonicalTripFareEventsFromTrip(trip({
    indriveNetIncome: 2116.22,
    indriveServiceFee: 293.78,
  })));
  assertEquals(ev.grossAmount, 2410);
  assertEquals(ev.netAmount, 2116.22);
  const meta = ev.metadata as Record<string, unknown>;
  assertEquals(meta.bonusFee, undefined);
  assertEquals(meta.feePaidFrom, undefined);
});

Deno.test("isIndriveBonusPaidTrip — only 'bonus' counts", () => {
  assertEquals(isIndriveBonusPaidTrip({ indriveFeePaidFrom: "bonus" }), true);
  assertEquals(isIndriveBonusPaidTrip({ indriveFeePaidFrom: "Bonus" }), true);
  assertEquals(isIndriveBonusPaidTrip({ indriveFeePaidFrom: "balance" }), false);
  assertEquals(isIndriveBonusPaidTrip({}), false);
});

Deno.test("split fee — balance part is gross − net, bonus part rides as metadata.bonusFee", () => {
  // InDrive app: fare 2,500, fee 12.19% = 304.75; "I paid" 100.99 from the balance, bonus paid 203.76.
  const ev = fare(buildCanonicalTripFareEventsFromTrip(trip({
    amount: 2500,
    cashCollected: 2500,
    indriveNetIncome: 2399.01,
    indriveServiceFee: 304.75,
    indriveServiceFeePercent: 12.19,
    indriveBonusFee: 203.76,
  })));
  assertEquals(ev.grossAmount, 2500);
  assertEquals(ev.netAmount, 2399.01);
  const meta = ev.metadata as Record<string, unknown>;
  assertEquals(meta.bonusFee, 203.76);
  assertEquals(meta.feePaidFrom, "split");
});
