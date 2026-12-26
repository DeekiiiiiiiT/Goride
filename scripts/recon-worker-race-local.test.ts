/**
 * A change saved WHILE the week calculator is working on that week is never lost.
 * Runs the real calculator against the LOCAL test copy (fake data) and saves a change at the
 * exact moment the calculator has read its facts but not yet written its answer.
 *
 *   SUPABASE_URL=http://127.0.0.1:54521 SUPABASE_SERVICE_ROLE_KEY=<local key> \
 *   deno test --allow-env --allow-net --allow-read --no-check scripts/recon-worker-race-local.test.ts
 *
 * Run it from a scratch copy (deno re-points node_modules) with no other calculator running.
 * Skipped when SUPABASE_URL is not a local address.
 */
import { assert, assertEquals, assertNotEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const url = Deno.env.get("SUPABASE_URL") || "";
const local = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(url);
const ORG = "a7e50000-0000-4000-8000-000000000001"; // Harbour Test Fleet

type Row = Record<string, unknown>;
type Change = () => Promise<void>;

/** Fires `change` once, just before the first write to `table`; counts every write to it. */
const hook: { table: string; key: string; change: Change | null; writes: number } = {
  table: "", key: "", change: null, writes: 0,
};
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const href = input instanceof Request ? input.url : String(input);
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  const isWrite = hook.table && method !== "GET" && method !== "HEAD" &&
    new URL(href).pathname.endsWith(`/rest/v1/${hook.table}`);
  if (isWrite && `${href} ${String(init?.body ?? "")}`.includes(hook.key)) {
    hook.writes += 1;
    const change = hook.change;
    hook.change = null;
    if (change) await change();
  }
  return realFetch(input, init);
};

async function setup() {
  const { processReconQueueBatch } = await import("../supabase/functions/_fleet-server/recon_worker.ts");
  const { getServiceClient } = await import("../supabase/functions/_fleet-server/service_client.ts");
  const hashes = await import("../supabase/functions/_fleet-server/recon_unit_hash.ts");
  const kv = await import("../supabase/functions/_fleet-server/kv_store.tsx");
  const { syncSettlementMovementFromCashTx } = await import(
    "../supabase/functions/_fleet-server/settlement_cash_mirror.ts"
  );
  const sb = getServiceClient();
  const recon = sb.schema("recon");

  const must = <T>(r: { data: T; error: { message: string } | null }): T => {
    if (r.error) throw new Error(r.error.message);
    return r.data;
  };
  const drain = async () => {
    for (let i = 0; i < 400; i++) {
      if ((await processReconQueueBatch(5)).processed === 0) return;
    }
    throw new Error("the queue never emptied: the calculator is queueing itself again");
  };
  const unit = async (kind: string, week: string, driver: string | null, vehicle: string | null): Promise<Row> => {
    let q = recon.from("projection_state").select("*").eq("organization_id", ORG).eq("unit_kind", kind).eq("week_key", week);
    q = driver ? q.eq("driver_id", driver) : q.is("driver_id", null);
    q = vehicle ? q.eq("vehicle_id", vehicle) : q.is("vehicle_id", null);
    return must(await q.single()) as Row;
  };
  const enqueue = async (kind: string, week: string, driver: string | null, vehicle: string | null) => {
    must(await sb.rpc("recon_enqueue_unit", {
      p_org: ORG, p_kind: kind, p_week: week, p_driver: driver, p_vehicle: vehicle, p_reason: null,
    }));
  };
  const periods = must(
    await sb.from("driver_financial_periods").select("driver_id, period_anchor")
      .eq("organization_id", ORG).eq("status", "open").order("period_anchor", { ascending: false }).order("driver_id").limit(1),
  ) as Row[];
  const driver = String(periods[0].driver_id);
  const week = String(periods[0].period_anchor).slice(0, 10);
  const paid = async () => {
    const p = must(await sb.from("driver_financial_periods").select("settlement_paid")
      .eq("driver_id", driver).eq("period_anchor", week).single()) as Row;
    return Number(p.settlement_paid);
  };
  /** Same two saves the server makes for a payout: the wallet row, then its settlement movement. */
  const savePayout = async (id: string, status: string, walletOnly = false) => {
    const tx = {
      id, driverId: driver, organizationId: ORG, category: "Driver Payouts", type: "Payout", amount: 1234,
      date: week, status, paymentMethod: "Bank Transfer", description: "race test",
      metadata: { workPeriodStart: week },
    };
    await kv.set(`transaction:${id}`, tx);
    if (!walletOnly) await syncSettlementMovementFromCashTx(tx, ORG);
  };
  /** One calculation with `change` landing in the middle; returns how many times it was worked out. */
  const race = async (table: string, key: string, change: Change | null) => {
    Object.assign(hook, { table, key, change, writes: 0 });
    await drain();
    assertEquals(hook.change, null, "the change was made during the calculation");
    const { writes } = hook;
    hook.table = "";
    return writes;
  };
  return { sb, recon, must, drain, unit, enqueue, driver, week, paid, savePayout, race, hashes };
}

const test = (name: string, fn: (t: Awaited<ReturnType<typeof setup>>) => Promise<void>) =>
  Deno.test({ name, ignore: !local, sanitizeOps: false, sanitizeResources: false, fn: async () => await fn(await setup()) });

