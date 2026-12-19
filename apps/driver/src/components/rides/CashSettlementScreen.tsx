import React, { useEffect, useMemo, useState } from 'react';
import { Banknote, MapPin } from 'lucide-react';
import { toast } from 'sonner';
import type { RideRequestRow } from '@roam/types/rides';
import { resolveLockedFareMinor } from '@roam/types/cashSettlementDisplay';
import { TripTollReceiptSection } from '@roam/toll-ui';
import { tripMoney } from '../cockpit/money';
import { placeName } from '../trips/TripHistoryCard';
import {
  clearCashSettlementPending,
  readCashSettlementPending,
  writeCashSettlementPending,
} from '../../utils/cashSettlementPendingStorage';

type Props = {
  ride: RideRequestRow;
  submitting: boolean;
  onSubmit: (cashReceivedMinor: number, idempotencyKey: string) => Promise<void>;
};

function parseAmountInput(value: string): number | null {
  const cleaned = value.replace(/[^0-9.]/g, '');
  if (!cleaned) return null;
  const major = Number.parseFloat(cleaned);
  if (!Number.isFinite(major) || major < 0) return null;
  return Math.round(major * 100);
}

export function CashSettlementScreen({ ride, submitting, onSubmit }: Props) {
  const owedMinor = Number(ride.fare_final_minor ?? ride.fare_estimate_minor ?? 0);

  const [input, setInput] = useState('');
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    const pending = readCashSettlementPending();
    if (pending?.rideId === ride.id) {
      const major = (pending.cashReceivedMinor / 100).toFixed(2);
      setInput(major);
    }
  }, [ride.id]);

  const parsedMinor = useMemo(() => parseAmountInput(input), [input]);

  const handleSubmit = async () => {
    if (parsedMinor == null) {
      toast.error('Enter the cash you received');
      return;
    }
    writeCashSettlementPending({
      rideId: ride.id,
      idempotencyKey,
      cashReceivedMinor: parsedMinor,
      attemptedAt: new Date().toISOString(),
    });
    try {
      await onSubmit(parsedMinor, idempotencyKey);
      clearCashSettlementPending();
    } catch {
      // pending kept for retry
    }
  };

  const currency = ride.currency ?? 'JMD';
  const lockedMinor = resolveLockedFareMinor({ ...ride, status: 'awaiting_cash_settlement' }) ?? owedMinor;
  const actualTollsMinor = Number(ride.actual_tolls_minor ?? 0);
  const prefix = !currency || currency === 'JMD' ? 'J$' : currency;

  return (
    <div className="ck-canvas flex h-full min-h-0 flex-col">
      <div className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col gap-4 overflow-y-auto px-4 pb-3 pt-5">
        <div className="flex items-center justify-between gap-3">
          <h1 className="ck-head text-[28px] font-extrabold leading-tight ck-text">Collect cash</h1>
          <span
            className="flex h-12 w-12 items-center justify-center rounded-xl border bg-[var(--ck-chip-active-bg)] ck-accent"
            style={{ borderColor: 'color-mix(in srgb, var(--ck-mint) 45%, transparent)' }}
            aria-hidden
          >
            <Banknote className="h-6 w-6" />
          </span>
        </div>

        <section className="ck-glass overflow-hidden p-5 text-center" aria-label="Fare due">
          <div className="relative mx-auto h-[92px] w-[240px]">
            <svg viewBox="0 0 240 92" className="absolute inset-0 h-full w-full" aria-hidden>
              <path d="M12 90 A108 108 0 0 1 228 90" fill="none" stroke="var(--ck-track)" strokeWidth="4" strokeLinecap="round" />
              <path d="M12 90 A108 108 0 0 1 196 26" fill="none" stroke="var(--ck-primary)" strokeWidth="4" strokeLinecap="round" />
            </svg>
            <div className="absolute inset-x-0 bottom-0">
              <p className="text-[12px] font-semibold uppercase tracking-widest ck-muted">Fare due</p>
              <p className="ck-num mt-1 text-[34px] font-extrabold leading-none ck-text">{tripMoney(lockedMinor, currency)}</p>
            </div>
          </div>
          <div className="mt-5 border-t border-[var(--ck-glass-border)] pt-4">
            <p className="flex items-center justify-center gap-2 text-[15px] ck-text">
              <MapPin className="h-5 w-5 ck-accent" aria-hidden />
              {placeName(ride.dropoff_address, 'Drop-off')}
            </p>
          </div>
          {actualTollsMinor > 0 ? (
            <div className="mt-3 text-left">
              <TripTollReceiptSection
                baseMinor={Number(ride.fare_estimate_minor ?? 0)}
                actualTollsMinor={actualTollsMinor}
                estimatedTollsMinor={Number(ride.fare_breakdown?.estimated_tolls_minor ?? 0)}
                totalMinor={lockedMinor}
                currency={currency}
              />
            </div>
          ) : null}
        </section>

        <label className="block">
          <span className="text-[15px] font-medium ck-text">Total cash received</span>
          <span className="ck-glass mt-2 flex h-14 items-center gap-2 rounded-xl px-4 focus-within:border-[var(--ck-mint)]">
            <span className="ck-num text-[20px] font-bold ck-accent" aria-hidden>
              {prefix}
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="0.00"
              className="ck-num min-w-0 flex-1 bg-transparent text-[22px] font-bold ck-text outline-none placeholder:text-[var(--ck-helper)]"
              disabled={submitting}
            />
          </span>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <button type="button" disabled={submitting} onClick={() => setInput((owedMinor / 100).toFixed(2))} className="ck-btn ck-btn-secondary text-[14px]">
            Full fare received
          </button>
          <button type="button" disabled={submitting} onClick={() => setInput('0')} className="ck-btn ck-btn-secondary text-[14px]">
            No cash received
          </button>
        </div>
      </div>

      <div className="mx-auto w-full max-w-lg shrink-0 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
        <span className="sr-only" aria-live="polite">
          {submitting ? 'Confirming payment' : ''}
        </span>
        <button
          type="button"
          disabled={submitting || parsedMinor == null}
          onClick={() => void handleSubmit()}
          className="ck-btn ck-btn-primary w-full"
        >
          {submitting ? 'Confirming payment…' : 'Confirm payment'}
        </button>
      </div>
    </div>
  );
}
