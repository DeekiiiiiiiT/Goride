import type { ReactNode } from 'react';
import { splitLegacyWriteOff } from '@roam/finance-core';
import { formatMoney } from '../../../business-finance/money';
import {
  owesPhrase,
  parseWriteOffAmount,
  postWeeksLabel,
  weekLabel,
  writeOffAmountOk,
  writeOffReasonOk,
} from '../../../../utils/pastWeeksCleanupCopy';
import { cn } from '../../../ui/utils';
import { MChip, inputCls, labelCls, helpCls } from '../settlementsLook';
import { StepAction, StepText } from './cleanupLook';

type Week = { week: string; driverId: string; amount: number };
type Choice = 'carry' | 'write_off';

export function OlderWeeksStep({
  weeks,
  nameFor,
  choice,
  reason,
  writeOffAmount,
  onChoice,
  onReason,
  onWriteOffAmount,
  busy,
  footer,
  outlook,
  postsEnabled,
  onPost,
}: {
  weeks: Week[];
  nameFor: (driverId: string) => string;
  choice: Record<string, Choice>;
  reason: Record<string, string>;
  writeOffAmount: Record<string, string>;
  onChoice: (week: string, choice: Choice) => void;
  onReason: (week: string, value: string) => void;
  onWriteOffAmount: (week: string, value: string) => void;
  busy: boolean;
  footer: string;
  outlook: ReactNode;
  postsEnabled: boolean;
  onPost: () => void;
}) {
  const blocked = weeks.some((week) => {
    if ((choice[week.week] || 'carry') !== 'write_off') return false;
    return !writeOffReasonOk(reason[week.week]) || !writeOffAmountOk(week.amount, writeOffAmount[week.week]);
  });
  return (
    <div className="space-y-4">
      <StepText>
        These {weeks.length} weeks are from before the system. They won't be recalculated. Choose what to do with each balance.
      </StepText>
      {weeks.length === 0 ? (
        <StepText>Older weeks are done.</StepText>
      ) : (
        <div className="space-y-3">
          {weeks.map((week) => {
            const picked = choice[week.week] || 'carry';
            const name = nameFor(week.driverId);
            return (
              <div
                key={`${week.driverId}-${week.week}`}
                className="space-y-3 rounded-[20px] border border-[#eef0f6] bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[17px] font-bold leading-6 text-[#0b1026] dark:text-slate-50">{weekLabel(week.week)}</p>
                    <p className="text-[15px] text-[#475569] dark:text-slate-300">{owesPhrase(week.amount, name)}</p>
                  </div>
                  <MChip tone="indigo">Prior</MChip>
                </div>
                <div role="radiogroup" aria-label={`What to do with ${weekLabel(week.week)}`} className="grid grid-cols-2 gap-1 rounded-[16px] bg-[#f5f6fe] p-1 dark:bg-slate-800">
                  {(
                    [
                      ['carry', 'Keep it (move to this week)'],
                      ['write_off', 'Write it off'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={picked === id}
                      className={cn(
                        'min-h-[48px] rounded-[12px] px-2 text-[14px] font-semibold leading-5 transition',
                        picked === id
                          ? 'bg-white text-[#4338ca] shadow-[0_6px_16px_-8px_rgba(79,70,229,0.4)] dark:bg-slate-900 dark:text-indigo-300'
                          : 'text-[#475569] hover:text-[#0b1026] dark:text-slate-300',
                      )}
                      onClick={() => onChoice(week.week, id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {picked === 'write_off' ? (
                  <WriteOffFields
                    week={week.week}
                    balance={week.amount}
                    driverName={name}
                    amount={writeOffAmount[week.week] ?? Math.abs(week.amount).toFixed(2)}
                    reason={reason[week.week] || ''}
                    onAmount={(value) => onWriteOffAmount(week.week, value)}
                    onReason={(value) => onReason(week.week, value)}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      )}
      {weeks.length > 0 ? (
        <p className="rounded-2xl bg-[#f5f6fe] px-4 py-3 text-[15px] font-medium leading-[22px] text-[#0b1026] dark:bg-slate-800/60 dark:text-slate-100">{footer}</p>
      ) : null}
      {outlook}
      {weeks.length > 0 ? (
        <StepAction disabled={busy || blocked || !postsEnabled} onClick={onPost}>
          {postWeeksLabel(weeks.length)}
        </StepAction>
      ) : null}
    </div>
  );
}

function WriteOffFields({
  week,
  balance,
  driverName,
  amount,
  reason,
  onAmount,
  onReason,
}: {
  week: string;
  balance: number;
  driverName: string;
  amount: string;
  reason: string;
  onAmount: (value: string) => void;
  onReason: (value: string) => void;
}) {
  const cap = Math.abs(balance);
  const parsed = parseWriteOffAmount(amount);
  const tooHigh = parsed != null && parsed > cap + 0.01;
  const split = parsed != null && !tooHigh ? splitLegacyWriteOff(balance, parsed) : null;
  const amountId = `wo-amount-${week}`;
  const reasonId = `wo-reason-${week}`;
  return (
    <div className="space-y-3">
      <div>
        <label htmlFor={amountId} className={labelCls}>
          Amount to write off
        </label>
        <input
          id={amountId}
          className={inputCls}
          inputMode="decimal"
          placeholder={formatMoney(cap)}
          aria-label={`Amount to write off for ${weekLabel(week)}`}
          value={amount}
          onChange={(event) => onAmount(event.target.value)}
        />
        {tooHigh ? (
          <p className="mt-1.5 text-[13px] text-[#b45309]">That's more than this week's balance of {formatMoney(cap)}.</p>
        ) : split && split.keep !== 0 ? (
          <p className={helpCls}>The rest stays: {owesPhrase(split.keep, driverName)}, moved to this week.</p>
        ) : split ? (
          <p className={helpCls}>The whole balance is written off. Nothing from this week moves.</p>
        ) : (
          <p className={helpCls}>Up to {formatMoney(cap)}. Anything left is kept and moved to this week.</p>
        )}
      </div>
      <div>
        <label htmlFor={reasonId} className={labelCls}>
          Reason
        </label>
        <input
          id={reasonId}
          className={inputCls}
          placeholder="Why this is written off"
          aria-label={`Reason for writing off ${weekLabel(week)}`}
          value={reason}
          onChange={(event) => onReason(event.target.value)}
        />
        {!writeOffReasonOk(reason) ? (
          <p className="mt-1.5 text-[13px] text-[#b45309]">Add a short reason, at least a word like “done”.</p>
        ) : null}
      </div>
    </div>
  );
}
