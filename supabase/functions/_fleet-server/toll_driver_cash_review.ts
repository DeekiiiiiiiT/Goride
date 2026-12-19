/**
 * Driver offline P1.1 (docs/driver-offline-plan.md 4.11, 5.2, 8.4) — Fleet decides a held phone
 * cash toll. Toll Reconciliation → "Driver cash tolls needing review".
 *
 * - Add to the open week  (closed week)   → posts with today's time; the captured time stays on the
 *   toll's evidence with a note. The closed week is untouched.
 * - Add to the car he used (car not his)  → posts to the captured car, only if it is this company's.
 * - Add anyway            (tolls were off) → posts this one toll.
 * - Add            (amount not read)        → Fleet types the amount from the receipt photo.
 * - Don't add (any)                         → a reason is required; nothing posted; nothing deleted.
 *
 * A toll that came without an amount (the driver never types one) needs Fleet's amount for any Add.
 *
 * The post uses command id `review:<id>`, so a lost reply or a double tap books one toll.
 */
import { driverCashReceipt } from "../../../packages/toll-core/src/v2/adapters/driverCashReceipt.ts";
import type { DriverCashRow } from "../../../packages/toll-core/src/v2/adapters/types.ts";
import {
  actionsAllowedFor,
  type ResolveResult,
  type ReviewAction,
  type WorkReviewRow,
  type WorkReviewStore,
} from "./driver_work_review.ts";

type Rec = Record<string, unknown>;

export interface DecideTollDeps {
  store: Pick<WorkReviewStore, "get" | "resolve" | "claim" | "release">;
  /** The captured car, only when it belongs to this company. */
  loadVehicle: (vehicleId: string) => Promise<Rec | null>;
  resolvePlaza: (name: string) => Promise<string>;
  sysImport: (
    company: string,
    kind: string,
    rows: DriverCashRow[],
    commandId: string,
    actorJob: string,
  ) => Promise<{ data: unknown; error: unknown }>;
  now: () => Date;
}

export interface DecideTollInput {
  organizationId: string;
  reviewId: string;
  action: unknown;
  reason: unknown;
  actorUserId: string;
  idempotencyKey: string;
  /** J$ minor units Fleet read off the receipt; needed when the toll came without an amount. */
  amountMinor?: unknown;
}

export type DecideTollResult = { status: number; body: Rec };

