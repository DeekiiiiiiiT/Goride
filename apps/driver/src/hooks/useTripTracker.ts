import { useCallback, useEffect, useRef, useState } from 'react';
import type { RoutePoint } from '../types/tripSession';
import { discardTripRecorder, hasTripRecorder, readTripRecorder, recorderStops, startTripRecorder } from '../services/tripRecorder';
import { MAX_ACCURACY_M, mergeRoute, metresBetween } from '../utils/tripRoute';

/** What the driver sees on the trip map. */
export type TripTrackingState = 'off' | 'finding' | 'recording' | 'location_off';

type Trip = { tripId: string; startedAt: number };

const READ_EVERY_MS = 3_000;
const RESTART_EVERY_MS = 15_000;
/** No new point for this long = not recording, whatever the phone says (it saves one every 30 s standing still). */
const SILENT_MS = 60_000;
const MIN_MOVE_M = 10;
const HEARTBEAT_MS = 30_000;

/**
 * The running trip's route. In the installed app the phone records it (also with the screen locked); here it is
 * only read, and read again when the app comes back. In a browser the page itself records.
 */
export function useTripTracker() {
  const [route, setRoute] = useState<RoutePoint[]>([]);
  const [state, setState] = useState<TripTrackingState>('off');

  const routeRef = useRef<RoutePoint[]>([]);
  const tripRef = useRef<Trip | null>(null);
  const nextRef = useRef(0);
  const readingRef = useRef<Promise<void> | null>(null);
  const restartedAtRef = useRef(0);
  /** recorderStops() when this trip began recording: a later stop (sign-out) is final. */
  const stopsRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const watchRef = useRef<number | null>(null);

  const add = useCallback((points: RoutePoint[]) => {
    const merged = mergeRoute(routeRef.current, points);
    if (merged === routeRef.current) return;
    routeRef.current = merged;
    setRoute(merged);
  }, []);

  const read = useCallback((): Promise<void> => {
    if (readingRef.current) return readingRef.current;
    const run = (async () => {
      const trip = tripRef.current;
      if (!trip) return;
      try {
        const r = await readTripRecorder(trip.tripId, nextRef.current);
        if (tripRef.current?.tripId !== trip.tripId) return;
        nextRef.current = r.next;
        add(r.points);
        if (!r.locationOn || !r.allowed) {
          setState('location_off');
        } else {
          const last = routeRef.current[routeRef.current.length - 1];
          setState(r.recording && last && Date.now() - last.timestamp < SILENT_MS ? 'recording' : 'finding');
        }
        // The phone stopped the recorder (memory, permission turned off and on): the open app starts it again.
        // Not after sign-out stopped it.
        if (!r.recording && r.allowed && stopsRef.current === recorderStops() && document.visibilityState === 'visible' && Date.now() - restartedAtRef.current > RESTART_EVERY_MS) {
          restartedAtRef.current = Date.now();
          await startTripRecorder(trip.tripId, trip.startedAt, false);
        }
      } catch (e) {
        console.warn('Trip recorder', (e as { code?: string })?.code ?? 'failed');
      }
    })().finally(() => {
      readingRef.current = null;
    });
    readingRef.current = run;
    return run;
  }, [add]);

  const stopHere = useCallback(() => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
    if (watchRef.current !== null) navigator.geolocation?.clearWatch(watchRef.current);
    watchRef.current = null;
  }, []);

  const watchInPage = useCallback(() => {
    if (!navigator.geolocation) {
      setState('location_off');
      return;
    }
    watchRef.current = navigator.geolocation.watchPosition(
      ({ coords, timestamp }) => {
        setState('recording');
        if (coords.accuracy > MAX_ACCURACY_M) return;
        const point: RoutePoint = {
          lat: coords.latitude,
          lon: coords.longitude,
          timestamp,
          accuracy: coords.accuracy,
          speed: coords.speed,
          heading: coords.heading,
        };
        const last = routeRef.current[routeRef.current.length - 1];
        if (!last || metresBetween(last, point) >= MIN_MOVE_M || timestamp - last.timestamp >= HEARTBEAT_MS) add([point]);
      },
      (err) => setState(err.code === err.PERMISSION_DENIED ? 'location_off' : 'finding'),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 5_000 },
    );
  }, [add]);

  /** Starts a trip, or carries on with one after the app was closed (`saved` = points kept with the session). */
  const start = useCallback(
    async (trip: Trip, saved: RoutePoint[] = []): Promise<void> => {
      stopHere();
      tripRef.current = trip;
      nextRef.current = 0;
      routeRef.current = mergeRoute([], saved);
      setRoute(routeRef.current);
      setState('finding');
      if (!hasTripRecorder()) {
        watchInPage();
        return;
      }
      restartedAtRef.current = Date.now();
      stopsRef.current = recorderStops();
      try {
        await startTripRecorder(trip.tripId, trip.startedAt, true);
      } catch (e) {
        // No permission, or too old: the trip goes on and its distance is marked as an estimate.
        console.warn('Trip recorder did not start', (e as { code?: string })?.code ?? '');
      }
      // Ended, or signed out, while the phone was still asking.
      const stopped = stopsRef.current !== recorderStops();
      if (stopped || tripRef.current?.tripId !== trip.tripId) {
        if (stopped || !tripRef.current) await discardTripRecorder(trip.tripId);
        return;
      }
      await read();
      if (tripRef.current?.tripId === trip.tripId && timerRef.current === null) {
        timerRef.current = window.setInterval(() => {
          if (document.visibilityState === 'visible') void read();
        }, READ_EVERY_MS);
      }
    },
    [read, stopHere, watchInPage],
  );

  /** Every point up to now, also those made while the app was away. */
  const readAll = useCallback(async (): Promise<RoutePoint[]> => {
    if (hasTripRecorder() && tripRef.current) {
      await readingRef.current;
      await read();
    }
    return routeRef.current;
  }, [read]);

  /** The trip is over (saved as a fare draft, or cancelled): recording stops and its points go. */
  const finish = useCallback(async (): Promise<void> => {
    const trip = tripRef.current;
    tripRef.current = null;
    stopHere();
    routeRef.current = [];
    setRoute([]);
    setState('off');
    if (trip) await discardTripRecorder(trip.tripId);
  }, [stopHere]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && hasTripRecorder() && tripRef.current) void read();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      // The page goes; the phone's recorder carries on.
      stopHere();
    };
  }, [read, stopHere]);

  return { route, state, currentLocation: route[route.length - 1] ?? null, start, readAll, finish };
}
