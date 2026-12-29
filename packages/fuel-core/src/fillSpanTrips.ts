/**
 * The trips that belong to a week's odometer kilometres.
 *
 * A week's km run from the last fill before the week to the last fill in it (fillChain.ts), so
 * the trips set against those km must cover the same stretch. Picking trips by calendar week
 * left jobs done after the prior fill as "unexplained", and counted jobs done after the last
 * fill whose km only show on next week's odometer.
 */
import {
  applyFillClocks,
  resolveFillAt,
  resolveFillChainSpan,
  tripBelongsToFillSpan,
  type FillChainSpan,
  type PriorFill,
} from './fillChain.ts';
import { countsInFuelLogSpend, filterFuelOpsLogEntries, fuelOpsLiters } from './fuelOpsEligibility.ts';
import type { FuelEntry } from './fuelTypes.ts';
import { isEntryInInclusiveYmdRange } from './fuelWeekRange.ts';

/** The week's fills that carry an odometer reading, lowest reading first. */
export function fillsWithOdometer(entries: FuelEntry[]): FuelEntry[] {
  return filterFuelOpsLogEntries(entries || [])
    .filter((e) => countsInFuelLogSpend(e) && Number(e.odometer) > 0 && fuelOpsLiters(e) > 0)
    .sort((a, b) => (a.odometer || 0) - (b.odometer || 0));
}

export type WeekFillSpan = {
  chain: FillChainSpan;
  prior: PriorFill | null;
  priorAt: string;
  lastFillAt: string;
  /** A date-only fill was placed at the end of its day. */
  clockAssumed: boolean;
};

/** One car's fill-to-fill span for the week. `entries` are that car's fills in the week. */
export function resolveWeekFillSpan(entries: FuelEntry[], priorRaw: PriorFill | null): WeekFillSpan {
  const withOdo = fillsWithOdometer(entries);
  const priorClock = priorRaw?.at ? resolveFillAt({ date: priorRaw.at }) : null;
  const prior = priorRaw
    ? { odometer: priorRaw.odometer, at: priorClock?.at || priorRaw.at }
    : null;
  const last = withOdo[withOdo.length - 1];
  const clocked = applyFillClocks(filterFuelOpsLogEntries(entries || []));
  const lastClocked = last ? clocked.find((e) => e.id === last.id) : undefined;
  return {
    chain: resolveFillChainSpan({
      weekStartOdometer: Number(withOdo[0]?.odometer) || 0,
      weekEndOdometer: Number(last?.odometer) || 0,
      prior,
    }),
    prior,
    priorAt: String(prior?.at || ''),
    lastFillAt: String(lastClocked?.date || last?.date || ''),
    clockAssumed: clocked.some((e) => e.metadata?.clockAssumedEndOfDay) || !!priorClock?.assumedEndOfDay,
  };
}

/** Trips on that span. Without a prior fill the span is the calendar week, as before. */
export function tripsInWeekFillSpan<T extends { date?: string; requestTime?: string; dropoffTime?: string }>(
  trips: T[],
  span: Pick<WeekFillSpan, 'chain' | 'priorAt' | 'lastFillAt'>,
  week: { weekStart: string; weekEnd: string },
): T[] {
  if (span.chain.useChain && span.priorAt && span.lastFillAt) {
    return trips.filter((t) =>
      tripBelongsToFillSpan(t, { ...week, priorAt: span.priorAt, endAt: span.lastFillAt }));
  }
  return trips.filter((t) => isEntryInInclusiveYmdRange(t.date, week.weekStart, week.weekEnd));
}
