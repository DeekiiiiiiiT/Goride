import React from 'react';
import type { CashSettlementResponse } from '@roam/types/rides';
import { tripMoney } from '../cockpit/money';
import { resolveDriverCashSettlementDisplay } from './driverTripCompleteUtils';
import { ReadoutRow, TripCompleteFrame } from './TripCompleteParts';

type Props = {
  result: CashSettlementResponse;
  onDone: () => void;
};

/**
 * Stitch cash_trip_complete_settlement_read_out. One layout for every outcome: exact fare,
 * overpay with change, split (cash + passenger wallet) and no cash received; only the rows change.
 */
export function DriverCashTripCompleteView({ result, onDone }: Props) {
  const d = resolveDriverCashSettlementDisplay(result);
  const m = (minor: number) => tripMoney(minor, d.currency);
  const digitalReceived = d.driverDigitalCreditMinor > 0 ? d.driverDigitalCreditMinor : d.walletPaidMinor;
  const when = new Date(result.ride.completed_at ?? Date.now());

  return (
    <TripCompleteFrame title="Cash trip complete" when={when} onDone={onDone}>
      <section className="ck-glass space-y-3 p-4" aria-label="Cash settlement">
        <ReadoutRow label="Fare" value={m(d.fareMinor)} />
        <ReadoutRow label="Cash received" value={m(d.receivedMinor)} />
        {digitalReceived > 0 ? <ReadoutRow label="Paid from passenger wallet" value={m(digitalReceived)} /> : null}
        {d.outcome === 'overpay' && d.changeMinor > 0 ? <ReadoutRow label="Change to give" value={m(d.changeMinor)} tone="gold" /> : null}
        <div className="border-t border-[var(--ck-glass-border)] pt-3">
          <ReadoutRow label="Added to your earnings" value={m(d.fareMinor)} tone="mint" big />
        </div>
      </section>

      {d.outcome === 'overpay' && d.debtOpenedMinor > 0 ? (
        <p role="note" className="rounded-xl border px-3 py-2 text-[13px] ck-gold" style={{ borderColor: 'color-mix(in srgb, var(--ck-gold) 45%, transparent)' }}>
          Change not covered: {m(d.debtOpenedMinor)} added to your Debt wallet
          {d.digitalDebitMinor > 0 ? `, ${m(d.digitalDebitMinor)} paid from Digital` : ''}.
        </p>
      ) : d.outcome === 'overpay' && d.digitalDebitMinor > 0 ? (
        <p role="note" className="text-center text-[13px] ck-muted">
          Change paid from your Digital wallet.
        </p>
      ) : d.outcome === 'unpaid' ? (
        <p role="note" className="text-center text-[13px] ck-muted">
          No cash received. Roam collects from the passenger.
        </p>
      ) : null}
    </TripCompleteFrame>
  );
}
