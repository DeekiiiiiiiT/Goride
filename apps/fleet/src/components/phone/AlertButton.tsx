import { useState } from 'react';
import { AlertTriangle, Info, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { cn } from '../ui/utils';
import { btn } from '../money/moneyLook';
import type { PageAlert } from './PhoneFrame';

const LOOK = {
  info: 'bg-indigo-50 text-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-100',
  warning: 'bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-100',
  danger: 'bg-rose-50 text-rose-900 dark:bg-rose-950/50 dark:text-rose-100',
} as const;

/** One alert in a list: behind the bell, or under the header's alert button. */
export function AlertNotice({ alert, onClose, onDismiss }: { alert: PageAlert; /** Closes the list before the alert's own button does its job. */ onClose: () => void; onDismiss?: () => void }) {
  if (alert.icon) {
    return (
      <div className="space-y-4 rounded-3xl border border-[#e9ecf5] bg-white p-4 shadow-[0_12px_28px_-18px_rgba(79,70,229,0.35)] dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center gap-3.5">
          <span aria-hidden className={cn('inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl', alert.tone === 'danger' ? 'bg-[#ffe4e6] text-[#be123c]' : 'bg-[#fef3c7] text-[#b45309]')}><span className="material-symbols-outlined text-[24px]">{alert.icon}</span></span>
          <p className="min-w-0 flex-1 text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{alert.title}</p>
        </div>
        {alert.onAction && alert.actionLabel ? <button type="button" className={cn(btn.primary, 'w-full')} onClick={() => { onClose(); alert.onAction?.(); }}>{alert.actionLabel}</button> : null}
      </div>
    );
  }
  const Icon = alert.tone === 'info' || !alert.tone ? Info : AlertTriangle;
  return (
    <div className={cn('rounded-2xl p-4', LOOK[alert.tone ?? 'info'])}>
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1 text-[15px]">
          <p className="font-semibold">{alert.title}</p>
          {alert.body ? <div className="mt-1 text-[14px]">{alert.body}</div> : null}
        </div>
        {onDismiss ? (
          <button type="button" aria-label="Dismiss announcement" onClick={onDismiss} className="-mr-3 -mt-3 flex h-12 w-12 shrink-0 items-center justify-center">
            <X className="h-5 w-5" aria-hidden />
          </button>
        ) : null}
      </div>
      {alert.onAction && alert.actionLabel ? (
        <button
          type="button"
          onClick={() => {
            onClose();
            alert.onAction?.();
          }}
          className="mt-3 min-h-12 w-full rounded-xl border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[15px] font-semibold text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
        >
          {alert.actionLabel}
        </button>
      ) : null}
    </div>
  );
}

/**
 * Tablet and desktop: an important alert as one button in the page's header (design rule 24). It names the most
 * serious problem and opens the rest over the page, so nothing on the page moves. It goes when the problem is fixed.
 */
export function AlertButton({ alerts }: { alerts: PageAlert[] }) {
  const [open, setOpen] = useState(false);
  if (!alerts.length) return null;
  const worst = alerts.find((a) => a.tone === 'danger') ?? alerts[0];
  const danger = worst.tone === 'danger';
  const face = (
    <button
      type="button"
      data-testid="page-alert"
      onClick={alerts.length === 1 && worst.opensDetails ? worst.onAction : undefined}
      className={cn(
        'inline-flex h-11 min-w-0 max-w-full items-center gap-2 rounded-full border-[1.5px] px-4 text-[14px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2',
        danger
          ? 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100 focus-visible:outline-rose-600 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200'
          : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 focus-visible:outline-amber-600 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200',
      )}
    >
      <AlertTriangle className={cn('h-[18px] w-[18px] shrink-0', danger ? 'text-rose-600 dark:text-rose-300' : 'text-amber-600 dark:text-amber-300')} aria-hidden />
      <span className="truncate">{worst.title}</span>
      {alerts.length > 1 ? <span className="shrink-0 whitespace-nowrap font-bold">+{alerts.length - 1} more</span> : null}
    </button>
  );
  return (
    <div className="min-w-0">
      {alerts.length === 1 && worst.opensDetails ? (
        face
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>{face}</PopoverTrigger>
          <PopoverContent align="end" className="w-[380px] max-w-[calc(100vw-2rem)] space-y-3 rounded-3xl p-3" aria-label="Alerts" data-testid="page-alert-list">
            {alerts.map((a) => <AlertNotice key={a.id} alert={a} onClose={() => setOpen(false)} />)}
          </PopoverContent>
        </Popover>
      )}
      <p className="sr-only" role="status">{alerts.map((a) => a.title).join('. ')}</p>
    </div>
  );
}
