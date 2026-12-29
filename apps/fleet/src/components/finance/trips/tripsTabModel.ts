/**
 * Trips tab — columns, labels and small formatters (Stitch "Ledgers — Trips", docs/trip-ledger-review.md).
 * Column keys match the shared ledger keys so the admin column settings still apply.
 */
import type { Trip } from '../../../types/data';

const TZ = 'America/Jamaica';

export interface TripColumn {
  key: string;
  label: string;
  group: 'Basics' | 'Money' | 'InDrive' | 'Uber' | 'Places and times' | 'More';
  defaultOn?: boolean;
  align?: 'right';
  sortKey?: string;
}

/** Every column the Columns panel offers, in table order. */
export const TRIP_COLUMNS: TripColumn[] = [
  { key: 'date', label: 'When', group: 'Basics', defaultOn: true, sortKey: 'date' },
  { key: 'driver', label: 'Driver', group: 'Basics', defaultOn: true, sortKey: 'driver' },
  { key: 'vehicle', label: 'Car', group: 'Basics', defaultOn: true },
  { key: 'platform', label: 'Platform', group: 'Basics', defaultOn: true },
  { key: 'status', label: 'Status', group: 'Basics', defaultOn: true },
  { key: 'distance', label: 'Km', group: 'Basics', defaultOn: true, align: 'right', sortKey: 'distance' },
  { key: 'duration', label: 'Time', group: 'Basics', defaultOn: true, align: 'right', sortKey: 'duration' },
  { key: 'id', label: 'Trip ID', group: 'Basics' },
  { key: 'amount', label: 'Fare', group: 'Money', defaultOn: true, align: 'right', sortKey: 'amount' },
  { key: 'netIncome', label: 'Net', group: 'Money', defaultOn: true, align: 'right' },
  { key: 'paymentMethod', label: 'Payment', group: 'Money', defaultOn: true },
  { key: 'cashCollected', label: 'Cash collected', group: 'Money', defaultOn: true, align: 'right' },
  { key: 'tips', label: 'Tips', group: 'Money', align: 'right' },
  { key: 'surge', label: 'Surge', group: 'Money', align: 'right' },
  { key: 'tolls', label: 'Tolls', group: 'Money', align: 'right' },
  { key: 'baseFare', label: 'Base fare', group: 'Money', align: 'right' },
  { key: 'taxes', label: 'Taxes', group: 'Money', align: 'right' },
  { key: 'airportFees', label: 'Airport fees', group: 'Money', align: 'right' },
  { key: 'waitTime', label: 'Wait time fee', group: 'Money', align: 'right' },
  { key: 'serviceFee', label: 'InDrive fee', group: 'InDrive', align: 'right' },
  { key: 'indriveServiceFeePercent', label: 'InDrive fee %', group: 'InDrive', align: 'right' },
  { key: 'indriveNetIncome', label: "After InDrive's fee", group: 'InDrive', align: 'right' },
  { key: 'indriveBalanceDeduction', label: 'Taken from InDrive balance', group: 'InDrive', align: 'right' },
  { key: 'paymentLineRollupMatch', label: 'Statement check', group: 'Uber', defaultOn: true },
  { key: 'pickup', label: 'Pickup', group: 'Places and times' },
  { key: 'dropoff', label: 'Dropoff', group: 'Places and times' },
  { key: 'pickupArea', label: 'Pickup area', group: 'Places and times' },
  { key: 'dropoffArea', label: 'Dropoff area', group: 'Places and times' },
  { key: 'requestTime', label: 'Request time', group: 'Places and times' },
  { key: 'dropoffTime', label: 'Dropoff time', group: 'Places and times' },
  { key: 'serviceCategory', label: 'Courier or ride', group: 'Places and times' },
  { key: 'earningsPerKm', label: 'Earnings per km', group: 'More', align: 'right' },
  { key: 'speed', label: 'Speed', group: 'More', align: 'right' },
  { key: 'efficiencyScore', label: 'Efficiency', group: 'More', align: 'right' },
  { key: 'batchSource', label: 'Where it came from', group: 'More' },
];

