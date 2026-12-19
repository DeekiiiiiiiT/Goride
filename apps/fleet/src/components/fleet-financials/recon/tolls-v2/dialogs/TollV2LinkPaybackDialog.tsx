import React, { useState } from 'react';
import { Link2 } from 'lucide-react';
import type { TollV2Charge, TollV2Payback } from '../types';
import { chargeWhen, fmtTollMinor } from '../tollV2Format';
import { TollV2PrimaryButton, TollV2SecondaryButton } from '../TollV2Buttons';
import { TollV2Popup } from '../TollV2Popup';
import { cn } from '../../../../ui/utils';

export function TollV2LinkPaybackDialog({
  open,
  onOpenChange,
  payback,
  charges,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  payback: TollV2Payback | null;
  charges: TollV2Charge[];
  busy: boolean;
  onConfirm: (charge: TollV2Charge) => void | Promise<void>;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const picked = charges.find((c) => c.id === selected) ?? charges[0];

  if (!payback) return null;

  return (
    <TollV2Popup
      busy={busy}
      open={open}
      onOpenChange={onOpenChange}
      title="Which toll did Uber pay back?"
      description="Pick the toll that matches this payback."
      icon={<Link2 className="h-5 w-5" />}
      footer={
        <>
          <TollV2SecondaryButton type="button" onClick={() => onOpenChange(false)}>
            Cancel
          </TollV2SecondaryButton>
          <TollV2PrimaryButton type="button" disabled={busy || !picked} onClick={() => picked && void onConfirm(picked)}>
            Use this toll
          </TollV2PrimaryButton>
        </>
      }
    >
      {charges.length === 0 ? (
        <p className="rounded-2xl bg-[#f5f6fe] px-4 py-4 text-[15px] text-[#475569] dark:bg-slate-800/60 dark:text-slate-300">
          No open toll this week matches a payback.
        </p>
      ) : (
        <div className="max-h-[50vh] space-y-2 overflow-y-auto" role="radiogroup" aria-label="Tolls">
          {charges.map((c) => {
            const checked = (selected ?? charges[0]?.id) === c.id;
            return (
              <label
                key={c.id}
                className={cn(
                  'flex min-h-[56px] cursor-pointer items-center gap-3 rounded-2xl border-[1.5px] px-4 py-3 transition',
                  checked
                    ? 'border-[#4f46e5] bg-[#eef2ff] dark:bg-indigo-950/40'
                    : 'border-[#e2e8f0] bg-white hover:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900',
                )}
              >
                <input type="radio" className="h-5 w-5 shrink-0 accent-[#4f46e5]" checked={checked} onChange={() => setSelected(c.id)} />
                <span className="min-w-0 flex-1 text-[15px] text-[#0b1026] dark:text-slate-100">
                  {chargeWhen(c.occurredAt)} · {c.plazaName || 'Toll'}
                </span>
                <span className="shrink-0 text-[15px] font-bold tabular-nums text-[#0b1026] dark:text-slate-100">{fmtTollMinor(c.amountMinor)}</span>
              </label>
            );
          })}
        </div>
      )}
    </TollV2Popup>
  );
}
