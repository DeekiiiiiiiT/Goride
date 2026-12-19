import React from 'react';
import { CloudOff, SignalMedium } from 'lucide-react';
import { cn } from '@roam/ui';
import { useSignalStatus } from '../../services/offline/signal';
import { signalLabel } from '../../services/offline/signalState';
import { lastUpdatedLabel } from '../../services/offline/savedIdentity';
import { useDriver } from '../../contexts/DriverContext';

/**
 * The one shared signal label (plan 4.3 / 4.6, Stitch home_opened_with_no_signal and
 * shared_state_slow_signal). Hidden while online; updates in place, never resets the screen.
 */
export function SignalChip({ className }: { className?: string }) {
  const status = useSignalStatus();
  const text = signalLabel(status);
  if (!text) return null;
  const offline = status === 'offline';
  return (
    <span
      role="status"
      aria-live="polite"
      className={cn(
        'inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium leading-tight',
        // Build note 1: one warm amber colour for Offline and Slow, never red (plan 4.6, Stitch).
        'border-[#f3d3a4] bg-[#fff7ec] text-[#8a4b00] dark:border-[#5c3d12] dark:bg-[#2a1d0c] dark:text-[#ffd28f]',
        className,
      )}
    >
      {offline ? (
        <CloudOff className="h-4 w-4 shrink-0" aria-hidden />
      ) : (
        <SignalMedium className="h-4 w-4 shrink-0" aria-hidden />
      )}
      {text}
    </span>
  );
}

/**
 * Right-aligned row under the top bar; takes no space while online. With it, "Last updated …" =
 * the last successful server read of this driver (plan 4.6), never the time the phone tried.
 */
export function SignalChipRow() {
  const status = useSignalStatus();
  const { profileUpdatedAt } = useDriver();
  if (status === 'online') return null;
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col items-end gap-1 px-4 pt-3 safe-x sm:max-w-2xl md:max-w-3xl lg:max-w-4xl">
      <SignalChip />
      {profileUpdatedAt ? (
        <span className="text-sm text-slate-600 dark:text-slate-300">{lastUpdatedLabel(profileUpdatedAt)}</span>
      ) : null}
    </div>
  );
}
