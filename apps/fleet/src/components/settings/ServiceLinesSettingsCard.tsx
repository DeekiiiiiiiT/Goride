import React from 'react';
import { Car, Package } from 'lucide-react';
import { Chip, IconCircle, Panel, SCard } from './settingsLook';
import { SettingsHead } from './SettingsHead';
import { useBusinessConfig } from '../auth/BusinessConfigContext';

type ServiceLine = 'rideshare' | 'rush_delivery';

const LINE_META: Record<ServiceLine, { label: string; description: string; icon: typeof Car; tone: 'indigo' | 'violet' }> = {
  rideshare: {
    label: 'Rideshare',
    description: 'Uber-style driver trips, imports, and settlements.',
    icon: Car,
    tone: 'indigo',
  },
  rush_delivery: {
    label: 'Deliveries',
    description: 'Couriers, live delivery revenue, and weekly settlement.',
    icon: Package,
    tone: 'violet',
  },
};

/** Read-only — Roam staff add/remove platforms via roamfleet.co/admin. */
export function ServiceLinesSettingsCard() {
  const { serviceLines } = useBusinessConfig();

  return (
    <SCard>
      <SettingsHead title="Your platforms">
        Platforms enabled for this fleet. Contact Roam to add or remove Rideshare or Deliveries.
      </SettingsHead>
      <div className="space-y-3">
        {(Object.keys(LINE_META) as ServiceLine[]).map((line) => {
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
                <p className="mt-1 text-[13px] leading-5 text-[#64748b] dark:text-slate-400">{meta.description}</p>
              </div>
            </Panel>
          );
        })}
      </div>
    </SCard>
  );
}
