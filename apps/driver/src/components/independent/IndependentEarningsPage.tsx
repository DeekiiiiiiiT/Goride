import React, { useEffect, useMemo } from 'react';
import {
  Banknote,
  BarChart3,
  Calendar,
  CheckCircle2,
  CreditCard,
  Loader2,
} from 'lucide-react';
import { formatMoneyMinor, formatMoneyMinorPlain } from '@roam/types/rides';
import { sumCashInHandFromTrips } from '@roam/types/cashInHand';
import { useSavedEarnings } from '../../hooks/useIndependentEarnings';
import { useIndependentTrips } from '../../hooks/useIndependentTrips';
import { useSavedWallets } from '../../hooks/useDriverWallets';
import { DAYS } from '../../hooks/useSavedBlock';
import { SavedCopyNote, hasFigures } from '../offline/SavedCopyNote';
import { useDriver } from '../../contexts/DriverContext';
import { CASH_SETTLEMENT_ENABLED } from '../../lib/cashSettlementFlags';

function WalletChip({
  label,
  amount,
  loading,
  variant = 'default',
}: {
  label: string;
  amount: string;
  loading: boolean;
  variant?: 'default' | 'debt';
}) {
  return (
    <div
      className={`rounded-2xl border px-3 py-3 ${
        variant === 'debt'
          ? 'border-amber-200 bg-amber-50/60 dark:border-amber-900/40 dark:bg-amber-950/20'
          : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900'
      }`}
    >
      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
      {loading ? (
        <Loader2 className="mt-1 h-4 w-4 animate-spin text-slate-400" />
      ) : (
        <p
          className={`mt-1 text-sm font-bold tabular-nums ${
            variant === 'debt' ? 'text-amber-800 dark:text-amber-300' : 'text-slate-900 dark:text-white'
          }`}
        >
          {amount}
        </p>
      )}
    </div>
  );
}

