/**
 * Uber corrections: "trip fare adjust order" rows in the payments file.
 * When the trip is in the same upload the correction is added into that trip. When it is not, the row counts
 * on its own and the server books it (late_rows_forward.ts). These helpers tell the server which is which.
 */
import type { PaymentLedgerLine } from '@roam/types/paymentLedgerLine';
import { fleetCalendarDay, periodKeyFor } from '@roam/finance-core';
import type { Trip } from '../types/data';
import { uberRowCell } from './extractPaymentLedgerLines';
import {
  isUberTripFareAdjustOrderDescription,
  normalizeUberPaymentsTransactionDescription,
} from './uberTripFareAdjustOrder';

/** A payment row that pays for the trip itself, not a correction or a support payback. */
export function isOwnTripPaymentRow(row: Record<string, unknown>): boolean {
  const description = uberRowCell(row, 'Description');
  if (isUberTripFareAdjustOrderDescription(description)) return false;
  if (normalizeUberPaymentsTransactionDescription(description).startsWith('support adjustment')) return false;
  const earned = uberRowCell(row, 'Paid to you : Your earnings', 'Paid to you:Your earnings');
  return Math.abs(parseFloat(String(earned ?? '').replace(/[^0-9.-]/g, '')) || 0) > 0.004;
}

/** Trip times are kept in UTC, so a Sunday evening trip must be read on Jamaica's calendar. */
const dayOf = (trip: Pick<Trip, 'date'>): string => {
  const day = fleetCalendarDay(String(trip.date || ''));
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '';
};

/** The last trip day of the week that holds most of the upload's trips: the week the upload is for. */
function uploadWeekDay(trips: Trip[]): string | undefined {
  const weeks = new Map<string, { trips: number; last: string }>();
  for (const trip of trips) {
    const day = trip.correctionOnly ? '' : dayOf(trip);
    const week = day ? periodKeyFor(day) : null;
    if (!week) continue;
    const seen = weeks.get(week) ?? { trips: 0, last: day };
    weeks.set(week, { trips: seen.trips + 1, last: day > seen.last ? day : seen.last });
  }
  return [...weeks.values()].sort((a, b) => b.trips - a.trips || b.last.localeCompare(a.last))[0]?.last;
}

/**
 * Fills in, on each correction row, the day of its trip, and a day when the file's own date could not be
 * read (the upload's week, never the day it was uploaded). Marks on each trip the corrections inside it.
 */
export function fillCorrectionDetails(lines: PaymentLedgerLine[], trips: Trip[]): void {
  const corrections = lines.filter((l) => l.tripInUpload !== undefined);
  if (corrections.length === 0) return;
  const byId = new Map(trips.map((t) => [String(t.id || '').toLowerCase(), t]));
  const fallbackDay = uploadWeekDay(trips);
  for (const line of corrections) {
    if (!line.reportingDay && fallbackDay) line.reportingDay = fallbackDay;
    const trip = byId.get(String(line.tripId || '').toLowerCase());
    if (!line.tripInUpload || !trip) continue;
    line.tripDay = dayOf(trip) || undefined;
    if (Math.abs(line.earningsGross) < 0.005) continue;
    trip.foldedCorrections = [
      ...(trip.foldedCorrections ?? []),
      { key: line.idempotencyKey, earningsGross: line.earningsGross, fareBreakdown: { ...line.fareBreakdown } },
    ];
  }
}

/** Trips to save: a correction to an older trip is not a trip. */
export function withoutCorrectionOnlyTrips<T extends { correctionOnly?: boolean }>(trips: T[]): T[] {
  return trips.filter((t) => !t.correctionOnly);
}

/**
 * Week Reconciliation saves only the trips of one week. A correction to a trip from an earlier week has no
 * trip in that save, even when the file lists the trip, so it counts on its own. A later week's trip is saved
 * with its own week, correction included.
 */
export function correctionsForWeek(
  lines: PaymentLedgerLine[],
  weekKey: string,
  savedTrips: Array<Pick<Trip, 'id'>>,
): PaymentLedgerLine[] {
  const monday = weekKey.slice(0, 10);
  const saved = new Set(savedTrips.map((t) => String(t.id || '').toLowerCase()));
  return lines.map((l) =>
    l.tripInUpload && l.tripDay && l.tripDay < monday && !saved.has(String(l.tripId || '').toLowerCase())
      ? { ...l, tripInUpload: false }
      : l,
  );
}
