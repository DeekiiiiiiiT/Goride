/** The copy of driver payments that pay weeks add up: never half saved, never cleaned after a failed read. */
import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { FakeDatabase } from "./fake_database.testkit.ts";
import {
  loadMirroredDriverTransactions,
  mirrorSettlementTransaction,
  purgeOrphanSettlementMirrorsForDriver,
  settlementTransactionsTestHooks as hooks,
} from "./settlement_transactions.ts";
import * as kv from "./kv_store.tsx";

const TABLE = "driver_settlement_transactions";
const payment = (id: string) => ({
  id, driverId: "d1", organizationId: "b2222222-2222-4222-8222-222222222222", date: "2026-11-03", amount: 500,
  category: "Cash Collection", type: "Payment_Received", paymentMethod: "Cash", status: "Completed", metadata: { workPeriodStart: "2026-11-02" },
});

function test(name: string, fn: (db: FakeDatabase) => Promise<void>) {
  Deno.test({ name, sanitizeOps: false, sanitizeResources: false, fn: async () => {
    const db = new FakeDatabase();
    db.install();
    try {
      await fn(db);
    } finally {
      db.restore();
      hooks.readMappedKvKeysStrict = undefined;
    }
  } });
}

test("a payment whose copy could not be saved is an error, also through the record store", async (db) => {
  await mirrorSettlementTransaction(payment("p1"), "America/Jamaica");
  assertEquals(db.rows(TABLE).length, 1);
  db.failing.add(`POST ${TABLE}`);
  await assertRejects(() => mirrorSettlementTransaction(payment("p2"), "America/Jamaica"), Error, "mirror save failed");
  await assertRejects(() => kv.set("transaction:p2", payment("p2")), Error, "mirror save failed");
});

test("deleting a payment removes its copy first, and stops when it can't", async (db) => {
  await kv.set("transaction:p1", payment("p1"));
  db.failing.add(`DELETE ${TABLE}`);
  await assertRejects(() => kv.del("transaction:p1"), Error, "mirror delete failed");
  assertEquals(db.rows("fleet_transactions").length, 1);
  db.failing.clear();
  await kv.del("transaction:p1");
  assertEquals([db.rows("fleet_transactions").length, db.rows(TABLE).length], [0, 0]);
});

test("nothing is cleaned up when the look-up failed", async (db) => {
  for (const id of ["p1", "p2"]) db.rows(TABLE).push({ driver_id: "d1", transaction_id: id, payload: payment(id) });
  hooks.readMappedKvKeysStrict = () => Promise.reject(new Error("read failed"));
  await assertRejects(() => purgeOrphanSettlementMirrorsForDriver("d1"), Error, "read failed");
  assertEquals(db.rows(TABLE).length, 2);

  hooks.readMappedKvKeysStrict = () => Promise.resolve(new Map());
  db.failing.add("GET kv_store_37f42386");
  await assertRejects(() => purgeOrphanSettlementMirrorsForDriver("d1"));
  assertEquals(db.rows(TABLE).length, 2);

  db.failing.clear();
  hooks.readMappedKvKeysStrict = () => Promise.resolve(new Map([["transaction:p2", {}]]));
  assertEquals(await purgeOrphanSettlementMirrorsForDriver("d1"), { purgedCount: 1, periodAnchors: ["2026-11-02"] });
  assertEquals(db.rows(TABLE).map((r) => r.transaction_id), ["p2"]);
});

test("a driver with more than 1,000 payments is read whole", async (db) => {
  for (let i = 0; i < 1005; i++) db.rows(TABLE).push({ driver_id: "d1", transaction_id: `p${i}`, payload: { id: `p${i}` } });
  assertEquals((await loadMirroredDriverTransactions("d1")).length, 1005);
});
