import React, { useEffect, useMemo, useState } from 'react';
import { Banknote, ChevronRight, CreditCard, RefreshCw } from 'lucide-react';
import { sumCashInHandFromTrips } from '@roam/types/cashInHand';
import { useSavedEarnings } from '../../hooks/useIndependentEarnings';
import { useIndependentTrips } from '../../hooks/useIndependentTrips';
import { useSavedWallets } from '../../hooks/useDriverWallets';
import { DAYS } from '../../hooks/useSavedBlock';
import { SavedCopyNote, hasFigures } from '../offline/SavedCopyNote';
import { useDriver } from '../../contexts/DriverContext';
import { CASH_SETTLEMENT_ENABLED } from '../../lib/cashSettlementFlags';
import { BarIcon, Screen, ScreenTabs, TabPanel, TotalCard } from '../frame/Screen';
import { InfoTip } from '../cockpit/InfoTip';
import { Skeleton } from '../cockpit/CockpitState';
import { tripMoney } from '../cockpit/money';

const DASH = '—';

/** One wallet in the split read-out under the gauge (dot, label, amount). */
function SplitLabel({
  dot,
  label,
  amount,
  loading,
  tone = 'text',
  align = 'start',
}: {
  dot: string;
  label: string;
  amount: string;
  loading: boolean;
  tone?: 'text' | 'gold';
  align?: 'start' | 'end';
}) {
  return (
    <div className={`min-w-0 ${align === 'end' ? 'text-right' : ''}`}>
      <p className={`flex items-center gap-1.5 text-[13px] ck-muted ${align === 'end' ? 'justify-end' : ''}`}>
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: dot }} aria-hidden />
        {label}
      </p>
      {loading ? (
        <Skeleton className="mt-1.5 h-4 w-20" />
      ) : (
        <p className={`ck-num mt-0.5 [overflow-wrap:anywhere] text-[15px] font-semibold ${tone === 'gold' ? 'ck-gold' : 'ck-text'}`}>{amount}</p>
      )}
    </div>
  );
}

/** Cash in hand / Card trips tile. */
function FigureTile({
  icon: Icon,
  label,
  amount,
  loading,
  tip,
}: {
  icon: typeof Banknote;
  label: string;
  amount: string;
  loading: boolean;
  tip?: string;
}) {
  return (
    <div className="ck-glass min-w-0 p-4">
      <div className="flex min-h-6 items-center gap-2">
        <Icon className="h-5 w-5 shrink-0 ck-accent" aria-hidden />
        <p className="flex-1 text-[13px] ck-muted">{label}</p>
        {tip ? <InfoTip label={`About ${label.toLowerCase()}`} text={tip} /> : null}
      </div>
      {loading ? (
        <Skeleton className="mt-2 h-6 w-28" />
      ) : (
        <p className="ck-num mt-0.5 [overflow-wrap:anywhere] text-[20px] font-bold ck-text">{amount}</p>
      )}
    </div>
  );
}

type Props = {
  /** Fleet drivers only: opens Fleet Settlement from the Activity card. */
  onOpenFleetSettlement?: () => void;
};

