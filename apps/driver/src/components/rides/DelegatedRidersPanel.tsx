import React, { useState } from 'react';
import { ChevronDown, Users } from 'lucide-react';
import type { DelegatedRiderListItem } from '@roam/types/delegatedRide';

// COCKPIT: mint = picked up, gold = on the way / at pickup, grey = waiting.
const STATUS_DOT: Record<DelegatedRiderListItem['status'], string> = {
  picked_up: 'bg-[var(--ck-mint)]',
  arrived: 'bg-[var(--ck-gold)]',
  en_route: 'bg-[var(--ck-gold)]',
  waiting: 'bg-[var(--ck-raised-border)]',
};

type Props = {
  riders: DelegatedRiderListItem[];
  defaultOpen?: boolean;
};

export function DelegatedRidersPanel({ riders, defaultOpen = true }: Props) {
  const [open, setOpen] = useState(defaultOpen);

  if (riders.length === 0) return null;

  return (
    <div className="ck-glass mb-3 rounded-2xl">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-12 w-full touch-manipulation items-center justify-between gap-3 px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-[var(--ck-mint)]"
        aria-expanded={open}
      >
        <span className="flex items-center gap-2 text-[15px] font-semibold ck-text">
          <Users className="h-5 w-5 ck-accent" aria-hidden />
          Riders ({riders.length})
        </span>
        <ChevronDown className={`size-5 shrink-0 ck-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open ? (
        <ul className="border-t border-[var(--ck-glass-border)] px-2 pb-2">
          {riders.map((rider) => (
            <li key={rider.id} className="flex min-h-12 items-center gap-3 rounded-xl px-2 py-2">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[rider.status]}`} aria-hidden />
              <span className="min-w-0 flex-1 truncate text-[15px] font-medium ck-text">{rider.name}</span>
              <span className="shrink-0 text-[13px] font-medium ck-muted">{rider.statusLabel}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
