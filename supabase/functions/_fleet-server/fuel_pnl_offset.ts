/**
 * Fuel P&L Offset — reversible, versioned compensating entry for the
 * driver-charged share of fuel fills after Consumption Reconciliation Finalize,
 * so Business Finance Fuel stops counting Personal / driver-share as fleet loss.
 *
 * Canonical ledger is append-only. This mirrors toll_pnl_offset.ts:
 * inflow offset → wash; outflow reinstate → undo. Marker tracks active version.
 *
 * Gated historically by a settings flag; offsets are now always on.
 */

import * as kv from "./kv_store.tsx";
import {
  appendCanonicalLedgerEvents,
  canonicalEventExistsByIdemKey,
  getCanonicalEventByIdemKey,
} from "./ledger_canonical.ts";
import { blendedDriverShareRatio, blendedDriverShareRatioFromReport } from "./fuel_blended_ratio.ts";
import { getServiceClient } from "./service_client.ts";

export { blendedDriverShareRatio, blendedDriverShareRatioFromReport };

const MARKER_PREFIX = "fuel_pnl_offset_marker:";
const LEDGER_EPS = 1e-9;

export type FuelPnlOffsetReason = "driver_share";

export interface FuelPnlOffsetMarker {
  active: boolean;
  version: number;
  reason: FuelPnlOffsetReason;
  offsetIdempotencyKey?: string;
  reinstateIdempotencyKey?: string;
  /** Last offset amount (for reinstate when caller omits amount). */
  amount?: number;
  at?: string;
}

function markerKeyFor(fuelEntryId: string): string {
  return `${MARKER_PREFIX}fuel_entry:${fuelEntryId}`;
}

/**
 * A corrected fill is booked again from scratch: all its ledger rows (fuel_expense, offsets,
 * reinstates) are removed together. Mark its offset inactive so the next week close posts a
 * fresh offset (new version) and never reinstates one that is gone.
 */
export async function clearFuelPnlOffsetMarkerForRebook(fuelEntryId: string): Promise<void> {
  const markerKey = markerKeyFor(fuelEntryId);
  const marker = (await kv.get(markerKey)) as FuelPnlOffsetMarker | null;
  if (!marker || !marker.active) return;
  await kv.set(markerKey, {
    ...marker,
    active: false,
    at: new Date().toISOString(),
  } as FuelPnlOffsetMarker);
}

function originalExpenseKeyFor(fuelEntryId: string): string {
  return `fuel_entry:${fuelEntryId}|fuel_expense`;
}

export interface EmitFuelChargeOffsetParams {
  fuelEntryId: string;
  driverId?: string | null;
  vehicleId?: string | null;
  /** Original fill date (matching principle). */
  date: string;
  /** Positive magnitude of the driver-share portion being offset. */
  amount: number;
  reason?: FuelPnlOffsetReason;
  /**
   * Fill whose fuel_expense row carries this charge. Defaults to fuelEntryId.
   * A driver's own gas-card log has no fuel_expense: the card statement line
   * for the same fill does (see resolveLedgerChargeEntryId).
   */
  chargeFuelEntryId?: string | null;
}

export interface EmitFuelChargeOffsetResult {
  written: boolean;
  idempotencyKey: string;
  version: number;
  skippedNoOriginalCharge?: boolean;
}

function buildOffsetEvent(
  p: EmitFuelChargeOffsetParams,
  version: number,
  amountAbs: number,
  dateOnly: string,
  reason: FuelPnlOffsetReason,
) {
  const idempotencyKey = `fuel_entry:${p.fuelEntryId}|fuel_charge_offset:v${version}`;
  return {
    idempotencyKey,
    date: dateOnly,
    driverId: p.driverId || "unknown",
    eventType: "fuel_charge_offset",
    direction: "inflow" as const,
    netAmount: amountAbs,
    grossAmount: amountAbs,
    currency: "JMD",
    sourceType: "transaction" as const,
    sourceId: p.fuelEntryId,
    vehicleId: p.vehicleId || undefined,
    platform: "Roam",
    description: `Fuel not a fleet loss (${reason})`,
    metadata: {
      category: "Fuel Reconciliation",
      reason,
      offsetsIdempotencyKey: originalExpenseKeyFor(p.chargeFuelEntryId || p.fuelEntryId),
      ...(p.chargeFuelEntryId && p.chargeFuelEntryId !== p.fuelEntryId
        ? { chargeFuelEntryId: p.chargeFuelEntryId }
        : {}),
      version,
    },
  };
}

