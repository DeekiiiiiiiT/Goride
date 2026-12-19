import React from 'react';
import { Trip } from '../../types/data';
import { ConfirmPopup, jd } from '../business-finance/bfLook';

interface DeleteConfirmationDialogProps {
  trip: Trip | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  isDeleting?: boolean;
  /** When false, the pay week is already locked and the payout will not change. */
  weekOpen?: boolean;
}

function when(value: string | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value.slice(0, 10);
  return d.toLocaleString('en-GB', {
    timeZone: 'America/Jamaica',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

/** Delete trip (open week) or "This pay week is closed" — a bottom sheet on phones, a card on desktop. */
export function DeleteConfirmationDialog({ trip, open, onOpenChange, onConfirm, isDeleting, weekOpen = true }: DeleteConfirmationDialogProps) {
  if (!trip) return null;

  return (
    <ConfirmPopup
      open={open}
      onOpenChange={onOpenChange}
      title={weekOpen ? 'Delete this trip?' : 'This pay week is closed'}
      confirmLabel={weekOpen ? 'Delete trip' : undefined}
      onConfirm={weekOpen ? onConfirm : undefined}
      busy={!!isDeleting}
      danger
      testId="delete-trip-confirm"
    >
      <dl className="space-y-1 rounded-2xl bg-[#f5f6fe] p-4 text-[14px] dark:bg-slate-800/60">
        <div className="flex justify-between gap-3">
          <dt>Date</dt>
          <dd className="text-right font-semibold text-[#0b1026] dark:text-slate-100">{when(trip.requestTime || trip.date)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>Amount</dt>
          <dd className="text-right font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">{jd(trip.amount)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>Driver</dt>
          <dd className="text-right font-semibold text-[#0b1026] dark:text-slate-100">{trip.driverName || '—'}</dd>
        </div>
      </dl>
      <p>
        {weekOpen
          ? 'This fare and its cash will come off that driver’s open pay week.'
          : 'This trip stays. A closed pay week cannot be changed.'}
      </p>
    </ConfirmPopup>
  );
}