export const DEFAULT_TRIP_COLUMNS = TRIP_COLUMNS.filter((c) => c.defaultOn).map((c) => c.key);
export const COLUMN_GROUPS: TripColumn['group'][] = ['Basics', 'Money', 'InDrive', 'Uber', 'Places and times', 'More'];

const BY_KEY = new Map(TRIP_COLUMNS.map((c) => [c.key, c]));

/** Columns to draw: known ones in table order first, then any extra keys the admin turned on. */
export function orderColumns(keys: string[], labelFor?: (key: string) => string | undefined): TripColumn[] {
  const on = new Set(keys);
  const known = TRIP_COLUMNS.filter((c) => on.has(c.key));
  const extra = keys
    .filter((k) => !BY_KEY.has(k))
    .map((k) => ({ key: k, label: labelFor?.(k) || k, group: 'More' as const }));
  return [...known, ...extra];
}

const STORE = 'roam_trips_tab_columns_v1';

export function loadColumnKeys(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (Array.isArray(raw) && raw.length > 0) return raw.map(String);
  } catch {
    /* ignore */
  }
  return [...DEFAULT_TRIP_COLUMNS];
}

export function saveColumnKeys(keys: string[]): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(keys));
  } catch {
    /* ignore */
  }
}

// ── Formatters ──────────────────────────────────────────────────────────

/** The trip's calendar day in Jamaica (the day the server pages and counts by). */
export function jamaicaDay(iso: string | undefined | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export function whenParts(iso: string | undefined | null): { day: string; time: string } {
  if (!iso) return { day: '—', time: '' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { day: String(iso).slice(0, 10), time: '' };
  return {
    day: d.toLocaleDateString('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }),
    time: d.toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true }),
  };
}

/** "MARLON REID" → "Marlon Reid". */
export function personName(name: string | undefined | null): string {
  const s = String(name || '').trim();
  if (!s) return 'Unknown driver';
  if (s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

export function initials(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?';
}

export function isCancelled(t: Pick<Trip, 'status'>): boolean {
  return String(t.status || '').toLowerCase() === 'cancelled';
}

/** "Cancelled by rider" when we know who, else "Cancelled". */
export function statusLabel(t: Trip & { cancelActor?: string }): string {
  if (!isCancelled(t)) return String(t.status || '—');
  const who = String(t.cancelledBy || t.cancelActor || '').toLowerCase();
  if (who === 'rider' || who === 'passenger') return 'Cancelled by rider';
  if (who === 'driver') return 'Cancelled by driver';
  return 'Cancelled';
}

export function isCourier(t: Pick<Trip, 'serviceCategory'>): boolean {
  return String(t.serviceCategory || '').toLowerCase() === 'courier';
}

export function platformName(p: string | undefined | null): string {
  const v = String(p || '').trim();
  if (/^goride$/i.test(v)) return 'Roam';
  return v || '—';
}

export function minutesLabel(min: number | undefined | null): string {
  const v = Number(min);
  if (!Number.isFinite(v) || v <= 0) return '—';
  if (v >= 60) return `${Math.floor(v / 60)} h ${Math.round(v % 60)} min`;
  return `${Math.round(v)} min`;
}

export function kmLabel(km: number | undefined | null): string {
  const v = Number(km);
  if (km == null || !Number.isFinite(v)) return '—';
  return `${v.toLocaleString('en-US', { maximumFractionDigits: 1 })} km`;
}

/** A trip's own km: an estimate says so, and a trip the phone could not follow is not 0 km. */
export function tripKmLabel(trip: Pick<Trip, 'distance' | 'distanceEstimated'>): string {
  if (!trip.distanceEstimated) return kmLabel(trip.distance);
  return trip.distance ? `About ${kmLabel(trip.distance)}` : 'Not recorded';
}

/** Search box → driver ids whose name contains every typed word. */
export function driverIdsForSearch(text: string, drivers: Array<{ id: string; name: string }>): string[] | null {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  return drivers.filter((d) => words.every((w) => d.name.toLowerCase().includes(w))).map((d) => d.id);
}
