/**
 * WRA-16 / §4.1: how fresh the numbers are, on every Week Reconciliation page.
 * Green line when all is well; blue while updates are waiting; red when the
 * calculator is paused (Close is off then).
 */
import React from 'react';
import { AlertOctagon, Loader2 } from 'lucide-react';
import type { ReconCalculatorStatus } from '../../../services/reconApi';
import { formatAgo, formatDay } from './weekListFormat';
import { cn } from '../../ui/utils';
import { PhoneAlert } from '../../phone/PhoneFrame';

export function ReconCalculatorBanner({
  calculator,
  lastComputedAt,
  className,
}: {
  calculator: ReconCalculatorStatus | null | undefined;
  /** The saved desk's time, when a week is open (falls back to the calculator's). */
  lastComputedAt?: string | null;
  className?: string;
}) {
  const computedAt = lastComputedAt ?? calculator?.lastComputedAt ?? null;
  const ago = formatAgo(computedAt);

  if (calculator?.paused) {
    const since = calculator.pausedSince ? formatDay(calculator.pausedSince.slice(0, 10)) : null;
    return (
      <PhoneAlert
        id="recon-calculator"
        tone="danger"
        title={`Calculator paused${since ? ` since ${since}` : ''}${computedAt ? ` — numbers last updated ${formatDay(computedAt.slice(0, 10))}` : ''}.`}
        body={`${calculator.pendingUnits > 0 ? `${calculator.pendingUnits} changes waiting. ` : ''}Close week stays off until it is running again.`}
      >
      <div
        role="alert"
        data-testid="recon-calculator-banner"
        data-state="paused"
        className={cn('flex items-start gap-3 rounded-2xl border border-[#fecdd3] bg-[#fff1f2] px-4 py-4 text-[14px] leading-5 text-[#be123c] md:px-5 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300', className)}
      >
        <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-[#9f1239] dark:text-rose-200">
            Calculator paused{since ? ` since ${since}` : ''}
            {computedAt ? ` — numbers last updated ${formatDay(computedAt.slice(0, 10))}` : ''}.
          </p>
          <p className="mt-1">
            {calculator.pendingUnits > 0 ? `${calculator.pendingUnits} changes waiting. ` : ''}
            Close week stays off until it is running again.
          </p>
        </div>
      </div>
      </PhoneAlert>
    );
  }

  if (calculator && calculator.pendingUnits > 0) {
    return (
      <PhoneAlert
        id="recon-calculator"
        count={false}
        title={`Updating ${calculator.pendingUnits} ${calculator.pendingUnits === 1 ? 'change' : 'changes'}…`}
        body={ago ? `Numbers as of ${ago}.` : undefined}
      >
      <div
        data-testid="recon-calculator-banner"
        data-state="updating"
        className={cn('flex items-center gap-2 rounded-2xl bg-[#eef2ff] px-4 py-3 text-[14px] font-medium text-[#4338ca] dark:bg-indigo-950/40 dark:text-indigo-300', className)}
      >
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        <span>
          Updating {calculator.pendingUnits} {calculator.pendingUnits === 1 ? 'change' : 'changes'}…
          {ago ? ` Numbers as of ${ago}.` : ''}
        </span>
      </div>
      </PhoneAlert>
    );
  }

  return (
    <PhoneAlert id="recon-calculator" count={false} title={ago ? `Numbers updated ${ago}` : 'Numbers are up to date'}>
    <div
      data-testid="recon-calculator-banner"
      data-state="fresh"
      className={cn('flex items-center gap-2 text-[14px] font-medium text-[#0b1026] dark:text-slate-200', className)}
    >
      <span className="h-2 w-2 rounded-full bg-[#059669]" aria-hidden />
      <span>{ago ? `Numbers updated ${ago}` : 'Numbers are up to date'}</span>
    </div>
    </PhoneAlert>
  );
}
