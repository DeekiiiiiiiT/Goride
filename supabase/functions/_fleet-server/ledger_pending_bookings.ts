/**
 * Money that could not be put in the books (or taken out) when a record was saved or deleted.
 *
 * It waits as a row in ledger.financial_outbox, and the nightly pass does it again. A waiting row
 * holds no amounts: the retry reads the record as it is then, so a later edit or delete is never undone.
 */
import type { Context } from "npm:hono@4.3.11";
import { getServiceClient } from "./service_client.ts";
import type { AppendCanonicalLedgerResult } from "./ledger_canonical.ts";

export const LEDGER_BOOKING_TOPIC = "ledger_booking";

export type PendingBooking = {
  /** book = the record should have its money rows. remove = the record is gone and so should its rows be. */
  action: "book" | "remove";
  /** The stored record, e.g. fuel_entry:abc, or maintenance_record:abc for a service. */
  recordKey: string;
  sourceType: "transaction" | "trip" | "financial_event";
  sourceId: string;
  organizationId?: string | null;
};

type OutboxRow = { id: string; payload: PendingBooking; attempts: number };

export type PendingBookingStore = {
  isWaiting(item: PendingBooking): Promise<boolean>;
  insert(item: PendingBooking, reason: string): Promise<void>;
  list(limit: number): Promise<OutboxRow[]>;
  finish(id: string): Promise<void>;
  fail(id: string, attempts: number, reason: string): Promise<void>;
};

function databaseStore(): PendingBookingStore {
  const table = () => getServiceClient().from("financial_outbox");
  const now = () => new Date().toISOString();
  return {
    async isWaiting(item) {
      const { data, error } = await table()
        .select("id")
        .eq("topic", LEDGER_BOOKING_TOPIC)
        .eq("status", "pending")
        .eq("payload->>recordKey", item.recordKey)
        .eq("payload->>action", item.action)
        .limit(1);
      if (error) throw new Error(error.message);
      return (data || []).length > 0;
    },
    async insert(item, reason) {
      const { error } = await table().insert({ topic: LEDGER_BOOKING_TOPIC, payload: item, last_error: reason.slice(0, 500) });
      if (error) throw new Error(error.message);
    },
    async list(limit) {
      const { data, error } = await table()
        .select("id, payload, attempts")
        .eq("topic", LEDGER_BOOKING_TOPIC)
        .eq("status", "pending")
        .order("attempts", { ascending: true })
        .order("created_at", { ascending: true })
        .limit(limit);
      if (error) throw new Error(error.message);
      return (data || []) as unknown as OutboxRow[];
    },
    async finish(id) {
      const { error } = await table().update({ status: "done", processed_at: now(), last_error: null }).eq("id", id);
      if (error) throw new Error(error.message);
    },
    async fail(id, attempts, reason) {
      const { error } = await table().update({ attempts, last_error: reason.slice(0, 500) }).eq("id", id);
      if (error) throw new Error(error.message);
    },
  };
}

/** Tests swap these. */
export const pendingBookingTestHooks = {
  store: undefined as PendingBookingStore | undefined,
  readRecord: undefined as ((key: string) => Promise<Record<string, unknown> | null>) | undefined,
  book: undefined as ((item: PendingBooking, record: Record<string, unknown>) => Promise<void>) | undefined,
  remove: undefined as ((sourceType: string, ids: string[]) => Promise<unknown>) | undefined,
};

const store = () => pendingBookingTestHooks.store ?? databaseStore();
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Keeps the work for the nightly pass. Throws when even that cannot be saved, so the caller must report it. */
export async function keepBookingForLater(item: PendingBooking, reason: string): Promise<void> {
  console.error(`[ledger-pending] ${item.action} ${item.recordKey} waits for the nightly pass: ${reason}`);
  const s = store();
  if (await s.isWaiting(item)) return;
  await s.insert(item, reason);
}

/** Takes a deleted record's rows out of the books, or keeps that for the nightly pass. */
export async function removeFromBooksOrKeepForLater(
  sourceType: PendingBooking["sourceType"],
  recordKeyPrefix: "transaction" | "fuel_entry" | "trip" | "maintenance_record",
  ids: string[],
  organizationId?: string | null,
): Promise<void> {
  if (!ids.length) return;
  try {
    await removeRows(sourceType, ids);
  } catch (e) {
    for (const id of ids) {
      await keepBookingForLater(
        { action: "remove", recordKey: `${recordKeyPrefix}:${id}`, sourceType, sourceId: id, organizationId },
        errText(e),
      );
    }
  }
}

