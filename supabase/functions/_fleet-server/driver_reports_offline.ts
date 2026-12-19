/**
 * Driver offline P1.4 (docs/driver-offline-plan.md 5.6) — reports saved on the phone.
 *
 * A phone item sends its UUID as the key on every try, the car it was saved for and the time it
 * was saved. New reports are made once with that key; a kit-report update is saved once per key
 * (fleet.driver_report_update_put). An update for a closed report, or for a car that was not the
 * driver's at that time, is held for Fleet in driver_work_review — never applied to another car.
 */
import { driverHadVehicleAt } from "./driver_work_review.ts";
import type { ReviewReason } from "./driver_offline_receipts.ts";

type Rec = Record<string, unknown>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A phone item: a UUID key and the time it was saved. Older callers never match. */
export function isPhoneReport(key: string | null | undefined, body: Rec): boolean {
  return Boolean(key && UUID_RE.test(key) && typeof body.capturedAt === "string" && body.capturedAt.length > 0);
}

export type ReportGate = { kind: "post" } | { kind: "hold"; reason: ReviewReason };

/** New report: the car it was saved for must have been his then (no car named = nothing to check). */
export function gateNewReport(input: {
  vehicleId: string | null;
  vehicle: Rec | null;
  driverIds: string[];
  capturedAt: string;
}): ReportGate {
  if (!input.vehicleId) return { kind: "post" };
  if (!input.vehicle) return { kind: "hold", reason: "VEHICLE_NOT_YOURS_AT_CAPTURE" };
  return driverHadVehicleAt(input.vehicle, input.driverIds, input.capturedAt)
    ? { kind: "post" }
    : { kind: "hold", reason: "VEHICLE_NOT_YOURS_AT_CAPTURE" };
}

/** Kit-report update: a closed (fixed) report stays closed; the report's car must have been his. */
export function gateReportUpdate(input: {
  reportStatus: string;
  vehicle: Rec | null;
  driverIds: string[];
  capturedAt: string;
}): ReportGate {
  if (input.reportStatus === "fixed") return { kind: "hold", reason: "REPORT_CLOSED" };
  if (!input.vehicle || !driverHadVehicleAt(input.vehicle, input.driverIds, input.capturedAt)) {
    return { kind: "hold", reason: "VEHICLE_NOT_YOURS_AT_CAPTURE" };
  }
  return { kind: "post" };
}

/** Postgres unique violation (a second try raced the first one). */
export function isUniqueRace(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown } | null;
  return String(e?.code ?? "") === "23505" || /duplicate key/i.test(String(e?.message ?? ""));
}
