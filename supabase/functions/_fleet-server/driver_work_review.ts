/**
 * Driver offline P1 (docs/driver-offline-plan.md 8.4) — driver work held for Fleet review.
 *
 * A phone item the server can't apply as-is (closed week, car not his at capture, report closed,
 * module off) is held here, never lost and never refused to the driver: the reply is
 * `acceptedForReviewBody(...)` and the phone shows "Sent — your fleet will check it".
 * Fleet decides once per item (Add to the open week / Add to the car he used / Add anyway /
 * Don't add …); nothing is deleted.
 */
import type { ReviewReason } from "./driver_offline_receipts.ts";

type Rec = Record<string, unknown>;

export const WORK_TYPES = ["cash_toll", "manual_trip", "handover", "kit_check", "report_update",
  // Kept because the feature was off or paused (plan_held.ts)
  "fuel_fill", "split_fill", "toll_receipt", "service_paper", "maintenance_request", "inspection", "car_kit", "question"] as const;
export type WorkType = typeof WORK_TYPES[number];

export const REVIEW_DESTINATIONS = ["toll_reconciliation", "driver_work_review", "report_detail"] as const;
export type ReviewDestination = typeof REVIEW_DESTINATIONS[number];

export const REVIEW_ACTIONS = [
  "add_to_open_week",
  "add_to_captured_car",
  "add_anyway",
  "dont_add",
  "reopen_report",
  "keep_closed",
] as const;
export type ReviewAction = typeof REVIEW_ACTIONS[number];

export interface WorkReviewRow {
  id: string;
  organization_id: string | null;
  user_id: string;
  driver_id: string;
  client_item_id: string;
  work_type: WorkType;
  vehicle_id: string | null;
  captured_at: string;
  reason_code: ReviewReason;
  destination: ReviewDestination;
  existing_record_type: string | null;
  existing_record_id: string | null;
  payload_json: Rec;
  status: "needs_review" | "resolved";
  resolution_action: ReviewAction | null;
  resolution_reason: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  result_record_type: string | null;
  result_record_id: string | null;
  created_at: string;
  updated_at: string;
  /** Kept because this feature was off or paused. */
  feature_key?: string | null;
  /** The Monday staff moved it to. */
  later_week?: string | null;
}

export interface HoldInput {
  organizationId: string | null;
  userId: string;
  driverId: string;
  clientItemId: string;
  workType: WorkType;
  vehicleId: string | null;
  capturedAt: string;
  reason: ReviewReason;
  destination: ReviewDestination;
  existingRecordType?: string | null;
  existingRecordId?: string | null;
  payload: Rec;
}

export interface ResolveInput {
  reviewId: string;
  organizationId: string | null;
  action: ReviewAction;
  reason: string | null;
  actorUserId: string;
  idempotencyKey: string;
  resultRecordType?: string | null;
  resultRecordId?: string | null;
}

export type ResolveResult =
  | { ok: true; replay: boolean; action: ReviewAction; resultRecordType: string | null; resultRecordId: string | null }
  | { ok: false; code: "NOT_FOUND" | "ALREADY_DECIDED" | "REASON_REQUIRED" | "BEING_DECIDED" };

/** Claiming a held item before posting: only one Fleet request posts at a time. */
export type ClaimResult = { ok: true } | { ok: false; code: "NOT_FOUND" | "ALREADY_DECIDED" | "BEING_DECIDED" };

export interface ClaimInput {
  reviewId: string;
  organizationId: string | null;
  actorUserId: string;
  idempotencyKey: string;
}

export interface WorkReviewStore {
  /** Holds once; a second hold for the same phone key returns the first row unchanged. */
  hold(input: HoldInput): Promise<WorkReviewRow>;
  get(organizationId: string | null, id: string): Promise<WorkReviewRow | null>;
  list(organizationId: string, filter: { destination?: ReviewDestination; status?: "needs_review" | "resolved"; limit?: number }): Promise<WorkReviewRow[]>;
  /** One driver's own held items of one type, captured in [fromIso, toIso). */
  listForUser(userId: string, workType: WorkType, fromIso: string, toIso: string): Promise<WorkReviewRow[]>;
  resolve(input: ResolveInput): Promise<ResolveResult>;
  /** Take the item before posting; a second person gets BEING_DECIDED. Same key again is ok. */
  claim(input: ClaimInput): Promise<ClaimResult>;
  /** Give the claim back after a failed post (only the claimer's key releases it). */
  release(input: ClaimInput): Promise<void>;
}

