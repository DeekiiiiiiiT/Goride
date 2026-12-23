/**
 * Driver offline P1.2 (plan 4.11, 5.3, 5.4; Stitch driver_work_needing_review_desktop_list / phone_list,
 * hand_over_detail_car_not_his_at_capture, kit_check_detail_feature_was_turned_off, don_t_add_reason_sheet).
 * Hand-overs and kit checks saved on drivers' phones that the server could not post as they were.
 * Fleet picks one choice for each; "Don't add" needs a reason; nothing is deleted. Hidden when empty.
 */
import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, type HeldDriverWork, type WeeklyCheckInRow } from '../../services/api';
import { useAdminCheckIn } from '../../hooks/useAdminCheckIn';
import { EvidenceFromRecord } from '../evidence/EvidenceFromRecord';
import { formatJMD } from '../../utils/formatJMD';
import type { FinancialTransaction } from '../../types/data';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '../ui/responsive-dialog';
import { PhoneAlert, PhoneTitle, usePhoneFrame } from '../phone/PhoneFrame';

const CARD = 'rounded-[20px] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(15,23,42,0.06)] dark:bg-zinc-900';

const REASON_TEXT: Record<string, string> = {
  CLOSED_WEEK: 'Its pay week was already closed',
  VEHICLE_NOT_YOURS_AT_CAPTURE: "The car wasn't his at that time",
  MODULE_DISABLED: 'This feature was turned off',
  REPORT_CLOSED: 'The report was closed',
};

const ACTION_TEXT: Record<string, string> = {
  add_to_open_week: 'Add to the open week',
  add_to_captured_car: 'Add to the car he used',
  add_anyway: 'Add anyway',
  reopen_report: 'Reopen the report',
  keep_closed: 'Keep closed',
  dont_add: "Don't add",
};

const TITLE: Record<string, string> = { handover: 'Vehicle hand-over', kit_check: 'Kit check', manual_trip: 'Trip', report_update: 'Kit report update' };

const UPDATE_KIND: Record<string, string> = {
  found_it: 'Found it',
  got_replacement: 'Got a replacement',
  still_missing: 'Still missing',
};