const id = () => `race-${crypto.randomUUID()}`;

test("driver week: a payout reversed during the calculation ends up not paid", async (t) => {
  await t.drain();
  const before = await t.paid();
  const tx = id();
  await t.savePayout(tx, "Completed");
  await t.race("driver_financial_periods", "settlement_paid", () => t.savePayout(tx, "Reversed"));
  assertEquals(await t.paid(), before);
  assertEquals((await t.unit("driver_week", t.week, t.driver, null)).status, "fresh");
});

test("driver week: a payout saved during the calculation is counted", async (t) => {
  await t.drain();
  const before = await t.paid();
  const tx = id();
  await t.enqueue("driver_week", t.week, t.driver, null);
  try {
    await t.race("driver_financial_periods", "settlement_paid", () => t.savePayout(tx, "Completed"));
    assertEquals(await t.paid(), before + 1234);
  } finally {
    await t.savePayout(tx, "Reversed");
    await t.drain();
  }
  assertEquals(await t.paid(), before);
});

test("driver week: a wallet row changed on its own during the calculation is counted", async (t) => {
  await t.drain();
  const before = await t.paid();
  const tx = id();
  await t.savePayout(tx, "Pending");
  await t.enqueue("driver_week", t.week, t.driver, null);
  try {
    // Approving saves the movement first (that is what queued this calculation) and the wallet row second.
    await t.race("driver_financial_periods", "settlement_paid", () => t.savePayout(tx, "Completed", true));
    assertEquals(await t.paid(), before + 1234);
  } finally {
    await t.savePayout(tx, "Reversed");
    await t.drain();
  }
  assertEquals(await t.paid(), before);
});

test("driver week: reversing a payout on a finished week works it out again", async (t) => {
  await t.drain();
  const before = await t.paid();
  const tx = id();
  await t.savePayout(tx, "Completed");
  await t.drain();
  assertEquals(await t.paid(), before + 1234);
  const hash = await t.hashes.hashDriverWeekFacts(ORG, t.week, t.driver);
  await t.savePayout(tx, "Reversed");
  assertNotEquals(await t.hashes.hashDriverWeekFacts(ORG, t.week, t.driver), hash, "Close sees the reversal");
  await t.drain();
  assertEquals(await t.paid(), before);
});

test("vehicle week: a fill changed during the calculation is counted", async (t) => {
  await t.drain();
  const fill = t.must(
    await t.sb.from("fleet_fuel_entries").select("id, vehicle_id, amount, date").eq("organization_id", ORG)
      .not("vehicle_id", "is", null).gt("amount", 0).gte("date", t.week).order("date", { ascending: false }).limit(1),
  ) as Row[];
  assert(fill[0], "the test copy has a fill this week");
  const vehicle = String(fill[0].vehicle_id);
  const setAmount = async (amount: number) => {
    t.must(await t.sb.from("fleet_fuel_entries").update({ amount }).eq("id", String(fill[0].id)));
  };
  await t.enqueue("vehicle_week", t.week, null, vehicle);
  try {
    const n = await t.race("fuel_vehicle_week_shadow", `"${vehicle}"`, () => setAmount(Number(fill[0].amount) + 77));
    assert(n >= 2, "worked out again after the change");
    const saved = t.must(await t.recon.from("fuel_vehicle_week_shadow").select("inputs_hash")
      .eq("organization_id", ORG).eq("week_key", t.week).eq("vehicle_id", vehicle).single()) as Row;
    assertEquals(saved.inputs_hash, await t.hashes.hashVehicleWeekFacts(ORG, t.week, vehicle));
  } finally {
    await setAmount(Number(fill[0].amount));
    await t.drain();
  }
});

test("courier week: a delivery added during the calculation is counted", async (t) => {
  await t.drain();
  const trip = id();
  await t.enqueue("courier_week", t.week, t.driver, null);
  try {
    await t.race("courier_week_result", t.driver, async () => {
      t.must(await t.sb.from("fleet_trips").insert({
        id: trip, legacy_kv_id: trip, organization_id: ORG, driver_id: t.driver, date: t.week, amount: 500,
        status: "Completed", platform: "Roam", service_line: "rush_delivery",
      }));
    });
    const saved = t.must(await t.recon.from("courier_week_result").select("inputs_hash")
      .eq("organization_id", ORG).eq("week_key", t.week).eq("courier_id", t.driver).single()) as Row;
    assertEquals(saved.inputs_hash, await t.hashes.hashDriverWeekFacts(ORG, t.week, t.driver));
    assertEquals((await t.unit("courier_week", t.week, t.driver, null)).status, "fresh");
  } finally {
    t.must(await t.sb.from("fleet_trips").delete().eq("id", trip));
    await t.drain();
    t.must(await t.recon.from("courier_week_result").delete().eq("organization_id", ORG).eq("courier_id", t.driver));
    t.must(await t.recon.from("projection_state").delete().eq("organization_id", ORG).eq("unit_kind", "courier_week"));
  }
});

test("a quiet week is worked out once: the calculator never queues itself again", async (t) => {
  await t.drain();
  await t.enqueue("driver_week", t.week, t.driver, null);
  assertEquals(await t.race("driver_week_shadow", "", null), 1);
});
