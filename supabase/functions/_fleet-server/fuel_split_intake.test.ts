import { AiAllowanceError, MONTH_USED_REASON } from "./ai_blocked.ts";
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  bodyWithReadNumbers,
  finishRefusedSplitWithNumbers,
  finishSplitWithNumbers,
  isRefusedSplitRow,
  holdingRowFor,
  intakeFromBody,
  isSplitHoldingRow,
  mayWriteHoldingRow,
  intakeIdOfJob,
  isPendingSplitIntent,
  pendingSplitReply,
  runSplitIntakeJob,
  splitJobId,
  SPLIT_READ_MAX_ATTEMPTS,
  type IntakeFinish,
  type NewIntake,
  type SplitIntakeJobDeps,
  type SplitIntakeRow,
  type SplitIntakeStore,
} from "./fuel_split_intake.ts";
import { fuelSplitHashFields, requestHash } from "./driver_offline_receipts.ts";
import { buildRefusedFillReview } from "./fuel_offline_fill.ts";
import { runFuelPhotoReader, type PhotoReaderDeps } from "./fuel_photo_reader.ts";

type Rec = Record<string, unknown>;
const CAP = "0b3c3f8e-5a8a-4d6f-9f43-6b2a1c0de111";
const USER = "7f1d2c3b-1111-4222-8333-944455556666";

function splitBody(total = 0): Rec {
  return {
    fillGroupId: CAP,
    cashTransaction: {
      id: CAP,
      date: "2026-12-17",
      time: "09:10:00",
      category: "Fuel",
      driverId: "drv-1",
      vehicleId: "car-1",
      receiptUrl: "https://files.test/pump.jpg",
      metadata: {
        captureId: CAP,
        capturedAt: "2026-12-17T14:10:00.000Z",
        fillGroupId: CAP,
        splitRole: "cash",
        splitPumpTotal: total,
        fuelVolume: 0,
        odometerProofUrl: "https://files.test/odo.jpg",
      },
    },
    cardFuelEntry: {
      id: "card-half-1",
      driverId: "drv-1",
      vehicleId: "car-1",
      metadata: { captureId: CAP, fillGroupId: CAP, splitRole: "card", splitPumpTotal: total },
    },
  };
}

function memoryStore(): SplitIntakeStore & { rows: Map<string, SplitIntakeRow>; finishes: IntakeFinish[] } {
  const rows = new Map<string, SplitIntakeRow>();
  const finishes: IntakeFinish[] = [];
  return {
    rows,
    finishes,
    async put(row: NewIntake) {
      if (!rows.has(row.id)) rows.set(row.id, { ...row, status: "waiting_photo_read" });
      return rows.get(row.id)!;
    },
    async get(id) {
      return rows.get(id) ?? null;
    },
    async finish(id, f) {
      finishes.push(f);
      const r = rows.get(id);
      if (!r || (r.status !== "waiting_photo_read" && r.status !== "needs_look")) return r ?? null;
      const next: SplitIntakeRow = {
        ...r,
        status: f.status,
        read_amount: f.readAmount ?? r.read_amount,
        read_liters: f.readLiters ?? r.read_liters,
        read_error: f.readError ?? null,
        created_transaction_id: f.createdTransactionId ?? r.created_transaction_id,
        created_fuel_entry_id: f.createdFuelEntryId ?? r.created_fuel_entry_id,
        review_transaction_id: f.reviewTransactionId ?? r.review_transaction_id,
      };
      rows.set(id, next);
      return next;
    },
  };
}

async function storedIntake(store: ReturnType<typeof memoryStore>, body = splitBody()) {
  const intake = intakeFromBody(body, { userId: USER, organizationId: "org-1", driverIds: ["drv-1"] });
  if ("error" in intake) throw new Error(intake.error);
  return await store.put(intake);
}

