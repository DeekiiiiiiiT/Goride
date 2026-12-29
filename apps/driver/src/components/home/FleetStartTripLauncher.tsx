import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleStop, PlayCircle, ReceiptText } from 'lucide-react';
import { CockpitConfirm } from '../cockpit/CockpitConfirm';
import { useDriverProfileExtras } from '../../hooks/useDriverProfileExtras';
import { InfoTip } from '../cockpit/InfoTip';
import { toast } from 'sonner';
import { TripTimer, PENDING_FARE_STORAGE_KEY } from '../trips/TripTimer';
import { TripFareDialog, type TripFareInitialData } from '../trips/TripFareDialog';
import { useAuth } from '../../contexts/AuthContext';
import { useCurrentDriver } from '../../hooks/useCurrentDriver';
import { useDriver } from '../../contexts/DriverContext';
import {
  createManualTrip,
  ManualTripInput,
  resolveTripIdentity,
  withTripVehicle,
} from '../../utils/tripFactory';
import { useOffline } from '../providers/OfflineProvider';
import { discardTripRecorder } from '../../services/tripRecorder';

const TIMER_STORAGE_KEY = 'current_trip_session';

/** True when a live TripTimer session is persisted (crash / app-close recovery). */
function hasActiveTimerSession(): boolean {
  try {
    const raw = localStorage.getItem(TIMER_STORAGE_KEY);
    if (!raw) return false;
    const session = JSON.parse(raw) as { isActive?: boolean; status?: string; startTime?: number };
    if (!session.startTime) return false;
    // P1.3: an old trip still opens (the timer says it is old); it is never dropped silently.
    return session.isActive === true || (!!session.status && session.status !== 'IDLE');
  } catch {
    return false;
  }
}

function readPendingFareTrip(): TripFareInitialData | null {
  try {
    const raw = localStorage.getItem(PENDING_FARE_STORAGE_KEY);
    if (!raw) return null;
    const pending = JSON.parse(raw) as TripFareInitialData;
    if (!pending?.date || !pending?.time) return null;
    return pending;
  } catch {
    return null;
  }
}

