import { formatJMD } from '../../utils/formatJMD';
import React, { useMemo, useState } from 'react';
import { Download, Target } from "lucide-react";
import { TierConfig, QuotaConfig, Trip, FinancialTransaction } from "../../types/data";
import { format } from "date-fns";
import { exportToCSV } from "../../utils/csvHelpers";
import { toast } from "sonner";
import { useDriverEarningsHistory } from "../../hooks/useDriverEarningsHistory";
import { lastNStatementWeeks } from "../../contexts/LedgerPeriodContext";
import { ledgerFetchErrorCopy } from "../../utils/ledgerRangeError";
import { Dash, Seg, StateBox } from "./look/F";
import { PhoneMore } from '../phone/PhoneMore';
import { usePhoneFrame } from '../phone/PhoneFrame';
import { PhoneFacts, PhoneRowList, PhoneSheetRow } from './look/PhoneRows';
import { PhoneListOptions } from './look/PhoneMoney';
import { wentOut } from '../../utils/saveFile';

interface DriverEarningsHistoryProps {
  driverId: string;
  /** @deprecated Quota comes from ledger rows (policy resolve). Kept for call-site compat. */
  quotaConfig?: QuotaConfig;
  /** When set, API week range matches Expenses/Settlement (trips + transactions), not only ledger_event dates. */
  trips?: Trip[];
  transactions?: FinancialTransaction[];
  /** Prefer Financials period (enterprise: no full-lifetime auto-load). */
  rangeFrom?: Date | string | null;
  rangeTo?: Date | string | null;
  /** Phone: the settlement week choice, shown with the list's options. */
  weekPick?: React.ReactNode;
}

export type PeriodType = 'daily' | 'weekly' | 'monthly';

interface PeriodRow {
  periodStart: Date;
  periodEnd: Date;
  grossRevenue: number;
  /** Matches Driver Detail Period Earnings / PA (driver-overview period.earnings). */
  periodEarnings: number;
  driverShare: number;
  fleetShare: number;
  expenses: number;
  tier: TierConfig;
  netEarnings: number;
  payouts: number;
  tripCount: number;
  transactionCount: number;
  quotaTarget: number | null;
  quotaPercent: number | null;
  policyId?: string;
  versionId?: string;
  policyName?: string;
  policySource?: string;
}

function toYmd(v: Date | string | null | undefined): string | null {
  if (!v) return null;
  if (typeof v === 'string') return v.slice(0, 10);
  return format(v, 'yyyy-MM-dd');
}

function convertRows(rows: any[]): PeriodRow[] {
  return rows.map((row: any) => ({
    periodStart: new Date(row.periodStart + 'T00:00:00'),
    periodEnd: new Date(row.periodEnd + 'T23:59:59'),
    grossRevenue: row.grossRevenue,
    periodEarnings:
      row.periodEarnings != null && Number.isFinite(Number(row.periodEarnings))
        ? Number(row.periodEarnings)
        : Number(row.grossRevenue) || 0,
    driverShare: row.driverShare,
    fleetShare: row.fleetShare,
    expenses: row.expenses,
    tier: {
      id: row.tier.id,
      name: row.tier.name,
      minEarnings: 0,
      maxEarnings: null,
      sharePercentage: row.tier.sharePercentage,
      color: row.tier.color,
    } as TierConfig,
    netEarnings: row.netEarnings,
    payouts: row.payouts,
    tripCount: row.tripCount,
    transactionCount: row.transactionCount,
    quotaTarget: row.quotaTarget ?? null,
    quotaPercent: row.quotaPercent ?? null,
    policyId: row.policyId,
    versionId: row.versionId,
    policyName: row.policyName,
    policySource: row.policySource,
  }));
}

