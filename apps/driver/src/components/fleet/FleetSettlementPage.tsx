import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Screen, ScreenTabs, TabPanel } from '../frame/Screen';
import { useAuth } from '../../contexts/AuthContext';
import { useCurrentDriver } from '../../hooks/useCurrentDriver';
import { api } from '../../services/api';
import { FinancialTransaction } from '../../types/data';
import type { DriverFinancialPeriodClient } from '../../types/driverPayoutPeriod';
import { periodsToPayoutPeriodRows } from '../../utils/periodsToPayoutPeriodRows';
import {
  buildCashSettlementView,
  FleetCashSettlementTab,
  FleetOlderWeeksTab,
  type CashSettlementView,
} from './settlement/FleetCashSettlementTab';
import {
  buildEarningsSettlementWeeks,
  FleetEarningsSettlementTab,
} from './settlement/FleetEarningsSettlementTab';
import type { FleetExpenseWeekGroup } from '../../utils/fleetExpenseItems';
import { DAYS, useSavedBlock, useSavedBlockOrg } from '../../hooks/useSavedBlock';
import { SavedCopyNote, hasFigures } from '../offline/SavedCopyNote';
import { CockpitLoadingRows } from '../cockpit/CockpitState';
import { useDriverPay } from '../../hooks/useDriverPay';
import type { PendingWeek } from '../../types/driverPay';
import { PayFleetPage } from './settlement/PayFleetPage';
import type { PayFleet } from './settlement/FleetCashSettlementTab';

/** Where the bell sends the driver: a week's payments, or the fleet's account. */
export type SettlementTarget = { week?: string; pay?: boolean };

/** Both tabs exactly as shown, so the saved copy never has to add anything up again. */
type SettlementView = {
  cash: CashSettlementView;
  earnings: FleetExpenseWeekGroup[];
  /** Weeks still being reconciled, saved so they stay Pending with no signal. Missing = not known. */
  pendingWeeks?: PendingWeek[] | null;
};

/**
 * One whole read. Each id is tried (a fleet driver can be known by more than one); it only
 * fails when no id answered or the transactions read failed — then nothing is saved.
 */
async function loadSettlement(periodIds: string[], txIds: string[], getLastPending: () => PendingWeek[] | null): Promise<SettlementView> {
  const periodBatches = await Promise.all(
    periodIds.map((id) =>
      api
        .getDriverFinancialPeriods(id)
        .then((res) => (Array.isArray(res?.data) ? (res.data as DriverFinancialPeriodClient[]) : []))
        .catch(() => null),
    ),
  );
  if (!periodBatches.some((b) => b !== null)) throw new Error('Fleet settlement could not be read');
  const [txData, readPending] = await Promise.all([
    api.getTransactions(txIds),
    api.getDriverPayInfo().then((i) => i.pendingWeeks ?? null).catch(() => null),
  ]);

  // Merge periods by Monday anchor (first non-empty candidate wins per week).
  const periodMap = new Map<string, DriverFinancialPeriodClient>();
  for (const batch of periodBatches) {
    for (const p of batch ?? []) {
      const key = String(p.periodAnchor).slice(0, 10);
      if (!periodMap.has(key)) periodMap.set(key, p);
    }
  }
  const periods = [...periodMap.values()].sort((a, b) =>
    String(b.periodAnchor).localeCompare(String(a.periodAnchor)),
  );
  // That read failed: keep the last list, and count any week that began since then as pending too.
  const lastPending = getLastPending(); // asked now, not at the start: the saved copy may load during the read
  const lastWeek = lastPending?.length ? lastPending[lastPending.length - 1].week : null;
  const newer = lastWeek ? [...periodMap.keys()].filter((week) => week > lastWeek).sort() : [];
  const pendingWeeks = readPending ?? (lastPending && lastWeek ? [...lastPending, ...newer.map((week) => ({ week, toPay: false }))] : null);
  const transactions: FinancialTransaction[] = Array.isArray(txData) ? txData : [];
  return {
    cash: buildCashSettlementView(periodsToPayoutPeriodRows(periods)),
    earnings: buildEarningsSettlementWeeks(periods, transactions),
    pendingWeeks,
  };
}

type SettlementTab = 'cash' | 'earnings' | 'older';

type FleetSettlementPageProps = {
  onBack?: () => void;
  target?: SettlementTarget | null;
  onTargetUsed?: () => void;
};

/**
 * Fleet-only Layer B desk:
 * Cash Settlement = same still-owed SSOT as roamfleet Cash Wallet.
 * Earnings = driver share − deductions (fuel/toll/maint/misc) → net take-home.
 */
