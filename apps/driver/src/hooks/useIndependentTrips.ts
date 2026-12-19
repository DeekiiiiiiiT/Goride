import { useCallback, useEffect, useState } from 'react';
import type { RideRequestRow } from '@roam/types/rides';
import { ridesDriverMyTrips } from '../services/ridesDriverEdge';
import { DAYS, useSavedBlock, useSavedBlockOrg, type SavedBlock } from './useSavedBlock';

const PAGE_SIZE = 25;

export function useIndependentTrips(enabled = true) {
  const [trips, setTrips] = useState<RideRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [total, setTotal] = useState(0);

  const refresh = useCallback(async (fetchAll = false) => {
    if (!enabled) return;
    setLoading(true);
    setError(null);
    try {
      const limit = fetchAll ? 100 : PAGE_SIZE;
      const { trips: rows, total: count } = await ridesDriverMyTrips({ page: 1, limit });
      setTrips(rows);
      setTotal(count);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load trips');
      setTrips([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    void refresh(false);
  }, [refresh]);

  useEffect(() => {
    const onTripCompleted = () => void refresh(false);
    const onTripsRefresh = () => void refresh(false);
    window.addEventListener('roam-driver-trip-completed', onTripCompleted);
    window.addEventListener('roam-driver-trips-refresh', onTripsRefresh);
    return () => {
      window.removeEventListener('roam-driver-trip-completed', onTripCompleted);
      window.removeEventListener('roam-driver-trips-refresh', onTripsRefresh);
    };
  }, [refresh]);

  const loadAll = useCallback(() => refresh(true), [refresh]);

  return { trips, loading, error, total, refresh, loadAll };
}

// -------------------------------------------------------------------------------------------
// Driver offline L2 (plan G2-05): Trip history is one saved block on this phone.
// -------------------------------------------------------------------------------------------

/** Plan 6: trip summaries from the last 8 weeks, at most 100 (the server's own page limit). */
export const SAVED_TRIP_WEEKS = 8;
export const SAVED_TRIP_LIMIT = 100;

export interface SavedTripList {
  trips: RideRequestRow[];
  total: number;
}

/** Plan 6: no GPS route or live position, and never the ride PIN, in a saved trip. */
function forSaving(t: RideRequestRow): RideRequestRow {
  const {
    route_polyline_encoded: _route,
    last_driver_lat: _lat,
    last_driver_lng: _lng,
    last_driver_heading: _heading,
    last_driver_location_at: _at,
    verification_pin: _pin,
    ...rest
  } = t;
  return rest;
}

function tripTime(t: RideRequestRow): number {
  const raw = t.completed_at ?? t.created_at;
  const ms = raw ? new Date(raw).getTime() : NaN;
  return Number.isNaN(ms) ? 0 : ms;
}

/** The driver's recent trips: the saved copy at once, then the server's answer replaces it whole. */
export function useSavedTrips(): SavedBlock<SavedTripList> {
  const org = useSavedBlockOrg();
  return useSavedBlock<SavedTripList>({
    screen: 'trip-history',
    org,
    maxAgeMs: 7 * DAYS,
    refreshEvents: ['roam-driver-trip-completed', 'roam-driver-trips-refresh'],
    fetcher: async () => {
      const { trips, total } = await ridesDriverMyTrips({ page: 1, limit: SAVED_TRIP_LIMIT });
      const from = Date.now() - SAVED_TRIP_WEEKS * 7 * DAYS;
      return { trips: trips.filter((t: RideRequestRow) => tripTime(t) >= from).slice(0, SAVED_TRIP_LIMIT).map(forSaving), total };
    },
  });
}
