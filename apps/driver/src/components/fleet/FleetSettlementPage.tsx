import React, { useMemo, useState } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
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
    <div className="flex flex-col gap-4 pb-4" data-testid="fleet-settlement">
      <header className="flex items-center gap-2">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="-ml-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full ck-text hover:bg-[var(--ck-raised)]"
            aria-label="Back"
          >
            <ArrowLeft className="h-6 w-6" aria-hidden />
          </button>
        )}
        <h1 className="ck-head text-[28px] font-extrabold leading-tight tracking-tight ck-text">Fleet Settlement</h1>
      </header>

      <div role="tablist" aria-label="Fleet Settlement" className="ck-glass grid grid-cols-2 gap-1 p-1">
        {(
          [
            { id: 'cash' as const, label: 'Cash settlement' },
            { id: 'earnings' as const, label: 'Weekly earnings' },
          ] as const
        ).map(({ id, label }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`settlement-tab-${id}`}
              aria-selected={active}
              aria-controls="settlement-panel"
              tabIndex={active ? 0 : -1}
              onClick={() => setTab(id)}
              onKeyDown={(e) => {
                // Standard tabs: left/right arrow moves to the other tab.
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                e.preventDefault();
                const next = id === 'cash' ? 'earnings' : 'cash';
                setTab(next);
                document.getElementById(`settlement-tab-${next}`)?.focus();
              }}
              className={`relative flex min-h-12 items-center justify-center gap-1.5 rounded-xl px-2 text-[14px] font-semibold transition-colors ${
                active ? 'bg-[var(--ck-chip-active-bg)] ck-accent' : 'ck-muted hover:text-[var(--ck-text)]'
              }`}
            >
              {active ? <Check className="h-4 w-4 shrink-0" aria-hidden /> : null}
              {label}
              {active ? (
                <span className="absolute bottom-1.5 left-1/2 h-0.5 w-10 -translate-x-1/2 rounded-full bg-[var(--ck-mint)]" aria-hidden />
              ) : null}
            </button>
          );
        })}
      </div>

      <SavedCopyNote blocks={[settlement]} align="start" className={view ? undefined : 'py-12'} />

      <div role="tabpanel" id="settlement-panel" aria-labelledby={`settlement-tab-${tab}`}>
        {settlement.state === 'loading' ? (
          <div role="status" aria-label="Loading">
            <CockpitLoadingRows rows={3} />
          </div>
        ) : view ? (
          <>
            {tab === 'cash' && <FleetCashSettlementTab view={view.cash} />}
            {tab === 'earnings' && <FleetEarningsSettlementTab weeks={view.earnings} />}
          </>
        ) : null}
      </div>
    </div>
  );
}
