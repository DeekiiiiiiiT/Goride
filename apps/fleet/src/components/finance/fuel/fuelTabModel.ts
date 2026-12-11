/**
 * Ledgers › Fuel — plain-word labels and columns (Stitch docs/stitch/ledger-fuel-statement/).
 * The filter values underneath are the server's (Gas_Card, Anchor, Flagged…); only the words change.
 */
import type { FuelEntry } from '../../../types/fuel';

const TZ = 'America/Jamaica';

export type Tone = 'green' | 'red' | 'indigo' | 'blue' | 'amber' | 'grey';

export const PAID_BY: Array<{ value: string; label: string; tone: Tone }> = [
  { value: 'Gas_Card', label: 'Gas card', tone: 'indigo' },
  { value: 'RideShare_Cash', label: "Driver's cash", tone: 'blue' },
  { value: 'Petty_Cash', label: 'Company paid', tone: 'grey' },
  { value: 'Personal', label: "Driver's own money", tone: 'grey' },
];

export const FILL_TYPES: Array<{ value: string; label: string }> = [
  { value: 'Card_Transaction', label: 'Card charge' },
  { value: 'Reimbursement', label: 'Driver paid, pay back' },
  { value: 'Fuel_Manual_Entry', label: 'Typed in' },
  { value: 'Manual_Entry', label: 'Typed in (gas card)' },
];

export const TANKS: Array<{ value: string; label: string }> = [
  { value: 'Anchor', label: 'Full tank' },
  { value: 'Floating', label: 'Top-up' },
];

export const CHECKS: Array<{ value: string; label: string; tone: Tone }> = [
  { value: 'Clear', label: 'All clear', tone: 'green' },
  { value: 'Flagged', label: 'Needs a look', tone: 'amber' },
  { value: 'Observing', label: 'Being watched', tone: 'grey' },
  { value: 'Auto-Resolved', label: 'Fixed itself', tone: 'green' },
  { value: 'Auto-Locked', label: 'Checked and locked', tone: 'green' },
];

export function paidBy(entry: Pick<FuelEntry, 'paymentSource'>): { label: string; tone: Tone } | null {
  const hit = PAID_BY.find((p) => p.value === entry.paymentSource);
  return hit ? { label: hit.label, tone: hit.tone } : entry.paymentSource ? { label: String(entry.paymentSource), tone: 'grey' } : null;
}

export function fillTypeLabel(type: string | undefined | null): string {
  return FILL_TYPES.find((t) => t.value === type)?.label || (type ? String(type) : '—');
}

type Meta = Record<string, unknown>;
const metaOf = (e: { metadata?: unknown }): Meta => ((e && typeof e.metadata === 'object' && e.metadata) || {}) as Meta;

/** Full tank / Top-up. Phone fills keep it in metadata.isFullTank, older ones in entryMode. */
export function tankLabel(entry: { entryMode?: string | null; isFullTank?: boolean | null; metadata?: unknown }): string | null {
  const m = metaOf(entry);
  if (entry.entryMode === 'Anchor' || entry.isFullTank === true || m.isFullTank === true) return 'Full tank';
  if (entry.entryMode === 'Floating' || m.isFullTank === false) return 'Top-up';
  return null;
}

/** The check word the server saved: top level first, then metadata (phone fills). */
export function auditOf(entry: { auditStatus?: string | null; metadata?: unknown }): string | null {
  const v = entry.auditStatus || metaOf(entry).auditStatus;
  return v ? String(v) : null;
}

/** Odometer photo: the old field, or the proof photo phone fills save in metadata. */
export function odometerPhoto(entry: { odometerImageUrl?: string | null; metadata?: unknown }): string | null {
  const v = entry.odometerImageUrl || metaOf(entry).odometerProofUrl;
  return v ? String(v) : null;
}

/** Pump / receipt photo from the phone, when there is one. */
export function receiptPhoto(entry: { metadata?: unknown }): string | null {
  const v = metaOf(entry).receiptUrl;
  return v ? String(v) : null;
}

/** km per litre this fill worked out to, and this car's usual, as the server saved them. */
export function economyOf(entry: { metadata?: unknown }): { actual: number | null; usual: number | null } {
  const m = metaOf(entry);
  const a = Number(m.actualKmPerLiter);
  const u = Number(m.rollingAvgKmPerLiter);
  return { actual: Number.isFinite(a) && a > 0 ? a : null, usual: Number.isFinite(u) && u > 0 ? u : null };
}

/** "Needs a look" when the check says Flagged or the fill carries the flag. */
export function needsLook(entry: Pick<FuelEntry, 'auditStatus' | 'isFlagged' | 'metadata'>): boolean {
  return auditOf(entry) === 'Flagged' || entry.isFlagged === true;
}

