import { assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import { Hono } from "npm:hono@4.3.11";
import {
  acceptedForReviewBody,
  fuelCashHashFields,
  KEY_REUSED_CODE,
  offlineReceiptMiddleware,
  readIdempotencyKey,
  type ReceiptRow,
  type ReceiptStore,
  requestHash,
  stableJson,
} from "./driver_offline_receipts.ts";

const KEY = "3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b";
const USER = "user-1";

function memoryStore(opts: { failPut?: boolean; failGet?: boolean } = {}) {
  const rows = new Map<string, ReceiptRow>();
  const store: ReceiptStore = {
    get: async (u, k) => {
      if (opts.failGet) throw new Error("down");
      return rows.get(`${u}|${k}`) ?? null;
    },
    put: async (row) => {
      if (opts.failPut) throw new Error("down");
      const k = `${row.user_id}|${row.client_item_id}`;
      if (!rows.has(k)) rows.set(k, row);
      return rows.get(k)!;
    },
  };
  return { store, rows };
}

/** A fake fuel save: counts writes, keeps rows by id, answers like the real handler. */
function app(store: ReceiptStore, reply?: (tx: Record<string, unknown>) => Record<string, unknown>) {
  const booked = new Map<string, Record<string, unknown>>();
  let writes = 0;
  const a = new Hono();
  a.post(
    "/transactions",
    offlineReceiptMiddleware({
      operation: "fuel_cash",
      store,
      userIdOf: (c) => c.req.header("x-user") || "",
      orgIdOf: () => "org-1",
      applies: (b) => String(b.category) === "Fuel",
      hashFieldsOf: fuelCashHashFields,
      resultOf: (r) => ({ transactionId: String((r.data as Record<string, unknown>)?.id || "") }),
      replay: async (c, row) =>
        c.json({ success: true, data: booked.get(String(row.result.transactionId)), repeatSaveOf: row.result.transactionId, ...(row.status === "accepted_review" ? { acceptedForReview: true, reviewReason: row.review_reason } : {}) }),
    }),
    async (c) => {
      const tx = await c.req.json(); // the handler reads the body again
      writes++;
      booked.set(String(tx.id), tx);
      return c.json(reply ? reply(tx) : { success: true, data: tx });
    },
  );
  return { a, booked, writes: () => writes };
}

const fill = (over: Record<string, unknown> = {}) => ({
  id: "tx-1",
  category: "Fuel",
  type: "Expense",
  amount: -3500,
  date: "2026-12-17",
  driverId: "d-1",
  receiptUrl: "https://x/one.jpg",
  metadata: { captureId: "9a1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b", fuelVolume: 20 },
  ...over,
});

function post(a: Hono, body: unknown, headers: Record<string, string> = { "Idempotency-Key": KEY, "x-user": USER }) {
  return a.request("/transactions", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
}

Deno.test("key header: absent, valid, not a uuid", () => {
  assertEquals(readIdempotencyKey(null), "");
  assertEquals(readIdempotencyKey(KEY.toUpperCase()), KEY);
  assertEquals(readIdempotencyKey("offline-123"), null);
});

Deno.test("hash ignores key order and photo links, sees the amount", async () => {
  assertEquals(stableJson({ b: 1, a: [2, { d: 1, c: 2 }] }), stableJson({ a: [2, { c: 2, d: 1 }], b: 1 }));
  const one = await requestHash("fuel_cash", fuelCashHashFields(fill()));
  assertEquals(one, await requestHash("fuel_cash", fuelCashHashFields(fill({ receiptUrl: "https://x/other.jpg" }))));
  assertNotEquals(one, await requestHash("fuel_cash", fuelCashHashFields(fill({ amount: -3600 }))));
  assertNotEquals(one, await requestHash("fuel_gas_card", fuelCashHashFields(fill())));
});

Deno.test("same key twice: booked once, the second try gets the first result", async () => {
  const { store, rows } = memoryStore();
  const t = app(store);
  const first = await post(t.a, fill());
  assertEquals(first.status, 200);
  const second = await post(t.a, fill());
  assertEquals(second.status, 200);
  const body = await second.json();
  assertEquals(body.repeatSaveOf, "tx-1");
  assertEquals(body.data.id, "tx-1");
  assertEquals(t.writes(), 1);
  assertEquals(rows.size, 1);
  assertEquals([...rows.values()][0].status, "done");
});

Deno.test("same key, different content: 409 KEY_REUSED and nothing changes", async () => {
  const { store } = memoryStore();
  const t = app(store);
  await post(t.a, fill());
  const res = await post(t.a, fill({ amount: -9999 }));
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, KEY_REUSED_CODE);
  assertEquals(t.writes(), 1);
  assertEquals(t.booked.get("tx-1")!.amount, -3500);
});

Deno.test("another driver with the same key is a different key", async () => {
  const { store } = memoryStore();
  const t = app(store);
  await post(t.a, fill());
  const res = await post(t.a, fill({ amount: -10 }), { "Idempotency-Key": KEY, "x-user": "user-2" });
  assertEquals(res.status, 200);
  assertEquals(t.writes(), 2);
});

Deno.test("no key, other categories, no user: the handler runs as before", async () => {
  const { store, rows } = memoryStore();
  const t = app(store);
  assertEquals((await post(t.a, fill(), { "x-user": USER })).status, 200);
  assertEquals((await post(t.a, fill({ category: "Maintenance" }))).status, 200);
  assertEquals((await post(t.a, fill(), { "Idempotency-Key": KEY })).status, 200);
  assertEquals(rows.size, 0);
  assertEquals(t.writes(), 3);
  assertEquals((await post(t.a, fill(), { "Idempotency-Key": "nope", "x-user": USER })).status, 400);
});

Deno.test("held for Fleet review: stored as accepted_review and replayed the same way", async () => {
  const { store, rows } = memoryStore();
  const t = app(store, (tx) => acceptedForReviewBody({ reviewId: "rev-1", reason: "CLOSED_WEEK", data: tx }));
  const first = await (await post(t.a, fill())).json();
  assertEquals(first.acceptedForReview, true);
  const row = [...rows.values()][0];
  assertEquals(row.status, "accepted_review");
  assertEquals(row.review_reason, "CLOSED_WEEK");
  assertEquals(row.result.reviewId, "rev-1");
  const again = await (await post(t.a, fill())).json();
  assertEquals(again.acceptedForReview, true);
  assertEquals(t.writes(), 1);
});

Deno.test("receipt not stored: 503 so the phone tries again; receipt store down: 503 before writing", async () => {
  const put = app(memoryStore({ failPut: true }).store);
  const res = await post(put.a, fill());
  assertEquals(res.status, 503);
  assertEquals((await res.json()).code, "RECEIPT_NOT_STORED");

  const get = app(memoryStore({ failGet: true }).store);
  assertEquals((await post(get.a, fill())).status, 503);
  assertEquals(get.writes(), 0);
});

Deno.test("a refused first try stores no receipt, so a later try runs again", async () => {
  const { store, rows } = memoryStore();
  const a = new Hono();
  let tries = 0;
  a.post(
    "/transactions",
    offlineReceiptMiddleware({
      operation: "fuel_cash",
      store,
      userIdOf: () => USER,
      orgIdOf: () => null,
      hashFieldsOf: fuelCashHashFields,
      resultOf: () => ({}),
      replay: async (c) => c.json({ replay: true }),
    }),
    (c) => (++tries === 1 ? c.json({ error: "down" }, 500) : c.json({ success: true, data: { id: "tx-1" } })),
  );
  assertEquals((await post(a, fill())).status, 500);
  assertEquals(rows.size, 0);
  assertEquals((await post(a, fill())).status, 200);
  assertEquals(rows.size, 1);
});