/** The fills store (KV `transaction:<id>`), with the same holding-row rule as production. */
function jobDeps(store: SplitIntakeStore, over: Partial<SplitIntakeJobDeps> = {}) {
  const persisted: Rec[] = [];
  const fills = new Map<string, Rec>();
  const deps: SplitIntakeJobDeps = {
    store,
    openPhoto: async () => "data:image/jpeg;base64,AA==",
    readPump: async () => ({ amount: 6000, liters: 30 }),
    persist: async (body) => {
      persisted.push(body);
      const cash = body.cashTransaction as Rec;
      fills.set(String(cash.id), { ...cash, status: "Pending" });
      return { ok: true, data: { cashTransactionId: CAP, cardFuelEntryId: "card-half-1" } };
    },
    getFill: async (id) => fills.get(id) ?? null,
    putHoldingRow: async (rec) => {
      const existing = fills.get(String(rec.id));
      if (!mayWriteHoldingRow(existing)) return;
      if (existing && String(existing.status).toLowerCase() !== "pending") return;
      fills.set(String(rec.id), rec);
    },
    now: () => new Date("2026-12-17T15:00:00.000Z"),
    ...over,
  };
  return { deps, persisted, fills };
}

Deno.test("a phone split with no pump total waits; one with a total does not", () => {
  assert(isPendingSplitIntent(splitBody(0)));
  assert(!isPendingSplitIntent(splitBody(6000)));
  // No capture id = not a phone fill: the old path (and its MISSING_PUMP_TOTAL) is unchanged.
  const office = splitBody(0);
  (office.cashTransaction as Rec).metadata = {};
  assert(!isPendingSplitIntent(office));
});

Deno.test("intake takes the driver and company from the sign-in, never another driver", () => {
  const ok = intakeFromBody(splitBody(), { userId: USER, organizationId: "org-1", driverIds: ["drv-1"] });
  assert(!("error" in ok));
  assertEquals(ok.id, CAP);
  assertEquals(ok.organization_id, "org-1");
  assertEquals(ok.pump_file_url, "https://files.test/pump.jpg");
  assertEquals(ok.odometer_file_url, "https://files.test/odo.jpg");
  assertEquals(ok.captured_at, "2026-12-17T14:10:00.000Z");

  assert("error" in intakeFromBody(splitBody(), { userId: USER, organizationId: "org-1", driverIds: ["someone-else"] }));
  assert("error" in intakeFromBody(splitBody(), { userId: USER, organizationId: null, driverIds: ["drv-1"] }));
  const wrongGroup = { ...splitBody(), fillGroupId: "8c1d2e3f-0000-4000-8000-000000000000" };
  assert("error" in intakeFromBody(wrongGroup, { userId: USER, organizationId: "org-1", driverIds: ["drv-1"] }));
});

Deno.test("a re-sent pending split gets the same stored intake and the same reply", async () => {
  const store = memoryStore();
  const first = await storedIntake(store);
  const again = await storedIntake(store);
  assertEquals(store.rows.size, 1);
  assertEquals(pendingSplitReply(first), pendingSplitReply(again));
  assertEquals((pendingSplitReply(first).data as Rec).intakeStatus, "waiting_photo_read");
  assertEquals(intakeIdOfJob(splitJobId(CAP)), CAP);
  assertEquals(intakeIdOfJob("some-fill-id"), null);
});

Deno.test("read numbers go on both halves, ready for the split save", () => {
  const b = bodyWithReadNumbers(splitBody(), 6000, 30);
  const cm = (b.cashTransaction as Rec).metadata as Rec;
  const km = (b.cardFuelEntry as Rec).metadata as Rec;
  assertEquals(cm.splitPumpTotal, 6000);
  assertEquals(cm.fuelVolume, 30);
  assertEquals(cm.pricePerLiter, 200);
  assertEquals(km.splitPumpTotal, 6000);
  assert(!isPendingSplitIntent(b));
});

