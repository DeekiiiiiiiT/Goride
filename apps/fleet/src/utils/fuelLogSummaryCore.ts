/**
 * Pure Transaction Logs KPI roll-up — shared contract for client + server.
 * Edge mirror: supabase/functions/_fleet-server/fuel_log_summary.ts (Keep in sync).
 */

export type FuelLogSummaryEntry = {
  id?: string;
  date?: string;
  amount?: number | null;
  liters?: number | null;
  odometer?: number | null;
  vehicleId?: string;
  type?: string;
  entryMode?: string;
  paymentSource?: string;
  entrySource?: string;
  metadata?: Record<string, unknown> | null;
  geofenceMetadata?: unknown;
  source?: string;
};

export type FuelLogSummaryTotals = {
  totalFills: number;
  totalSpend: number;
  /** Spend rows the Transaction Logs Paid By column calls Cash. */
  cashSpend: number;
  /** Spend rows the Transaction Logs Paid By column calls Gas Card. */
  gasCardSpend: number;
  /** Company paid (petty cash / owner's own money) — never driver cash. */
  companyCashSpend: number;
  totalVolume: number;
  /** Fill-to-fill odometer deltas (not cycle distance). */
  totalKm: number;
  sourcePortal: number;
  sourceAdmin: number;
  sourceAnchors: number;
};

const STATEMENT_IMPORT_SOURCES = new Set([
  'jaa_raw',
  'jaa_statement_details',
  'fuel_statement',
]);

const AUTH_SOURCES = new Set([
  'driver-portal',
  'admin-manual',
  'admin-edit',
  'bulk-import',
  'fuel-card',
]);

function metaOf(entry: FuelLogSummaryEntry): Record<string, unknown> {
  const m = entry?.metadata;
  return m && typeof m === 'object' ? (m as Record<string, unknown>) : {};
}

/** Keep in sync with jaaFuelStatementMatcher / fuel_jaa_ledger. */
export function isJaaStatementLedgerRowCore(entry: FuelLogSummaryEntry): boolean {
  const m = metaOf(entry);
  const importSource = String(m.importSource || '');
  if (STATEMENT_IMPORT_SOURCES.has(importSource)) return true;
  const rowKind = m.jaaRowKind;
  const entrySource = entry.entrySource ?? m.entrySource;
  if (rowKind != null && entrySource !== 'driver-portal') return true;
  return false;
}

function isGasCardFuelEntryCore(entry: FuelLogSummaryEntry): boolean {
  if (entry.paymentSource === 'Gas_Card') return true;
  if (
    entry.paymentSource === 'RideShare_Cash' ||
    entry.paymentSource === 'Personal' ||
    entry.paymentSource === 'Petty_Cash'
  ) {
    return false;
  }
  if (entry.type === 'Card_Transaction') return true;
  return false;
}

const GAS_CARD_PAY = new Set([
  'Gas_Card',
  'company_card',
  'Gas Card',
  'Fuel Card',
]);

/**
 * Paid By bucket for spend already in the total.
 * Metadata wins, same as the Transaction Logs column — does not change eligibility.
 */
function isGasCardSpendBucket(entry: FuelLogSummaryEntry): boolean {
  const metaPay = metaOf(entry).paymentSource;
  const raw =
    (typeof metaPay === 'string' && metaPay.trim()) ||
    (typeof entry.paymentSource === 'string' ? entry.paymentSource.trim() : '');
  if (raw) return GAS_CARD_PAY.has(raw);
  return isGasCardFuelEntryCore(entry);
}

const COMPANY_CASH_PAY = new Set(['Petty_Cash', 'petty_cash', 'Petty Cash', 'Other']);

/** Company paid bucket (petty cash / owner) — metadata wins, same as the Paid By column. */
function isCompanyCashSpendBucket(entry: FuelLogSummaryEntry): boolean {
  const metaPay = metaOf(entry).paymentSource;
  const raw =
    (typeof metaPay === 'string' && metaPay.trim()) ||
    (typeof entry.paymentSource === 'string' ? entry.paymentSource.trim() : '');
  return raw ? COMPANY_CASH_PAY.has(raw) : false;
}

function countsInGasCardSpendCore(entry: FuelLogSummaryEntry): boolean {
  if (!isGasCardFuelEntryCore(entry)) return false;
  const meta = metaOf(entry);
  if (meta.jaaRowKind === 'fee' || meta.jaaRowKind === 'declined') return false;
  if (meta.countsInFuelSpend === false) return false;
  if (meta.awaitingCardStatement) return false;
  return (Number(entry.amount) || 0) > 0;
}

/** Keep in sync with fuelOpsEligibility.countsInFuelLogSpend. */
export function countsInFuelLogSpendCore(entry: FuelLogSummaryEntry): boolean {
  const meta = metaOf(entry);
  if (meta.jaaRowKind === 'fee' || meta.jaaRowKind === 'declined') return false;
  if (meta.awaitingCardStatement) return false;
  if (meta.countsInFuelSpend === false) return false;
  if (isGasCardFuelEntryCore(entry)) return countsInGasCardSpendCore(entry);
  return true;
}

function asAuthSource(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return AUTH_SOURCES.has(value) ? value : null;
}