/** Why an append should be tried again, or null when it worked or never can (no company, not a known platform). */
export function retryableAppendError(result: AppendCanonicalLedgerResult): string | null {
  for (const d of result.details) {
    // An event refused by the checks has no key: the same event is refused every time.
    if (!d.error || !d.idempotencyKey) continue;
    if (/organization_id required/.test(d.error)) continue;
    return d.error;
  }
  return null;
}

async function removeRows(sourceType: string, ids: string[]): Promise<void> {
  const remove = pendingBookingTestHooks.remove ??
    (await import("./ledger_canonical.ts")).deleteCanonicalLedgerBySource;
  await remove(sourceType, ids);
}

const SERVICE_KEY = "maintenance_record:";

async function readRecord(key: string): Promise<Record<string, unknown> | null> {
  if (pendingBookingTestHooks.readRecord) return pendingBookingTestHooks.readRecord(key);
  // Strict: a failed read must not look like a deleted record.
  if (key.startsWith(SERVICE_KEY)) {
    const { data, error } = await getServiceClient().from("maintenance_records")
      .select("id, organization_id, vehicle_id, performed_at_date, cost, status, currency, service_type, provider")
      .eq("id", key.slice(SERVICE_KEY.length)).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    // A removed service keeps a record that still says Completed; only its work order says it is gone.
    const orders = await getServiceClient().from("maintenance_work_orders")
      .select("voided_at").eq("maintenance_record_id", data.id);
    if (orders.error) throw new Error(orders.error.message);
    const gone = (orders.data || []).length > 0 && (orders.data || []).every((o) => o.voided_at != null);
    return { ...data, organizationId: data.organization_id, ...(gone ? { status: "voided" } : {}) };
  }
  const { readMappedKvKeysStrict } = await import("./fleet_table_read_thru.ts");
  return ((await readMappedKvKeysStrict([key])).get(key) as Record<string, unknown> | undefined) ?? null;
}

/** Nobody is signed in at night, so the company comes from the record. */
function companyContext(organizationId: string): Context {
  return {
    get: (key: string) =>
      key === "rbacUser" ? { userId: "ledger-nightly", resolvedRole: "fleet_owner", organizationId } : undefined,
  } as unknown as Context;
}

async function bookRecord(item: PendingBooking, record: Record<string, unknown>): Promise<void> {
  if (pendingBookingTestHooks.book) return pendingBookingTestHooks.book(item, record);
  const org = String(record.organizationId ?? item.organizationId ?? "").trim();
  const c = companyContext(org);
  const ops = await import("./canonical_from_ops.ts");
  if (item.recordKey.startsWith(SERVICE_KEY)) {
    await ops.replaceCanonicalMaintenance(record, c);
    return;
  }
  if (item.recordKey.startsWith("trip:")) {
    if (!await ops.bookTripFaresIfMissing({ ...record, organizationId: org }, c)) throw new Error("trip money not booked");
    return;
  }
  if (item.recordKey.startsWith("fuel_entry:")) {
    const { appendCanonicalLedgerEvents } = await import("./ledger_canonical.ts");
    const event = ops.buildCanonicalFuelExpenseEvent(record);
    const problem = event ? retryableAppendError(await appendCanonicalLedgerEvents([{ ...event, organizationId: org }], c)) : null;
    if (problem) throw new Error(problem);
    return;
  }
  await ops.replaceCanonicalTransaction({ ...record, organizationId: org }, c);
}

/** Does the waiting work again. Called by the nightly pass; safe to run twice. */
export async function retryPendingLedgerBookings(limit = 500): Promise<{ done: number; failed: number }> {
  const s = store();
  const totals = { done: 0, failed: 0 };
  for (const row of await s.list(limit)) {
    try {
      // A removed service keeps its record, so its rows come out without looking at it.
      const removedService = row.payload.action === "remove" && row.payload.recordKey.startsWith(SERVICE_KEY);
      const record = removedService ? null : await readRecord(row.payload.recordKey);
      if (record) await bookRecord(row.payload, record);
      else if (row.payload.action === "remove") await removeRows(row.payload.sourceType, [row.payload.sourceId]);
      await s.finish(row.id);
      totals.done++;
    } catch (e) {
      totals.failed++;
      console.error("[ledger-pending] still not booked", row.payload?.recordKey, errText(e));
      await s.fail(row.id, (row.attempts || 0) + 1, errText(e));
    }
  }
  return totals;
}
