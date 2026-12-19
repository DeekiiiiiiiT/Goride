import React, { useEffect, useMemo, useState } from 'react';
import { rideServiceName } from './rideServiceName';
import type { DriverOfferWithRide } from '@roam/types/rides';
import { BellOff } from 'lucide-react';
import { offerSecondsRemaining } from './rideDispatchUtils';
import { useDispatchConfig } from '@roam/hauler-dispatch';
import { HaulageManifestCard } from './HaulageManifestCard';
import { tripMoney } from '../cockpit/money';
import { CockpitEmpty } from '../cockpit/CockpitState';
import { formatDistanceLabel } from '../trips/tripDetailsUtils';

type Props = {
  offer: DriverOfferWithRide;
  queueHint?: string | null;
  onAccept: (offer: DriverOfferWithRide) => void | Promise<void>;
  onDecline: (offer: DriverOfferWithRide) => void | Promise<void>;
  /** Expired request: "Go to Home" hides it (no Accept/Decline on a dead offer). */
  onDismiss?: () => void;
};

function offerWindowSeconds(offer: DriverOfferWithRide): number {
  const created = new Date(offer.created_at).getTime();
  const expires = new Date(offer.expires_at).getTime();
  if (!Number.isFinite(created) || !Number.isFinite(expires) || expires <= created) return 15;
  return Math.max(1, Math.ceil((expires - created) / 1000));
}

// 270° countdown dial (Stitch new_ride_request_offer_hud).
const R = 52;
const C = 2 * Math.PI * R;
const SWEEP = 0.75;

