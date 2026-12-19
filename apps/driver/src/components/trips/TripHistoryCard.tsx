import React from 'react';
import { format, isToday, isYesterday } from 'date-fns';
import { Banknote, Check, CreditCard, X as XIcon, Wallet } from 'lucide-react';
import type { RideRequestRow } from '@roam/types/rides';
import { isCashRide } from '@roam/types/cashSettlementDisplay';
import { tripMoney } from '../cockpit/money';
import { tripWhen } from './tripDetailsUtils';

type Props = {
  trip: RideRequestRow;
  onClick?: () => void;
};

/** "Half Way Tree Square, Kingston 10" → "Half Way Tree Square" (the card is a read-out, details has the rest). */
export function placeName(address: string | null | undefined, fallback: string): string {
  const first = (address ?? '').split(',')[0]?.trim();
  return first || fallback;
}

export function tripWhenLabel(when: Date): string {
  const t = format(when, 'h:mm a');
  if (isToday(when)) return `Today, ${t}`;
  if (isYesterday(when)) return `Yesterday, ${t}`;
  return `${format(when, 'EEE d MMM')}, ${t}`;
}

function StatusChip({ status }: { status: string }) {
  if (status === 'awaiting_cash_settlement') {
    return (
      <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[var(--ck-gold)] px-3 text-xs font-semibold ck-gold">
        <Wallet className="h-3.5 w-3.5" aria-hidden />
        Collect cash
      </span>
    );
  }
  if (status === 'cancelled') {
    return (
      <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[var(--ck-glass-border)] px-3 text-xs font-semibold ck-muted">
        <XIcon className="h-3.5 w-3.5" aria-hidden />
        Cancelled
      </span>
    );
  }
  if (status === 'completed') {
    return (
      <span
        className="inline-flex h-7 items-center gap-1.5 rounded-full border bg-[var(--ck-chip-active-bg)] px-3 text-xs font-semibold ck-accent"
        style={{ borderColor: 'color-mix(in srgb, var(--ck-mint) 45%, transparent)' }}
      >
        <Check className="h-3.5 w-3.5" aria-hidden />
        Completed
      </span>
    );
  }
  return (
    <span className="inline-flex h-7 items-center rounded-full border border-[var(--ck-glass-border)] px-3 text-xs font-semibold capitalize ck-muted">
      {status.replace(/_/g, ' ')}
    </span>
  );
}

/** Stitch trips_route_read_out card: when, how paid, "From to To", fare, status. */
export function TripHistoryCard({ trip, onClick }: Props) {
  const needsCash = trip.status === 'awaiting_cash_settlement';
  const cash = isCashRide(trip);
  const from = placeName(trip.pickup_address, 'Pickup');
  const to = placeName(trip.dropoff_address, 'Drop-off');
  const fare = tripMoney(trip.fare_final_minor ?? trip.fare_estimate_minor, trip.currency);

  return (
    <div className="relative flex gap-3">
      <div className="flex w-6 shrink-0 justify-center pt-6" aria-hidden>
        <span
          className={`relative z-[1] flex h-5 w-5 items-center justify-center rounded-full border-2 bg-[var(--ck-canvas)] ${
            needsCash ? 'border-[var(--ck-gold)]' : 'border-[var(--ck-mint)] shadow-[0_0_10px_rgba(133,248,196,0.45)]'
          }`}
        >
          <span className={`h-2 w-2 rounded-full ${needsCash ? 'bg-[var(--ck-gold)]' : 'bg-[var(--ck-mint)]'}`} />
        </span>
      </div>
      <button
        type="button"
        onClick={onClick}
        aria-label={`${from} to ${to}, ${tripWhenLabel(tripWhen(trip))}, ${fare}${needsCash ? ', collect cash' : ''}`}
        className="ck-glass min-w-0 flex-1 p-4 text-left transition-transform active:scale-[0.99]"
        style={needsCash ? { borderColor: 'color-mix(in srgb, var(--ck-gold) 70%, transparent)' } : undefined}
      >
        <div className="flex items-center justify-between gap-2 text-[13px] ck-muted">
          <span>{tripWhenLabel(tripWhen(trip))}</span>
          <span className="flex items-center gap-1.5">
            {cash ? <Banknote className="h-4 w-4" aria-hidden /> : <CreditCard className="h-4 w-4" aria-hidden />}
            {cash ? 'Cash' : 'Card'}
          </span>
        </div>
        <div className="mt-2 flex items-start justify-between gap-3">
          <p className="ck-head min-w-0 text-[17px] font-semibold leading-snug ck-text">
            {from} to {to}
          </p>
          <span className="ck-num shrink-0 text-[17px] font-bold ck-text">{fare}</span>
        </div>
        <div className="mt-3">
          <StatusChip status={trip.status} />
        </div>
      </button>
    </div>
  );
}
