import React from 'react';
import { CheckCheck } from 'lucide-react';
import { TollV2PrimaryButton, TollV2SecondaryButton } from '../TollV2Buttons';
import { chargeWhen, fmtTollMinor, tripPill } from '../tollV2Format';
import type { TollV2Charge, TollV2Suggestion } from '../types';
import { TollV2Popup } from '../TollV2Popup';

type Row = { charge: TollV2Charge; suggestion: TollV2Suggestion };

export function TollV2ConfirmAllSureDialog({
  open,
  onOpenChange,
  rows,
  onConfirm,
  busy,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  rows: Row[];
  onConfirm: () => void;
  busy: boolean;
}) {
  const total = rows.reduce((n, r) => n + (r.suggestion.paidBackMinor || 0), 0);

  return (
    <TollV2Popup
      busy={busy}
      open={open}
      onOpenChange={onOpenChange}
      title={`Confirm all sure matches (${rows.length})`}
      description="You can undo any of them afterwards."
      icon={<CheckCheck className="h-5 w-5" />}
      width="md"
      footer={
        <>
          <TollV2SecondaryButton type="button" onClick={() => onOpenChange(false)}>
            Cancel
          </TollV2SecondaryButton>
          <TollV2PrimaryButton type="button" disabled={busy} onClick={onConfirm} data-testid="toll-v2-confirm-all">
            Confirm {rows.length}
          </TollV2PrimaryButton>
        </>
      }
    >
      <ul className="max-h-72 space-y-2 overflow-y-auto">
        {rows.map(({ charge, suggestion }) => (
          <li key={suggestion.suggestionId} className="rounded-2xl bg-[#f5f6fe] px-4 py-3 dark:bg-slate-800/60">
            <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">
              {chargeWhen(charge.occurredAt)} {charge.plazaName || 'toll'} → {tripPill(suggestion.trip)}
            </p>
            <span className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-[#d1fae5] px-2.5 py-0.5 text-[13px] font-semibold text-[#047857]">
              <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
              Sure match
            </span>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between rounded-2xl border border-[#eef0f6] px-4 py-3 dark:border-slate-700">
        <span className="text-[15px] text-[#475569] dark:text-slate-300">Total paid back by Uber</span>
        <span className="text-[17px] font-bold tabular-nums text-[#059669]">{fmtTollMinor(total)}</span>
      </div>
    </TollV2Popup>
  );
}
