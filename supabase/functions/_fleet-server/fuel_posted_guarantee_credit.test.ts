import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { ensureFuelEntryForApprovedTx } from "./fuel_posted_guarantee.ts";

// 12 Dec 2026: the heal step turned 17 cancelled week-close credits (5179KZ) into fake 0 L fills.
Deno.test("repair step never makes a fill from a week-close fuel credit", async () => {
  const credit = {
    id: "c13e127c-22db-40ad-92f8-25e06d0ce0c1",
    type: "Payment_Received",
    category: "Fuel Reimbursement",
    status: "Approved",
    amount: 1000,
    driverId: "driver-1",
    vehicleId: "vehicle-1",
    description: "Fuel Credit: Spent cash on FESCO",
    metadata: { isFuelCredit: true, settlementType: "Enterprise_Fuel_Sync" },
  };
  const result = await ensureFuelEntryForApprovedTx(credit, {
    source: "Heal Ensure",
    decisionReason: "ADMIN_APPROVED",
  } as any);
  assertEquals(result, { fuelEntry: null, created: false, blockedNoVehicle: false });
  assertEquals((credit.metadata as Record<string, unknown>).fuelEntryId, undefined);
});
