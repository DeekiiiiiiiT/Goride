import React from 'react';
import { Info } from 'lucide-react';
import { cn } from '../ui/utils';
import { useIsMobile } from '../ui/use-mobile';
import { BusyLabel, btn } from '../money/moneyLook';
import { PhoneHelp } from '../phone/PhoneFrame';

/** Soft sky note at the top of Payment methods / Payout. Phone: behind the screen's name. */
export function WalletNote({ children }: { children: React.ReactNode }) {
  return (
    <PhoneHelp text={children}>
    <div className="flex items-start gap-3 rounded-2xl bg-[#e0f2fe] px-4 py-4 text-[15px] leading-[22px] text-[#0c4a6e] dark:bg-sky-950/40 dark:text-sky-100 md:px-6">
      <Info className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <p>{children}</p>
    </div>
    </PhoneHelp>
  );
}

/** Footer for Add card / Add bank: the reason Save is off, then Cancel + Save. */
export function SaveFooter({
  reason,
  busy,
  saveLabel,
  onSave,
  onCancel,
  testId,
}: {
  reason: string | null;
  busy: boolean;
  saveLabel: string;
  onSave: () => void;
  onCancel: () => void;
  testId?: string;
}) {
  const phone = useIsMobile();
  return (
    <div className={cn('flex w-full flex-col gap-2', !phone && 'items-end')}>
      {reason ? (
        <p className={cn('text-[13px] text-[#64748B] dark:text-slate-400', phone && 'text-center')} data-testid={testId ? `${testId}-reason` : undefined}>
          {reason}
        </p>
      ) : null}
      <div className={cn('flex gap-3', phone && 'w-full')}>
        {!phone ? (
          <button type="button" onClick={onCancel} disabled={busy} className={btn.secondary}>
            Cancel
          </button>
        ) : null}
        <button type="button" onClick={onSave} disabled={busy || !!reason} className={cn(btn.primary, phone && 'w-full')} data-testid={testId}>
          <BusyLabel busy={busy}>{saveLabel}</BusyLabel>
        </button>
      </div>
    </div>
  );
}

/** 44px checkbox row. */
export function CheckRow({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[15px] text-[#0F172A] dark:text-slate-100">
      <input type="checkbox" className="h-5 w-5 rounded accent-indigo-600" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}

/** Skeleton for two cards while the list loads. */
export function CardsLoading({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="grid grid-cols-1 gap-4 max-md:gap-2.5 md:grid-cols-2">
      {[0, 1].map((i) => (
        <div key={i} className="h-[220px] animate-pulse rounded-[24px] bg-[#eef0f6] max-md:h-[92px] max-md:rounded-[20px] dark:bg-slate-800" />
      ))}
    </div>
  );
}