export function IndependentEarningsPage({ onOpenFleetSettlement }: Props = {}) {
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
  const [reloading, setReloading] = useState(false);
  const [tab, setTab] = useState<'summary' | 'activity'>('summary');

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const currency = allData?.currency ?? weekData?.currency ?? wallets?.currency ?? 'JMD';
  const money = (minor: number) => tripMoney(minor, currency);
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
  const allTrips = allData?.trip_count ?? 0;

  // No figures for a block (no saved copy / too old) → a dash, never a made-up zero.
  const totalLabel = allData ? money(totalMinor) : DASH;
  const cashInHandLabel = allData ? money(cashInHandMinor) : DASH;
  const weekLabel = weekData ? `+${money(weekTotalMinor)}` : DASH;
  const tripWord = (n: number) => `${n} ${n === 1 ? 'trip' : 'trips'}`;
  const gaugeLabel = isFleetDriver ? 'Roam trip earnings' : 'Total earnings';

  const digitalBal = wallets?.digital.balance_minor ?? 0;
  const debtOwed = wallets?.debt.arrears_minor ?? 0;
  const debtDisplay = !wallets ? DASH : debtOwed > 0 ? `−${money(debtOwed)}` : money(0);
  const cashInHandLoading =
    allLoading || (all.state === 'live' && cashInHandMinor === 0 && tripsLoading && trips.length === 0);

  // The split bar: each wallet's share of the three amounts. Nothing to split → the bare track.
  const split = [
    { key: 'cash', value: allData ? Math.max(0, cashFareMinor) : 0, color: 'var(--ck-mint)' },
    { key: 'digital', value: wallets ? Math.max(0, digitalBal) : 0, color: '#00a86b' },
    { key: 'debt', value: wallets ? Math.max(0, debtOwed) : 0, color: 'var(--ck-gold)' },
  ];
  const splitSum = split.reduce((s, p) => s + p.value, 0);

  const reload = async () => {
    if (reloading) return;
    setReloading(true);
    try {
      await Promise.all([all.refresh(), week.refresh(), walletsBlock.refresh(), loadAll()]);
    } finally {
      setReloading(false);
    }
  };

  return (
    <Screen
      title="Earnings"
      scrollKey={tab}
      actions={<BarIcon label={reloading ? 'Refreshing' : 'Refresh'} icon={RefreshCw} onClick={() => void reload()} disabled={reloading} spin={reloading} />}
      fixed={
        <ScreenTabs
          label="Earnings"
          idBase="earnings"
          tabs={[
            { id: 'summary', label: 'Summary' },
            { id: 'activity', label: 'Activity' },
          ]}
          value={tab}
          onChange={setTab}
        />
      }
    >
      <SavedCopyNote blocks={[all, week, walletsBlock]} bellOnly />
      <TabPanel idBase="earnings" tab={tab} className="gap-3">
      {tab === 'summary' ? (
        <>
        <TotalCard
          label={gaugeLabel}
          value={allLoading ? '…' : totalLabel}
          sub={allData ? tripWord(allTrips) : undefined}
          busy={allLoading}
        >
        {CASH_SETTLEMENT_ENABLED && (
          <div className="mt-3">
            <div className="flex h-2 w-full gap-1 overflow-hidden rounded-full bg-[var(--ck-track)]" aria-hidden>
              {splitSum > 0
                ? split
                    .filter((p) => p.value > 0)
                    .map((p) => (
                      <span key={p.key} className="h-full rounded-full" style={{ width: `${(p.value / splitSum) * 100}%`, background: p.color }} />
                    ))
                : null}
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <SplitLabel
                dot="var(--ck-mint)"
                label={isFleetDriver ? 'Roam cash' : 'Cash'}
                amount={allData ? money(cashFareMinor) : DASH}
                loading={allLoading}
              />
              <SplitLabel
                dot="#00a86b"
                label="Digital"
                amount={wallets ? money(digitalBal) : DASH}
                loading={walletsLoading}
              />
              <SplitLabel
                dot={debtOwed > 0 ? 'var(--ck-gold)' : 'var(--ck-track)'}
                label="Debt"
                amount={debtDisplay}
                loading={walletsLoading}
                tone={debtOwed > 0 ? 'gold' : 'text'}
                align="end"
              />
            </div>
            {debtOwed > 0 && (
              <p className="mt-3 text-[13px] ck-gold">
                You owe {money(debtOwed)} in rider change. Card trips and top-ups pay it back.
              </p>
            )}
          </div>
        )}
        </TotalCard>

      <div className="grid grid-cols-2 gap-3">
        <FigureTile
          icon={Banknote}
          label="Cash in hand"
          amount={cashInHandLabel}
          loading={cashInHandLoading}
          tip={isFleetDriver ? undefined : 'Cash you collected, as entered when each trip ended.'}
        />
        <FigureTile
          icon={CreditCard}
          label="Card trips"
          amount={allData ? money(cardTripEarningsMinor) : DASH}
          loading={allLoading}
        />
      </div>

        </>
      ) : (
      <section className="ck-glass px-5 py-2" aria-label="Activity">
        <div className="flex min-h-[56px] items-center justify-between gap-3 py-2">
          <div className="min-w-0">
            <p className="font-semibold ck-text">This week</p>
            {weekLoading ? (
              <Skeleton className="mt-1.5 h-3.5 w-16" />
            ) : (
              <p className="text-[13px] ck-muted">{weekData ? tripWord(weekTrips) : DASH}</p>
            )}
          </div>
          {weekLoading ? (
            <Skeleton className="h-5 w-24" />
          ) : (
            <p className="ck-num shrink-0 text-[18px] font-bold ck-accent">{weekLabel}</p>
          )}
        </div>
        {isFleetDriver && onOpenFleetSettlement ? (
          <button
            type="button"
            onClick={onOpenFleetSettlement}
            className="-mx-2 flex min-h-[56px] w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-xl border-t border-[var(--ck-glass-border)] px-2 text-left font-semibold ck-text hover:bg-[var(--ck-raised)]"
          >
            Fleet Settlement
            <ChevronRight className="h-5 w-5 ck-muted" aria-hidden />
          </button>
        ) : null}
      </section>
      )}
      </TabPanel>
    </Screen>
  );
}
