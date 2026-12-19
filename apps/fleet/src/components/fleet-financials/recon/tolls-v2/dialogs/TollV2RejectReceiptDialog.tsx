import React, { useState } from 'react';
import { ReceiptText } from 'lucide-react';
import { TollV2DangerSolidButton, TollV2SecondaryButton } from '../TollV2Buttons';
import { TollV2Popup } from '../TollV2Popup';
import { cn } from '../../../../ui/utils';

const REASONS = [
  { code: 'photo_unreadable', label: 'Photo unreadable' },
  { code: 'not_a_toll_receipt', label: 'Not a toll receipt' },
  { code: 'already_claimed', label: 'Already claimed' },
  { code: 'other', label: 'Other' },
] as const;

export function TollV2RejectReceiptDialog({
  open,
  onOpenChange,
  onReject,
  busy,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onReject: (reasonCode: string, note: string) => void;
  busy: boolean;
}) {
  const [reason, setReason] = useState<string>('photo_unreadable');
  const [note, setNote] = useState('');

  return (
    <TollV2Popup
      busy={busy}
      open={open}
      onOpenChange={onOpenChange}
      title="Reject a receipt"
      description="The driver is told why and can send a new photo."
      icon={<ReceiptText className="h-5 w-5" />}
      footer={
        <>
          <TollV2SecondaryButton type="button" onClick={() => onOpenChange(false)}>
            Go back
          </TollV2SecondaryButton>
          <TollV2DangerSolidButton type="button" disabled={busy} onClick={() => onReject(reason, note)}>
            Reject receipt
          </TollV2DangerSolidButton>
        </>
      }
    >
      <fieldset className="space-y-2">
        <legend className="mb-2 text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">Why?</legend>
        {REASONS.map((r) => (
          <label
            key={r.code}
            className={cn(
              'flex min-h-[52px] cursor-pointer items-center gap-3 rounded-2xl border-[1.5px] px-4 text-[15px] transition',
              reason === r.code
                ? 'border-[#4f46e5] bg-[#eef2ff] font-semibold text-[#0b1026] dark:bg-indigo-950/40 dark:text-slate-50'
                : 'border-[#e2e8f0] bg-white text-[#0b1026] hover:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
            )}
          >
            <input type="radio" className="h-5 w-5 accent-[#4f46e5]" checked={reason === r.code} onChange={() => setReason(r.code)} />
            {r.label}
          </label>
        ))}
      </fieldset>
      <div>
        <label htmlFor="toll-v2-reject-note" className="mb-2 block text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">
          Note <span className="font-normal text-[#64748b]">(optional)</span>
        </label>
        <textarea
          id="toll-v2-reject-note"
          placeholder="Note (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          className="w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 py-3 text-[15px] text-[#0b1026] outline-none placeholder:text-[#94a3b8] focus:border-[#4f46e5] focus:ring-4 focus:ring-[#4f46e5]/15 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
        />
      </div>
    </TollV2Popup>
  );
}
