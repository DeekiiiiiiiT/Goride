import React from 'react';
import { Car, KeyRound, Package } from 'lucide-react';
import { Chip, IconCircle, Panel, SCard } from './settingsLook';
import { SettingsHead } from './SettingsHead';
import { useBusinessConfig, type ServiceLine } from '../auth/BusinessConfigContext';

const LINE_META: Record<ServiceLine, { label: string; icon: typeof Car; tone: 'indigo' | 'violet' | 'emerald' }> = {
  rideshare: {
    label: 'Rideshare',
    icon: Car,
    tone: 'indigo',
  },
  rush_delivery: {
    label: 'Deliveries',
    icon: Package,
    tone: 'violet',
  },
  rental: {
    label: 'Rental',
    icon: KeyRound,
    tone: 'emerald',
  },
};

/** Read-only — Roam staff add/remove platforms via roamfleet.co/admin. */
export function ServiceLinesSettingsCard() {
  const { serviceLines } = useBusinessConfig();

  return (
    <SCard>
      <SettingsHead title="Your platforms">
        Contact Roam to add or remove one.
      </SettingsHead>
      <div className="space-y-3">
        {(Object.keys(LINE_META) as ServiceLine[]).filter((line) => line !== 'rental' || serviceLines.includes('rental')).map((line) => {
          const meta = LINE_META[line];
          const Icon = meta.icon;
          const enabled = serviceLines.includes(line);
          return (
            <Panel key={line} className="flex items-start gap-3 p-4">
              <IconCircle tone={meta.tone} size={40}>
                <Icon className="h-5 w-5" />
              </IconCircle>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2 md:justify-start">
                  <p className="text-[15px] font-bold text-[#0b1026] dark:text-slate-100">{meta.label}</p>
                  <Chip tone={enabled ? 'emerald' : 'neutral'}>{enabled ? 'Enabled' : 'Not enabled'}</Chip>
                </div>
              </div>
            </Panel>
          );
        })}
      </div>
    </SCard>
  );
}
