import { driverIdAtCardTime } from './fuelCardAssignmentHistory.ts';
import { isJaaStatementLedgerRow } from './jaaStatementLedger.ts';

export { isJaaStatementLedgerRow } from './jaaStatementLedger.ts';

/** Minimal structural shape so Admin/Fleet keep their local FuelEntry types. */
export interface FuelEntryLike {
  id: string;
  date: string;
  time?: string;
  amount: number;
  liters?: number | null;
  pricePerLiter?: number | null;
  location?: string | null;
  vehicleId?: string;
  driverId?: string;
  cardId?: string;
  odometer?: number | null;
  odometerImageUrl?: string;
  transactionId?: string;
  type?: string;
  entryMode?: string;
  paymentSource?: string;
  entrySource?: string;
  reconciliationStatus?: string;
  metadata?: Record<string, unknown> | null;
}

/** Inventory card fields used to hydrate statement identity before match. */
export interface FuelCardLike {
  id: string;
  assignedVehicleId?: string | null;
  assignedDriverId?: string | null;
  assignmentHistory?: Array<{
    driverId: string;
    driverName?: string;
    assignedAt: string;
    unassignedAt?: string;
    assignedBy?: string;
    vehicleIdAtAssign?: string;
    vehicleLabelAtAssign?: string;
  }>;
}

export type FuelMatchStatus =
  | 'matched'
  | 'unmatched_statement'
  | 'unmatched_driver'
  | 'ambiguous'
  | 'amount_mismatch';

export interface FuelMatchPair<T extends FuelEntryLike = FuelEntryLike> {
  status: FuelMatchStatus;
  statementEntry?: T;
  driverEntry?: T;
  score?: number;
  notes?: string;
}

const DAY_WINDOW_MS = 36 * 60 * 60 * 1000; // ±1.5 days
const TWO_HOUR_MS = 2 * 60 * 60 * 1000;
const FIFTEEN_MIN_MS = 15 * 60 * 1000;

function metaOf(e: FuelEntryLike): Record<string, unknown> {
  return (e.metadata || {}) as Record<string, unknown>;
}

function normId(id?: string | null): string {
  return String(id || '')
    .trim()
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();
}

/**
 * Receipt numbers already present on statement ledger rows.
 * Driver Gas Card logs may carry `jaaReceiptNumber` after matching — those must
 * NOT block re-importing a deleted statement CSV (Card Inventory is statement-only).
 */
export function collectJaaStatementReceiptNumbers(
  entries: FuelEntryLike[],
): Set<string> {
  const out = new Set<string>();
  for (const e of entries) {
    if (!isJaaStatementLedgerRow(e)) continue;
    const r = String(metaOf(e).jaaReceiptNumber || '')
      .trim()
      .toUpperCase();
    if (r) out.add(r);
  }
  return out;
}

/**
 * Fill missing statement vehicle/driver from card inventory assignment.
 * Driver uses card history at statement time (not live assignee).
 * Legacy pump logs often lack cardId; assigned vehicle is a weak fallback bridge.
 */
export function hydrateStatementsFromCards<T extends FuelEntryLike>(
  statements: T[],
  cards: FuelCardLike[] | undefined,
): T[] {
  if (!cards?.length) return statements;
  const byId = new Map(cards.map((c) => [c.id, c]));
  return statements.map((s) => {
    if (!s.cardId) return s;
    const card = byId.get(s.cardId);
    if (!card) return s;
    const atMs = dayMs(s.date, s.time);
    const holder = driverIdAtCardTime(card, atMs);
    return {
      ...s,
      vehicleId: s.vehicleId || card.assignedVehicleId || undefined,
      driverId: s.driverId || holder || undefined,
    } as T;
  });
}

function dayMs(iso: string, time?: string): number {
  if (time && /^\d{2}:\d{2}/.test(time) && !iso.includes('T')) {
    return new Date(`${iso}T${time.length === 5 ? `${time}:00` : time}`).getTime();
  }
  const d = new Date(iso.includes('T') ? iso : `${iso}T12:00:00`);
  return d.getTime();
}

function isApprovedStatementFuel(e: FuelEntryLike): boolean {
  const m = metaOf(e);
  const kind = m.jaaRowKind;
  if (kind === 'fee' || kind === 'declined') return false;
  if (m.countsInFuelSpend === false) return false;
  return (
    e.entrySource === 'fuel-card' ||
    e.entrySource === 'bulk-import' ||
    Boolean(m.jaaReceiptNumber) ||
    isJaaStatementLedgerRow(e)
  );
}

