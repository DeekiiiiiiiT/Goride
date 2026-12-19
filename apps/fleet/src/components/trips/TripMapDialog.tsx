import React from 'react';
import { AlertCircle } from 'lucide-react';
import { Trip } from '../../types/data';
import { LeafletMap } from '../maps/LeafletMap';
import { LedgerSheet, phoneBtn } from '../finance/ledgerPhone';
import { cx } from '../reports/reportsUi';

interface TripMapDialogProps {
  trip: Trip | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Trip route (Stitch file 13 screen 81): a full-height bottom sheet on phones, a centred card on desktop.
 * Pickup → dropoff under the title, the map, and one Close button.
 */
export function TripMapDialog({ trip, open, onOpenChange }: TripMapDialogProps) {
  if (!trip || !open) return null;

  const route = trip.route || [];
  const hasRoute = route.length > 0;
  const from = trip.pickupLocation && trip.pickupLocation !== 'Manual Entry' ? trip.pickupLocation : '';
  const to = trip.dropoffLocation || '';
  const close = () => onOpenChange(false);

  return (
    <LedgerSheet
      title="Trip route"
      subtitle={from && to ? `${from} → ${to}` : from || to || undefined}
      onClose={close}
      full
      testId="trip-route-sheet"
      footer={
        <button type="button" className={cx(phoneBtn.secondary, 'lg:w-auto lg:ml-auto lg:flex')} onClick={close}>
          Close
        </button>
      }
    >
      <div className="relative h-[320px] w-full overflow-hidden rounded-[20px] border border-[#eef0f6] bg-[#f5f6fe] lg:h-[420px] dark:border-slate-800 dark:bg-slate-800/60">
        {hasRoute ? (
          <LeafletMap route={route} height="100%" startMarker={route[0]} endMarker={route[route.length - 1]} />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-[#64748b] dark:text-slate-400">
            <span className="rounded-full bg-white p-4 dark:bg-slate-900">
              <AlertCircle className="h-8 w-8" aria-hidden="true" />
            </span>
            <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">No route saved for this trip</p>
            <p className="text-[14px]">The driver app did not record location points for this trip.</p>
          </div>
        )}
      </div>
      {from || to ? (
        <div className="mt-4 flex flex-wrap gap-2 text-[13px]">
          {from ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#d1fae5] px-3 py-1 font-semibold text-[#047857]">
              <span aria-hidden className="h-2 w-2 rounded-full bg-current" /> Pickup · {from}
            </span>
          ) : null}
          {to ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ffe4e6] px-3 py-1 font-semibold text-[#be123c]">
              <span aria-hidden className="h-2 w-2 rounded-full bg-current" /> Dropoff · {to}
            </span>
          ) : null}
        </div>
      ) : null}
    </LedgerSheet>
  );
}
