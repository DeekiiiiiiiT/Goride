import React, { useEffect, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { btn, Panel, SCard } from './settingsLook';
import { SettingsHead } from './SettingsHead';
import { cn } from '../ui/utils';
import { useBusinessConfig } from '../auth/BusinessConfigContext';
import { OnPhone } from '../phone/PhoneFrame';

const STORAGE_KEY = 'roam_fleet_setup_checklist';

type ChecklistItem = { id: string; label: string; lines: Array<'rideshare' | 'rush_delivery' | 'both' | 'rental'> };

const ITEMS: ChecklistItem[] = [
  { id: 'import-trips', label: 'Import first rideshare trip batch', lines: ['rideshare', 'both'] },
  { id: 'add-drivers', label: 'Add or invite drivers', lines: ['rideshare', 'both'] },
  { id: 'earnings-policy', label: 'Configure earnings policy', lines: ['rideshare', 'both', 'rush_delivery'] },
  { id: 'invite-courier', label: 'Invite your first courier', lines: ['rush_delivery', 'both'] },
  { id: 'assign-vehicles', label: 'Assign vehicles to drivers or couriers', lines: ['rideshare', 'rush_delivery', 'both'] },
  { id: 'scope-switcher', label: 'Check that the Rideshare / Delivery switch filters reports', lines: ['both'] },
  { id: 'rental-price', label: 'Offer your first car for rent', lines: ['rental'] },
  { id: 'rental-agreement', label: 'Add your rental agreement wording', lines: ['rental'] },
  { id: 'recon-week', label: 'Check one week by hand before settling', lines: ['rush_delivery', 'both'] },
];

function loadDone(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as string[];
    return new Set(arr);
  } catch {
    return new Set();
  }
}

function saveDone(done: Set<string>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...done]));
  } catch {
    /* ignore */
  }
}

export function FleetSetupChecklistCard() {
  const { serviceLines } = useBusinessConfig();
  const [done, setDone] = useState<Set<string>>(() => loadDone());
  const [highlight, setHighlight] = useState(false);

  useEffect(() => {
    setDone(loadDone());
    if (localStorage.getItem('roam_fleet_show_checklist') === '1') {
      setHighlight(true);
      localStorage.removeItem('roam_fleet_show_checklist');
    }
  }, []);

  const shape = useMemo(() => {
    const hasRide = serviceLines.includes('rideshare');
    const hasRush = serviceLines.includes('rush_delivery');
    if (hasRide && hasRush) return 'both' as const;
    if (hasRush) return 'rush_delivery' as const;
    if (!hasRide && serviceLines.includes('rental')) return 'rental' as const;
    return 'rideshare' as const;
  }, [serviceLines]);

  const visible = ITEMS.filter((item) => item.lines.includes(shape));

  const toggle = (id: string) => {
    const next = new Set(done);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setDone(next);
    saveDone(next);
  };

  const completed = visible.filter((i) => done.has(i.id)).length;

  return (
    <SCard className={highlight ? 'ring-2 ring-[#818cf8] ring-offset-2' : undefined}>
      <SettingsHead title="Setup checklist">
        {completed}/{visible.length} done
      </SettingsHead>
      <OnPhone>
        <p className="mb-3 text-[15px] font-semibold text-[#0b1026]">{completed}/{visible.length} done</p>
      </OnPhone>
      <Panel className="divide-y divide-[#e9ecf5] overflow-hidden dark:divide-slate-700">
        {visible.map((item) => {
          const isDone = done.has(item.id);
          return (
            <button
              key={item.id}
              type="button"
              role="checkbox"
              aria-checked={isDone}
              onClick={() => toggle(item.id)}
              className="flex min-h-[56px] w-full items-center gap-3 px-4 py-2 text-left text-[15px] transition-colors hover:bg-white/70 md:min-h-[52px] dark:hover:bg-slate-800"
            >
              <span
                aria-hidden
                className={cn(
                  'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
                  isDone ? 'bg-[#059669] text-white' : 'border-[1.5px] border-[#cbd5e1] bg-white dark:bg-slate-900',
                )}
              >
                {isDone ? <Check className="h-4 w-4" strokeWidth={3} /> : null}
              </span>
              <span className={isDone ? 'text-[#94a3b8] line-through' : 'text-[#0b1026] dark:text-slate-200'}>{item.label}</span>
            </button>
          );
        })}
      </Panel>
      <button
        type="button"
        className={cn(btn.secondary, 'mt-4 w-full md:w-auto')}
        onClick={() => {
          setDone(new Set());
          saveDone(new Set());
        }}
      >
        Reset checklist
      </button>
    </SCard>
  );
}
