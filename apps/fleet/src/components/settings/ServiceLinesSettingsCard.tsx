import React, { useState } from 'react';
import { Car, KeyRound, Package } from 'lucide-react';
import { btn, Chip, IconCircle, Panel, SCard } from './settingsLook';
import { SettingsHead } from './SettingsHead';
import { AddRental } from './AddRental';
import { useAuth } from '../auth/AuthContext';
import { AskPlan, askedFor } from '../../plan/AskPlan';
import { CheckPlan } from '../../plan/CheckPlan';
import { useMine, usePlan } from '../../plan/PlanContext';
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

/** The owner can add Rental, or on a package for each service the other one, after checking the sum. Roam staff add or remove the rest via roamfleet.co/admin. */
export function ServiceLinesSettingsCard() {
  const { serviceLines } = useBusinessConfig();
  const { resolvedRole } = useAuth();
  const [adding, setAdding] = useState(false);
  const inPlan = usePlan().on('rental');
  const owner = resolvedRole === 'fleet_owner';
  const { data: mine } = useMine(owner || !inPlan);
  // On a package for each service the server says what can be added. An installed app isn't told, so there they ask Roam.
  const byLine = !!mine?.canChoose, adds = byLine && mine?.standing?.is !== 'look_only' ? mine?.canAdd ?? [] : [];
  const [line, setLine] = useState<'rideshare' | 'rental' | null>(null);
  const canAdd = owner && !serviceLines.includes('rental') && (!byLine || adds.includes('rental'));

  return (
    <SCard>
      <SettingsHead title="Your platforms">
        Contact Roam to add or remove one.
      </SettingsHead>
      <div className="space-y-3">
        {(Object.keys(LINE_META) as ServiceLine[]).filter((line) => line !== 'rental' || canAdd || serviceLines.includes('rental')).map((line) => {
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
                {byLine && owner && (line === 'rental' || line === 'rideshare') && adds.includes(line) ? <button type="button" className={`${btn.secondary} mt-3`} onClick={() => setLine(line)}>{`Add ${meta.label}`}</button> : null}
                {!byLine && line === 'rental' && canAdd ? <button type="button" className={`${btn.secondary} mt-3`} onClick={() => setAdding(true)} disabled={!inPlan && askedFor(mine, 'rental')}>{inPlan ? 'Add Rental' : askedFor(mine, 'rental') ? 'Asked' : 'Ask for this'}</button> : null}
              </div>
            </Panel>
          );
        })}
      </div>
      {adding && !inPlan ? <AskPlan ask={{ kind: 'feature', feature: 'rental' }} name="Rental" onClose={() => setAdding(false)} /> : adding ? <AddRental onClose={() => setAdding(false)} /> : null}
      {line && mine ? <CheckPlan mine={mine} start={{ kind: 'line', line }} onClose={() => setLine(null)} onDone={() => setLine(null)} /> : null}
    </SCard>
  );
}
