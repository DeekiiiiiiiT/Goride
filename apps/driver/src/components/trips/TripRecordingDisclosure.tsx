import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { CircleStop, Lock, Map as MapIcon, Route } from 'lucide-react';

/**
 * Shown once before the first trip in the installed app, before the phone's own location question. Google Play
 * asks for these words on screen (not behind an (i)): what is collected, why, and "even when the app is closed".
 */
export function TripRecordingDisclosure({ open, onAccept, onDecline }: { open: boolean; onAccept: () => void; onDecline: () => void }) {
  const acceptRef = useRef<HTMLButtonElement>(null);
  const declineRef = useRef(onDecline);
  declineRef.current = onDecline;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    acceptRef.current?.focus();
    // Capture + stop: Escape must not also close the Start Trip sheet under it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      declineRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      opener?.focus?.();
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const rows = [
    { icon: Lock, label: 'Works with the screen locked' },
    { icon: MapIcon, label: 'Works while Maps or Waze is open' },
    { icon: CircleStop, label: 'Stops when you end the trip' },
  ];

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-black/60 backdrop-blur-sm" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="trip-recording-title"
        aria-describedby="trip-recording-text"
        className="ck-canvas w-full max-w-lg rounded-t-3xl border-t border-[var(--ck-glass-border)] px-6 pb-[max(1.5rem,var(--safe-b))] pt-3"
      >
        <div className="mx-auto h-1 w-10 rounded-full bg-[var(--ck-raised-border)]" aria-hidden />
        <div
          className="mt-6 flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--ck-glass-border)] bg-[var(--ck-raised)] ck-accent"
          aria-hidden
        >
          <Route className="h-6 w-6" />
        </div>
        <h2 id="trip-recording-title" className="ck-head mt-4 text-[22px] font-bold ck-text">
          Record your trip route
        </h2>
        <p id="trip-recording-text" className="mt-2 text-[15px] ck-muted">
          Roam Driver collects location data to record the route and distance of your trips, even when the app is closed or not in use.
        </p>
        <ul className="mt-3">
          {rows.map(({ icon: Icon, label }) => (
            <li key={label} className="flex min-h-12 items-center gap-3 text-[15px] ck-text">
              <Icon className="h-5 w-5 shrink-0 ck-accent" aria-hidden />
              {label}
            </li>
          ))}
        </ul>
        <div className="mt-5 flex flex-col gap-3">
          <button ref={acceptRef} type="button" onClick={onAccept} className="ck-btn ck-btn-primary w-full">
            Agree
          </button>
          <button type="button" onClick={onDecline} className="ck-btn ck-btn-secondary w-full">
            Not now
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