Deno.test("reader reads the photo, creates both halves once, and a second run changes nothing", async () => {
  const store = memoryStore();
  await storedIntake(store);
  const { deps, persisted } = jobDeps(store);
  const r = await runSplitIntakeJob(CAP, 1, deps);
  assertEquals(r.outcome, "read");
  assertEquals(persisted.length, 1);
  const row = store.rows.get(CAP)!;
  assertEquals(row.status, "created");
  assertEquals(row.created_transaction_id, CAP);
  assertEquals(row.created_fuel_entry_id, "card-half-1");
  assertEquals(row.read_amount, 6000);

  const again = await runSplitIntakeJob(CAP, 2, deps);
  assertEquals(again.outcome, "gone");
  assertEquals(persisted.length, 1);
});

Deno.test("unreadable numbers retry, then the same row turns Needs a look — never a lone half", async () => {
  const store = memoryStore();
  await storedIntake(store);
  const { deps, persisted, fills } = jobDeps(store, { readPump: async () => ({ amount: 6000, liters: null }) });
  const first = await runSplitIntakeJob(CAP, 1, deps);
  assertEquals(first.outcome, null);
  assertEquals(first.retryAt, "2026-12-17T15:10:00.000Z");
  assertEquals(store.rows.get(CAP)!.status, "waiting_photo_read");
  assertEquals((fills.get(CAP)!.metadata as Rec).photoReadStatus, "waiting");

  const last = await runSplitIntakeJob(CAP, SPLIT_READ_MAX_ATTEMPTS, deps);
  assertEquals(last.outcome, "needs_look");
  assertEquals(persisted.length, 0);
  assertEquals(fills.size, 1);
  const row = fills.get(CAP)!;
  assertEquals((row.metadata as Rec).photoReadStatus, "needs_look");
  assertEquals((row.metadata as Rec).needsLookReason, "Couldn't read the total and litres");
  assertEquals(row.organizationId, "org-1");
  assertEquals(row.amount, 0);
  assertEquals(store.rows.get(CAP)!.status, "needs_look");
  assertEquals(store.rows.get(CAP)!.review_transaction_id, CAP);
  // Needs a look waits for Fleet: a later run changes nothing.
  assertEquals((await runSplitIntakeJob(CAP, SPLIT_READ_MAX_ATTEMPTS + 1, deps)).outcome, "needs_look");
  assertEquals(persisted.length, 0);
});

Deno.test("a photo that can't be opened is retried; a refused save is a Needs a look row with the reason", async () => {
  const store = memoryStore();
  await storedIntake(store);
  const broken = jobDeps(store, { openPhoto: async () => { throw new Error("photo 404"); } });
  const r = await runSplitIntakeJob(CAP, 1, broken.deps);
  assertEquals(r.outcome, null);
  assertEquals(r.error, "photo 404");

  const refused = jobDeps(store, {
    persist: async () => ({ ok: false, status: 409, error: "Conflicting gas card anchor", code: "GAS_CARD_ANCHOR_CONFLICT" }),
  });
  const r2 = await runSplitIntakeJob(CAP, 2, refused.deps);
  assertEquals(r2.outcome, "needs_look");
  // Still Fleet's to finish ("Save numbers" tries the save again).
  assertEquals(store.rows.get(CAP)!.status, "needs_look");
  assertEquals((refused.fills.get(CAP)!.metadata as Rec).refusedCode, "GAS_CARD_ANCHOR_CONFLICT");
});

Deno.test("a server error while saving is tried again, and the fill stays visible", async () => {
  const store = memoryStore();
  await storedIntake(store);
  // The split save removes the cash part it wrote when the card part fails.
  const { deps, fills } = jobDeps(store, {
    persist: async () => {
      fills.delete(CAP);
      return { ok: false, status: 500, error: "kv down" };
    },
  });
  const r = await runSplitIntakeJob(CAP, 1, deps);
  assertEquals(r.outcome, null);
  assertEquals(store.rows.get(CAP)!.status, "waiting_photo_read");
  assert(isSplitHoldingRow(fills.get(CAP)));
});

