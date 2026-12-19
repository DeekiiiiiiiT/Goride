import React, { useCallback, useMemo, useState } from 'react';
import { ArrowRight, Check, MapPin } from 'lucide-react';
import { buildDelegatedRiderListItems, isOpenDelegatedBooking } from '@roam/types/delegatedRide';
import type { RideRequestRow } from '@roam/types/rides';
import type { RoutePoint } from '../../types/tripSession';
import { LeafletMap } from '../maps/LeafletMap';
import { RiderPinEntry } from './RiderPinEntry';
import { SwipeToStart } from './SwipeToStart';
import { GracePeriodCountdown } from './GracePeriodCountdown';
import { DriverRideChatWrap } from './DriverRideChatWrap';
import { DelegatedRidersPanel } from './DelegatedRidersPanel';
import { RideCancelSheet } from './RideCancelSheet';
import { RIDE_CANCEL_REASONS } from './rideCancelReasons';
import { HudCancelButton, HudContactRow, HudMap, HudNote, HudPage, HudTitle } from './RideHud';
import { InfoTip } from '../cockpit/InfoTip';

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
  waitTimeInfo?: WaitTimeInfo | null;
};

function shortAddress(address: string | null | undefined): string {
  const trimmed = address?.trim();
  if (!trimmed) return 'Pickup location';
  const parts = trimmed.split(',').map((p) => p.trim());
  if (parts.length <= 2) return trimmed;
  return `${parts[0]}, ${parts[parts.length - 2]}`;
}

export function ArrivedPickupPanel({ ride, onAdvance, trackingError, waitTimeInfo }: Props) {
  const [advancing, setAdvancing] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinState, setPinState] = useState({ complete: false, submitting: false });
  const onPinState = useCallback((st: { complete: boolean; submitting: boolean }) => setPinState(st), []);
  // Arrived had no way out before: Cancel ride opens the same sheet as en route and on trip.
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState<string>(RIDE_CANCEL_REASONS[0].value);
  const [cancelling, setCancelling] = useState(false);
  const pinRequired = Boolean(ride.pin_verification_pending) && !ride.pin_verified_at;
  const delegated = isOpenDelegatedBooking(ride);
  const riderItems = useMemo(
    () => (delegated ? buildDelegatedRiderListItems(ride) : []),
    [delegated, ride],
  );

  const mapRoute: RoutePoint[] = [
    {
      lat: ride.last_driver_lat ?? ride.pickup_lat,
      lon: ride.last_driver_lng ?? ride.pickup_lng,
      timestamp: Date.now(),
    },
    { lat: ride.pickup_lat, lon: ride.pickup_lng, timestamp: Date.now() },
  ];

  const handlePinSubmit = async (pin: string) => {
    setPinError(null);
    try {
      await onAdvance('on_trip', undefined, pin);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'PIN verification failed';
      // Server: 'PIN verification failed: pin_mismatch'; shared client fallback: 'Incorrect PIN…'. Never show codes.
      setPinError(
        /mismatch|incorrect pin|invalid_format/i.test(msg)
          ? 'Wrong PIN. Ask the passenger to check their app.'
          : "Couldn't check the PIN. Try again.",
      );
      throw e;
    }
  };

  const handleStartWithoutPin = async () => {
    setAdvancing(true);
    try {
      await onAdvance('on_trip');
    } finally {
      setAdvancing(false);
    }
  };

  const runCancel = async () => {
    setCancelling(true);
    try {
      await onAdvance('cancelled', cancelReason);
      setCancelOpen(false);
    } finally {
      setCancelling(false);
    }
  };
  const busy = advancing || cancelling || pinState.submitting;
  const pickup = shortAddress(ride.pickup_address);

  return (
    <DriverRideChatWrap ride={ride}>
      {(openChat, { unreadCount }) => (
        <HudPage
          footer={
            pinRequired ? (
              <button
                type="submit"
                form="rider-pin-form"
                disabled={!pinState.complete || busy}
                className="ck-btn ck-btn-primary w-full gap-2"
              >
                {pinState.submitting ? 'Checking PIN…' : 'Verify PIN and start trip'}
                <ArrowRight className="h-5 w-5" aria-hidden />
              </button>
            ) : (
              <>
                <SwipeToStart label="Slide to start trip" disabled={busy} onComplete={() => void handleStartWithoutPin()} />
                <span className="sr-only" aria-live="polite">
                  {advancing ? 'Starting trip' : ''}
                </span>
              </>
            )
          }
        >
          <HudTitle title="You're at the pickup" chip="Arrived" chipIcon={Check} />
          {trackingError ? <HudNote>{trackingError}</HudNote> : null}

          {pinRequired ? null : (
            <HudMap label={`Pickup map: ${pickup}`}>
              <LeafletMap height="100%" routeColor="#85f8c4" route={mapRoute} endMarker={{ lat: ride.pickup_lat, lon: ride.pickup_lng }} />
            </HudMap>
          )}

          {delegated ? <DelegatedRidersPanel riders={riderItems} /> : null}

          <div className="ck-glass flex items-center gap-4 p-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[var(--ck-glass-border)] bg-[var(--ck-raised)] ck-accent" aria-hidden>
              <MapPin className="h-6 w-6" />
            </span>
            <p className="min-w-0 text-[18px] font-semibold leading-snug ck-text">{pickup}</p>
          </div>

          {pinRequired ? (
            <section className="ck-glass p-4" aria-labelledby="rider-pin-title">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 id="rider-pin-title" className="ck-head text-[20px] font-semibold ck-text">
                  Enter the 4-digit PIN
                </h2>
                <InfoTip label="About the PIN" text="Ask the passenger for the 4-digit PIN shown in their app." />
              </div>
              <RiderPinEntry formId="rider-pin-form" onSubmit={handlePinSubmit} error={pinError} disabled={cancelling} onStateChange={onPinState} />
            </section>
          ) : null}

          <GracePeriodCountdown waitTimeInfo={waitTimeInfo} graceStartedAt={ride.wait_time_started_at} />

          <HudContactRow onMessage={openChat} unreadCount={unreadCount} phone={delegated ? ride.guest_passenger_phone : null} />
          <HudCancelButton onClick={() => setCancelOpen(true)} disabled={busy} />

          <RideCancelSheet
            open={cancelOpen}
            cancelReason={cancelReason}
            advancing={cancelling}
            onReasonChange={setCancelReason}
            onClose={() => setCancelOpen(false)}
            onConfirm={() => void runCancel()}
          />
        </HudPage>
      )}
    </DriverRideChatWrap>
  );
}