function isRoamGasCardAnchor(e: FuelEntryLike): boolean {
  if (metaOf(e).awaitingCardStatement) return true;
  if (e.paymentSource !== 'Gas_Card') return false;
  if (e.entrySource !== 'driver-portal') return false;
  if (Number(e.amount) === 0 && e.entryMode === 'Anchor') return true;
  return false;
}

function isGasCardDriverLog(e: FuelEntryLike): boolean {
  // Card Inventory rows are never Roam logs — including them makes every
  // import look "ambiguous" against itself / declined attempts.
  if (isJaaStatementLedgerRow(e)) return false;
  if (isRoamGasCardAnchor(e)) return true;
  if (e.paymentSource === 'Gas_Card') return true;
  if (e.type === 'Card_Transaction' && e.entrySource === 'driver-portal') return true;
  const ps = String(metaOf(e).paymentSource || '').toLowerCase();
  return ps === 'company_card' || ps === 'gas_card';
}

function vehicleIdsMatch(a?: string, b?: string): boolean {
  const na = normId(a);
  const nb = normId(b);
  if (!na || !nb) return false;
  // Exact match only — endsWith fuzz allowed false positives (F7: 5179KZ ≈ 179KZ).
  return na === nb;
}

/**
 * Match imported JAA statement rows to Roam Gas Card anchors.
 * Optional cards: hydrate statement vehicle/driver from inventory assignment.
 */
export function matchJaaStatementToDriverLogs<T extends FuelEntryLike>(
  statementEntries: T[],
  driverCandidates: T[],
  cards?: FuelCardLike[],
): FuelMatchPair<T>[] {
  const statements = hydrateStatementsFromCards(statementEntries, cards)
    .filter(isApprovedStatementFuel)
    .filter((s) => {
      const kind = metaOf(s).jaaRowKind;
      return kind !== 'fee' && kind !== 'declined';
    });
  const drivers = driverCandidates
    .filter(isGasCardDriverLog)
    .filter((d) => !metaOf(d).jaaMatchedStatementId);

  const usedDriverIds = new Set<string>();
  const pairs: FuelMatchPair<T>[] = [];

  for (const stmt of statements) {
    if (metaOf(stmt).jaaMatchedDriverEntryId) {
      const linkedId = String(metaOf(stmt).jaaMatchedDriverEntryId);
      const linked = drivers.find((d) => d.id === linkedId);
      pairs.push({
        status: 'matched',
        statementEntry: stmt,
        driverEntry: linked,
        score: 100,
        notes: 'Already linked',
      });
      if (linked) usedDriverIds.add(linked.id);
      continue;
    }

    const candidates = drivers
      .filter((d) => !usedDriverIds.has(d.id))
      .map((d) => {
        let score = 0;
        const notes: string[] = [];

        if (stmt.cardId && d.cardId && stmt.cardId === d.cardId) {
          score += 50;
        } else if (stmt.cardId && d.cardId && stmt.cardId !== d.cardId) {
          score -= 40;
          notes.push('card mismatch');
        } else if (stmt.cardId && !d.cardId && vehicleIdsMatch(stmt.vehicleId, d.vehicleId)) {
          // Legacy pump log: no cardId, but vehicle owns this inventory card
          score += 45;
          notes.push('card via assigned vehicle');
        }

        if (vehicleIdsMatch(stmt.vehicleId, d.vehicleId)) {
          score += 35;
        } else if (d.vehicleId && !stmt.vehicleId) {
          if (stmt.cardId && d.cardId && stmt.cardId === d.cardId) score += 10;
        } else if (stmt.vehicleId && d.vehicleId && !vehicleIdsMatch(stmt.vehicleId, d.vehicleId)) {
          score -= 25;
          notes.push('vehicle mismatch');
        }

        const dayDelta = Math.abs(dayMs(stmt.date, stmt.time) - dayMs(d.date, d.time));
        if (dayDelta > DAY_WINDOW_MS) {
          score -= 35;
          notes.push('date out of window');
        } else if (dayDelta <= FIFTEEN_MIN_MS) {
          score += 45; // same pump event
        } else if (dayDelta <= TWO_HOUR_MS) {
          score += 35;
        } else {
          score += 15; // same 36h window but not the same fill
        }

        if (metaOf(d).awaitingCardStatement) score += 5;

        return { d, score, notes, dayDelta };
      })
      // F7: card match alone must not clear ≥55 without vehicle agreement or tight time (≤2h).
      .filter((c) => {
        if (c.score < 55 || c.notes.includes('date out of window')) return false;
        const vehicleOk = vehicleIdsMatch(stmt.vehicleId, c.d.vehicleId);
        const tightTime = c.dayDelta <= TWO_HOUR_MS;
        if (!vehicleOk && !tightTime) return false;
        return true;
      })
      .sort((a, b) => b.score - a.score || a.dayDelta - b.dayDelta);

    if (candidates.length === 0) {
      pairs.push({
        status: 'unmatched_statement',
        statementEntry: stmt,
        notes: 'No Roam Gas Card log within match window',
      });
      continue;
    }

    if (candidates.length > 1 && candidates[0].score - candidates[1].score < 10) {
      pairs.push({
        status: 'ambiguous',
        statementEntry: stmt,
        driverEntry: candidates[0].d,
        score: candidates[0].score,
        notes: `Ambiguous: ${candidates.length} candidates`,
      });
      continue;
    }

    const best = candidates[0];
    usedDriverIds.add(best.d.id);
    pairs.push({
      status: 'matched',
      statementEntry: stmt,
      driverEntry: best.d,
      score: best.score,
      notes: best.notes.join('; ') || undefined,
    });
  }

  for (const d of drivers) {
    if (!usedDriverIds.has(d.id)) {
      pairs.push({ status: 'unmatched_driver', driverEntry: d, notes: 'No matching JAA statement row' });
    }
  }

  return pairs;
}