Deno.test("the waiting fill shows as a J$0 cash part that can't be approved as one cash fill", () => {
  const row = { ...(intakeFromBody(splitBody(), { userId: USER, organizationId: "org-1", driverIds: ["drv-1"] }) as NewIntake), status: "waiting_photo_read" as const };
  const h = holdingRowFor(row, { nowIso: "2026-12-17T15:00:00.000Z" });
  assertEquals(h.id, CAP);
  assertEquals(h.status, "Pending");
  assertEquals(h.amount, 0);
  assertEquals(h.category, "Fuel");
  assertEquals(h.type, "Expense");
  assertEquals(h.driverId, "drv-1");
  assertEquals(h.receiptUrl, "https://files.test/pump.jpg");
  const m = h.metadata as Rec;
  assertEquals([m.captureId, m.fillGroupId, m.splitRole, m.photoReadStatus, m.awaitingCashStatement], [CAP, CAP, "cash", "waiting", true]);
  assert(isSplitHoldingRow(h));
  // Never written over a finished cash part.
  assert(mayWriteHoldingRow(null));
  assert(mayWriteHoldingRow(h));
  assert(!mayWriteHoldingRow({ id: CAP, status: "Pending", metadata: { fillGroupId: CAP, splitRole: "cash" } }));
});

Deno.test("Fleet rejected the waiting fill: the reader stops and makes nothing", async () => {
  const store = memoryStore();
  await storedIntake(store);
  const { deps, persisted, fills } = jobDeps(store);
  const row = store.rows.get(CAP)!;
  fills.set(CAP, { ...holdingRowFor(row, { nowIso: "x" }), status: "Rejected" });
  assertEquals((await runSplitIntakeJob(CAP, 1, deps)).outcome, "gone");
  assertEquals(persisted.length, 0);
  assertEquals(store.rows.get(CAP)!.status, "refused");
  assertEquals(fills.get(CAP)!.status, "Rejected");
});

Deno.test("Fleet's typed numbers make both halves once; a refusal keeps the row with the reason", async () => {
  const store = memoryStore();
  await storedIntake(store);
  const ok = jobDeps(store, { readPump: async () => ({ amount: null, liters: null }) });
  await runSplitIntakeJob(CAP, SPLIT_READ_MAX_ATTEMPTS, ok.deps);
  assertEquals(store.rows.get(CAP)!.status, "needs_look");

  const refused = jobDeps(store, {
    persist: async () => ({ ok: false, status: 409, error: "Duplicate gas card fill detected", code: "SOFT_DUP_CARD" }),
  });
  refused.fills.set(CAP, ok.fills.get(CAP)!);
  const no = await finishSplitWithNumbers(CAP, { total: 6000, liters: 30, byUserId: "boss" }, refused.deps);
  assertEquals(no, { ok: false, status: 409, error: "Duplicate gas card fill detected" });
  assertEquals((refused.fills.get(CAP)!.metadata as Rec).refusedCode, "SOFT_DUP_CARD");
  assertEquals(store.rows.get(CAP)!.status, "needs_look");

  const yes = await finishSplitWithNumbers(CAP, { total: 6000, liters: 30, byUserId: "boss" }, ok.deps);
  assertEquals(yes, { ok: true, cashTransactionId: CAP, cardFuelEntryId: "card-half-1" });
  const sent = ok.persisted.at(-1)!;
  const cm = (sent.cashTransaction as Rec).metadata as Rec;
  assertEquals([cm.splitPumpTotal, cm.fuelVolume, cm.numbersFrom, cm.typedByFleetUser], [6000, 30, "fleet", "boss"]);
  assert(!isSplitHoldingRow(ok.fills.get(CAP)));
  assertEquals(store.rows.get(CAP)!.status, "created");
  // A second Save numbers gives the same halves, nothing new.
  const again = await finishSplitWithNumbers(CAP, { total: 6000, liters: 30, byUserId: "boss" }, ok.deps);
  assertEquals(again, yes);
  assertEquals(ok.persisted.length, 1);
});