function s(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

export async function decideHeldCashToll(deps: DecideTollDeps, input: DecideTollInput): Promise<DecideTollResult> {
  const row = await deps.store.get(input.organizationId, input.reviewId);
  if (!row || row.work_type !== "cash_toll") return { status: 404, body: { code: "NOT_FOUND" } };
  const action = s(input.action) as ReviewAction;
  const reason = s(input.reason);

  // A repeated tap with the same key: the store returns the first answer.
  const resolve = (resultId: string | null): Promise<ResolveResult> =>
    deps.store.resolve({
      reviewId: row.id,
      organizationId: input.organizationId,
      action,
      reason: reason || null,
      actorUserId: input.actorUserId,
      idempotencyKey: input.idempotencyKey,
      resultRecordType: resultId ? "toll_charge" : null,
      resultRecordId: resultId,
    });
  const answer = (r: ResolveResult): DecideTollResult =>
    r.ok
      ? { status: 200, body: { success: true, action: r.action, replay: r.replay, chargeId: r.resultRecordId } }
      : { status: r.code === "NOT_FOUND" ? 404 : 409, body: { code: r.code } };

  if (row.status !== "needs_review") {
    // Same key → first answer; a new key on a decided item → conflict.
    return answer(await resolve(null));
  }
  if (!actionsAllowedFor(row).includes(action)) {
    return { status: 400, body: { code: "ACTION_NOT_ALLOWED", allowed: actionsAllowedFor(row) } };
  }
  const negative = action === "dont_add" || action === "keep_closed";
  if (negative && !reason) return { status: 400, body: { code: "REASON_REQUIRED" } };

  const sentAmount = Number(row.payload_json?.amount_minor) || 0;
  const fleetAmount = Number(input.amountMinor);
  const amountFromFleet = sentAmount > 0 ? null : Number.isInteger(fleetAmount) && fleetAmount > 0 ? fleetAmount : null;
  if (!negative && sentAmount <= 0 && amountFromFleet === null) return { status: 400, body: { code: "AMOUNT_REQUIRED" } };

  // One person at a time: claim before anything is posted (a second person gets BEING_DECIDED).
  const claimInput = {
    reviewId: row.id,
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    idempotencyKey: input.idempotencyKey,
  };
  const claim = await deps.store.claim(claimInput);
  if (!claim.ok) {
    return claim.code === "ALREADY_DECIDED"
      ? answer(await resolve(null))
      : { status: claim.code === "NOT_FOUND" ? 404 : 409, body: { code: claim.code } };
  }
  if (negative) return answer(await resolve(null));
  let posted: Awaited<ReturnType<typeof postHeldToll>>;
  try {
    posted = await postHeldToll(deps, row, action, input, amountFromFleet);
  } catch (e) {
    await deps.store.release(claimInput);
    throw e;
  }
  if (!posted.ok) {
    await deps.store.release(claimInput);
    return { status: posted.status, body: { code: posted.code } };
  }
  return answer(await resolve(posted.chargeId));
}

async function postHeldToll(
  deps: DecideTollDeps,
  row: WorkReviewRow,
  action: ReviewAction,
  input: DecideTollInput,
  amountFromFleet: number | null,
): Promise<{ ok: true; chargeId: string | null } | { ok: false; status: number; code: string }> {
  const p = row.payload_json || {};
  const vehicleId = s(row.vehicle_id || p.vehicle_id);
  if (!vehicleId) return { ok: false, status: 409, code: "NO_CAPTURED_CAR" };
  // Never another company's car, never the driver's car now.
  const car = await deps.loadVehicle(vehicleId);
  if (!car) return { ok: false, status: 409, code: "CAR_NOT_IN_COMPANY" };

  const capturedOccurredAt = s(p.occurred_at);
  const openWeek = action === "add_to_open_week";
  const occurredAt = openWeek ? deps.now().toISOString() : capturedOccurredAt;
  const plazaName = s(p.plaza_name);
  const out = driverCashReceipt({
    submissionId: s(row.client_item_id),
    receiptNumber: s(p.receipt_number) || undefined,
    receiptUrl: s(p.receipt_url),
    occurredAt,
    amountMinor: amountFromFleet ?? (Number(p.amount_minor) || 0),
    plazaId: await deps.resolvePlaza(plazaName),
    vehicleId,
    driverId: row.driver_id,
    plaza: plazaName || undefined,
    lane: s(p.lane) || undefined,
    collector: s(p.collector) || undefined,
    vehicleClass: s(p.vehicle_class) || undefined,
    evidenceExtra: {
      heldReviewId: row.id,
      fleetDecision: action,
      decidedBy: input.actorUserId,
      ...(amountFromFleet !== null ? { amountReadBy: "fleet" } : {}),
      ...(openWeek ? { capturedOccurredAt, note: `Added to the open week; the toll was on ${capturedOccurredAt}.` } : {}),
    },
  });
  if (out.problems.length > 0) return { ok: false, status: 400, code: "BAD_REQUEST" };

  const imp = await deps.sysImport(input.organizationId, "driver_cash", out.rows, `review:${row.id}`, "fleet_review");
  if (imp.error) {
    const msg = s((imp.error as Rec)?.message);
    return { ok: false, status: 409, code: msg || "POST_FAILED" };
  }
  const report = Array.isArray((imp.data as Rec | null)?.report) ? ((imp.data as Rec).report as Rec[]) : [];
  return { ok: true, chargeId: report[0]?.id ? s(report[0].id) : null };
}

/** One row of the driver's Tolls list (P1.1). */
export interface DriverCashTollItem {
  id: string;
  occurredAt: string;
  amountMinor: number;
  plaza: string | null;
  receiptUrl: string | null;
  /** logged = posted as usual; added = posted after Fleet's decision; fleet_will_check / not_added = held. */
  state: "logged" | "added" | "fleet_will_check" | "not_added";
  note: string | null;
}

export interface DriverChargeRow {
  id: string;
  occurred_at: string;
  amount_minor: number;
  plaza: string | null;
  source_ref: string | null;
  receipt_url: string | null;
  /** Set when Fleet added a held toll (its review may be outside this period). */
  fleet_decision?: string | null;
}

/**
 * The driver's own cash tolls for the period: posted charges, plus held ones still waiting or not
 * added. A held toll Fleet added shows once, as its charge ("Added").
 */
export function driverCashTollList(charges: DriverChargeRow[], held: WorkReviewRow[]): DriverCashTollItem[] {
  const addedHeldIds = new Set(
    held.filter((h) => h.status === "resolved" && h.result_record_id).map((h) => String(h.result_record_id)),
  );
  const out: DriverCashTollItem[] = charges.map((c) => ({
    id: String(c.id),
    occurredAt: String(c.occurred_at),
    amountMinor: Number(c.amount_minor) || 0,
    plaza: c.plaza || null,
    receiptUrl: c.receipt_url || null,
    state: addedHeldIds.has(String(c.id)) || c.fleet_decision ? "added" : "logged",
    note: null,
  }));
  for (const h of held) {
    if (h.status === "resolved" && h.result_record_id) continue;
    const p = h.payload_json || {};
    const notAdded = h.status === "resolved";
    const reason = (h.resolution_reason || "").trim();
    out.push({
      id: h.id,
      occurredAt: s(p.occurred_at) || h.captured_at,
      amountMinor: Number(p.amount_minor) || 0,
      plaza: s(p.plaza_name) || null,
      receiptUrl: s(p.receipt_url) || null,
      state: notAdded ? "not_added" : "fleet_will_check",
      note: notAdded ? reason || null : "Sent — your fleet will check it",
    });
  }
  return out.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
}
