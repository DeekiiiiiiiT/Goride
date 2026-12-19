import React from 'react';
import { Car, ChevronRight } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useCurrentDriver } from '../../hooks/useCurrentDriver';
import { useDriverProfileExtras } from '../../hooks/useDriverProfileExtras';

/**
 * Home "your car" status panel (Stitch home_today_instrument_cluster): name + plate,
 * tap opens My Vehicle. Shows the saved copy My Vehicle / Profile keep on the phone and never
 * reads the server itself. Hidden until that copy exists (first visit to My Vehicle or Profile).
 */
export function HomeCarPanel({ onOpen }: { onOpen?: () => void }) {
  const { user } = useAuth();
  const { driverRecord } = useCurrentDriver();
  const { vehicle } = useDriverProfileExtras(driverRecord, user, { savedOnly: true });
  if (!vehicle || !onOpen) return null;

  const title = `${vehicle.make ?? ''} ${vehicle.model ?? ''} ${vehicle.year ?? ''}`.replace(/\s+/g, ' ').trim() || 'My car';
  const plate = (vehicle.licensePlate as string | undefined) || (vehicle.plateNumber as string | undefined) || null;

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`My Vehicle: ${title}${plate ? `, ${plate}` : ''}`}
      className="ck-glass flex min-h-[72px] w-full items-center gap-3 p-3 text-left transition-transform active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-[var(--ck-mint)]"
    >
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--ck-raised)] ck-accent">
        <Car className="h-6 w-6" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold ck-text">{title}</span>
        {plate ? (
          <span className="mt-1 inline-block">
            <span className="ck-plate">{plate}</span>
          </span>
        ) : null}
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 ck-muted" aria-hidden />
    </button>
  );
}
