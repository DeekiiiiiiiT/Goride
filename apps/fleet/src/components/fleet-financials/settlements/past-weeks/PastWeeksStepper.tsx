import React from 'react';
import { Check } from 'lucide-react';
import { PAST_WEEK_STEP_TITLES } from '../../../../utils/pastWeeksCleanupCopy';
import { cn } from '../../../ui/utils';

const STEPS = [1, 2, 3, 4] as const;

/** Numbered step pills: done = emerald tick, open = gradient pill with its name, later = number (locked). */
export function PastWeeksStepper({
  step,
  progress,
  onSelect,
}: {
  step: 1 | 2 | 3 | 4;
  /** First step that still needs a decision. Later steps stay locked. */
  progress: 1 | 2 | 3 | 4 | 5;
  onSelect: (step: 1 | 2 | 3 | 4) => void;
}) {
  return (
    <div
      className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      aria-label="Clean-up steps"
    >
      {STEPS.map((id, i) => {
        const locked = id > progress;
        const done = id < progress;
        const active = id === step;
        return (
          <React.Fragment key={id}>
            {i > 0 ? (
              <span
                aria-hidden
                className={cn('h-0.5 w-4 shrink-0 rounded-full sm:w-6', id <= progress ? 'bg-[#6366f1]' : 'bg-[#e2e8f0] dark:bg-slate-700')}
              />
            ) : null}
            <button
              type="button"
              disabled={locked}
              aria-current={active ? 'step' : undefined}
              aria-label={`Step ${id}: ${PAST_WEEK_STEP_TITLES[id]}${done ? ' (done)' : locked ? ' (locked)' : ''}`}
              onClick={() => onSelect(id)}
              className={cn(
                'inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full text-[14px] font-semibold transition',
                active
                  ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] px-4 text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]'
                  : done
                    ? 'w-11 bg-[#d1fae5] text-[#047857] hover:brightness-95'
                    : locked
                      ? 'cursor-not-allowed px-3 text-[#94a3b8] dark:text-slate-500'
                      : 'bg-[#f5f6fe] px-4 text-[#0b1026] hover:bg-[#e0e7ff] dark:bg-slate-800 dark:text-slate-100',
              )}
            >
              {done && !active ? (
                <Check className="h-4 w-4" aria-hidden />
              ) : (
                <>
                  <span
                    aria-hidden
                    className={cn(
                      'inline-flex h-6 w-6 items-center justify-center rounded-full text-[12px] font-bold',
                      active ? 'bg-white/25' : 'bg-[#eef0f6] dark:bg-slate-700',
                    )}
                  >
                    {id}
                  </span>
                  <span className="whitespace-nowrap">{PAST_WEEK_STEP_TITLES[id]}</span>
                </>
              )}
            </button>
          </React.Fragment>
        );
      })}
    </div>
  );
}