function clearPendingFareTrip() {
  try {
    localStorage.removeItem(PENDING_FARE_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Fleet "Start Trip" on the mint home.
 * TEMPORARY Layer B bridge (walk-ups / offline) until passenger app is widely available.
 * Writes ONLY to fleet KV via createManualTrip → api.saveTrips — NEVER rides.ride_requests.
 * See docs/passenger-rides/MONEY_LEDGER_RULES.md
 * Controlled by driver_profiles.manual_start_trip_enabled (default on).
 */
export function FleetStartTripLauncher() {
  const { user } = useAuth();
  const { driverRecord } = useCurrentDriver();
  const { profile } = useDriver();
  const manualEnabled = profile?.manualStartTripEnabled !== false;

  const [sheetOpen, setSheetOpen] = useState(false);
  const [fareDialogOpen, setFareDialogOpen] = useState(false);
  const [tripInitialData, setTripInitialData] = useState<TripFareInitialData | undefined>(undefined);
  const [activeSession, setActiveSession] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const { addToQueue, isOnline } = useOffline();

  // Recovery: reopen live timer sheet and/or unsaved fare draft after restart.
  useEffect(() => {
    if (hasActiveTimerSession()) {
      setActiveSession(true);
      setSheetOpen(true);
    } else {
      // No trip is running: nothing may still be recording (a wiped page, a trip ended while the app closed).
      void discardTripRecorder();
    }
    const pending = readPendingFareTrip();
    if (pending) {
      setTripInitialData(pending);
      setFareDialogOpen(true);
    }
  }, []);

  // Closing mid-trip would unmount TripTimer and pause GPS route tracking,
  // corrupting distance. Block it — driver must Complete or Cancel first.
  const closeSheet = () => {
    if (hasActiveTimerSession()) {
      setActiveSession(true);
      toast.info('Trip in progress — tap Complete or Cancel to finish it first.');
      return;
    }
    setActiveSession(false);
    setSheetOpen(false);
  };

  // The car on the Start Trip sheet: the saved copy My Vehicle keeps (no server read from here).
  const { vehicle } = useDriverProfileExtras(driverRecord, user, { savedOnly: true });
  const carLabel = vehicle
    ? [
        [vehicle.make, vehicle.model, vehicle.year].filter(Boolean).join(' '),
        (vehicle.licensePlate as string | undefined) || (vehicle.plateNumber as string | undefined),
      ]
        .filter(Boolean)
        .join(' · ') || null
    : null;

  const defaultVehicleId =
    driverRecord?.assignedVehicleId || driverRecord?.vehicleId || driverRecord?.vehicle;

  const handleTimerComplete = (data: {
    startTime: string;
    endTime: string;
    duration: number;
    startDate: string;
    startLocation?: string;
    pickupCoords?: { lat: number; lon: number };
    endLocation?: string;
    dropoffCoords?: { lat: number; lon: number };
    route?: TripFareInitialData['route'];
    stops?: TripFareInitialData['stops'];
    totalWaitTime?: number;
    distance?: number;
    distanceEstimated?: boolean;
    distanceInfo?: TripFareInitialData['distanceInfo'];
    roadGaps?: TripFareInitialData['roadGaps'];
    isOffline?: boolean;
    tripId: string;
    startedAt: string;
    vehicleId: string | null;
  }) => {
    setTripInitialData({
      date: data.startDate,
      time: data.startTime,
      endTime: data.endTime,
      duration: data.duration,
      pickupLocation: data.startLocation,
      endLocation: data.endLocation,
      pickupCoords: data.pickupCoords,
      dropoffCoords: data.dropoffCoords,
      route: data.route,
      stops: data.stops,
      totalWaitTime: data.totalWaitTime,
      distance: data.distance,
      distanceEstimated: data.distanceEstimated,
      distanceInfo: data.distanceInfo,
      roadGaps: data.roadGaps,
      isOffline: data.isOffline,
      resolutionMethod: (data as { resolutionMethod?: TripFareInitialData['resolutionMethod'] })
        .resolutionMethod,
      geocodeError: (data as { geocodeError?: string }).geocodeError,
      tripId: data.tripId,
      startedAt: data.startedAt,
      vehicleId: data.vehicleId,
    });
    setFareDialogOpen(true);
  };

  /** Cancel/backdrop: confirm before discarding an unsaved completed trip. */
  const handleFareClose = () => {
    const stillPending = !!localStorage.getItem(PENDING_FARE_STORAGE_KEY);
    if (stillPending) {
      setDiscardOpen(true);
      return;
    }
    setTripInitialData(undefined);
    setFareDialogOpen(false);
    setActiveSession(false);
  };

  const confirmDiscard = () => {
    clearPendingFareTrip();
    setDiscardOpen(false);
    setTripInitialData(undefined);
    setFareDialogOpen(false);
    setActiveSession(false);
  };

  const handleManualTripSubmit = async (data: ManualTripInput) => {
    if (!user?.id) {
      toast.error('Please sign in again to save this trip');
      throw new Error('Not signed in');
    }
    try {
      const identity = resolveTripIdentity(user, driverRecord);
      // P1.3: the id and car fixed at Start; an older draft without one gets its id now, once.
      const tripId = tripInitialData?.tripId || crypto.randomUUID();
      const startedAt = tripInitialData?.startedAt || new Date(`${data.date}T${data.time}:00`).toISOString();
      const vehicleId = tripInitialData?.vehicleId || identity.vehicleId;
      const trip = {
        // The car the trip started with wins over today's car in the fare form.
        ...createManualTrip(
          tripInitialData?.vehicleId ? { ...data, vehicleId: tripInitialData.vehicleId } : withTripVehicle(data, vehicleId),
          identity.driverId,
          identity.driverName,
        ),
        id: tripId,
        capturedAt: startedAt,
        // Missing stretches: their road distance is asked just before the first send (OfflineProvider).
        ...(tripInitialData?.roadGaps?.length ? { roadGaps: tripInitialData.roadGaps } : {}),
      };
      await addToQueue(
        { type: 'SUBMIT_MANUAL_TRIP', payload: { trip: trip as unknown as Record<string, unknown> } },
        { id: tripId, capturedAt: new Date(startedAt).getTime() },
      );
      clearPendingFareTrip();
      toast.success('Saved on this phone', {
        description: isOnline ? 'Your trip is sending now.' : 'Your trip will go when you have signal.',
      });
      setTripInitialData(undefined);
      setFareDialogOpen(false);
      setActiveSession(false);
      setSheetOpen(false);
    } catch (e: unknown) {
      const err = e as Error;
      console.error('Failed to save manual trip', err);
      toast.error(err.message || "Couldn't save the trip on this phone. Try again.");
      throw err;
    }
  };

  if (!manualEnabled) {
    return null;
  }

  return (
    <>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="ck-btn ck-btn-secondary min-w-0 flex-1 justify-start gap-2.5 px-4"
          aria-label={activeSession ? 'Return to trip in progress' : 'Start a manual trip'}
        >
          {activeSession ? (
            <>
              <span className="relative flex h-2.5 w-2.5" aria-hidden>
                <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 motion-safe:animate-ping" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
              </span>
              Trip in progress
            </>
          ) : (
            <>
              <PlayCircle className="h-[22px] w-[22px] ck-accent" aria-hidden />
              Start Trip
            </>
          )}
        </button>
        {!activeSession ? (
          <InfoTip
            label="About Start Trip"
            text="For walk-up trips you take yourself. Goes to Fleet Settlement, not Roam trip earnings."
          />
        ) : null}
      </div>

      {sheetOpen &&
        createPortal(
          /* Above the bottom nav (z-40). Idle: the Start Trip bottom sheet; running: the full-screen timer. */
          <div className="fixed inset-0 z-[42] flex flex-col">
            <TripTimer onComplete={handleTimerComplete} vehicleId={defaultVehicleId ?? null} carLabel={carLabel} onClose={closeSheet} />
          </div>,
          document.body,
        )}

      <TripFareDialog
        open={fareDialogOpen}
        onClose={handleFareClose}
        initialData={tripInitialData}
        defaultVehicleId={defaultVehicleId}
        carLabel={carLabel}
        onSubmit={handleManualTripSubmit}
      />

      <CockpitConfirm
        open={discardOpen}
        title="Discard this trip?"
        rows={[
          { icon: ReceiptText, label: 'Fare not saved', tone: 'danger' },
          { icon: CircleStop, label: 'Manual trip ends' },
        ]}
        confirmLabel="Discard trip"
        keepLabel="Keep trip"
        onConfirm={confirmDiscard}
        onKeep={() => setDiscardOpen(false)}
      />
    </>
  );
}
