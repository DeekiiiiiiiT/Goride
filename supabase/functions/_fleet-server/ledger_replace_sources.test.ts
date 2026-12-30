/** Swapping a record's money rows in one step, and what counts as "try again". */
import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { Context } from "npm:hono@4.3.11";
import { ledgerCanonicalTestHooks as hooks, postedFixedOccurrenceDates } from "./ledger_canonical.ts";
import { bookTripFaresIfMissing, replaceCanonicalTransaction, replaceCanonicalTripFares } from "./canonical_from_ops.ts";

const ORG = "b2222222-2222-4222-8222-222222222222";
const c = {
  get: (k: string) => (k === "rbacUser" ? { organizationId: ORG, userId: "u1", resolvedRole: "fleet_owner" } : undefined),
} as unknown as Context;
const trip = (id: string, extra: Record<string, unknown> = {}) => ({
  id, driverId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", organizationId: ORG, platform: "InDrive", paymentMethod: "Cash",
  status: "Completed", date: "2026-11-29T14:00:00.000Z", amount: 2410, cashCollected: 2410, ...extra,
});
type Args = Parameters<NonNullable<typeof hooks.replaceSourceEntriesOverride>>[0];

async function withReplace(error: string | null, run: (calls: Args[]) => Promise<void>) {
  const calls: Args[] = [];
  hooks.replaceSourceEntriesOverride = (args) => {
    calls.push(args);
    return Promise.resolve({ data: { deleted: 0, inserted: args.p_entries.length, skipped: 0 }, error: error ? { message: error } : null });
  };
  try {
    await run(calls);
  } finally {
    hooks.replaceSourceEntriesOverride = undefined;
  }
}

Deno.test("trips go to the books in one database step, old rows out and new rows in", () =>
  withReplace(null, async (calls) => {
    const r = await replaceCanonicalTripFares([trip("t1"), trip("t2")], c);
    assertEquals(calls.length, 1);
    assertEquals([calls[0].p_reference_type, calls[0].p_reference_ids], ["trip", ["t1", "t2"]]);
    assertEquals(r.inserted, calls[0].p_entries.length);
    assertEquals(new Set(calls[0].p_entries.map((e) => e.p_reference_id)), new Set(["t1", "t2"]));
  }));

Deno.test("a trip save hears about it when the books could not be written", () =>
  withReplace("connection lost", async () => {
    await assertRejects(() => replaceCanonicalTripFares([trip("t1")], c), Error, "connection lost");
  }));

Deno.test("a trip the books never take (private ride) does not fail the save", () =>
  withReplace(null, async (calls) => {
    const r = await replaceCanonicalTripFares([trip("t3", { platform: "Private" })], c);
    assertEquals(r.rejected.length > 0, true);
    assertEquals(calls[0].p_entries, []);
  }));

Deno.test("an edited money record that no longer books anything only loses its old rows", () =>
  withReplace(null, async (calls) => {
    await replaceCanonicalTransaction({ id: "x1", organizationId: ORG, category: "Maintenance", status: "Void", amount: -500, date: "2026-11-29" }, c);
    assertEquals([calls[0].p_reference_ids, calls[0].p_entries], [["x1"], []]);
  }));

Deno.test("a stored trip sent again is booked if it was not, and says so when it still fails", async () => {
  hooks.getCanonicalEventByIdemKeyOverride = () => Promise.resolve(null);
  try {
    hooks.fleetDualWriteCanonicalEventOverride = () => Promise.resolve({ status: "failed", reason: "down" });
    assertEquals(await bookTripFaresIfMissing(trip("t4"), c), false);
    assertEquals(await bookTripFaresIfMissing(trip("t4", { platform: "Private" }), c), true);
    assertEquals(await bookTripFaresIfMissing(trip("t4", { organizationId: "" }), c), true);
    hooks.fleetDualWriteCanonicalEventOverride = () => Promise.resolve({ status: "posted" });
    assertEquals(await bookTripFaresIfMissing(trip("t4"), c), true);
  } finally {
    hooks.getCanonicalEventByIdemKeyOverride = undefined;
    hooks.fleetDualWriteCanonicalEventOverride = undefined;
  }
});

Deno.test("fixed costs: a failed look-up stops the run, and every page is read", async () => {
  try {
    hooks.postedOccurrencePageOverride = () => Promise.resolve({ data: null, error: { message: "timeout" } });
    await assertRejects(() => postedFixedOccurrenceDates("f1"), Error, "timeout");
    const all = Array.from({ length: 1001 }, (_, i) => ({ id: String(i).padStart(4, "0"), effective_at: new Date(Date.UTC(2020, 0, 1 + i)).toISOString() }));
    hooks.postedOccurrencePageOverride = (after, limit) => {
      const start = all.findIndex((r) => r.id === after) + 1;
      return Promise.resolve({ data: all.slice(start, start + limit), error: null });
    };
    assertEquals((await postedFixedOccurrenceDates("f1")).size, 1001);
  } finally {
    hooks.postedOccurrencePageOverride = undefined;
  }
});
