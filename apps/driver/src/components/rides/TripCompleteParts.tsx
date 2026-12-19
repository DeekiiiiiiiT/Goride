import React from 'react';
import { format } from 'date-fns';
import { Check } from 'lucide-react';

/** Shared COCKPIT trip-complete frame (Stitch cash_trip_complete / trip_complete_card read-outs). */
export function TripCompleteFrame({
  title,
  when,
  children,
  onDone,
}: {
  title: string;
  when: Date;
  children: React.ReactNode;
  onDone: () => void;
}) {
  return (
    <div className="ck-canvas flex h-full min-h-0 flex-col">
      <div className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col items-center gap-4 overflow-y-auto px-4 pb-3 pt-10">
        <span
          className="flex h-[72px] w-[72px] items-center justify-center rounded-full border-2 border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] ck-accent shadow-[0_0_28px_rgba(133,248,196,0.3)]"
          aria-hidden
        >
          <Check className="h-8 w-8" strokeWidth={2.5} />
        </span>
        <div className="text-center" role="status">
          <h1 className="ck-head text-[28px] font-extrabold leading-tight ck-text">{title}</h1>
          <p className="mt-1 text-[14px] ck-muted">{format(when, "EEEE d MMMM yyyy '·' h:mm a")}</p>
        </div>
        <div className="w-full space-y-3">{children}</div>
        <button
          type="button"
          onClick={() => {
            window.dispatchEvent(new CustomEvent('roam-driver-open-page', { detail: 'earnings' }));
            onDone();
          }}
          className="ck-btn ck-btn-secondary w-full"
        >
          View in Roam trip earnings
        </button>
      </div>
      <div className="mx-auto w-full max-w-lg shrink-0 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
        <button type="button" onClick={onDone} className="ck-btn ck-btn-primary w-full">
          Continue
        </button>
      </div>
    </div>
  );
}

export function ReadoutRow({ label, value, tone = 'default', big = false }: { label: string; value: string; tone?: 'default' | 'mint' | 'gold'; big?: boolean }) {
  const color = tone === 'mint' ? 'ck-accent' : tone === 'gold' ? 'ck-gold' : 'ck-text';
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={big ? 'text-[16px] font-semibold ck-text' : 'text-[15px] ck-muted'}>{label}</span>
      <span className={`ck-num ${big ? 'text-[20px] font-bold' : 'text-[15px]'} ${color}`}>{value}</span>
    </div>
  );
}
