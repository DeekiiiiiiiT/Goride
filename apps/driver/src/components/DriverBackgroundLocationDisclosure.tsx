import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, MapPin, X } from 'lucide-react';
import { useDispatchConfig } from '@roam/hauler-dispatch';
import { acceptDriverBackgroundLocationDisclosure } from '../utils/driverLocationDisclosure';
import { InfoTip } from './cockpit/InfoTip';

type Props = {
  open: boolean;
  onAccept: () => void;
  onDecline: () => void;
};

/** COCKPIT location sensor sheet (Stitch location_access_cockpit_sensor_sheet). */
export function DriverBackgroundLocationDisclosure({ open, onAccept, onDecline }: Props) {
  const { dispatchMode } = useDispatchConfig();
  const isHaul = dispatchMode === 'haulage';
  const allowRef = useRef<HTMLButtonElement>(null);
  const declineRef = useRef(onDecline);
  declineRef.current = onDecline;

  useEffect(() => {
    if (!open) return;
    const returnTo = document.activeElement as HTMLElement | null;
    allowRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') declineRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      returnTo?.focus?.();
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const handleAccept = () => {
    acceptDriverBackgroundLocationDisclosure();
    onAccept();
  };

  const uses = isHaul ? ['Nearby freight jobs', 'Trip distance'] : ['Nearby ride requests', 'Trip distance and fare'];

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-black/60 backdrop-blur-sm"
      role="presentation"
      onClick={onDecline}
    >
      <div
        className="ck-canvas w-full max-w-lg rounded-t-3xl border-t border-[var(--ck-glass-border)] px-6 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] pt-3 shadow-[inset_0_1px_0_var(--ck-glass-highlight)]"
        role="dialog"
        aria-labelledby="driver-location-disclosure-title"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto h-1 w-10 rounded-full bg-[var(--ck-raised-border)]" aria-hidden />
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onDecline}
            aria-label="Close"
            className="flex h-12 w-12 items-center justify-center rounded-full ck-text hover:bg-[var(--ck-raised)]"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <div
          className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--ck-glass-border)] bg-[var(--ck-raised)] ck-accent"
          aria-hidden
        >
          <MapPin className="h-6 w-6" />
        </div>
        <div className="mt-4 flex items-center gap-1">
          <h2 id="driver-location-disclosure-title" className="ck-head text-[22px] font-bold ck-text">
            Use your location for trips
          </h2>
          <InfoTip
            label="How location is used"
            text="Location is used only while you're online for nearby requests and trip distance."
          />
        </div>
        <ul className="mt-2 space-y-1">
          {uses.map((u) => (
            <li key={u} className="flex min-h-11 items-center gap-3 text-[15px] ck-text">
              <CheckCircle2 className="h-5 w-5 shrink-0 ck-accent" aria-hidden />
              {u}
            </li>
          ))}
        </ul>
        <div className="mt-6 flex flex-col gap-3">
          <button type="button" onClick={onDecline} className="ck-btn ck-btn-secondary w-full">
            Not now
          </button>
          <button ref={allowRef} type="button" onClick={handleAccept} className="ck-btn ck-btn-primary w-full">
            Allow location
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
