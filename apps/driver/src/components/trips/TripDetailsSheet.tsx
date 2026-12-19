import React from 'react';
import { format } from 'date-fns';
import { Banknote, CreditCard, HelpCircle } from 'lucide-react';
import { rideServiceName } from '../rides/rideServiceName';
import type { RideRequestRow } from '@roam/types/rides';
import { isCashRide } from '@roam/types/cashSettlementDisplay';
import { LeafletMap } from '../maps/LeafletMap';
import { NeedsSignalNote } from '../offline/NeedsSignal';
import { CockpitSheet } from '../cockpit/CockpitSheet';
import { DRIVER_HELP_HREF } from '../../utils/driverPasswordReset';
import { placeName } from './TripHistoryCard';
import {
  buildFareLines,
  formatDistanceLabel,
  formatTripDuration,
  tripDisplayId,
  tripRoutePoints,
  tripTotalEarnings,
  tripWhen,
} from './tripDetailsUtils';

type Props = {
  trip: RideRequestRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCollectCash?: (rideId: string) => unknown;
  /** No signal: the map and cash collection are off (plan G2-05); the rest reads from the saved trip. */
  needsSignal?: boolean;
};

function statusWord(status: string): string {
  if (status === 'completed') return 'Completed';
  if (status === 'cancelled') return 'Cancelled';
  if (status === 'awaiting_cash_settlement') return 'Collect cash';
  return status.replace(/_/g, ' ');
}

/** Stitch trips_trip_details_fare_read_out_sheet: route, when, fare read-out, one help button. */
export function TripDetailsSheet({ trip, open, onOpenChange, onCollectCash, needsSignal = false }: Props) {
  if (!trip) return null;

  const awaitingCash = trip.status === 'awaiting_cash_settlement';
  const fareLines = buildFareLines(trip);
  const total = tripTotalEarnings(trip);
  const from = placeName(trip.pickup_address, 'Pickup');
  const to = placeName(trip.dropoff_address, 'Drop-off');
  const cash = isCashRide(trip);
  const duration = formatTripDuration(trip);
  const distance = formatDistanceLabel(trip.distance_estimate_km);
  const facts = [duration !== '—' ? duration : '', distance].filter(Boolean).join(' · ');

  return (
    <CockpitSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Trip details"
      tall
      footer={
        <>
          {awaitingCash && onCollectCash ? (
            <div className="flex flex-col items-center gap-1">
              <button
                type="button"
                disabled={needsSignal}
                onClick={() => {
                  onOpenChange(false);
                  void onCollectCash(trip.id);
                }}
                className="ck-btn ck-btn-primary w-full"
              >
                Enter cash received
              </button>
              {needsSignal ? <NeedsSignalNote /> : null}
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => window.open(DRIVER_HELP_HREF, '_self')}
            className="ck-btn ck-btn-secondary w-full gap-2"
          >
            <HelpCircle className="h-5 w-5" aria-hidden />
            Get help with this trip
          </button>
        </>
      }
    >
      <div
        role="img"
        aria-label={`Route map: ${from} to ${to}`}
        className="ck-glass relative h-40 overflow-hidden rounded-2xl"
      >
        {needsSignal ? (
          <div className="flex h-full items-center justify-center">
            <NeedsSignalNote text="Map needs signal" />
          </div>
        ) : (
          <LeafletMap
            route={tripRoutePoints(trip)}
            startMarker={{ lat: trip.pickup_lat, lon: trip.pickup_lng }}
            endMarker={{ lat: trip.dropoff_lat, lon: trip.dropoff_lng }}
            height="100%"
          />
        )}
      </div>

      <div className="mt-4 flex gap-3 px-1">
        <div className="flex flex-col items-center pt-1.5" aria-hidden>
          <span className="h-3 w-3 rounded-full bg-[var(--ck-mint)]" />
          <span className="my-1 w-px flex-1 bg-[var(--ck-raised-border)]" />
          <span className="h-3 w-3 rounded-full bg-[var(--ck-primary)]" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <p className="text-[17px] font-semibold leading-snug ck-text">
            <span className="sr-only">Pickup: </span>
            {trip.pickup_address ?? 'Pickup'}
          </p>
          <p className="text-[17px] font-semibold leading-snug ck-text">
            <span className="sr-only">Drop-off: </span>
            {trip.dropoff_address ?? 'Drop-off'}
          </p>
        </div>
      </div>

      <div className="mt-4 px-1">
        <p className="text-[15px] ck-text">{format(tripWhen(trip), "EEEE d MMMM yyyy '·' h:mm a")}</p>
        <p className="mt-0.5 text-[13px] ck-muted">
          {[facts, `Trip ${tripDisplayId(trip)}`].filter(Boolean).join(' · ')}
        </p>
      </div>

      <section className="ck-glass mt-4 p-4" aria-label="Fare breakdown">
        <h2 className="ck-head text-lg font-semibold ck-text">Fare breakdown</h2>
        <div className="mt-3 space-y-2.5">
          {fareLines.length > 0 ? (
            fareLines.map((line) => (
              <div key={line.label} className="flex items-center justify-between gap-3 text-[15px]">
                <span className="ck-muted">{line.label}</span>
                <span className="ck-num ck-text">{line.amount}</span>
              </div>
            ))
          ) : (
            <p className="text-sm ck-muted">No breakdown for this trip</p>
          )}
        </div>
        <div className="mt-4 flex items-center justify-between border-t border-[var(--ck-glass-border)] pt-4">
          <span className="text-[17px] font-bold ck-text">Total fare</span>
          <span className="ck-num text-[22px] font-bold ck-text">{total}</span>
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-[15px] ck-text">
            {cash ? <Banknote className="h-5 w-5" aria-hidden /> : <CreditCard className="h-5 w-5" aria-hidden />}
            {cash ? 'Cash' : 'Card'}
          </span>
          <span
            className={`inline-flex h-8 items-center rounded-full border px-3 text-[13px] font-semibold ${
              awaitingCash
                ? 'border-[var(--ck-gold)] ck-gold'
                : trip.status === 'completed'
                  ? 'bg-[var(--ck-chip-active-bg)] ck-accent'
                  : 'border-[var(--ck-glass-border)] ck-muted'
            }`}
            style={trip.status === 'completed' ? { borderColor: 'color-mix(in srgb, var(--ck-mint) 45%, transparent)' } : undefined}
          >
            {statusWord(trip.status)}
          </span>
        </div>
        {trip.vehicle_option ? (
          <span className="mt-3 inline-flex h-8 items-center rounded-full border border-[var(--ck-glass-border)] bg-[var(--ck-raised)] px-3 text-[13px] ck-muted">
            {rideServiceName(trip.vehicle_option)}
          </span>
        ) : null}
      </section>
    </CockpitSheet>
  );
}