/**
 * Offset the driver-charged portion of a fuel fill. Idempotent when already active.
 */
export async function emitFuelChargeOffset(
  p: EmitFuelChargeOffsetParams,
  c: unknown,
): Promise<EmitFuelChargeOffsetResult> {
  const amountAbs = Math.abs(Number(p.amount) || 0);
  const dateOnly = (p.date || "").split("T")[0] || new Date().toISOString().split("T")[0];
  const reason: FuelPnlOffsetReason = p.reason || "driver_share";
  const markerKey = markerKeyFor(p.fuelEntryId);
  const marker = (await kv.get(markerKey)) as FuelPnlOffsetMarker | null;

  if (!marker?.active) {
    const hasOriginal = await canonicalEventExistsByIdemKey(
      originalExpenseKeyFor(p.chargeFuelEntryId || p.fuelEntryId),
    );
    if (!hasOriginal) {
      console.warn(
        `[FuelPnlOffset] skipping offset for fuel_entry:${p.fuelEntryId} — no original fuel_expense`,
      );
      return {
        written: false,
        idempotencyKey: originalExpenseKeyFor(p.fuelEntryId),
        version: marker?.version ?? 0,
        skippedNoOriginalCharge: true,
      };
    }
  }

  if (amountAbs <= LEDGER_EPS) {
    return {
      written: false,
      idempotencyKey: originalExpenseKeyFor(p.fuelEntryId),
      version: marker?.version ?? 0,
    };
  }

  if (marker && marker.active) {
    const event = buildOffsetEvent(p, marker.version, amountAbs, dateOnly, reason);
    const result = await appendCanonicalLedgerEvents([event], c as never);
    if (!result?.success || (result.failed || 0) > 0) {
      console.error(`[FuelPnlOffset] re-post of active offset ${event.idempotencyKey} failed:`, result?.details);
      throw new Error(`Failed to re-post fuel charge offset ${event.idempotencyKey}`);
    }
    return { written: false, idempotencyKey: event.idempotencyKey, version: marker.version };
  }

  const version = (marker?.version ?? 0) + 1;
  const event = buildOffsetEvent(p, version, amountAbs, dateOnly, reason);
  const result = await appendCanonicalLedgerEvents([event], c as never);
  if (!result?.success || (result.failed || 0) > 0) {
    console.error(`[FuelPnlOffset] emit offset ${event.idempotencyKey} failed:`, result?.details);
    throw new Error(`Failed to emit fuel charge offset ${event.idempotencyKey}`);
  }

  await kv.set(markerKey, {
    active: true,
    version,
    reason,
    offsetIdempotencyKey: event.idempotencyKey,
    amount: amountAbs,
    at: new Date().toISOString(),
  } as FuelPnlOffsetMarker);

  console.log(
    `[FuelPnlOffset] Emitted offset ${event.idempotencyKey} for fuel_entry:${p.fuelEntryId} (amount ${amountAbs})`,
  );
  return { written: true, idempotencyKey: event.idempotencyKey, version };
}

export interface ReinstateFuelChargeParams {
  fuelEntryId: string;
  driverId?: string | null;
  vehicleId?: string | null;
  date: string;
}

export interface ReinstateFuelChargeResult {
  reinstated: boolean;
  idempotencyKey: string | null;
}

/**
 * Amount to undo = the amount of the offset row being undone. Never the fill
 * amount or a newly computed share: those over-count fuel in every report.
 * Ledger row first (source of truth), then the marker's saved amount.
 */
export async function activeOffsetAmount(marker: FuelPnlOffsetMarker): Promise<number> {
  if (marker.offsetIdempotencyKey) {
    const row = await getCanonicalEventByIdemKey(marker.offsetIdempotencyKey);
    if (row) return Math.abs(Number(row.netAmount) || 0);
  }
  return Math.abs(Number(marker.amount) || 0);
}

/**
 * Undo an active fuel offset (period reset / re-finalize). Safe no-op when inactive.
 */
