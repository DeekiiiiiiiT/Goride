import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { AiAllowanceError, MONTH_USED_REASON } from "./ai_blocked.ts";
import { runFuelPhotoReader, type PhotoReaderDeps } from "./fuel_photo_reader.ts";

// Made-up ids; numbers from a real 5138KT cash fill (J$4,000.00 · 18.70 L).
const CAPTURE = "0b8f6d2a-3c41-4e7a-9a11-5d2c7e9f0a01";

function fill(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    category: "Fuel",
    type: "Expense",
    status: "Pending",
    driverId: "zz-driver-1",
    receiptUrl: `https://example.test/${id}-pump.jpg`,
    metadata: { captureId: CAPTURE, photoReadStatus: "waiting", odometerProofUrl: `https://example.test/${id}-odo.jpg` },
    ...extra,
  };
}

function harness(store: Record<string, Record<string, unknown>>, opts: {
  attempts?: number;
  pump?: (url: string) => { amount: number | null; liters: number | null; odometer: number | null };
  openFails?: boolean;
  odometer?: () => Promise<number | null>;
} = {}) {
  const postponed: Array<[string, string]> = [];
  const readers: unknown[] = [];
  const finished: Array<[string, string | null, string | null]> = [];
  const deps: PhotoReaderDeps = {
    claim: () => Promise.resolve(Object.keys(store).map((id) => ({ transaction_id: id, organization_id: "zz-org", attempts: opts.attempts ?? 1, user_id: "zz-user" }))),
    finish: (id, outcome, _err, retryAt) => {
      finished.push([id, outcome, retryAt]);
      return Promise.resolve();
    },
    postpone: (id, retryAt) => {
      postponed.push([id, retryAt]);
      return Promise.resolve();
    },
    loadFill: (id) => Promise.resolve(store[id] ?? null),
    saveFill: (f) => {
      store[String(f.id)] = f;
      return Promise.resolve();
    },
    openPhoto: (url) => (opts.openFails ? Promise.reject(new Error("404")) : Promise.resolve(`data:image/jpeg;base64,${url}`)),
    readPump: (dataUrl, who) => {
      readers.push(who);
      return Promise.resolve().then(() => (opts.pump ? opts.pump(dataUrl) : { amount: 4000, liters: 18.7, odometer: null }));
    },
    readOdometer: () => (opts.odometer ? opts.odometer() : Promise.resolve(200412)),
    now: () => new Date("2026-11-25T12:20:00Z"),
  };
  return { deps, finished, postponed, readers };
}

Deno.test("reader: readable photos -> fill ready for review, queue marked read", async () => {
  const store: Record<string, Record<string, unknown>> = { a: fill("a") };
  const { deps, finished } = harness(store);
  const run = await runFuelPhotoReader(deps);
  assertEquals(run, { claimed: 1, read: 1, needsLook: 0, retry: 0, waiting: 0, gone: 0, autoApproved: 0 });
  assertEquals(store.a.amount, -4000);
  assertEquals(store.a.odometer, 200412);
  assertEquals((store.a.metadata as Record<string, unknown>).photoReadStatus, "read");
  assertEquals(finished, [["a", "read", null]]);
});

Deno.test("reader: unreadable pump -> Needs a look", async () => {
  const store: Record<string, Record<string, unknown>> = { a: fill("a", { odometer: 200412 }) };
  const { deps, finished } = harness(store, { pump: () => ({ amount: null, liters: null, odometer: null }) });
  const run = await runFuelPhotoReader(deps);
  assertEquals(run.needsLook, 1);
  assertEquals((store.a.metadata as Record<string, unknown>).needsLookReason, "Pump photo not readable — total and litres not read");
  assertEquals(finished, [["a", "needs_look", null]]);
});

