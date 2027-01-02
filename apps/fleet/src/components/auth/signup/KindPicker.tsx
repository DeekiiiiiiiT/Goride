// Shared by the first sign-up screen and step 1 of the setup steps. Look: Stitch screen 13 (Roam Fleet sign-in flow).
import React from 'react';
import { Car, CarTaxiFront, Check, KeyRound, Package, Ship, Truck } from 'lucide-react';
import { inApp } from '../../../plan/PlanContext';
import { TRANSPORT_KINDS, type OpenKindId, type TransportKindId } from '../../../config/transportKinds';

const LOOK: Record<TransportKindId, { icon: typeof Car; description?: string }> = {
  rideshare: { icon: Car, description: 'Uber, inDrive and other ride apps, with driver pay.' },
  delivery: { icon: Package },
  taxi: { icon: CarTaxiFront },
  rental: { icon: KeyRound, description: 'Cars rented to the public by the day, week or month.' },
  trucking: { icon: Truck },
  shipping: { icon: Ship },
};

export const KIND_TITLE = 'What do you run?';

/** `freeDays` comes from the server, and only while packages are for sale. */
export function KindPicker({ value, onChange, freeDays }: { value: OpenKindId; onChange: (kind: OpenKindId) => void; freeDays?: number | null }) {
  return (
    <fieldset>
      <legend className="sr-only">{KIND_TITLE}</legend>
      {freeDays && !inApp() ? <p data-testid="free-days" className="mb-4 text-[16px] font-semibold text-[#047857] dark:text-[#6ee7b7]">{`${freeDays} days free. No card.`}</p> : null}
      <div className="space-y-3">
        {TRANSPORT_KINDS.filter((k) => k.open).map((k) => {
          const { icon: Icon, description } = LOOK[k.id];
          const on = value === k.id;
          return (
            <label
              key={k.id}
              className={`flex w-full cursor-pointer items-center gap-4 rounded-[20px] border-2 p-4 transition-colors focus-within:ring-2 focus-within:ring-[#4f46e5] focus-within:ring-offset-2 dark:focus-within:ring-offset-[#0b0b14] ${
                on
                  ? 'border-[#4f46e5] bg-[#eef2ff] dark:border-[#818cf8] dark:bg-[#1e1b4b]'
                  : 'border-[#e2e8f0] bg-[#ffffff] hover:border-[#cbd5e1] dark:border-[#2a2a35] dark:bg-[#16161f]'
              }`}
            >
              <input
                type="radio"
                name="fleet-kind"
                value={k.id}
                checked={on}
                onChange={() => onChange(k.id as OpenKindId)}
                className="sr-only"
              />
              <span
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${
                  on ? 'bg-[#4f46e5] text-[#ffffff]' : 'bg-[#f1f5f9] text-[#475569] dark:bg-[#2a2a35] dark:text-[#e2e8f0]'
                }`}
              >
                <Icon className="h-6 w-6" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[17px] font-semibold text-[#0f172a] dark:text-[#f8fafc]">{k.label}</span>
                {description ? (
                  <span className="mt-0.5 block text-[14px] leading-snug text-[#64748b] dark:text-[#a1a1aa]">{description}</span>
                ) : null}
              </span>
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 ${
                  on ? 'border-[#4f46e5] bg-[#4f46e5] text-[#ffffff]' : 'border-[#cbd5e1] dark:border-[#3f3f46]'
                }`}
                aria-hidden
              >
                {on ? <Check className="h-4 w-4" strokeWidth={3} /> : null}
              </span>
            </label>
          );
        })}
      </div>

      <div className="mt-3 divide-y divide-[#e2e8f0] rounded-[20px] border border-[#e2e8f0] bg-[#f8fafc] px-4 dark:divide-[#2a2a35] dark:border-[#2a2a35] dark:bg-[#16161f]">
        {TRANSPORT_KINDS.filter((k) => !k.open).map((k) => {
          const { icon: Icon } = LOOK[k.id];
          return (
            <label key={k.id} className="flex min-h-[48px] cursor-not-allowed items-center gap-3">
              <input type="radio" name="fleet-kind" value={k.id} disabled className="sr-only" />
              <Icon className="h-5 w-5 shrink-0 text-[#64748b] dark:text-[#a1a1aa]" aria-hidden />
              <span className="flex-1 text-[15px] font-medium text-[#475569] dark:text-[#a1a1aa]">{k.label}</span>{' '}
              <span className="rounded-full bg-[#e2e8f0] px-2.5 py-1 text-xs font-medium text-[#475569] dark:bg-[#2a2a35] dark:text-[#d4d4d8]">
                Coming soon
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
