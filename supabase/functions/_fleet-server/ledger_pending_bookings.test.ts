/** Money that could not be booked waits for the nightly pass and is never lost quietly. */
import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { Context } from "npm:hono@4.3.11";
import {
  keepBookingForLater,
  type PendingBooking,
  pendingBookingTestHooks as hooks,
  removeFromBooksOrKeepForLater,
  retryableAppendError,
  retryPendingLedgerBookings,
} from "./ledger_pending_bookings.ts";
import { appendCanonicalFuelExpenseIfEligible, appendCanonicalTollIfEligible, rebookService } from "./canonical_from_ops.ts";
import { ledgerCanonicalTestHooks as ledger } from "./ledger_canonical.ts";

type Saved = { id: string; payload: PendingBooking; attempts: number; status: string };

function memoryStore() {
  const rows: Saved[] = [];
  hooks.store = {
    isWaiting: (i) => Promise.resolve(rows.some((r) => r.status === "pending" && r.payload.recordKey === i.recordKey && r.payload.action === i.action)),
    insert: (i) => {
      rows.push({ id: String(rows.length), payload: i, attempts: 0, status: "pending" });
      return Promise.resolve();
    },
    list: () => Promise.resolve(rows.filter((r) => r.status === "pending")),
    finish: (id) => {
      rows[Number(id)].status = "done";
      return Promise.resolve();
    },
    fail: (id, attempts) => {
      rows[Number(id)].attempts = attempts;
      return Promise.resolve();
    },
  };
  return rows;
}

function test(name: string, fn: () => Promise<void>) {
  Deno.test(name, async () => {
    try {
      await fn();
    } finally {
      for (const k of Object.keys(hooks) as (keyof typeof hooks)[]) hooks[k] = undefined;
      ledger.getCanonicalEventByIdemKeyOverride = undefined;
      ledger.fleetDualWriteCanonicalEventOverride = undefined;
      ledger.replaceSourceEntriesOverride = undefined;
    }
  });
}

const ORG = "b2222222-2222-4222-8222-222222222222";
const c = { get: () => undefined } as unknown as Context;
const fill = { id: "f1", driverId: "d1", date: "2026-08-11", amount: 6045, type: "Card_Transaction", organizationId: ORG };

const service = { id: "s1", vehicleId: "v1", performed_at_date: "2026-08-11", cost: 9000, status: "Completed", organizationId: ORG };

test("a service's cost waits when the books are down, then goes in as it is now", async () => {
  const rows = memoryStore();
  let up = false;
  const written: unknown[] = [];
  ledger.replaceSourceEntriesOverride = (args) => {
    if (!up) return Promise.resolve({ data: null, error: { message: "down" } });
    written.push([args.p_reference_ids, args.p_entries.length]);
    return Promise.resolve({ data: { deleted: 1, inserted: args.p_entries.length, skipped: 0 }, error: null });
  };
  assertEquals(await rebookService(service, c), { posted: false, failed: true });
  assertEquals(rows.map((r) => r.payload.recordKey), ["maintenance_record:s1"]);
  up = true;
  // It was removed meanwhile: the retry takes its row out instead of booking it.
  hooks.readRecord = () => Promise.resolve({ ...service, status: "voided" });
  assertEquals(await retryPendingLedgerBookings(), { done: 1, failed: 0 });
  assertEquals(written, [[["s1"], 0]]);
});

test("a removed service comes out of the books at night, without reading its record", async () => {
  memoryStore();
  const removed: string[] = [];
  let up = false;
  hooks.remove = (_t, ids) => up ? Promise.resolve(removed.push(...ids)) : Promise.reject(new Error("down"));
  hooks.readRecord = () => Promise.reject(new Error("must not be read"));
  await removeFromBooksOrKeepForLater("financial_event", "maintenance_record", ["s1"], ORG);
  up = true;
  assertEquals(await retryPendingLedgerBookings(), { done: 1, failed: 0 });
  assertEquals(removed, ["s1"]);
});