Deno.test("reader: photo won't open -> try again later, then Needs a look", async () => {
  const store: Record<string, Record<string, unknown>> = { a: fill("a") };
  const first = harness(store, { openFails: true, attempts: 1 });
  assertEquals((await runFuelPhotoReader(first.deps)).retry, 1);
  assertEquals(first.finished[0][1], null);
  assertEquals(first.finished[0][2], "2026-11-25T12:30:00.000Z");
  assertEquals((store.a.metadata as Record<string, unknown>).photoReadStatus, "waiting");

  const last = harness(store, { openFails: true, attempts: 3 });
  assertEquals((await runFuelPhotoReader(last.deps)).needsLook, 1);
  assertEquals((store.a.metadata as Record<string, unknown>).photoReadStatus, "needs_look");
});

Deno.test("reader: fill already finished or deleted -> left alone", async () => {
  const done = fill("b", { metadata: { captureId: CAPTURE, photoReadStatus: "read" } });
  const store: Record<string, Record<string, unknown>> = { b: done };
  const { deps, finished } = harness(store);
  const run = await runFuelPhotoReader({ ...deps, claim: () => Promise.resolve([
    { transaction_id: "b", organization_id: "zz-org", attempts: 1 },
    { transaction_id: "missing", organization_id: "zz-org", attempts: 1 },
  ]) });
  assertEquals(run.gone, 2);
  assertEquals(store.b, done);
  assertEquals(finished.map((f) => f[1]), ["gone", "gone"]);
});

Deno.test("reader: no pump photo -> Needs a look straight away", async () => {
  const store: Record<string, Record<string, unknown>> = { a: fill("a", { receiptUrl: "" }) };
  const { deps } = harness(store);
  assertEquals((await runFuelPhotoReader(deps)).needsLook, 1);
  assertEquals((store.a.metadata as Record<string, unknown>).needsLookReason, "No pump photo on this fill");
});

// 12 Dec 2026, 5138KT: the pump showed J$3,000 · 14.293 L; the reader gave J$300 (J$20.99 a litre).
Deno.test("reader: price no pump charges -> Needs a look with the reason, never Read clearly", async () => {
  const store: Record<string, Record<string, unknown>> = { a: fill("a", { odometer: 202832 }) };
  const { deps, finished } = harness(store, { pump: () => ({ amount: 300, liters: 14.293, odometer: null }) });
  let autoApproveCalled = false;
  deps.priceCheck = () => Promise.resolve("J$20.99 a litre — this car usually pays J$215.80.");
  deps.autoApprove = () => {
    autoApproveCalled = true;
    return Promise.resolve("approved");
  };
  const run = await runFuelPhotoReader(deps);
  const m = store.a.metadata as Record<string, unknown>;
  assertEquals(run.needsLook, 1);
  assertEquals(run.read, 0);
  assertEquals(m.photoReadStatus, "needs_look");
  assertEquals(m.priceOutOfLine, true);
  assertEquals(m.needsLookReason, "J$20.99 a litre — this car usually pays J$215.80.");
  assertEquals(store.a.amount, -300); // kept, so the owner sees what was read
  assertEquals(autoApproveCalled, false);
  assertEquals(finished, [["a", "needs_look", null]]);
});

Deno.test("reader: normal price -> ready, price check asked once", async () => {
  const store: Record<string, Record<string, unknown>> = { a: fill("a") };
  const { deps } = harness(store);
  let asked = 0;
  deps.priceCheck = () => {
    asked++;
    return Promise.resolve(null);
  };
  const run = await runFuelPhotoReader(deps);
  assertEquals(run.read, 1);
  assertEquals(asked, 1);
  assertEquals((store.a.metadata as Record<string, unknown>).priceOutOfLine, undefined);
});

