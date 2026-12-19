import React from 'react';
import { Undo2 } from 'lucide-react';
import type { TollV2Charge } from '../types';
import { chargeWhen, decisionKindLabel, fmtTollMinor, formatDecidedAt } from '../tollV2Format';
import { TollV2DangerOutlineButton, TollV2SecondaryButton } from '../TollV2Buttons';
import { TollV2Popup, TollV2PopupPanel } from '../TollV2Popup';

export function TollV2UndoDialog({
  open,
  onOpenChange,
  charge,
  onUndo,
  busy,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  charge: TollV2Charge | null;
  onUndo: () => void;
  busy: boolean;
}) {
  if (!charge) return null;
  const d = charge.decision;
  return (
    <TollV2Popup
      busy={busy}
      open={open}
      onOpenChange={onOpenChange}
      title="Undo this decision?"
      description="The toll goes back to the list for you to decide again."
      icon={<Undo2 className="h-5 w-5" />}
      footer={
        <>
          <TollV2SecondaryButton type="button" onClick={() => onOpenChange(false)}>
            Keep it
          </TollV2SecondaryButton>
          <TollV2DangerOutlineButton type="button" disabled={busy} onClick={onUndo}>
            Undo
          </TollV2DangerOutlineButton>
        </>
      }
    >
      <TollV2PopupPanel>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="font-semibold">{charge.plazaName || 'Toll'}</p>
          <p className="font-bold tabular-nums">{fmtTollMinor(charge.amountMinor)}</p>
        </div>
        <p className="text-[14px] text-[#475569] dark:text-slate-400">{chargeWhen(charge.occurredAt)}</p>
        <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#e0e7ff] px-2.5 py-0.5 text-[13px] font-semibold text-[#4338ca]">
          <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
          {decisionKindLabel(d?.kind)}
        </span>
        <p className="mt-2 text-[13px] text-[#64748b] dark:text-slate-400">{formatDecidedAt(d?.at, d?.by)}</p>
      </TollV2PopupPanel>
    </TollV2Popup>
  );
}
