/**
 * Driver offline P1.2 — Fleet → Drivers → "Driver work needing review" (plan 4.4 / 4.11 / 8.4).
 *
 * GET  /driver-work-review?status=needs_review|resolved   list held hand-overs / kit checks / trips
 * POST /driver-work-review/:id/actions                     one Fleet decision (Idempotency-Key per action)
 */
import { Hono } from "npm:hono@4.3.11";
import { requireAuth, requirePermission, type RbacUser } from "./rbac_middleware.ts";
import { getOrgId } from "./org_scope.ts";
import * as kv from "./kv_store.tsx";
import { recordBelongsToOrg } from "../_shared/orgRecordScope.ts";
import { readIdempotencyKey } from "./driver_offline_receipts.ts";
import { actionsAllowedFor, supabaseWorkReviewStore, type WorkReviewRow } from "./driver_work_review.ts";
import { decideHeldWork, heldWorkSummary, KEPT_WORK_TYPES, type PostHeldWork } from "./driver_work_review_decide.ts";
import { readHandoverKit } from "./driver_handover.ts";
import { putInKeptWork, typedNumbers } from "./plan_held.ts";
import { featureName } from "./plan_gate.ts";
import type { FeatureKey } from "./plan_addresses.ts";
import { requireInternalSecret } from "../_shared/requireInternalSecret.ts";
import { expandDriverIdVariants } from "./driver_vehicle_assignment.ts";
import { stampOrgFields } from "./fleet_org_stamp.ts";

const PREFIX = "/make-server-37f42386/driver-work-review";
const app = new Hono();
const KEPT_POSTS = Object.fromEntries(KEPT_WORK_TYPES.map((t) => [t, ((row) => putInKeptWork(row)) as PostHeldWork]));

/** The database calls this every 10 minutes while work held by a pause is waiting and the pause is over. */
app.post(`${PREFIX}/run`, async (c) => {
  const no = requireInternalSecret(c.req.raw, { envKeys: ["FLEET_CRON_SECRET"], headerNames: ["X-Fleet-Cron-Secret"] });
  if (no) return no;
  const { getServiceClient } = await import("./service_client.ts");
  const svc = getServiceClient();
  const { data, error } = await svc.rpc("svc_plan_released_work", { p_limit: 20 });
  if (error) throw new Error(error.message);
  const store = supabaseWorkReviewStore(svc);
  const out = { added: 0, left: 0 };
  for (const w of (data ?? []) as { id: string; organization_id: string }[]) {
    // One that fails stays waiting, and never stops the next one.
    try {
      const r = await decideHeldWork({ store, post: KEPT_POSTS }, { organizationId: w.organization_id, reviewId: w.id, action: "add_anyway", reason: null, actorUserId: "00000000-0000-0000-0000-000000000000", idempotencyKey: w.id });
      r.status === 200 ? out.added++ : out.left++;
    } catch (e) {
      out.left++;
      console.error(`[plan] kept work ${w.id} was not added:`, e);
    }
  }
  return c.json(out);
});

app.use(`${PREFIX}/*`, requireAuth({ strict: true }));
app.use(PREFIX, requireAuth({ strict: true }));

type Rec = Record<string, unknown>;

async function orgVehicle(orgId: string, id: string | null): Promise<Rec | null> {
  if (!id) return null;
  const v = await kv.get(`vehicle:${id}`).catch(() => null);
  return v && typeof v === "object" && recordBelongsToOrg(v as Rec, orgId) ? (v as Rec) : null;
}

app.get(PREFIX, requirePermission("drivers.view"), async (c) => {
  const orgId = getOrgId(c);
  if (!orgId) return c.json({ code: "NO_COMPANY" }, 401);
  const { getServiceClient } = await import("./service_client.ts");
  const status = c.req.query("status") === "resolved" ? "resolved" : "needs_review";
  const rows = await supabaseWorkReviewStore(getServiceClient()).list(orgId, {
    destination: "driver_work_review",
    status,
    limit: 100,
  });
  const names = new Map<string, string>();
  const plates = new Map<string, string>();
  for (const id of new Set(rows.map((r) => r.driver_id))) {
    const d = await kv.get(`driver:${id}`).catch(() => null) as Rec | null;
    if (d && recordBelongsToOrg(d, orgId)) names.set(id, String(d.driverName || d.name || ""));
  }
  for (const id of new Set(rows.map((r) => r.vehicle_id).filter(Boolean) as string[])) {
    const v = await orgVehicle(orgId, id);
    if (v) plates.set(id, String(v.plateNumber || v.licensePlate || ""));
  }
  return c.json({
    items: rows.map((r: WorkReviewRow) => ({
      id: r.id,
      workType: r.work_type,
      feature: r.feature_key ?? null,
      driverId: r.driver_id,
      driverName: names.get(r.driver_id) || null,
      vehicleId: r.vehicle_id,
      vehiclePlate: (r.vehicle_id && plates.get(r.vehicle_id)) || null,
      vehicleInCompany: Boolean(r.vehicle_id && plates.has(r.vehicle_id)),
      capturedAt: r.captured_at,
      laterWeek: r.later_week ?? null,
      reason: r.reason_code,
      allowed: actionsAllowedFor(r),
      status: r.status,
      decision: r.resolution_action,
      decisionReason: r.resolution_reason,
      decidedAt: r.resolved_at,
      summary: heldWorkSummary(r),
    })),
  });
});

