// Settlement Summary View — uses shared payout pipeline (useDriverPayoutPeriodRows).
import { formatJMD } from '../../utils/formatJMD';
import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "../ui/tooltip";
import { Loader2, Download, Info } from "lucide-react";
import { toast } from "sonner";
import { Trip, FinancialTransaction, DriverMetrics } from '../../types/data';
import { exportToCSV } from '../../utils/csvHelpers';
import { format } from 'date-fns';
import { SettlementPeriodDetail } from './SettlementPeriodDetail';
import { useDriverPayoutPeriodRows } from '../../hooks/useDriverPayoutPeriodRows';
import type { DriverFinancialBundle, DriverLike } from '../../hooks/useDriverFinancialBundle';
import type { PayoutPeriodRow } from '../../types/driverPayoutPeriod';
import { getPeriodSettlementComponents } from '../../utils/driverSettlementMath';
import { api } from '../../services/api';
import {
  resolveBankSettledDisplay,
  type BankSettledDisplay,
} from '../../utils/fleetBankReceive';
import { useAuth } from '../auth/AuthContext';
import { STATUS_SETTLED_EPS } from '@roam/finance-core';
import { ContentVisibilityList, headerGutterStyle } from './ContentVisibilityList';
import { Dash, StatCard, StateBox } from './look/F';
import { PhoneMore } from '../phone/PhoneMore';
import { usePhoneFrame } from '../phone/PhoneFrame';
import { PhoneStats } from '../phone/PhoneStats';
import { rowDates, PhoneFacts, PhoneRow, PhoneRowList, PhoneSheetRow } from './look/PhoneRows';
import { PhoneListOptions } from './look/PhoneMoney';

export type SettlementStatus =
  | 'Settled'
  | 'Company Owes'
  | 'Driver Owes'
  | 'Awaiting Tolls'
  | 'Pending'
  | 'No Activity';

export interface SettlementRow {
  periodStart: Date;
  periodEnd: Date;
  grossRevenue: number;
  driverShare: number;
  tollExpenses: number;
  fuelDeduction: number;
  /** Payout-path deductions only (Driver Share − Net Payout). Not Charged-to-Driver. */
  expenseDeductions: number;
  /** Personal toll charges settled on the cash side (informational). */
  chargedToDriver: number;
  totalDeductions: number;
  netPayout: number;
  isFinalized: boolean;
  tripCount: number;
  /** Step 1 — passenger cash risk for the week (PERIOD Uber + InDrive + float/personal). */
  passengerCash: number;
  /** Step 2 — cash handed back to fleet (excludes fuel/toll credits already in cashPaid). */
  cashHandbacks: number;
  /** Step 3a — fuel credits reducing cash still held. */
  fuelCreditsApplied: number;
  /** Step 3b — cash-toll wash credits. */
  cashTollCredits: number;
  cashPaid: number;
  /** Step 4 — cash still in hand after handbacks + credits (before Net Payout). */
  cashStillHeld: number;
  bankSettled: number;
  cashStatus: string;
  settlement: number;
  settlementStatus: SettlementStatus;
  /** Fleet overpay flag — badge only; does not replace directional status. */
  showOverpaidBadge?: boolean;
  /** Parts of the total shown as their own lines (PAY-05). */
  tipsPaid: number;
  cashWrittenOff: number;
  carriedIn: number;
  corrections: number;
  alreadyPaid: number;
  /** Monthly view: the total is the saved weeks added up, not the lines above (PAY-07). */
  fromWeeks?: { weeks: number; openWeeks: number };
  /** Balance carried to a later week at close. */
  carried?: boolean;
};

