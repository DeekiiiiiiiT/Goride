import React, { useMemo, useState } from 'react';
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

/** Both tabs exactly as shown, so the saved copy never has to add anything up again. */
type SettlementView = { cash: CashSettlementView; earnings: FleetExpenseWeekGroup[] };

/**
 * One whole read. Each id is tried (a fleet driver can be known by more than one); it only
 * fails when no id answered or the transactions read failed — then nothing is saved.
 */
async function loadSettlement(periodIds: string[], txIds: string[]): Promise<SettlementView> {
  const periodBatches = await Promise.all(
    periodIds.map((id) =>
      api
        .getDriverFinancialPeriods(id)
        .then((res) => (Array.isArray(res?.data) ? (res.data as DriverFinancialPeriodClient[]) : []))
        .catch(() => null),
    ),
  );
  if (!periodBatches.some((b) => b !== null)) throw new Error('Fleet settlement could not be read');
  const txData = await api.getTransactions(txIds);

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
  const transactions: FinancialTransaction[] = Array.isArray(txData) ? txData : [];
  return {
    cash: buildCashSettlementView(periodsToPayoutPeriodRows(periods)),
    earnings: buildEarningsSettlementWeeks(periods, transactions),
  };
}

type SettlementTab = 'cash' | 'earnings' | 'older';

type FleetSettlementPageProps = {
  onBack?: () => void;
};

/**
 * Fleet-only Layer B desk:
 * Cash Settlement = same still-owed SSOT as roamfleet Cash Wallet.
 * Earnings = driver share − deductions (fuel/toll/maint/misc) → net take-home.
 */
export function FleetSettlementPage({ onBack }: FleetSettlementPageProps) {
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
  const settlement = useSavedBlock<SettlementView>({
    screen: 'fleet-settlement',
    org,
    enabled: Boolean(user?.id),
    readAgainOn: ids.periods.join(','),
    maxAgeMs: 7 * DAYS,
    fetcher: () => loadSettlement(ids.periods, ids.transactions),
  });
  const view = hasFigures(settlement) ? settlement.data : null;
  // "Older" = older weeks that are still open; the tab is there only while there are some.
  const older = view?.cash.olderOpen.length ?? 0;
  const tab = chosenTab === 'older' && older === 0 ? 'cash' : chosenTab;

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
            {tab === 'cash' && <FleetCashSettlementTab view={view.cash} />}
            {tab === 'older' && <FleetOlderWeeksTab view={view.cash} />}
            {tab === 'earnings' && <FleetEarningsSettlementTab weeks={view.earnings} />}
          </>
        ) : null}
      </TabPanel>
    </Screen>
  );
}
