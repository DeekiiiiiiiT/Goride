import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Car, Flag, MapPin, Play, Plus, Timer, X, XCircle } from 'lucide-react';
import { InfoTip } from '../cockpit/InfoTip';
import { Screen } from '../frame/Screen';
import { TripSession, RoutePoint, TripStatus, TripStop } from '../../types/tripSession';
import { getCurrentPosition, reverseGeocode, createStop } from '../../utils/locationService';
import { readDriverGeolocationFix, promptDriverLocationAccess } from '../../utils/nativeLocationAccess';
import { distanceInfoOf, measureRoute, thinRoute, BLIND_SECONDS, type RouteGap, type TripDistanceInfo } from '../../utils/tripRoute';
import { hasTripRecorder } from '../../services/tripRecorder';
import { acceptTripRecordingDisclosure, hasAcceptedTripRecordingDisclosure } from '../../utils/driverLocationDisclosure';
import { useTripTracker } from '../../hooks/useTripTracker';
import { LeafletMap } from '../maps/LeafletMap';
import { toast } from 'sonner';
import { useOffline } from '../providers/OfflineProvider';
import { CancelTripDialog } from './CancelTripDialog';
import { TripRecordingDisclosure } from './TripRecordingDisclosure';
import { TripRecordingChip } from './TripRecordingChip';

interface TripTimerProps {
  onComplete: (data: {
    startTime: string; // HH:mm
    endTime: string; // HH:mm
    duration: number; // minutes
    startDate: string; // YYYY-MM-DD
    startLocation?: string;
    pickupCoords?: { lat: number; lon: number };
    endLocation?: string;
    dropoffCoords?: { lat: number; lon: number };
    route?: RoutePoint[];
    stops?: TripStop[]; // Phase 2: Multi-Stop Support
    totalWaitTime?: number; // Phase 2: Wait Time Tracking
    /** Km driven; left out when the phone never knew where it was. */
    distance?: number;
    /** Part of the route is missing, so the distance is an estimate. */
    distanceEstimated: boolean;
    distanceInfo: TripDistanceInfo;
    /** The missing stretches, for the road distance before the first send. */
    roadGaps?: RouteGap[];
    isOffline?: boolean;
    /** P1.3: fixed at Start. */
    tripId: string;
    startedAt: string;
    vehicleId: string | null;
  }) => void;
  /** The driver's car when the trip starts (saved with the trip). */
  vehicleId?: string | null;
  /** "Toyota Roomy 2019 · 5138KT" for the Start Trip sheet (saved copy; hidden when unknown). */
  carLabel?: string | null;
  /** Closes the Start Trip sheet (only before the trip starts). */
  onClose?: () => void;
}

const STORAGE_KEY = 'current_trip_session';
/** Survives Complete until Save succeeds — prevents losing the trip if fare sheet is closed. */
export const PENDING_FARE_STORAGE_KEY = 'pending_fare_trip';

/** Points saved with the trip: an hour's drive keeps one about every 20 seconds. */
const SAVED_ROUTE_POINTS = 200;
/** Points kept with the running session (a browser has no recorder file to read back). */
const SESSION_ROUTE_POINTS = 300;
/** A recorded point this new is where the trip ended; no need to wait for another. */
const FRESH_END_MS = 20_000;
const END_MAX_ACCURACY_M = 200;

/** Where the car is now, or null when the phone can't say within 10 seconds. */
async function locationNow(): Promise<{ lat: number; lon: number } | null> {
  const fix = await Promise.race([
    readDriverGeolocationFix({ enableHighAccuracy: true, timeout: 8_000, maximumAge: 5_000 }),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
  ]).catch(() => null);
  if (!fix || fix.lat == null || fix.lng == null || (fix.accuracy ?? 0) > END_MAX_ACCURACY_M) return null;
  return { lat: fix.lat, lon: fix.lng };
}

const formatElapsedTime = (totalSeconds: number) => {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (num: number) => num.toString().padStart(2, '0');
  
  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
};

const getOrdinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

export function TripTimer({ onComplete, vehicleId: vehicleAtHand = null, carLabel = null, onClose }: TripTimerProps) {
  // P1.3: the trip id and car are fixed at Start and survive an app kill (saved in the session).
  const tripIdRef = useRef<string | null>(null);
  const tripVehicleRef = useRef<string | null>(null);
  const { isOnline } = useOffline();
  const [tripStatus, setTripStatus] = useState<TripStatus>('IDLE');
  const [stops, setStops] = useState<TripStop[]>([]);
  const [currentStop, setCurrentStop] = useState<TripStop | null>(null);
  
  const [isStarting, setIsStarting] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  const [isArriving, setIsArriving] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [disclosureOpen, setDisclosureOpen] = useState(false);
  /** What Agree on the recording notice goes on with; null = start the trip. */
  const afterNoticeRef = useRef<(() => void) | null>(null);
  const [startTime, setStartTime] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [waitSeconds, setWaitSeconds] = useState(0);
  const [startLocation, setStartLocation] = useState<string | null>(null);
  const [startCoords, setStartCoords] = useState<{ lat: number; lon: number } | null>(null);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  const isActive = tripStatus !== 'IDLE';

  // Tracking Hook
  const { route, state: trackingState, currentLocation, start: startTracking, readAll, finish: finishTracking } = useTripTracker();

  // Defer restore so login paint and taps are not blocked by large route JSON.parse
  useEffect(() => {
    let cancelled = false;

    const restoreSession = () => {
    const storedSession = localStorage.getItem(STORAGE_KEY);
    if (storedSession) {
      try {
        const session: TripSession = JSON.parse(storedSession);
        if (cancelled) return;
        
        // P1.3: an old trip is never thrown away silently; the driver finishes or cancels it.
        const now = Date.now();
        const ageHours = (now - session.startTime!) / (1000 * 60 * 60);
        if (ageHours > 24) {
          toast.warning('This trip is old. Finish or cancel it before starting another.', { duration: 10000 });
        }
        tripIdRef.current = session.tripId || crypto.randomUUID();
        tripVehicleRef.current = session.vehicleId ?? null;

        const isActiveSession = session.isActive || (session.status && session.status !== 'IDLE');

        if (isActiveSession && session.startTime) {
          setStartTime(session.startTime);
          
          // Restore status with legacy fallback
          setTripStatus(session.status || 'DRIVING');
          
          // Restore stops data
          setStops(session.stops || []);
          setCurrentStop(session.currentStop || null);

          setStartLocation(session.startLocation);
          setStartCoords(session.startCoords);
          
          // Always carry on recording, also when no point was saved yet.
          const resume = () => void startTracking({ tripId: tripIdRef.current!, startedAt: session.startTime! }, session.route ?? []);
          if (hasTripRecorder() && !hasAcceptedTripRecordingDisclosure()) {
            // Started on an app version from before the recorder: the notice comes first here too.
            afterNoticeRef.current = resume;
            setDisclosureOpen(true);
          } else {
            resume();
          }
          
          // Calculate elapsed time immediately so we don't start at 0
          const seconds = Math.floor((now - session.startTime) / 1000);
          setElapsedSeconds(seconds);
        }
      } catch (error) {
        console.error("Failed to parse trip session", error);
        localStorage.removeItem(STORAGE_KEY);
      }
    }
    };

    const frame = requestAnimationFrame(restoreSession);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, []);

  // Debounce session writes — skip while cancel confirm is open; cap route size for mobile
  useEffect(() => {
    if (!isActive || !startTime || cancelDialogOpen) return;

    // Thinned, never cut: cutting lost the start of a long trip.
    const routeForStorage = thinRoute(route, SESSION_ROUTE_POINTS);

    const session: TripSession = {
      isActive,
      status: tripStatus,
      startTime,
      startLocation,
      startCoords,
      vehicleId: tripVehicleRef.current,
      tripId: tripIdRef.current ?? undefined,
      route: routeForStorage,
      stops,
      currentStop,
    };

    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
      } catch (e) {
        console.warn('Failed to persist trip session', e);
      }
    }, 400);

    return () => window.clearTimeout(timer);
  }, [route, isActive, tripStatus, startTime, startLocation, startCoords, stops, currentStop, cancelDialogOpen]);

  // Timer interval — paused while cancel confirm is open (stops re-render storm)
  useEffect(() => {
    if (isActive && startTime && !cancelDialogOpen) {
      intervalRef.current = setInterval(() => {
        const now = Date.now();
        const seconds = Math.floor((now - startTime) / 1000);
        setElapsedSeconds(seconds);
        
        if (tripStatus === 'WAITING' && currentStop) {
           setWaitSeconds(Math.floor((now - currentStop.arrivalTime) / 1000));
        } else {
           setWaitSeconds(0);
        }
      }, 1000);
    } else {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, [isActive, startTime, tripStatus, currentStop, cancelDialogOpen]);

  // Phase 3: Stop Handlers
  const handleArriveAtStop = async () => {
    if (isArriving) return;
    setIsArriving(true);
    try {
      const position = await getCurrentPosition();
      const address = await reverseGeocode(position.latitude, position.longitude);
      
      const stop = createStop(address, { lat: position.latitude, lon: position.longitude });
      
      setCurrentStop(stop);
      setTripStatus('WAITING');
      toast.info("Arrived at stop. Wait timer started.");
    } catch (error) {
      console.error("Failed to record stop:", error);
      
      // Fallback logic
      let fallbackLat = 0;
      let fallbackLon = 0;
      
      if (currentLocation) {
          fallbackLat = currentLocation.lat;
          fallbackLon = currentLocation.lon;
      }
      
      const fallbackStop = createStop("Location Unknown", { lat: fallbackLat, lon: fallbackLon });
      
      setCurrentStop(fallbackStop);
      setTripStatus('WAITING');
      toast.warning("GPS check failed, using approximate location.");
    } finally {
      setIsArriving(false);
    }
  };

  const handleResumeTrip = async () => {
    if (!currentStop) return;

    const now = Date.now();
    const durationSeconds = Math.floor((now - currentStop.arrivalTime) / 1000);
    
    const finalizedStop: TripStop = {
        ...currentStop,
        departureTime: now,
        durationSeconds: durationSeconds,
        isOverThreshold: durationSeconds > 120
    };

    setStops(prev => [...prev, finalizedStop]);
    setCurrentStop(null);
    setTripStatus('DRIVING');
    toast.success(`Stop completed. Duration: ${formatElapsedTime(durationSeconds)}`);
  };

  const startTrip = async () => {
    if (hasTripRecorder() && !hasAcceptedTripRecordingDisclosure()) {
      setDisclosureOpen(true);
      return;
    }
    setIsStarting(true);
    const now = Date.now();
    tripIdRef.current = crypto.randomUUID();
    tripVehicleRef.current = vehicleAtHand ?? null;

    const tripId = tripIdRef.current;
    const session: TripSession = {
      isActive: true,
      status: 'DRIVING',
      startTime: now,
      startLocation: null,
      startCoords: null,
      vehicleId: tripVehicleRef.current,
      tripId: tripIdRef.current,
      route: [],
      stops: [],
      currentStop: null
    };

    // The trip and its recording begin with the tap: the driver may lock the phone or open Maps right after.
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    setStartTime(now);
    setStartLocation(null);
    setStartCoords(null);
    setTripStatus('DRIVING');
    setElapsedSeconds(0);
    setWaitSeconds(0);
    setStops([]);
    setCurrentStop(null);

    setIsStarting(false);
    toast.success("Trip started");

    await startTracking({ tripId, startedAt: now });
    const place = await locationNow();
    // The trip may be over already.
    if (tripIdRef.current !== tripId) return;
    if (!place) {
      toast.warning("Can't find your location yet.");
      return;
    }
    // Found late (GPS off at the start): that is not where the trip began.
    if (Date.now() - now > 90_000) return;
    setStartCoords(place);
    // No signal: the driver sees a plain name; the GPS point is kept for later.
    const address = await reverseGeocode(place.lat, place.lon).catch(() => 'Start point (GPS)');
    if (tripIdRef.current === tripId) setStartLocation(address);
  };

  // Recording goes on behind the question: "Keep trip" must not leave a hole.
  const cancelTrip = () => setCancelDialogOpen(true);
  const dismissCancelDialog = useCallback(() => setCancelDialogOpen(false), []);

  const confirmCancelTrip = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setCancelDialogOpen(false);
    localStorage.removeItem(STORAGE_KEY);
    tripIdRef.current = null;
    afterNoticeRef.current = null;
    void finishTracking();
    setTripStatus('IDLE');
    setStartTime(null);
    setElapsedSeconds(0);
    setWaitSeconds(0);
    setStartLocation(null);
    setStartCoords(null);
    setStops([]);
    setCurrentStop(null);
    setIsStarting(false);
    setIsStopping(false);
    toast.info('Trip cancelled');
    // Back to Home: the Start Trip sheet left open is one tap from a new trip by mistake.
    onClose?.();
  }, [finishTracking, onClose]);

  const stopTrip = async () => {
    if (!startTime || isStopping) return;

    setIsStopping(true);
    try {
      let finalStops = [...stops];
      if (tripStatus === 'WAITING' && currentStop) {
        const now = Date.now();
        const durationSeconds = Math.floor((now - currentStop.arrivalTime) / 1000);
        finalStops.push({
          ...currentStop,
          departureTime: now,
          durationSeconds,
          isOverThreshold: durationSeconds > 120,
        });
      }

      const endTimeMs = Date.now();
      const durationMinutes = Math.max(1, Math.ceil((endTimeMs - startTime) / 60_000));

      // The whole route, with what the phone recorded while the app was away, and where the car is now.
      const tripId = tripIdRef.current;
      const points = await readAll();
      const lastPoint = points[points.length - 1];
      const end = lastPoint && endTimeMs - lastPoint.timestamp < FRESH_END_MS ? lastPoint : await locationNow();
      // Signed out or cancelled while the phone was looking: the trip must not come back.
      if (tripIdRef.current !== tripId) return;
      const measured = measureRoute({ points, startedAt: startTime, endedAt: endTimeMs, start: startCoords, end });

      const startObj = new Date(startTime);
      const endObj = new Date(endTimeMs);
      const formatTime = (date: Date) =>
        date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
      const formatDate = (date: Date) => {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
      };

      const finalStartCoords =
        startCoords ??
        (points[0] ? { lat: points[0].lat, lon: points[0].lon } : undefined);
      const finalStartLocation =
        startLocation ??
        (finalStartCoords
          ? `Lat: ${finalStartCoords.lat.toFixed(5)}, Lon: ${finalStartCoords.lon.toFixed(5)}`
          : undefined);

      // An old point is not where the trip ended: then the end stays unknown.
      const endAt = end ?? (lastPoint && endTimeMs - lastPoint.timestamp < BLIND_SECONDS * 1000 ? lastPoint : null);
      const endCoordsObj = endAt ? { lat: endAt.lat, lon: endAt.lon } : undefined;

      const endLocationStr = endCoordsObj
        ? `Lat: ${endCoordsObj.lat.toFixed(5)}, Lon: ${endCoordsObj.lon.toFixed(5)}`
        : undefined;

      const routeForSave = thinRoute(points, SAVED_ROUTE_POINTS);

      const geocodeParts: string[] = [];
      if (!startLocation && finalStartCoords) geocodeParts.push('Pickup: pending geocode');
      if (endCoordsObj && !endLocationStr?.includes(',')) {
        geocodeParts.push('Dropoff: pending geocode');
      }
      const geocodeError = geocodeParts.length > 0 ? geocodeParts.join(' | ') : undefined;

      const tripData = {
        startTime: formatTime(startObj),
        endTime: formatTime(endObj),
        duration: durationMinutes,
        startDate: formatDate(startObj),
        startLocation: finalStartLocation,
        pickupCoords: finalStartCoords,
        endLocation: endLocationStr,
        dropoffCoords: endCoordsObj,
        route: routeForSave,
        stops: finalStops,
        totalWaitTime: finalStops.reduce((acc, stop) => acc + stop.durationSeconds, 0),
        distance: measured.distanceKm ?? undefined,
        distanceEstimated: measured.estimated,
        distanceInfo: distanceInfoOf(measured),
        roadGaps: measured.gaps.length > 0 ? measured.gaps : undefined,
        isOffline: !isOnline,
        resolutionMethod: 'pending' as const,
        resolutionTimestamp: undefined,
        geocodeError,
        tripId: tripIdRef.current || crypto.randomUUID(),
        startedAt: startObj.toISOString(),
        vehicleId: tripVehicleRef.current,
      };

      // Persist fare draft before wiping live session so Cancel/crash can still recover.
      try {
        localStorage.setItem(
          PENDING_FARE_STORAGE_KEY,
          JSON.stringify({
            date: tripData.startDate,
            time: tripData.startTime,
            endTime: tripData.endTime,
            duration: tripData.duration,
            pickupLocation: tripData.startLocation,
            endLocation: tripData.endLocation,
            pickupCoords: tripData.pickupCoords,
            dropoffCoords: tripData.dropoffCoords,
            route: tripData.route,
            stops: tripData.stops,
            totalWaitTime: tripData.totalWaitTime,
            distance: tripData.distance,
            distanceEstimated: tripData.distanceEstimated,
            distanceInfo: tripData.distanceInfo,
            roadGaps: tripData.roadGaps,
            isOffline: tripData.isOffline,
            resolutionMethod: tripData.resolutionMethod,
            geocodeError: tripData.geocodeError,
            tripId: tripData.tripId,
            startedAt: tripData.startedAt,
            vehicleId: tripData.vehicleId,
          }),
        );
      } catch (persistErr) {
        console.warn('Failed to persist pending fare trip', persistErr);
      }

      localStorage.removeItem(STORAGE_KEY);
      tripIdRef.current = null;
      void finishTracking();
      setTripStatus('IDLE');
      setStartTime(null);
      setElapsedSeconds(0);
      setWaitSeconds(0);
      setStartLocation(null);
      setStartCoords(null);
      setStops([]);
      setCurrentStop(null);
      setIsStopping(false);

      requestAnimationFrame(() => {
        onComplete(tripData);
        toast.info('Enter the fare you received to save this trip.');
      });
    } catch (error) {
      console.error('Failed to complete trip', error);
      toast.error('Could not complete trip. Please try again.');
      setIsStopping(false);
    }
  };

  // Start Trip sheet: focus moves into it and Escape closes it (only before the trip starts).
  // (useEffect sits above the early return so hook order never changes.)
  const startSheetRef = useRef<HTMLElement>(null);
  const showStartSheet = !isActive;
  // Once, on opening: not on every Home refresh, that took the focus back from the recording notice.
  useEffect(() => {
    if (showStartSheet) startSheetRef.current?.focus();
  }, [showStartSheet]);
  useEffect(() => {
    if (!showStartSheet) return;
    const onKey = (e: KeyboardEvent) => {
      // defaultPrevented: the (i) tooltip already used this Escape to close itself.
      if (e.key === 'Escape' && !e.defaultPrevented && !isStarting) onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showStartSheet, isStarting, onClose]);

  const recordingNotice = (
    <TripRecordingDisclosure
      open={disclosureOpen}
      onAccept={() => {
        acceptTripRecordingDisclosure();
        setDisclosureOpen(false);
        const next = afterNoticeRef.current ?? (() => void startTrip());
        afterNoticeRef.current = null;
        next();
      }}
      onDecline={() => setDisclosureOpen(false)}
    />
  );

  if (!isActive) {
    // Stitch start_trip_manual_trip_sheet: a bottom sheet over Home.
    return (
      <div className="flex h-full flex-col justify-end bg-black/55 backdrop-blur-sm">
        <button type="button" aria-label="Close" tabIndex={-1} className="min-h-0 flex-1" onClick={onClose} />
        <section
          ref={startSheetRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="start-trip-title"
          className="ck-canvas mx-auto w-full max-w-lg rounded-t-3xl outline-none border-t border-[var(--ck-glass-border)] px-5 pb-[max(1rem,var(--safe-b))] pt-3"
        >
          <div className="mx-auto h-1.5 w-12 rounded-full bg-[var(--ck-raised-border)]" aria-hidden />
          <div className="mt-2 flex justify-end">
            <button type="button" onClick={onClose} aria-label="Close" className="flex h-12 w-12 items-center justify-center rounded-full ck-text">
              <X className="h-6 w-6" aria-hidden />
            </button>
          </div>
          <div className="flex items-center gap-4">
            <span
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border bg-[var(--ck-chip-active-bg)] ck-accent shadow-[0_0_20px_rgba(0,168,107,0.25)]"
              style={{ borderColor: 'color-mix(in srgb, var(--ck-mint) 45%, transparent)' }}
              aria-hidden
            >
              <Flag className="h-7 w-7" />
            </span>
            <div className="min-w-0">
              <h2 id="start-trip-title" className="ck-head text-[28px] font-extrabold leading-tight ck-text">
                Start Trip
              </h2>
              <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-[var(--ck-glass-border)] pl-3 text-[13px] ck-text">
                <Flag className="h-4 w-4 ck-accent" aria-hidden />
                Manual trip
                <InfoTip label="About manual trips" text="For walk-up trips you take yourself. Goes to Fleet Settlement, not Roam trip earnings." />
              </span>
            </div>
          </div>
          <div className="ck-glass mt-5 p-4">
            {carLabel ? (
              <div className="flex items-center gap-3 border-b border-[var(--ck-glass-border)] pb-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--ck-glass-border)] bg-[var(--ck-raised)] ck-accent" aria-hidden>
                  <Car className="h-5 w-5" />
                </span>
                <span className="text-[16px] ck-text">{carLabel}</span>
              </div>
            ) : null}
            <div className={`flex items-center justify-between text-[15px] ck-text ${carLabel ? 'pt-3' : ''}`}>
              <span className="flex items-center gap-2">
                <MapPin className="h-5 w-5 ck-accent" aria-hidden />0 stops
              </span>
              <span className="flex items-center gap-2">
                <Timer className="h-5 w-5 ck-accent" aria-hidden />
                Timer ready
              </span>
            </div>
          </div>
          <button type="button" onClick={() => void startTrip()} disabled={isStarting} className="ck-btn ck-btn-primary mt-5 w-full">
            {isStarting ? 'Starting…' : 'Start trip'}
          </button>
        </section>
        {recordingNotice}
      </div>
    );
  }

  // Stitch manual_trip_in_progress_timing_hud. Waiting / wait limit change only the dial words.
  const waiting = tripStatus === 'WAITING';
  const overLimit = waiting && waitSeconds > 120;
  const dialSeconds = waiting ? waitSeconds : elapsedSeconds;
  const dialWord = waiting ? (overLimit ? 'Wait limit passed' : 'Waiting at stop') : 'Trip in progress';
  const dialColor = overLimit ? 'var(--ck-danger)' : waiting ? 'var(--ck-gold)' : 'var(--ck-mint)';
  // One lap of the dial = 1 hour of trip (or 2 minutes of waiting, the wait limit).
  const lap = waiting ? Math.min(1, waitSeconds / 120) : (elapsedSeconds % 3600) / 3600;
  const R = 92;
  const C = 2 * Math.PI * R;
  const lastStop = stops.length > 0 ? stops[stops.length - 1] : null;

  return (
    <div className="ck-canvas flex h-full min-h-0 flex-col">
      {recordingNotice}
      <Screen
        standalone
        layer={120}
        title="Manual trip"
        step={startTime ? `Started ${new Date(startTime).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : undefined}
        onBack={null}
        bodyClassName="gap-3"
        footer={
            <div
              className="space-y-3"
              role="toolbar"
              aria-label="Trip controls"
              aria-hidden={cancelDialogOpen}
            >
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={cancelTrip}
                  disabled={isStopping || cancelDialogOpen}
                  className="ck-btn gap-2 border bg-transparent font-semibold text-[var(--ck-danger)]"
                  style={{ borderColor: 'color-mix(in srgb, var(--ck-danger) 45%, transparent)' }}
                >
                  <XCircle className="h-5 w-5" aria-hidden />
                  Cancel trip
                </button>
                {waiting ? (
                  <button type="button" onClick={() => void handleResumeTrip()} className="ck-btn ck-btn-secondary gap-2">
                    <Play className="h-5 w-5 ck-accent" aria-hidden />
                    Resume trip
                  </button>
                ) : (
                  <button type="button" onClick={() => void handleArriveAtStop()} disabled={isArriving} className="ck-btn ck-btn-secondary gap-2">
                    <Plus className="h-5 w-5 ck-accent" aria-hidden />
                    {isArriving ? 'Finding you…' : 'Add stop'}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => void stopTrip()}
                disabled={isStopping || cancelDialogOpen}
                className="ck-btn ck-btn-primary w-full"
              >
                {isStopping ? 'Finishing…' : 'Complete trip'}
              </button>
            </div>
        }
      >
        <div className="flex flex-col items-center py-2">
          <div className="relative h-52 w-52">
            <svg viewBox="0 0 200 200" className="h-full w-full -rotate-[225deg]" aria-hidden>
              <circle cx="100" cy="100" r={R} fill="none" stroke="var(--ck-track)" strokeWidth="5" strokeLinecap="round" strokeDasharray={`${C * 0.75} ${C}`} />
              <circle
                cx="100"
                cy="100"
                r={R}
                fill="none"
                stroke={dialColor}
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={`${C * 0.75 * lap} ${C}`}
                style={{ filter: 'drop-shadow(0 0 6px rgba(133,248,196,0.45))' }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center" role="timer" aria-live="off">
              <span className="ck-num text-[40px] font-extrabold leading-none" style={{ color: waiting ? dialColor : undefined }}>
                <span className={waiting ? '' : 'ck-text'}>{formatElapsedTime(dialSeconds)}</span>
              </span>
              <span className="mt-2 text-[14px] ck-muted">{dialWord}</span>
              {waiting ? <span className="ck-num mt-1 text-[12px] ck-helper">Trip {formatElapsedTime(elapsedSeconds)}</span> : null}
            </div>
          </div>
        </div>

        <div className="relative isolate shrink-0">
          <div role="img" aria-label="Live route map" className="ck-glass h-36 overflow-hidden rounded-2xl">
            <LeafletMap
              route={route}
              currentLocation={currentLocation}
              startMarker={startCoords}
              height="100%"
              routeColor="#85f8c4"
            />
          </div>
          <TripRecordingChip state={trackingState} onTurnOn={() => void promptDriverLocationAccess()} />
        </div>

        {lastStop ? (
          <div className="ck-glass flex min-h-14 items-center gap-3 px-4 py-3">
            <MapPin className="h-5 w-5 shrink-0 ck-accent" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-[15px] ck-text">
              {getOrdinal(stops.length)} stop: {lastStop.location.split(',')[0]}
            </span>
            {lastStop.isOverThreshold ? <span className="shrink-0 text-xs font-semibold text-[var(--ck-danger)]">Long stop</span> : null}
          </div>
        ) : null}
      </Screen>

      <CancelTripDialog open={cancelDialogOpen} onGoBack={dismissCancelDialog} onConfirm={confirmCancelTrip} />
    </div>
  );
}
