/**
 * Review Queue: what the driver's phone already recorded for a fuel fill.
 *
 * The driver app saves "Where did you fuel?" from GPS as metadata.driverClaim
 * (+ nearbyStationChip). On Approve the server links that station
 * (fuel_driver_claim_station.ts), so the office must not be asked to pick one.
 */

type TxLike = {
  category?: string | null;
  description?: string | null;
  metadata?: Record<string, unknown> | null;
};

export type PhoneStation = { name: string; stationId: string | null };

function text(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

/** The station the phone recorded at the pump, or null when the phone sent none. */
export function phoneStationOf(tx: TxLike): PhoneStation | null {
  const m = (tx.metadata || {}) as Record<string, unknown>;
  const claim = (m.driverClaim && typeof m.driverClaim === 'object' ? m.driverClaim : null) as
    | Record<string, unknown>
    | null;
  if (claim && claim.leftStation !== true) {
    const name = text(claim.stationName);
    if (name) return { name, stationId: text(claim.stationId) || null };
  }
  const chip = text(m.nearbyStationChip);
  if (chip && !(claim && claim.leftStation === true)) return { name: chip, stationId: null };
  return null;
}

/** Drivers can't write a note on a fuel fill — its description is fixed app text. */
export function driverNoteOf(tx: TxLike): string {
  const cat = text(tx.category);
  if (cat === 'Fuel' || cat === 'Fuel Reimbursement') return '';
  const d = text(tx.description);
  if (!d || /^Fuel( Reimbursement)? Expense/.test(d)) return '';
  return d;
}

/** Logged from the driver app — the office rejects it if wrong, never edits or deletes it. */
export function isDriverPhoneFill(tx: TxLike): boolean {
  const m = (tx.metadata || {}) as Record<string, unknown>;
  const src = text(m.source);
  if (src === 'Manual' || src === 'Bulk Manual' || text(m.entrySource) === 'admin-manual') return false;
  return text(m.captureId) !== '' || m.photoFirst === true || text(m.entrySource) === 'driver-portal';
}

/** Words for a fill with no known station: Roam still has to check it, or already found none. */
export function noStationWords(tx: TxLike): string {
  const check = (tx.metadata || {}).stationCheck as { resolution?: unknown } | null | undefined;
  return check?.resolution === 'not_a_station' ? 'Roam found no station here' : 'Roam will check it';
}
