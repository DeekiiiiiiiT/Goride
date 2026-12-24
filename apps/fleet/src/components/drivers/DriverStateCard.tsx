import React from 'react';
import { AlertTriangle, Loader2, UserX } from 'lucide-react';

/**
 * Driver page "loading / couldn't load / not found" card (B-10: a wrong id used to show a fake
 * "Unknown · ACTIVE" driver with every tab).
 */
export function DriverStateCard({
  testId,
  icon,
  title,
  text,
  actions,
  busy = false,
}: {
  testId: string;
  icon: React.ReactNode;
  title: string;
  text: string;
  actions: React.ReactNode;
  busy?: boolean;
}) {
  return (
    <div className="rfd flex min-h-[60vh] items-center justify-center px-1 py-6 md:p-4" data-testid={testId} aria-busy={busy || undefined}>
      <div className="rfd-card w-full max-w-[700px] px-6 py-10 text-center md:px-12 md:py-12">
        <span
          className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-indigo-50 text-[var(--rfd-primary)] dark:bg-indigo-500/15 dark:text-indigo-200 [&>svg]:h-7 [&>svg]:w-7"
          aria-hidden="true"
        >
          {icon}
        </span>
        <h2 className="rfd-h2 mt-6 !text-[24px] !leading-8 md:!text-[28px] md:!leading-9">{title}</h2>
        <p className="mt-2 text-[16px] leading-6 text-[var(--rfd-body)]">{text}</p>
        {actions ? (
          <div className="mt-8 flex flex-col-reverse justify-center gap-3 sm:flex-row [&>button]:w-full sm:[&>button]:w-auto">
            {actions}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * B-10: settle "loading / couldn't load / not found" before the driver page mounts, so its data
 * hooks never fetch for a driver who isn't there. Returns null when the driver is there.
 */
export function DriverMissingState({
  hasDriver,
  rosterState,
  onBack,
  onRetryRoster,
}: {
  hasDriver: boolean;
  rosterState: 'loading' | 'error' | 'ready';
  onBack: () => void;
  onRetryRoster?: () => void;
}) {
  if (hasDriver) return null;
  if (rosterState === 'loading') {
    return (
      <DriverStateCard
        testId="driver-loading"
        icon={<Loader2 className="h-6 w-6 animate-spin" />}
        title="Loading driver…"
        text="This only takes a moment."
        actions={null}
        busy
      />
    );
  }
  if (rosterState === 'error') {
    return (
      <DriverStateCard
        testId="driver-load-failed"
        icon={<AlertTriangle className="h-6 w-6" />}
        title="We couldn't load this driver"
        text="Check your connection and try again."
        actions={
          <>
            <button type="button" className="rfd-btn rfd-btn-secondary" onClick={onBack}>Back to drivers</button>
            {onRetryRoster ? <button type="button" className="rfd-btn rfd-btn-primary" onClick={onRetryRoster}>Try again</button> : null}
          </>
        }
      />
    );
  }
  return (
    <DriverStateCard
      testId="driver-not-found"
      icon={<UserX className="h-6 w-6" />}
      title="We couldn't find this driver"
      text="They may have been removed, or the link is wrong."
      actions={<button type="button" className="rfd-btn rfd-btn-primary" onClick={onBack}>Back to drivers</button>}
    />
  );
}