export function payoutToSettlementRow(row: PayoutPeriodRow): SettlementRow {
  const parts = getPeriodSettlementComponents(row);
  const { adjCashBalance, overpaidAmount } = parts;
  // Monthly view: who owes whom = the saved weeks added up (PAY-07).
  const settlement = row.settlementFromWeeks ? row.settlementFromWeeks.settlement : parts.settlement;
  const hasActivity =
    row.tripCount > 0 ||
    row.cashOwed > 0.01 ||
    row.cashPaid > 0.01 ||
    row.driverShare > 0.01 ||
    row.tollExpenses > 0.01 ||
    row.fuelDeduction > 0.01 ||
    Math.abs(row.cashBalance) > 0.01 ||
    Math.abs(adjCashBalance) > 0.01;

  let settlementStatus: SettlementStatus;
  if (!hasActivity) settlementStatus = 'No Activity';
  else if (row.status === 'Awaiting Tolls') settlementStatus = 'Awaiting Tolls';
  else if (!row.isFinalized) settlementStatus = 'Pending';
  else if (Math.abs(settlement) < STATUS_SETTLED_EPS) settlementStatus = 'Settled';
  else if (settlement > 0) settlementStatus = 'Company Owes';
  else settlementStatus = 'Driver Owes';
  // overpaidAmount is a badge flag — do not replace directional status
  const showOverpaidBadge = overpaidAmount > 0.005;

  let cashStatus = 'No Activity';
  if (Math.abs(adjCashBalance) > 0.01 || row.cashPaid > 0.01) {
    cashStatus = Math.abs(adjCashBalance) < 0.01 ? 'Settled' : 'Outstanding';
  }

  const br = row.cashPaidBreakdown;
  const washInPaid = br?.tollCredits ?? 0;
  const cashTollCredits = Math.max(0, row.cashTollWash ?? washInPaid);
  // Cash Returned column = Settlement Week–tagged cash only — fuel/toll credits stay their own lines.
  const cashHandbacks = Math.max(0, row.cashPaid - washInPaid);
  // Driver-paid fuel only (same input as the saved settlement, PAY-01).
  const fuelCreditsApplied = Math.max(0, row.fuelCredits || 0);

  // Deductions column must match Share − Net Payout (not Charged-to-Driver on cash side).
  const payoutDeductions = row.isFinalized
    ? Math.round((row.driverShare - row.netPayout) * 100) / 100
    : row.fuelDeduction;
  // Prefer Toll Charge rows (Expenses / Toll Recon Charge Driver). disposition.personal
  // is plaza classification and must not overwrite the billed amount.
  const chargedToDriver = Math.max(
    0,
    Math.round((row.personalTollCharge ?? 0) * 100) / 100,
  );

  return {
    periodStart: row.periodStart,
    periodEnd: row.periodEnd,
    grossRevenue: row.grossRevenue,
    driverShare: row.driverShare,
    tollExpenses: row.tollExpenses,
    fuelDeduction: row.fuelDeduction,
    expenseDeductions: payoutDeductions,
    chargedToDriver,
    totalDeductions: row.totalDeductions,
    netPayout: row.netPayout,
    isFinalized: row.isFinalized,
    tripCount: row.tripCount,
    passengerCash: row.passengerCash != null && row.passengerCash > 0.005 ? row.passengerCash : row.cashOwed,
    cashHandbacks,
    fuelCreditsApplied,
    cashTollCredits,
    cashPaid: row.cashPaid,
    cashStillHeld: adjCashBalance,
    bankSettled: row.bankSettled ?? 0,
    cashStatus,
    settlement,
    settlementStatus,
    showOverpaidBadge,
    tipsPaid: Math.max(0, row.tipsPaidToDriver || 0),
    cashWrittenOff: row.cashWrittenOff || 0,
    carriedIn: Math.max(0, row.openingCashCustody || 0),
    corrections: row.postedAdjustments || 0,
    alreadyPaid: row.settlementPaid || 0,
    carried: Boolean(row.custodyTransferredTo),
    fromWeeks: row.settlementFromWeeks
      ? { weeks: row.settlementFromWeeks.weeks, openWeeks: row.settlementFromWeeks.openWeeks }
      : undefined,
  };
}

interface SettlementSummaryViewProps {
  driverId: string;
  trips: Trip[];
  transactions: FinancialTransaction[];
  csvMetrics: DriverMetrics[];
  driver?: DriverLike | null;
  financialBundle?: DriverFinancialBundle;
  /** Shared weekly pipeline from DriverDetail — avoids a second compute. */
  weeklyPeriodData?: PayoutPeriodRow[];
  weeklyCashWeeks?: import('../../utils/cashSettlementCalc').CashWeekData[];
}

