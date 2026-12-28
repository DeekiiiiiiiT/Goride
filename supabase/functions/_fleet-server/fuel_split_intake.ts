/**
 * Driver offline P0.5 — pending Gas Card + Cash intake (docs/driver-offline-plan.md 5.1, 8.2).
 *
 * A split fill saved on the phone without signal has its photos but not the pump total or litres
 * (drivers never type fuel numbers). The phone still sends it: the server stores it here as
 * "waiting for the photo read" and puts job `split:<id>` on the photo reader's queue. The reader
 * reads the pump photo and only then saves the split with the existing split path, which creates
 * the cash and card halves together (idempotent on the fill group id). A retry of the phone send
 * finds the stored intake and never creates a half.
 *
 * While it waits, the fill is shown at once as its cash part: a J$0 "being read" row under the
 * cash part's own id (the "holding row"), so the driver's fuel list and Fleet see it and nobody
 * logs it twice. The split save later writes the real cash part over it (same id). A photo the
 * reader can't read (3 tries) or a split the save refuses turns that row into Needs a look; Fleet
 * types the total and litres there and "Save numbers" makes both halves (finishSplitWithNumbers).
 * The holding row waits for the card statement, so it can never be approved as one cash fill.
 *
 * Pure helpers + small store; the reader step takes its readers and savers as inputs so it is
 * tested without network calls.
 */
import type { AiCaller } from "./ai_allowance.ts";
import { MONTH_USED_REASON, ProviderBlockedError } from "./ai_blocked.ts";
import { decimalPointReason, placeDecimalPoint } from "./fuel_decimal_point.ts";
import { captureIdOf, PHOTO_READ_NEEDS_LOOK, PHOTO_READ_WAITING } from "./fuel_offline_fill.ts";

type Rec = Record<string, unknown>;

export const SPLIT_JOB_PREFIX = "split:";
export const SPLIT_READ_MAX_ATTEMPTS = 3;
const RETRY_MINUTES = [10, 30, 120];

export type IntakeStatus = "waiting_photo_read" | "needs_look" | "created" | "refused";

export interface SplitIntakeRow {
  id: string;
  organization_id: string;
  user_id: string;
  driver_id: string;
  vehicle_id: string | null;
  captured_at: string;
  odometer_file_url: string | null;
  pump_file_url: string | null;
  split_body: Rec;
  status: IntakeStatus;
  read_amount?: number | null;
  read_liters?: number | null;
  read_error?: string | null;
  created_transaction_id?: string | null;
  created_fuel_entry_id?: string | null;
  review_transaction_id?: string | null;
}

export type NewIntake = Omit<SplitIntakeRow, "status">;

export interface IntakeFinish {
  status: IntakeStatus;
  readAmount?: number | null;
  readLiters?: number | null;
  readError?: string | null;
  createdTransactionId?: string | null;
  createdFuelEntryId?: string | null;
  reviewTransactionId?: string | null;
}

export interface SplitIntakeStore {
  /** Stores once; a second put of the same id returns the stored row unchanged. */
  put(row: NewIntake): Promise<SplitIntakeRow>;
  get(id: string): Promise<SplitIntakeRow | null>;
  finish(id: string, f: IntakeFinish): Promise<SplitIntakeRow | null>;
}

function obj(v: unknown): Rec {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {};
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim();
}

