import { formatJMD } from '../../utils/formatJMD';
import React, { useMemo, useState, useEffect, startTransition } from 'react';
import { Download, Loader2, Info } from "lucide-react";
import { FinancialTransaction, Trip, DisputeRefund } from "../../types/data";
import type { FuelEntry, MileageAdjustment, FuelScenario } from "../../types/fuel";
import { FuelCalculationService } from "../../services/fuelCalculationService";
import {
  format,
  startOfDay, endOfDay, startOfMonth, endOfMonth,
} from "date-fns";
import { exportToCSV } from "../../utils/csvHelpers";
import { toast } from "sonner";
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "../ui/tooltip";
import { isTollCategory } from '../../utils/tollCategoryHelper';
import { isCashPaidToll } from '../../utils/tollDisposition';
import { deriveTollTxIsReconciled } from '../../utils/tollHandledDisplay';
import { computeDisputeRefundCounts, getDisputeRefundWeekDate, weekBucketForDate } from '../../utils/tollWeekPeriod';
import { isDriverTollChargeRow, netDriverTollCharges } from '../../utils/netDriverTollCharges';
import { fleetTzDateKey, useFleetTimezone, ymdToLocalDate } from '../../utils/timezoneDisplay';
import { getFuelDeductionForPeriod } from '../../utils/fuelDeductionForPeriod';
import type { DriverFinancialBundle, DriverLike } from '../../hooks/useDriverFinancialBundle';
import { useDriverFinancialBundle } from '../../hooks/useDriverFinancialBundle';
import { useDriverFinancialPeriods } from '../../hooks/useDriverFinancialPeriods';
import { useDriverFuelEntries } from '../../hooks/useDriverFuelEntries';
import { useFuelScenarios } from '../../hooks/useFuelScenarios';
import { useMileageAdjustments } from '../../hooks/useMileageAdjustments';
import { ContentVisibilityList, headerGutterStyle } from './ContentVisibilityList';
import { Dash, Seg, StateBox } from './look/F';
import { PhoneMore } from '../phone/PhoneMore';
import { usePhoneFrame } from '../phone/PhoneFrame';
import { PhoneStats } from '../phone/PhoneStats';
import { PhoneFacts, PhoneRowList, PhoneSheetRow } from './look/PhoneRows';
import { PhoneListOptions } from './look/PhoneMoney';
import { wentOut } from '../../utils/saveFile';

type PeriodType = 'daily' | 'weekly' | 'monthly';

interface ExpensePeriodRow {
  periodStart: Date;
  periodEnd: Date;
  tollExpenses: number;
  tollCharged: number;         // personal-use tolls billed to this driver (Charge Driver)
  fuelDeduction: number;       // Deduction (driverShare) from finalized reports only
  fuelFleetShare: number;      // companyShare — credits cash still held when finalized
  fuelDriverSpend: number;     // Cash the driver paid out-of-pocket for fuel (finalized)
  fuelGasCardSpend: number;    // Company gas-card charges for fills (finalized)
  fuelNetPay: number;          // fuelDriverSpend - fuelDeduction; positive = company owes the driver
  fuelDraftEstimate: number;   // Live/unfinalized estimate for periods with no finalized report yet
  isFinalized: boolean;        // true when Consumption Reconciliation week is locked
  fuelStatus: 'n/a' | 'pending' | 'in_progress' | 'finalized' | string;
  totalExpenses: number;
  transactionCount: number;
  tollReconciled: number;      // Phase 6: count of reconciled toll txns in this period
  tollUnreconciled: number;    // Phase 6: count of unreconciled toll txns in this period
  tollInProgress?: boolean;    // rows handled but open claims/disputes remain (wizard not Completed)
  tollCashSpent: number;       // $ paid at plaza (cash / receipt) — ignores personal vs wash
  tollTagSpent: number;        // $ charged via tag / fleet account (not cash)
  disputeRefundMatched: number;   // Uber support-case adjustments already linked to a toll
  disputeRefundUnmatched: number; // Uber support-case adjustments still needing a manual match
}

interface DriverExpensesHistoryProps {
  driverId: string;
  driver?: DriverLike | null;
  transactions: FinancialTransaction[];
  trips?: Trip[];
  /** Prefetched Financials core bundle — skip fleet re-fetch when provided. */
  financialBundle?: DriverFinancialBundle;
}

type ExpenseView = 'toll' | 'fuel';

