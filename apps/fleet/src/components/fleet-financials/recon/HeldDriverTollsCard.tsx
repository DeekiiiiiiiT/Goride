/**
 * Driver offline P1.1 (docs/driver-offline-plan.md 4.11, 5.2) — "Driver cash tolls needing review".
 * Phone cash tolls the server could not post as-is (closed week, car not his at capture, tolls
 * off, amount not read from the photo) wait here. Drivers never type the amount: when a toll came
 * without one, Fleet types it from the receipt photo before adding it. Fleet picks one choice per toll; "Don't add" needs a reason; nothing is deleted.
 * Hidden when nothing waits.
 */
import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, ReceiptText } from 'lucide-react';
import { toast } from 'sonner';
import { api, type HeldDriverToll } from '../../../services/api';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '../../ui/responsive-dialog';
import { PhoneAlert } from '../../phone/PhoneFrame';
import { PhoneAlertSheet } from '../../phone/PhoneAlertSheet';

const CARD = 'rounded-[20px] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(15,23,42,0.06)] dark:bg-zinc-900';

export const HELD_TOLL_REASON_TEXT: Record<HeldDriverToll['reason'], string> = {
  CLOSED_WEEK: 'Its week was already closed',
  VEHICLE_NOT_YOURS_AT_CAPTURE: "The car wasn't his at that time",
  MODULE_DISABLED: 'Cash tolls were turned off',
  REPORT_CLOSED: 'Closed',
  AMOUNT_NOT_READ: 'Amount not read from the photo',
};

export const HELD_TOLL_ACTION_TEXT: Record<string, string> = {
  add_to_open_week: 'Add to the open week',
  add_to_captured_car: 'Add to the car he used',
  add_anyway: 'Add anyway',
  dont_add: "Don't add",
};

/** The toll came without an amount: Fleet types it from the photo. */
export function needsAmount(t: HeldDriverToll): boolean {
  return !(Number(t.toll.amountMinor) > 0);
}

