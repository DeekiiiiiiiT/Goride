import { formatJMD } from '../../utils/formatJMD';
import React, { useEffect, useMemo, useState, startTransition } from 'react';
import { Download, Loader2, Info } from 'lucide-react';
import { FinancialTransaction, Trip, DriverMetrics } from '../../types/data';
import type { MileageAdjustment } from '../../types/fuel';
import { format } from 'date-fns';
import { exportToCSV } from '../../utils/csvHelpers';
import { toast } from 'sonner';
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from '../ui/tooltip';
import { PayoutPeriodDetail } from './PayoutPeriodDetail';
import type { PayoutPeriodRow } from '../../types/driverPayoutPeriod';
import { useDriverPayoutPeriodRows, type PeriodType } from '../../hooks/useDriverPayoutPeriodRows';
import { getPeriodSettlementComponents } from '../../utils/driverSettlementMath';
import {
  computePayoutSummaryTotals,
  payoutStatusLabel,
} from '../../utils/computePayoutSummaryTotals';
import {
  applyDraftFuelToPayoutRows,
  buildDraftFuelByPeriod,
  rollupWeeklyPayoutRowsToMonthly,
} from '../../utils/payoutDraftFuel';
import type { DriverFinancialBundle, DriverLike } from '../../hooks/useDriverFinancialBundle';
import { useDriverFuelEntries } from '../../hooks/useDriverFuelEntries';
import { useFuelScenarios } from '../../hooks/useFuelScenarios';
import { useMileageAdjustments } from '../../hooks/useMileageAdjustments';
import { ContentVisibilityList, headerGutterStyle } from './ContentVisibilityList';
import { Dash, Seg, StatCard, StateBox } from './look/F';
import { PhoneMore } from '../phone/PhoneMore';
import { usePhoneFrame } from '../phone/PhoneFrame';
import { PhoneStats } from '../phone/PhoneStats';
import { rowDates, PhoneFacts, PhoneRow, PhoneRowList, PhoneSheetRow } from './look/PhoneRows';
import { PhoneListOptions } from './look/PhoneMoney';

interface DriverPayoutHistoryProps {
  driverId: string;
  driver?: DriverLike | null;
  transactions: FinancialTransaction[];
  trips?: Trip[];
  csvMetrics?: DriverMetrics[];
  financialBundle?: DriverFinancialBundle;
  /** Shared weekly rows from DriverDetail — used when periodType is weekly / monthly rollup. */
  weeklyPeriodData?: PayoutPeriodRow[];
}

const money = (n: number) => formatJMD(Number(n) || 0, 2);

