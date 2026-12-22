import React from 'react';
import { format } from 'date-fns';
import { Check } from 'lucide-react';
import { HudPage } from './RideHud';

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
    <HudPage
      title={title}
      footer={
        <button type="button" onClick={onDone} className="ck-btn ck-btn-primary w-full">
          Continue
        </button>
      }
    >
        <span
          className="mx-auto mt-2 flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] ck-accent shadow-[0_0_28px_rgba(133,248,196,0.3)]"
          aria-hidden
        >
          <Check className="h-7 w-7" strokeWidth={2.5} />
        </span>
        <div className="text-center" role="status">
          <span className="sr-only">{title}</span>
          <p className="text-[14px] ck-muted">{format(when, "EEEE d MMMM yyyy '·' h:mm a")}</p>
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
    </HudPage>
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