function clock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Full-screen offer HUD: countdown dial, route card, what you'll earn, Decline / Accept ride. */
export function TripRequestOverlay({ offer, queueHint, onAccept, onDecline, onDismiss }: Props) {
  const dispatchConfig = useDispatchConfig();
  const [secondsLeft, setSecondsLeft] = useState(() => offerSecondsRemaining(offer.expires_at));
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);
  const totalSeconds = useMemo(() => offerWindowSeconds(offer), [offer.created_at, offer.expires_at]);

  useEffect(() => {
    setSecondsLeft(offerSecondsRemaining(offer.expires_at));
    const t = window.setInterval(() => setSecondsLeft(offerSecondsRemaining(offer.expires_at)), 250);
    return () => clearInterval(t);
  }, [offer.expires_at, offer.id]);

  const expired = secondsLeft <= 0;
  const ride = offer.ride;
  const fare = ride != null ? tripMoney(ride.fare_estimate_minor, ride.currency) : '—';
  // The offer feed carries no map points and no payment method: the route words and the fare only.
  const manifest = (ride as { haulage_manifest?: React.ComponentProps<typeof HaulageManifestCard>['manifest'] } | null)?.haulage_manifest;
  const serviceLabel = ride ? rideServiceName(ride.vehicle_option) : 'Passenger ride';
  const toPickup = formatDistanceLabel(offer.distance_km);
  const tripKm = formatDistanceLabel(ride?.distance_estimate_km);
  const facts = [toPickup && `${toPickup} to pickup`, tripKm && `${tripKm} trip`].filter(Boolean).join(' · ');
  const progress = expired ? 0 : Math.min(1, secondsLeft / totalSeconds);
  const pickup = ride?.pickup_address?.trim() || 'Pickup';
  const dropoff = ride?.dropoff_address?.trim() || 'Drop-off';

  const run = async (kind: 'accept' | 'decline') => {
    if (expired || busy) return;
    setBusy(kind);
    try {
      await (kind === 'accept' ? onAccept(offer) : onDecline(offer));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      role="dialog"
      aria-modal="true"
      aria-labelledby="trip-request-title"
      className="ck-canvas fixed inset-0 z-[210] flex flex-col overflow-y-auto"
      style={{ paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))' }}
    >
      <header className="flex h-16 shrink-0 items-center justify-center gap-3 border-b border-[var(--ck-glass-border)] px-4">
        <span className="ck-head text-xl font-bold ck-text">Roam Driver</span>
        <span
          className="inline-flex h-7 items-center rounded-full border bg-[var(--ck-chip-active-bg)] px-3 text-xs font-semibold ck-accent"
          style={{ borderColor: 'color-mix(in srgb, var(--ck-mint) 45%, transparent)' }}
        >
          {serviceLabel}
        </span>
      </header>

      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-4 px-4 pt-5">
        {expired ? (
          <>
            <h1 id="trip-request-title" className="sr-only">
              No ride request now
            </h1>
            <CockpitEmpty title="No ride request now" icon={BellOff} action={onDismiss ? { label: 'Go to Home', onClick: onDismiss } : undefined} />
          </>
        ) : (
          <>
            <div className="flex flex-col items-center">
              <div className="relative h-32 w-32">
                <svg viewBox="0 0 120 120" className="h-full w-full -rotate-[225deg]" aria-hidden>
                  <circle cx="60" cy="60" r={R} fill="none" stroke="var(--ck-track)" strokeWidth="5" strokeLinecap="round" strokeDasharray={`${C * SWEEP} ${C}`} />
                  <circle
                    cx="60"
                    cy="60"
                    r={R}
                    fill="none"
                    stroke="var(--ck-mint)"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray={`${C * SWEEP * progress} ${C}`}
                    className="transition-[stroke-dasharray] duration-300 ease-linear"
                    style={{ filter: 'drop-shadow(0 0 6px rgba(133,248,196,0.5))' }}
                  />
                </svg>
                <span className="ck-num absolute inset-0 flex items-center justify-center text-[34px] font-bold ck-text" aria-hidden>
                  {clock(secondsLeft)}
                </span>
              </div>
              <h1 id="trip-request-title" className="mt-1 text-[15px] ck-muted">
                New ride request
              </h1>
              <span className="sr-only" aria-live="polite">
                {secondsLeft <= 10 ? `${Math.ceil(secondsLeft)} seconds left` : ''}
              </span>
              {queueHint ? <p className="mt-1 text-xs ck-helper">{queueHint}</p> : null}
            </div>

            <div className="ck-glass p-4">
              <div className="flex gap-3">
                <div className="flex flex-col items-center pt-1.5" aria-hidden>
                  <span className="h-3.5 w-3.5 rounded-full bg-[var(--ck-mint)] shadow-[0_0_8px_rgba(133,248,196,0.6)]" />
                  <span className="my-1 w-px flex-1 bg-[var(--ck-raised-border)]" />
                  <span className="h-3.5 w-3.5 rounded-full bg-[var(--ck-primary)]" />
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-4">
                  <p className="text-[17px] leading-snug ck-text">
                    <span className="sr-only">Pickup: </span>
                    {pickup}
                  </p>
                  <p className="text-[17px] leading-snug ck-text">
                    <span className="sr-only">Drop-off: </span>
                    {dropoff}
                  </p>
                </div>
              </div>
              {facts ? <p className="mt-4 border-t border-[var(--ck-glass-border)] pt-3 text-[14px] ck-muted">{facts}</p> : null}
              {dispatchConfig.dispatchMode === 'haulage' && manifest ? (
                <div className="mt-3">
                  <HaulageManifestCard manifest={manifest} compact />
                </div>
              ) : null}
            </div>

            <div className="ck-glass p-4">
              <div className="min-w-0">
                <p className="text-[13px] ck-muted">You&apos;ll earn</p>
                <p className="ck-num mt-1 text-[32px] font-extrabold leading-none ck-accent">{fare}</p>
                {ride != null && ride.surge_multiplier > 1 ? (
                  <p className="mt-1 text-xs font-semibold ck-gold">Busy time ×{ride.surge_multiplier.toFixed(2)}</p>
                ) : null}
              </div>
            </div>

            <div className="mt-auto flex flex-col gap-3 pb-2 pt-2">
              <button type="button" disabled={busy != null} onClick={() => void run('decline')} className="ck-btn ck-btn-secondary w-full">
                {busy === 'decline' ? 'Declining…' : 'Decline'}
              </button>
              <button type="button" disabled={busy != null} onClick={() => void run('accept')} className="ck-btn ck-btn-primary w-full">
                {busy === 'accept' ? 'Accepting…' : 'Accept ride'}
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
