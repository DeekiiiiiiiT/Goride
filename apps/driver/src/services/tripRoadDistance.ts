/**
 * A trip saved with a hole in its route: the road distance across the hole, asked once, just before the trip
 * is first sent (what is sent never changes after that). A road that can't be found keeps the estimate.
 */
import type { RouteGap, TripDistanceInfo } from '../utils/tripRoute';
import { withRoadKm } from '../utils/tripRoute';

export type TripWithGaps = Record<string, unknown> & {
  distance?: number;
  distanceInfo?: TripDistanceInfo;
  /** Only on the phone: taken off before the trip is sent. */
  roadGaps?: RouteGap[];
};

export const hasRoadGaps = (trip: Record<string, unknown>): trip is TripWithGaps =>
  Array.isArray((trip as TripWithGaps).roadGaps);

export async function settleRoadGaps(
  trip: TripWithGaps,
  roadKm: (gaps: RouteGap[]) => Promise<(number | null)[]>,
): Promise<Record<string, unknown>> {
  const { roadGaps, ...rest } = trip;
  if (!roadGaps?.length || !trip.distanceInfo) return rest;
  const r = withRoadKm(trip.distanceInfo, roadGaps, await roadKm(roadGaps));
  return { ...rest, distance: r.distanceKm, distanceInfo: r.info };
}
