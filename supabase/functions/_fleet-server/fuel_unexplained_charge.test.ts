import { assertEquals } from "jsr:@std/assert@1";
import { unexplainedDriverMajor } from "./fuel_financial_reset.ts";
import { sumFuelLedgerByDriver } from "./fuel_nightly_statement_ledger.ts";

const v3 = (driverShare: number, driverMinor: number) => ({
  driverShare,
  metadata: {
    chargedBy: "fuel-chain-v3",
    leftoverSplit: { driver: 3000 },
    fuelV3: { lines: [{ purpose: "uber_trips", driverMinor: 40000 }, { purpose: "unexplained_km", driverMinor }] },
  },
});

Deno.test("a v3 week posts the unexplained share it was charged, not the older engine's", () => {
  assertEquals(unexplainedDriverMajor(v3(2400, 200000)), 2000);
});
Deno.test("the unexplained share is never more than the driver's whole share, or below zero", () => {
  assertEquals(unexplainedDriverMajor(v3(1500, 200000)), 1500);
  assertEquals(unexplainedDriverMajor(v3(-50, 200000)), 0);
});
Deno.test("fills with no odometer count too", () => {
  const r = v3(2400, 150000);
  r.metadata.fuelV3.lines.push({ purpose: "no_odometer_fills", driverMinor: 50000 });
  assertEquals(unexplainedDriverMajor(r), 2000);
});
Deno.test("the nightly check adds both driver charges", () => {
  assertEquals(
    sumFuelLedgerByDriver([
      { event_type: "fuel_deduction", amount_minor: -40000 },
      { event_type: "fuel_leftover_driver_share", amount_minor: -200000 },
      { event_type: "fuel_fleet_share", amount_minor: -360000 },
    ]),
    { driverShareMinor: 240000, companyShareMinor: 360000 },
  );
});
Deno.test("an older week keeps its leftover split", () => {
  assertEquals(unexplainedDriverMajor({ driverShare: 900, metadata: { leftoverSplit: { driver: 250.5 } } }), 250.5);
  assertEquals(unexplainedDriverMajor({ driverShare: 900 }), 0);
});
