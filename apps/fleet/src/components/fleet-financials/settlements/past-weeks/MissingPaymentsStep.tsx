import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { round2 } from '@roam/finance-core';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../ui/collapsible';
import { cn } from '../../../ui/utils';
import { formatMoney } from '../../../business-finance/money';
import { payoutSummary, weekLabel } from '../../../../utils/pastWeeksCleanupCopy';
import { StepAction, StepText, StepWarn, softBtn } from './cleanupLook';

type Pay = { week: string; amount: number };

export function MissingPaymentsStep({
  payouts,
  june15,
  driverName,
  ready,
  alreadyPosted,
  stillOffWeek,
  busy,
  postsEnabled,
  onPost,
}: {
  payouts: Pay[];
  june15: Pay | null;
  driverName: string;
  ready: boolean;
  alreadyPosted: boolean;
  stillOffWeek: string | null;
  busy: boolean;
  postsEnabled: boolean;
  onPost: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rows = [...payouts, ...(june15 ? [june15] : [])];
  const total = round2(rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0));

  if (alreadyPosted) {
    return <StepText>These payments are already in the payment history.</StepText>;
  }

  return (
    <div className="space-y-4">
      <div className="rounded-[20px] border border-[#eef0f6] bg-[#f5f6fe] px-4 py-4 dark:border-slate-800 dark:bg-slate-800/60">
        <p className="text-[15px] leading-[22px] text-[#0b1026] dark:text-slate-100">{payoutSummary(rows.length, total, driverName)}</p>
        <p className="mt-2 text-[24px] font-extrabold tabular-nums text-[#4338ca] dark:text-indigo-300">{formatMoney(total)}</p>
      </div>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger type="button" className={softBtn}>
          {open ? 'Hide payments' : 'See payments'}
          <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} aria-hidden />
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-3 space-y-2">
          {rows.map((row) => (
            <div
              key={`${row.week}-${row.amount}`}
              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-2xl bg-[#f8f9fe] px-4 py-3 text-[14px] dark:bg-slate-800/60"
            >
              <span className="font-semibold text-[#0b1026] dark:text-slate-100">Week of {weekLabel(row.week)}</span>
              <span className="tabular-nums text-[#475569] dark:text-slate-300">
                Paid {driverName} {formatMoney(row.amount)}
              </span>
            </div>
          ))}
        </CollapsibleContent>
      </Collapsible>
      {!ready ? (
        <StepWarn>
          {stillOffWeek
            ? `The week of ${weekLabel(stillOffWeek)} would still not match, so these payments cannot be recorded.`
            : 'A week would still not match what was paid, so these payments cannot be recorded.'}
        </StepWarn>
      ) : null}
      <StepAction disabled={busy || !ready || !postsEnabled} onClick={onPost}>
        Record payments
      </StepAction>
    </div>
  );
}
