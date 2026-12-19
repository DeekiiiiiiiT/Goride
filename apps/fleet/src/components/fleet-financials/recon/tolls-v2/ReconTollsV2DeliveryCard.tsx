import React from 'react';
import { Check } from 'lucide-react';
import { Skeleton } from '../../../ui/skeleton';
import { useTollV2Desk } from './useTollV2Desk';
import { TollV2SecondaryButton } from './TollV2Buttons';

export function ReconTollsV2DeliveryCard({
  weekKey,
  onGoToRideshare,
}: {
  weekKey: string;
  onGoToRideshare: () => void;
}) {
  const deskQuery = useTollV2Desk(weekKey);
  const sealed = deskQuery.data?.sealed === true;

  if (deskQuery.isLoading) {
    return (
      <div
        className="rounded-[20px] border border-[#eef0f6] bg-white p-6"
        data-testid="toll-v2-delivery-card"
        aria-busy="true"
      >
        <Skeleton className="h-4 w-72 max-w-full" />
        <Skeleton className="mt-4 h-11 w-48 rounded-2xl" />
      </div>
    );
  }

  return (
    <div
      className="rounded-[20px] border border-[#eef0f6] bg-white p-6"
      data-testid="toll-v2-delivery-card"
    >
      {sealed ? (
        <p className="flex items-center gap-2 text-[15px] font-medium text-[#059669]">
          <Check className="h-5 w-5 shrink-0" aria-hidden />
          Tolls for this week are sealed
        </p>
      ) : (
        <p className="text-[15px] text-[#0b1026]">
          Tolls are reconciled once for the whole fleet, in the Rideshare week.
        </p>
      )}
      <TollV2SecondaryButton type="button" className="mt-4" onClick={onGoToRideshare}>
        Go to the Rideshare week
      </TollV2SecondaryButton>
    </div>
  );
}
