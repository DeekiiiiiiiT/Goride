import React from 'react';
import { CockpitSheet } from '../cockpit/CockpitSheet';
import { InfoTip } from '../cockpit/InfoTip';
import { NavigationPreferenceOptions } from './NavigationPreferenceOptions';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  variant?: 'independent' | 'fleet';
};

export function NavigationPreferenceSheet({ open, onOpenChange, variant = 'independent' }: Props) {
  return (
    <CockpitSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Navigation"
      footer={
        <button type="button" className="ck-btn ck-btn-primary w-full" onClick={() => onOpenChange(false)}>
          Done
        </button>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center gap-1 text-[15px] ck-muted">
          Opens directions in
          <InfoTip label="About navigation" text="Trips open turn-by-turn directions in the app you pick here. It's saved on this phone." />
        </div>
        <NavigationPreferenceOptions variant={variant} />
      </div>
    </CockpitSheet>
  );
}