Deno.test("reader: a lost decimal point goes to a person with the likely numbers in, never approved by itself", async () => {
  const store: Record<string, Record<string, unknown>> = { a: fill("a", { vehicleId: "v1" }) };
  const { deps } = harness(store, { pump: () => ({ amount: 10000, liters: 46.75, odometer: null }) });
  let approved = false;
  const run = await runFuelPhotoReader({
    ...deps,
    tankCapacity: () => Promise.resolve(36),
    autoApprove: () => {
      approved = true;
      return Promise.resolve("approved");
    },
  });
  assertEquals([run.needsLook, run.read, approved], [1, 0, false]);
  assertEquals(store.a.amount, -1000);
  const m = store.a.metadata as Record<string, unknown>;
  assertEquals(m.fuelVolume, 4.675);
  assertEquals(m.photoReadStatus, "needs_look");
  assertEquals(String(m.needsLookReason).includes("J$10,000 for 46.75 L"), true);
  assertEquals(m.decimalPointMoved, { amount: 10000, liters: 46.75 });
});

Deno.test("reader: with the tank size out of reach, a sensible read is saved as read", async () => {
  const store: Record<string, Record<string, unknown>> = { a: fill("a", { vehicleId: "v1" }) };
  const { deps } = harness(store);
  await runFuelPhotoReader({ ...deps, tankCapacity: () => Promise.reject(new Error("down")) });
  assertEquals(store.a.amount, -4000);
  assertEquals((store.a.metadata as Record<string, unknown>).decimalPointMoved, undefined);
});

Deno.test("reader: a total someone typed is never moved", async () => {
  const store: Record<string, Record<string, unknown>> = { a: fill("a", { vehicleId: "v1", amount: -10000 }) };
  const { deps } = harness(store, { pump: () => ({ amount: 10000, liters: 46.75, odometer: null }) });
  await runFuelPhotoReader({ ...deps, tankCapacity: () => Promise.resolve(36) });
  assertEquals(store.a.amount, -10000);
});

const DAY_USED = () => new AiAllowanceError("gemini", "allowance_day", "2026-11-26T05:00:00.000Z");
const MONTH_USED = () => new AiAllowanceError("gemini", "allowance_month", "2026-12-01T05:00:00.000Z");
const meta = (f: Record<string, unknown>) => f.metadata as Record<string, unknown>;

Deno.test("reader: the reads count for the person who sent the fill and their company", async () => {
  const { deps, readers } = harness({ a: fill("a") });
  await runFuelPhotoReader(deps);
  assertEquals(readers, [{ for: "fleet", userId: "zz-user", orgId: "zz-org" }]);
});

Deno.test("reader: today's share is used -> the fill waits until tomorrow, even on its last try", async () => {
  const store: Record<string, Record<string, unknown>> = { a: fill("a") };
  const { deps, finished, postponed } = harness(store, { attempts: 3, pump: () => { throw DAY_USED(); } });
  assertEquals((await runFuelPhotoReader(deps)).waiting, 1);
  assertEquals(postponed, [["a", "2026-11-26T05:00:00.000Z"]]);
  assertEquals(finished, []);
  assertEquals(meta(store.a).photoReadStatus, "waiting");
});

Deno.test("reader: today's share runs out between the two photos -> the whole fill waits", async () => {
  const store: Record<string, Record<string, unknown>> = { a: fill("a") };
  const { deps, postponed } = harness(store, { odometer: () => Promise.reject(DAY_USED()) });
  assertEquals((await runFuelPhotoReader(deps)).waiting, 1);
  assertEquals(postponed.length, 1);
  assertEquals(meta(store.a).photoReadStatus, "waiting");
});

Deno.test("reader: the month is used -> Needs a look at once, saying why", async () => {
  const store: Record<string, Record<string, unknown>> = { a: fill("a") };
  const { deps, finished, postponed } = harness(store, { pump: () => { throw MONTH_USED(); } });
  assertEquals((await runFuelPhotoReader(deps)).needsLook, 1);
  assertEquals(meta(store.a).photoReadStatus, "needs_look");
  assertEquals(meta(store.a).needsLookReason, MONTH_USED_REASON);
  assertEquals(finished, [["a", "needs_look", null]]);
  assertEquals(postponed, []);
});
