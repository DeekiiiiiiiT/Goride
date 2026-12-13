/** B-04: a failed load says so, with "Try again" — never zeros or "Great job". */
import * as React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '../ui/button';

export function DriverLoadError({
  what,
  onRetry,
  retrying = false,
}: {
  /** e.g. "this driver's trips" */
  what: string;
  onRetry: () => void;
  retrying?: boolean;
}) {
  return (
    <div
      role="alert"
      data-testid="driver-load-error"
      className="flex flex-col items-center justify-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-6 py-10 text-center dark:border-rose-900 dark:bg-rose-950/40"
    >
      <AlertTriangle className="h-8 w-8 text-rose-600" aria-hidden />
      <div className="space-y-1">
        <p className="font-semibold text-rose-900 dark:text-rose-100">Couldn't load {what}</p>
        <p className="text-sm text-rose-800/80 dark:text-rose-200/80">
          The numbers aren't shown so they can't be mistaken for zero.
        </p>
      </div>
      <Button onClick={onRetry} disabled={retrying} className="min-h-[44px] gap-2">
        <RefreshCw className={retrying ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} aria-hidden />
        {retrying ? 'Trying again…' : 'Try again'}
      </Button>
    </div>
  );
}