export function SettlementSummaryView({
  driverId,
  trips = [],
  transactions = [],
  csvMetrics = [],
  driver = null,
  financialBundle,
  weeklyPeriodData,
  weeklyCashWeeks,
}: SettlementSummaryViewProps) {
  const phone = usePhoneFrame() !== null;
  const { organizationId } = useAuth();
  const {
    periodData,
    isReady: ledgerReady,
    fuelDataLoading,
    financialBundle: payoutBundle,
  } = useDriverPayoutPeriodRows({
    driverId,
    driver,
    trips,
    transactions,
    csvMetrics,
    periodType: 'weekly',
    financialBundle,
    sharedWeekly: weeklyPeriodData
      ? { periodData: weeklyPeriodData, cashWeeks: weeklyCashWeeks }
      : undefined,
  });

  // Org-week confirms from Fleet Financials — display-only for Bank Settled.
  const confirmsQuery = useQuery({
    queryKey: ['fleet-bank-confirms'],
    queryFn: () => api.getFleetBankConfirms(),
  });

  const isReady = ledgerReady;
  const resolvedBundle = financialBundle ?? payoutBundle;
  const bankDriverIds = useMemo(() => {
    const ids = resolvedBundle?.expandedIds?.length
      ? resolvedBundle.expandedIds
      : [driverId];
    return ids;
  }, [resolvedBundle?.expandedIds, driverId]);

  const settlementRows: SettlementRow[] = useMemo(() => {
    if (!isReady) return [];
    const rows = periodData.map(payoutToSettlementRow);
    const firstActive = rows.findIndex((r) => r.settlementStatus !== 'No Activity');
    const lastActive =
      rows.length - 1 - [...rows].reverse().findIndex((r) => r.settlementStatus !== 'No Activity');
    return firstActive >= 0 ? rows.slice(firstActive, lastActive + 1) : [];
  }, [isReady, periodData]);

  const bankSettledForRow = (row: SettlementRow): BankSettledDisplay =>
    resolveBankSettledDisplay({
      driverId,
      driverIds: bankDriverIds,
      weekStartYmd: format(row.periodStart, 'yyyy-MM-dd'),
      ledgerBankSettled: row.bankSettled,
      organizationId,
      confirms: confirmsQuery.data?.data,
    });

  // Note: trueSettlement is a deliberately different aggregate from
  // Σ row.settlement below — it nets payout from finalized weeks only against
  // gross cash balance from ALL weeks (including unfinalized ones, since
  // outstanding cash matters regardless of finalization), and does not net
  // fuel credits. It is not expected to equal summing the per-row Settlement
  // column. Shared period SSOT is useDriverPayoutPeriodRows (parent-provided
  // weeklyPeriodData preferred; otherwise rebuilds from ledger/periods).
  const summaryTotals = useMemo(() => {
    // A week carried to a later week is counted there, not twice (PAY-04).
    const counted = settlementRows.filter((r) => !r.carried);
    const finalized = counted.filter(r => r.isFinalized);
    return {
      totalNetPayout: finalized.reduce((s, r) => s + r.netPayout, 0),
      totalCashOutstanding: counted.reduce((s, r) => s + Math.max(0, r.cashStillHeld), 0),
      // Sum of the same Settlement column (not a competing formula).
      trueSettlement: finalized.reduce((s, r) => s + r.settlement, 0),
      finalizedCount: finalized.length,
      totalWeeks: settlementRows.length,
      cashActiveWeeks: settlementRows.filter(r => r.cashStillHeld > 0.01 || r.cashPaid > 0.01).length,
    };
  }, [settlementRows]);

  // ── Currency formatter helper ──
  const fmtCurrency = (n: number) => formatJMD(Math.abs(n), 2);
  // Keeps the minus: a week where fuel is more than the share is not "fleet owes" (PAY-05).
  const fmtSigned = (n: number) => (n < -0.005 ? `−${fmtCurrency(n)}` : fmtCurrency(n));

  // P-8: virtualized via ContentVisibilityList

  // ── Period label formatter (matches Payout tab style) ──
  const formatPeriod = (row: SettlementRow) => {
    const s = row.periodStart;
    const e = row.periodEnd;
    // Same year → "MMM d – MMM d, yyyy"
    return `${format(s, 'MMM d')} – ${format(e, 'MMM d, yyyy')}`;
  };

  // ── Status badge renderer ──
  const renderStatusBadge = (status: SettlementStatus) => {
    switch (status) {
      case 'Settled':
        return <span className="rfd-chip rfd-chip-dot rfd-chip-good">Settled</span>;
      case 'Company Owes':
        return <span className="rfd-chip rfd-chip-dot rfd-chip-info">Fleet owes</span>;
      case 'Driver Owes':
        return <span className="rfd-chip rfd-chip-dot rfd-chip-bad">Driver owes</span>;
      case 'Awaiting Tolls':
        return <span className="rfd-chip rfd-chip-dot rfd-chip-warn">Waiting for tolls</span>;
      case 'Pending':
        return <span className="rfd-chip rfd-chip-dot rfd-chip-warn">Pending</span>;
      case 'No Activity':
      default:
        return <span className="rfd-chip rfd-chip-dot rfd-chip-neutral">No activity</span>;
    }
  };

  // ── CSV export handler ──
  const handleExportCSV = () => {
    const data = settlementRows.map(row => {
      const bank = bankSettledForRow(row);
      return {
        'Period Start': format(row.periodStart, 'yyyy-MM-dd'),
        'Period End': format(row.periodEnd, 'yyyy-MM-dd'),
        'Ledger Gross Revenue': row.grossRevenue,
        'Driver Share': row.driverShare,
        'Fuel Deduction': row.expenseDeductions,
        'Charged to Driver': row.chargedToDriver,
        'Toll / Charge Share': row.tollExpenses,
        'Net Payout': row.netPayout,
        'Is Finalized': row.isFinalized,
        'Trip Count': row.tripCount,
        'Passenger Cash': row.passengerCash,
        'Cash Handbacks': row.cashHandbacks,
        'Fuel Credits': row.fuelCreditsApplied,
        'Bank Settled':
          bank.kind === 'confirmed' ? bank.amount : bank.kind === 'pending' ? 'Pending' : '',
        'Cash Returned': row.cashPaid,
        'Driver-Paid Fuel Credit': row.fuelCreditsApplied,
        'Cash Toll Credit': row.cashTollCredits,
        'Cash Still Held': row.cashStillHeld,
        'Settlement': row.settlement,
        'Settlement Status': row.settlementStatus,
        'Tips Paid': row.tipsPaid,
        'Cash Written Off': row.cashWrittenOff,
        'Carried In': row.carriedIn,
        'Corrections': row.corrections,
        'Already Paid': row.alreadyPaid,
      };
    });
    exportToCSV(data, `settlement_summary_${driverId}.csv`);
    toast.success('CSV export completed');
  };

  // ── Period detail overlay state ──
  const [selectedRow, setSelectedRow] = useState<SettlementRow | null>(null);

  const statusChip = (row: SettlementRow) => (
    <span className="inline-flex flex-wrap items-center gap-1">
      {renderStatusBadge(row.settlementStatus)}
      {row.showOverpaidBadge ? <span className="rfd-chip rfd-chip-info">Overpaid</span> : null}
    </span>
  );
  const money = (n: number) => (n > 0.005 ? fmtCurrency(n) : <Dash />);
  const bankCell = (row: SettlementRow) => {
    const bank = bankSettledForRow(row);
    if (bank.kind === 'confirmed') return bank.amount > 0.005 ? fmtCurrency(bank.amount) : <Dash />;
    if (bank.kind === 'pending') return <span className="rff-warn">Pending</span>;
    return <Dash />;
  };
  const keepsCell = (row: SettlementRow) =>
    row.isFinalized ? <span className={row.netPayout < -0.005 ? "font-semibold text-rose-700 dark:text-rose-300" : "font-semibold"}>{fmtSigned(row.netPayout)}</span> : <span className="rff-warn">Pending</span>;
  const heldCell = (row: SettlementRow) => (
    <span className={row.cashStillHeld > 0.005 ? '' : 'text-[var(--rfd-muted)]'}>{fmtSigned(row.cashStillHeld)}</span>
  );
  const dueCell = (row: SettlementRow) => (
    <span className={`font-semibold ${row.settlement >= 0 ? 'rff-good' : 'rff-bad'}`}>
      {row.settlement < 0 ? '−' : ''}
      {fmtCurrency(row.settlement)}
    </span>
  );
  const openRow = (row: SettlementRow) => setSelectedRow(row);
  const rowKeys = (row: SettlementRow) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openRow(row);
    }
  };

  const cols = (
    <colgroup>
      <col style={{ width: 180 }} />
      {Array.from({ length: 11 }).map((_, i) => (
        <col key={i} />
      ))}
      <col style={{ width: 170 }} />
    </colgroup>
  );

  const head = (label: string, tip: string, right = true) => (
    <th className={right ? 'rff-r' : undefined}>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className={`inline-flex cursor-help items-center gap-1 ${right ? 'w-full justify-end' : ''}`}>
              {label}
              <Info className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-[300px] text-xs">
            {tip}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </th>
  );

  const hasRows = isReady && settlementRows.length > 0;
  const detail = (
    <SettlementPeriodDetail
      row={selectedRow}
      bankSettledDisplay={selectedRow ? bankSettledForRow(selectedRow) : undefined}
      open={!!selectedRow}
      onOpenChange={(open) => { if (!open) setSelectedRow(null); }}
    />
  );

  if (phone) {
    const net = `${summaryTotals.trueSettlement < 0 ? '−' : ''}${fmtCurrency(summaryTotals.trueSettlement)}`;
    return (
      <div className="space-y-3">
        <PhoneStats
          label="Settlement"
          items={[
            { label: 'Fleet owes', value: hasRows ? fmtSigned(summaryTotals.totalNetPayout) : '—' },
            { label: 'Cash still held', value: hasRows ? fmtCurrency(summaryTotals.totalCashOutstanding) : '—', tone: hasRows && summaryTotals.totalCashOutstanding > 0.01 ? 'bad' : undefined },
            { label: 'Who owes whom', value: hasRows ? net : '—', tone: hasRows ? (summaryTotals.trueSettlement >= 0 ? 'good' : 'bad') : undefined },
            { label: 'Weeks confirmed', value: hasRows ? `${summaryTotals.finalizedCount} of ${summaryTotals.totalWeeks}` : '—' },
          ]}
        />
        {hasRows ? <PhoneListOptions onExport={handleExportCSV} exportLabel="Export settlements" /> : null}
        {!isReady ? (
          <div className="rff-card"><StateBox kind="loading" rows={6} text="Loading settlements" /></div>
        ) : settlementRows.length === 0 ? (
          <div className="rff-card">
            <StateBox kind="empty" text="No settlement data found for this driver." sub="Settlement data appears once trips or cash activity are recorded." />
          </div>
        ) : (
          <>
            {fuelDataLoading ? (
              <p className="rff-sub flex items-center gap-2 px-1">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--rfd-primary)]" aria-hidden="true" />
                Updating fuel…
              </p>
            ) : null}
            <PhoneMore rows={settlementRows} step={8}>{(rows) => (
              <PhoneRowList label="Settlements">
                {rows.map((row) => (
                  <PhoneRow
                    key={format(row.periodStart, 'yyyy-MM-dd')}
                    label={`Open settlement details for ${formatPeriod(row)}`}
                    title={rowDates(formatPeriod(row))}
                    sub={<>Fleet owes {keepsCell(row)}</>}
                    value={dueCell(row)}
                    chip={statusChip(row)}
                    onClick={() => openRow(row)}
                  />
                ))}
              </PhoneRowList>
            )}</PhoneMore>
            <PhoneRowList label="More about settlement">
              <PhoneSheetRow title="About these numbers" sub="What each one means" sheetTitle="About these numbers">
                <PhoneFacts
                  items={[
                    { label: 'Fleet owes', note: `What the driver keeps after fuel, from ${summaryTotals.finalizedCount} of ${summaryTotals.totalWeeks} weeks confirmed.`, value: fmtSigned(summaryTotals.totalNetPayout) },
                    { label: 'Cash still held', note: `Cash the driver still has, across ${summaryTotals.cashActiveWeeks} week${summaryTotals.cashActiveWeeks !== 1 ? 's' : ''} with cash.`, value: fmtCurrency(summaryTotals.totalCashOutstanding) },
                    { label: 'Who owes whom', note: summaryTotals.trueSettlement >= 0 ? 'The net after cash is settled. The fleet owes the driver.' : 'The net after cash is settled. The driver owes the fleet.', value: net, strong: true },
                  ]}
                />
              </PhoneSheetRow>
            </PhoneRowList>
          </>
        )}
        {detail}
      </div>
    );
  }

  // ────────────────────────────────────────────────────────────
  // Render
  // ────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6">
      {/* ── Summary cards ── */}
      <div className="rff-phone-stack grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-6">
        <StatCard
          label="Fleet owes"
          loading={!isReady}
          value={hasRows ? fmtSigned(summaryTotals.totalNetPayout) : '—'}
          sentence={
            summaryTotals.finalizedCount > 0
              ? `What the driver keeps after fuel, from ${summaryTotals.finalizedCount} of ${summaryTotals.totalWeeks} weeks confirmed.`
              : 'What the driver keeps after fuel. No weeks confirmed yet.'
          }
        />
        <StatCard
          label="Cash still held"
          loading={!isReady}
          tone={summaryTotals.totalCashOutstanding > 0.01 ? 'bad' : undefined}
          value={hasRows ? fmtCurrency(summaryTotals.totalCashOutstanding) : '—'}
          sentence={
            summaryTotals.cashActiveWeeks > 0
              ? `Cash the driver still has, across ${summaryTotals.cashActiveWeeks} week${summaryTotals.cashActiveWeeks !== 1 ? 's' : ''} with cash.`
              : 'No cash still held.'
          }
        />
        <StatCard
          label="Who owes whom"
          loading={!isReady}
          tone={hasRows ? (summaryTotals.trueSettlement >= 0 ? 'good' : 'bad') : undefined}
          value={
            hasRows ? `${summaryTotals.trueSettlement < 0 ? '−' : ''}${fmtCurrency(summaryTotals.trueSettlement)}` : '—'
          }
          sentence={
            summaryTotals.trueSettlement >= 0
              ? 'The net after cash is settled. Company owes driver.'
              : 'The net after cash is settled. Driver owes company.'
          }
        />
      </div>

      {/* ── Settlements table ── */}
      <section className="rff-card flex flex-col gap-5" aria-labelledby="rff-settle-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="rff-settle-title" className="rfd-h3">Settlements</h2>
            <p className="rff-sub mt-1">
              Who owes whom after fuel and tolls. Cash collection is on Cash Wallet; Uber bank money is on Business
              Finance → Bank &amp; Cards → Deposits.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {fuelDataLoading && (
              <span className="rff-sub inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--rfd-primary)]" aria-hidden="true" />
                Updating fuel…
              </span>
            )}
            {hasRows && (
              <button type="button" className="rfd-btn rfd-btn-secondary rfd-btn-sm" onClick={handleExportCSV}>
                <Download className="h-4 w-4" aria-hidden="true" />
                Export CSV
              </button>
            )}
          </div>
        </div>

        {!isReady ? (
          <StateBox kind="loading" rows={6} text="Loading settlements" />
        ) : settlementRows.length === 0 ? (
          <StateBox
            kind="empty"
            text="No settlement data found for this driver."
            sub="Settlement data appears once trips or cash activity are recorded."
          />
        ) : (
          <>
            {/* Desktop and tablet: header + rows line up inside one sideways scroll box. */}
            <div className="rff-tablebox hidden overflow-x-auto md:block">
              <div className="min-w-[1560px]">
                <div style={headerGutterStyle(settlementRows.length)}>
                  <table className="rff-table table-fixed">
                    {cols}
                    <thead>
                      <tr>
                        {head('Settlement week', 'The settlement week, Monday to Sunday.', false)}
                        {head("Driver's share", "The driver's part of the fares this week, before fuel. Personal tolls are settled in the cash columns, not here.")}
                        {head('Fuel', "The driver's part of the fuel bill, taken off their share.")}
                        {head('Tolls charged to driver', 'Personal tag tolls billed to the driver. Added to the cash they owe, so they pay once.')}
                        {head('Fleet owes', "What the driver keeps: driver's share minus fuel. Shows Pending until fuel is confirmed.")}
                        {head('Cash from trips', 'Cash passengers paid this week on Uber, InDrive and Roam. Bank payments are not included.')}
                        {head('Bank paid', "This driver's part of Uber's bank payment to the fleet. Shows Pending until you confirm it on Bank & Cards. For your info only.")}
                        {head('Cash returned', 'Cash the driver handed in for this week.')}
                        {head('Fuel credit', "The company's part of the fuel the driver paid for. Taken off the cash they owe.")}
                        {head('Toll credit', 'Toll plaza cash the driver paid. Taken off the cash they owe.')}
                        {head('Cash still held', 'Cash from trips + tolls charged − cash returned − fuel credit − toll credit. Open the row to see each step.')}
                        {head('Who owes whom', 'Fleet owes minus cash still held. Above zero: the company owes the driver. Below zero: the driver owes the company.')}
                        {head('Status', "Pending: the week isn't final yet. Company owes / Driver owes: who has to pay. Settled: even. No activity: no trips or cash.", false)}
                      </tr>
                    </thead>
                  </table>
                </div>
                <ContentVisibilityList
                  className="rff-rows"
                  items={settlementRows}
                  maxHeightPx={480}
                  overflowX="hidden"
                  estimateRowPx={56}
                  getKey={(row) => format(row.periodStart, 'yyyy-MM-dd')}
                  renderRow={(row) => {
                    const rowBg =
                      row.settlementStatus === 'Driver Owes'
                        ? 'bg-rose-50/40'
                        : row.settlementStatus === 'Pending'
                          ? 'bg-amber-50/40'
                          : '';
                    return (
                      <table className="rff-table table-fixed">
                        {cols}
                        <tbody>
                          <tr
                            className={`rff-click ${rowBg}`}
                            role="button"
                            tabIndex={0}
                            aria-label={`Open settlement details for ${formatPeriod(row)}`}
                            onClick={() => openRow(row)}
                            onKeyDown={rowKeys(row)}
                          >
                            <td className="whitespace-nowrap font-medium">{formatPeriod(row)}</td>
                            <td className="rff-r">
                              {row.driverShare > 0.005 ? fmtCurrency(row.driverShare) : <span className="text-[var(--rfd-muted)]">{formatJMD(0, 2)}</span>}
                            </td>
                            <td className="rff-r">{row.expenseDeductions > 0.005 ? `−${fmtCurrency(row.expenseDeductions)}` : <Dash />}</td>
                            <td className="rff-r">{money(row.chargedToDriver)}</td>
                            <td className="rff-r">{keepsCell(row)}</td>
                            <td className="rff-r">{money(row.passengerCash)}</td>
                            <td className="rff-r">{bankCell(row)}</td>
                            <td className="rff-r">{money(row.cashPaid)}</td>
                            <td className="rff-r">{money(row.fuelCreditsApplied)}</td>
                            <td className="rff-r">{money(row.cashTollCredits)}</td>
                            <td className="rff-r">{heldCell(row)}</td>
                            <td className="rff-r">{dueCell(row)}</td>
                            <td>{statusChip(row)}</td>
                          </tr>
                        </tbody>
                      </table>
                    );
                  }}
                />
              </div>
            </div>


            <p className="rff-sub">Every row opens its own detail.</p>
          </>
        )}
      </section>

      {/* ── Period detail overlay (Sheet) ── */}
      {detail}
    </div>
  );
}