export function DriverExpensesHistory({
  driverId,
  driver = null,
  transactions = [],
  trips = [],
  financialBundle: bundleProp,
}: DriverExpensesHistoryProps) {
  const phone = usePhoneFrame() !== null;
  const [periodType, setPeriodType] = React.useState<PeriodType>('weekly');
  const [expenseView, setExpenseView] = React.useState<ExpenseView>('toll');
  const fleetTz = useFleetTimezone();

  const localBundle = useDriverFinancialBundle(driverId, driver, {
    enabled: !bundleProp,
  });
  const financialBundle = bundleProp ?? localBundle;

  const fuelCoreLoading = financialBundle.isCoreLoading;
  const finalizedReports = financialBundle.finalizedReports;
  const driverVehicleList = financialBundle.vehicles;
  const disputeRefunds = financialBundle.disputeRefunds;
  const vehicleIdSet = useMemo(
    () => new Set(financialBundle.vehicleIds),
    [financialBundle.vehicleIds]
  );

  // Shared weekly financial projection (SQL) — same SSOT as Settlement/Payout/Toll Recon.
  const sharedPeriodsQuery = useDriverFinancialPeriods(driverId);
  // Never treat "loading / error" as "no periods" — that used to fall through to a
  // client tx-sum that ignores quarantine and inflated Expenses (Audit §10).
  const sharedPeriods = sharedPeriodsQuery.data ?? null;
  const weeklySsotPending =
    periodType === 'weekly' &&
    (sharedPeriodsQuery.isPending || (sharedPeriodsQuery.isFetching && !sharedPeriods));
  const weeklySsotFailed = periodType === 'weekly' && sharedPeriodsQuery.isError && !sharedPeriods;

  /** Monday keys locked via recon (fuel_status=finalized) — used for daily/monthly fallback. */
  const lockedWeekStarts = useMemo(() => {
    const set = new Set<string>();
    for (const p of sharedPeriods || []) {
      if (String(p.fuelStatus || '').toLowerCase() === 'finalized') {
        const anchor = String(p.periodAnchor || '').slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(anchor)) set.add(anchor);
      }
    }
    return set;
  }, [sharedPeriods]);

  // Draft estimates — only when Fuel view selected (not on toll-first paint).
  const [fuelDraftLoading, setFuelDraftLoading] = useState(false);
  const [draftFuelEntries, setDraftFuelEntries] = useState<FuelEntry[]>([]);
  const [draftAdjustments, setDraftAdjustments] = useState<MileageAdjustment[]>([]);
  const [draftScenarios, setDraftScenarios] = useState<FuelScenario[]>([]);

  const { entries: cachedFuelEntries, loading: fuelEntriesLoading } = useDriverFuelEntries(
    driverId,
    Array.from(vehicleIdSet)
  );

  // Shared RQ — same /scenarios + adjustments as header badge / Payout (ROAM-FLEET-10).
  const fuelDraftEnabled = expenseView === 'fuel' && !fuelCoreLoading;
  const { scenarios: sharedScenarios, loading: scenariosLoading } = useFuelScenarios(fuelDraftEnabled);
  const { adjustments: sharedAdjustments, loading: adjustmentsLoading } =
    useMileageAdjustments(fuelDraftEnabled);

  useEffect(() => {
    if (expenseView !== 'fuel') return;
    if (fuelCoreLoading || fuelEntriesLoading || scenariosLoading || adjustmentsLoading) {
      if (expenseView === 'fuel') setFuelDraftLoading(true);
      return;
    }

    const byId = new Map<string, FuelEntry>();
    for (const e of cachedFuelEntries) {
      if (e?.id) byId.set(String(e.id), e);
    }
    startTransition(() => {
      setDraftFuelEntries(Array.from(byId.values()));
      setDraftAdjustments(
        (sharedAdjustments || []).filter((a: MileageAdjustment) => vehicleIdSet.has(a.vehicleId))
      );
      setDraftScenarios(sharedScenarios || []);
      setFuelDraftLoading(false);
    });
  }, [
    expenseView,
    fuelCoreLoading,
    fuelEntriesLoading,
    scenariosLoading,
    adjustmentsLoading,
    cachedFuelEntries,
    vehicleIdSet,
    sharedAdjustments,
    sharedScenarios,
  ]);

  // ── Compute time buckets (fleet timezone — same Monday keys as Reconciliation) ──
  const timeBuckets: { start: Date; end: Date }[] = useMemo(() => {
    const dateObjs: Date[] = [];
    trips.forEach(t => { if (t.date) dateObjs.push(new Date(t.date)); });
    transactions.forEach(t => { if (t.date) dateObjs.push(new Date(t.date)); });
    // A period whose ONLY activity is a dispute refund must still get a bucket.
    disputeRefunds.forEach(r => { dateObjs.push(getDisputeRefundWeekDate(r)); });
    if (dateObjs.length === 0) return [];

    if (periodType === 'daily') {
      const byDay = new Map<string, { start: Date; end: Date }>();
      for (const d of dateObjs) {
        const ymd = fleetTzDateKey(d, fleetTz);
        if (!ymd || byDay.has(ymd)) continue;
        const day = ymdToLocalDate(ymd);
        byDay.set(ymd, { start: startOfDay(day), end: endOfDay(day) });
      }
      return Array.from(byDay.values()).sort((a, b) => a.start.getTime() - b.start.getTime());
    }

    if (periodType === 'monthly') {
      const byMonth = new Map<string, { start: Date; end: Date }>();
      for (const d of dateObjs) {
        const ymd = fleetTzDateKey(d, fleetTz);
        if (!ymd) continue;
        const day = ymdToLocalDate(ymd);
        const key = format(startOfMonth(day), 'yyyy-MM');
        if (byMonth.has(key)) continue;
        byMonth.set(key, { start: startOfMonth(day), end: endOfMonth(day) });
      }
      return Array.from(byMonth.values()).sort((a, b) => a.start.getTime() - b.start.getTime());
    }

    const byWeek = new Map<string, { start: Date; end: Date }>();
    for (const d of dateObjs) {
      const { key, weekStart, weekEnd } = weekBucketForDate(d, fleetTz);
      if (!byWeek.has(key)) byWeek.set(key, { start: weekStart, end: weekEnd });
    }
    return Array.from(byWeek.values()).sort((a, b) => a.start.getTime() - b.start.getTime());
  }, [trips, transactions, disputeRefunds, periodType, fleetTz]);

  const handlePeriodChange = (pt: PeriodType) => {
    setPeriodType(pt);
  };

  // ────────────────────────────────────────────────────────────
  // Aggregate expense transactions into period buckets
  // Prefer shared SQL projection when available (enterprise SSOT).
  // ────────────────────────────────────────────────────────────
  const periodData: ExpensePeriodRow[] = useMemo(() => {
    if (periodType === 'weekly') {
      if (weeklySsotPending) return [];
      if (weeklySsotFailed) return [];
      if (sharedPeriods && sharedPeriods.length > 0) {
        return sharedPeriods.map((p: any) => {
          const start = ymdToLocalDate(String(p.periodAnchor).slice(0, 10));
          const end = ymdToLocalDate(String(p.periodEnd).slice(0, 10));
          const unmatched = Number(p.tollUnmatchedCount) || 0;
          const reconciled = Number(p.tollReconciledCount) || 0;
          return {
            periodStart: start,
            periodEnd: end,
            tollExpenses: Number(p.tollSpend) || 0,
            tollCharged: Number(p.tollChargedToDriver) || 0,
            fuelDeduction: Number(p.fuelDeduction) || 0,
            fuelFleetShare: Number(p.fuelFleetShare) || 0,
            fuelDriverSpend: Number(p.fuelDriverSpend) || 0,
            fuelGasCardSpend: Number(p.fuelGasCardSpend) || 0,
            fuelNetPay: Number(p.fuelNetPay) || 0,
            fuelDraftEstimate: 0,
            // SoT is fuelStatus from recon lock — do not trust legacy fuelFinalized alone.
            isFinalized: String(p.fuelStatus || '').toLowerCase() === 'finalized',
            fuelStatus: String(p.fuelStatus || 'n/a'),
            totalExpenses:
              Math.max(0, (Number(p.tollSpend) || 0) - (Number(p.tollReimbursed) || 0)) +
              (Number(p.fuelDeduction) || 0) +
              (Number(p.tollChargedToDriver) || 0),
            transactionCount: reconciled + unmatched,
            tollReconciled: reconciled,
            tollUnreconciled: unmatched,
            tollInProgress: String(p.tollStatus || '') === 'in_progress',
            tollCashSpent: Number(p.tollCashSpend) || 0,
            tollTagSpent: Number(p.tollTagSpend) || 0,
            disputeRefundMatched: Number(p.disputeRefundMatched) || 0,
            disputeRefundUnmatched: Number(p.disputeRefundUnmatched) || 0,
          } as ExpensePeriodRow;
        });
      }
      // Successful empty SSOT — do not invent toll money from raw txs.
      return [];
    }

    if (timeBuckets.length === 0) return [];

    // Only look at expense-type transactions (for Tolls — NOT fuel). Explicitly
    // exclude fuel settlement rows ('Fuel Deduction' / 'Fuel Reimbursement',
    // created by settlementService.commitWeeklyStatement on Finalize) — they
    // carry type:'Expense' too, which used to silently inflate transactionCount
    // even though the fuel $ figure below comes from the finalized-report
    // snapshot, not from these ledger rows.
    // Include toll-category rows regardless of `type` — toll_ledger-sourced
    // rows (merged in from GET /toll-logs) carry type:'Usage', which the plain
    // Expense/Adjustment gate below silently drops, making post-migration
    // tolls invisible even though they're present in `transactions`.
    // Exclude tag top-ups/refunds — they belong in the Tag section, not Expenses.
    const expenseTx = transactions.filter(
      t =>
        (t.category !== 'Fuel Deduction' && t.category !== 'Fuel Reimbursement') &&
        (t.type === 'Expense' || (t.type === 'Adjustment' && t.amount < 0) || isTollCategory(t.category)) &&
        String(t.category || '').toLowerCase() !== 'toll top-up' &&
        String(t.category || '').toLowerCase() !== 'toll refund' &&
        String(t.type || '').toLowerCase() !== 'top-up' &&
        String(t.type || '').toLowerCase() !== 'top_up'
    );

    // Draft estimates for every unfinalized period with expense activity (no date cutoff).
    const rows: ExpensePeriodRow[] = timeBuckets.map(({ start: periodStart, end: periodEnd }) => {
      const periodWeekKey = format(periodStart, 'yyyy-MM-dd');
      const periodMonthKey = format(periodStart, 'yyyy-MM');

      const inThisPeriod = (dateStr: string | undefined | null): boolean => {
        if (!dateStr) return false;
        if (periodType === 'daily') {
          return fleetTzDateKey(dateStr, fleetTz) === periodWeekKey;
        }
        if (periodType === 'monthly') {
          const ymd = fleetTzDateKey(dateStr, fleetTz);
          return !!ymd && ymd.slice(0, 7) === periodMonthKey;
        }
        // Weekly — same Monday key as Toll Reconciliation
        return weekBucketForDate(dateStr, fleetTz).key === periodWeekKey;
      };

      const periodTx = expenseTx.filter((t) => inThisPeriod(t.date));

      // ── Tolls: from transaction category (Phase 6) ──
      let tollExpenses = 0;
      let tollReconciled = 0;
      let tollUnreconciled = 0;
      let tollCashSpent = 0;
      let tollTagSpent = 0;

      periodTx.forEach(tx => {
        const amt = Math.abs(tx.amount);
        if (isTollCategory(tx.category)) {
          tollExpenses += amt;
          if (deriveTollTxIsReconciled(tx as any)) tollReconciled++;
          else tollUnreconciled++;
          // Payment source only — personal cash must not show as Tag.
          if (isCashPaidToll(tx as any)) tollCashSpent += amt;
          else tollTagSpent += amt;
        }
      });

      // Net wallet Toll Charge projections (include reversals — they are positive
      // Adjustments excluded from expenseTx above).
      const periodChargeTx = transactions.filter(
        (t) => t?.date && isDriverTollChargeRow(t as Parameters<typeof isDriverTollChargeRow>[0]) && inThisPeriod(t.date),
      );
      const tollCharged = netDriverTollCharges(periodChargeTx as Parameters<typeof netDriverTollCharges>[0]);

      // ── Fuel: from finalized reports (canonical shared aggregator — same
      // logic used by SettlementSummaryView/PayoutPeriodDetail so all three
      // surfaces agree) ──
      const { deduction, fleetShare, driverSpend, gasCardSpend, netPay, finalized, hasReport } =
        getFuelDeductionForPeriod(finalizedReports, periodStart, periodEnd, periodType, {
          lockedWeekStarts,
        });
      const fuelDeduction = deduction;
      const isFinalized = finalized;
      // Finalized only when overlapping weeks are SQL-locked (via lockedWeekStarts).
      const fuelStatus = isFinalized
        ? 'finalized'
        : hasReport || fuelDeduction > 0.005
          ? 'pending'
          : 'n/a';

      // ── Draft estimate: for periods with no finalized report yet, compute a
      // live reconciliation so unresolved weeks are never silently shown as $0.
      // Never counted into totalExpenses — unconfirmed estimate only. ──
      let fuelDraftEstimate = 0;
      if (!hasReport && !isFinalized) {
        fuelDraftEstimate = driverVehicleList.reduce((sum, vehicle) => {
          const report = FuelCalculationService.calculateReconciliation(
            vehicle, periodStart, periodEnd, trips, draftFuelEntries, draftAdjustments, draftScenarios
          );
          return sum + (report.driverShare || 0);
        }, 0);
      }

      const totalExpenses = tollExpenses + fuelDeduction + tollCharged;

      const { matched: disputeRefundMatched, unmatched: disputeRefundUnmatched } =
        computeDisputeRefundCounts(disputeRefunds, periodStart, periodEnd);

      return {
        periodStart,
        periodEnd,
        tollExpenses,
        tollCharged,
        fuelDeduction,
        fuelFleetShare: fleetShare,
        fuelDriverSpend: driverSpend,
        fuelGasCardSpend: gasCardSpend,
        fuelNetPay: netPay,
        fuelDraftEstimate,
        isFinalized,
        fuelStatus,
        totalExpenses,
        transactionCount: periodTx.length,
        tollReconciled,
        tollUnreconciled,
        tollCashSpent,
        tollTagSpent,
        disputeRefundMatched,
        disputeRefundUnmatched,
      };
    });

    return rows
      .filter(r =>
        r.transactionCount > 0 ||
        r.fuelDeduction > 0 ||
        r.fuelDraftEstimate > 0 ||
        r.disputeRefundMatched + r.disputeRefundUnmatched > 0
      )
      .reverse();
  }, [
    transactions, trips, timeBuckets, finalizedReports, disputeRefunds, periodType, fleetTz,
    driverVehicleList, draftFuelEntries, draftAdjustments, draftScenarios, sharedPeriods,
    lockedWeekStarts, weeklySsotPending, weeklySsotFailed,
  ]);

  // ────────────────────────────────────────────────────────────
  // Summary totals
  // ────────────────────────────────────────────────────────────
  const totals = useMemo(() => {
    const base = periodData.reduce(
      (acc, r) => ({
        toll: acc.toll + r.tollExpenses,
        tollCharged: acc.tollCharged + r.tollCharged,
        fuel: acc.fuel + r.fuelDeduction,
        fuelDraftPending: acc.fuelDraftPending + r.fuelDraftEstimate,
        total: acc.total + r.totalExpenses,
        txCount: acc.txCount + r.transactionCount,
        tollReconciled: acc.tollReconciled + r.tollReconciled,
        tollUnreconciled: acc.tollUnreconciled + r.tollUnreconciled,
        disputeRefundMatched: acc.disputeRefundMatched + r.disputeRefundMatched,
        disputeRefundUnmatched: acc.disputeRefundUnmatched + r.disputeRefundUnmatched,
      }),
      { toll: 0, tollCharged: 0, fuel: 0, fuelDraftPending: 0, total: 0, txCount: 0, tollReconciled: 0, tollUnreconciled: 0, disputeRefundMatched: 0, disputeRefundUnmatched: 0 }
    );

    const finalizedPeriods = periodData.filter(r => r.isFinalized).length;
    const unfinalizedPeriods = periodData.length - finalizedPeriods;
    const tollTotal = base.tollReconciled + base.tollUnreconciled;
    const disputeRefundTotal = base.disputeRefundMatched + base.disputeRefundUnmatched;

    return { ...base, totalPeriods: periodData.length, finalizedPeriods, unfinalizedPeriods, tollTotal, disputeRefundTotal };
  }, [periodData]);

  // ────────────────────────────────────────────────────────────
  // Period label
  // ────────────────────────────────────────────────────────────
  const formatPeriodLabel = (row: ExpensePeriodRow): string => {
    if (periodType === 'daily') return format(row.periodStart, 'EEE, dd/MM/yyyy');
    if (periodType === 'monthly') return format(row.periodStart, 'MMMM yyyy');
    return `${format(row.periodStart, 'MMM d')} – ${format(row.periodEnd, 'MMM d, yyyy')}`;
  };

  const periodColumnLabel = periodType === 'daily' ? 'Day' : periodType === 'monthly' ? 'Month' : 'Week';
  const periodLabel = periodType === 'daily' ? 'day' : periodType === 'weekly' ? 'week' : 'month';

  // ────────────────────────────────────────────────────────────
  // CSV Export
  // ────────────────────────────────────────────────────────────
  const handleExport = () => {
    const data = periodData.map(row => {
      return {
        [periodColumnLabel]: periodType === 'weekly'
          ? `${format(row.periodStart, 'dd/MM/yyyy')} to ${format(row.periodEnd, 'dd/MM/yyyy')}`
          : periodType === 'daily'
            ? format(row.periodStart, 'dd/MM/yyyy')
            : format(row.periodStart, 'MMMM yyyy'),
        'Transactions': row.transactionCount,
        'Toll Expenses': row.tollExpenses.toFixed(2),
        'Cash Tolls': row.tollCashSpent.toFixed(2),
        'Tag Tolls': row.tollTagSpent.toFixed(2),
        'Toll Status': (row.tollReconciled + row.tollUnreconciled) === 0
          ? 'N/A'
          : row.tollUnreconciled > 0
            ? `${row.tollUnreconciled} Unmatched`
            : row.tollInProgress
              ? 'In Progress'
              : `Reconciled (${row.tollReconciled})`,
        'Charged to driver': row.tollCharged.toFixed(2),
        'Fuel Deduction': row.fuelDeduction.toFixed(2),
        'Fleet Fuel Share': row.fuelFleetShare.toFixed(2),
        'Gas Card (Company)': row.fuelGasCardSpend.toFixed(2),
        'Paid by Driver (Cash)': row.fuelDriverSpend.toFixed(2),
        'Driver Fuel Net': row.fuelNetPay.toFixed(2),
        'Fuel Draft Estimate (not yet finalized)': row.fuelDraftEstimate.toFixed(2),
        'Fuel Status':
          row.fuelStatus === 'finalized'
            ? 'Finalized'
            : row.fuelStatus === 'in_progress'
              ? 'In Progress'
              : row.fuelStatus === 'pending' || row.fuelDraftEstimate > 0.005 || row.fuelDeduction > 0.005
                ? 'Pending'
                : '—',
        'Total Expenses': row.totalExpenses.toFixed(2),
      };
    });

    void exportToCSV(data, `driver_expenses_history_${periodType}_${driverId}`).then((out) => wentOut(out) && toast.success("Expenses Exported"));
  };

  const viewCard = (view: ExpenseView) => ({
    role: 'button' as const,
    tabIndex: 0,
    'aria-pressed': expenseView === view,
    onClick: () => setExpenseView(view),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setExpenseView(view);
      }
    },
  });
  const pickedRing = (view: ExpenseView) =>
    expenseView === view ? { boxShadow: '0 0 0 2px var(--rfd-primary), var(--rfd-shadow)' } : undefined;

  const tollStatusChip = (row: ExpensePeriodRow) =>
    (row.tollReconciled + row.tollUnreconciled) === 0 ? (
      <Dash />
    ) : row.tollUnreconciled > 0 ? (
      <span className="rfd-chip rfd-chip-dot rfd-chip-warn">{row.tollUnreconciled} not matched</span>
    ) : row.tollInProgress ? (
      <span className="rfd-chip rfd-chip-dot rfd-chip-info">In progress</span>
    ) : (
      <span className="rfd-chip rfd-chip-dot rfd-chip-good">Matched</span>
    );

  const chargedCell = (row: ExpensePeriodRow) =>
    row.tollCharged > 0.005 ? (
      <span className="font-semibold">{formatJMD(row.tollCharged, 2)}</span>
    ) : (row.tollReconciled + row.tollUnreconciled) > 0 &&
      row.tollUnreconciled === 0 &&
      !row.tollInProgress ? (
      // Reconciled with $0 billed = fully recovered (cash wash / platform / disputes)
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex cursor-help flex-col items-end gap-0.5">
              <span className="text-[var(--rfd-muted)]">{formatJMD(0, 2)}</span>
              <span className="text-[12px] font-semibold rff-good">Recovered</span>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-[240px] text-xs">
            Fully recovered — nothing billed to the driver (platform pay-backs or cash already counted).
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    ) : (
      <Dash />
    );

  const fuelIsEstimate = (row: ExpensePeriodRow) =>
    row.fuelStatus !== 'finalized' && (row.fuelDraftEstimate > 0.005 || row.fuelDeduction > 0.005);

  const fuelCell = (row: ExpensePeriodRow) =>
    row.fuelStatus === 'finalized' && row.fuelDeduction > 0.005 ? (
      <span className="font-semibold">{formatJMD(row.fuelDeduction, 2)}</span>
    ) : fuelIsEstimate(row) ? (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="cursor-help rff-warn">
              ~{formatJMD(row.fuelDraftEstimate > 0.005 ? row.fuelDraftEstimate : row.fuelDeduction, 2)}
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-[260px] text-xs">
            An estimate. The real fuel amount shows once this week&apos;s fuel is confirmed.
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    ) : row.fuelStatus !== 'finalized' && fuelDraftLoading ? (
      <Loader2 className="ml-auto h-4 w-4 animate-spin text-[var(--rfd-muted)]" aria-label="Estimating" />
    ) : (
      <Dash />
    );

  const finalMoney = (row: ExpensePeriodRow, n: number) =>
    row.fuelStatus === 'finalized' && n > 0.005 ? formatJMD(n, 2) : <Dash />;

  const fuelNetCell = (row: ExpensePeriodRow) =>
    row.fuelStatus === 'finalized' && (row.fuelDeduction > 0 || row.fuelDriverSpend > 0.005) ? (
      <span className={`font-semibold ${row.fuelNetPay >= 0 ? 'rff-good' : 'rff-bad'}`}>
        {row.fuelNetPay >= 0 ? '+' : '−'}
        {formatJMD(Math.abs(row.fuelNetPay), 2)}
      </span>
    ) : (
      <Dash />
    );

  const fuelStatusChip = (row: ExpensePeriodRow) =>
    row.fuelStatus === 'finalized' ? (
      <span className="rfd-chip rfd-chip-dot rfd-chip-good">Confirmed</span>
    ) : row.fuelStatus === 'in_progress' ? (
      <span className="rfd-chip rfd-chip-dot rfd-chip-info">In progress</span>
    ) : row.fuelStatus === 'pending' || row.fuelDraftEstimate > 0.005 || row.fuelDeduction > 0.005 ? (
      <span className="rfd-chip rfd-chip-dot rfd-chip-warn">Estimated</span>
    ) : (
      <Dash />
    );

  const tollCols = (
    <colgroup>
      <col style={{ width: 180 }} />
      <col />
      <col />
      <col />
      <col style={{ width: 150 }} />
      <col />
    </colgroup>
  );
  const fuelCols = (
    <colgroup>
      <col style={{ width: 180 }} />
      <col />
      <col />
      <col />
      <col />
      <col />
      <col style={{ width: 140 }} />
    </colgroup>
  );

  if (phone) {
    const tolls = expenseView === 'toll';
    return (
      <div className="space-y-3">
        <PhoneStats
          label="Expenses"
          items={[
            { label: 'Tolls', value: formatJMD(totals.toll, 2), active: tolls, onClick: () => setExpenseView('toll') },
            { label: 'Fuel', value: totals.fuel > 0 ? formatJMD(totals.fuel, 2) : '—', active: !tolls, onClick: () => setExpenseView('fuel') },
          ]}
        />
        <PhoneListOptions groupBy={periodType} onGroupBy={handlePeriodChange} groupLabel="Group expenses by" onExport={handleExport} exportLabel="Export expenses" />
        {periodData.length === 0 ? (
          <div className="rff-card">
            {weeklySsotPending ? (
              <StateBox kind="loading" rows={6} text="Loading expenses" />
            ) : weeklySsotFailed ? (
              <StateBox kind="failed" text="Couldn't load weekly expenses" onRetry={() => void sharedPeriodsQuery.refetch()} />
            ) : (
              <StateBox kind="empty" text="No expenses found for this driver." />
            )}
          </div>
        ) : (
          <PhoneMore rows={periodData} step={8}>{(rows) => (
            <PhoneRowList label={tolls ? 'Toll expenses' : 'Fuel expenses'}>
              {rows.map((row, idx) => (
                <PhoneSheetRow
                  key={`${expenseView}-${format(row.periodStart, 'yyyy-MM-dd')}-${idx}`}
                  title={formatPeriodLabel(row)}
                  sub={tolls
                    ? row.tollCharged > 0.005 ? `${formatJMD(row.tollCharged, 2)} charged to driver` : 'Nothing charged to driver'
                    : fuelIsEstimate(row) ? 'Estimated until confirmed' : undefined}
                  value={tolls ? (row.tollExpenses > 0 ? formatJMD(row.tollExpenses, 2) : '—') : fuelCell(row)}
                  chip={tolls ? tollStatusChip(row) : fuelStatusChip(row)}
                  sheetTitle={formatPeriodLabel(row)}
                >
                  <PhoneFacts
                    items={tolls ? [
                      { label: 'Total tolls', value: row.tollExpenses > 0 ? formatJMD(row.tollExpenses, 2) : '—', strong: true },
                      { label: 'Paid in cash', value: row.tollCashSpent > 0 ? formatJMD(row.tollCashSpent, 2) : '—' },
                      { label: 'Paid by tag', value: row.tollTagSpent > 0 ? formatJMD(row.tollTagSpent, 2) : '—' },
                      { label: 'Charged to driver', value: chargedCell(row) },
                      { label: 'Toll status', value: tollStatusChip(row) },
                    ] : [
                      { label: 'Fuel', value: fuelCell(row), strong: true },
                      { label: 'Fleet fuel share', value: finalMoney(row, row.fuelFleetShare) },
                      { label: 'Gas card', value: finalMoney(row, row.fuelGasCardSpend) },
                      { label: 'Paid by driver', value: finalMoney(row, row.fuelDriverSpend) },
                      { label: 'Driver fuel net', value: fuelNetCell(row) },
                      { label: 'Fuel status', value: fuelStatusChip(row) },
                    ]}
                  />
                </PhoneSheetRow>
              ))}
            </PhoneRowList>
          )}</PhoneMore>
        )}
        <PhoneRowList label="More about expenses">
          <PhoneSheetRow
            title="All expenses"
            sub={totals.txCount > 0 ? `${totals.txCount} entr${totals.txCount !== 1 ? 'ies' : 'y'}` : undefined}
            value={formatJMD(totals.total, 2)}
            sheetTitle="All expenses"
          >
            <PhoneFacts
              items={[
                { label: 'Tolls', value: formatJMD(totals.toll, 2) },
                totals.tollReconciled > 0 && { label: 'Tolls matched', value: totals.tollReconciled },
                totals.tollUnreconciled > 0 && { label: 'Tolls not matched', value: totals.tollUnreconciled, tone: 'warn' },
                totals.tollCharged > 0 && { label: 'Tolls charged to driver', value: formatJMD(totals.tollCharged, 2) },
                totals.disputeRefundMatched > 0 && { label: 'Disputes matched', value: totals.disputeRefundMatched },
                totals.disputeRefundUnmatched > 0 && { label: 'Disputes not matched', value: totals.disputeRefundUnmatched, tone: 'warn' },
                { label: 'Fuel', value: totals.fuel > 0 ? formatJMD(totals.fuel, 2) : '—' },
                !fuelCoreLoading && !fuelDraftLoading && totals.fuelDraftPending > 0.005 && { label: 'Fuel estimated, still to confirm', value: `+${formatJMD(totals.fuelDraftPending, 2)}`, tone: 'warn' },
                !fuelCoreLoading && { label: 'Fuel confirmed', value: `${totals.finalizedPeriods} of ${totals.totalPeriods} ${periodLabel}${totals.totalPeriods !== 1 ? 's' : ''}` },
                { label: 'All expenses', value: formatJMD(totals.total, 2), strong: true },
              ]}
            />
          </PhoneSheetRow>
        </PhoneRowList>
      </div>
    );
  }

  // ────────────────────────────────────────────────────────────
  // Render
  // ────────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">
      {/* Summary cards */}
      <div className="rff-phone-stack grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-6">
        <section className="rff-card flex flex-col gap-2" aria-label="All expenses">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            <p className="rff-label pt-1">Expenses</p>
            <div className="text-right">
              <p className="rff-stat-value">{formatJMD(totals.total, 2)}</p>
              <p className="rff-sub">
                {totals.txCount} entr{totals.txCount !== 1 ? 'ies' : 'y'}
              </p>
            </div>
          </div>
          {!fuelCoreLoading && totals.unfinalizedPeriods > 0 ? (
            <p className="rff-sub mt-auto">
              {totals.finalizedPeriods} of {totals.totalPeriods} {periodLabel}{totals.totalPeriods !== 1 ? 's' : ''} confirmed
            </p>
          ) : null}
        </section>

        <section
          className="rff-card flex cursor-pointer flex-col gap-2"
          aria-label="Show toll expenses history"
          style={pickedRing('toll')}
          {...viewCard('toll')}
        >
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            <p className="rff-label pt-1">Tolls</p>
            <p className="rff-stat-value">{formatJMD(totals.toll, 2)}</p>
          </div>
          {totals.tollTotal > 0 && (
            <div className="flex flex-wrap gap-2">
              {totals.tollReconciled > 0 && (
                <span className="rfd-chip rfd-chip-dot rfd-chip-good">Matched {totals.tollReconciled}</span>
              )}
              {totals.tollUnreconciled > 0 && (
                <span className="rfd-chip rfd-chip-dot rfd-chip-warn">Not matched {totals.tollUnreconciled}</span>
              )}
            </div>
          )}
          <div className="mt-auto space-y-0.5">
            {totals.tollCharged > 0 && (
              <p className="rff-sub">Charged to driver {formatJMD(totals.tollCharged, 2)}</p>
            )}
            {totals.disputeRefundMatched > 0 && (
              <p className="rff-sub">
                {totals.disputeRefundMatched} dispute{totals.disputeRefundMatched !== 1 ? 's' : ''} matched
              </p>
            )}
            {totals.disputeRefundUnmatched > 0 && (
              <p className="rff-sub rff-warn">
                {totals.disputeRefundUnmatched} dispute{totals.disputeRefundUnmatched !== 1 ? 's' : ''} not matched
              </p>
            )}
          </div>
        </section>

        <section
          className="rff-card flex cursor-pointer flex-col gap-2"
          aria-label="Show fuel expenses history"
          style={pickedRing('fuel')}
          {...viewCard('fuel')}
        >
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            <p className="rff-label pt-1">Fuel</p>
            {fuelCoreLoading ? (
              <span className="rfd-skel inline-block h-8 w-32" aria-label="Loading fuel" />
            ) : (
              <p className={`rff-stat-value ${totals.fuel > 0 ? '' : 'rff-dash'}`}>
                {totals.fuel > 0 ? formatJMD(totals.fuel, 2) : '—'}
              </p>
            )}
          </div>
          <div className="mt-auto space-y-0.5">
            <p className="rff-sub">
              {fuelCoreLoading
                ? 'Loading confirmed fuel…'
                : totals.fuel > 0
                  ? `Taken off the driver's share, from ${totals.finalizedPeriods} confirmed ${periodLabel}${totals.finalizedPeriods !== 1 ? 's' : ''}.`
                  : 'No confirmed fuel taken off yet.'}
            </p>
            {!fuelCoreLoading && fuelDraftLoading && (
              <p className="rff-sub inline-flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--rfd-primary)]" aria-hidden="true" />
                Estimating weeks not yet confirmed…
              </p>
            )}
            {!fuelCoreLoading && !fuelDraftLoading && totals.fuelDraftPending > 0.005 && (
              <p className="rff-sub rff-warn">
                +{formatJMD(totals.fuelDraftPending, 2)} estimated, still to confirm
              </p>
            )}
          </div>
        </section>
      </div>

      {/* History table — Tolls or Fuel */}
      <section className="rff-card flex flex-col gap-5" aria-labelledby="rff-exp-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="rff-exp-title" className="rfd-h3">
              {expenseView === 'toll' ? 'Toll expenses' : 'Fuel expenses'}
            </h2>
            <p className="rff-sub mt-1">
              {expenseView === 'toll'
                ? 'What the tolls cost, how they were paid, and whether they are matched to trips.'
                : "Fuel taken off the driver's pay, and whether the week's fuel is confirmed."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="rfd-btn rfd-btn-secondary rfd-btn-sm" onClick={handleExport}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Export expenses
            </button>
            <Seg
              ariaLabel="Show tolls or fuel"
              solid
              value={expenseView}
              onChange={setExpenseView}
              options={[
                { value: 'toll', label: 'Tolls', ariaLabel: 'Show toll expenses' },
                { value: 'fuel', label: 'Fuel', ariaLabel: 'Show fuel expenses' },
              ]}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Seg
            ariaLabel="Group expenses by"
            value={periodType}
            onChange={handlePeriodChange}
            options={[
              { value: 'daily', label: 'Daily' },
              { value: 'weekly', label: 'Weekly' },
              { value: 'monthly', label: 'Monthly' },
            ]}
          />
          <span className="rff-sub">
            {periodData.length} {periodLabel}{periodData.length !== 1 ? 's' : ''} with expenses
          </span>
        </div>

        {periodData.length === 0 && weeklySsotPending ? (
          <StateBox kind="loading" rows={6} text="Loading expenses" />
        ) : periodData.length === 0 ? (
          weeklySsotFailed ? (
            <StateBox
              kind="failed"
              text="Couldn't load weekly expenses"
              onRetry={() => void sharedPeriodsQuery.refetch()}
            />
          ) : (
            <StateBox kind="empty" text="No expenses found for this driver." />
          )
        ) : (
          <>
            {/* Desktop and tablet: header + lined-up rows in one sideways scroll box. */}
            <div className="rff-tablebox hidden overflow-x-auto md:block">
              <div className={expenseView === 'toll' ? 'min-w-[820px]' : 'min-w-[940px]'}>
                {expenseView === 'toll' ? (
                  <>
                    <div style={headerGutterStyle(periodData.length)}>
                      <table className="rff-table table-fixed">
                        {tollCols}
                        <thead>
                          <tr>
                            <th>{periodColumnLabel}</th>
                            <th className="rff-r">Total tolls</th>
                            <th className="rff-r">
                              <HeaderTip
                                label="Paid in cash"
                                tip="Toll plaza cash the driver paid. It is taken off the cash they owe. Personal tag tolls show under Charged to driver. Cancelled cash is left out."
                              />
                            </th>
                            <th className="rff-r">
                              <HeaderTip label="Paid by tag" tip="Tolls charged to the fleet tag or account (not paid in cash)." />
                            </th>
                            <th>
                              <HeaderTip
                                label="Toll status"
                                tip="Matched: every toll is matched to a trip. In progress: matched, but a claim or dispute is still open. Not matched: some tolls still need a trip."
                              />
                            </th>
                            <th className="rff-r">Charged to driver</th>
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
                      getKey={(row, idx) => `toll-${format(row.periodStart, 'yyyy-MM-dd')}-${idx}`}
                      renderRow={(row) => (
                        <table className="rff-table table-fixed">
                          {tollCols}
                          <tbody>
                            <tr>
                              <td className="whitespace-nowrap font-medium">{formatPeriodLabel(row)}</td>
                              <td className="rff-r">{row.tollExpenses > 0 ? formatJMD(row.tollExpenses, 2) : <Dash />}</td>
                              <td className="rff-r">{row.tollCashSpent > 0 ? formatJMD(row.tollCashSpent, 2) : <Dash />}</td>
                              <td className="rff-r">{row.tollTagSpent > 0 ? formatJMD(row.tollTagSpent, 2) : <Dash />}</td>
                              <td>{tollStatusChip(row)}</td>
                              <td className="rff-r">{chargedCell(row)}</td>
                            </tr>
                          </tbody>
                        </table>
                      )}
                    />
                  </>
                ) : (
                  <>
                    <div style={headerGutterStyle(periodData.length)}>
                      <table className="rff-table table-fixed">
                        {fuelCols}
                        <thead>
                          <tr>
                            <th>{periodColumnLabel}</th>
                            <th className="rff-r">Fuel</th>
                            <th className="rff-r">
                              <HeaderTip
                                label="Fleet fuel share"
                                tip="The company's part of the fuel this week. It is taken off the cash the driver still holds on Settlement, not off their pay."
                              />
                            </th>
                            <th className="rff-r">
                              <HeaderTip label="Gas card" tip="Money the company put on the gas card for this period. Confirmed weeks only." />
                            </th>
                            <th className="rff-r">
                              <HeaderTip label="Paid by driver" tip="Cash the driver spent on fuel themselves (not the gas card). Confirmed weeks only." />
                            </th>
                            <th className="rff-r">
                              <HeaderTip
                                label="Driver fuel net"
                                tip="Paid by driver minus fuel taken off. Plus: the company owes the driver. Minus: the shortfall comes off their earnings."
                              />
                            </th>
                            <th>
                              <HeaderTip
                                label="Fuel status"
                                tip="Confirmed: the week's fuel is locked. In progress: the fuel check is open. Estimated: there is fuel but it isn't checked yet."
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
                      getKey={(row, idx) => `fuel-${format(row.periodStart, 'yyyy-MM-dd')}-${idx}`}
                      renderRow={(row) => (
                        <table className="rff-table table-fixed">
                          {fuelCols}
                          <tbody>
                            <tr className={fuelIsEstimate(row) ? 'bg-amber-50/40' : undefined}>
                              <td className="whitespace-nowrap font-medium">{formatPeriodLabel(row)}</td>
                              <td className="rff-r">{fuelCell(row)}</td>
                              <td className="rff-r">{finalMoney(row, row.fuelFleetShare)}</td>
                              <td className="rff-r">{finalMoney(row, row.fuelGasCardSpend)}</td>
                              <td className="rff-r">{finalMoney(row, row.fuelDriverSpend)}</td>
                              <td className="rff-r">{fuelNetCell(row)}</td>
                              <td>{fuelStatusChip(row)}</td>
                            </tr>
                          </tbody>
                        </table>
                      )}
                    />
                  </>
                )}
              </div>
            </div>


            {expenseView === 'fuel' && periodData.some(fuelIsEstimate) && (
              <p className="rff-sub inline-flex items-center gap-2">
                <Info className="h-4 w-4" aria-hidden="true" />
                Amounts with ~ are estimated until the week&apos;s fuel is confirmed.
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function HeaderTip({ label, tip }: { label: string; tip: string }) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex cursor-help items-center gap-1">
            {label}
            <Info className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-[280px] text-xs">
          {tip}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