export function DriverEarningsHistory({
  driverId,
  trips: _trips,
  transactions: _transactions,
  rangeFrom,
  rangeTo,
  weekPick,
}: DriverEarningsHistoryProps) {
  void _trips;
  const phone = usePhoneFrame() !== null;
  void _transactions;
  const [periodType, setPeriodType] = useState<PeriodType>('weekly');
  const [selectedRowIdx, setSelectedRowIdx] = useState<number | null>(null);

  /**
   * Financials period only (owned by Financials date control — not Overview header).
   * When unset, default last 4 statement weeks (never full lifetime).
   */
  const financialRangeKey = useMemo(() => {
    const rFrom = toYmd(rangeFrom);
    const rTo = toYmd(rangeTo);
    return rFrom && rTo ? `${rFrom}|${rTo}` : "";
  }, [rangeFrom, rangeTo]);

  const defaultFourWeekKey = useMemo(() => {
    const r = lastNStatementWeeks(4);
    return `${r.startDate}|${r.endDate}`;
  }, []);

  const rangeKey = financialRangeKey || defaultFourWeekKey;
  const startDate = rangeKey.split("|")[0];
  const endDate = rangeKey.split("|")[1];

  const {
    rows: rqRows,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    loading: rqLoading,
    error: rqError,
    errorDetail: rqErrorDetail,
    success: rqSuccess,
    refetch: rqRefetch,
  } = useDriverEarningsHistory({
    driverId,
    periodType,
    startDate,
    endDate,
  });

  const activePeriodData = useMemo(() => convertRows(rqRows), [rqRows]);

  const dataSource: 'loading' | 'ledger' | 'error' =
    rqLoading && activePeriodData.length === 0
      ? 'loading'
      : rqError
        ? 'error'
        : 'ledger';

  const handleShowMore = () => {
    if (!hasNextPage || isFetchingNextPage) return;
    void fetchNextPage().then((result) => {
      if (result.isError) {
        toast.error("Couldn't load more earnings history.");
      }
    });
  };

  const handlePeriodChange = (pt: PeriodType) => {
    setPeriodType(pt);
    setSelectedRowIdx(null);
  };

  const quotaEnabled = useMemo(
    () => activePeriodData.some((r) => r.quotaTarget !== null && r.quotaTarget !== undefined),
    [activePeriodData],
  );

  const filteredPeriodData = activePeriodData;
  /** Weekly rows carry the same number in both columns; only show fare gross when it adds something. */
  const showFareGross = filteredPeriodData.some((r) => Math.abs((r.grossRevenue || 0) - (r.periodEarnings || 0)) > 0.005);

  const formatPeriodLabel = (row: PeriodRow): string => {
    if (periodType === 'daily') {
      return format(row.periodStart, 'EEE, dd/MM/yyyy');
    }
    if (periodType === 'monthly') {
      return format(row.periodStart, 'MMMM yyyy');
    }
    return `${format(row.periodStart, 'MMM d')} – ${format(row.periodEnd, 'MMM d, yyyy')}`;
  };

  const periodColumnLabel = periodType === 'daily' ? 'Day' : periodType === 'monthly' ? 'Month' : 'Week';
  const periodLabel = periodType === 'daily' ? 'day' : periodType === 'weekly' ? 'week' : 'month';

  const latestRow = activePeriodData.length > 0 ? activePeriodData[0] : null;
  const displayRow = (selectedRowIdx !== null && activePeriodData[selectedRowIdx])
    ? activePeriodData[selectedRowIdx]
    : latestRow;
  const isViewingSelected = selectedRowIdx !== null && activePeriodData[selectedRowIdx] !== undefined;

  const handleExport = () => {
    const data = filteredPeriodData.map(row => {
      const base: Record<string, string | number> = {
        [periodColumnLabel]: periodType === 'weekly'
          ? `${format(row.periodStart, 'dd/MM/yyyy')} to ${format(row.periodEnd, 'dd/MM/yyyy')}`
          : periodType === 'daily'
            ? format(row.periodStart, 'dd/MM/yyyy')
            : format(row.periodStart, 'MMMM yyyy'),
        'Trip Count': row.tripCount,
        'Period Earnings': row.periodEarnings.toFixed(2),
        'Ledger Gross Revenue': row.grossRevenue.toFixed(2),
        'Tier Name': row.tier.name,
        'Tier Share %': row.tier.sharePercentage + '%',
        'Driver Share': row.driverShare.toFixed(2),
        'Fleet Share': row.fleetShare.toFixed(2),
        'Ledger Bank/Cash Payouts': row.payouts.toFixed(2),
        'Earnings Policy': row.policyName || (row.policySource === 'legacy' ? 'Legacy prefs' : '-'),
      };

      if (quotaEnabled) {
        base['Quota Target'] = row.quotaTarget !== null ? row.quotaTarget.toFixed(2) : '-';
        base['Quota %'] = row.quotaPercent !== null ? row.quotaPercent.toFixed(1) + '%' : '-';
      }

      return base;
    });

    void exportToCSV(data, `driver_earnings_history_${periodType}_${driverId}`).then((out) => wentOut(out) && toast.success("History Exported"));
  };

  const toggleRow = (idx: number) => setSelectedRowIdx(selectedRowIdx === idx ? null : idx);
  const rowKeyDown = (idx: number) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleRow(idx);
    }
  };
  const tierChip = (row: PeriodRow) => (
    <span
      className="rfd-chip rfd-chip-dot rfd-chip-info"
      style={row.tier.color ? { color: row.tier.color, background: `${row.tier.color}1a` } : undefined}
    >
      {row.tier.name}
    </span>
  );
  const policyLabel = (row: PeriodRow) =>
    row.policyName || (row.policySource === 'legacy' ? 'Legacy prefs' : '');

  let body: React.ReactNode;
  if (dataSource === 'loading') {
    body = <StateBox kind="loading" rows={6} text="Loading earnings history" />;
  } else if (dataSource === 'error') {
    body = (
      <StateBox
        kind="failed"
        text={ledgerFetchErrorCopy(rqErrorDetail, 'Could not load earnings history')}
        onRetry={() => void rqRefetch()}
      />
    );
  } else if (rqSuccess && activePeriodData.length === 0) {
    body = (
      <StateBox
        kind="empty"
        text="No earnings history for this range"
        sub="History shows the settlement week picked above. Choose another week to see more."
      />
    );
  } else {
    body = (
      <>
        {/* Desktop and tablet: one table. */}
        <div className={`rff-tablebox hidden overflow-x-auto md:block ${filteredPeriodData.length > 6 ? 'max-h-[400px] overflow-y-auto' : ''}`}>
          <table className="rff-table min-w-[860px]">
            <thead>
              <tr>
                <th>{periodColumnLabel}</th>
                <th className="rff-r">Trips</th>
                <th className="rff-r">Earnings</th>
                {showFareGross && <th className="rff-r">Fare</th>}
                <th className="rff-r">Driver&apos;s share</th>
                <th className="rff-r">Fleet&apos;s share</th>
                <th>Tier</th>
                <th className="rff-r">Paid out</th>
                {quotaEnabled && <th className="rff-r">Target %</th>}
              </tr>
            </thead>
            <tbody>
              {filteredPeriodData.map((row, idx) => {
                const sel = selectedRowIdx === idx;
                return (
                  <tr
                    key={`${row.periodStart.getTime()}-${idx}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`Earnings period ${formatPeriodLabel(row)}, ${row.tripCount} trips`}
                    aria-expanded={sel}
                    onClick={() => toggleRow(idx)}
                    onKeyDown={rowKeyDown(idx)}
                    className={`rff-click ${sel ? 'rff-sel' : ''}`}
                  >
                    <td className={`whitespace-nowrap ${sel ? 'font-semibold text-[var(--rfd-primary)]' : 'font-medium'}`}>
                      {formatPeriodLabel(row)}
                    </td>
                    <td className="rff-r">{row.tripCount > 0 ? row.tripCount : <Dash />}</td>
                    <td className="rff-r font-semibold">{formatJMD(row.periodEarnings, 2)}</td>
                    {showFareGross && <td className="rff-r">{formatJMD(row.grossRevenue, 2)}</td>}
                    <td className="rff-r whitespace-nowrap">
                      {formatJMD(row.driverShare, 2)}
                      <span className="ml-1.5 text-[12px] text-[var(--rfd-muted)]">{row.tier.sharePercentage}%</span>
                    </td>
                    <td className="rff-r">{row.fleetShare > 0.005 ? formatJMD(row.fleetShare, 2) : <Dash />}</td>
                    <td>
                      <div className="flex flex-col items-start gap-0.5">
                        {tierChip(row)}
                        {policyLabel(row) && (
                          <span className="max-w-[140px] truncate text-[12px] text-[var(--rfd-muted)]" title={policyLabel(row)}>
                            {policyLabel(row)}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="rff-r">{row.payouts > 0 ? formatJMD(row.payouts, 2) : <Dash />}</td>
                    {quotaEnabled && (
                      <td className={`rff-r font-semibold ${row.quotaPercent !== null ? quotaTone(row.quotaPercent) : ''}`}>
                        {row.quotaPercent !== null ? `${row.quotaPercent.toFixed(0)}%` : <Dash />}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>


        {quotaEnabled && displayRow && displayRow.quotaTarget !== null && (
          <div className={`rounded-2xl p-4 ${isViewingSelected ? 'bg-[#eef0ff]' : 'bg-[var(--rfd-panel)]'}`}>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-[14px] font-semibold text-[var(--rfd-ink)]">
                <Target className="h-4 w-4 text-[var(--rfd-primary)]" aria-hidden="true" />
                {isViewingSelected ? formatPeriodLabel(displayRow) : `This ${periodLabel}`}: {formatJMD(displayRow.periodEarnings, 2)}
                {' of '}
                {formatJMD(displayRow.quotaTarget, 2)} target
              </span>
              <span className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--rfd-muted)]">
                {isViewingSelected && (
                  <button
                    type="button"
                    onClick={() => setSelectedRowIdx(null)}
                    className="rfd-btn rfd-btn-secondary rfd-btn-sm"
                  >
                    Back to this {periodLabel}
                  </button>
                )}
                {tierChip(displayRow)}
                <span>{displayRow.tier.sharePercentage}% share</span>
                {policyLabel(displayRow) && <span>{policyLabel(displayRow)}</span>}
                {displayRow.tripCount > 0 && (
                  <span>{displayRow.tripCount} trip{displayRow.tripCount !== 1 ? 's' : ''}</span>
                )}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <div className="rff-bar flex-1" data-tone={(displayRow.quotaPercent ?? 0) >= 100 ? 'good' : undefined}>
                <span style={{ width: `${Math.min(100, displayRow.quotaPercent ?? 0)}%` }} />
              </div>
              {displayRow.quotaPercent !== null && (
                <span className={`w-12 text-right text-[14px] font-semibold ${quotaTone(displayRow.quotaPercent)}`}>
                  {displayRow.quotaPercent.toFixed(0)}%
                </span>
              )}
            </div>
          </div>
        )}
      </>
    );
  }

  if (phone) {
    return (
      <section aria-label="Earnings history" className="space-y-3">
        <PhoneListOptions
          groupBy={periodType}
          onGroupBy={handlePeriodChange}
          groupLabel="Group earnings by"
          onExport={handleExport}
          exportLabel="Export history"
          exportOff={filteredPeriodData.length === 0}
          week={weekPick}
        />
        {dataSource !== 'ledger' || filteredPeriodData.length === 0 ? (
          <div className="rff-card">{body}</div>
        ) : (
          <PhoneMore rows={filteredPeriodData} step={8}>{(rows) => (
            <PhoneRowList label="Earnings history">
              {rows.map((row) => (
                <PhoneSheetRow
                  key={row.periodStart.getTime()}
                  label={`Earnings period ${formatPeriodLabel(row)}, ${row.tripCount} trips`}
                  title={formatPeriodLabel(row)}
                  sub={[
                    row.tripCount > 0 ? `${row.tripCount} trip${row.tripCount !== 1 ? 's' : ''}` : null,
                    row.tier.name,
                    row.quotaPercent !== null ? `${row.quotaPercent.toFixed(0)}% of target` : null,
                  ].filter(Boolean).join(' · ')}
                  value={formatJMD(row.periodEarnings, 2)}
                  sheetTitle={formatPeriodLabel(row)}
                >
                  <PhoneFacts
                    items={[
                      { label: 'Earnings', value: formatJMD(row.periodEarnings, 2), strong: true },
                      showFareGross && { label: 'Fare', value: formatJMD(row.grossRevenue, 2) },
                      { label: `Driver's share (${row.tier.sharePercentage}%)`, value: formatJMD(row.driverShare, 2) },
                      { label: "Fleet's share", value: row.fleetShare > 0.005 ? formatJMD(row.fleetShare, 2) : '—' },
                      { label: 'Paid out', value: row.payouts > 0 ? formatJMD(row.payouts, 2) : '—' },
                      { label: 'Trips', value: row.tripCount > 0 ? row.tripCount : '—' },
                      { label: 'Tier', value: tierChip(row), note: policyLabel(row) || undefined },
                      row.quotaTarget !== null && {
                        label: 'Target',
                        note: row.quotaPercent !== null ? `${row.quotaPercent.toFixed(0)}% reached` : undefined,
                        value: formatJMD(row.quotaTarget, 2),
                      },
                    ]}
                  />
                </PhoneSheetRow>
              ))}
            </PhoneRowList>
          )}</PhoneMore>
        )}
        {hasNextPage ? (
          <button type="button" className="rfd-btn rfd-btn-secondary w-full" onClick={handleShowMore} disabled={isFetchingNextPage}>
            {isFetchingNextPage ? 'Loading more…' : 'Show more history'}
          </button>
        ) : null}
      </section>
    );
  }

  return (
    <section className="rff-card flex flex-col gap-5" aria-labelledby="rff-earn-history">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="rff-earn-history" className="rfd-h3">Earnings history</h2>
          {isFetchingNextPage && <span className="rfd-chip rfd-chip-neutral">Loading…</span>}
        </div>
        <button
          type="button"
          className="rfd-btn rfd-btn-secondary rfd-btn-sm"
          onClick={handleExport}
          disabled={filteredPeriodData.length === 0}
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Export history
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Seg
            ariaLabel="Group earnings by"
            value={periodType}
            onChange={handlePeriodChange}
            options={[
              { value: 'daily', label: 'Daily' },
              { value: 'weekly', label: 'Weekly' },
              { value: 'monthly', label: 'Monthly' },
            ]}
          />
          {dataSource === 'ledger' && filteredPeriodData.length > 0 && (
            <span className="rff-sub">
              {filteredPeriodData.length} {periodLabel}{filteredPeriodData.length !== 1 ? 's' : ''} with activity
            </span>
          )}
        </div>
        {hasNextPage && (
          <button
            type="button"
            className="rfd-btn rfd-btn-secondary rfd-btn-sm"
            onClick={handleShowMore}
            disabled={isFetchingNextPage}
          >
            {isFetchingNextPage ? 'Loading more…' : 'Show more history'}
          </button>
        )}
      </div>

      {body}
    </section>
  );
}

function quotaTone(percent: number): string {
  if (percent >= 100) return 'rff-good';
  if (percent >= 70) return 'rff-warn';
  return 'rff-bad';
}