Deno.test("the photo reader runs split jobs and leaves them if it can't", async () => {
  const store = memoryStore();
  await storedIntake(store);
  const finished: Array<[string, string | null]> = [];
  const { deps: split } = jobDeps(store);
  const base: PhotoReaderDeps = {
    claim: async () => [{ transaction_id: splitJobId(CAP), organization_id: "org-1", attempts: 1 }],
    finish: async (id, outcome) => {
      finished.push([id, outcome]);
    },
    loadFill: async () => null,
    saveFill: async () => {},
    openPhoto: split.openPhoto,
    readPump: async () => ({ amount: 6000, liters: 30, odometer: null }),
    readOdometer: async () => null,
    now: split.now,
  };
  const without = await runFuelPhotoReader(base);
  assertEquals(without.retry, 1);
  assertEquals(finished[0], [splitJobId(CAP), null]);
  assertEquals(store.rows.get(CAP)!.status, "waiting_photo_read");

  const withSplit = await runFuelPhotoReader({
    ...base,
    splitIntake: { store, persist: split.persist, getFill: split.getFill, putHoldingRow: split.putHoldingRow },
  });
  assertEquals(withSplit.read, 1);
  assertEquals(finished[1], [splitJobId(CAP), "read"]);
  assertEquals(store.rows.get(CAP)!.status, "created");
});

Deno.test("split receipt hash: same fill = same hash; a read total or another car = different", async () => {
  const a = await requestHash("fuel_split", fuelSplitHashFields(splitBody(0)));
  const b = await requestHash("fuel_split", fuelSplitHashFields(splitBody(0)));
  assertEquals(a, b);
  assert(a !== (await requestHash("fuel_split", fuelSplitHashFields(splitBody(6000)))));
  const moved = splitBody(0);
  (moved.cashTransaction as Rec).vehicleId = "car-2";
  assert(a !== (await requestHash("fuel_split", fuelSplitHashFields(moved))));
});

Deno.test("older kept row for a refused phone split: Fleet's numbers make both halves, the row goes Void", async () => {
  const body = splitBody(0);
  const cash = body.cashTransaction as Rec;
  const card = body.cardFuelEntry as Rec;
  const kept = {
    ...buildRefusedFillReview({
      payload: { ...card, ...cash, metadata: { ...(card.metadata as Rec), ...(cash.metadata as Rec) }, splitBody: body },
      kind: "split",
      reason: "Gas Card + Cash isn't switched on for this company",
      code: "MODULE_DISABLED",
      nowIso: "2026-12-17T15:00:00.000Z",
    }),
    organizationId: "org-1",
  };
  assert(isRefusedSplitRow(kept));
  assert(!isRefusedSplitRow({ id: "x", metadata: { refusedKind: "gas_card" } }));

  const rows: Rec[] = [];
  const persisted: Rec[] = [];
  const refused = await finishRefusedSplitWithNumbers(kept, { total: 6000, liters: 30, byUserId: "boss" }, {
    persist: async () => ({ ok: false, status: 409, error: "Duplicate gas card fill detected", code: "SOFT_DUP_CARD" }),
    saveRow: async (r) => { rows.push(r); },
    now: () => new Date("2026-12-17T16:00:00.000Z"),
  });
  assertEquals(refused, { ok: false, status: 409, error: "Duplicate gas card fill detected" });
  assertEquals(rows[0].status, "Pending");
  assertEquals((rows[0].metadata as Rec).refusedCode, "SOFT_DUP_CARD");

  const made = await finishRefusedSplitWithNumbers(kept, { total: 6000, liters: 30, byUserId: "boss" }, {
    persist: async (b) => { persisted.push(b); return { ok: true, data: { cashTransactionId: CAP, cardFuelEntryId: "card-half-1" } }; },
    saveRow: async (r) => { rows.push(r); },
    now: () => new Date("2026-12-17T16:00:00.000Z"),
  });
  assertEquals(made, { ok: true, cashTransactionId: CAP, cardFuelEntryId: "card-half-1" });
  const sent = persisted[0];
  assertEquals(sent.fillGroupId, CAP);
  const cm = (sent.cashTransaction as Rec).metadata as Rec;
  assertEquals([cm.splitPumpTotal, cm.fuelVolume, cm.numbersFrom], [6000, 30, "fleet"]);
  const last = rows.at(-1)!;
  assertEquals(last.id, `refused-fill-${CAP}`);
  assertEquals(last.status, "Void");
  assertEquals((last.metadata as Rec).madeAsSplit, { fillGroupId: CAP, cashTransactionId: CAP, cardFuelEntryId: "card-half-1" });
});