export async function reinstateFuelCharge(
  p: ReinstateFuelChargeParams,
  c: unknown,
): Promise<ReinstateFuelChargeResult> {
  const markerKey = markerKeyFor(p.fuelEntryId);
  const marker = (await kv.get(markerKey)) as FuelPnlOffsetMarker | null;

  if (!marker || !marker.active) {
    return { reinstated: false, idempotencyKey: null };
  }

  const amountAbs = await activeOffsetAmount(marker);
  const dateOnly = (p.date || "").split("T")[0] || new Date().toISOString().split("T")[0];
  const idempotencyKey = `fuel_entry:${p.fuelEntryId}|fuel_charge_reinstate:v${marker.version}`;

  const event = {
    idempotencyKey,
    date: dateOnly,
    driverId: p.driverId || "unknown",
    eventType: "fuel_charge_offset",
    direction: "outflow" as const,
    netAmount: amountAbs,
    grossAmount: amountAbs,
    currency: "JMD",
    sourceType: "transaction" as const,
    sourceId: p.fuelEntryId,
    vehicleId: p.vehicleId || undefined,
    platform: "Roam",
    description: "Fuel charge reinstated (finalize reset)",
    metadata: {
      category: "Fuel Reconciliation",
      reinstatesOffsetKey: marker.offsetIdempotencyKey,
      version: marker.version,
    },
  };

  if (amountAbs > 1e-9) {
    const result = await appendCanonicalLedgerEvents([event], c as never);
    if (!result?.success || (result.failed || 0) > 0) {
      console.error(`[FuelPnlOffset] reinstate ${idempotencyKey} failed:`, result?.details);
      throw new Error(`Failed to reinstate fuel charge ${idempotencyKey}`);
    }
  }

  await kv.set(markerKey, {
    active: false,
    version: marker.version,
    reason: marker.reason,
    offsetIdempotencyKey: marker.offsetIdempotencyKey,
    reinstateIdempotencyKey: idempotencyKey,
    amount: marker.amount,
    at: new Date().toISOString(),
  } as FuelPnlOffsetMarker);

  console.log(`[FuelPnlOffset] Reinstated fuel_entry:${p.fuelEntryId} v${marker.version} via ${idempotencyKey}`);
  return { reinstated: true, idempotencyKey };
}

/**
 * Fuel P&L offsets are always on — Finalize always syncs driver-share to
 * Business Finance. Kept as a function so call sites stay readable.
 */
export async function isFuelPnlOffsetEnabled(): Promise<boolean> {
  return true;
}

export type FuelReconciliationSettings = {
  /** @deprecated Always true — offsets are automatic. */
  fuelPnlOffsetEnabled: boolean;
};

const SETTINGS_KEY = "fuel_reconciliation_settings";

export async function getFuelReconciliationSettings(): Promise<FuelReconciliationSettings> {
  // KV blob may still hold legacy fuelBrain* keys — ignore them; brain is always on.
  await kv.get(SETTINGS_KEY);
  return {
    fuelPnlOffsetEnabled: true,
  };
}

