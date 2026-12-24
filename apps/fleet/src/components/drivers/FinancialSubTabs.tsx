import { formatJMD } from '../../utils/formatJMD';
import React from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { useActiveTabInView } from "./look/useActiveTabInView";
import { Trip, FinancialTransaction, QuotaConfig, LedgerDriverOverview } from '../../types/data';
import { DriverEarningsHistory } from './DriverEarningsHistory';
import { DriverExpensesHistory } from './DriverExpensesHistory';
import { DriverPayoutHistory } from './DriverPayoutHistory';
import { SettlementSummaryView } from './SettlementSummaryView';
import { useDriverFinancialBundle, type DriverFinancialBundle, type DriverLike } from '../../hooks/useDriverFinancialBundle';
import { useDriverFinancialPeriods } from '../../hooks/useDriverFinancialPeriods';
import { useDriverReconciliation } from '../../hooks/useDriverReconciliation';
import type { PayoutPeriodRow } from '../../types/driverPayoutPeriod';
import type { CashWeekData } from '../../utils/cashSettlementCalc';
import { endOfWeek, format, startOfWeek } from 'date-fns';
import type { PeriodWeekOption } from '../../utils/periodWeekOptions';
import { Seg, StateBox } from './look/F';
import { PhoneFixed, usePhoneFrame } from '../phone/PhoneFrame';
import { PhoneStats } from '../phone/PhoneStats';
import { PhoneFacts } from './look/PhoneRows';
import { PhoneWeekIcon, PhoneWeekPick } from './look/PhoneMoney';

type ReconScope = 'week' | 'all';

// ────────────────────────────────────────────────────────────
// Props
// ────────────────────────────────────────────────────────────

interface FinancialSubTabsProps {
  driverId: string;
  driver?: DriverLike | null;
  transactions: FinancialTransaction[];
  allTrips: Trip[];
  quotaConfig: QuotaConfig | null;
  platformBreakdownData: Array<{ name: string; value: number; color: string }>;
  platformTotalEarnings: number;
  csvMetrics?: import('../../types/data').DriverMetrics[];
  /** @deprecated Unused — reconciliation now from api.getDriverReconciliation */
  uberLedgerReconciliation?: LedgerDriverOverview['period']['uber'] | null;
  /** Financials-owned date range (not Overview header calendar). */
  periodFrom?: Date;
  periodTo?: Date;
  /** Week / custom range picker for Financials section. */
  onFinancialPeriodSelect?: (period: PeriodWeekOption) => void;
  /** Shared DriverDetail bundle — avoids a second Financials core fetch. */
  financialBundle?: DriverFinancialBundle;
  /** Shared weekly payout rows from DriverDetail pipeline. */
  weeklyPeriodData?: PayoutPeriodRow[];
  weeklyCashWeeks?: CashWeekData[];
}

// ────────────────────────────────────────────────────────────
// Component
// ────────────────────────────────────────────────────────────