export function checkChip(entry: Pick<FuelEntry, 'auditStatus' | 'isFlagged' | 'metadata'>): { label: string; tone: Tone } | null {
  if (needsLook(entry)) return { label: 'Needs a look', tone: 'amber' };
  const hit = CHECKS.find((c) => c.value === auditOf(entry));
  return hit ? { label: hit.label, tone: hit.tone } : null;
}

/** Why a fill needs a look, in the words the server saved (never made up). */
export function lookReason(entry: FuelEntry): string | null {
  const m = entry.metadata || {};
  const reason = m.flagReason || m.observationReason || entry.deviationReason || m.anomalyReason || m.auditReason;
  return reason ? String(reason) : null;
}

/** Brand on the first line, area on the second: "Total" / "Half Way Tree". */
export function stationLines(entry: Pick<FuelEntry, 'location' | 'stationAddress' | 'vendor'>): { name: string; area: string } {
  const raw = String(entry.location || entry.vendor || '').trim();
  const addr = String(entry.stationAddress || '').trim();
  if (!raw && !addr) return { name: '', area: '' };
  const comma = raw.indexOf(',');
  if (comma > 0) return { name: raw.slice(0, comma).trim(), area: raw.slice(comma + 1).trim() };
  return { name: raw || addr, area: raw ? addr : '' };
}

export function fillWhen(entry: Pick<FuelEntry, 'date' | 'time'>): { day: string; time: string } {
  const ymd = String(entry.date || '').slice(0, 10);
  const d = new Date(`${ymd}T12:00:00Z`);
  const day = Number.isNaN(d.getTime())
    ? ymd
    : new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(d);
  let time = '';
  const t = String(entry.time || '').trim();
  const m = /^(\d{1,2}):(\d{2})/.exec(t);
  if (m) {
    const h = Number(m[1]);
    time = `${((h + 11) % 12) + 1}:${m[2]} ${h >= 12 ? 'PM' : 'AM'}`;
  } else if (String(entry.date || '').includes('T')) {
    const full = new Date(String(entry.date));
    if (!Number.isNaN(full.getTime())) {
      time = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(full);
    }
  }
  return { day, time };
}

export function litres(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  return `${Number(n).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} L`;
}

export function pricePerL(entry: Pick<FuelEntry, 'pricePerLiter' | 'amount' | 'liters'>, cents = false): string {
  let p = Number(entry.pricePerLiter);
  if (!Number.isFinite(p) || p <= 0) {
    const a = Math.abs(Number(entry.amount));
    const l = Number(entry.liters);
    p = l > 0 ? a / l : NaN;
  }
  if (!Number.isFinite(p) || p <= 0) return '—';
  return `J$${p.toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })} / L`;
}

export function km(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(Number(n)) || Number(n) <= 0) return '—';
  return `${Math.round(Number(n)).toLocaleString('en-US')} km`;
}

export interface FuelColumn {
  key: string;
  label: string;
  group: 'Basics' | 'Money' | 'Car' | 'Checks' | 'More';
  align?: 'right';
  sortKey?: string;
  csv: (e: FuelEntry, ctx: { driverName: (id?: string) => string; plate: (id?: string) => string }) => string | number;
}

export const FUEL_COLUMNS: FuelColumn[] = [
  { key: 'date', label: 'When', group: 'Basics', sortKey: 'date', csv: (e) => `${String(e.date || '').slice(0, 10)} ${e.time || ''}`.trim() },
  { key: 'driverId', label: 'Driver', group: 'Basics', csv: (e, c) => c.driverName(e.driverId) },
  { key: 'vehicleId', label: 'Car', group: 'Basics', csv: (e, c) => c.plate(e.vehicleId) },
  { key: 'location', label: 'Station', group: 'Basics', csv: (e) => [e.location, e.stationAddress].filter(Boolean).join(' · ') },
  { key: 'id', label: 'Fill ID', group: 'Basics', csv: (e) => e.id },
  { key: 'liters', label: 'Litres', group: 'Money', align: 'right', sortKey: 'liters', csv: (e) => e.liters ?? '' },
  { key: 'pricePerLiter', label: 'Price / L', group: 'Money', align: 'right', csv: (e) => {
    const p = Number(e.pricePerLiter) > 0 ? Number(e.pricePerLiter) : Number(e.liters) > 0 ? Math.abs(Number(e.amount)) / Number(e.liters) : NaN;
    return Number.isFinite(p) && p > 0 ? Math.round(p * 100) / 100 : '';
  } },
  { key: 'amount', label: 'Cost', group: 'Money', align: 'right', sortKey: 'amount', csv: (e) => Math.abs(Number(e.amount) || 0) },
  { key: 'paymentSource', label: 'Paid by', group: 'Money', csv: (e) => paidBy(e)?.label || '' },
  { key: 'type', label: 'Fill type', group: 'Money', csv: (e) => fillTypeLabel(e.type) },
  { key: 'odometer', label: 'Odometer', group: 'Car', align: 'right', sortKey: 'odometer', csv: (e) => e.odometer ?? '' },
  { key: 'tank', label: 'Tank', group: 'Car', csv: (e) => tankLabel(e) || '' },
  { key: 'check', label: 'Check', group: 'Checks', csv: (e) => checkChip(e)?.label || '' },
  { key: 'isFlagged', label: 'Needs a look?', group: 'Checks', csv: (e) => (needsLook(e) ? 'Yes' : 'No') },
  { key: 'reconciliationStatus', label: 'Card statement match', group: 'Checks', csv: (e) => e.reconciliationStatus || '' },
  { key: 'matchedStationId', label: 'Matched station', group: 'Checks', csv: (e) => e.matchedStationId || e.metadata?.matchedStationId || '' },
  { key: 'geofence', label: 'Where the phone was', group: 'Checks', csv: (e) => phonePlace(e) || '' },
  { key: 'entrySource', label: 'Entered by', group: 'More', csv: (e) => enteredBy(e) },
  { key: 'transactionId', label: 'Card charge ID', group: 'More', csv: (e) => e.transactionId || '' },
  { key: 'anchorPeriodId', label: 'Pay week', group: 'More', csv: (e) => e.anchorPeriodId || '' },
  { key: 'volumeContributed', label: 'Litres counted for economy', group: 'More', align: 'right', csv: (e) => e.volumeContributed ?? '' },
];

