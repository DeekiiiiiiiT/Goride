import React, { useMemo, useState } from 'react';
import { MapPin, Navigation } from 'lucide-react';
import { buildDelegatedRiderListItems, isOpenDelegatedBooking } from '@roam/types/delegatedRide';
import type { RideRequestRow } from '@roam/types/rides';
import type { RoutePoint } from '../../types/tripSession';
import { LeafletMap } from '../maps/LeafletMap';
import { DriverGpsBadge } from './DriverGpsBadge';
import { pickupArrivalLabel } from './rideGeofenceClient';
import type { DriverRideLocationLive } from '../../services/ridesDriverEdge';
import { GracePeriodCountdown } from './GracePeriodCountdown';
import { DriverRideChatWrap } from './DriverRideChatWrap';
import { PickupArrivalCountdown } from './PickupArrivalCountdown';
import { DelegatedRidersPanel } from './DelegatedRidersPanel';
import { RideCancelSheet } from './RideCancelSheet';
import { RIDE_CANCEL_REASONS } from './rideCancelReasons';
import { HudCancelButton, HudContactRow, HudMap, HudNote, HudPage, HudTitle } from './RideHud';

type WaitTimeInfo = {
  wait_time_charge_enabled?: boolean;
  wait_time_grace_remaining_seconds?: number;
  wait_time_grace_expired?: boolean;
};

type Props = {
  ride: RideRequestRow;
  onAdvance: (
    status: RideRequestRow['status'],
    reason?: string,
    verificationPin?: string,
  ) => Promise<void>;
  trackingError?: string | null;
  gpsAccuracyM?: number | null;
  waitTimeInfo?: WaitTimeInfo | null;
  rideLocationLive?: DriverRideLocationLive | null;
};

function isValidCoord(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

function shortAddress(address: string | null | undefined): string {
  const trimmed = address?.trim();
  if (!trimmed) return 'Pickup location';
  const parts = trimmed.split(',').map((p) => p.trim());
  if (parts.length <= 2) return trimmed;
  return `${parts[0]}, ${parts[parts.length - 2]}`;
}

export function EnRoutePickupPanel({
  ride,
  onAdvance,
  trackingError,
  gpsAccuracyM,
  waitTimeInfo,
  rideLocationLive,
}: Props) {
  const [advancing, setAdvancing] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState<string>(RIDE_CANCEL_REASONS[0].value);

  const arrival = pickupArrivalLabel(ride, rideLocationLive?.distance_to_pickup_m);
  const atPickupZone = Boolean(ride.wait_time_started_at);

  const pickupAddress = shortAddress(ride.pickup_address);
  const pickupValid = isValidCoord(ride.pickup_lat, ride.pickup_lng);
  const delegated = isOpenDelegatedBooking(ride);
  const riderItems = useMemo(
    () => (delegated ? buildDelegatedRiderListItems(ride) : []),
    [delegated, ride],
  );

  const mapRoute = useMemo((): RoutePoint[] => {
    if (!pickupValid) return [];
    const now = Date.now();
    const points: RoutePoint[] = [];
    if (
      ride.last_driver_lat != null &&
      ride.last_driver_lng != null &&
      isValidCoord(ride.last_driver_lat, ride.last_driver_lng)
    ) {
      points.push({ lat: ride.last_driver_lat, lon: ride.last_driver_lng, timestamp: now });
    }
    points.push({ lat: ride.pickup_lat, lon: ride.pickup_lng, timestamp: now });
    return points;
  }, [
    pickupValid,
    ride.last_driver_lat,
    ride.last_driver_lng,
    ride.pickup_lat,
    ride.pickup_lng,
    ride.updated_at,
  ]);

  const runAdvance = async (status: RideRequestRow['status'], reason?: string) => {
    setAdvancing(true);
    try {
      await onAdvance(status, reason);
      setCancelOpen(false);
    } finally {
      setAdvancing(false);
    }
  };


  return (
    <DriverRideChatWrap ride={ride}>
      {(openChat, { unreadCount }) => (
        <HudPage
          footer={
            <button
              type="button"
              disabled={advancing}
              onClick={() => void runAdvance('driver_arrived_pickup')}
              className="ck-btn ck-btn-primary w-full"
            >
              {advancing ? 'Updating…' : "I've arrived"}
            </button>
          }
        >
          <HudTitle title="En route" chip="On the way" chipIcon={Navigation} />
          {trackingError ? <HudNote>{trackingError}</HudNote> : null}
          <HudMap label={`Route map: to pickup at ${pickupAddress}`}>
            {pickupValid ? (
              <LeafletMap
                height="100%"
                routeColor="#85f8c4"
                route={mapRoute.length > 1 ? mapRoute : []}
                startMarker={
                  mapRoute.length > 0
                    ? { lat: mapRoute[0].lat, lon: mapRoute[0].lon }
                    : { lat: ride.pickup_lat, lon: ride.pickup_lng }
                }
                endMarker={{ lat: ride.pickup_lat, lon: ride.pickup_lng }}
              />
            ) : (
              <div className="flex h-full min-h-[180px] items-center justify-center text-sm ck-muted">Map unavailable</div>
            )}
            <span className="pointer-events-auto absolute left-3 top-3 z-[500] rounded-full bg-[var(--ck-glass)] px-2 py-0.5 backdrop-blur-sm">
              <DriverGpsBadge accuracyMeters={gpsAccuracyM ?? null} />
            </span>
          </HudMap>

          {delegated ? <DelegatedRidersPanel riders={riderItems} /> : null}

          <div className="ck-glass flex items-center gap-4 p-4">
            <span
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-[3px] border-[var(--ck-mint)] ck-accent shadow-[0_0_14px_rgba(133,248,196,0.3)]"
              aria-hidden
            >
              <MapPin className="h-6 w-6" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider ck-muted">To pickup · {arrival.primary}</p>
              <p className="mt-1 text-[18px] font-semibold leading-snug ck-text">{pickupAddress}</p>
            </div>
          </div>

          <GracePeriodCountdown waitTimeInfo={waitTimeInfo} graceStartedAt={ride.wait_time_started_at} />
          {atPickupZone ? <PickupArrivalCountdown waitTimeStartedAt={ride.wait_time_started_at} /> : null}

          <HudContactRow onMessage={openChat} unreadCount={unreadCount} phone={delegated ? ride.guest_passenger_phone : null} />
          <HudCancelButton onClick={() => setCancelOpen(true)} disabled={advancing} />

          <RideCancelSheet
            open={cancelOpen}
            cancelReason={cancelReason}
            advancing={advancing}
            onReasonChange={setCancelReason}
            onClose={() => setCancelOpen(false)}
            onConfirm={() => void runAdvance('cancelled', cancelReason)}
          />
        </HudPage>
      )}
    </DriverRideChatWrap>
  );
}
