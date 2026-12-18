/**
 * Driver offline P1.2 — a Vehicle Handover sent from the phone (plan 5.3).
 *
 * The phone saves the hand-over with no signal and sends it later with its item key (= the
 * check-in id), the captured car, the captured time and the kit result. Rules here:
 *  - the same item sent again returns the first hand-over (nothing promoted twice);
 *  - a photo with no odometer number is accepted ("number to follow"; Fleet types it from the photo);
 *  - the car must have been the driver's at the captured time and be handed over / in custody,
 *    otherwise the hand-over is held for Fleet (Driver work needing review → Hand-overs) and no
 *    custody moves.
 */
import { driverHadVehicleAt } from "./driver_work_review.ts";

type Rec = Record<string, unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A phone hand-over: item key header = the check-in id, plus the captured time. */
export function isPhoneHandover(checkIn: Rec, idempotencyKey: string | null | undefined): boolean {
  const key = String(idempotencyKey ?? "").trim().toLowerCase();
  return UUID.test(key) && String(checkIn.id ?? "").toLowerCase() === key && typeof checkIn.capturedAt === "string";
}

/** True when the odometer number is still to come from the photo. */
export function odometerToFollow(checkIn: Rec): boolean {
  const n = Number(checkIn.odometer);
  return checkIn.odometerPending === true && !(Number.isFinite(n) && n > 0) && String(checkIn.photoUrl ?? "").trim() !== "";
}

/** Fields check the old way, except the odometer may follow from the photo. */
export function handoverMissingFields(checkIn: Rec): boolean {
  if (!checkIn.driverId || !checkIn.weekStart) return true;
  if (odometerToFollow(checkIn)) return false;
  return !checkIn.odometer;
}

export type HandoverGate =
  | { kind: "post" }
  | { kind: "hold"; reason: "VEHICLE_NOT_YOURS_AT_CAPTURE" };

/**
 * For a phone hand-over: post only when the captured car was this driver's at the captured time
 * and Fleet had handed it over (or it is already in custody). Anything else is held, never refused.
 */
export function gatePhoneHandover(input: {
  vehicle: Rec | null;
  driverIds: string[];
  capturedAt: string;
  custodyOk: boolean;
}): HandoverGate {
  if (!input.vehicle || !input.custodyOk) return { kind: "hold", reason: "VEHICLE_NOT_YOURS_AT_CAPTURE" };
  if (!driverHadVehicleAt(input.vehicle, input.driverIds, input.capturedAt)) {
    return { kind: "hold", reason: "VEHICLE_NOT_YOURS_AT_CAPTURE" };
  }
  return { kind: "post" };
}

/** The saved hand-over record: captured time kept, "number to follow" made explicit. */
export function phoneHandoverRecord(checkIn: Rec): Rec {
  const follow = odometerToFollow(checkIn);
  return {
    ...checkIn,
    timestamp: String(checkIn.capturedAt || checkIn.timestamp || new Date().toISOString()),
    ...(follow
      ? { odometer: null, odometerPending: true, method: "photo_pending", reviewStatus: "pending_review", verified: false, isVerified: false }
      : { odometerPending: false }),
    source: checkIn.source || "Vehicle Handover",
  };
}

/** Kit result carried inside a hand-over. */
export interface HandoverKit {
  clientKey: string;
  allPresent: boolean;
  missingItemIds: string[];
  note: string | null;
}

export function readHandoverKit(checkIn: Rec): HandoverKit | null {
  const k = checkIn.kit as Rec | undefined;
  if (!k || typeof k !== "object") return null;
  const clientKey = String(k.clientKey ?? "").trim().toLowerCase();
  if (!UUID.test(clientKey)) return null;
  const missing = Array.isArray(k.missingItemIds) ? [...new Set(k.missingItemIds.map(String).filter(Boolean))] : [];
  const allPresent = k.allPresent === true;
  if (!allPresent && missing.length === 0) return null;
  const note = k.note == null ? "" : String(k.note).trim();
  return { clientKey, allPresent, missingItemIds: allPresent ? [] : missing, note: note ? note.slice(0, 500) : null };
}
