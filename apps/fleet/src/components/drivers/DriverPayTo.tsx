/**
 * Where to pay a driver by bank transfer (F14, docs/plans/driver-bank-payments.md rules 32 and 33):
 * their own account, with Copy, and "I checked this with the driver" before the first transfer after
 * they changed it. The server refuses that transfer until someone has ticked it.
 */
import React, { useRef, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { Copy, Landmark, Loader2 } from 'lucide-react';
import { differenceInCalendarDays, format } from 'date-fns';
import { toast } from 'sonner';
import { api, type DriverBankAccount } from '../../services/api';
import { cn } from '../ui/utils';

/** "Changed" is shown for this long. */
const CHANGED_DAYS = 14;

/** Never kept after the page closes: it can hold the full account number. */
export const driverBankAccountQuery = (driverId: string, enabled = true) => ({
  queryKey: ['driver-bank-account', driverId],
  queryFn: async () => (await api.getDriverBankAccount(driverId)).data,
  enabled: enabled && Boolean(driverId),
  staleTime: 0,
  gcTime: 0,
  meta: { persist: false },
});

/** The accounts of these drivers, and which changes were ticked as checked on this form. */
export function useDriverPayTo(driverIds: string[], enabled: boolean) {
  const ids = [...new Set(driverIds.filter(Boolean))];
  const results = useQueries({ queries: ids.map((id) => driverBankAccountQuery(id, enabled)) });
  // A tick belongs to one change: if the driver changes it again, the tick is gone.
  const [ticked, setTicked] = useState<Record<string, string>>({});
  const live = useRef(results);
  live.current = results;
  const of = (id: string) => results[ids.indexOf(id)];
  const isTicked = (id: string) => {
    const a = of(id)?.data;
    return !!a?.changedAt && ticked[id] === a.changedAt;
  };
  const unchecked = enabled ? ids.filter((id) => of(id)?.data?.needsCheck && !isTicked(id)) : [];
  return {
    of,
    isTicked,
    loading: enabled && results.some((r) => r.isLoading),
    /** Drivers whose change still has to be ticked. */
    unchecked,
    tick: (id: string, on: boolean) => setTicked((t) => ({ ...t, [id]: on ? of(id)?.data?.changedAt || '' : '' })),
    clear: () => setTicked({}),
    /** Saves the ticks. Throws, with the new details on screen, when a driver changed theirs meanwhile. */
    confirm: async () => {
      if (!enabled) return;
      for (const id of ids) {
        const a = of(id)?.data;
        if (!a?.needsCheck || !a.changedAt) continue;
        try {
          await api.checkDriverBankAccount(id, a.changedAt);
        } finally {
          await of(id)?.refetch();
        }
      }
    },
    /** Reads them again; true when one now needs checking. */
    recheck: async () => {
      if (!enabled) return false;
      const again = await Promise.all(live.current.map((r) => r.refetch()));
      return again.some((r) => r.data?.needsCheck === true);
    },
  };
}
export type DriverPayToState = ReturnType<typeof useDriverPayTo>;

function copyNumber(value: string) {
  const failed = () => toast.error("Couldn't copy it. Select the number to copy it.");
  if (!navigator.clipboard?.writeText) return failed();
  navigator.clipboard.writeText(value).then(() => toast.success('Account number copied'), failed);
}

const kind = (a: DriverBankAccount) => (a.accountType ? a.accountType.charAt(0).toUpperCase() + a.accountType.slice(1) : 'Not set');

export function DriverPayTo({ driverId, driverName, pay, compact }: { driverId: string; driverName: string; pay: DriverPayToState; compact?: boolean }) {
  const q = pay.of(driverId);
  const a = q?.data;
  const boxCls = cn('rounded-2xl border px-4', compact ? 'border-[color:var(--rfd-line)] py-3' : 'border-[color:var(--rfd-primary)] bg-[color:var(--rfd-card)] py-4 md:px-6 md:py-5');

  if (!q || q.isLoading) {
    return (
      <div className={cn(boxCls, 'flex items-center gap-3 text-[15px] text-[color:var(--rfd-body)]')} role="status">
        <Loader2 className="h-5 w-5 motion-safe:animate-spin" aria-hidden /> Loading {driverName}'s account
      </div>
    );
  }
  if (q.isError) {
    return (
      <div className={cn(boxCls, 'flex flex-wrap items-center justify-between gap-3')} role="alert" data-testid="pay-to-failed">
        <p className="text-[15px] text-[color:var(--rfd-ink)]">Couldn't load {driverName}'s account</p>
        <button type="button" className="rfd-btn rfd-btn-secondary !min-h-[44px]" onClick={() => void q.refetch()} disabled={q.isFetching}>
          Try again
        </button>
      </div>
    );
  }
  if (!a) {
    return (
      <div className={cn(boxCls, 'flex items-center gap-3')} data-testid="pay-to-none">
        <Landmark className="h-5 w-5 shrink-0 text-[color:var(--rfd-muted)]" aria-hidden />
        <p className="text-[15px] text-[color:var(--rfd-ink)]">
          {compact ? `${driverName}: no` : 'No'} bank account on file. <span className="text-[color:var(--rfd-body)]">The driver adds it in their app.</span>
        </p>
      </div>
    );
  }

  const changed = a.changedAt ? new Date(a.changedAt) : null;
  const chip = changed && (a.needsCheck || differenceInCalendarDays(new Date(), changed) < CHANGED_DAYS) ? (
    <span className="rfd-chip rfd-chip-warn" data-testid="pay-to-changed">Changed {format(changed, 'EEE d MMM')}</span>
  ) : null;
  const number = (
    <span className="rfd-num select-all break-all text-[18px] font-bold text-[color:var(--rfd-ink)] md:text-[20px]" data-testid="pay-to-number">
      {a.accountNumber || (a.last4 ? `••••${a.last4}` : 'Not set')}
    </span>
  );
  const copy = a.accountNumber ? (
    <button type="button" className="rfd-btn rfd-btn-secondary shrink-0 !min-h-[48px] !px-4 md:!min-h-[44px]" onClick={() => copyNumber(a.accountNumber!)} aria-label={`Copy ${driverName}'s account number`}>
      <Copy className="h-4 w-4" aria-hidden /> Copy
    </button>
  ) : null;
  const tick = a.needsCheck ? (
    <label className="-mx-2 flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl px-2 text-[15px] text-[color:var(--rfd-ink)]">
      <input
        type="checkbox"
        className="h-6 w-6 shrink-0 accent-[color:var(--rfd-primary)]"
        checked={pay.isTicked(driverId)}
        onChange={(e) => pay.tick(driverId, e.target.checked)}
        data-testid="pay-to-check"
      />
      I checked this with the driver
    </label>
  ) : null;
  const bankLine = [a.bankName, a.branch].filter(Boolean).join(', ') || 'Not set';

  if (compact) {
    return (
      <div className={boxCls} data-testid="pay-to">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[15px] font-semibold text-[color:var(--rfd-ink)]">{driverName}</p>
          {chip}
        </div>
        <div className="mt-1 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[14px] text-[color:var(--rfd-body)]">{a.accountName || 'Not set'} · {bankLine} · {kind(a)}</p>
            {number}
          </div>
          {copy}
        </div>
        {tick}
      </div>
    );
  }
  return (
    <section className={boxCls} aria-label={`${driverName}'s account`} data-testid="pay-to">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[color:var(--rfd-primary)] dark:bg-indigo-500/20 md:flex" aria-hidden>
          <Landmark className="h-5 w-5" />
        </span>
        <h3 className="min-w-0 text-[17px] font-bold text-[color:var(--rfd-ink)] md:mr-auto">{driverName}'s account</h3>
        {chip}
      </div>
      <dl className="mt-2 divide-y divide-[color:var(--rfd-line)] text-[15px]">
        {[['Name', a.accountName || 'Not set'], ['Bank', bankLine], ['Type', kind(a)]].map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-4 py-3">
            <dt className="shrink-0 text-[color:var(--rfd-body)]">{k}</dt>
            <dd className="min-w-0 break-words text-right font-semibold text-[color:var(--rfd-ink)]">{v}</dd>
          </div>
        ))}
        <div className="flex items-center justify-between gap-3 py-3">
          <div className="flex min-w-0 flex-1 flex-col md:flex-row md:items-center md:justify-between md:gap-4">
            <dt className="shrink-0 text-[color:var(--rfd-body)]">Account number</dt>
            <dd className="min-w-0">{number}</dd>
          </div>
          {copy}
        </div>
      </dl>
      {tick ? <div className="border-t border-[color:var(--rfd-line)] pt-2">{tick}</div> : null}
    </section>
  );
}
