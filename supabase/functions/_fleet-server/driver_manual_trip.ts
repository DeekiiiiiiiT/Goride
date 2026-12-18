/**
 * Driver offline P1.3 (docs/driver-offline-plan.md 5.5, 4.5, 4.9) — a manual trip saved on the phone.
 *
 * The phone makes the trip id at Start (a UUID) and sends the same UUID as `Idempotency-Key` on
 * every try, plus `capturedAt` (trip start) and the car it was started with. The server books it
 * once; a re-send of a stored trip is the same trip. A trip for a car that was not the driver's at
 * that time, or for a closed pay week, is held for Fleet (never refused, never moved to his
 * current car).
 */
import { driverHadVehicleAt } from "./driver_work_review.ts";
import type { ReviewReason } from "./driver_offline_receipts.ts";

type Rec = Record<string, unknown>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** One trip, its id is the item key, and it says when it started. Old callers never match. */
export function isPhoneTrip(trips: unknown, key: string | null | ""): trips is [Rec] {
  if (!key || !UUID_RE.test(key)) return false;
  if (!Array.isArray(trips) || trips.length !== 1) return false;
  const t = trips[0] as Rec | null;
  if (!t || typeof t !== "object") return false;
  return String(t.id ?? "").toLowerCase() === key && typeof t.capturedAt === "string" && t.capturedAt.length > 0;
}

export type PhoneTripGate = { kind: "post" } | { kind: "hold"; reason: ReviewReason };

/**
 * The car check at the trip's start time. No car on the trip = nothing to check (the existing
 * vehicle rules still apply later).
 */
export function gatePhoneTripCar(input: {
  vehicleId: string | null;
  vehicle: Rec | null;
  driverIds: string[];
  capturedAt: string;
}): PhoneTripGate {
  if (!input.vehicleId) return { kind: "post" };
  if (!input.vehicle) return { kind: "hold", reason: "VEHICLE_NOT_YOURS_AT_CAPTURE" };
  return driverHadVehicleAt(input.vehicle, input.driverIds, input.capturedAt)
    ? { kind: "post" }
    : { kind: "hold", reason: "VEHICLE_NOT_YOURS_AT_CAPTURE" };
}

/**
 * Fleet "Add to the open week": the trip is booked now (this week), its real start is kept on the
 * record so nothing about the ride itself is changed.
 */
export function tripForOpenWeek(trip: Rec, nowIso: string): Rec {
  return {
    ...trip,
    capturedDate: trip.capturedDate ?? trip.date,
    date: nowIso,
    requestTime: nowIso,
    bookedIntoOpenWeek: true,
  };
}