function positive(v: unknown): number | undefined {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export function splitJobId(intakeId: string): string {
  return `${SPLIT_JOB_PREFIX}${intakeId}`;
}

export function intakeIdOfJob(jobId: string): string | null {
  return jobId.startsWith(SPLIT_JOB_PREFIX) ? jobId.slice(SPLIT_JOB_PREFIX.length) : null;
}

/** The pump total the phone sent (0 / absent = the phone had no reading). */
export function splitPumpTotalOf(body: Rec): number {
  const cash = obj(body.cashTransaction);
  const card = obj(body.cardFuelEntry);
  return positive(obj(cash.metadata).splitPumpTotal) ?? positive(obj(card.metadata).splitPumpTotal) ?? 0;
}

/**
 * A phone split fill (it has a capture id) sent without the pump total: it waits for the photo
 * reader instead of being refused with MISSING_PUMP_TOTAL.
 */
export function isPendingSplitIntent(body: Rec): boolean {
  const cash = obj(body.cashTransaction);
  return !!captureIdOf(cash) && !(splitPumpTotalOf(body) > 0);
}

/**
 * The intake row for a pending split, or a plain error. The driver and company come from the
 * session (never the body's own claim); the fill group id must be the phone's capture id.
 */
export function intakeFromBody(
  body: Rec,
  who: { userId: string; organizationId: string | null; driverIds?: string[] },
): NewIntake | { error: string } {
  const cash = obj(body.cashTransaction);
  const card = obj(body.cardFuelEntry);
  const captureId = captureIdOf(cash);
  const groupId = str(body.fillGroupId).toLowerCase();
  if (!captureId || groupId !== captureId) return { error: "The fill id does not match its photo id." };
  if (!who.organizationId) return { error: "No company on this sign-in." };
  const driverId = str(card.driverId) || str(cash.driverId) || who.userId;
  const allowed = new Set([who.userId, ...(who.driverIds || [])].filter(Boolean));
  if (!allowed.has(driverId)) return { error: "This fill is for another driver." };
  const cm = obj(cash.metadata);
  const capturedAt = str(cm.capturedAt);
  const when = Date.parse(capturedAt);
  if (!Number.isFinite(when)) return { error: "The fill has no capture time." };
  return {
    id: captureId,
    organization_id: who.organizationId,
    user_id: who.userId,
    driver_id: driverId,
    vehicle_id: str(card.vehicleId) || str(cash.vehicleId) || null,
    captured_at: new Date(when).toISOString(),
    odometer_file_url: str(cm.odometerProofUrl) || str(card.odometerImageUrl) || null,
    pump_file_url: str(cash.receiptUrl) || str(cm.receiptUrl) || null,
    split_body: body,
  };
}

/** The reply to the phone: stored, waiting for the photo read. Same shape on a retry. */
export function pendingSplitReply(row: SplitIntakeRow): Rec {
  return {
    success: true,
    waitingForPhotoRead: true,
    data: {
      fillGroupId: row.id,
      intakeId: row.id,
      intakeStatus: row.status,
      ...(row.created_transaction_id ? { cashTransactionId: row.created_transaction_id } : {}),
      ...(row.created_fuel_entry_id ? { cardFuelEntryId: row.created_fuel_entry_id } : {}),
    },
  };
}

/** The id of the split's cash part: the phone's own, else the intake id (= capture id). */
export function holdingCashId(row: Pick<SplitIntakeRow, "id" | "split_body">): string {
  return str(obj(obj(row.split_body).cashTransaction).id) || row.id;
}

/** Marks the J$0 "being read" row of a waiting split (never a finished cash part). */
export const SPLIT_HOLD_FLAG = "splitWaitingForRead";

export function isSplitHoldingRow(tx: Rec | null | undefined): boolean {
  return obj(tx?.metadata)[SPLIT_HOLD_FLAG] === true;
}

/**
 * The phone's split with the pump numbers: ready for the existing split save. From the photo
 * reader, or typed in Fleet's Review Queue (`typedBy` = the Fleet user).
 */
export function bodyWithReadNumbers(
  body: Rec,
  amount: number,
  liters: number,
  typedBy?: { userId: string; nowIso: string; odometer?: number },
): Rec {
  const cash = obj(body.cashTransaction);
  const card = obj(body.cardFuelEntry);
  // P0.6: Fleet types the odometer only when the photo gave none; a reading already there stays.
  const typedOdo = positive(typedBy?.odometer);
  const odo = positive(cash.odometer) ?? positive(card.odometer) ?? typedOdo;
  const odoTyped = typedOdo != null && odo === typedOdo && positive(cash.odometer) == null && positive(card.odometer) == null;
  const price = Math.round((amount / liters) * 100) / 100;
  const source = typedBy
    ? {
        numbersFrom: "fleet",
        typedByFleet: odoTyped ? ["amount", "liters", "odometer"] : ["amount", "liters"],
        typedByFleetAt: typedBy.nowIso,
        typedByFleetUser: typedBy.userId,
        ...(odoTyped ? { odometerMethod: "manual_override" } : {}),
      }
    : { numbersFrom: "photo", splitNumbersReadByServer: true, photoReadStatus: "read" };
  return {
    ...body,
    cashTransaction: {
      ...cash,
      ...(odo != null ? { odometer: odo } : {}),
      id: str(cash.id) || str(body.fillGroupId),
      metadata: {
        ...obj(cash.metadata),
        splitPumpTotal: amount,
        fuelVolume: liters,
        pricePerLiter: price,
        ...source,
      },
    },
    cardFuelEntry: {
      ...card,
      ...(odo != null ? { odometer: odo } : {}),
      metadata: { ...obj(card.metadata), splitPumpTotal: amount, ...(typedBy ? { numbersFrom: "fleet" } : { splitNumbersReadByServer: true }) },
    },
  };
}

/**
 * The J$0 cash-part row shown while the split waits (driver's fuel list + Fleet "being read"),
 * or, with a reason, as Needs a look in the Review Queue. It waits for the card statement like
 * every split cash part, so approve refuses it; Fleet finishes it with "Save numbers".
 */
export function holdingRowFor(
  row: SplitIntakeRow,
  state: { needsLook?: { reason: string; code: string }; nowIso: string },
): Rec {
  const body = obj(row.split_body);
  const cash = obj(body.cashTransaction);
  const card = obj(body.cardFuelEntry);
  const cm = obj(cash.metadata);
  const odometer = positive(cash.odometer) ?? positive(card.odometer);
  const metadata: Rec = {
    ...cm,
    captureId: row.id,
    fillGroupId: row.id,
    splitRole: "cash",
    paymentSource: "rideshare_cash",
    awaitingCashStatement: true,
    splitIntakeId: row.id,
    [SPLIT_HOLD_FLAG]: true,
    photoReadStatus: state.needsLook ? PHOTO_READ_NEEDS_LOOK : PHOTO_READ_WAITING,
    entrySource: "driver-portal",
  };
  if (state.needsLook) {
    Object.assign(metadata, {
      needsLookReason: state.needsLook.reason,
      needsLookAt: state.nowIso,
      needsLogReview: true,
      logReviewReason: state.needsLook.reason,
      decisionReason: "NEEDS_LOOK",
      refusedCode: state.needsLook.code,
    });
  }
  const out: Rec = {
    id: holdingCashId(row),
    date: str(cash.date) || row.captured_at.slice(0, 10),
    category: "Fuel",
    type: "Expense",
    status: "Pending",
    isReconciled: false,
    amount: 0,
    paymentMethod: "RideShare Cash",
    description: state.needsLook
      ? "Gas Card + Cash fill from the driver's phone — type the total and litres"
      : "Gas Card + Cash fill from the driver's phone — reading the pump photo",
    organizationId: row.organization_id,
    driverId: str(cash.driverId) || str(card.driverId) || row.driver_id,
    vehicleId: str(cash.vehicleId) || str(card.vehicleId) || row.vehicle_id || undefined,
    metadata,
  };
  for (const k of ["time", "driverName", "vehiclePlate", "receiptUrl"] as const) {
    const v = str(cash[k]);
    if (v) out[k] = v;
  }
  if (odometer != null) out.odometer = odometer;
  if (!out.vehicleId) delete out.vehicleId;
  return out;
}

/** What a holding-row writer may do: write it unless a finished cash part already stands there. */
export function mayWriteHoldingRow(existing: Rec | null | undefined): boolean {
  return !existing || isSplitHoldingRow(existing);
}

export interface SplitIntakeJobDeps {
  store: SplitIntakeStore;
  openPhoto: (url: string) => Promise<string>;
  readPump: (dataUrl: string, who: AiCaller) => Promise<{ amount: number | null; liters: number | null }>;
  /** The existing split save, run as the driver who sent it. */
  persist: (
    body: Rec,
    row: SplitIntakeRow,
  ) => Promise<{ ok: true; data: { cashTransactionId: string; cardFuelEntryId: string } } | { ok: false; status: number; error: string; code?: string }>;
  /** The fill stored under this id (the holding row, the finished cash part, or nothing). */
  getFill: (id: string) => Promise<Rec | null>;
  /** Writes the holding row; never over a finished cash part (`mayWriteHoldingRow`). */
  putHoldingRow: (record: Rec) => Promise<void>;
  now: () => Date;
  /** The car's tank in litres, for putting a lost decimal point back. */
  tankCapacity?: (vehicleId: string) => Promise<number | null>;
}

export type SplitJobOutcome = {
  outcome: "read" | "needs_look" | "gone" | null;
  error: string | null;
  retryAt: string | null;
  /** Waiting for the share to start again: not a failed try. */
  postpone?: boolean;
};

/** One reader try for a pending split intake. */
export async function runSplitIntakeJob(
  intakeId: string,
  attempts: number,
  deps: SplitIntakeJobDeps,
): Promise<SplitJobOutcome> {
  const nowIso = deps.now().toISOString();
  const row = await deps.store.get(intakeId);
  if (!row || row.status === "created" || row.status === "refused") return { outcome: "gone", error: null, retryAt: null };
  const cashId = holdingCashId(row);

  // Fleet already decided the waiting fill (rejected it): the reader stops, nothing is made.
  const shown = await deps.getFill(cashId);
  if (shown && isSplitHoldingRow(shown) && str(shown.status).toLowerCase() !== "pending") {
    await deps.store.finish(intakeId, { status: "refused", readError: `Fleet marked it ${str(shown.status) || "decided"}`, reviewTransactionId: cashId });
    return { outcome: "gone", error: null, retryAt: null };
  }
  /** The fill stays visible while it waits (a failed split save removes the cash part it wrote). */
  const keepShown = async () => {
    if (!(await deps.getFill(cashId))) await deps.putHoldingRow(holdingRowFor(row, { nowIso }));
  };
  if (!shown) await deps.putHoldingRow(holdingRowFor(row, { nowIso }));

  const toReview = async (status: "needs_look" | "refused", reason: string, code: string, read?: { amount?: number; liters?: number }) => {
    await deps.putHoldingRow(holdingRowFor(row, { needsLook: { reason, code }, nowIso }));
    await deps.store.finish(intakeId, {
      status: "needs_look",
      readAmount: read?.amount ?? null,
      readLiters: read?.liters ?? null,
      readError: status === "refused" ? `${code}: ${reason}` : reason,
      reviewTransactionId: cashId,
    });
    return { outcome: "needs_look" as const, error: reason, retryAt: null };
  };
  const retryOrGiveUp = async (reason: string, detail: string) => {
    if (attempts >= SPLIT_READ_MAX_ATTEMPTS) return await toReview("needs_look", reason, "PHOTO_NOT_READ");
    await deps.store.finish(intakeId, { status: "waiting_photo_read", readError: reason });
    const minutes = RETRY_MINUTES[Math.min(Math.max(attempts, 1) - 1, RETRY_MINUTES.length - 1)] ?? 30;
    return { outcome: null, error: detail, retryAt: new Date(deps.now().getTime() + minutes * 60_000).toISOString() };
  };

  // Already Needs a look: it waits for Fleet, the reader doesn't try again.
  if (row.status === "needs_look") return { outcome: "needs_look", error: row.read_error ?? null, retryAt: null };
  if (!row.pump_file_url) return await toReview("needs_look", "No pump photo on this fill", "NO_PUMP_PHOTO");

  let amount: number | undefined;
  let liters: number | undefined;
  let pointMoved: string | null = null;
  try {
    const read = await deps.readPump(await deps.openPhoto(row.pump_file_url), { for: "fleet", userId: row.user_id, orgId: row.organization_id });
    const tank = deps.tankCapacity && row.vehicle_id ? await deps.tankCapacity(row.vehicle_id).catch(() => null) : null;
    const placed = placeDecimalPoint(read.amount, read.liters, tank);
    amount = positive(placed.amount);
    liters = positive(placed.liters);
    if (placed.moved) pointMoved = decimalPointReason(read, placed);
  } catch (e) {
    if (e instanceof ProviderBlockedError && e.monthUsed) return await toReview("needs_look", MONTH_USED_REASON, "PHOTO_NOT_READ");
    if (e instanceof ProviderBlockedError && e.retryAt) return { outcome: null, error: e.message, retryAt: e.retryAt, postpone: true };
    return await retryOrGiveUp("Couldn't read the pump photo", e instanceof Error ? e.message : String(e));
  }
  if (!amount || !liters) return await retryOrGiveUp("Couldn't read the total and litres", "numbers missing");
  if (pointMoved) return await toReview("needs_look", pointMoved, "DECIMAL_POINT", { amount, liters });

  let saved: Awaited<ReturnType<SplitIntakeJobDeps["persist"]>>;
  try {
    saved = await deps.persist(bodyWithReadNumbers(row.split_body, amount, liters), row);
  } catch (e) {
    // A half-finished save is repaired by the next try (same ids, the save is idempotent).
    await keepShown();
    return { outcome: null, error: e instanceof Error ? e.message : String(e), retryAt: new Date(deps.now().getTime() + 10 * 60_000).toISOString() };
  }
  if (!saved.ok) {
    if (saved.status >= 500) {
      await keepShown();
      return { outcome: null, error: saved.error, retryAt: new Date(deps.now().getTime() + 10 * 60_000).toISOString() };
    }
    return await toReview("refused", saved.error || "This fill couldn't be saved", String(saved.code || "SPLIT_REFUSED"), { amount, liters });
  }
  await deps.store.finish(intakeId, {
    status: "created",
    readAmount: amount,
    readLiters: liters,
    createdTransactionId: saved.data.cashTransactionId,
    createdFuelEntryId: saved.data.cardFuelEntryId,
  });
  return { outcome: "read", error: null, retryAt: null };
}

/**
 * Fleet's Review Queue "Save numbers" on a waiting split: the typed total and litres make both
 * halves through the same split save (as the driver who sent it). A refusal keeps the row as
 * Needs a look with the reason, so Fleet can reject it with a note.
 */
export async function finishSplitWithNumbers(
  intakeId: string,
  numbers: { total: number; liters: number; byUserId: string; odometer?: number },
  deps: Pick<SplitIntakeJobDeps, "store" | "persist" | "getFill" | "putHoldingRow" | "now">,
): Promise<{ ok: true; cashTransactionId: string; cardFuelEntryId: string } | { ok: false; status: number; error: string }> {
  const nowIso = deps.now().toISOString();
  const row = await deps.store.get(intakeId);
  if (!row) return { ok: false, status: 404, error: "This fill's saved details are missing." };
  if (row.status === "created" && row.created_transaction_id && row.created_fuel_entry_id) {
    return { ok: true, cashTransactionId: row.created_transaction_id, cardFuelEntryId: row.created_fuel_entry_id };
  }
  if (row.status === "refused") return { ok: false, status: 409, error: "This fill was already decided." };
  const body = bodyWithReadNumbers(row.split_body, numbers.total, numbers.liters, { userId: numbers.byUserId, nowIso, odometer: numbers.odometer });
  let saved: Awaited<ReturnType<SplitIntakeJobDeps["persist"]>>;
  try {
    saved = await deps.persist(body, row);
  } catch (e) {
    if (!(await deps.getFill(holdingCashId(row)))) await deps.putHoldingRow(holdingRowFor(row, { nowIso }));
    return { ok: false, status: 503, error: e instanceof Error ? e.message : "Couldn't save — try again." };
  }
  if (!saved.ok) {
    const needsLook = { reason: saved.error || "This fill couldn't be saved", code: String(saved.code || "SPLIT_REFUSED") };
    await deps.putHoldingRow(holdingRowFor(row, saved.status >= 500 ? { nowIso } : { needsLook, nowIso }));
    if (saved.status < 500) {
      await deps.store.finish(intakeId, {
        status: "needs_look",
        readAmount: numbers.total,
        readLiters: numbers.liters,
        readError: `${needsLook.code}: ${needsLook.reason}`,
        reviewTransactionId: holdingCashId(row),
      });
    }
    return { ok: false, status: saved.status >= 500 ? 503 : 409, error: needsLook.reason };
  }
  await deps.store.finish(intakeId, {
    status: "created",
    readAmount: numbers.total,
    readLiters: numbers.liters,
    createdTransactionId: saved.data.cashTransactionId,
    createdFuelEntryId: saved.data.cardFuelEntryId,
  });
  return { ok: true, cashTransactionId: saved.data.cashTransactionId, cardFuelEntryId: saved.data.cardFuelEntryId };
}

/** The intake table through the service-role client (public view + functions). */
export function supabaseSplitIntakeStore(client: {
  from: (t: string) => any;
  rpc: (fn: string, args: Rec) => any;
}): SplitIntakeStore {
  const one = (data: unknown): SplitIntakeRow | null => ((Array.isArray(data) ? data[0] : data) as SplitIntakeRow | null) ?? null;
  return {
    async put(row) {
      const { data, error } = await client.rpc("fuel_split_intake_put", {
        p_id: row.id,
        p_organization_id: row.organization_id,
        p_user_id: row.user_id,
        p_driver_id: row.driver_id,
        p_vehicle_id: row.vehicle_id,
        p_captured_at: row.captured_at,
        p_odometer_file_url: row.odometer_file_url,
        p_pump_file_url: row.pump_file_url,
        p_split_body: row.split_body,
      });
      if (error) throw new Error(error.message || "split intake store failed");
      const stored = one(data);
      if (!stored) throw new Error("split intake store returned nothing");
      return stored;
    },
    async get(id) {
      const { data, error } = await client.from("fleet_fuel_split_intakes").select("*").eq("id", id).maybeSingle();
      if (error) throw new Error(error.message || "split intake read failed");
      return (data as SplitIntakeRow | null) ?? null;
    },
    async finish(id, f) {
      const { data, error } = await client.rpc("fuel_split_intake_finish", {
        p_id: id,
        p_status: f.status,
        p_read_amount: f.readAmount ?? null,
        p_read_liters: f.readLiters ?? null,
        p_read_error: f.readError ?? null,
        p_created_transaction_id: f.createdTransactionId ?? null,
        p_created_fuel_entry_id: f.createdFuelEntryId ?? null,
        p_review_transaction_id: f.reviewTransactionId ?? null,
      });
      if (error) throw new Error(error.message || "split intake update failed");
      return one(data);
    },
  };
}

// ---------------------------------------------------------------------------
// Older path (fuel offline S9): a phone split the split route refused is kept as a
// `refused-fill-<captureId>` Needs a look row holding the whole split it was sent with.
// Fleet finishes it the same way: the typed total and litres make both halves; the kept row is
// then Void (never posted, so no books entry), linked to the fill it became.
// ---------------------------------------------------------------------------

/** The split a refused phone split row was kept with, or null for any other fill. */
export function refusedSplitBodyOf(tx: Rec | null | undefined): Rec | null {
  const m = obj(tx?.metadata);
  if (m.refusedKind !== "split") return null;
  const body = obj(obj(m.refusedPayload).splitBody);
  return Object.keys(obj(body.cashTransaction)).length && Object.keys(obj(body.cardFuelEntry)).length ? body : null;
}

export function isRefusedSplitRow(tx: Rec | null | undefined): boolean {
  return refusedSplitBodyOf(tx) != null;
}

export async function finishRefusedSplitWithNumbers(
  tx: Rec,
  numbers: { total: number; liters: number; byUserId: string; odometer?: number },
  deps: {
    persist: (body: Rec) => Promise<{ ok: true; data: { cashTransactionId: string; cardFuelEntryId: string } } | { ok: false; status: number; error: string; code?: string }>;
    saveRow: (row: Rec) => Promise<void>;
    now: () => Date;
  },
): Promise<{ ok: true; cashTransactionId: string; cardFuelEntryId: string } | { ok: false; status: number; error: string }> {
  const body = refusedSplitBodyOf(tx);
  if (!body) return { ok: false, status: 409, error: "This fill isn't a Gas Card + Cash fill." };
  const nowIso = deps.now().toISOString();
  const groupId = str(body.fillGroupId) || captureIdOf(obj(body.cashTransaction));
  let saved: Awaited<ReturnType<typeof deps.persist>>;
  try {
    saved = await deps.persist(bodyWithReadNumbers({ ...body, fillGroupId: groupId }, numbers.total, numbers.liters, { userId: numbers.byUserId, nowIso, odometer: numbers.odometer }));
  } catch (e) {
    return { ok: false, status: 503, error: e instanceof Error ? e.message : "Couldn't save — try again." };
  }
  const m = obj(tx.metadata);
  if (!saved.ok) {
    if (saved.status < 500) {
      await deps.saveRow({
        ...tx,
        metadata: { ...m, needsLookReason: saved.error, logReviewReason: saved.error, refusedCode: String(saved.code || m.refusedCode || "SPLIT_REFUSED"), needsLookAt: nowIso },
      });
    }
    return { ok: false, status: saved.status >= 500 ? 503 : 409, error: saved.error || "This fill couldn't be saved" };
  }
  await deps.saveRow({
    ...tx,
    status: "Void",
    metadata: {
      ...m,
      voidReason: "Made as a Gas Card + Cash fill",
      madeAsSplit: { fillGroupId: groupId, cashTransactionId: saved.data.cashTransactionId, cardFuelEntryId: saved.data.cardFuelEntryId },
      voidedAt: nowIso,
      voidedByUser: numbers.byUserId,
    },
  });
  return { ok: true, cashTransactionId: saved.data.cashTransactionId, cardFuelEntryId: saved.data.cardFuelEntryId };
}