export function FinancialSubTabs({
  driverId,
  driver = null,
  transactions,
  allTrips,
  quotaConfig,
  platformBreakdownData,
  platformTotalEarnings,
  csvMetrics = [],
  uberLedgerReconciliation: _uberLedgerReconciliation = null,
  periodFrom,
  periodTo,
  onFinancialPeriodSelect,
  financialBundle: financialBundleProp,
  weeklyPeriodData,
  weeklyCashWeeks,
}: FinancialSubTabsProps) {
  const phone = usePhoneFrame() !== null;
  const [view, setView] = React.useState('earnings');
  const subTabsRef = useActiveTabInView();
  // Prefer parent shared bundle; fallback keeps FinancialSubTabs usable alone.
  // When parent already owns the pipeline, skip a second local core fetch.
  const localBundle = useDriverFinancialBundle(driverId, driver, {
    enabled: !financialBundleProp,
  });
  const financialBundle = financialBundleProp ?? localBundle;
  const sharedPeriodsQuery = useDriverFinancialPeriods(driverId);

  // Toll cards: "This week" = Monday–Sunday of the Financials period end (not calendar now).
  const [reconScope, setReconScope] = React.useState<ReconScope>('week');

  const weekBounds = React.useMemo(() => {
    const anchor = periodTo || periodFrom || new Date();
    return {
      from: startOfWeek(anchor, { weekStartsOn: 1 }),
      to: endOfWeek(anchor, { weekStartsOn: 1 }),
    };
  }, [periodFrom, periodTo]);

  const thisWeekSharedPeriod = React.useMemo(() => {
    const anchor = format(weekBounds.from, 'yyyy-MM-dd');
    return (sharedPeriodsQuery.data || []).find(
      (p) => String(p.periodAnchor || '').slice(0, 10) === anchor,
    ) || null;
  }, [sharedPeriodsQuery.data, weekBounds.from]);

  // Server reconciliation (GET /drivers/:id/reconciliation) — SSOT vs ledger nets for Financials window.
  const reconFrom = periodFrom ? format(periodFrom, 'yyyy-MM-dd') : undefined;
  const reconTo = periodFrom
    ? format(periodTo || periodFrom, 'yyyy-MM-dd')
    : undefined;
  const { serverRecon, loading: serverReconLoading } = useDriverReconciliation({
    driverId,
    from: reconFrom,
    to: reconTo,
    enabled: Boolean(periodFrom),
  });

  const reconciliationStatus = React.useMemo(() => {
    if (serverReconLoading) return { label: 'Checking…', ok: false, tone: 'neutral' as const };
    if (!serverRecon) return { label: 'Nothing to check yet', ok: false, tone: 'neutral' as const };
    if (serverRecon.status === 'reconciled') return { label: 'They match', ok: true, tone: 'good' as const };
    return {
      label: `Off by ${formatJMD(Math.abs(serverRecon.delta), 2)}`,
      ok: false,
      tone: 'bad' as const,
    };
  }, [serverRecon, serverReconLoading]);

  const weekWords = periodFrom ? `${format(periodFrom, 'd MMM')} – ${format(periodTo || periodFrom, 'd MMM')}` : '';

  return (
    <Tabs value={view} onValueChange={setView} className="space-y-6">
      {phone && periodFrom && onFinancialPeriodSelect && view === 'reconciliation' ? (
        <PhoneWeekIcon from={format(periodFrom, 'yyyy-MM-dd')} to={format(periodTo || periodFrom, 'yyyy-MM-dd')} onSelect={onFinancialPeriodSelect} />
      ) : null}
      <PhoneFixed order={5} className="rfd rfd-skin">
      <div ref={subTabsRef}>
      <TabsList aria-label="Money views" className="rff-underline">
        <TabsTrigger value="earnings">Earnings</TabsTrigger>
        <TabsTrigger value="expenses">Expenses</TabsTrigger>
        <TabsTrigger value="settlement">Settlement</TabsTrigger>
        <TabsTrigger value="payout">Payout</TabsTrigger>
        <TabsTrigger value="reconciliation">Reconciliation</TabsTrigger>
      </TabsList>
      </div>
      </PhoneFixed>

      {/* ── Earnings Sub-Tab ── */}
      <TabsContent value="earnings" className="space-y-6 max-md:space-y-3">
        {phone ? (
          <PhoneStats
            label="Earnings by platform"
            items={[
              { label: weekWords ? `Total, ${weekWords}` : 'Total', value: Number.isFinite(platformTotalEarnings) ? formatJMD(platformTotalEarnings, 2) : '—' },
              ...[...platformBreakdownData]
                .sort((a, b) => b.value - a.value)
                .slice(0, 3)
                .map((d) => ({ label: d.name, value: formatJMD(d.value, 2) })),
            ]}
          />
        ) : (
        <section className="rff-card" aria-labelledby="rff-earn-platform">
          <h2 id="rff-earn-platform" className="rfd-h3 mb-6">Earnings by platform</h2>
          {platformBreakdownData.length > 0 ? (
            <div className="flex flex-col items-center gap-8 md:flex-row md:gap-10">
              <div
                className="relative flex h-[200px] w-[200px] shrink-0 items-center justify-center"
                role="img"
                aria-label={`Earnings by platform totaling ${formatJMD(platformTotalEarnings, 0)}. ${platformBreakdownData.map((d) => `${d.name} ${formatJMD(d.value, 0)}`).join('; ')}.`}
              >
                <table className="sr-only">
                  <caption>Earnings by platform</caption>
                  <thead>
                    <tr>
                      <th>Platform</th>
                      <th>Earnings</th>
                    </tr>
                  </thead>
                  <tbody>
                    {platformBreakdownData.map((d) => (
                      <tr key={`a11y-${d.name}`}>
                        <td>{d.name}</td>
                        <td>{formatJMD(d.value, 2)}</td>
                      </tr>
                    ))}
                    <tr>
                      <td>Total</td>
                      <td>{formatJMD(platformTotalEarnings, 2)}</td>
                    </tr>
                  </tbody>
                </table>
                <PlatformDonut data={platformBreakdownData} total={platformTotalEarnings} />
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center" aria-hidden>
                  <span className="text-[13px] text-[var(--rfd-muted)]">Total earnings</span>
                  <span className="rfd-num mt-0.5 text-[17px] font-bold text-[var(--rfd-ink)]">
                    {Number.isFinite(platformTotalEarnings) ? formatJMD(platformTotalEarnings, 2) : '—'}
                  </span>
                </div>
              </div>
              <div className="flex w-full flex-1 flex-col">
                <ul className="divide-y divide-[var(--rfd-line)]">
                  {platformBreakdownData.map((d) => {
                    const pct = platformTotalEarnings > 0 ? (d.value / platformTotalEarnings) * 100 : 0;
                    return (
                      <li key={d.name} className="flex min-h-[56px] items-center justify-between gap-4 py-3">
                        <span className="flex min-w-0 items-center gap-3">
                          <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: d.color }} aria-hidden />
                          <span className="truncate text-[15px] font-medium text-[var(--rfd-ink)]">{d.name}</span>
                        </span>
                        <span className="flex items-center gap-4 tabular-nums md:gap-12">
                          <span className="text-right text-[15px] font-semibold text-[var(--rfd-ink)] md:w-32">
                            {formatJMD(d.value, 2)}
                          </span>
                          <span className="w-14 text-right text-[13px] font-semibold text-[var(--rfd-muted)]">
                            {pct.toFixed(1)}%
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <p className="rff-sub mt-4">Completed trips only.</p>
              </div>
            </div>
          ) : (
            <StateBox kind="empty" text="No completed trips this settlement week." />
          )}
        </section>
        )}

        <DriverEarningsHistory
          driverId={driverId}
          quotaConfig={quotaConfig || undefined}
          trips={allTrips}
          transactions={transactions}
          rangeFrom={periodFrom}
          rangeTo={periodTo}
          weekPick={
            phone && periodFrom && onFinancialPeriodSelect ? (
              <PhoneWeekPick from={format(periodFrom, 'yyyy-MM-dd')} to={format(periodTo || periodFrom, 'yyyy-MM-dd')} onSelect={onFinancialPeriodSelect} />
            ) : null
          }
        />
      </TabsContent>

      {/* ── Expenses Sub-Tab ── */}
      <TabsContent value="expenses" className="space-y-6">
        <DriverExpensesHistory
          driverId={driverId}
          driver={driver}
          transactions={transactions}
          trips={allTrips}
          financialBundle={financialBundle}
        />
      </TabsContent>

      {/* ── Payout Sub-Tab ── */}
      <TabsContent value="payout" className="space-y-6">
        <DriverPayoutHistory
          driverId={driverId}
          driver={driver}
          transactions={transactions}
          trips={allTrips}
          csvMetrics={csvMetrics}
          financialBundle={financialBundle}
          weeklyPeriodData={weeklyPeriodData}
        />
      </TabsContent>

      {/* ── Settlement Sub-Tab ── */}
      <TabsContent value="settlement" className="space-y-6">
        <SettlementSummaryView
          driverId={driverId}
          driver={driver}
          trips={allTrips}
          transactions={transactions}
          csvMetrics={csvMetrics}
          financialBundle={financialBundle}
          weeklyPeriodData={weeklyPeriodData}
          weeklyCashWeeks={weeklyCashWeeks}
        />
      </TabsContent>

      {/* ── Reconciliation Sub-Tab ── */}
      <TabsContent value="reconciliation" className="space-y-6">
        {phone ? (
          <div className="space-y-3">
            <section className="rff-card" aria-labelledby="rff-recon-uber">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="rff-recon-uber" className="text-[16px] font-bold text-[var(--rfd-ink)]">Uber trips and our records</h2>
                <span className={`rfd-chip rfd-chip-dot rfd-chip-${reconciliationStatus.tone}`}>{reconciliationStatus.label}</span>
              </div>
              <PhoneFacts
                items={[
                  { label: 'From trips', note: weekWords, value: serverReconLoading ? 'Checking…' : formatJMD(serverRecon?.ssotNet ?? 0, 2) },
                  { label: 'Our records', note: weekWords, value: serverReconLoading ? 'Checking…' : formatJMD(serverRecon?.ledgerNet ?? 0, 2) },
                ]}
              />
            </section>
            <section className="rff-card" aria-labelledby="rff-recon-week">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="rff-recon-week" className="text-[16px] font-bold text-[var(--rfd-ink)]">Tolls and fuel this week</h2>
                {thisWeekSharedPeriod ? (
                  <span className="rfd-chip rfd-chip-dot rfd-chip-neutral capitalize">{String(thisWeekSharedPeriod.status || 'open')}</span>
                ) : null}
              </div>
              {thisWeekSharedPeriod ? (
                <PhoneFacts
                  items={[
                    { label: 'Tolls not paid back', value: formatJMD(Math.max(0, (Number(thisWeekSharedPeriod.tollSpend) || 0) - (Number(thisWeekSharedPeriod.tollReimbursed) || 0)), 2) },
                    { label: 'Tolls not matched', note: 'Left out of what the driver owes', value: String(Number(thisWeekSharedPeriod.tollUnmatchedCount) || 0), tone: (Number(thisWeekSharedPeriod.tollUnmatchedCount) || 0) > 0 ? 'warn' : undefined },
                    { label: 'Charged to driver', value: formatJMD(Number(thisWeekSharedPeriod.tollChargedToDriver) || 0, 2) },
                    { label: 'Fuel', value: formatJMD(Number(thisWeekSharedPeriod.fuelDeduction) || 0, 2) },
                  ]}
                />
              ) : (
                <p className="rff-sub mt-2">{sharedPeriodsQuery.isLoading ? 'Loading…' : 'No toll or fuel figures for this week yet.'}</p>
              )}
            </section>
          </div>
        ) : (
        <>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Seg
            ariaLabel="Toll cards cover"
            value={reconScope}
            onChange={setReconScope}
            options={[
              { value: 'week', label: 'This week' },
              { value: 'all', label: 'All time' },
            ]}
          />
          <p className="rff-sub sm:text-right">
            Checks that the money from trips and our records agree.
          </p>
        </div>

        {/* Shared weekly period SSOT — same projection as Expenses / Settlement / Payout. */}
        {reconScope === 'week' && !thisWeekSharedPeriod && !sharedPeriodsQuery.isLoading ? (
          <section className="rff-card" aria-label="This settlement week">
            <h2 className="rfd-h3">This settlement week</h2>
            <p className="rff-sub mt-2">No toll or fuel figures for this week yet.</p>
          </section>
        ) : null}
        {reconScope === 'week' && thisWeekSharedPeriod && (
          <section className="rff-card space-y-5" aria-labelledby="rff-recon-week">
            <div className="flex flex-wrap items-center gap-3">
              <h2 id="rff-recon-week" className="rfd-h3">This settlement week</h2>
              <span className="rfd-chip rfd-chip-dot rfd-chip-neutral capitalize">
                {String(thisWeekSharedPeriod.status || 'open')}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
              <ReconTile
                label="Tolls not paid back"
                value={formatJMD(Math.max(0, (Number(thisWeekSharedPeriod.tollSpend) || 0) - (Number(thisWeekSharedPeriod.tollReimbursed) || 0)), 2)}
              />
              <ReconTile
                label="Tolls not matched"
                value={String(Number(thisWeekSharedPeriod.tollUnmatchedCount) || 0)}
                tone={(Number(thisWeekSharedPeriod.tollUnmatchedCount) || 0) > 0 ? 'warn' : undefined}
              />
              <ReconTile
                label="Charged to driver"
                value={formatJMD(Number(thisWeekSharedPeriod.tollChargedToDriver) || 0, 2)}
              />
              <ReconTile
                label="Fuel"
                value={formatJMD(Number(thisWeekSharedPeriod.fuelDeduction) || 0, 2)}
              />
            </div>
            <p className="rff-sub">
              Monday to Sunday. Tolls: {thisWeekSharedPeriod.tollStatus || 'not checked yet'}. Tolls nobody has
              matched to a trip yet are left out of what the driver owes.
            </p>
          </section>
        )}

        <section className="rff-card space-y-5" aria-labelledby="rff-recon-uber">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="rff-recon-uber" className="rfd-h3">Uber trips vs our records</h2>
              <p className="rff-sub mt-1">
                Uber money
                {periodFrom
                  ? `, ${format(periodFrom, 'MMM d')}${periodTo ? ` – ${format(periodTo, 'MMM d, yyyy')}` : ''}`
                  : ''}
                .
              </p>
            </div>
            <span className={`rfd-chip rfd-chip-dot rfd-chip-${reconciliationStatus.tone}`}>
              {reconciliationStatus.label}
            </span>
          </div>
          <div className="flex flex-wrap gap-x-12 gap-y-4">
            <div>
              <p className="text-[14px] font-medium text-[var(--rfd-body)]">From trips</p>
              <p className="rff-stat-value mt-1">
                {serverReconLoading ? <span className="rfd-skel inline-block h-8 w-36" /> : formatJMD(serverRecon?.ssotNet ?? 0, 2)}
              </p>
            </div>
            <div>
              <p className="text-[14px] font-medium text-[var(--rfd-body)]">Our records</p>
              <p className="rff-stat-value mt-1">
                {serverReconLoading ? <span className="rfd-skel inline-block h-8 w-36" /> : formatJMD(serverRecon?.ledgerNet ?? 0, 2)}
              </p>
            </div>
          </div>
          {serverRecon?.source && (
            <details className="text-[14px] text-[var(--rfd-body)]">
              <summary className="inline-flex min-h-11 cursor-pointer items-center underline decoration-[var(--rfd-border)] underline-offset-4 hover:text-[var(--rfd-primary)]">
                Where this comes from
              </summary>
              <p className="rff-sub mt-1">Source: {serverRecon.source}</p>
            </details>
          )}
        </section>
        </>
        )}
      </TabsContent>
    </Tabs>
  );
}

/** One light inner panel on the Reconciliation week card. */
function ReconTile({ label, value, tone }: { label: string; value: string; tone?: 'warn' }) {
  return (
    <div className="rfd-panel flex min-h-[104px] flex-col justify-between gap-3 p-4 md:p-5">
      <p className="text-[14px] font-medium text-[var(--rfd-body)]">{label}</p>
      <p className={`rff-stat-value self-end ${tone === 'warn' ? 'rff-warn' : ''}`}>{value}</p>
    </div>
  );
}

/** 200px ring, one arc per platform (Stitch: 24px stroke on a light track). */
function PlatformDonut({
  data,
  total,
}: {
  data: Array<{ name: string; value: number; color: string }>;
  total: number;
}) {
  const r = 76;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <svg className="h-full w-full -rotate-90" viewBox="0 0 200 200" aria-hidden="true">
      <circle cx="100" cy="100" r={r} fill="none" stroke="var(--rfd-panel)" strokeWidth="24" />
      {total > 0 &&
        data.map((d) => {
          const len = Math.max(0, (d.value / total) * c);
          const el = (
            <circle
              key={d.name}
              cx="100"
              cy="100"
              r={r}
              fill="none"
              stroke={d.color}
              strokeWidth="24"
              strokeDasharray={`${len} ${c}`}
              strokeDashoffset={-offset}
            />
          );
          offset += len;
          return el;
        })}
    </svg>
  );
}