app.post(`${PREFIX}/:id/actions`, requirePermission("drivers.edit"), async (c) => {
  const orgId = getOrgId(c);
  if (!orgId) return c.json({ code: "NO_COMPANY" }, 401);
  const key = readIdempotencyKey(c.req.header("Idempotency-Key"));
  if (!key) return c.json({ code: "BAD_IDEMPOTENCY_KEY", error: "Each Fleet decision needs its own key." }, 400);
  const actor = c.get("rbacUser" as never) as RbacUser;
  const body = await c.req.json().catch(() => ({})) as Rec;
  const { getServiceClient } = await import("./service_client.ts");
  const svc = getServiceClient();

  const putKit = async (row: WorkReviewRow, kit: { clientKey: string; allPresent: boolean; missingItemIds: string[]; note: string | null }, handoverId: string | null) => {
    const { data, error } = await svc.rpc("driver_kit_check_put", {
      p_organization_id: orgId,
      p_vehicle_id: row.vehicle_id,
      p_driver_id: row.driver_id,
      p_user_id: row.user_id,
      p_client_key: kit.clientKey,
      p_handover_id: handoverId,
      p_checked_at: row.captured_at,
      p_all_present: kit.allPresent,
      p_missing_item_ids: kit.missingItemIds,
      p_note: kit.note,
    });
    if (error) throw new Error(error.message || "kit check failed");
    return data as { ok: boolean; check_id?: string; code?: string };
  };

  const postHandover: PostHeldWork = async (row, action) => {
    const vehicle = await orgVehicle(orgId, row.vehicle_id);
    if (!vehicle) return { ok: false, status: 409, code: "CAR_NOT_IN_COMPANY" };
    const p = row.payload_json || {};
    const id = String(p.id || row.client_item_id);
    const record: Rec = {
      ...p,
      id,
      vehicleId: row.vehicle_id,
      timestamp: row.captured_at,
      reviewStatus: "pending_review",
      verified: false,
      fleetDecision: action,
      fleetDecidedBy: actor.userId,
      heldReviewId: row.id,
    };
    const kit = readHandoverKit(p);
    if (kit) {
      const r = await putKit(row, kit, id);
      if (r.ok) record.kitCheckId = r.check_id ?? null;
    }
    await kv.set(`checkin:${id}`, stampOrgFields(record, orgId).value);
    if (typeof record.odometer === "number" && record.odometer > 0) {
      try {
        const { projectFromCheckIn } = await import("./odometer_ledger.ts");
        await projectFromCheckIn(record, orgId);
      } catch (e) {
        console.error("[driver-work-review] odometer projection failed:", e);
      }
    }
    // Custody moves only if Fleet had handed this car to this driver; otherwise it is a record only.
    const custody = String(vehicle.custodyStatus || "").toLowerCase();
    const ids = new Set((await expandDriverIdVariants(row.driver_id)).map(String));
    if (custody === "handed_over" && ids.has(String(vehicle.currentDriverId || ""))) {
      const { completeCustodyFromHandoverProof } = await import("./vehicle_custody_routes.ts");
      await completeCustodyFromHandoverProof(String(row.vehicle_id), String(row.driver_id));
    }
    return { ok: true, recordType: "checkin", recordId: id };
  };

  const postKitCheck: PostHeldWork = async (row) => {
    const vehicle = await orgVehicle(orgId, row.vehicle_id);
    if (!vehicle) return { ok: false, status: 409, code: "CAR_NOT_IN_COMPANY" };
    const p = row.payload_json || {};
    const r = await putKit(row, {
      clientKey: row.client_item_id,
      allPresent: p.allPresent === true,
      missingItemIds: Array.isArray(p.missingItemIds) ? p.missingItemIds.map(String) : [],
      note: p.note == null ? null : String(p.note),
    }, p.handoverId == null ? null : String(p.handoverId));
    if (!r.ok) return { ok: false, status: 409, code: r.code || "KIT_NOT_SAVED" };
    return { ok: true, recordType: "kit_check", recordId: r.check_id ?? null };
  };

  /** P1.3: a held manual trip, booked the same way POST /trips books an app trip. */
  const postManualTrip: PostHeldWork = async (row, action) => {
    const p = (row.payload_json || {}) as Rec;
    const id = String(p.id || row.client_item_id);
    if (row.vehicle_id && action === "add_to_captured_car" && !(await orgVehicle(orgId, row.vehicle_id))) {
      return { ok: false, status: 409, code: "CAR_NOT_IN_COMPANY" };
    }
    const { tripForOpenWeek } = await import("./driver_manual_trip.ts");
    const base: Rec = { ...p, id, organizationId: orgId, fleetDecision: action, fleetDecidedBy: actor.userId, heldReviewId: row.id };
    const trip = action === "add_to_open_week" ? tripForOpenWeek(base, new Date().toISOString()) : base;
    trip.updatedAt = new Date().toISOString();
    await kv.set(`trip:${id}`, stampOrgFields(trip, orgId).value);
    try {
      const { replaceCanonicalTripFares } = await import("./canonical_from_ops.ts");
      await replaceCanonicalTripFares([trip], c as never);
    } catch (e) {
      // The review stays open, so answering it again books the same trip once.
      console.error("[driver-work-review] trip money not booked:", e);
      return { ok: false, status: 503, code: "MONEY_NOT_BOOKED" };
    }
    try {
      const { rebuildPeriodsForAnchors } = await import("./driver_financial_periods.ts");
      const { periodKeyFor } = await import("../../../packages/finance-core/src/periodKey.ts");
      const day = String(trip.date ?? "").slice(0, 10);
      const anchor = day ? periodKeyFor(day) : null;
      if (anchor && trip.driverId) await rebuildPeriodsForAnchors(String(trip.driverId), [anchor]);
    } catch (e) {
      console.error("[driver-work-review] pay week rebuild failed:", e);
    }
    try {
      const cache = await import("./cache.ts");
      await cache.invalidateCacheVersion("stats");
      await cache.invalidateCacheVersion("performance");
    } catch {
      /* stats refresh on their own */
    }
    return { ok: true, recordType: "trip", recordId: id };
  };

  /** P1.4: a held kit-report update. Reopen first when Fleet chose to reopen the closed report. */
  const postReportUpdate: PostHeldWork = async (row, action) => {
    const p = (row.payload_json || {}) as Rec;
    const reportId = String(p.reportId || "");
    if (!reportId) return { ok: false, status: 409, code: "REPORT_GONE" };
    if (action === "reopen_report") {
      const { error } = await svc
        .from("fleet_inv_driver_report")
        .update({ status: "sent", fixed_at: null })
        .eq("organization_id", orgId)
        .eq("id", reportId);
      if (error) return { ok: false, status: 500, code: "REOPEN_FAILED" };
    }
    const { data, error } = await svc.rpc("driver_report_update_put", {
      p_organization_id: orgId,
      p_report_id: reportId,
      p_client_key: row.client_item_id,
      p_kind: String(p.kind || "still_missing"),
      p_note: p.note == null ? null : String(p.note),
      p_photo_paths: Array.isArray(p.photoPaths) ? p.photoPaths.map(String) : [],
    });
    if (error) return { ok: false, status: /not found/i.test(error.message) ? 409 : 500, code: /not found/i.test(error.message) ? "REPORT_GONE" : "UPDATE_FAILED" };
    const upd = ((data ?? {}) as { update?: { id?: unknown } }).update;
    return { ok: true, recordType: "kit_report_update", recordId: upd?.id ? String(upd.id) : null };
  };

  const result = await decideHeldWork(
    { store: supabaseWorkReviewStore(svc), post: { handover: postHandover, kit_check: postKitCheck, manual_trip: postManualTrip, report_update: postReportUpdate, ...KEPT_POSTS, fuel_fill: (row) => putInKeptWork(row, fetch, typedNumbers((body as Rec).typed)) } },
    {
      organizationId: orgId,
      reviewId: String(c.req.param("id") || ""),
      action: body.action,
      reason: body.reason,
      actorUserId: actor.userId,
      idempotencyKey: key,
    },
  );
  return c.json(result.body, result.status);
});

export default app;