/** "370" / "1,250.50" → J$ minor units, or null. */
export function amountToMinor(text: string): number | null {
  const n = Number(text.replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 && n <= 100_000 ? Math.round(n * 100) : null;
}

function money(minor: number | null): string {
  if (minor == null || minor <= 0) return 'Amount not read';
  return `J$${(minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function when(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

export function HeldDriverTollsCard() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['held-driver-tolls'],
    queryFn: () => api.listHeldDriverTolls(),
    staleTime: 30_000,
    retry: false,
  });
  const [notAdding, setNotAdding] = useState<HeldDriverToll | null>(null);
  const [reason, setReason] = useState('');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  // One key per decision attempt: a double tap or a lost reply counts once.
  const [keys] = useState(() => new Map<string, string>());
  const keyFor = (id: string, action: string) => {
    const k = `${id}:${action}`;
    if (!keys.has(k)) keys.set(k, crypto.randomUUID());
    return keys.get(k)!;
  };

  const decide = useMutation({
    mutationFn: ({ item, action, why }: { item: HeldDriverToll; action: string; why: string | null }) => {
      const typed = needsAmount(item) && action !== 'dont_add' ? amountToMinor(amounts[item.id] ?? '') : null;
      // A new amount is a new decision: its own key.
      return api.decideHeldDriverToll(item.id, action, why, keyFor(item.id, `${action}:${typed ?? ''}`), typed ?? undefined);
    },
    onSuccess: (_d, v) => {
      toast.success(v.action === 'dont_add' ? 'Not added. The reason is kept.' : 'Toll added.');
      setNotAdding(null);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['held-driver-tolls'] });
      void qc.invalidateQueries({ queryKey: ['recon-week-list'] });
    },
    onError: (e) => {
      toast.error(e instanceof Error ? e.message : 'Could not save your decision. Try again.');
      // Someone else decided (or is deciding) it: show the list as it is now.
      const code = (e as { code?: string } | null)?.code;
      if (code === 'ALREADY_DECIDED' || code === 'BEING_DECIDED') void qc.invalidateQueries({ queryKey: ['held-driver-tolls'] });
    },
  });

  if (query.isError) {
    return (
      <PhoneAlert id="held-tolls" tone="warning" title="Couldn't load driver cash tolls needing review." actionLabel="Try again" onAction={() => void query.refetch()}>
      <section className={`${CARD} p-5`} data-testid="held-driver-tolls">
        <p className="text-sm text-[#47464c]">Couldn&apos;t load driver cash tolls needing review.</p>
        <button
          type="button"
          onClick={() => void query.refetch()}
          className="mt-3 h-11 rounded-xl bg-white px-4 text-sm font-semibold text-[#0b1c30] ring-1 ring-[#cbd5e1]"
        >
          Try again
        </button>
      </section>
      </PhoneAlert>
    );
  }
  const items = query.data ?? [];
  if (query.isLoading || items.length === 0) return null;

  return (
    <PhoneAlertSheet id="held-tolls" tone="warning" title={`Driver cash tolls needing review (${items.length})`}>
    <section className={`${CARD} p-5 max-md:border-0 max-md:p-0 max-md:shadow-none max-md:ring-0 sm:p-6`} data-testid="held-driver-tolls">
      <div className="mb-4 flex items-center gap-3 max-md:hidden">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-50 text-amber-700">
          <ReceiptText className="h-5 w-5" aria-hidden />
        </span>
        <div>
          <h2 className="text-[17px] font-semibold text-[#0b1c30] dark:text-zinc-50">Driver cash tolls needing review ({items.length})</h2>
          <p className="text-sm text-[#47464c] dark:text-zinc-400">Sent from drivers&apos; phones. Pick what to do with each one.</p>
        </div>
      </div>
      <ul className="flex flex-col gap-3">
        {items.map((t) => (
          <li key={t.id} className="flex flex-col gap-3 rounded-2xl bg-[#f8f9ff] p-4 dark:bg-zinc-800/60 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 gap-3">
              {t.toll.receiptUrl ? (
                <a href={t.toll.receiptUrl} target="_blank" rel="noreferrer" className="shrink-0" aria-label="Open the receipt photo">
                  <img src={t.toll.receiptUrl} alt="" className="h-14 w-14 rounded-xl object-cover" />
                </a>
              ) : null}
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-[#0b1c30] dark:text-zinc-50">
                  {money(t.toll.amountMinor)} · {t.toll.plaza || 'Toll'}
                </p>
                <p className="text-sm text-[#47464c] dark:text-zinc-400">
                  {when(t.toll.occurredAt)} · {t.driverName || 'Driver'}
                  {t.vehiclePlate ? ` · ${t.vehiclePlate}` : ''}
                </p>
                <span className="mt-1 inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                  {HELD_TOLL_REASON_TEXT[t.reason]}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              {needsAmount(t) ? (
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-[#47464c] dark:text-zinc-400">Amount on the receipt (J$)</span>
                  <input
                    inputMode="decimal"
                    value={amounts[t.id] ?? ''}
                    onChange={(e) => setAmounts((m) => ({ ...m, [t.id]: e.target.value.replace(/[^0-9.,]/g, '') }))}
                    placeholder="e.g. 370"
                    aria-label={`Amount on the receipt for ${t.driverName || 'this driver'}'s toll`}
                    className="h-11 w-32 rounded-xl border border-[#cbd5e1] bg-white px-3 text-[15px] focus:outline-none focus:ring-2 focus:ring-black dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </label>
              ) : null}
              {t.allowed
                .filter((a) => a !== 'dont_add')
                .map((a) => (
                  <button
                    key={a}
                    type="button"
                    disabled={decide.isPending || (needsAmount(t) && amountToMinor(amounts[t.id] ?? '') === null)}
                    onClick={() => decide.mutate({ item: t, action: a, why: null })}
                    className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#4f46e5] px-4 text-sm font-semibold text-white hover:bg-[#4338ca] disabled:opacity-40"
                  >
                    {decide.isPending && decide.variables?.item.id === t.id && decide.variables.action === a ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    ) : null}
                    {t.reason === 'AMOUNT_NOT_READ' && a === 'add_anyway' ? 'Add' : HELD_TOLL_ACTION_TEXT[a] || a}
                  </button>
                ))}
              <button
                type="button"
                disabled={decide.isPending}
                onClick={() => {
                  setNotAdding(t);
                  setReason('');
                }}
                className="h-11 rounded-xl bg-white px-4 text-sm font-semibold text-[#ba1a1a] ring-1 ring-[#ffdad6] disabled:opacity-40 dark:bg-zinc-900"
              >
                Don&apos;t add
              </button>
            </div>
          </li>
        ))}
      </ul>

      <ResponsiveDialog open={!!notAdding} onOpenChange={(o) => (!o ? setNotAdding(null) : undefined)}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Don&apos;t add this toll?</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              Nothing is deleted. The toll, its photo and your reason stay on record, and the driver sees the reason.
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <label className="flex flex-col gap-2 px-4 sm:px-0">
            <span className="text-sm font-semibold text-[#0b1c30] dark:text-zinc-100">Reason (required)</span>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              placeholder="e.g. Not a company trip"
              className="rounded-xl border border-[#cbd5e1] p-3 text-[15px] focus:outline-none focus:ring-2 focus:ring-black dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </label>
          <ResponsiveDialogFooter>
            <button
              type="button"
              onClick={() => setNotAdding(null)}
              className="h-11 rounded-xl bg-white px-4 text-sm font-semibold text-[#0b1c30] ring-1 ring-[#cbd5e1]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!reason.trim() || decide.isPending}
              onClick={() => notAdding && decide.mutate({ item: notAdding, action: 'dont_add', why: reason.trim() })}
              className="h-11 rounded-xl bg-[#ba1a1a] px-4 text-sm font-semibold text-white disabled:opacity-40"
            >
              Don&apos;t add
            </button>
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </section>
    </PhoneAlertSheet>
  );
}