function HeaderTip({ label, tip, align = 'left' }: { label: string; tip: string; align?: 'left' | 'right' | 'center' }) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            className={`inline-flex items-center gap-1 cursor-help ${
              align === 'right' ? 'justify-end w-full' : align === 'center' ? '' : ''
            }`}
          >
            {label}
            <Info className="h-3 w-3 text-slate-400" />
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-[300px] text-xs">
          {tip}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export function DriverPayoutHistory({
  driverId,
  driver = null,
  transactions = [],
  trips = [],
  csvMetrics = [],
  financialBundle,
  weeklyPeriodData,
}: DriverPayoutHistoryProps) {
  const phone = usePhoneFrame() !== null;
  const [periodType, setPeriodType] = useState<PeriodType>('weekly');
  const [draftFuelByPeriod, setDraftFuelByPeriod] = useState<
    Record<string, { deduction: number; fleetShare?: number }>
  >({});
  const [draftLoading, setDraftLoading] = useState(false);

  // Daily uses ledger hook; weekly/monthly prefer shared weekly pipeline (cash-aware).
  const useSharedForWeekly = Boolean(weeklyPeriodData?.length) && periodType === 'weekly';
  const useMonthlyRollup = Boolean(weeklyPeriodData?.length) && periodType === 'monthly';

  const { periodData: hookPeriodData, isReady, fuelDataLoading, financialBundle: resolvedBundle } =
    useDriverPayoutPeriodRows({
      driverId,
      driver,
      trips,
      transactions,
      csvMetrics,
      periodType: periodType === 'monthly' && useMonthlyRollup ? 'weekly' : periodType,
      financialBundle,
      sharedWeekly:
        (useSharedForWeekly || useMonthlyRollup) && weeklyPeriodData
          ? { periodData: weeklyPeriodData }
          : undefined,
      draftFuelByPeriod:
        periodType === 'daily' && Object.keys(draftFuelByPeriod).length
          ? draftFuelByPeriod
          : undefined,
      enabled: true,
    });

  const unifiedToll = resolvedBundle.unifiedToll;
  const vehicles = resolvedBundle.vehicles;
  const fuelCoreLoading = resolvedBundle.isCoreLoading;

  /** Weekly source for draft fuel load (never monthly aggregates). */
  const weeksForDraft = useMemo(() => {
    if (weeklyPeriodData?.length) return weeklyPeriodData;
    if (periodType === 'daily') return hookPeriodData;
    return hookPeriodData;
  }, [weeklyPeriodData, periodType, hookPeriodData]);

  // Shared RQ fuel entries for this driver's vehicles (Expenses + Payout share cache).
  const vehicleIdsForDraft = useMemo(
    () => vehicles.map((v: { id?: string }) => v.id).filter(Boolean) as string[],
    [vehicles]
  );
  const { entries: cachedFuelEntries, loading: fuelEntriesLoading } = useDriverFuelEntries(
    driverId,
    vehicleIdsForDraft
  );

  const pendingDraftWeeks = useMemo(
    () => weeksForDraft.filter((r) => !r.isFinalized),
    [weeksForDraft],
  );
  const draftFetchEnabled =
    pendingDraftWeeks.length > 0 && !fuelCoreLoading && vehicles.length > 0;
  // Shared RQ with header Fuel Policy badge — one /scenarios for the page (ROAM-FLEET-10).
  const { scenarios: sharedScenarios, loading: scenariosLoading } = useFuelScenarios(draftFetchEnabled);
  const { adjustments: sharedAdjustments, loading: adjustmentsLoading } =
    useMileageAdjustments(draftFetchEnabled);

  // Draft fuel for Pending Fuel weeks (Payout estimates; Settlement stays locked).
  useEffect(() => {
    if (!draftFetchEnabled) {
      setDraftFuelByPeriod({});
      setDraftLoading(false);
      return;
    }
    if (fuelEntriesLoading || scenariosLoading || adjustmentsLoading) {
      setDraftLoading(true);
      return;
    }

    try {
      const draft = buildDraftFuelByPeriod({
        periods: pendingDraftWeeks.map((r) => ({
          periodStart: r.periodStart,
          periodEnd: r.periodEnd,
        })),
        vehicles,
        trips,
        fuelEntries: cachedFuelEntries,
        adjustments: (sharedAdjustments || []).filter((a: MileageAdjustment) =>
          vehicleIdsForDraft.includes(a.vehicleId),
        ),
        scenarios: sharedScenarios || [],
      });
      startTransition(() => {
        setDraftFuelByPeriod(draft);
        setDraftLoading(false);
      });
    } catch (e) {
      toast.error("Couldn't load draft fuel for payout.");
      setDraftLoading(false);
    }
  }, [
    draftFetchEnabled,
    pendingDraftWeeks,
    fuelEntriesLoading,
    scenariosLoading,
    adjustmentsLoading,
    vehicles,
    trips,
    cachedFuelEntries,
    vehicleIdsForDraft,
    sharedAdjustments,
    sharedScenarios,
  ]);

  const periodData = useMemo(() => {
    const apply = (rows: PayoutPeriodRow[]) => {
      const withFlags = rows.map((r) =>
        r.isFinalized ? r : { ...r, isEstimate: true as const },
      );
      return applyDraftFuelToPayoutRows(withFlags, draftFuelByPeriod, unifiedToll);
    };

    if (periodType === 'monthly' && weeklyPeriodData?.length) {
      return rollupWeeklyPayoutRowsToMonthly(apply(weeklyPeriodData));
    }
    if (periodType === 'weekly' && weeklyPeriodData?.length) {
      return apply(weeklyPeriodData);
    }
    return apply(hookPeriodData);
  }, [periodType, weeklyPeriodData, hookPeriodData, draftFuelByPeriod, unifiedToll]);
  const summaryTotals = useMemo(() => computePayoutSummaryTotals(periodData), [periodData]);

  const handlePeriodChange = (pt: PeriodType) => {
    setPeriodType(pt);
  };

  const formatPeriodLabel = (row: PayoutPeriodRow): string => {
    if (periodType === 'daily') return format(row.periodStart, 'EEE, dd/MM/yyyy');
    if (periodType === 'monthly') return format(row.periodStart, 'MMMM yyyy');
    return `${format(row.periodStart, 'MMM d')} – ${format(row.periodEnd, 'MMM d, yyyy')}`;
  };

  const showCashColumns = periodType !== 'daily';

  const settleForRow = (row: PayoutPeriodRow) => {
    const parts = getPeriodSettlementComponents(row, {
      includeEstimate: Boolean(row.isEstimate && !row.isFinalized),
    });
    // Monthly: the saved weeks added up (PAY-07).
    return row.settlementFromWeeks ? { ...parts, settlement: row.settlementFromWeeks.settlement } : parts;
  };

  const handleExport = () => {
    if (periodData.length === 0) {
      toast.error('No payout data to export');
      return;
    }

    const periodColumnLabel =
      periodType === 'daily' ? 'Date' : periodType === 'monthly' ? 'Month' : 'Week';

    const csvData = periodData.map((row) => {
      const periodLabel =
        periodType === 'daily'
          ? format(row.periodStart, 'yyyy-MM-dd')
          : periodType === 'monthly'
            ? format(row.periodStart, 'MMMM yyyy')
            : `${format(row.periodStart, 'MMM d')} – ${format(row.periodEnd, 'MMM d, yyyy')}`;

      const settled = settleForRow(row);
      const est = row.isEstimate && !row.isFinalized;

      return {
        [periodColumnLabel]: periodLabel,
        Trips: row.tripCount,
        'Ledger Gross Revenue': row.grossRevenue.toFixed(2),
        Tier: row.tierName,
        'Driver Share %': row.driverSharePercent + '%',
        'Driver Share': row.driverShare.toFixed(2),
        'Fuel Deduction':
          row.isFinalized || est ? row.fuelDeduction.toFixed(2) : 'Pending',
        'Charged to Driver': (row.personalTollCharge ?? 0).toFixed(2),
        'Net Take-Home': row.isFinalized || est ? row.netPayout.toFixed(2) : 'Pending',
        Estimate: est ? 'Yes' : 'No',
        'Passenger Cash': (row.passengerCash ?? row.cashOwed).toFixed(2),
        'Bank Settled': (row.bankSettled ?? 0).toFixed(2),
        'Cash Returned': row.cashPaid.toFixed(2),
        'Cash Still Held':
          showCashColumns && (row.isFinalized || est)
            ? settled.adjCashBalance.toFixed(2)
            : periodType === 'daily'
              ? 'N/A'
              : 'Pending',
        'Amount Due':
          showCashColumns && (row.isFinalized || est)
            ? settled.settlement.toFixed(2)
            : periodType === 'daily'
              ? 'N/A'
              : 'Pending',
        Status: payoutStatusLabel(row.status),
      };
    });

    exportToCSV(csvData, `payout-history-${driverId}`);
    toast.success('Payout history exported');
  };

  const [selectedRow, setSelectedRow] = useState<PayoutPeriodRow | null>(null);

  const periodSeg = (
    <Seg
      ariaLabel="Group payouts by"
      value={periodType}
      onChange={handlePeriodChange}
      options={[
        { value: 'daily', label: 'Daily' },
        { value: 'weekly', label: 'Weekly' },
        { value: 'monthly', label: 'Monthly' },
      ]}
    />
  );

  if (!phone && !isReady && periodType === 'daily') {
    return (
      <section className="rff-card flex flex-col gap-5" aria-labelledby="rff-payout-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="rff-payout-title" className="rfd-h3">Payout history</h2>
          {periodSeg}
        </div>
        <StateBox kind="loading" rows={5} text="Loading payouts" />
      </section>
    );
  }

  const openBalanceSub =
    summaryTotals.openBalance < -0.005
      ? 'Driver owes fleet (open weeks)'
      : summaryTotals.openBalance > 0.005
        ? 'Fleet owes driver (open weeks)'
        : 'No open balance';

  const est = (row: PayoutPeriodRow) => Boolean(row.isEstimate && !row.isFinalized);
  const estTag = <span className="ml-1 text-[12px] font-normal rff-warn">est.</span>;
  const signed = (n: number) => `${n < -0.005 ? '−' : n > 0.005 ? '+' : ''}${money(Math.abs(n))}`;
  const dueTone = (n: number) => (n < -0.005 ? 'rff-bad' : n > 0.005 ? 'rff-info' : 'rff-good');

  const fuelCell = (row: PayoutPeriodRow) =>
    row.isFinalized || est(row) ? (
      <span className={row.fuelDeduction > 0.005 ? '' : 'text-[var(--rfd-muted)]'}>
        {row.fuelDeduction > 0.005 ? `−${money(row.fuelDeduction)}` : formatJMD(0, 2)}
        {est(row) && estTag}
      </span>
    ) : (
      <Dash />
    );
  const tollCell = (row: PayoutPeriodRow) => {
    const charged = Math.max(0, row.personalTollCharge ?? 0);
    return charged > 0.005 ? money(charged) : <Dash />;
  };
  const keepsCell = (row: PayoutPeriodRow) =>
    row.isFinalized || est(row) ? (
      <span className={`font-semibold ${row.netPayout >= 0 ? '' : 'rff-bad'}`}>
        {money(row.netPayout)}
        {est(row) && estTag}
      </span>
    ) : (
      <span className="rff-warn">Pending</span>
    );
  const heldCell = (row: PayoutPeriodRow) => {
    const held = settleForRow(row).adjCashBalance;
    return row.isFinalized || est(row) ? (
      <span className={held > 0.005 ? '' : 'text-[var(--rfd-muted)]'}>
        {money(held)}
        {est(row) && estTag}
      </span>
    ) : (
      <Dash />
    );
  };
  const dueCell = (row: PayoutPeriodRow) => {
    const due = settleForRow(row).settlement;
    return row.isFinalized || est(row) ? (
      <span className={`font-semibold ${dueTone(due)}`}>
        {signed(due)}
        {est(row) && estTag}
      </span>
    ) : (
      <span className="rff-warn">Pending</span>
    );
  };
  const statusChip = (row: PayoutPeriodRow) =>
    row.status === 'Finalized' ? (
      <span className="rfd-chip rfd-chip-dot rfd-chip-good">Closed</span>
    ) : row.status === 'Awaiting Cash' ? (
      <span className="rfd-chip rfd-chip-dot rfd-chip-info">Cash with driver</span>
    ) : (
      <span className="rfd-chip rfd-chip-dot rfd-chip-warn">Waiting for fuel</span>
    );
  const openRow = (row: PayoutPeriodRow) => setSelectedRow(row);
  const rowKeys = (row: PayoutPeriodRow) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openRow(row);
    }
  };

  const detail = (
    <PayoutPeriodDetail
      row={selectedRow}
      open={!!selectedRow}
      onOpenChange={(open) => {
        if (!open) setSelectedRow(null);
      }}
      showCash={showCashColumns}
    />
  );

  if (phone) {
    return (
      <div className="space-y-3">
        <PhoneStats
          label="Payouts"
          items={[
            { label: 'Fleet owes', value: money(summaryTotals.netTakeHome) },
            { label: 'Fuel', value: money(summaryTotals.fuelDeducted) },
            { label: 'Who owes whom', value: signed(summaryTotals.openBalance), tone: summaryTotals.openBalance < -0.005 ? 'bad' : summaryTotals.openBalance > 0.005 ? 'brand' : 'good' },
          ]}
        />
        <PhoneListOptions groupBy={periodType} onGroupBy={handlePeriodChange} groupLabel="Group payouts by" onExport={handleExport} exportLabel="Export payouts" />
        {!isReady && periodType === 'daily' ? (
          <div className="rff-card"><StateBox kind="loading" rows={5} text="Loading payouts" /></div>
        ) : periodData.length === 0 ? (
          <div className="rff-card"><StateBox kind="empty" text="No trip or expense data found for this driver." /></div>
        ) : (
          <PhoneMore rows={periodData} step={8}>{(rows) => (
            <PhoneRowList label="Payout history">
              {rows.map((row, idx) => (
                <PhoneRow
                  key={`${format(row.periodStart, 'yyyy-MM-dd')}-${idx}`}
                  label={`Open payout details for ${formatPeriodLabel(row)}`}
                  title={rowDates(formatPeriodLabel(row))}
                  sub={showCashColumns ? <>Fleet owes {keepsCell(row)}</> : <>Driver&apos;s share {money(row.driverShare)}</>}
                  value={showCashColumns ? dueCell(row) : keepsCell(row)}
                  chip={statusChip(row)}
                  onClick={() => openRow(row)}
                />
              ))}
            </PhoneRowList>
          )}</PhoneMore>
        )}
        {fuelDataLoading || draftLoading ? (
          <p className="rff-sub flex items-center gap-2 px-1">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--rfd-primary)]" aria-hidden="true" />
            {draftLoading ? 'Updating fuel estimates…' : 'Updating fuel…'}
          </p>
        ) : null}
        <PhoneRowList label="More about payouts">
          <PhoneSheetRow title="About these numbers" sub="What each one means" sheetTitle="About these numbers">
            <PhoneFacts
              items={[
                { label: 'Fleet owes', note: `What the driver keeps after fuel. ${summaryTotals.fuelLockedCount} of ${summaryTotals.totalPeriods} weeks with fuel confirmed.`, value: money(summaryTotals.netTakeHome) },
                summaryTotals.awaitingCashCount > 0 && { label: 'Weeks that still need cash', value: summaryTotals.awaitingCashCount },
                { label: 'Fuel', note: "Taken off the driver's share, in weeks with fuel confirmed.", value: money(summaryTotals.fuelDeducted) },
                { label: 'Who owes whom', note: openBalanceSub, value: signed(summaryTotals.openBalance), strong: true },
              ]}
            />
            <p className="mt-3 text-[14px] leading-5 text-[#64748b]">
              A payout is not cash returned. Marked est. where the week&apos;s fuel is still an estimate.
              {periodType === 'daily' ? ' Cash still held and Who owes whom are only worked out per week.' : ''}
            </p>
          </PhoneSheetRow>
        </PhoneRowList>
        {detail}
      </div>
    );
  }

  const cols = (
    <colgroup>
      <col style={{ width: 180 }} />
      <col />
      <col />
      <col />
      <col />
      {showCashColumns && <col />}
      {showCashColumns && <col />}
      <col style={{ width: 160 }} />
    </colgroup>
  );

  return (
    <div className="space-y-6">
      {(fuelDataLoading || draftLoading) && (
        <p className="rff-sub inline-flex items-center gap-2 px-1">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--rfd-primary)]" aria-hidden="true" />
          {draftLoading ? 'Updating fuel estimates…' : 'Updating fuel…'}
        </p>
      )}

      <div className="rff-phone-stack grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-6">
        <StatCard
          label="Fleet owes"
          value={money(summaryTotals.netTakeHome)}
          sentence={
            summaryTotals.fuelLockedCount > 0
              ? `What the driver keeps after fuel. ${summaryTotals.fuelLockedCount} of ${summaryTotals.totalPeriods} weeks with fuel confirmed${
                  summaryTotals.awaitingCashCount > 0 ? ` (${summaryTotals.awaitingCashCount} still need cash)` : ''
                }.`
              : 'What the driver keeps after fuel. No weeks with fuel confirmed yet.'
          }
        />
        <StatCard
          label="Fuel"
          value={money(summaryTotals.fuelDeducted)}
          sentence="Fuel taken off the driver's share, in weeks with fuel confirmed."
        />
        <StatCard
          label="Who owes whom"
          tone={summaryTotals.openBalance < -0.005 ? 'bad' : summaryTotals.openBalance > 0.005 ? 'info' : 'good'}
          value={signed(summaryTotals.openBalance)}
          sentence={openBalanceSub}
        />
      </div>

      <section className="rff-card flex flex-col gap-5" aria-labelledby="rff-payout-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="rff-payout-title" className="rfd-h3">Payout history</h2>
            <p className="rff-sub mt-1">What the driver keeps after fuel, then what&apos;s left after the cash they still have.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {periodSeg}
            <button type="button" className="rfd-btn rfd-btn-secondary rfd-btn-sm" onClick={handleExport}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Export CSV
            </button>
          </div>
        </div>
        {periodType === 'daily' && (
          <p className="rff-sub">Cash still held and Who owes whom are only worked out per week, so they show — here.</p>
        )}

        {periodData.length > 0 ? (
          <>
            {/* Desktop and tablet: header + rows line up inside one sideways scroll box. */}
            <div className="rff-tablebox hidden overflow-x-auto md:block">
              <div className={showCashColumns ? 'min-w-[1080px]' : 'min-w-[860px]'}>
                <div style={headerGutterStyle(periodData.length)}>
                  <table className="rff-table table-fixed">
                    {cols}
                    <thead>
                      <tr>
                        <th>
                          <HeaderTip label={periodType === 'daily' ? 'Day' : periodType === 'monthly' ? 'Month' : 'Week'} tip="Pay period. Weekly is Monday–Sunday." />
                        </th>
                        <th className="rff-r">
                          <HeaderTip label="Driver's share" tip="The driver's part of the fares, before fuel." align="right" />
                        </th>
                        <th className="rff-r">
                          <HeaderTip
                            label="Fuel"
                            tip="The driver's part of the fuel bill, taken off their share. An estimate until the week's fuel is confirmed."
                            align="right"
                          />
                        </th>
                        <th className="rff-r">
                          <HeaderTip
                            label="Tolls charged to driver"
                            tip="Personal tag tolls billed to the driver. Added to the cash they owe, so they pay once."
                            align="right"
                          />
                        </th>
                        <th className="rff-r">
                          <HeaderTip label="Fleet owes" tip="What the driver keeps: driver's share minus fuel." align="right" />
                        </th>
                        {showCashColumns && (
                          <th className="rff-r">
                            <HeaderTip
                              label="Cash still held"
                              tip="Passenger cash + tolls charged − cash returned − company fuel share − toll plaza cash."
                              align="right"
                            />
                          </th>
                        )}
                        {showCashColumns && (
                          <th className="rff-r">
                            <HeaderTip
                              label="Who owes whom"
                              tip="Fleet owes minus cash still held. Plus: the fleet owes the driver. Minus: the driver owes the fleet."
                              align="right"
                            />
                          </th>
                        )}
                        <th>
                          <HeaderTip
                            label="Status"
                            tip="Waiting for fuel: the week's fuel isn't confirmed. Cash with driver: fuel is confirmed but the driver still has cash. Closed: all done."
                          />
                        </th>
                      </tr>
                    </thead>
                  </table>
                </div>
                <ContentVisibilityList
                  className="rff-rows"
                  items={periodData}
                  maxHeightPx={480}
                  overflowX="hidden"
                  estimateRowPx={56}
                  getKey={(row, idx) => `payout-${format(row.periodStart, 'yyyy-MM-dd')}-${idx}`}
                  renderRow={(row) => (
                    <table className="rff-table table-fixed">
                      {cols}
                      <tbody>
                        <tr
                          role="button"
                          tabIndex={0}
                          aria-label={`Open payout details for ${formatPeriodLabel(row)}`}
                          className={`rff-click ${row.status === 'Pending' ? 'bg-amber-50/40' : ''}`}
                          onClick={() => openRow(row)}
                          onKeyDown={rowKeys(row)}
                        >
                          <td className="whitespace-nowrap font-medium">{formatPeriodLabel(row)}</td>
                          <td className="rff-r">{money(row.driverShare)}</td>
                          <td className="rff-r">{fuelCell(row)}</td>
                          <td className="rff-r">{tollCell(row)}</td>
                          <td className="rff-r">{keepsCell(row)}</td>
                          {showCashColumns && <td className="rff-r">{heldCell(row)}</td>}
                          {showCashColumns && <td className="rff-r">{dueCell(row)}</td>}
                          <td>{statusChip(row)}</td>
                        </tr>
                      </tbody>
                    </table>
                  )}
                />
              </div>
            </div>


            <p className="rff-sub inline-flex items-start gap-2">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              A payout is not cash returned. Marked est. where the week&apos;s fuel is still an estimate.
            </p>
          </>
        ) : (
          <StateBox kind="empty" text="No trip or expense data found for this driver." />
        )}
      </section>

      {detail}
    </div>
  );
}