/** Keep in sync with fuelEntrySource.resolveFuelEntrySource. */
export function resolveFuelEntrySourceCore(entry: FuelLogSummaryEntry): string {
  const m = metaOf(entry);
  const explicit =
    asAuthSource(entry.entrySource) || asAuthSource(m.entrySource);
  if (explicit) return explicit;

  const metaSource = m.source;
  if (metaSource === 'Bulk Manual' || metaSource === 'Bulk Log') return 'bulk-import';
  if (metaSource === 'Manual') return 'admin-manual';

  if (entry.type === 'Card_Transaction') return 'fuel-card';

  const topSource = entry.source;
  if (
    topSource === 'Manual Approval' ||
    metaSource === 'Manual Approval' ||
    entry.type === 'Reimbursement'
  ) {
    return 'driver-portal';
  }

  const isFromPortal =
    topSource === 'Driver Portal' ||
    entry.type === 'Manual_Entry' ||
    entry.geofenceMetadata != null;

  if (isFromPortal) {
    const wasAdminEdited = m.isEdited === true || m.previousPaymentSource != null;
    return wasAdminEdited ? 'admin-edit' : 'driver-portal';
  }

  if (
    entry.type === 'Fuel_Manual_Entry' &&
    (metaSource === 'Fuel Log' || topSource === 'Fuel Log')
  ) {
    return 'admin-manual';
  }

  return 'driver-portal';
}

function isValidOdo(n: number | null | undefined): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

/** Fill-to-fill odo deltas; skips JAA rows; positive deltas only. */
export function sumOdometerDeltasBetweenFillsCore(
  entries: FuelLogSummaryEntry[],
): number {
  const byVehicle = new Map<string, FuelLogSummaryEntry[]>();
  for (const e of entries) {
    if (isJaaStatementLedgerRowCore(e)) continue;
    const key = e.vehicleId || 'unknown';
    if (!byVehicle.has(key)) byVehicle.set(key, []);
    byVehicle.get(key)!.push(e);
  }

  let totalKm = 0;
  for (const list of byVehicle.values()) {
    list.sort((a, b) => {
      const da = String(a.date || '');
      const db = String(b.date || '');
      if (da !== db) return da.localeCompare(db);
      return (Number(a.odometer) || 0) - (Number(b.odometer) || 0);
    });
    let lastOdo: number | null = null;
    for (const e of list) {
      const odo = Number(e.odometer);
      if (!isValidOdo(odo)) {
        lastOdo = null;
        continue;
      }
      if (lastOdo != null && odo >= lastOdo) {
        totalKm += odo - lastOdo;
      }
      lastOdo = odo;
    }
  }
  return Math.round(totalKm * 100) / 100;
}

function looksLikeAnchor(entry: FuelLogSummaryEntry): boolean {
  const mode = String(entry.entryMode || metaOf(entry).entryMode || '');
  return mode === 'Anchor' || mode === 'Capacity';
}

/**
 * Canonical Transaction Logs totals for a pre-scoped entry set.
 * Excludes JAA ledger from fills/km; spend/volume use ops eligibility.
 */
export function summarizeFuelLogEntries(
  entries: FuelLogSummaryEntry[] | null | undefined,
  opts?: { validAnchorIds?: Set<string> },
): FuelLogSummaryTotals {
  const periodEntries = (entries ?? []).filter((e) => !isJaaStatementLedgerRowCore(e));

  let sourcePortal = 0;
  let sourceAdmin = 0;
  let sourceAnchors = 0;
  for (const e of periodEntries) {
    const src = resolveFuelEntrySourceCore(e);
    if (src === 'driver-portal') sourcePortal += 1;
    if (src === 'admin-manual' || src === 'admin-edit') sourceAdmin += 1;
    if (opts?.validAnchorIds?.has(String(e.id || ''))) sourceAnchors += 1;
    else if (!opts?.validAnchorIds && looksLikeAnchor(e)) sourceAnchors += 1;
  }

  const spendScope = periodEntries.filter(countsInFuelLogSpendCore);
  let cashSpend = 0;
  let gasCardSpend = 0;
  let companyCashSpend = 0;
  for (const e of spendScope) {
    const amt = Number(e.amount) || 0;
    if (isGasCardSpendBucket(e)) gasCardSpend += amt;
    else if (isCompanyCashSpendBucket(e)) companyCashSpend += amt;
    else cashSpend += amt;
  }
  const totalSpend = cashSpend + gasCardSpend + companyCashSpend;
  const totalVolume = spendScope.reduce((s, e) => s + (Number(e.liters) || 0), 0);
  const totalKm = sumOdometerDeltasBetweenFillsCore(periodEntries);

  return {
    totalFills: periodEntries.length,
    totalSpend: Math.round(totalSpend * 100) / 100,
    cashSpend: Math.round(cashSpend * 100) / 100,
    gasCardSpend: Math.round(gasCardSpend * 100) / 100,
    companyCashSpend: Math.round(companyCashSpend * 100) / 100,
    totalVolume: Math.round(totalVolume * 100) / 100,
    totalKm,
    sourcePortal,
    sourceAdmin,
    sourceAnchors,
  };
}
