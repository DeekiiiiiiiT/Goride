import { assertEquals } from "jsr:@std/assert";
import { pickLiveSettlementKey, reversedTransactionIds } from "./fuel_enterprise_settlement.ts";
import * as shared from "../../../packages/fuel-core/src/settlementShared.ts";

const base = "enterprise_fuel_sync:r1:e1:deduction:v1";

for (const [name, impl] of [["server", { pickLiveSettlementKey, reversedTransactionIds }], ["shared", shared]] as const) {
  Deno.test(`${name}: first close uses v1`, () => {
    assertEquals(impl.pickLiveSettlementKey(base, new Map(), new Set()), { key: base, existing: null });
  });
  Deno.test(`${name}: a standing charge is reused`, () => {
    const tx = { id: "t1" };
    assertEquals(impl.pickLiveSettlementKey(base, new Map([[base, tx]]), new Set()).existing, tx);
  });
  Deno.test(`${name}: a reversed charge gets a fresh v2, then v3`, () => {
    const t1 = { id: "t1", metadata: { idempotencyKey: base } };
    const t2 = { id: "t2", metadata: { idempotencyKey: base.replace(":v1", ":v2") } };
    const txs = [t1, { id: "r1", metadata: { reversesTransactionId: "t1" } }];
    const byKey = new Map<string, { id: string }>([[base, t1]]);
    assertEquals(impl.pickLiveSettlementKey(base, byKey, impl.reversedTransactionIds(txs)).key, base.replace(":v1", ":v2"));
    byKey.set(t2.metadata.idempotencyKey, t2);
    txs.push(t2, { id: "r2", metadata: { reversesTransactionId: "t2" } } as never);
    assertEquals(impl.pickLiveSettlementKey(base, byKey, impl.reversedTransactionIds(txs)).key, base.replace(":v1", ":v3"));
  });
}