Deno.test("P0.6: Fleet's typed odometer goes on both parts only when the photo gave none", () => {
  const body = splitBody(0);
  const none = {
    ...body,
    cashTransaction: { ...(body.cashTransaction as Rec), odometer: undefined },
    cardFuelEntry: { ...(body.cardFuelEntry as Rec), odometer: undefined },
  };
  const typed = bodyWithReadNumbers(none, 6000, 30, { userId: "boss", nowIso: "2026-12-17T16:00:00.000Z", odometer: 201000 });
  assertEquals((typed.cashTransaction as Rec).odometer, 201000);
  assertEquals((typed.cardFuelEntry as Rec).odometer, 201000);
  assertEquals(((typed.cashTransaction as Rec).metadata as Rec).typedByFleet, ["amount", "liters", "odometer"]);

  const withPhoto = {
    ...body,
    cashTransaction: { ...(body.cashTransaction as Rec), odometer: 200500 },
    cardFuelEntry: { ...(body.cardFuelEntry as Rec), odometer: 200500 },
  };
  const kept = bodyWithReadNumbers(withPhoto, 6000, 30, { userId: "boss", nowIso: "2026-12-17T16:00:00.000Z", odometer: 999999 });
  assertEquals((kept.cashTransaction as Rec).odometer, 200500);
  assertEquals(((kept.cashTransaction as Rec).metadata as Rec).typedByFleet, ["amount", "liters"]);
});

Deno.test("a split fill with a lost decimal point waits for a person, with the likely numbers in the reason", async () => {
  const store = memoryStore();
  await storedIntake(store);
  const { deps, persisted } = jobDeps(store, {
    readPump: async () => ({ amount: 1500, liters: 63.86 }),
    tankCapacity: async () => 36,
  });
  const r = await runSplitIntakeJob(CAP, 1, deps);
  assertEquals(r.outcome, "needs_look");
  assertEquals(persisted.length, 0);
  assert(String(r.error).includes("J$1,500 for 6.386 L"));
});

Deno.test("split: today's share is used -> it waits without a failed try; the month's -> Needs a look", async () => {
  const store = memoryStore();
  await storedIntake(store);
  const day = jobDeps(store, { readPump: async () => { throw new AiAllowanceError("gemini", "allowance_day", "2026-12-18T05:00:00.000Z"); } });
  const r = await runSplitIntakeJob(CAP, 3, day.deps);
  assertEquals([r.outcome, r.postpone, r.retryAt], [null, true, "2026-12-18T05:00:00.000Z"]);
  assertEquals(day.persisted.length, 0);

  const month = jobDeps(store, { readPump: async () => { throw new AiAllowanceError("gemini", "allowance_month", "2027-01-01T05:00:00.000Z"); } });
  assertEquals((await runSplitIntakeJob(CAP, 1, month.deps)).outcome, "needs_look");
  assertEquals((month.fills.get(CAP)!.metadata as Rec).needsLookReason, MONTH_USED_REASON);
});
