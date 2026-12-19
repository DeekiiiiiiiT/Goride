import React, { useMemo, useState } from 'react';
import { AlertTriangle, Banknote, CheckCircle2, Map as MapIcon, MessageSquare, Route } from 'lucide-react';
import { isCashRide } from '@roam/types/cashSettlementDisplay';
import type { RideRequestRow } from '@roam/types/rides';
import type { RoutePoint } from '../../types/tripSession';
import { openExternalNavigation } from '../../utils/rideNavigation';
import { LeafletMap } from '../maps/LeafletMap';
import { isValidMapCoord, toRoutePoint } from '../../utils/mapCoords';
import { RIDE_CANCEL_REASONS } from './rideCancelReasons';
import { RideCancelSheet } from './RideCancelSheet';
import { canCompleteTrip } from './rideGeofenceClient';
import { shouldCollectCashAtDropoff } from '../../lib/cashSettlementUi';
import { DriverRideChatWrap } from './DriverRideChatWrap';
import type { DriverRideLocationLive } from '../../services/ridesDriverEdge';
import { LiveTollBanner } from '@roam/toll-ui';
import { HudButton, HudMap, HudNote, HudPage, HudTitle } from './RideHud';
import { tripMoney } from '../cockpit/money';
import { formatDistanceLabel } from '../trips/tripDetailsUtils';

type Props = {
  ride: RideRequestRow;
  onAdvance: (
    status: RideRequestRow['status'],
    reason?: string,
    verificationPin?: string,
  ) => Promise<void>;
  trackingError?: string | null;
  gpsAccuracyM?: number | null;
  rideLocationLive?: DriverRideLocationLive | null;
};

function shortAddress(address: string | null | undefined): string {
  const trimmed = address?.trim();
  if (!trimmed) return 'Drop-off location';
  const parts = trimmed.split(',').map((p) => p.trim());
  if (parts.length <= 2) return trimmed;
  return `${parts[0]}, ${parts[parts.length - 2]}`;
}

export function OnTripPanel({ ride, onAdvance, trackingError, rideLocationLive }: Props) {
  const [advancing, setAdvancing] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState<string>(RIDE_CANCEL_REASONS[0].value);

  const completeReady = canCompleteTrip(ride);
  const useCashSettlement = shouldCollectCashAtDropoff(ride);
  const dropoffAddress = shortAddress(ride.dropoff_address);
  const mins =
    ride.duration_estimate_minutes != null && Number.isFinite(ride.duration_estimate_minutes)
      ? `${Math.max(1, Math.round(ride.duration_estimate_minutes))} min`
      : '';
  const facts = [mins, formatDistanceLabel(ride.distance_estimate_km)].filter(Boolean).join(' · ');
  const cash = isCashRide(ride);
  const tollTotalMinor =
    rideLocationLive?.actual_tolls_minor ?? Number(ride.actual_tolls_minor ?? 0);
  const currency = ride.currency ?? 'JMD';

  const mapRoute = useMemo((): RoutePoint[] => {
    const now = Date.now();
    const points: RoutePoint[] = [];
    const driverPt = toRoutePoint(ride.last_driver_lat, ride.last_driver_lng, now);
    const dropPt = toRoutePoint(ride.dropoff_lat, ride.dropoff_lng, now);
    if (driverPt) points.push(driverPt);
    if (dropPt) points.push(dropPt);
    return points;
  }, [
    ride.last_driver_lat,
    ride.last_driver_lng,
    ride.dropoff_lat,
    ride.dropoff_lng,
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



  const dropoffValid = isValidMapCoord(ride.dropoff_lat, ride.dropoff_lng);
  const navTarget = dropoffValid
    ? {
        lat: ride.dropoff_lat,
        lng: ride.dropoff_lng,
        address: ride.dropoff_address,
      }
    : null;

  return (
    <DriverRideChatWrap ride={ride}>
      {(openChat, { unreadCount }) => (
        <HudPage
          footer={
            <button
              type="button"
              disabled={advancing || !completeReady}
              onClick={() => void runAdvance(useCashSettlement ? 'awaiting_cash_settlement' : 'completed')}
              className="ck-btn ck-btn-primary w-full gap-2"
            >
              {useCashSettlement ? <Banknote className="h-5 w-5" aria-hidden /> : <CheckCircle2 className="h-5 w-5" aria-hidden />}
              {advancing
                ? useCashSettlement
                  ? 'Opening…'
                  : 'Completing…'
                : useCashSettlement
                  ? 'Collect payment'
                  : 'Complete trip'}
            </button>
          }
        >
          <HudTitle title="On the way to drop-off" icon={Route} />
          {trackingError ? <HudNote>{trackingError}</HudNote> : null}
          <HudMap label={`Route map: to ${dropoffAddress}`}>
            <LeafletMap
              height="100%"
              routeColor="#85f8c4"
              route={mapRoute.length > 1 ? mapRoute : []}
              startMarker={
                mapRoute.length > 0
                  ? { lat: mapRoute[0].lat, lon: mapRoute[0].lon }
                  : dropoffValid
                    ? { lat: ride.dropoff_lat, lon: ride.dropoff_lng }
                    : null
              }
              endMarker={dropoffValid ? { lat: ride.dropoff_lat, lon: ride.dropoff_lng } : null}
            />
          </HudMap>

          <LiveTollBanner
            variant="driver"
            crossings={(rideLocationLive?.tolls_crossed ?? []).map((t) => ({
              toll_plaza_id: t.toll_plaza_id,
              toll_plaza_name: t.toll_plaza_name,
              toll_amount_minor: t.toll_amount_minor,
            }))}
            totalMinor={tollTotalMinor}
            currency={currency}
          />

          <div className="ck-glass p-4">
            <div className="flex gap-3">
              <span className="mt-2 h-3 w-3 shrink-0 rounded-full bg-[var(--ck-mint)] shadow-[0_0_8px_rgba(133,248,196,0.6)]" aria-hidden />
              <div className="min-w-0">
                <p className="text-[20px] font-semibold leading-snug ck-text">
                  <span className="sr-only">Drop-off: </span>
                  {dropoffAddress}
                </p>
                {facts ? <p className="mt-1 text-[14px] ck-muted">{facts}</p> : null}
              </div>
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-[var(--ck-glass-border)] pt-4">
              <span className="ck-num text-[22px] font-bold ck-text">
                {tripMoney(ride.fare_final_minor ?? ride.fare_estimate_minor, currency)}
              </span>
              <span
                className="inline-flex h-8 items-center rounded-full border bg-[var(--ck-chip-active-bg)] px-3 text-[13px] font-semibold ck-accent"
                style={{ borderColor: 'color-mix(in srgb, var(--ck-mint) 45%, transparent)' }}
              >
                {cash ? 'Cash' : 'Card'}
              </span>
            </div>
          </div>

          <div className="flex gap-2">
            <HudButton icon={MapIcon} label="Navigate" disabled={!navTarget} onClick={() => navTarget && openExternalNavigation(navTarget)} />
            <HudButton
              icon={MessageSquare}
              label="Message"
              onClick={openChat}
              badge={unreadCount > 0}
              ariaLabel={unreadCount > 0 ? `Message passenger, ${unreadCount} unread` : 'Message passenger'}
            />
            <HudButton icon={AlertTriangle} tone="warn" label="Cancel" ariaLabel="Cancel ride" onClick={() => setCancelOpen(true)} disabled={advancing} />
          </div>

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