export function FleetSettlementPage({ onBack, target, onTargetUsed }: FleetSettlementPageProps) {
  const { user } = useAuth();
  const { driverRecord } = useCurrentDriver();
  const [chosenTab, setTab] = useState<SettlementTab>('cash');
  const org = useSavedBlockOrg();

  const ids = useMemo(
    () => ({
      // Prefer canonical fleet driver id first (same id Fleet Detail uses).
      periods: [driverRecord?.id, driverRecord?.driverId, user?.id].filter(Boolean) as string[],
      transactions: [user?.id, driverRecord?.id, driverRecord?.driverId].filter(Boolean) as string[],
    }),
    [user?.id, driverRecord?.id, driverRecord?.driverId],
  );

  // L1 (plan G2-04): the two tabs are built from the server rows and saved whole; offline the
  // saved weeks show as they were. A failed read is a failure, never "no weeks yet".
  const lastPending = useRef<PendingWeek[] | null>(null);
  const settlement = useSavedBlock<SettlementView>({
    screen: 'fleet-settlement',
    org,
    enabled: Boolean(user?.id),
    readAgainOn: ids.periods.join(','),
    maxAgeMs: 7 * DAYS,
    fetcher: () => loadSettlement(ids.periods, ids.transactions, () => lastPending.current),
  });
  const view = hasFigures(settlement) ? settlement.data : null;
  // "Older" = older weeks that are still open; the tab is there only while there are some.
  const older = view?.cash.olderOpen.length ?? 0;
  const tab = chosenTab === 'older' && older === 0 ? 'cash' : chosenTab;

  const { query, info, offline, markSeen } = useDriverPay();
  const [paying, setPaying] = useState<{ weeks?: string[] } | null>(null);
  const [openWeek, setOpenWeek] = useState<string | null>(null);
  const pendingWeeks = info?.pendingWeeks ?? view?.pendingWeeks ?? null;
  lastPending.current = pendingWeeks;
  const pay: PayFleet = { info, unread: !info && (offline || query.isError), pendingWeeks, onPay: (weeks) => setPaying({ weeks }), onSeen: markSeen };

  const used = useRef(onTargetUsed);
  used.current = onTargetUsed;
  const isOlder = view?.cash.olderOpen.some((w) => w.call.weekKey === target?.week) ?? false;
  const ready = Boolean(view);
  useEffect(() => {
    if (!target) return;
    if (target.pay) setPaying({});
    else if (!ready) return;
    else {
      setPaying(null);
      setTab(isOlder ? 'older' : 'cash');
      setOpenWeek(target.week ?? null);
    }
    used.current?.();
  }, [target, ready, isOlder]);

  // The fleet answered a payment, or finished reconciling a week: what the weeks owe changed with it.
  const answers = info ? [...info.notices.map((n) => `${n.id}:${n.status}`), ...(info.pendingWeeks ?? []).map((w) => w.week)].join() : null;
  const lastAnswers = useRef<string | null>(null);
  const readWeeks = useRef(settlement.refresh);
  readWeeks.current = settlement.refresh;
  useEffect(() => {
    if (answers == null) return;
    if (lastAnswers.current != null && lastAnswers.current !== answers) void readWeeks.current();
    lastAnswers.current = answers;
  }, [answers]);

  if (paying) return <PayFleetPage only={paying.weeks} onBack={() => setPaying(null)} onSent={() => setPaying(null)} />;

  return (
    <Screen
      title="Fleet Settlement"
      onBack={onBack}
      testId="fleet-settlement"
      scrollKey={tab}
      fixed={
        <ScreenTabs<SettlementTab>
          label="Fleet Settlement"
          idBase="settlement"
          tabs={[
            { id: 'cash', label: 'Cash settlement' },
            { id: 'earnings', label: 'Weekly earnings' },
            ...(older > 0 ? [{ id: 'older' as const, label: 'Older', count: older }] : []),
          ]}
          value={tab}
          onChange={setTab}
        />
      }
    >
      <SavedCopyNote blocks={[settlement]} />

      <TabPanel idBase="settlement" tab={tab}>
        {settlement.state === 'loading' ? (
          <div role="status" aria-label="Loading">
            <CockpitLoadingRows rows={3} />
          </div>
        ) : view ? (
          <>
            {tab === 'cash' && <FleetCashSettlementTab view={view.cash} pay={pay} openWeek={openWeek} onOpened={() => setOpenWeek(null)} />}
            {tab === 'older' && <FleetOlderWeeksTab view={view.cash} pay={pay} openWeek={openWeek} onOpened={() => setOpenWeek(null)} />}
            {tab === 'earnings' && <FleetEarningsSettlementTab weeks={view.earnings} />}
          </>
        ) : null}
      </TabPanel>
    </Screen>
  );
}
