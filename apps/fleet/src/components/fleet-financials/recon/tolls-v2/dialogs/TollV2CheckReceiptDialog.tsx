import React, { useEffect, useState } from 'react';
import { EvidenceMediaPanel } from '../../../../evidence/EvidenceMediaPanel';
import type { TollV2Charge } from '../types';
import { chargeWhen } from '../tollV2Format';
import { TollV2DangerOutlineButton, TollV2PrimaryButton, TollV2SecondaryButton } from '../TollV2Buttons';
import { TollV2Popup, TollV2PopupPanel } from '../TollV2Popup';
import { cn } from '../../../../ui/utils';

export function TollV2CheckReceiptDialog({
  open,
  onOpenChange,
  charge,
  onFine,
  onReject,
  busy,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  charge: TollV2Charge | null;
  onFine: (amountMinor: number, amountChanged: boolean) => void;
  onReject: () => void;
  busy: boolean;
}) {
  const receipt = (charge?.receipt ?? {}) as Record<string, unknown>;
  const url = String(receipt.receipt_url || receipt.receiptUrl || '');
  const [amountMajor, setAmountMajor] = useState('');

  useEffect(() => {
    if (!charge) return;
    setAmountMajor((charge.amountMinor / 100).toFixed(2));
  }, [charge]);

  if (!charge) return null;

  const enteredMinor = Math.round(parseFloat(amountMajor || '0') * 100);
  const amountValid = /^\s*\d+(\.\d{1,2})?\s*$/.test(amountMajor) && enteredMinor > 0;
  const amountChanged = enteredMinor !== charge.amountMinor;

  return (
    <TollV2Popup
      busy={busy}
      open={open}
      onOpenChange={onOpenChange}
      title="Check a cash receipt"
      description={`${charge.driverName || 'Driver'} · ${chargeWhen(charge.occurredAt)}`}
      width="lg"
      footer={
        <>
          <TollV2SecondaryButton type="button" onClick={() => onOpenChange(false)}>
            Go back
          </TollV2SecondaryButton>
          <TollV2DangerOutlineButton type="button" onClick={onReject}>
            Reject receipt
          </TollV2DangerOutlineButton>
          <TollV2PrimaryButton type="button" disabled={busy || !amountValid} onClick={() => onFine(enteredMinor, amountChanged)}>
            Receipt is fine
          </TollV2PrimaryButton>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-[#e0e7ff] bg-[#eef2ff] p-3 dark:border-indigo-900 dark:bg-indigo-950/30">
          <EvidenceMediaPanel imageUrl={url || null} alt="Cash toll receipt" />
        </div>
        <div className="space-y-4">
          <TollV2PopupPanel>
            <dl className="space-y-2">
              <ReadOnly label="Plaza" value={String(receipt.plaza || charge.plazaName || '—')} />
              <ReadOnly label="Lane" value={String(receipt.lane || '—')} />
              <ReadOnly label="Receipt number" value={receiptNumberLabel(receipt)} />
            </dl>
          </TollV2PopupPanel>
          <div>
            <label htmlFor="toll-v2-receipt-amount" className="mb-2 block text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">
              Amount
            </label>
            <div className="relative">
              <span aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[15px] font-semibold text-[#475569]">
                J$
              </span>
              <input
                id="toll-v2-receipt-amount"
                value={amountMajor}
                onChange={(e) => setAmountMajor(e.target.value)}
                inputMode="decimal"
                aria-label="Amount"
                aria-invalid={!amountValid}
                className={cn(
                  'h-[52px] w-full rounded-[14px] border-[1.5px] bg-white pl-11 pr-4 text-[16px] font-semibold tabular-nums text-[#0b1026] outline-none focus:ring-4 focus:ring-[#4f46e5]/15 dark:bg-slate-900 dark:text-slate-100 md:h-12',
                  amountValid ? 'border-[#d7dbe8] focus:border-[#4f46e5] dark:border-slate-600' : 'border-[#f43f5e]',
                )}
              />
            </div>
            {!amountValid ? (
              <p className="mt-1.5 text-[13px] text-[#be123c]">Enter the amount on the receipt, like 370.00.</p>
            ) : null}
            <p className="mt-1.5 text-[13px] text-[#64748b] dark:text-slate-400">
              Once checked, this toll can be matched or assigned to driver or fleet.
            </p>
          </div>
        </div>
      </div>
    </TollV2Popup>
  );
}

/** The number printed on the receipt. Older receipts only have it inside the internal reference
 *  (`receipt:<plaza>:<driver>:<number>`); never show that reference itself. */
export function receiptNumberLabel(receipt: Record<string, unknown>): string {
  const direct = String(receipt.receipt_number ?? receipt.receiptNumber ?? '').trim();
  if (direct) return direct;
  const ref = String(receipt.sourceRef ?? '');
  if (ref.startsWith('receipt:')) {
    const last = ref.split(':').slice(3).join(':').trim();
    if (last) return last;
  }
  return '—';
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 text-[15px]">
      <dt className="text-[#475569] dark:text-slate-400">{label} —</dt>
      <dd className="font-semibold text-[#0b1026] dark:text-slate-100">{value}</dd>
    </div>
  );
}