/** Which Fleet choices each reason allows (plan 4.11). "Don't add" is always there. */
export function actionsAllowedFor(row: Pick<WorkReviewRow, "reason_code" | "work_type">): ReviewAction[] {
  switch (row.reason_code) {
    case "CLOSED_WEEK":
      return ["add_to_open_week", "dont_add"];
    case "VEHICLE_NOT_YOURS_AT_CAPTURE":
      return ["add_to_captured_car", "dont_add"];
    case "MODULE_DISABLED":
    case "PAUSED":
      return ["add_anyway", "dont_add"];
    case "AMOUNT_NOT_READ":
      // "Add" with the amount Fleet reads off the receipt photo.
      return ["add_anyway", "dont_add"];
    case "REPORT_CLOSED":
      return ["reopen_report", "keep_closed"];
  }
}

export function isReviewAction(v: unknown): v is ReviewAction {
  return typeof v === "string" && (REVIEW_ACTIONS as readonly string[]).includes(v);
}

interface AssignmentEntry {
  driverId?: unknown;
  assignedAt?: unknown;
  unassignedAt?: unknown;
}

/**
 * Was this car the driver's at the captured time? Uses the car's own assignment history; with no
 * history row covering that time, the car's current driver decides. Never "the driver's car now".
 */
export function driverHadVehicleAt(vehicle: Rec | null | undefined, driverIds: string[], atIso: string): boolean {
  if (!vehicle) return false;
  const ids = new Set(driverIds.filter(Boolean).flatMap((id) => [String(id), String(id).toLowerCase()]));
  if (ids.size === 0) return false;
  const at = Date.parse(atIso);
  if (!Number.isFinite(at)) return false;
  const history = Array.isArray(vehicle.driverAssignmentHistory) ? (vehicle.driverAssignmentHistory as AssignmentEntry[]) : [];
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (!h || !h.driverId || !h.assignedAt) continue;
    const start = Date.parse(String(h.assignedAt));
    const end = h.unassignedAt ? Date.parse(String(h.unassignedAt)) : Infinity;
    if (!Number.isFinite(start)) continue;
    if (at >= start && at < end) {
      const d = String(h.driverId);
      return ids.has(d) || ids.has(d.toLowerCase());
    }
  }
  const current = vehicle.currentDriverId != null ? String(vehicle.currentDriverId) : "";
  return !!current && (ids.has(current) || ids.has(current.toLowerCase()));
}

/** Plain words for the driver's list once Fleet has decided (plan 8.4). */
export function driverOutcomeLabel(row: Pick<WorkReviewRow, "status" | "resolution_action" | "resolution_reason">): string {
  if (row.status !== "resolved") return "Sent — your fleet will check it";
  const reason = (row.resolution_reason || "").trim();
  switch (row.resolution_action) {
    case "dont_add":
      return reason ? `Not added — ${reason}` : "Not added";
    case "keep_closed":
      return reason ? `Kept closed — ${reason}` : "Kept closed";
    default:
      return "Added";
  }
}

function str(v: unknown): string {
  return typeof v === "string" ? v : v == null ? "" : String(v);
}

