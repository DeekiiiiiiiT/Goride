import { assertEquals } from "jsr:@std/assert";
import { blendedDriverShareRatio, blendedDriverShareRatioFromReport } from "./fuel_blended_ratio.ts";
import { activeOffsetAmount } from "./fuel_pnl_offset.ts";
import { ledgerCanonicalTestHooks } from "./ledger_canonical.ts";

Deno.test("fuel_pnl_offset re-exports blended ratio", () => {
  assertEquals(blendedDriverShareRatio(250, 1000), 0.25);
  assertEquals(
    blendedDriverShareRatioFromReport({ driverShare: 40, gasCardSpend: 200 }),
    0.2,
  );
});

Deno.test("fuel_pnl_offset ratio is 0 when spend is missing", () => {
  assertEquals(blendedDriverShareRatioFromReport({ driverShare: 40 }), 0);
});

Deno.test("reinstate undoes the offset row's own amount, not the fill", async () => {
  const key = "fuel_entry:abc|fuel_charge_offset:v2";
  ledgerCanonicalTestHooks.getCanonicalEventByIdemKeyOverride = (k: string) =>
    Promise.resolve(k === key ? { netAmount: 352.06 } : null);
  try {
    // Marker holds a different amount: the ledger row wins.
    assertEquals(
      await activeOffsetAmount({ active: true, version: 2, reason: "driver_share", offsetIdempotencyKey: key, amount: 2000 }),
      352.06,
    );
    // No ledger row: fall back to the marker's saved offset amount.
    assertEquals(
      await activeOffsetAmount({ active: true, version: 1, reason: "driver_share", offsetIdempotencyKey: "missing", amount: 251.33 }),
      251.33,
    );
  } finally {
    ledgerCanonicalTestHooks.getCanonicalEventByIdemKeyOverride = undefined;
  }
});

Deno.test("driver's gas-card log is charged via its statement line twin", async () => {
  const { resolveLedgerChargeEntryId, fuelPnlOffsetTestHooks, pickChargeTwin } = await import("./fuel_pnl_offset.ts");
  const log = { id: "log1", type: "Manual_Entry", vehicle_id: "5179KZ", driver_id: "d1", date: "2026-08-11", amount: 6045 };
  const card = { id: "card1", type: "Card_Transaction", vehicle_id: "5179KZ", driver_id: "d1", date: "2026-08-11", amount: 6045 };
  const otherCar = { id: "card2", type: "Card_Transaction", vehicle_id: "9999AA", driver_id: "d1", date: "2026-08-11", amount: 6045 };
  const farDay = { id: "card3", type: "Card_Transaction", vehicle_id: "5179KZ", driver_id: "d1", date: "2026-08-20", amount: 6045 };
  ledgerCanonicalTestHooks.getCanonicalEventByIdemKeyOverride = (k: string) =>
    Promise.resolve(k.startsWith("fuel_entry:card") ? { netAmount: 6045 } : null);
  fuelPnlOffsetTestHooks.loadFillOverride = (id: string) => Promise.resolve(id === "log1" ? log : null);
  fuelPnlOffsetTestHooks.loadTwinCandidatesOverride = () => Promise.resolve([otherCar, farDay, card]);
  let card1Offset = false;
  fuelPnlOffsetTestHooks.loadMarkerOverride = (id: string) =>
    Promise.resolve(id === "card1" && card1Offset ? { active: true, version: 1, reason: "driver_share" as const } : null);
  try {
    const claimed = new Set<string>();
    assertEquals(await resolveLedgerChargeEntryId("log1", claimed), "card1");
    // A statement line already used by another log is not reused.
    assertEquals(await resolveLedgerChargeEntryId("log1", new Set(["card1"])), null);
    // A fill with its own charge is its own charge.
    assertEquals(await resolveLedgerChargeEntryId("card1", claimed), "card1");
    assertEquals(pickChargeTwin(log, [{ ...card, amount: 6000 }], new Set()), null);
    // A statement line with no car still pairs on the driver.
    assertEquals(pickChargeTwin(log, [{ ...card, vehicle_id: null }], new Set()), "card1");
    // A statement line already carrying its own offset is never offset again.
    card1Offset = true;
    assertEquals(await resolveLedgerChargeEntryId("log1", new Set()), null);
  } finally {
    fuelPnlOffsetTestHooks.loadMarkerOverride = undefined;
    ledgerCanonicalTestHooks.getCanonicalEventByIdemKeyOverride = undefined;
    fuelPnlOffsetTestHooks.loadFillOverride = undefined;
    fuelPnlOffsetTestHooks.loadTwinCandidatesOverride = undefined;
  }
});
