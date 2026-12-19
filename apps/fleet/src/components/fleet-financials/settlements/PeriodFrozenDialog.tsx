/**
 * Operator-facing gate when Pay/Collect hits a closed week (Close Week freeze).
 * Sends them to Week Reconciliation instead of a raw PERIOD_FROZEN toast.
 * Stitch: desktop 480px card, phone bottom sheet; tinted warning circle above the title.
 */
import React from 'react';
import { addDays, format, parseISO } from 'date-fns';
import { TriangleAlert } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ui/dialog';
import { useIsMobile } from '../../ui/use-mobile';
import { cn } from '../../ui/utils';
import { btn, headingFont } from './settlementsLook';

export type PeriodFrozenDialogState = {
  weekKey: string;
  driverName?: string;
} | null;

export function weekLabel(weekKey: string): string {
  try {
    const start = parseISO(`${weekKey.slice(0, 10)}T12:00:00`);
    const end = addDays(start, 6);
    return `${format(start, 'MMM d')} – ${format(end, 'MMM d, yyyy')}`;
  } catch {
    return weekKey.slice(0, 10);
  }
}

/** Shared shape for the two week gates (closed week, residual still provisional). */
export function WeekGatePopup({
  open,
  onOpenChange,
  tone,
  title,
  driverName,
  weekKey,
  children,
  onOpenWeek,
  openLabel = 'Open in Week Reconciliation',
  testId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tone: 'rose' | 'amber';
  title: string;
  driverName?: string;
  weekKey: string;
  children: React.ReactNode;
  onOpenWeek: () => void;
  /** Main button words ("Open Close Week" while recon_v2 is off). */
  openLabel?: string;
  testId?: string;
}) {
  const phone = useIsMobile();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideCloseButton
        data-testid={testId}
        className={cn(
          'gap-0 rounded-[28px] border-0 bg-white p-6 shadow-[0_30px_60px_-20px_rgba(15,23,42,0.35)] sm:max-w-[600px] md:p-10 dark:bg-slate-900',
          phone &&
            '!bottom-0 !left-0 !top-auto !max-h-[92dvh] !w-full !max-w-full !translate-x-0 !translate-y-0 overflow-y-auto !rounded-b-none !rounded-t-[28px] !pb-[max(24px,env(safe-area-inset-bottom,0px))] !pt-3',
        )}
      >
        {phone ? <span aria-hidden className="mx-auto mb-5 block h-1.5 w-10 rounded-full bg-[#d7dbe8]" /> : null}
        <span
          aria-hidden
          className={cn(
            'mb-5 inline-flex h-14 w-14 items-center justify-center rounded-full',
            tone === 'rose' ? 'bg-[#ffe4e6] text-[#e11d48]' : 'bg-[#fef3c7] text-[#d97706]',
          )}
        >
          <TriangleAlert className="h-6 w-6" />
        </span>
        <DialogTitle className="text-[22px] font-extrabold leading-8 text-[#0b1026] md:text-[28px] md:leading-9 dark:text-slate-50" style={headingFont}>
          {title}
        </DialogTitle>
        <DialogDescription asChild>
          <div className="mt-3 space-y-2 text-[15px] leading-6 text-[#475569] dark:text-slate-300">
            <p className="font-semibold text-[#0b1026] dark:text-slate-100">
              {driverName ? `${driverName} · ` : ''}
              {weekLabel(weekKey)}
            </p>
            <p>{children}</p>
          </div>
        </DialogDescription>
        <div className={cn('mt-7 flex gap-3', phone ? 'flex-col-reverse' : 'justify-end')}>
          <button type="button" onClick={() => onOpenChange(false)} className={cn(btn.secondary, phone && 'w-full')}>
            Cancel
          </button>
          <button
            type="button"
            onClick={onOpenWeek}
            disabled={!weekKey}
            className={cn(btn.primary, phone && 'w-full')}
            data-testid={testId ? `${testId}-open-week` : undefined}
          >
            {openLabel}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function PeriodFrozenDialog({
  state,
  onOpenChange,
  onOpenCloseWeek,
  openLabel,
}: {
  state: PeriodFrozenDialogState;
  onOpenChange: (open: boolean) => void;
  onOpenCloseWeek: (weekKey: string) => void;
  openLabel?: string;
}) {
  const weekKey = state?.weekKey?.slice(0, 10) || '';
  return (
    <WeekGatePopup
      open={!!state}
      onOpenChange={onOpenChange}
      tone="rose"
      title="This week is closed"
      driverName={state?.driverName?.trim()}
      weekKey={weekKey}
      onOpenWeek={() => {
        if (weekKey) onOpenCloseWeek(weekKey);
      }}
      openLabel={openLabel}
      testId="week-closed-popup"
    >
      Log cash and Pay are locked on a closed week. Open the week in Week Reconciliation and use Re-open week if you
      still need to move money, then close it again when the desk is clear.
    </WeekGatePopup>
  );
}
