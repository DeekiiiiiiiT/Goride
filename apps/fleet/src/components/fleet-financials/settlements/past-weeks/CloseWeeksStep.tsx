import { PAST_WEEKS_CLOSE } from '@roam/finance-core';
import { weekLabel } from '../../../../utils/pastWeeksCleanupCopy';
import { cn } from '../../../ui/utils';
import { MChip } from '../settlementsLook';
import { StepAction, StepText } from './cleanupLook';

export function CloseWeeksStep({
  openWeeks,
  onCloseNext,
}: {
  openWeeks: string[];
  onCloseNext: (weekKey: string) => void;
}) {
  const next = openWeeks[0];
  return (
    <div className="space-y-4">
      <StepText>These 5 weeks must be closed in order before corrections can post.</StepText>
      <ul className="space-y-2">
        {PAST_WEEKS_CLOSE.map((week) => {
          const open = openWeeks.includes(week);
          const isNext = week === next;
          return (
            <li
              key={week}
              className="flex min-h-[56px] items-center justify-between gap-3 rounded-2xl bg-[#f5f6fe] px-4 py-3 dark:bg-slate-800/60"
            >
              <span className="flex min-w-0 items-center gap-3 text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">
                <span
                  aria-hidden
                  className={cn('h-2 w-2 shrink-0 rounded-full', isNext ? 'bg-[#4f46e5]' : open ? 'bg-[#cbd5e1]' : 'bg-[#10b981]')}
                />
                Week of {weekLabel(week)}
              </span>
              <MChip tone={open ? 'rose' : 'emerald'}>{open ? 'Open' : 'Closed'}</MChip>
            </li>
          );
        })}
      </ul>
      {next ? (
        <StepAction onClick={() => onCloseNext(next)}>Close next week ({weekLabel(next)})</StepAction>
      ) : (
        <StepText>These weeks are closed.</StepText>
      )}
    </div>
  );
}
