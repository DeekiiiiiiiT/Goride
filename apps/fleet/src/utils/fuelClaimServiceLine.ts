/**
 * Review Queue: which service line a waiting fuel fill belongs to (6 Dec 2026).
 *
 * Same order as the server (resolveFuelEntryServiceLine in
 * supabase/functions/_fleet-server/service_line_attribution.ts):
 *   car with exactly one line → driver with exactly one line → company with one line,
 * then the owner's rule: a fill from the Roam Driver app is Rideshare (Roam Rush logs no fuel).
 * Anything else → null: the office picks the line.
 */
import { isDriverPhoneFill } from '../components/fuel/fuelReviewPhoneStation';

export type ClaimServiceLine = 'rideshare' | 'rush_delivery';
export type ClaimServiceLineFrom = 'car' | 'driver' | 'company' | 'driver_app';

export type ClaimServiceLineResult = {
  line: ClaimServiceLine | null;
  from: ClaimServiceLineFrom | null;
};

type WithLines = { serviceLines?: unknown; service_lines?: unknown };
type VehicleRow = WithLines & { id?: unknown };
type DriverRow = WithLines & { id?: unknown; driverId?: unknown; userId?: unknown; user_id?: unknown };

type TxLike = {
  vehicleId?: string | null;
  driverId?: string | null;
  metadata?: Record<string, unknown> | null;
};

export type ClaimServiceLineContext = {
  vehicles?: VehicleRow[];
  drivers?: DriverRow[];
  orgLines?: unknown;
};

/** Distinct known lines — no "empty means rideshare" guess, same as the server. */
export function exactLines(raw: unknown): ClaimServiceLine[] {
  if (!Array.isArray(raw)) return [];
  const out: ClaimServiceLine[] = [];
  for (const x of raw) {
    if ((x === 'rideshare' || x === 'rush_delivery') && !out.includes(x)) out.push(x);
  }
  return out;
}

function linesOf(row: WithLines | undefined): ClaimServiceLine[] {
  return row ? exactLines(row.serviceLines ?? row.service_lines) : [];
}

export function expectedClaimServiceLine(
  tx: TxLike,
  ctx: ClaimServiceLineContext = {},
): ClaimServiceLineResult {
  const m = (tx.metadata || {}) as Record<string, unknown>;
  const vehicleId = String(tx.vehicleId || m.vehicleId || '');
  const driverId = String(tx.driverId || m.driverId || '');

  if (vehicleId) {
    const v = (ctx.vehicles || []).find((r) => String(r?.id ?? '') === vehicleId);
    const lines = linesOf(v);
    if (lines.length === 1) return { line: lines[0], from: 'car' };
  }

  if (driverId) {
    const d = (ctx.drivers || []).find((r) =>
      [r?.id, r?.driverId, r?.userId, r?.user_id].some((id) => id != null && String(id) === driverId),
    );
    const lines = linesOf(d);
    if (lines.length === 1) return { line: lines[0], from: 'driver' };
  }

  const org = exactLines(ctx.orgLines);
  if (org.length === 1) return { line: org[0], from: 'company' };

  if (isDriverPhoneFill(tx)) return { line: 'rideshare', from: 'driver_app' };

  return { line: null, from: null };
}