export const FUEL_COLUMN_GROUPS = ['Basics', 'Money', 'Car', 'Checks', 'More'] as const;

export const DEFAULT_FUEL_COLUMNS = [
  'date', 'driverId', 'vehicleId', 'location', 'liters', 'pricePerLiter', 'amount', 'paymentSource', 'odometer', 'tank', 'check',
];

const COLUMNS_KEY = 'roam_fuel_tab_columns_v1';

export function loadFuelColumns(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(COLUMNS_KEY) || 'null');
    if (Array.isArray(raw)) {
      const known = raw.filter((k) => FUEL_COLUMNS.some((c) => c.key === k));
      if (known.length) return known;
    }
  } catch {
    /* keep default */
  }
  return [...DEFAULT_FUEL_COLUMNS];
}

export function saveFuelColumns(keys: string[]): void {
  try {
    localStorage.setItem(COLUMNS_KEY, JSON.stringify(keys));
  } catch {
    /* private mode */
  }
}

/** Table order always follows FUEL_COLUMNS, whatever order they were switched on. */
export function orderFuelColumns(keys: string[]): FuelColumn[] {
  const on = new Set(keys);
  return FUEL_COLUMNS.filter((c) => on.has(c.key));
}

export function phonePlace(entry: FuelEntry): string | null {
  const g = entry.geofenceMetadata;
  if (!g || g.isInside == null) return null;
  if (g.isInside) return 'Inside the station';
  const m = Number(g.distanceMeters);
  return Number.isFinite(m) && m > 0 ? `Outside the station (${Math.round(m).toLocaleString('en-US')} m away)` : 'Outside the station';
}

export function enteredBy(entry: FuelEntry): string {
  switch (entry.entrySource) {
    case 'driver-portal':
      return 'Typed in by the driver';
    case 'admin-manual':
      return 'Typed in by the office';
    case 'admin-edit':
      return 'Changed by the office';
    case 'bulk-import':
      return 'Uploaded in bulk';
    case 'fuel-card':
      return 'From the gas card statement';
    default:
      return entry.type === 'Card_Transaction' ? 'From the gas card statement' : 'Typed in';
  }
}

/** Driver ids or plate that the typed words point at. Search falls back to the server (stations) when nothing matches. */
export function matchSearch(
  text: string,
  drivers: Array<{ id: string; name: string }>,
  vehicles: Array<{ id: string; plate: string }>,
): { driverId?: string; vehicleId?: string; search?: string } {
  const q = text.trim().toLowerCase();
  if (!q) return {};
  const words = q.split(/\s+/);
  const ds = drivers.filter((d) => words.every((w) => d.name.toLowerCase().includes(w)));
  if (ds.length === 1) return { driverId: ds[0].id };
  const compact = q.replace(/\s+/g, '');
  const vs = vehicles.filter((v) => v.plate.toLowerCase().replace(/\s+/g, '').includes(compact));
  if (vs.length === 1) return { vehicleId: vs[0].id };
  return { search: text.trim() };
}

/** Mon–Sun week that holds a day. */
export function weekOf(day: string): { start: string; end: string } {
  const d = new Date(`${day.slice(0, 10)}T12:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  const start = d.toISOString().slice(0, 10);
  d.setUTCDate(d.getUTCDate() + 6);
  return { start, end: d.toISOString().slice(0, 10) };
}
