import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { isDriverActiveRideStatus } from '@roam/types/rides';
import { useRideDispatchContext } from '../../contexts/RideDispatchContext';
import { TripRequestOverlay } from './TripRequestOverlay';

/** Full-screen trip request UI — renders above every driver screen when an offer arrives. */
export function DriverTripRequestOverlay() {
  const { online, offers, activeRide, accept, decline } = useRideDispatchContext();
  const showActiveRide = activeRide && isDriverActiveRideStatus(activeRide.status);
  // Expired request: the driver taps Go to Home; that offer id stays hidden until a new one arrives.
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const primaryOffer = online && !showActiveRide ? (offers.find((o) => o.id !== dismissedId) ?? null) : null;

  useEffect(() => {
    if (!primaryOffer) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [primaryOffer?.id]);

  if (!primaryOffer) return null;

  const queueHint =
    offers.length > 1 ? `${offers.length} requests — showing newest` : null;

  return createPortal(
    <TripRequestOverlay
      offer={primaryOffer}
      queueHint={queueHint}
      onAccept={accept}
      onDecline={decline}
      onDismiss={() => setDismissedId(primaryOffer.id)}
    />,
    document.body,
  );
}
