import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { CockpitSheet } from '../cockpit/CockpitSheet';
import { RIDE_CANCEL_REASONS } from './rideCancelReasons';

type Props = {
  open: boolean;
  cancelReason: string;
  advancing: boolean;
  onReasonChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
};

/** The one "Cancel this ride?" sheet for en route, arrived and on trip (Stitch cancel_this_ride_safe_stop_sheet). */
export function RideCancelSheet({ open, cancelReason, advancing, onReasonChange, onClose, onConfirm }: Props) {
  return (
    <CockpitSheet
      open={open}
      onOpenChange={(o) => (!o ? onClose() : undefined)}
      title="Cancel this ride?"
      dismissible={!advancing}
      layer={230}
      footer={
        <>
          <button type="button" className="ck-btn ck-btn-secondary w-full" disabled={advancing} onClick={onClose}>
            Keep ride
          </button>
          <button
            type="button"
            disabled={advancing}
            onClick={onConfirm}
            className="ck-btn ck-btn-danger w-full gap-2"
          >
            <AlertTriangle className="h-5 w-5" aria-hidden />
            {advancing ? 'Cancelling…' : 'Confirm cancel'}
          </button>
        </>
      }
    >
      <div role="radiogroup" aria-label="Reason" className="divide-y divide-[var(--ck-glass-border)]">
        {RIDE_CANCEL_REASONS.map((r) => {
          const on = cancelReason === r.value;
          return (
            <button
              key={r.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onReasonChange(r.value)}
              className="flex min-h-14 w-full items-center gap-4 text-left text-[16px] ck-text"
            >
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
                  on ? 'border-[var(--ck-primary)]' : 'border-[var(--ck-raised-border)]'
                }`}
                aria-hidden
              >
                {on ? <span className="h-3 w-3 rounded-full bg-[var(--ck-primary)]" /> : null}
              </span>
              {r.label}
            </button>
          );
        })}
      </div>
    </CockpitSheet>
  );
}
