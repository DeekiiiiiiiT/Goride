import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  canReuseLinkedFuelEntry,
  fuelEntryBelongsToTransaction,
  fuelEntryOwnerTxIds,
  isFuelReversalTx,
  isFuelSettlementMoneyTx,
} from "./fuel_entry_link.ts";

const FEB_ENTRY = {
  id: "0067b4c7-677a-41b6-9d87-d38ed39f4208",
  transactionId: "98e3951e-0a5f-4e45-ad2e-dc205ae0b95b",
  metadata: { originalTransactionId: "98e3951e-0a5f-4e45-ad2e-dc205ae0b95b" },
};

const NEW_TX = "2ec149cc-d289-4beb-a26f-bba6af8fd467";

Deno.test("owner ids include top-level and metadata links", () => {
  assertEquals(fuelEntryOwnerTxIds(FEB_ENTRY).sort(), [
    "98e3951e-0a5f-4e45-ad2e-dc205ae0b95b",
  ]);
});

Deno.test("stale first-row fuel_entry is not owned by a new expense", () => {
  assertEquals(fuelEntryBelongsToTransaction(FEB_ENTRY, NEW_TX), false);
  assertEquals(canReuseLinkedFuelEntry(FEB_ENTRY, NEW_TX), false);
});

Deno.test("owned fuel_entry can be reused", () => {
  const owned = {
    id: "new-log",
    transactionId: NEW_TX,
    metadata: { sourceId: NEW_TX },
  };
  assertEquals(fuelEntryBelongsToTransaction(owned, NEW_TX), true);
  assertEquals(canReuseLinkedFuelEntry(owned, NEW_TX), true);
});

Deno.test("undo records are reversals; real payments are not, even as minus amounts", () => {
  assertEquals(isFuelReversalTx({ amount: -3500, metadata: {} }), false);
  assertEquals(isFuelReversalTx({ amount: -3500, metadata: { reversesTransactionId: "x" } }), true);
  assertEquals(
    isFuelReversalTx({
      amount: 3500,
      metadata: { reversesTransactionId: "a31217cb", reversalReason: "enterprise_fuel_snapshot_reset" },
    }),
    true,
  );
  assertEquals(isFuelReversalTx({ amount: 3500, metadata: { isFuelCredit: true } }), false);
  assertEquals(isFuelReversalTx(null), false);
});

Deno.test("unlinked row is never reused (prevents first-row false match)", () => {
  assertEquals(canReuseLinkedFuelEntry({ id: "orphan" }, NEW_TX), false);
  assertEquals(canReuseLinkedFuelEntry(null, NEW_TX), false);
});

Deno.test("week-close credit is money, never a fill (12 Dec: 17 fake 5179KZ fills)", () => {
  // The live shape of a cancelled credit the heal step turned into a 0 L fill.
  const credit = {
    id: "c13e127c-22db-40ad-92f8-25e06d0ce0c1",
    type: "Payment_Received",
    category: "Fuel Reimbursement",
    status: "Approved",
    amount: 1000,
    description: "Fuel Credit: Spent cash on FESCO",
    metadata: { isFuelCredit: true, settlementType: "Enterprise_Fuel_Sync" },
  };
  assertEquals(isFuelSettlementMoneyTx(credit), true);
  // Each marker on its own is enough.
  assertEquals(isFuelSettlementMoneyTx({ metadata: { isFuelCredit: true } }), true);
  assertEquals(isFuelSettlementMoneyTx({ metadata: { settlementType: "Enterprise_Fuel_Sync" } }), true);
  assertEquals(isFuelSettlementMoneyTx({ description: "Fuel Credit: Spent cash on Fuel" }), true);
  assertEquals(isFuelSettlementMoneyTx({ description: "Fuel Deduction: Driver Share of Fuel" }), true);
  assertEquals(isFuelSettlementMoneyTx({ metadata: { reversesTransactionId: "x" } }), true);
  // A real driver fuel expense (minus amount, Fuel or Fuel Reimbursement) is still a fill.
  assertEquals(
    isFuelSettlementMoneyTx({ type: "Expense", category: "Fuel", amount: -4000, description: "Fuel - FESCO", metadata: {} }),
    false,
  );
  assertEquals(
    isFuelSettlementMoneyTx({ type: "Expense", category: "Fuel Reimbursement", amount: -2500, metadata: { source: "Manual" } }),
    false,
  );
  assertEquals(isFuelSettlementMoneyTx(null), false);
});