/** The store through the service-role client (public views + hold/resolve functions). */
export function supabaseWorkReviewStore(client: {
  from: (t: string) => any;
  rpc: (fn: string, args: Rec) => any;
}): WorkReviewStore {
  const COLS =
    "id, organization_id, user_id, driver_id, client_item_id, work_type, vehicle_id, captured_at, reason_code, destination, existing_record_type, existing_record_id, payload_json, status, resolution_action, resolution_reason, resolved_by, resolved_at, result_record_type, result_record_id, created_at, updated_at, feature_key, later_week";
  return {
    async hold(input) {
      const { data, error } = await client.rpc("driver_work_review_hold", {
        p_organization_id: input.organizationId,
        p_user_id: input.userId,
        p_driver_id: input.driverId,
        p_client_item_id: input.clientItemId,
        p_work_type: input.workType,
        p_vehicle_id: input.vehicleId,
        p_captured_at: input.capturedAt,
        p_reason_code: input.reason,
        p_destination: input.destination,
        p_existing_record_type: input.existingRecordType ?? null,
        p_existing_record_id: input.existingRecordId ?? null,
        p_payload: input.payload,
      });
      if (error) throw new Error(error.message || "hold failed");
      const row = (Array.isArray(data) ? data[0] : data) as WorkReviewRow | null;
      if (!row) throw new Error("hold returned no row");
      return row;
    },
    async get(organizationId, id) {
      let q = client.from("fleet_driver_work_review").select(COLS).eq("id", id);
      q = organizationId ? q.eq("organization_id", organizationId) : q.is("organization_id", null);
      const { data, error } = await q.maybeSingle();
      if (error) throw new Error(error.message || "read failed");
      return (data as WorkReviewRow | null) ?? null;
    },
    async list(organizationId, filter) {
      let q = client.from("fleet_driver_work_review").select(COLS).eq("organization_id", organizationId);
      if (filter.destination) q = q.eq("destination", filter.destination);
      if (filter.status) q = q.eq("status", filter.status);
      const { data, error } = await q.order("captured_at", { ascending: false }).limit(Math.min(filter.limit ?? 100, 200));
      if (error) throw new Error(error.message || "list failed");
      return (data as WorkReviewRow[]) ?? [];
    },
    async listForUser(userId, workType, fromIso, toIso) {
      const { data, error } = await client
        .from("fleet_driver_work_review")
        .select(COLS)
        .eq("user_id", userId)
        .eq("work_type", workType)
        .gte("captured_at", fromIso)
        .lt("captured_at", toIso)
        .order("captured_at", { ascending: false })
        .limit(100);
      if (error) throw new Error(error.message || "list failed");
      return (data as WorkReviewRow[]) ?? [];
    },
    async resolve(input) {
      const { data, error } = await client.rpc("driver_work_review_resolve", {
        p_review_id: input.reviewId,
        p_organization_id: input.organizationId,
        p_action: input.action,
        p_reason: input.reason,
        p_actor_user_id: input.actorUserId,
        p_idempotency_key: input.idempotencyKey,
        p_result_record_type: input.resultRecordType ?? null,
        p_result_record_id: input.resultRecordId ?? null,
      });
      if (error) throw new Error(error.message || "resolve failed");
      const r = (data || {}) as Rec;
      if (r.ok === true) {
        return {
          ok: true,
          replay: r.replay === true,
          action: str(r.action) as ReviewAction,
          resultRecordType: r.result_record_type ? str(r.result_record_type) : null,
          resultRecordId: r.result_record_id ? str(r.result_record_id) : null,
        };
      }
      const code = str(r.code);
      return {
        ok: false,
        code: code === "ALREADY_DECIDED" || code === "REASON_REQUIRED" || code === "BEING_DECIDED" ? code : "NOT_FOUND",
      };
    },
    async claim(input) {
      const { data, error } = await client.rpc("driver_work_review_claim", {
        p_review_id: input.reviewId,
        p_organization_id: input.organizationId,
        p_actor_user_id: input.actorUserId,
        p_idempotency_key: input.idempotencyKey,
      });
      if (error) throw new Error(error.message || "claim failed");
      const r = (data || {}) as Rec;
      if (r.ok === true) return { ok: true };
      const code = str(r.code);
      return { ok: false, code: code === "ALREADY_DECIDED" || code === "BEING_DECIDED" ? code : "NOT_FOUND" };
    },
    async release(input) {
      const { error } = await client.rpc("driver_work_review_release", {
        p_review_id: input.reviewId,
        p_organization_id: input.organizationId,
        p_idempotency_key: input.idempotencyKey,
      });
      if (error) console.error("[driver-work-review] release failed:", error.message);
    },
  };
}