function when(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', { timeZone: 'America/Jamaica', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

function detailLine(w: HeldDriverWork): string {
  const s = w.summary || {};
  if (w.workType === 'handover') {
    const km = s.odometer != null ? `${Number(s.odometer).toLocaleString()} km` : 'Odometer from the photo';
    const kit = s.kitAllPresent == null ? '' : s.kitAllPresent ? ' · Kit all there' : ` · Kit: ${s.kitMissingCount ?? 0} missing`;
    return km + kit;
  }
  if (w.workType === 'kit_check') {
    return s.allPresent ? 'All there' : `${(s.missingItemIds || []).length} missing or broken${s.note ? ` · “${s.note}”` : ''}`;
  }
  if (w.workType === 'manual_trip') {
    const fare = s.amount != null ? `${formatJMD(Number(s.amount), 2)} fare` : 'Fare not given';
    const km = s.distanceKm ? ` · ${Number(s.distanceKm).toFixed(1)} km` : '';
    const from = s.pickup && s.pickup !== 'Manual Entry' ? ` · from ${s.pickup}` : '';
    return fare + km + from;
  }
  if (w.workType === 'report_update') {
    const kind = UPDATE_KIND[String(s.updateKind || '')] || 'Update';
    return `${s.reportNo ? `${s.reportNo} · ` : ''}${kind}${s.note ? ` · “${s.note}”` : ''}`;
  }
  return '';
}

const NEGATIVE = new Set(['dont_add', 'keep_closed']);

/** A hand-over saved with "number to follow": the fleet types the km from the photo (plan 5.3). */
function TypeKmRow({ row, driverName, onDone }: { row: WeeklyCheckInRow; driverName: string; onDone: () => void }) {
  const [km, setKm] = useState('');
  const { reviewCheckIn, isReviewing } = useAdminCheckIn();
  const save = async () => {
    const n = Number(km);
    if (!(n > 0)) return;
    try {
      await reviewCheckIn(row.id, 'approved', undefined, n);
      toast.success('Odometer saved');
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save the odometer");
    }
  };
  return (
    <li className="flex flex-col gap-3 rounded-2xl bg-[#f8f9ff] p-4 max-md:rounded-[20px] max-md:border max-md:border-[#eef0f6] max-md:bg-white max-md:shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] dark:bg-zinc-800/60 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex min-w-0 gap-3">
        {row.photoUrl ? (
          <a href={row.photoUrl} target="_blank" rel="noreferrer" className="shrink-0" aria-label="Open the odometer photo">
            <img src={row.photoUrl} alt="" className="h-14 w-14 rounded-xl object-cover max-md:bg-indigo-50" />
          </a>
        ) : null}
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-[#0b1c30] dark:text-zinc-50">Vehicle hand-over · {driverName}</p>
          <p className="text-sm text-[#47464c] dark:text-zinc-400">{when(row.timestamp)} · Type the km from the photo</p>
        </div>
      </div>
      <div className="flex gap-2">
        <label className="sr-only" htmlFor={`km-${row.id}`}>Odometer (km)</label>
        <input
          id={`km-${row.id}`}
          type="number"
          inputMode="numeric"
          min={1}
          value={km}
          onChange={(e) => setKm(e.target.value)}
          placeholder="km"
          className="h-11 w-32 max-md:h-12 rounded-xl border border-[#cbd5e1] bg-white px-3 text-[15px] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        />
        <button
          type="button"
          disabled={isReviewing || !(Number(km) > 0)}
          onClick={() => void save()}
          className="h-11 rounded-xl bg-[#4f46e5] px-4 text-sm font-semibold text-white hover:bg-[#4338ca] disabled:opacity-40 max-md:h-12 max-md:rounded-[14px] max-md:bg-gradient-to-r max-md:from-[#4f46e5] max-md:to-[#0ea5e9] max-md:flex-1"
        >
          {isReviewing ? 'Saving…' : 'Save km'}
        </button>
      </div>
    </li>
  );
}

/** Driver Maintenance / Other expenses whose receipt amount wasn't read: drivers never type it (18 Dec). */
export function needsTypedAmount(t: FinancialTransaction): boolean {
  const meta = ((t as any).metadata || {}) as Record<string, unknown>;
  return (
    t.type === 'Expense' &&
    (t.category === 'Maintenance' || t.category === 'Other Expenses') &&
    !(Math.abs(Number(t.amount) || 0) > 0) &&
    meta.amountFrom === 'fleet_to_read' &&
    t.status !== 'Failed'
  );
}

async function loadExpensesNeedingAmount(): Promise<FinancialTransaction[]> {
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  const res = await api.getTransactions(undefined, { limit: 500, offset: 0, startDate: since });
  const list: FinancialTransaction[] = Array.isArray(res)
    ? res
    : Array.isArray((res as any)?.data)
      ? (res as any).data
      : Array.isArray((res as any)?.transactions)
        ? (res as any).transactions
        : [];
  return list.filter(needsTypedAmount);
}

/** Fleet types the total from the receipt photo; the driver never does. */
function TypeAmountRow({ tx, driverName, onDone }: { tx: FinancialTransaction; driverName: string; onDone: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const n = Number(text.replace(/,/g, ''));
  const ok = Number.isFinite(n) && n > 0 && n <= 10_000_000;
  const save = async () => {
    if (!ok) return;
    setBusy(true);
    try {
      const meta = ((tx as any).metadata || {}) as Record<string, unknown>;
      await api.saveTransaction({
        ...tx,
        amount: -Math.round(n * 100) / 100,
        metadata: { ...meta, amountFrom: 'fleet_read_receipt' },
      } as FinancialTransaction);
      toast.success('Amount saved');
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save the amount");
    } finally {
      setBusy(false);
    }
  };
  return (
    <li data-testid="expense-needs-amount" className="flex flex-col gap-3 rounded-2xl bg-[#f8f9ff] p-4 max-md:rounded-[20px] max-md:border max-md:border-[#eef0f6] max-md:bg-white max-md:shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] dark:bg-zinc-800/60 lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0">
        <p className="text-[15px] font-semibold text-[#0b1c30] dark:text-zinc-50">{tx.category} · {driverName}</p>
        <p className="text-sm text-[#47464c] dark:text-zinc-400">
          {String(tx.date || '').slice(0, 10)}{tx.vendor ? ` · ${tx.vendor}` : ''} · Type the amount from the receipt
        </p>
        <div className="mt-2 max-w-xs">
          <EvidenceFromRecord record={tx as any} label={tx.category === 'Maintenance' ? 'Maintenance invoice' : 'Evidence photo'} compact />
        </div>
      </div>
      <div className="flex gap-2">
        <label className="sr-only" htmlFor={`amt-${tx.id}`}>Amount on the receipt (J$)</label>
        <input
          id={`amt-${tx.id}`}
          inputMode="decimal"
          value={text}
          onChange={(e) => setText(e.target.value.replace(/[^0-9.,]/g, ''))}
          placeholder="J$ e.g. 4500"
          className="h-11 w-36 max-md:h-12 rounded-xl border border-[#cbd5e1] bg-white px-3 text-[15px] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        />
        <button
          type="button"
          disabled={busy || !ok}
          onClick={() => void save()}
          className="h-11 rounded-xl bg-[#4f46e5] px-4 text-sm font-semibold text-white hover:bg-[#4338ca] disabled:opacity-40 max-md:h-12 max-md:rounded-[14px] max-md:bg-gradient-to-r max-md:from-[#4f46e5] max-md:to-[#0ea5e9] max-md:flex-1"
        >
          {busy ? 'Saving…' : 'Save amount'}
        </button>
      </div>
    </li>
  );
}

/** Tablet and desktop: a card above the drivers. Phone: a notice behind the bell that opens its own screen (`reviewing`). */
export function HeldDriverWorkCard({ nameFor, reviewing = false, onReview }: { nameFor?: (driverId: string) => string | null | undefined; reviewing?: boolean; onReview?: (open: boolean) => void } = {}) {
  const qc = useQueryClient();
  const kmQuery = useQuery({
    queryKey: ['handovers-needing-km'],
    queryFn: () => api.getCheckInsNeedingOdometer(),
    staleTime: 30_000,
    retry: false,
  });
  const kmRows = kmQuery.data ?? [];
  const amountQuery = useQuery({
    queryKey: ['expenses-needing-amount'],
    queryFn: loadExpensesNeedingAmount,
    staleTime: 30_000,
    retry: false,
  });
  const amountRows = amountQuery.data ?? [];
  const query = useQuery({
    queryKey: ['held-driver-work'],
    queryFn: () => api.listHeldDriverWork(),
    staleTime: 30_000,
    retry: false,
  });
  const [open, setOpen] = useState<HeldDriverWork | null>(null);
  const [notAdding, setNotAdding] = useState<{ item: HeldDriverWork; action: string } | null>(null);
  const [reason, setReason] = useState('');
  const phone = usePhoneFrame() !== null;
  const [keys] = useState(() => new Map<string, string>());
  const keyFor = (id: string, action: string) => {
    const k = `${id}:${action}`;
    if (!keys.has(k)) keys.set(k, crypto.randomUUID());
    return keys.get(k)!;
  };

  const decide = useMutation({
    mutationFn: ({ item, action, why }: { item: HeldDriverWork; action: string; why: string | null }) =>
      api.decideHeldDriverWork(item.id, action, why, keyFor(item.id, action)),
    onSuccess: (_d, v) => {
      toast.success(NEGATIVE.has(v.action) ? 'Saved. The reason is kept.' : v.action === 'reopen_report' ? 'Report reopened and the update added.' : 'Added.');
      setNotAdding(null);
      setOpen(null);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['held-driver-work'] });
      void qc.invalidateQueries({ queryKey: ['handovers-needing-km'] });
    },
    onError: (e) => {
      toast.error(e instanceof Error ? e.message : 'Could not save your decision. Try again.');
      // Someone else decided (or is deciding) it: show the list as it is now.
      const code = (e as { code?: string } | null)?.code;
      if (code === 'ALREADY_DECIDED' || code === 'BEING_DECIDED') void qc.invalidateQueries({ queryKey: ['held-driver-work'] });
    },
  });

  const items = query.data ?? [];
  const nothing = !query.isLoading && !query.isError && items.length + kmRows.length + amountRows.length === 0;
  // The last one is done, or the list can't be read: go back to the drivers.
  const leave = nothing || query.isError;
  useEffect(() => {
    if (leave && reviewing) onReview?.(false);
  }, [leave, reviewing, onReview]);

  if (query.isError) {
    return (
      <PhoneAlert id="driver-work" title="Couldn't load driver work needing review" tone="warning" count={false} actionLabel="Try again" onAction={() => void query.refetch()}>
      <section className={`${CARD} p-5`} data-testid="held-driver-work">
        <p className="text-sm text-[#47464c]">Couldn&apos;t load driver work needing review.</p>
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
  if (query.isLoading || nothing) return null;

  const total = items.length + kmRows.length + amountRows.length;
  if (phone && !reviewing)
    return <PhoneAlert id="driver-work" title={`Driver work needing review (${total})`} body="Saved on drivers' phones. Pick what to do with each one." tone="warning" actionLabel="Review" onAction={() => onReview?.(true)} />;

  const actionButtons = (w: HeldDriverWork) => (
    <div className="flex flex-wrap gap-2">
      {w.allowed
        .filter((a) => !NEGATIVE.has(a))
        .map((a) => (
          <button
            key={a}
            type="button"
            disabled={decide.isPending || (a === 'add_to_captured_car' && !w.vehicleInCompany)}
            onClick={() => decide.mutate({ item: w, action: a, why: null })}
            className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#4f46e5] px-4 text-sm font-semibold text-white hover:bg-[#4338ca] disabled:opacity-40 max-md:h-12 max-md:rounded-[14px] max-md:bg-gradient-to-r max-md:from-[#4f46e5] max-md:to-[#0ea5e9] max-md:flex-1"
          >
            {decide.isPending && decide.variables?.item.id === w.id && decide.variables.action === a ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : null}
            {ACTION_TEXT[a] || a}
          </button>
        ))}
      {w.allowed
        .filter((a) => NEGATIVE.has(a))
        .map((a) => (
          <button
            key={a}
            type="button"
            disabled={decide.isPending}
            onClick={() => {
              setNotAdding({ item: w, action: a });
              setReason('');
            }}
            className="h-11 rounded-xl bg-white px-4 text-sm font-semibold text-[#ba1a1a] ring-1 ring-[#ffdad6] max-md:h-12 max-md:flex-1 disabled:opacity-40 dark:bg-zinc-900"
          >
            {ACTION_TEXT[a] || a}
          </button>
        ))}
    </div>
  );

  return (
    <section className={`${CARD} p-5 sm:p-6 max-md:!border-0 max-md:!bg-transparent max-md:!p-0 max-md:!shadow-none max-md:!ring-0`} data-testid="held-driver-work">
      {phone ? <PhoneTitle title={`Driver work (${total})`} onBack={() => onReview?.(false)} level={1} /> : null}
      <div className="mb-4 flex items-center gap-3 max-md:hidden">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-50 text-amber-700">
          <ClipboardCheck className="h-5 w-5" aria-hidden />
        </span>
        <div>
          <h2 className="text-[17px] font-semibold text-[#0b1c30] dark:text-zinc-50">Driver work needing review ({items.length + kmRows.length + amountRows.length})</h2>
          <p className="text-sm text-[#47464c] dark:text-zinc-400">Saved on drivers&apos; phones. Pick what to do with each one.</p>
        </div>
      </div>
      <ul className="flex flex-col gap-3">
        {kmRows.map((r) => (
          <TypeKmRow
            key={`km-${r.id}`}
            row={r}
            driverName={nameFor?.(r.driverId) || 'Driver'}
            onDone={() => void qc.invalidateQueries({ queryKey: ['handovers-needing-km'] })}
          />
        ))}
        {amountRows.map((t) => (
          <TypeAmountRow
            key={`amt-${t.id}`}
            tx={t}
            driverName={nameFor?.(String(t.driverId || '')) || t.driverName || 'Driver'}
            onDone={() => void qc.invalidateQueries({ queryKey: ['expenses-needing-amount'] })}
          />
        ))}
        {items.map((w) => (
          <li key={w.id} className="flex flex-col gap-3 rounded-2xl bg-[#f8f9ff] p-4 max-md:rounded-[20px] max-md:border max-md:border-[#eef0f6] max-md:bg-white max-md:shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] dark:bg-zinc-800/60 lg:flex-row lg:items-center lg:justify-between">
            <button type="button" onClick={() => setOpen(w)} className="flex min-w-0 gap-3 text-left" aria-label={`Open ${TITLE[w.workType] || 'item'} details`}>
              {w.summary?.photoUrl ? <img src={w.summary.photoUrl} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover max-md:bg-indigo-50" /> : null}
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold text-[#0b1c30] dark:text-zinc-50">
                  {TITLE[w.workType] || 'Driver work'} · {w.driverName || 'Driver'}
                </span>
                <span className="block text-sm text-[#47464c] dark:text-zinc-400">
                  {when(w.capturedAt)}
                  {w.vehiclePlate ? ` · ${w.vehiclePlate}` : ''} · {detailLine(w)}
                </span>
                <span className="mt-1 inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                  {REASON_TEXT[w.reason] || w.reason}
                </span>
              </span>
            </button>
            {actionButtons(w)}
          </li>
        ))}
      </ul>

      <ResponsiveDialog open={!!open && !notAdding} onOpenChange={(o) => (!o ? setOpen(null) : undefined)}>
        <ResponsiveDialogContent>
          {open ? (
            <>
              <ResponsiveDialogHeader>
                <ResponsiveDialogTitle>
                  {TITLE[open.workType] || 'Driver work'} · {open.driverName || 'Driver'}
                </ResponsiveDialogTitle>
                <ResponsiveDialogDescription>{REASON_TEXT[open.reason] || open.reason}</ResponsiveDialogDescription>
              </ResponsiveDialogHeader>
              <div className="space-y-3 px-4 sm:px-0">
                {open.summary?.photoUrl ? (
                  <img src={open.summary.photoUrl} alt="Odometer photo" className="max-h-64 w-full rounded-xl object-contain bg-slate-100" />
                ) : null}
                <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-2 text-sm">
                  <dt className="text-[#47464c]">Taken</dt>
                  <dd className="font-medium text-[#0b1c30] dark:text-zinc-100">{when(open.capturedAt)}</dd>
                  <dt className="text-[#47464c]">Car</dt>
                  <dd className="font-medium text-[#0b1c30] dark:text-zinc-100">
                    {open.vehiclePlate || (open.vehicleInCompany ? '—' : 'Not in your company any more')}
                  </dd>
                  <dt className="text-[#47464c]">Details</dt>
                  <dd className="font-medium text-[#0b1c30] dark:text-zinc-100">{detailLine(open)}</dd>
                </dl>
                {open.workType === 'handover' && open.summary?.odometer == null ? (
                  <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                    No number was read on the phone. After you add it, type the km from the photo here.
                  </p>
                ) : null}
              </div>
              <ResponsiveDialogFooter>{actionButtons(open)}</ResponsiveDialogFooter>
            </>
          ) : null}
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <ResponsiveDialog open={!!notAdding} onOpenChange={(o) => (!o ? setNotAdding(null) : undefined)}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>{notAdding?.action === 'keep_closed' ? 'Keep it closed?' : "Don't add this?"}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              Nothing is deleted. It stays on record with your reason, and the driver sees the reason.
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <label className="flex flex-col gap-2 px-4 sm:px-0">
            <span className="text-sm font-semibold text-[#0b1c30] dark:text-zinc-100">Reason (required)</span>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              placeholder="e.g. He never had this car"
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
              onClick={() => notAdding && decide.mutate({ item: notAdding.item, action: notAdding.action, why: reason.trim() })}
              className="h-11 rounded-xl bg-[#ba1a1a] px-4 text-sm font-semibold text-white disabled:opacity-40"
            >
              {notAdding ? ACTION_TEXT[notAdding.action] : "Don't add"}
            </button>
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </section>
  );
}
