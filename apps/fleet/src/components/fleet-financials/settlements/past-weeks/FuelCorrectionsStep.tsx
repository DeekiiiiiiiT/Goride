import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../ui/collapsible';
import { cn } from '../../../ui/utils';
import {
  correctionHistoryNote,
  correctionLineReason,
  fuelSummaryRows,
  landingWeekBlock,
  owesPhrase,
  PAST_WEEKS_NOT_LIVE,
  plainCorrectionBlock,
  weekLabel,
} from '../../../../utils/pastWeeksCleanupCopy';
import { StepAction, StepNote, StepText, StepWarn, softBtn } from './cleanupLook';

type Line = { sourceWeek: string; amount: number };

export function FuelCorrectionsStep({
  lines,
  oct12,
  driverName,
  matchesAudit,
  reason,
  landingWeek,
  busy,
  done,
  outlook,
  postsEnabled,
  onPost,
}: {
  lines: Line[];
  oct12: { sourceWeek: string; amount: number } | null;
  driverName: string;
  matchesAudit: boolean;
  reason: string;
  /** Missing when an older server has not reported the open week yet. */
  landingWeek: string | null | undefined;
  busy: boolean;
  done: boolean;
  outlook: ReactNode;
  postsEnabled: boolean;
  onPost: () => void;
}) {
  const [open, setOpen] = useState(false);
  const summary = fuelSummaryRows(lines, oct12?.amount ?? null, driverName);
  const landingSpecified = landingWeek !== undefined;
  const landOn = landingSpecified ? String(landingWeek || '').slice(0, 10) : '';
  const landingBlock = !postsEnabled || !landingSpecified
    ? PAST_WEEKS_NOT_LIVE
    : landingWeekBlock(landOn);
  const checkBlock = !matchesAudit ? plainCorrectionBlock(reason, driverName) : '';
  const detail = [
    ...lines.map((line) => ({
      week: line.sourceWeek,
      reason: correctionLineReason(line.amount, driverName),
      phrase: owesPhrase(line.amount, driverName),
    })),
    ...(oct12
      ? [{
          week: oct12.sourceWeek,
          reason: 'Same issue',
          phrase: owesPhrase(oct12.amount, driverName),
        }]
      : []),
  ];
  if (done) {
    return <StepText>Corrections are already on the open week.</StepText>;
  }

  return (
    <div className="space-y-4">
      <div className="divide-y divide-[#e2e6f3] overflow-hidden rounded-[20px] border border-[#eef0f6] bg-[#f5f6fe] px-4 dark:divide-slate-700 dark:border-slate-800 dark:bg-slate-800/60">
        {summary.rows.map((row) => (
          <div key={row.label} className="flex items-start justify-between gap-3 py-3">
            <span
              className={cn(
                'min-w-0 text-[15px] leading-[22px]',
                row.emphasis ? 'font-bold text-[#0b1026] dark:text-slate-50' : 'text-[#475569] dark:text-slate-300',
              )}
            >
              {row.label}
            </span>
            <span
              className={cn(
                'shrink-0 text-right text-[15px] tabular-nums leading-[22px]',
                row.emphasis ? 'font-extrabold text-[#4338ca] dark:text-indigo-300' : 'font-semibold text-[#0b1026] dark:text-slate-100',
              )}
            >
              {row.phrase}
            </span>
          </div>
        ))}
      </div>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger type="button" className={softBtn}>
          {open ? 'Hide weeks' : `See ${detail.length} weeks`}
          <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} aria-hidden />
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-3 space-y-2">
          {detail.map((row) => (
            <div
              key={row.week}
              className="grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-1 rounded-2xl bg-[#f8f9fe] px-4 py-3 text-[14px] dark:bg-slate-800/60 sm:grid-cols-[6.5rem_1fr_auto]"
            >
              <span className="font-semibold text-[#0b1026] dark:text-slate-100">{weekLabel(row.week)}</span>
              <span className="text-[#475569] dark:text-slate-300">{row.reason}</span>
              <span className="col-span-2 font-semibold tabular-nums text-[#0b1026] sm:col-span-1 sm:text-right dark:text-slate-100">{row.phrase}</span>
            </div>
          ))}
        </CollapsibleContent>
      </Collapsible>
      {postsEnabled && landingSpecified ? (
        <StepText>
          {landOn ? `Posted to the week of ${weekLabel(landOn)}.` : 'There is no open week to post these onto.'}
        </StepText>
      ) : null}
      <StepNote>{correctionHistoryNote()}</StepNote>
      {outlook}
      {landingBlock ? <StepWarn>{landingBlock}</StepWarn> : null}
      {checkBlock ? <StepWarn>{checkBlock}</StepWarn> : null}
      <StepAction
        disabled={busy || !postsEnabled || !matchesAudit || !landingSpecified || !landOn || Boolean(landingBlock)}
        onClick={onPost}
      >
        Post corrections
      </StepAction>
    </div>
  );
}