/**
 * Apply link: JAA money stays on statement; Roam identity/odo copied onto statement;
 * driver gets money snapshot for Logs UI. Driver station wins over JAA vendor.
 */
export function applyFuelMatchLinks<T extends FuelEntryLike>(
  pair: FuelMatchPair<T>,
): { statement?: T; driver?: T } {
  if (!pair.statementEntry || !pair.driverEntry) return {};
  if (pair.status !== 'matched' && pair.status !== 'amount_mismatch') return {};

  const stmt = pair.statementEntry;
  const drv = pair.driverEntry;
  const stmtMeta = metaOf(stmt);
  const drvMeta = metaOf(drv);

  const stmtPpl =
    stmt.liters && stmt.liters > 0
      ? Number((stmt.amount / stmt.liters).toFixed(2))
      : stmt.pricePerLiter;

  const statement = {
    ...stmt,
    driverId: drv.driverId || stmt.driverId,
    vehicleId: drv.vehicleId || stmt.vehicleId,
    cardId: drv.cardId || stmt.cardId,
    odometer: drv.odometer ?? stmt.odometer,
    odometerImageUrl: drv.odometerImageUrl || stmt.odometerImageUrl,
    entryMode: drv.odometer != null ? 'Anchor' : stmt.entryMode,
    transactionId: drv.transactionId || stmt.transactionId,
    reconciliationStatus: 'Verified',
    metadata: {
      ...stmtMeta,
      jaaMatchedDriverEntryId: drv.id,
      jaaMatchScore: pair.score,
      jaaMatchNotes: pair.notes,
    },
  } as T;

  // Split card sibling: cash owns pump liters — never take statement volume into ops totals.
  const isSplitNonVolumeOwner =
    drvMeta.splitVolumeOwner === false &&
    typeof drvMeta.fillGroupId === 'string' &&
    String(drvMeta.fillGroupId).length > 0;

  const stmtLitersNum = stmt.liters != null ? Number(stmt.liters) : null;
  const matchedLiters = isSplitNonVolumeOwner ? 0 : (stmt.liters ?? drv.liters);
  const matchedCountsVolume = isSplitNonVolumeOwner
    ? false
    : Number(stmt.liters) > 0;

  // Split recon: statement vs pump (cash = pump − card). Legacy claim dual-read.
  let splitReconPatch: Record<string, unknown> = {};
  if (isSplitNonVolumeOwner) {
    const pumpTotal = Math.abs(Number(drvMeta.splitPumpTotal) || 0);
    const stmtAmt = Math.abs(Number(stmt.amount) || 0);
    const legacyExpected =
      drvMeta.splitExpectedCardAmount != null
        ? Math.abs(Number(drvMeta.splitExpectedCardAmount) || 0)
        : null;
    // Keep in sync with packages/fuel-core/src/fuelSplitPayment.ts → splitReconTolerance()
    const tolerance = Math.max(50, pumpTotal * 0.01);
    const derivedCash = Math.round((pumpTotal - stmtAmt) * 100) / 100;
    const overPump = Math.round((stmtAmt - pumpTotal) * 100) / 100;
    let reconciled = stmtAmt > 0 && stmtAmt <= pumpTotal + tolerance && derivedCash >= -tolerance;
    let delta = overPump > 0 ? overPump : 0;
    if (reconciled && legacyExpected != null) {
      const claimDelta = Math.round((stmtAmt - legacyExpected) * 100) / 100;
      if (Math.abs(claimDelta) > tolerance) {
        reconciled = false;
        delta = claimDelta;
      }
    }
    if (stmtAmt <= 0) {
      reconciled = false;
      delta = overPump;
    }

    // M4: price-band on full pump $/L — keep in sync with fuel_jaa_match.ts + fuelSplitCashLifecycle.splitPumpPriceOutlierPatch
    // Never fall back to statement liters (partial card portion → false positives).
    const pumpLiters = Number(drvMeta.splitPumpLiters) || 0;
    let outlierPatch: Record<string, unknown> = { splitPumpPriceOutlier: false };
    if (pumpLiters > 0) {
      const retail = Number(drvMeta.retailEstimateJmd) || Number(stmtMeta.retailEstimateJmd) || 0;
      const implied =
        pumpTotal > 0 ? Math.round((pumpTotal / pumpLiters) * 100) / 100 : null;
      const pct = 0.18;
      if (implied != null && retail > 0) {
        const outlier = (implied - retail) / retail >= pct;
        outlierPatch = {
          splitPumpPriceOutlier: outlier,
          splitPumpImpliedPerLiter: implied,
          splitPumpRetailEstimate: retail,
          splitPumpPriceOutlierPct: pct,
        };
      }
    }

    splitReconPatch = {
      splitReconciled: reconciled,
      splitVariance: !reconciled,
      splitVarianceDelta: delta,
      splitStatementAmount: stmtAmt,
      splitDerivedCashAmount: Math.max(0, derivedCash),
      awaitingCashStatement: !reconciled,
      ...(stmtLitersNum != null ? { splitStatementLiters: stmtLitersNum } : {}),
      ...outlierPatch,
    };
  }

  const driver = {
    ...drv,
    amount: stmt.amount,
    liters: matchedLiters,
    pricePerLiter: stmtPpl ?? drv.pricePerLiter,
    location: drv.location || stmt.location,
    cardId: stmt.cardId || drv.cardId,
    vehicleId: drv.vehicleId || stmt.vehicleId,
    // Matching a statement never settles the driver's log: only a week close does.
    reconciliationStatus: drvMeta.finalizedByReport ? drv.reconciliationStatus : 'Pending',
    metadata: {
      ...drvMeta,
      awaitingCardStatement: false,
      countsInFuelSpend: true,
      countsInFuelVolume: matchedCountsVolume,
      jaaMatchedStatementId: stmt.id,
      jaaReceiptNumber: stmtMeta.jaaReceiptNumber,
      jaaResponse: stmtMeta.jaaResponse,
      jaaFuelType: stmtMeta.jaaFuelType,
      jaaMatchScore: pair.score,
      priorDriverAmount: drv.amount,
      priorDriverLiters: drv.liters,
      ...splitReconPatch,
    },
    // bypassSignatureCheck intentionally omitted — sealed edits need correctionReason.
  } as T;

  if (stmtMeta.jaaFuelType && !(driver as FuelEntryLike & { fuelType?: string }).fuelType) {
    (driver as FuelEntryLike & { fuelType?: string }).fuelType = String(stmtMeta.jaaFuelType);
  }

  return { statement, driver };
}