export async function updateFuelReconciliationSettings(
  _patch: Partial<FuelReconciliationSettings>,
): Promise<FuelReconciliationSettings> {
  const next: FuelReconciliationSettings = {
    fuelPnlOffsetEnabled: true,
  };
  await kv.set(SETTINGS_KEY, next);
  return next;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

type FillRow = {
  id: string;
  type?: string | null;
  driver_id?: string | null;
  vehicle_id?: string | null;
  organization_id?: string | null;
  date: string;
  amount: number;
};

function dayNumber(d: string): number {
  return Date.parse(`${String(d).slice(0, 10)}T00:00:00Z`) / 86_400_000;
}

/** Same car (or driver when no car), same amount, within 3 days, nearest date, not already used. */
export function pickChargeTwin(fill: FillRow, candidates: FillRow[], claimed: Set<string>): string | null {
  const base = dayNumber(fill.date);
  const amt = Math.abs(Number(fill.amount) || 0);
  let best: { id: string; gap: number } | null = null;
  for (const t of candidates) {
    if (!t?.id || t.id === fill.id || claimed.has(t.id)) continue;
    if (Math.abs(Math.abs(Number(t.amount) || 0) - amt) >= 1) continue;
    // Same car when both name one; otherwise same driver.
    const sameCar = fill.vehicle_id && t.vehicle_id
      ? t.vehicle_id === fill.vehicle_id
      : !!fill.driver_id && t.driver_id === fill.driver_id;
    if (!sameCar) continue;
    const gap = Math.abs(dayNumber(t.date) - base);
    if (!(gap <= 3)) continue;
    if (!best || gap < best.gap) best = { id: t.id, gap };
  }
  return best?.id ?? null;
}

/** Test seam for resolveLedgerChargeEntryId's table reads. */
export const fuelPnlOffsetTestHooks = {
  loadFillOverride: undefined as ((id: string) => Promise<FillRow | null>) | undefined,
  loadTwinCandidatesOverride: undefined as ((fill: FillRow) => Promise<FillRow[]>) | undefined,
  loadMarkerOverride: undefined as ((fuelEntryId: string) => Promise<FuelPnlOffsetMarker | null>) | undefined,
};

async function loadFill(id: string): Promise<FillRow | null> {
  if (fuelPnlOffsetTestHooks.loadFillOverride) return fuelPnlOffsetTestHooks.loadFillOverride(id);
  const { data } = await getServiceClient()
    .from("fleet_fuel_entries")
    .select("id, type, driver_id, vehicle_id, organization_id, date, amount")
    .eq("id", id)
    .limit(1);
  return (data?.[0] as FillRow | undefined) ?? null;
}

async function loadTwinCandidates(fill: FillRow): Promise<FillRow[]> {
  if (fuelPnlOffsetTestHooks.loadTwinCandidatesOverride) {
    return fuelPnlOffsetTestHooks.loadTwinCandidatesOverride(fill);
  }
  const base = dayNumber(fill.date) * 86_400_000;
  const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const query = (col: "vehicle_id" | "driver_id", val: string) => {
    let q = getServiceClient()
      .from("fleet_fuel_entries")
      .select("id, type, driver_id, vehicle_id, date, amount")
      .eq("type", "Card_Transaction")
      .gte("date", ymd(base - 3 * 86_400_000))
      .lte("date", ymd(base + 3 * 86_400_000))
      .eq(col, val)
      .limit(50);
    if (fill.organization_id) q = q.eq("organization_id", fill.organization_id);
    return q;
  };
  const rows: FillRow[] = [];
  if (fill.vehicle_id) rows.push(...(((await query("vehicle_id", fill.vehicle_id)).data || []) as FillRow[]));
  // Statement lines sometimes carry no car: fall back to the same driver.
  if (fill.driver_id) {
    for (const r of ((await query("driver_id", fill.driver_id)).data || []) as FillRow[]) {
      if (!rows.some((x) => x.id === r.id)) rows.push(r);
    }
  }
  return rows;
}

/**
 * The fill whose fuel_expense row holds this fill's money — usually the fill itself.
 * A driver's typed-in gas-card log is never charged on its own: the gas-card statement
 * line for the same fill (same car, same amount, ±3 days) is. Null when no charge exists.
 * `claimed` stops two logs sharing one statement line.
 */
export async function resolveLedgerChargeEntryId(
  fuelEntryId: string,
  claimed: Set<string>,
): Promise<string | null> {
  if (await canonicalEventExistsByIdemKey(originalExpenseKeyFor(fuelEntryId))) return fuelEntryId;
  const fill = await loadFill(fuelEntryId);
  if (!fill || fill.type === "Card_Transaction") return null;
  const charged: FillRow[] = [];
  for (const t of await loadTwinCandidates(fill)) {
    if (t.id === fill.id || claimed.has(t.id)) continue;
    // A statement line with its own active offset is already reduced: never offset it twice.
    const twinMarker = fuelPnlOffsetTestHooks.loadMarkerOverride
      ? await fuelPnlOffsetTestHooks.loadMarkerOverride(t.id)
      : (await kv.get(markerKeyFor(t.id))) as FuelPnlOffsetMarker | null;
    if (twinMarker?.active) continue;
    if (await canonicalEventExistsByIdemKey(originalExpenseKeyFor(t.id))) charged.push(t);
  }
  return pickChargeTwin(fill, charged, claimed);
}

/**
 * Driver-share offsets for one finalized driver-week snapshot, from its settledEntries
 * stubs. Runs wherever a week's money is committed: period lock and the heal path.
 */
export async function syncFuelPnlOffsetsForSnapshot(
  report: Record<string, any>,
  c: unknown,
): Promise<{ emitted: number; reinstated: number; skipped: number } | null> {
  const weekKey = String(report?.weekStart || "").split("T")[0];
  const stubs = Array.isArray(report?.metadata?.settledEntries)
    ? (report.metadata.settledEntries as Array<Record<string, unknown>>)
    : [];
  const weekEntries: Array<Record<string, unknown>> = stubs
    .filter((s) => s && s.id)
    .map((s) => ({
      id: String(s.id),
      amount: Number(s.amount) || 0,
      date: String(s.date || weekKey).split("T")[0],
      driverId: s.driverId ? String(s.driverId) : String(report.driverId),
      vehicleId: s.vehicleId ? String(s.vehicleId) : report.vehicleId ? String(report.vehicleId) : undefined,
    }));
  if (weekEntries.length === 0) {
    console.warn(
      `[FuelPnlOffset] offsets skipped for ${report?.driverId}/${weekKey} — no settledEntries stubs (re-finalize to sync)`,
    );
    return null;
  }
  const stats = await syncFuelPnlOffsetsForFinalizedReport(report, weekEntries, c);
  console.log(
    `[FuelPnlOffset] driver=${report?.driverId} week=${weekKey} emitted=${stats.emitted} reinstated=${stats.reinstated} skipped=${stats.skipped}`,
  );
  return stats;
}

/**
 * For each fill in a finalized report week, reinstate any active offset then
 * emit a fresh driver-share offset (amount = entry.amount * blended ratio).
 */
export async function syncFuelPnlOffsetsForFinalizedReport(
  report: {
    driverId?: string;
    vehicleId?: string;
    weekStart?: string;
    weekEnd?: string;
    driverShare?: number;
    totalGasCardCost?: number;
    gasCardSpend?: number;
  },
  entries: Array<Record<string, unknown>>,
  c: unknown,
): Promise<{ emitted: number; reinstated: number; skipped: number }> {
  const ratio = blendedDriverShareRatio(
    Math.abs(Number(report.driverShare) || 0),
    Math.abs(Number(report.totalGasCardCost) || Number(report.gasCardSpend) || 0),
  );
  let emitted = 0;
  let reinstated = 0;
  let skipped = 0;

  const work = entries.filter((e) => String(e.id || "").trim());
  // Which ledger row carries each fill's charge — resolved one by one so a statement
  // line is claimed by at most one driver log.
  // Fills in this week are offset in their own right, so none is anyone's twin.
  const claimed = new Set<string>(work.map((e) => String(e.id).trim()));
  const chargeIdByEntry = new Map<string, string | null>();
  for (const e of work) {
    const id = String(e.id).trim();
    const chargeId = await resolveLedgerChargeEntryId(id, claimed);
    if (chargeId && chargeId !== id) claimed.add(chargeId);
    chargeIdByEntry.set(id, chargeId);
  }
  const CONCURRENCY = 5;
  let next = 0;

  async function worker() {
    while (true) {
      const i = next++;
      if (i >= work.length) return;
      const entry = work[i];
      const fuelEntryId = String(entry.id || "").trim();
      const date = String(entry.date || report.weekStart || "").split("T")[0];
      const entryAmt = Math.abs(Number(entry.amount) || 0);
      const offsetAmt = round2(entryAmt * ratio);
      const driverId = String(entry.driverId || report.driverId || "") || null;
      const vehicleId = String(entry.vehicleId || report.vehicleId || "") || null;

      const rein = await reinstateFuelCharge(
        { fuelEntryId, driverId, vehicleId, date },
        c,
      );
      if (rein.reinstated) reinstated++;

      if (offsetAmt <= 0.005) {
        skipped++;
        continue;
      }

      const res = await emitFuelChargeOffset(
        {
          fuelEntryId,
          driverId,
          vehicleId,
          date,
          amount: offsetAmt,
          reason: "driver_share",
          chargeFuelEntryId: chargeIdByEntry.get(fuelEntryId) ?? null,
        },
        c,
      );
      if (res.written) emitted++;
      else if (res.skippedNoOriginalCharge) skipped++;
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, Math.max(1, work.length)) }, () => worker()),
  );

  return { emitted, reinstated, skipped };
}

/** Reinstate offsets for a list of fuel entry ids (period reset). */
export async function reinstateFuelPnlOffsetsForEntries(
  entries: Array<Record<string, unknown>>,
  c: unknown,
): Promise<number> {
  let count = 0;
  for (const entry of entries) {
    const fuelEntryId = String(entry.id || "").trim();
    if (!fuelEntryId) continue;
    const date = String(entry.date || "").split("T")[0];
    const res = await reinstateFuelCharge(
      {
        fuelEntryId,
        driverId: entry.driverId ? String(entry.driverId) : null,
        vehicleId: entry.vehicleId ? String(entry.vehicleId) : null,
        date,
      },
      c,
    );
    if (res.reinstated) count++;
  }
  return count;
}