export function IndependentEarningsPage() {
  const { isFleetDriver } = useDriver();
  // L1 (plan G2-03): every figure is a server total with its own saved copy. With no signal the
  // saved copy shows at once; a block with no copy shows a dash, never a zero.
  const all = useSavedEarnings('all', { screen: 'earnings-summary', maxAgeMs: 7 * DAYS });
  const week = useSavedEarnings('week', { screen: 'earnings-summary', maxAgeMs: 7 * DAYS });
  const walletsBlock = useSavedWallets();
  const allData = hasFigures(all) ? all.data : null;
  const weekData = hasFigures(week) ? week.data : null;
  const wallets = hasFigures(walletsBlock) ? walletsBlock.data : null;
  const allLoading = all.state === 'loading';
  const weekLoading = week.state === 'loading';
  const walletsLoading = walletsBlock.state === 'loading';
  const { trips, loading: tripsLoading, loadAll } = useIndependentTrips();

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const currency = allData?.currency ?? weekData?.currency ?? wallets?.currency ?? 'JMD';
  const totalMinor =
    allData?.total_minor ?? (allData?.cash_minor ?? 0) + (allData?.digital_minor ?? 0);
  const cashFareMinor = allData?.cash_minor ?? 0;
  const cardTripEarningsMinor = allData?.digital_minor ?? 0;
  const cashInHandFromTrips = useMemo(
    () => sumCashInHandFromTrips(trips.filter((trip) => trip.status === 'completed')),
    [trips],
  );
  const apiCashInHandMinor = allData?.cash_in_hand_minor ?? 0;
  // The trip list is only added in on a fresh server answer; a saved copy shows the server's own
  // total (plan G2-03: no adding up a trimmed list offline).
  const cashInHandMinor =
    all.state === 'live' ? Math.max(apiCashInHandMinor, cashInHandFromTrips) : apiCashInHandMinor;
  const weekTotalMinor =
    weekData?.total_minor ?? (weekData?.cash_minor ?? 0) + (weekData?.digital_minor ?? 0);
  const weekTrips = weekData?.trip_count ?? 0;

  // No figures for a block (no saved copy / too old) → a dash, never a made-up zero.
  const DASH = '—';
  const totalLabel = allData ? formatMoneyMinor(totalMinor, currency) : DASH;
  const cashInHandLabel = allData ? formatMoneyMinor(cashInHandMinor, currency) : DASH;
  const weekLabel = weekData ? `+${formatMoneyMinor(weekTotalMinor, currency)}` : DASH;
  const weekTripsLabel = weekData ? `${weekTrips} ${weekTrips === 1 ? 'trip' : 'trips'} completed` : DASH;

  const digitalBal = wallets?.digital.balance_minor ?? 0;
  const debtOwed = wallets?.debt.arrears_minor ?? 0;
  const debtDisplay = !wallets
    ? DASH
    : debtOwed > 0
      ? `-${formatMoneyMinorPlain(debtOwed)}`
      : formatMoneyMinorPlain(0);

  return (
    <div className="space-y-8 pb-4">
      {/* Plan 6.1: Offline / Last updated / no saved copy — never a raw server error. */}
      <SavedCopyNote blocks={[all, week, walletsBlock]} align="start" />

      <section className="flex items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
            {isFleetDriver ? 'Roam trip earnings' : 'Total earnings'}
          </p>
          {allLoading ? (
            <Loader2 className="h-9 w-9 animate-spin text-emerald-600" />
          ) : (
            <h2 className="text-[30px] font-extrabold leading-tight tracking-tight text-slate-900 dark:text-white tabular-nums">
              {totalLabel}
            </h2>
          )}
          {!isFleetDriver && (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Trip revenue from all completed trips
            </p>
          )}
        </div>
        <div className="rounded-xl bg-emerald-500/10 p-2.5">
          <BarChart3 className="h-6 w-6 text-emerald-600 dark:text-emerald-400" aria-hidden />
        </div>
      </section>

      {CASH_SETTLEMENT_ENABLED && (
        <section className="space-y-3">
          {!isFleetDriver && (
            <div className="flex items-center justify-between px-0.5">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Roam trip wallets</p>
                <p className="text-xs text-slate-500">Cash, digital change fund & debt</p>
              </div>
            </div>
          )}
          <div className="grid grid-cols-3 gap-2">
            <WalletChip
              label={isFleetDriver ? 'Roam cash' : 'Cash'}
              amount={allData ? formatMoneyMinorPlain(cashFareMinor) : DASH}
              loading={allLoading}
            />
            <WalletChip
              label="Digital"
              amount={wallets ? formatMoneyMinorPlain(digitalBal) : DASH}
              loading={walletsLoading}
            />
            <WalletChip
              label="Debt"
              amount={debtDisplay}
              loading={walletsLoading}
              variant={debtOwed > 0 ? 'debt' : 'default'}
            />
          </div>
          {debtOwed > 0 && (
            <p className="text-xs text-amber-800 dark:text-amber-300">
              You owe {formatMoneyMinorPlain(debtOwed)} in rider change — card trip earnings and
              wallet top-ups credit your Digital wallet and auto-repay.
            </p>
          )}
        </section>
      )}

      <div className="space-y-4">
        <div className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Banknote className="h-5 w-5" strokeWidth={1.75} aria-hidden />
            </div>
            <div className="flex-1 space-y-1">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Cash in hand</p>
              {allLoading || (all.state === 'live' && cashInHandMinor === 0 && tripsLoading && trips.length === 0) ? (
                <Loader2 className="mt-1 h-4 w-4 animate-spin text-slate-400" />
              ) : (
                <p className="text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                  {cashInHandLabel}
                </p>
              )}
              {!isFleetDriver && (
                <p className="flex items-center gap-1 text-sm text-slate-500 dark:text-slate-400">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                  Physical cash you collected — amounts entered at settlement
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-100 dark:bg-blue-950/40">
              <CreditCard className="h-5 w-5 text-blue-700 dark:text-blue-400" aria-hidden />
            </div>
            <div className="flex-1 space-y-1">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Card trips</p>
              {allLoading ? (
                <Loader2 className="mt-1 h-4 w-4 animate-spin text-slate-400" />
              ) : (
                <p className="text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                  {allData ? formatMoneyMinor(cardTripEarningsMinor, currency) : DASH}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      <section>
        <h3 className="mb-4 text-lg font-semibold text-slate-900 dark:text-white">Activity</h3>
        <div className="space-y-2">
          <div className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-slate-100/80 p-4 dark:border-slate-700 dark:bg-slate-800/50">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-700">
                <Calendar className="h-5 w-5 text-slate-500 dark:text-slate-400" aria-hidden />
              </div>
              <div>
                <p className="font-semibold text-slate-900 dark:text-white">This week</p>
                {weekLoading ? (
                  <Loader2 className="mt-1 h-4 w-4 animate-spin text-slate-400" />
                ) : (
                  <p className="text-sm text-slate-500 dark:text-slate-400">{weekTripsLabel}</p>
                )}
              </div>
            </div>
            {weekLoading ? (
              <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
            ) : (
              <p className="text-base font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                {weekLabel}
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
