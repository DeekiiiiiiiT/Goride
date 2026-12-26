/**
 * Money kept for drivers (docs/plans/driver-bank-payments.md F11 and F13): the part of a bank transfer no
 * open week needed. The company holds it for the driver; it is never income. Use it on a week the driver
 * owes, or give it back in cash with a reason.
 */
import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { settlementCommandsApi, SettlementCommandApiError, type KeptMoney } from '../../../services/settlementCommandsApi';
import { invalidateSettlementQueries } from '../../../hooks/useSettlementCommands';
import { settlementKeys } from '../../../hooks/useSettlementQueue';
import { cn } from '../../ui/utils';
import { dayLabel } from '../../business-finance/simple/bfUi';
import { formatWeekRange } from '../recon/weekListFormat';
import { ConfirmPopup, DriverAvatar, FailStrip, headingFont, helpCls, inputCls, jd, labelCls } from './settlementsLook';
import { rowBtn } from '../../business-finance/bank-cards/bcLook';

export function useKeptMoney(enabled = true) {
  return useQuery({
    queryKey: [...settlementKeys.all, 'kept'],
    queryFn: () => settlementCommandsApi.keptMoney(),
    enabled,
  });
}

export type KeptAction =
  | { kind: 'use'; item: KeptMoney; week: string; owed: number }
  | { kind: 'back'; item: KeptMoney };

const useAmount = (a: Extract<KeptAction, { kind: 'use' }>) => Math.min(a.item.kept, a.owed);

/** The one pop-up behind both buttons. Render it with key = the money and the action. */
export function KeptMoneyPopup({ action, onClose, onSaved }: { action: KeptAction; onClose: () => void; onSaved?: () => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [text, setText] = useState(action.item.kept.toFixed(2));
  const { item } = action;
  const typed = text.replace(/[,\s]/g, '');
  const amount = /^\d+(\.\d{1,2})?$/.test(typed) ? Number(typed) : 0;
  const amountOk = amount > 0 && Math.round(amount * 100) <= Math.round(item.kept * 100);
  const ready = action.kind === 'use' || (amountOk && reason.trim().length >= 3);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (action.kind === 'use') {
        await settlementCommandsApi.useKept(item.paymentId, {
          weekAnchor: action.week,
          amount: useAmount(action),
          seenKept: item.kept,
          expectedOutstanding: action.owed,
        });
        toast.success(`${jd(useAmount(action))} put on ${item.driverName}'s week`);
      } else {
        await settlementCommandsApi.giveBackKept(item.paymentId, { amount, seenKept: item.kept, reason: reason.trim() });
        toast.success(`${jd(amount)} given back to ${item.driverName}`);
      }
      invalidateSettlementQueries(qc);
      onSaved?.();
      onClose();
    } catch (e) {
      const frozen = e instanceof SettlementCommandApiError && e.code === 'PERIOD_FROZEN';
      setError(frozen ? 'That week is closed. Reopen it first.' : e instanceof Error && e.message ? e.message : "Couldn't save. Try again.");
      invalidateSettlementQueries(qc);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmPopup
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title={action.kind === 'use' ? 'Use money already received' : 'Given back in cash'}
      confirmLabel={action.kind === 'use' ? `Use ${jd(useAmount(action))}` : 'Save'}
      onConfirm={() => void save()}
      busy={busy}
      error={error}
      confirmDisabled={!ready}
      testId="kept-money-popup"
    >
      {action.kind === 'use' ? (
        <p>
          {item.driverName} sent this on {dayLabel(item.paidOn)}. It goes on the week of {formatWeekRange(action.week)}, where they owe{' '}
          <strong className="tabular-nums">{jd(action.owed)}</strong>.
        </p>
      ) : (
        <>
          <p>
            You are holding <strong className="tabular-nums">{jd(item.kept)}</strong> for {item.driverName}.
          </p>
          <div>
            <label htmlFor="kept-amount" className={labelCls}>Amount given back (J$)</label>
            <input
              id="kept-amount"
              inputMode="decimal"
              autoComplete="off"
              value={text}
              disabled={busy}
              aria-invalid={!amountOk}
              onChange={(e) => setText(e.target.value)}
              className={cn(inputCls, 'tabular-nums')}
            />
            {!amountOk ? <p className={helpCls}>Between J$0.01 and {jd(item.kept)}.</p> : null}
          </div>
          <div>
            <label htmlFor="kept-reason" className={labelCls}>Why?</label>
            <input
              id="kept-reason"
              value={reason}
              disabled={busy}
              maxLength={300}
              placeholder="e.g. Driver asked for it back"
              onChange={(e) => setReason(e.target.value)}
              className={inputCls}
            />
            {reason.trim().length < 3 ? <p className={helpCls}>A few words, at least 3 letters.</p> : null}
          </div>
        </>
      )}
    </ConfirmPopup>
  );
}

/** Driver, amount, day received, and what can be done with it. */
export function KeptMoneyList({
  items,
  canUse,
  canGiveBack,
  onPick,
}: {
  items: KeptMoney[];
  canUse: boolean;
  canGiveBack: boolean;
  onPick: (a: KeptAction) => void;
}) {
  return (
    <ul className="divide-y divide-[#eef0f6] dark:divide-slate-800">
      {items.map((k) => (
        <li key={k.paymentId} className="flex flex-col gap-3 py-3 md:flex-row md:items-center" data-testid="kept-row">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <DriverAvatar id={k.driverId} name={k.driverName} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold text-[#0b1026] dark:text-slate-50">{k.driverName}</p>
              <p className="text-[13px] leading-[18px] text-[#64748b] dark:text-slate-400">
                Received {dayLabel(k.paidOn)}
                {k.owes ? ` · owes ${jd(k.owes.owed)} for ${formatWeekRange(k.owes.week)}` : ' · owes nothing now'}
              </p>
            </div>
            <strong className="shrink-0 text-[16px] tabular-nums text-[#0b1026] dark:text-slate-50">{jd(k.kept)}</strong>
          </div>
          {(k.owes && canUse) || canGiveBack ? (
            <div className="flex gap-2 max-md:[&>button]:flex-1 md:shrink-0">
              {k.owes && canUse ? (
                <button type="button" className={cn(rowBtn.soft, '!px-4')} onClick={() => onPick({ kind: 'use', item: k, week: k.owes!.week, owed: k.owes!.owed })}>
                  Use it
                </button>
              ) : null}
              {canGiveBack ? (
                <button type="button" className={cn(rowBtn.secondary, '!px-4')} onClick={() => onPick({ kind: 'back', item: k })}>
                  Given back in cash
                </button>
              ) : null}
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** Desktop and tablet: a quiet card over the Collect list. */
export function KeptMoneyCard({ failed, onRetry, count, children }: { failed: boolean; onRetry: () => void; count: number; children: React.ReactNode }) {
  if (failed) return <FailStrip onRetry={onRetry}>Couldn't load the money kept for drivers.</FailStrip>;
  if (!count) return null;
  return (
    <section
      data-testid="kept-money"
      className="rounded-[24px] border border-[#eef0f6] bg-white px-5 py-4 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900"
    >
      <h2 className="text-[17px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
        Kept for drivers ({count})
      </h2>
      {children}
    </section>
  );
}
