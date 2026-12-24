import React from 'react';
import type { TollV2Charge } from './types';
import { chargeWhen, confidenceChipClass, confidenceLabel, fmtTollMinor, paidByChipLabel } from './tollV2Format';
import { cn } from '../../../ui/utils';

/** Phone row buttons: side by side under the toll, 48px. */
export const phoneRowBtn = '!h-12 !w-auto min-w-0 flex-1 !px-3 !text-[14px]';
export const phoneSoftBtn = cn(phoneRowBtn, '!border-0 !bg-[#eef2ff] !text-[#4338ca] !shadow-none');

/** One toll on a phone: where and how much on top, when and who under it, then what to do with it. */
export function PhoneTollRow({
  charge,
  chip,
  lines = [],
  buttons,
  testId,
}: {
  charge: TollV2Charge;
  /** Replaces the Tag / Cash chip. */
  chip?: React.ReactNode;
  lines?: React.ReactNode[];
  buttons?: React.ReactNode;
  testId?: string;
}) {
  const conf = charge.section === 'decided' ? null : confidenceLabel(charge.confidence);
  const who = [charge.plate, charge.driverName].filter(Boolean).join(' · ');
  return (
    <li className="space-y-2 rounded-[20px] border border-[#e9ecf5] bg-white p-3 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)]" data-testid={testId}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words text-[15px] font-semibold leading-5 text-[#0b1026]">{charge.plazaName || 'Toll'}</p>
          <p className="text-[13px] leading-[18px] text-[#64748b]">{chargeWhen(charge.occurredAt)}</p>
          {who ? <p className="truncate text-[13px] leading-[18px] text-[#64748b]">{who}</p> : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className="text-[15px] font-bold leading-5 tabular-nums text-[#0b1026]">{fmtTollMinor(charge.amountMinor)}</span>
          {chip ?? (
            <span className={cn('rounded-full px-2 py-0.5 text-[13px] font-semibold', conf ? confidenceChipClass(charge.confidence) : 'bg-[#eef2ff] text-[#4338ca]')}>
              {conf ?? paidByChipLabel(charge.paidBy)}
            </span>
          )}
        </div>
      </div>
      {lines.filter(Boolean).map((l, i) => (
        <div key={i} className="text-[13px] leading-[18px] text-[#475569]">{l}</div>
      ))}
      {buttons ? <div className="flex flex-wrap gap-2 empty:hidden">{buttons}</div> : null}
    </li>
  );
}
