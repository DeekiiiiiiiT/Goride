import React from 'react';
import { Banknote, Radio } from 'lucide-react';
import type { TollV2Charge, TollV2ReviewPair } from '../types';
import { chargeWhen, fmtTollMinor } from '../tollV2Format';
import { TollV2PrimaryButton, TollV2SecondaryButton } from '../TollV2Buttons';
import { EvidenceMediaPanel } from '../../../../evidence/EvidenceMediaPanel';
import { TollV2Popup } from '../TollV2Popup';

export function TollV2DuplicateDialog({
  open,
  onOpenChange,
  pair,
  chargeA,
  chargeB,
  onSameToll,
  onBoth,
  busy,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  pair: TollV2ReviewPair | null;
  chargeA: TollV2Charge | null;
  chargeB: TollV2Charge | null;
  onSameToll: (copyId: string, keepId: string) => void;
  onBoth: () => void;
  busy: boolean;
}) {
  if (!pair || !chargeA || !chargeB) return null;
  const tag = chargeA.paidBy === 'tag' ? chargeA : chargeB.paidBy === 'tag' ? chargeB : chargeA;
  const cash = tag.id === chargeA.id ? chargeB : chargeA;
  const receipt = (cash.receipt ?? {}) as Record<string, unknown>;
  const url = String(receipt.receipt_url || '');

  return (
    <TollV2Popup
      busy={busy}
      open={open}
      onOpenChange={onOpenChange}
      title="Possible duplicate"
      description="Same car, same plaza, close together — are these one crossing or two?"
      width="lg"
      footer={
        <>
          <TollV2SecondaryButton type="button" className="sm:mr-auto" onClick={() => onOpenChange(false)}>
            Cancel
          </TollV2SecondaryButton>
          <TollV2SecondaryButton type="button" disabled={busy} onClick={onBoth}>
            Different tolls — keep both
          </TollV2SecondaryButton>
          <TollV2PrimaryButton type="button" disabled={busy} onClick={() => onSameToll(cash.id, tag.id)}>
            Same toll — keep the tag one
          </TollV2PrimaryButton>
        </>
      }
    >
      <div className="grid gap-3 md:grid-cols-2">
        <ChargeCard title="Tag" kind="Electronic" icon={<Radio className="h-4 w-4" aria-hidden />} charge={tag} />
        <ChargeCard title="Cash" kind="Manual" icon={<Banknote className="h-4 w-4" aria-hidden />} charge={cash}>
          {url ? (
            <div className="mt-3 rounded-2xl bg-[#f5f6fe] p-2 dark:bg-slate-800/60">
              <EvidenceMediaPanel compact imageUrl={url} />
            </div>
          ) : null}
        </ChargeCard>
      </div>
    </TollV2Popup>
  );
}

function ChargeCard({
  title,
  kind,
  icon,
  charge,
  children,
}: {
  title: string;
  kind: string;
  icon: React.ReactNode;
  charge: TollV2Charge;
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-[20px] border border-[#e9ecf5] bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e0e7ff] px-2.5 py-1 text-[13px] font-semibold text-[#4338ca]">
          {icon}
          {title}
        </span>
        <span className="text-[13px] text-[#475569] dark:text-slate-400">{kind}</span>
      </div>
      <p className="mt-3 text-[13px] text-[#64748b]">Toll plaza</p>
      <p className="text-[16px] font-semibold text-[#0b1026] dark:text-slate-100">{charge.plazaName || 'Plaza'}</p>
      <div className="mt-3 flex items-end justify-between gap-2 border-t border-[#e9ecf5] pt-3 dark:border-slate-700">
        <div>
          <p className="text-[13px] text-[#64748b]">Date & time</p>
          <p className="text-[15px] text-[#0b1026] dark:text-slate-100">{chargeWhen(charge.occurredAt)}</p>
        </div>
        <div className="text-right">
          <p className="text-[13px] text-[#64748b]">Amount</p>
          <p className="text-[18px] font-bold tabular-nums text-[#0b1026] dark:text-slate-100">{fmtTollMinor(charge.amountMinor)}</p>
        </div>
      </div>
      {charge.driverName ? (
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#e9ecf5] pt-3 text-[15px] dark:border-slate-700">
          <span className="text-[#475569] dark:text-slate-400">Driver</span>
          <span className="font-semibold text-[#0b1026] dark:text-slate-100">{charge.driverName}</span>
        </div>
      ) : null}
      {children}
    </div>
  );
}
