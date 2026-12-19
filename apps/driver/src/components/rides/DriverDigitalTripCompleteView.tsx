import React from 'react';
import { CreditCard } from 'lucide-react';
import type { RideRequestRow } from '@roam/types/rides';
import { tripMoney } from '../cockpit/money';
import { ReadoutRow, TripCompleteFrame } from './TripCompleteParts';

type Props = {
  ride: RideRequestRow;
  onDone: () => void;
};

/** Stitch trip_complete_card_read_out: card fare, what was added to earnings, Continue. */
export function DriverDigitalTripCompleteView({ ride, onDone }: Props) {
  const currency = ride.currency ?? 'JMD';
  const fareMinor = Number(ride.fare_final_minor ?? ride.fare_estimate_minor ?? 0);
  const when = new Date(ride.completed_at ?? Date.now());

  return (
    <TripCompleteFrame title="Trip complete" when={when} onDone={onDone}>
      <section className="ck-glass p-4" aria-label="Card payment">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[15px] ck-muted">Card fare</p>
            <span className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--ck-glass-border)] px-3 text-[13px] ck-text">
              <CreditCard className="h-4 w-4 ck-accent" aria-hidden />
              Card
            </span>
          </div>
          <span className="ck-num text-[24px] font-bold ck-text">{tripMoney(fareMinor, currency)}</span>
        </div>
        <div className="mt-4 border-t border-[var(--ck-glass-border)] pt-4">
          <ReadoutRow label="Added to your earnings" value={tripMoney(fareMinor, currency)} tone="mint" big />
        </div>
      </section>
    </TripCompleteFrame>
  );
}
