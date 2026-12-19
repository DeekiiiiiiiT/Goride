/**
 * Driver offline L5 (docs/driver-offline-plan.md 6, G2-19): on a ride screen with no signal, say the
 * ride shown is the saved copy and that every ride action needs signal. The buttons themselves are
 * greyed by `RideActionsLock`; the dispatch hook refuses any move or settlement as well.
 */
import React, { useEffect, useState } from 'react';
import { useNeedsSignal } from '../offline/NeedsSignal';
import { lastUpdatedLabel } from '../../services/offline/savedIdentity';
import { loadActiveRide } from '../../services/offline/rideSavedCopy';

export function RideOfflineNote({ className = '' }: { className?: string }) {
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
  if (!offline) return null;
  return (
    <div
      className={`mx-4 mt-2 flex flex-col gap-0.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100 ${className}`}
      role="status"
      data-testid="ride-needs-signal"
    >
      <p className="font-semibold">Offline — this ride is the saved copy.</p>
      {savedAt ? <p>{lastUpdatedLabel(savedAt)}</p> : null}
      <p className="inline-flex items-center gap-1">
        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
          cloud_off
        </span>
        Needs signal to change or settle this ride.
      </p>
    </div>
  );
}

/** Greys every button inside while the app is Offline (no ride action can run without signal). */
export function RideActionsLock({ children }: { children: React.ReactNode }) {
  const offline = useNeedsSignal();
  return (
    <fieldset disabled={offline} className="contents" data-testid={offline ? 'ride-actions-locked' : undefined}>
      {children}
    </fieldset>
  );
}
