/**
 * Driver offline P1.2 — a kit check sent from the phone (plan 5.4 / 8.3).
 *
 * The phone sends the check with its item key, the captured car and the captured time. The server
 * saves one `fleet.driver_kit_checks` row (+ "last checked" + one kit report per missing item) in
 * one database step. A car that was not the driver's at the captured time is held for Fleet
 * ("Driver work needing review" → Kit checks), never refused and never put on another car.
 */
import { acceptedForReviewBody, type ReviewReason } from "./driver_offline_receipts.ts";
import { driverHadVehicleAt } from "./driver_work_review.ts";

type Rec = Record<string, unknown>;

export interface KitCheckBody {
  vehicleId: string;
  allPresent: boolean;
  missingItemIds: string[];
  note: string | null;
  checkedAt: string;
  handoverId: string | null;
}

export interface KitPutResult {
  ok: boolean;
  replay?: boolean;
  check_id?: string;
  report_ids?: string[];
  code?: string;
}

export interface KitCheckDeps {
  organizationId: string;
  userId: string;
  clientKey: string;
  /** The driver's own ids (sign-in id + fleet driver record ids). */
  driverIds: string[];
  loadVehicle(id: string): Promise<Rec | null>;
  put(input: KitCheckBody & { driverId: string; clientKey: string }): Promise<KitPutResult>;
  hold(input: { driverId: string; vehicleId: string; capturedAt: string; reason: ReviewReason; payload: Rec }): Promise<{ id: string }>;
}

export type KitCheckOutcome =
  | { status: 200; body: Rec }
  | { status: 400 | 404 | 409; body: Rec };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The item key as a uuid: the phone sends a bare uuid; the old app sent `kit-check-<uuid>`. */
export function kitCheckClientKey(raw: string | null | undefined): string | null {
  const s = String(raw ?? "").trim().replace(/^kit-check-/i, "");
  return UUID.test(s) ? s.toLowerCase() : null;
}

export function readKitCheckBody(raw: Rec, nowIso: string): KitCheckBody | { error: string } {
  const vehicleId = String(raw.vehicleId ?? raw.vehicle_id ?? "").trim();
  if (!vehicleId) return { error: "vehicleId required" };
  const allPresent = raw.allPresent === true;
  const missingItemIds = Array.isArray(raw.missingItemIds)
    ? [...new Set(raw.missingItemIds.map((v) => String(v).trim()).filter(Boolean))].slice(0, 50)
    : [];
  const noteRaw = raw.note == null ? "" : String(raw.note).trim();
  const checkedAtRaw = String(raw.checkedAt ?? raw.capturedAt ?? "").trim();
  const checkedAt = checkedAtRaw && Number.isFinite(Date.parse(checkedAtRaw))
    ? new Date(checkedAtRaw).toISOString()
    : nowIso;
  const handoverId = raw.handoverId == null ? null : String(raw.handoverId).trim() || null;
  return { vehicleId, allPresent, missingItemIds, note: noteRaw ? noteRaw.slice(0, 500) : null, checkedAt, handoverId };
}

export async function saveKitCheck(deps: KitCheckDeps, body: KitCheckBody): Promise<KitCheckOutcome> {
  if (!body.allPresent && body.missingItemIds.length === 0) {
    return { status: 400, body: { code: "NEEDS_ITEM", error: "Pick at least one missing or broken item" } };
  }
  const driverId = deps.driverIds[0] ?? deps.userId;
  const vehicle = await deps.loadVehicle(body.vehicleId);
  if (!vehicle) return { status: 404, body: { code: "VEHICLE_NOT_FOUND", error: "Car not found" } };

  if (!driverHadVehicleAt(vehicle, deps.driverIds, body.checkedAt)) {
    const held = await deps.hold({
      driverId,
      vehicleId: body.vehicleId,
      capturedAt: body.checkedAt,
      reason: "VEHICLE_NOT_YOURS_AT_CAPTURE",
      payload: { ...body },
    });
    return { status: 200, body: acceptedForReviewBody({ reviewId: held.id, reason: "VEHICLE_NOT_YOURS_AT_CAPTURE" }) };
  }

  const r = await deps.put({ ...body, driverId, clientKey: deps.clientKey });
  if (!r.ok) {
    if (r.code === "NO_KIT") return { status: 409, body: { code: "NO_KIT", error: "This car has no kit list" } };
    if (r.code === "NOT_ON_KIT") return { status: 400, body: { code: "NOT_ON_KIT", error: "An item is not on this car's kit" } };
    return { status: 400, body: { code: r.code ?? "BAD_REQUEST", error: "Kit check not saved" } };
  }
  return {
    status: 200,
    body: {
      ok: true,
      replay: r.replay === true,
      checkId: r.check_id,
      reportIds: r.report_ids ?? [],
      vehicleId: body.vehicleId,
    },
  };
}
