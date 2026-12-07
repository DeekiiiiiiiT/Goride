/**
 * Who may edit or delete a fuel fill (6 Dec 2026 owner rule).
 *
 * - Typed into Fleet → edit (with a reason) or delete while its week is open.
 * - Driver app → never; reject it in the Review Queue before approval instead.
 * - Gas card statement row → never; it comes from the bank.
 * - Any fill settled in a closed week → never; reopen the week first.
 *
 * Server and screens both use this. The server stamps `metadata.loggedFrom` when a
 * fill is first saved; older fills fall back to the authorship signals below.
 */

export type FuelFillLoggedFrom = 'fleet' | 'driver_app' | 'statement';

export type FuelFillEditRight =
  | 'edit_delete'
  | 'locked_week_closed'
  | 'locked_driver_app'
  | 'locked_statement';

export type FuelFillLike = {
  type?: string | null;
  status?: string | null;
  source?: string | null;
  entrySource?: string | null;
  geofenceMetadata?: unknown;
  metadata?: Record<string, unknown> | null;
};

const LOGGED_FROM = new Set<FuelFillLoggedFrom>(['fleet', 'driver_app', 'statement']);
const STATEMENT_IMPORT_SOURCES = new Set(['jaa_raw', 'jaa_statement_details', 'fuel_statement']);

function metaOf(e: FuelFillLike): Record<string, unknown> {
  return (e.metadata || {}) as Record<string, unknown>;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

/** Where the fill was first logged. A server stamp wins; old fills are read from authorship. */
export function fuelFillLoggedFrom(entry: FuelFillLike): FuelFillLoggedFrom {
  const m = metaOf(entry);
  const stamp = str(m.loggedFrom) as FuelFillLoggedFrom;
  if (LOGGED_FROM.has(stamp)) return stamp;

  const entrySource = str(entry.entrySource) || str(m.entrySource);
  if (STATEMENT_IMPORT_SOURCES.has(str(m.importSource))) return 'statement';
  if (m.jaaRowKind != null && entrySource !== 'driver-portal') return 'statement';
  if (entrySource === 'fuel-card' || entry.type === 'Card_Transaction') return 'statement';

  if (entrySource === 'admin-manual' || entrySource === 'bulk-import') return 'fleet';
  if (entrySource) return 'driver_app'; // driver-portal, admin-edit (a driver fill the office changed)

  const metaSource = str(m.source);
  const topSource = str(entry.source);
  // F-14 server stamp on newer fills (fleet.fuel_entries.source).
  if (topSource === 'card_statement') return 'statement';
  if (topSource === 'scan') return 'driver_app';
  if (topSource === 'manual') return 'fleet';
  if (metaSource === 'Bulk Manual' || metaSource === 'Bulk Log' || metaSource === 'Manual') return 'fleet';
  if (
    entry.type === 'Fuel_Manual_Entry' &&
    (metaSource === 'Fuel Log' || topSource === 'Fuel Log') &&
    entry.geofenceMetadata == null
  ) {
    return 'fleet';
  }
  // Unknown authorship stays locked (never guess "office").
  return 'driver_app';
}

/** True once the fill was settled in a closed week. */
export function isFuelFillWeekClosed(entry: FuelFillLike): boolean {
  const m = metaOf(entry);
  return !!str(m.finalizedByReport) || !!str(m.finalizedAt) || entry.status === 'Finalized';
}

export function fuelFillEditRight(entry: FuelFillLike): FuelFillEditRight {
  const from = fuelFillLoggedFrom(entry);
  if (from === 'statement') return 'locked_statement';
  if (from === 'driver_app') return 'locked_driver_app';
  if (isFuelFillWeekClosed(entry)) return 'locked_week_closed';
  return 'edit_delete';
}

/** One plain line for a locked fill; empty when it can be changed. */
export function fuelFillLockMessage(right: FuelFillEditRight): string {
  switch (right) {
    case 'locked_driver_app':
      return 'Logged from the driver app, so it can’t be changed here. If it’s wrong, reject it in the Review Queue before approving.';
    case 'locked_statement':
      return 'This line comes from the gas card statement, so it can’t be changed.';
    case 'locked_week_closed':
      return 'This week is closed. Reopen the week to change this fill.';
    default:
      return '';
  }
}
