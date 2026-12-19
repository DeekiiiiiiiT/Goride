import React, { useState } from 'react';
import { LockOpen } from 'lucide-react';
import { TollV2DangerOutlineButton, TollV2SecondaryButton } from './TollV2Buttons';
import { TollV2Popup } from './TollV2Popup';

export function TollV2ReopenDialog({
  open,
  onOpenChange,
  busy,
  onConfirm,
  reopenInsteadMessage,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  busy: boolean;
  onConfirm: (reason: string) => void;
  reopenInsteadMessage?: string | null;
}) {
  const [reason, setReason] = useState('');

  return (
    <TollV2Popup
      busy={busy}
      open={open}
      onOpenChange={onOpenChange}
      title="Reopen tolls for this week?"
      description="Reopening lets you change this week's tolls again."
      icon={<LockOpen className="h-5 w-5" />}
      footer={
        <>
          <TollV2SecondaryButton type="button" onClick={() => onOpenChange(false)}>
            Cancel
          </TollV2SecondaryButton>
          {!reopenInsteadMessage ? (
            <TollV2DangerOutlineButton type="button" disabled={busy || !reason.trim()} onClick={() => onConfirm(reason.trim())}>
              Reopen tolls
            </TollV2DangerOutlineButton>
          ) : null}
        </>
      }
    >
      {reopenInsteadMessage ? (
        <p className="rounded-2xl border border-[#fde68a] bg-[#fffbeb] p-4 text-[15px] text-[#78350f] dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          {reopenInsteadMessage}
        </p>
      ) : (
        <div>
          <label htmlFor="reopen-reason" className="mb-2 block text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">
            Reason
          </label>
          <textarea
            id="reopen-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Why reopen?"
            rows={3}
            className="w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 py-3 text-[15px] text-[#0b1026] outline-none placeholder:text-[#94a3b8] focus:border-[#4f46e5] focus:ring-4 focus:ring-[#4f46e5]/15 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
          />
          <p className="mt-1.5 text-[13px] text-[#64748b]">Everyone sees this reason in the week's history.</p>
        </div>
      )}
    </TollV2Popup>
  );
}
