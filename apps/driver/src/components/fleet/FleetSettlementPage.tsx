import React, { useMemo, useState } from 'react';
import { ChevronLeft, Loader2, Scale, Wallet } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useCurrentDriver } from '../../hooks/useCurrentDriver';
import { api } from '../../services/api';
import { FinancialTransaction } from '../../types/data';
import type { DriverFinancialPeriodClient } from '../../types/driverPayoutPeriod';
import { periodsToPayoutPeriodRows } from '../../utils/periodsToPayoutPeriodRows';
import {
  buildCashSettlementView,
  FleetCashSettlementTab,
  type CashSettlementView,
} from './settlement/FleetCashSettlementTab';
import {
  buildEarningsSettlementWeeks,
  FleetEarningsSettlementTab,
} from './settlement/FleetEarningsSettlementTab';
import type { FleetExpenseWeekGroup } from '../../utils/fleetExpenseItems';
import { DAYS, useSavedBlock, useSavedBlockOrg } from '../../hooks/useSavedBlock';
import { SavedCopyNote, hasFigures } from '../offline/SavedCopyNote';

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

type SettlementTab = 'cash' | 'earnings';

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
  const [tab, setTab] = useState<SettlementTab>('cash');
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

  return (
    <div className="space-y-6 pb-4" data-testid="fleet-settlement">
      <div className="flex items-start gap-3">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="mt-0.5 rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="Back"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Fleet Settlement</h1>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {(
          [
            { id: 'cash' as const, label: 'Cash Settlement', icon: Scale },
            { id: 'earnings' as const, label: 'Earnings', icon: Wallet },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
              tab === id
                ? 'bg-[#004ac6] text-white'
                : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden />
            {label}
          </button>
        ))}
      </div>

      <SavedCopyNote blocks={[settlement]} align="start" className={view ? undefined : 'py-12'} />

      {settlement.state === 'loading' ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
        </div>
      ) : view ? (
        <>
          {tab === 'cash' && <FleetCashSettlementTab view={view.cash} />}
          {tab === 'earnings' && <FleetEarningsSettlementTab weeks={view.earnings} />}
        </>
      ) : null}
    </div>
  );
}
