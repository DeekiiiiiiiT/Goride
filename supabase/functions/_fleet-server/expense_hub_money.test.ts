/** Bills: cancelling, paying at once, and sending the same bill twice. Runs the real routes on a fake database. */
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { Context } from "npm:hono@4.3.11";
import { FakeDatabase } from "./fake_database.testkit.ts";
import { registerExpenseHubRoutes } from "./expense_hub_routes.ts";
import { ledgerCanonicalTestHooks } from "./ledger_canonical.ts";

const ORG = "b2222222-2222-4222-8222-222222222222";
const OTHER = "c3333333-3333-4333-8333-333333333333";
type Handler = (c: Context) => Promise<Response>;
type Answer = { status: number; body: Record<string, any> };

const routes = new Map<string, Handler>();
const add = (method: string) => (path: string, ...h: unknown[]) => routes.set(`${method} ${path.replace(/^.*\/expense-hub/, "")}`, h[h.length - 1] as Handler);
registerExpenseHubRoutes({ get: add("get"), post: add("post"), patch: add("patch"), delete: add("delete"), put: add("put") } as never);

async function send(route: string, body: unknown, id?: string, org = ORG): Promise<Answer> {
  let out: Answer = { status: 0, body: {} };
  const user = { userId: "owner-1", resolvedRole: "fleet_owner", role: "fleet_owner", organizationId: org };
  const c = {
    get: (k: string) => (k === "rbacUser" ? user : undefined),
    req: { json: () => Promise.resolve(body), param: () => id, query: () => undefined, header: () => undefined },
    json: (b: Record<string, any>, status = 200) => {
      out = { status, body: b };
      return new Response();
    },
  } as unknown as Context;
  await routes.get(route)!(c);
  return out;
}

async function withHub(run: (db: FakeDatabase, booked: Record<string, any>[], payments: Record<string, unknown>[]) => Promise<void>) {
  const db = new FakeDatabase();
  const booked: Record<string, any>[] = [];
  const payments: Record<string, unknown>[] = [];
  db.rows("kv_store_37f42386").push({
    key: "feature_flag:expense_hub_v1",
    value: { name: "expense_hub_v1", enabled: true, enabledForOrgs: [], enabledForAll: true },
  });
  db.rpcs.set("svc_record_expense_payment", (args) => {
    if (!payments.some((p) => p.p_idempotency_key === args.p_idempotency_key)) payments.push(args);
    return {};
  });
  ledgerCanonicalTestHooks.getCanonicalEventByIdemKeyOverride = () => Promise.resolve(null);
  ledgerCanonicalTestHooks.fleetDualWriteCanonicalEventOverride = (e) => {
    booked.push(e);
    return Promise.resolve({ status: "posted" });
  };
  db.install();
  try {
    await run(db, booked, payments);
  } finally {
    db.restore();
    ledgerCanonicalTestHooks.getCanonicalEventByIdemKeyOverride = undefined;
    ledgerCanonicalTestHooks.fleetDualWriteCanonicalEventOverride = undefined;
  }
}

const bill = (id: string, extra: Record<string, unknown> = {}) => ({
  id, grossAmount: 10000, category: "Maintenance", description: "Brakes", incurredDate: "2026-11-03", ...extra,
});
const opts = { sanitizeOps: false, sanitizeResources: false };

Deno.test({ name: "a cancelled bill is taken back on the bill's own day, not today", ...opts, fn: () => withHub(async (_db, booked) => {
  assertEquals((await send("post /documents", bill("b1", { submit: true }))).status, 200);
  assertEquals((await send("post /documents/:id/approve", {}, "b1")).status, 200);
  assertEquals((await send("post /documents/:id/void", { reason: "wrong" }, "b1")).status, 200);
  assertEquals(booked.map((e) => [e.direction, e.date]), [["outflow", "2026-11-03"], ["inflow", "2026-11-03"]]);
}) });

Deno.test({ name: "a bill whose booking fails is not marked posted, and trying again works", ...opts, fn: () => withHub(async (db) => {
  await send("post /documents", bill("b2", { submit: true }));
  const working = ledgerCanonicalTestHooks.fleetDualWriteCanonicalEventOverride;
  ledgerCanonicalTestHooks.fleetDualWriteCanonicalEventOverride = () => Promise.resolve({ status: "failed", reason: "down" });
  const failed = await send("post /documents/:id/approve", {}, "b2");
  assertEquals(failed.status, 400);
  assertEquals(failed.body.error, "The books could not be updated. Try again.");
  assert(JSON.stringify(db.rows("fleet_expense_documents")).includes("submitted"));
  ledgerCanonicalTestHooks.fleetDualWriteCanonicalEventOverride = working;
  assertEquals((await send("post /documents/:id/approve", {}, "b2")).body.data.status, "posted");
}) });

Deno.test({ name: "approve and pay records the payment the same way as an ordinary payment", ...opts, fn: () => withHub(async (_db, _booked, payments) => {
  const r = await send("post /documents", bill("b3", { paidNow: true }));
  assertEquals([r.status, r.body.data.status], [200, "paid"]);
  assertEquals(payments.map((p) => [p.p_org, p.p_bill_id, p.p_amount, p.p_payment_date]), [[ORG, "b3", 10000, "2026-11-03"]]);
}) });

Deno.test({ name: "a payment that fails leaves the bill unpaid; the same save finishes it once", ...opts, fn: () => withHub(async (db, _booked, payments) => {
  db.failing.add("RPC svc_record_expense_payment");
  assertEquals((await send("post /documents", bill("b4", { paidNow: true }))).status, 400);
  assertEquals(payments.length, 0);
  db.failing.clear();
  assertEquals((await send("post /documents", bill("b4", { paidNow: true }))).body.data.status, "paid");
  const again = await send("post /documents", bill("b4", { paidNow: true }));
  assertEquals([again.status, again.body.idempotent, payments.length], [200, true, 1]);
}) });

Deno.test({ name: "a bill number in use is refused, for this company and any other", ...opts, fn: () => withHub(async (db) => {
  await send("post /documents", bill("b5"));
  assertEquals((await send("post /documents", bill("b5", { grossAmount: 1 }))).status, 409);
  assertEquals((await send("post /documents", bill("b5"), undefined, OTHER)).status, 409);
  const same = await send("post /documents", bill("b5"));
  assertEquals([same.status, same.body.idempotent, same.body.data.netAmount], [200, true, 10000]);
  assert(db.calls.length > 0);
}) });
