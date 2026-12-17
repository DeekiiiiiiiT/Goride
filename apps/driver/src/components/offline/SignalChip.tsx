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
        offline
          ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-200'
          : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-200',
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
