/** The one status icon: alerts, signal and items on this phone, opened by a tap (never on the page). */
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, ChevronRight, CircleCheck, RefreshCw, SignalMedium, Smartphone, WifiOff, X } from 'lucide-react';
import { cn } from '@roam/ui';
import { useDriver } from '../../contexts/DriverContext';
import { useSignalStatus } from '../../services/offline/signal';
import { signalLabel } from '../../services/offline/signalState';
import { lastUpdatedLabel } from '../../services/offline/savedIdentity';
import { useOffline } from '../providers/OfflineProvider';
import { ItemsOnThisPhone } from '../offline/ItemsOnThisPhone';
import { CockpitSheet } from '../cockpit/CockpitSheet';
import { useAlerts, type AlertRow } from './alertsStore';

const TONE = { info: 'var(--ck-mint)', gold: 'var(--ck-gold)', danger: 'var(--ck-danger)' } as const;

function AlertCard({ alert, onDone }: { alert: AlertRow; onDone: () => void }) {
  const color = TONE[alert.tone ?? 'info'];
  return (
    <li
      className="rounded-2xl border bg-[var(--ck-raised)] p-4"
      style={{ borderColor: `color-mix(in srgb, ${color} 45%, transparent)` }}
      data-testid={alert.testId}
    >
      <div className="flex items-start gap-3">
        <alert.icon className="mt-0.5 h-5 w-5 shrink-0" style={{ color }} aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-[16px] font-semibold leading-snug ck-text">{alert.title}</p>
          {alert.body ? <p className="mt-0.5 text-[14px] leading-snug ck-muted">{alert.body}</p> : null}
        </div>
        {alert.chip ? (
          <span className="shrink-0 text-[13px] font-semibold" style={{ color }}>
            {alert.chip}
          </span>
        ) : null}
        {alert.onDismiss ? (
          <button
            type="button"
            onClick={alert.onDismiss}
            aria-label={`Dismiss: ${alert.title}`}
            className="-mr-3 -mt-3 flex h-12 w-12 shrink-0 items-center justify-center rounded-full ck-muted"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        ) : null}
      </div>
      {alert.action ? (
        <button
          type="button"
          data-testid={alert.action.testId}
          onClick={() => {
            onDone();
            alert.action?.onClick();
          }}
          className="ck-btn ck-btn-secondary mt-3 w-full !min-h-12"
        >
          {alert.action.label}
        </button>
      ) : null}
    </li>
  );
}

export function BellButton({
  layer = 60,
  fullScreen = false,
  className,
}: {
  layer?: number;
  /** On a page drawn over the shell: another page would open behind it. */
  fullScreen?: boolean;
  className?: string;
}) {
  const all = useAlerts();
  const alerts = fullScreen ? all.filter((a) => !a.opensPage) : all;
  const signal = useSignalStatus();
  const { isFleetDriver, profileUpdatedAt } = useDriver();
  const { queue, syncStatus } = useOffline();
  const [open, setOpen] = useState(false);
  const [itemsOpen, setItemsOpen] = useState(false);

  const waiting = queue.length;
  const count = alerts.filter((a) => a.count !== false).length + (waiting > 0 ? 1 : 0);
  const signalText = signalLabel(signal);
  const Icon = signal === 'offline' ? WifiOff : signal === 'online' ? Bell : SignalMedium;
  const nothing = alerts.length === 0 && waiting === 0 && !signalText;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={['Alerts', count > 0 ? `${count} new` : null, signalText].filter(Boolean).join(', ')}
        data-testid="alerts-bell"
        className={cn(
          'flex h-12 min-w-12 shrink-0 items-center justify-center gap-1 rounded-full px-2 transition-colors hover:bg-[var(--ck-raised)] focus-visible:outline-2 focus-visible:outline-[var(--ck-mint)]',
          signalText ? 'ck-gold' : 'ck-text',
          className,
        )}
      >
        <Icon className="h-6 w-6 shrink-0" aria-hidden />
        {count > 0 ? (
          // Beside the icon, never on top of it.
          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#b3261e] px-1 text-[12px] font-bold leading-none text-white" aria-hidden>
            {count > 9 ? '9+' : count}
          </span>
        ) : null}
      </button>
      {signalText ? (
        <span className="sr-only" role="status" aria-live="polite">
          {signalText}
        </span>
      ) : null}

      <CockpitSheet open={open} onOpenChange={setOpen} title="Alerts" layer={layer}>
        <div className="space-y-3 pb-2" data-testid="alerts-list">
          {signalText ? (
            <div className="flex min-h-12 items-center gap-3 px-1">
              <Icon className="h-5 w-5 shrink-0 ck-gold" aria-hidden />
              <p className="min-w-0 flex-1">
                <span className="block text-[16px] font-semibold ck-text">{signalText}</span>
                {profileUpdatedAt ? <span className="block text-[14px] ck-muted">{lastUpdatedLabel(profileUpdatedAt)}</span> : null}
              </p>
            </div>
          ) : null}
          {alerts.length > 0 ? (
            <ul className="space-y-3">
              {alerts.map((a) => (
                <AlertCard key={a.id} alert={a} onDone={() => setOpen(false)} />
              ))}
            </ul>
          ) : null}
          {nothing ? (
            <div className="flex flex-col items-center gap-3 py-6">
              <CircleCheck className="h-9 w-9 ck-accent" aria-hidden />
              <p className="text-[16px] font-semibold ck-text">Nothing new</p>
            </div>
          ) : null}
          {isFleetDriver ? (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setItemsOpen(true);
              }}
              className="ck-glass flex min-h-14 w-full items-center gap-3 px-4 text-left"
            >
              {syncStatus === 'SYNCING' ? (
                <RefreshCw className="h-5 w-5 shrink-0 ck-accent motion-safe:animate-spin" aria-hidden />
              ) : (
                <Smartphone className="h-5 w-5 shrink-0 ck-accent" aria-hidden />
              )}
              <span className="flex-1 text-[16px] font-medium ck-text">Items on this phone</span>
              <span className="ck-num text-[15px] font-semibold ck-muted">{waiting}</span>
              <ChevronRight className="h-5 w-5 shrink-0 ck-muted" aria-hidden />
            </button>
          ) : null}
        </div>
      </CockpitSheet>
      {itemsOpen ? createPortal(<ItemsOnThisPhone layer={layer} onClose={() => setItemsOpen(false)} />, document.body) : null}
    </>
  );
}