test("a fill that could not be booked waits, and the nightly pass books it", async () => {
  const rows = memoryStore();
  let up = false;
  const booked: unknown[] = [];
  ledger.getCanonicalEventByIdemKeyOverride = () => Promise.resolve(null);
  ledger.fleetDualWriteCanonicalEventOverride = (e) => {
    if (up) booked.push([e.sourceId, e.netAmount, e.organizationId]);
    return Promise.resolve(up ? { status: "posted" } : { status: "failed", reason: "down" });
  };
  await appendCanonicalFuelExpenseIfEligible(fill, c);
  await appendCanonicalFuelExpenseIfEligible(fill, c);
  assertEquals(rows.length, 1);

  // The fill was corrected meanwhile: the retry books what it says now.
  hooks.readRecord = () => Promise.resolve({ ...fill, amount: 7000 });
  assertEquals(await retryPendingLedgerBookings(), { done: 0, failed: 1 });
  assertEquals([rows[0].status, rows[0].attempts], ["pending", 1]);
  up = true;
  assertEquals(await retryPendingLedgerBookings(), { done: 1, failed: 0 });
  assertEquals(booked, [["f1", 7000, ORG]]);
});

test("a deleted record's rows are removed later when they could not be removed now", async () => {
  const rows = memoryStore();
  const removed: string[] = [];
  hooks.remove = () => Promise.reject(new Error("down"));
  await removeFromBooksOrKeepForLater("transaction", "fuel_entry", ["f1", "f2"], ORG);
  assertEquals(rows.map((r) => [r.payload.action, r.payload.recordKey]), [["remove", "fuel_entry:f1"], ["remove", "fuel_entry:f2"]]);

  hooks.readRecord = () => Promise.reject(new Error("read failed"));
  assertEquals((await retryPendingLedgerBookings()).failed, 2);
  assertEquals(removed, []);

  hooks.readRecord = () => Promise.resolve(null);
  hooks.remove = (_type, ids) => {
    removed.push(...ids);
    return Promise.resolve();
  };
  assertEquals(await retryPendingLedgerBookings(), { done: 2, failed: 0 });
  assertEquals(removed, ["f1", "f2"]);
});

test("a booking for a record deleted meanwhile is dropped", async () => {
  memoryStore();
  await keepBookingForLater({ action: "book", recordKey: "transaction:x", sourceType: "transaction", sourceId: "x" }, "down");
  hooks.readRecord = () => Promise.resolve(null);
  hooks.book = () => Promise.reject(new Error("must not book"));
  hooks.remove = () => Promise.reject(new Error("must not remove"));
  assertEquals(await retryPendingLedgerBookings(), { done: 1, failed: 0 });
});

test("when it cannot even be kept for later, the caller is told", async () => {
  memoryStore();
  hooks.store!.insert = () => Promise.reject(new Error("no database"));
  hooks.remove = () => Promise.reject(new Error("down"));
  await assertRejects(() => removeFromBooksOrKeepForLater("transaction", "transaction", ["x"]), Error, "no database");
});

test("a toll that could not be booked throws", async () => {
  ledger.getCanonicalEventByIdemKeyOverride = () => Promise.resolve(null);
  ledger.fleetDualWriteCanonicalEventOverride = () => Promise.resolve({ status: "failed", reason: "down" });
  const toll = { id: "t1", date: "2026-08-11", driverId: "d1", amount: 300, type: "usage" };
  const signedIn = {
    get: (k: string) => (k === "rbacUser" ? { organizationId: ORG, userId: "u1", resolvedRole: "fleet_owner" } : undefined),
  } as unknown as Context;
  await assertRejects(() => appendCanonicalTollIfEligible(toll, signedIn), Error, "down");
});

test("an event the checks refuse is not worth trying again", () => {
  const base = { success: false, inserted: 0, skipped: 0, failed: 1 };
  assertEquals(retryableAppendError({ ...base, details: [{ index: 0, error: "platform is not known" }] }), null);
  assertEquals(retryableAppendError({ ...base, details: [{ index: 0, idempotencyKey: "k", error: "down" }] }), "down");
  return Promise.resolve();
});
