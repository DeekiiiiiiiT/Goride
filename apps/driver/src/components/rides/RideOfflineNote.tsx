/**
 * Shown behind the bell in the ride's top bar, so it never pushes the map down.
 * Driver offline L5 (docs/driver-offline-plan.md 6, G2-19): on a ride screen with no signal, say the
 * ride shown is the saved copy and that every ride action needs signal. The buttons themselves are
 * greyed by `RideActionsLock`; the dispatch hook refuses any move or settlement as well.
 */
import React, { useEffect, useState } from 'react';
import { Loader2, WifiOff } from 'lucide-react';
import { useSignalStatus } from '../../services/offline/signal';
import { useAlert } from '../frame/alertsStore';
import { useNeedsSignal } from '../offline/NeedsSignal';
import { lastUpdatedLabel } from '../../services/offline/savedIdentity';
import { loadActiveRide } from '../../services/offline/rideSavedCopy';

export function RideStatusAlerts({ reconnecting }: { reconnecting: boolean }) {
  const signal = useSignalStatus();
  const offline = useNeedsSignal();
  const [savedAt, setSavedAt] = useState<number | null>(null);
  useEffect(() => {
    if (!offline) return;
    let cancelled = false;
    void loadActiveRide().then((r) => {
      if (!cancelled) setSavedAt(r?.updatedAt ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [offline]);
  useAlert(
    'ride-offline',
    offline
      ? {
          icon: WifiOff,
          title: 'Your trip is still active',
          body: ['Needs signal to change or settle this ride.', savedAt ? `Saved copy. ${lastUpdatedLabel(savedAt)}` : null].filter(Boolean).join(' '),
          tone: 'gold',
          order: 1,
          testId: 'ride-needs-signal',
        }
      : null,
  );
  useAlert(
    'ride-slow',
    signal === 'slow'
      ? { icon: WifiOff, title: 'Slow signal', body: 'Your trip is still active. Ride buttons may take a few seconds.', tone: 'gold', order: 2 }
      : null,
  );
  useAlert('ride-reconnecting', reconnecting ? { icon: Loader2, title: 'Reconnecting…', tone: 'gold', count: false, order: 3 } : null);
  return null;
}

/** Greys every button inside while the app is Offline (no ride action can run without signal). */
export function RideActionsLock({ children, marked = false }: { children: React.ReactNode; marked?: boolean }) {
  const offline = useNeedsSignal();
  return (
    <fieldset disabled={offline} className="contents" data-testid={marked && offline ? 'ride-actions-locked' : undefined}>
      {children}
    </fieldset>
  );
}
