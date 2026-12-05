/**
 * InDrive wallet bonus → canonical `wallet_bonus` events.
 *
 * deno test --no-check supabase/functions/_fleet-server/canonical_from_ops_wallet_bonus.test.ts
 */
import { assertEquals } from "jsr:@std/assert@1";
import {
  buildCanonicalWalletBonusEvent,
  buildCanonicalWalletCreditEvent,
} from "./canonical_from_ops.ts";

const ORG = "11111111-2222-4333-8444-555555555555";
const DRIVER = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

function bonusTx(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "tx-bonus-1",
    driverId: DRIVER,
    date: "2026-11-24",
    amount: 1000,
    category: "InDrive Wallet Bonus",
    platform: "InDrive",
    type: "Adjustment",
    paymentMethod: "InDrive Bonus",
    organizationId: ORG,
    ...overrides,
  };
}

Deno.test("wallet bonus event — type, idempotency key, inflow, platform", () => {
  const ev = buildCanonicalWalletBonusEvent(bonusTx())!;
  assertEquals(ev.eventType, "wallet_bonus");
  assertEquals(ev.idempotencyKey, "transaction:tx-bonus-1|wallet_bonus");
  assertEquals(ev.direction, "inflow");
  assertEquals(ev.platform, "InDrive");
  assertEquals(ev.sourceType, "transaction");
  assertEquals(ev.sourceId, "tx-bonus-1");
  assertEquals(ev.driverId, DRIVER);
  assertEquals(ev.date, "2026-11-24");
  assertEquals(ev.netAmount, 1000);
  assertEquals(ev.grossAmount, 1000);
  assertEquals(ev.currency, "JMD");
  assertEquals(ev.organizationId, ORG);
});

Deno.test("wallet bonus event — never written as wallet_credit", () => {
  const bonus = buildCanonicalWalletBonusEvent(bonusTx())!;
  const load = buildCanonicalWalletCreditEvent(
    bonusTx({ category: "InDrive Wallet Credit", paymentMethod: "Digital Wallet" }),
  )!;
  assertEquals(bonus.eventType === "wallet_credit", false);
  assertEquals(load.eventType, "wallet_credit");
  assertEquals(bonus.idempotencyKey === load.idempotencyKey, false);
});

Deno.test("wallet bonus event — zero and negative amounts are rejected", () => {
  assertEquals(buildCanonicalWalletBonusEvent(bonusTx({ amount: 0 })), null);
  assertEquals(buildCanonicalWalletBonusEvent(bonusTx({ amount: -1000 })), null);
  assertEquals(buildCanonicalWalletBonusEvent(bonusTx({ amount: "nope" })), null);
});

Deno.test("wallet bonus event — missing id, driver or date is rejected", () => {
  assertEquals(buildCanonicalWalletBonusEvent(bonusTx({ id: "" })), null);
  assertEquals(buildCanonicalWalletBonusEvent(bonusTx({ driverId: " " })), null);
  assertEquals(buildCanonicalWalletBonusEvent(bonusTx({ date: "not-a-date" })), null);
});

Deno.test("wallet bonus event — defaults description and keeps timestamps", () => {
  const ev = buildCanonicalWalletBonusEvent(bonusTx({ description: "  " }))!;
  assertEquals(ev.description, "InDrive bonus — InDrive digital wallet");
  const withNote = buildCanonicalWalletBonusEvent(bonusTx({ description: "weekly bonus" }))!;
  assertEquals(withNote.description, "weekly bonus");
  const fromCreatedAt = buildCanonicalWalletBonusEvent(
    bonusTx({ date: undefined, createdAt: "2026-11-25T09:00:00.000Z" }),
  )!;
  assertEquals(fromCreatedAt.date, "2026-11-25");
});

Deno.test("wallet bonus event — org is optional but carried when present", () => {
  assertEquals(buildCanonicalWalletBonusEvent(bonusTx({ organizationId: undefined }))?.organizationId, undefined);
  assertEquals(buildCanonicalWalletBonusEvent(bonusTx())?.organizationId, ORG);
});
