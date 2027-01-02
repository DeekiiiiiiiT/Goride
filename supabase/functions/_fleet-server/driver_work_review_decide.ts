/**
 * Driver offline P1.2+ — Fleet's choices on held driver work that has no other review place
 * (plan 4.4 / 4.11 / 8.4): hand-overs and kit checks now, saved trips later.
 *
 * Same shape as the held cash toll: check the action is allowed for the reason, "Don't add" needs a
 * reason, a repeated tap with the same key returns the first answer, nothing is deleted. Posting is
 * done by the work type's own `post` (the captured car, never the driver's current car).
 */
import {
  actionsAllowedFor,
  type ReviewAction,
  type ResolveResult,
  type WorkReviewRow,
  type WorkReviewStore,
  type WorkType,
} from "./driver_work_review.ts";
import { innerRecord, keptSummary, putInKeptWork } from "./plan_held.ts";

type Rec = Record<string, unknown>;

export const FLEET_REVIEW_WORK_TYPES: WorkType[] = ["handover", "kit_check", "manual_trip", "report_update",
  "fuel_fill", "split_fill", "toll_receipt", "service_paper", "maintenance_request", "inspection", "car_kit", "question"];

/** Kept because the feature was off or paused: the phone's own request goes in again (plan_held.ts). */
export const KEPT_WORK_TYPES: WorkType[] = FLEET_REVIEW_WORK_TYPES.slice(4);
/** A trip or a handover is kept in two ways: as its own record, or (the whole company is look only) as the phone's request. */
const isRequest = (row: WorkReviewRow): boolean => Boolean(row.feature_key) || KEPT_WORK_TYPES.includes(row.work_type);

export type PostHeldWork = (
  row: WorkReviewRow,
  action: ReviewAction,
) => Promise<{ ok: true; recordType: string; recordId: string | null } | { ok: false; status: number; code: string; error?: string }>;

export interface DecideWorkDeps {
  store: WorkReviewStore;
  post: Partial<Record<WorkType, PostHeldWork>>;
  /** Sends a kept request again. Given only where staff may add numbers they read off the photo. */
  putIn?: PostHeldWork;
}

export interface DecideWorkInput {
  organizationId: string;
  reviewId: string;
  action: unknown;
  reason: unknown;
  actorUserId: string;
  idempotencyKey: string;
}

export type DecideWorkResult = { status: 200 | 400 | 404 | 409 | 500; body: Rec };

function s(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

export async function decideHeldWork(deps: DecideWorkDeps, input: DecideWorkInput): Promise<DecideWorkResult> {
  const row = await deps.store.get(input.organizationId, input.reviewId);
  if (!row || row.destination !== "driver_work_review" || !FLEET_REVIEW_WORK_TYPES.includes(row.work_type)) {
    return { status: 404, body: { code: "NOT_FOUND" } };
  }
  const action = s(input.action) as ReviewAction;
  const reason = s(input.reason);

  const resolve = (recordType: string | null, recordId: string | null): Promise<ResolveResult> =>
    deps.store.resolve({
      reviewId: row.id,
      organizationId: input.organizationId,
      action,
      reason: reason || null,
      actorUserId: input.actorUserId,
      idempotencyKey: input.idempotencyKey,
      resultRecordType: recordType,
      resultRecordId: recordId,
    });
  const answer = (r: ResolveResult): DecideWorkResult =>
    r.ok
      ? { status: 200, body: { success: true, action: r.action, replay: r.replay, recordType: r.resultRecordType, recordId: r.resultRecordId } }
      : { status: r.code === "NOT_FOUND" ? 404 : 409, body: { code: r.code } };

  if (row.status !== "needs_review") return answer(await resolve(null, null));
  if (!actionsAllowedFor(row).includes(action)) {
    return { status: 400, body: { code: "ACTION_NOT_ALLOWED", allowed: actionsAllowedFor(row) } };
  }
  const negative = action === "dont_add" || action === "keep_closed";
  if (negative && !reason) return { status: 400, body: { code: "REASON_REQUIRED" } };
  const post = isRequest(row) ? deps.putIn ?? ((r) => putInKeptWork(r)) : deps.post[row.work_type];
  if (!negative && !post) return { status: 400, body: { code: "ACTION_NOT_ALLOWED", allowed: ["dont_add"] } };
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
      ? answer(await resolve(null, null))
      : { status: claim.code === "NOT_FOUND" ? 404 : 409, body: { code: claim.code } };
  }
  if (negative || !post) return answer(await resolve(null, null));
  let posted: Awaited<ReturnType<PostHeldWork>>;
  try {
    posted = await post(row, action);
  } catch (e) {
    await deps.store.release(claimInput);
    throw e;
  }
  if (!posted.ok) {
    await deps.store.release(claimInput);
    return { status: posted.status as 400 | 404 | 409 | 500, body: { code: posted.code, ...(posted.error ? { error: posted.error } : {}) } };
  }
  return answer(await resolve(posted.recordType, posted.recordId));
}

/** What the Fleet list shows for one held item (no raw payload dump). */
export function heldWorkSummary(row: WorkReviewRow): Rec {
  const sent = (row.payload_json || {}) as Rec, asked = isRequest(row);
  if (asked && row.work_type !== "manual_trip" && row.work_type !== "handover") return keptSummary(row);
  const p = asked ? innerRecord((sent.body ?? {}) as Rec | unknown[]) : sent;
  if (row.work_type === "handover") {
    const kit = (p.kit ?? null) as Rec | null;
    return {
      odometer: typeof p.odometer === "number" ? p.odometer : null,
      odometerPending: p.odometerPending === true,
      photoUrl: s(p.photoUrl) || null,
      kitAllPresent: kit ? kit.allPresent === true : null,
      kitMissingCount: kit && Array.isArray(kit.missingItemIds) ? kit.missingItemIds.length : 0,
    };
  }
  if (row.work_type === "manual_trip") {
    const amount = Number(p.amount);
    return {
      amount: Number.isFinite(amount) ? amount : null,
      pickup: s(p.pickupLocation) || null,
      dropoff: s(p.dropoffLocation) || null,
      distanceKm: Number.isFinite(Number(p.distance)) ? Number(p.distance) : null,
      startedAt: s(p.capturedAt) || s(p.date) || null,
    };
  }
  if (row.work_type === "report_update") {
    return {
      reportNo: s(p.reportNo) || null,
      updateKind: s(p.kind) || null,
      note: s(p.note) || null,
      photoUrl: Array.isArray(p.photoPaths) && p.photoPaths.length ? String(p.photoPaths[0]) : null,
    };
  }
  if (row.work_type === "kit_check") {
    return {
      allPresent: p.allPresent === true,
      missingItemIds: Array.isArray(p.missingItemIds) ? p.missingItemIds : [],
      note: s(p.note) || null,
    };
  }
  return {};
}
