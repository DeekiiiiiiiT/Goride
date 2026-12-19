import React, { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../../ui/utils';
import { btn } from '../settlementsLook';

/**
 * Past-week clean-up look (Stitch "Past-week clean-up" steps). Each step's main button is drawn in
 * the pop-up's sticky footer beside Close; the step keeps its own logic and passes the button here.
 */
export const CleanupFooterContext = createContext<HTMLElement | null>(null);

export function StepAction({
  children,
  onClick,
  disabled,
  testId,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  testId?: string;
}) {
  const target = useContext(CleanupFooterContext);
  const button = (
    <button type="button" onClick={onClick} disabled={disabled} data-testid={testId} className={cn(btn.primary, 'w-full sm:w-auto sm:min-w-[200px]')}>
      {children}
    </button>
  );
  return target ? createPortal(button, target) : button;
}

/** Quiet paragraph inside a step. */
export function StepText({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn('text-[15px] leading-[22px] text-[#475569] dark:text-slate-300', className)}>{children}</p>;
}

/** Soft amber line when something blocks the step. */
export function StepWarn({ children }: { children: React.ReactNode }) {
  return <p className="rounded-2xl bg-[#fef3c7] px-4 py-3 text-[14px] leading-5 text-[#78350f] dark:bg-amber-950/40 dark:text-amber-200">{children}</p>;
}

/** Soft indigo note with an info dot. */
export function StepNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-3 rounded-2xl border border-[#c7d2fe] bg-[#eef2ff] px-4 py-3 text-[14px] leading-[21px] text-[#3730a3] dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200">
      <span aria-hidden className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-[1.5px] border-current text-[11px] font-bold">
        i
      </span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Soft button for See weeks / Hide weeks (a visible button, never a bare link). */
export const softBtn =
  'inline-flex h-11 items-center gap-2 rounded-[14px] bg-[#eef0fb] px-4 text-[14px] font-semibold text-[#4338ca] transition hover:bg-[#e0e7ff] dark:bg-slate-800 dark:text-indigo-300';
