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