export type JaaMatchApplySummary = {
  matched: number;
  unmatchedStatement: number;
  ambiguous: number;
  unmatchedDriver: number;
};

/** Match + apply updates for pairs that are clearly matched (skips ambiguous). */
export function buildJaaMatchUpdates<T extends FuelEntryLike>(
  statementEntries: T[],
  allEntries: T[],
  cards?: FuelCardLike[],
): { pairs: FuelMatchPair<T>[]; updates: T[]; summary: JaaMatchApplySummary } {
  const pairs = matchJaaStatementToDriverLogs(statementEntries, allEntries, cards);
  const updates: T[] = [];
  const seen = new Set<string>();

  for (const pair of pairs) {
    if (pair.status !== 'matched' && pair.status !== 'amount_mismatch') continue;
    if (pair.notes === 'Already linked') continue;
    const { statement, driver } = applyFuelMatchLinks(pair);
    if (statement && !seen.has(statement.id)) {
      updates.push(statement);
      seen.add(statement.id);
    }
    if (driver && !seen.has(driver.id)) {
      updates.push(driver);
      seen.add(driver.id);
    }
  }

  return {
    pairs,
    updates,
    summary: {
      matched: pairs.filter((p) => p.status === 'matched' && p.notes !== 'Already linked').length,
      unmatchedStatement: pairs.filter((p) => p.status === 'unmatched_statement').length,
      ambiguous: pairs.filter((p) => p.status === 'ambiguous').length,
      unmatchedDriver: pairs.filter((p) => p.status === 'unmatched_driver').length,
    },
  };
}
