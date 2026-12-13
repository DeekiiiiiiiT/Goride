/**
 * Shared weekly driver financial periods — one React Query key for
 * Expenses / Settlement / Payout / Reconciliation invalidation.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { endOfWeek, parseISO } from 'date-fns';
import type { CashWeekData } from '../utils/cashSettlementCalc';
import { ymdToLocalDate } from '../utils/timezoneDisplay';
import { api } from '../services/api';
import type { PayoutPeriodRow, PayoutStatus } from '../types/driverPayoutPeriod';
import { DRIVER_FINANCIAL_STALE_MS } from './useDriverFinancialBundle';
import { resolvePeriodTollCashWash } from '../utils/periodTollCashSpend';
import { STATUS_CASH_HELD_EPS, STATUS_SETTLED_EPS } from '@roam/finance-core';

export const DRIVER_FINANCIAL_PERIODS_KEY = 'driverFinancialPeriods';

export type DriverFinancialPeriodClient = {
  id?: string;
  driverId: string;
  periodAnchor: string;
  periodEnd: string;
  timezone?: string;
  status: 'open' | 'closed' | 'reopened' | string;
  tollSpend: number;
  tollCashSpend: number;
  tollTagSpend: number;
  tollReimbursed: number;
  tollChargedToDriver: number;
  tollUnmatchedCount: number;
  tollReconciledCount: number;
  tollWorkflowActionable: number;
  disputeRefundMatched: number;
  disputeRefundUnmatched: number;
  fuelDriverSpend: number;
  fuelGasCardSpend: number;
  fuelDeduction: number;
  fuelFleetShare: number;
  fuelNetPay: number;
  fuelFinalized: boolean;
  /** n/a | pending | in_progress | finalized — from fuel_reconciliation_period lock */
  fuelStatus: string;
  earningsGross: number;
  driverShare: number;
  fleetShare: number;
  driverSharePercent: number;
  tripCount: number;
  tierId?: string | null;
  tierName?: string | null;
  cashCollected: number;
  cashReturned: number;
  cashWrittenOff: number;
  settlementPaid: number;
  cashStillHeld: number;
  settlementAmount: number;
  payoutNet: number;
  /** A-3: preferred when API dual-writes minors (client may ignore if majors already remapped). */
  settlementAmountMinor?: number;
  payoutNetMinor?: number;
  cashStillHeldMinor?: number;
  settlementStatus: string;
  payoutStatus: string;
  tollStatus: string;
  tipsPaidToDriver?: number;
  tipsWithheld?: number;
  sourceEventHash?: string;
  projectionVersion?: number;
  projectedAt?: string;
  metadata?: Record<string, unknown>;
  lines?: unknown[];
};

export function driverFinancialPeriodsQueryKey(driverId: string) {
  return [DRIVER_FINANCIAL_PERIODS_KEY, driverId] as const;
}

export function useDriverFinancialPeriods(driverId: string, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: driverFinancialPeriodsQueryKey(driverId),
    queryFn: async (): Promise<DriverFinancialPeriodClient[]> => {
      const res = await api.getDriverFinancialPeriods(driverId);
      return Array.isArray(res?.data) ? (res.data as DriverFinancialPeriodClient[]) : [];
    },
    enabled: options?.enabled !== false && Boolean(driverId),
    staleTime: DRIVER_FINANCIAL_STALE_MS,
  });
}

/** Invalidate after toll/fuel/earnings/cash mutations so all four tabs refresh together. */
export function useInvalidateDriverFinancialPeriods() {
  const qc = useQueryClient();
  return (driverId?: string) => {
    if (driverId) {
      return qc.invalidateQueries({ queryKey: driverFinancialPeriodsQueryKey(driverId) });
    }
    return qc.invalidateQueries({ queryKey: [DRIVER_FINANCIAL_PERIODS_KEY] });
  };
}

function mapPayoutStatus(p: DriverFinancialPeriodClient): PayoutStatus {
  const s = String(p.payoutStatus || '').toLowerCase();
  // Do not map settlement_status=overpaid → Overpaid as primary payout state
  // (overpay is a badge; direction comes from residual / payout_status).
  if (s === 'finalized') return 'Finalized';
  if (s === 'awaiting_cash') return 'Awaiting Cash';
  if (s === 'awaiting_tolls') return 'Awaiting Tolls';
  const tollsClear =
    (String(p.tollStatus || '').toLowerCase() === 'reconciled' ||
      String(p.tollStatus || '').toLowerCase() === 'n/a') &&
    Number(p.tollWorkflowActionable || 0) === 0 &&
    Number(p.tollUnmatchedCount || 0) === 0;
  const force =
    !!(p.metadata as any)?.forceRelease?.at || !!(p.metadata as any)?.forceReleasedAt;
  const fuelLocked = periodFuelWeekLocked(p);
  if (fuelLocked && (tollsClear || force)) {
    return Number(p.cashStillHeld) > STATUS_CASH_HELD_EPS ? 'Awaiting Cash' : 'Finalized';
  }
  if (fuelLocked && !tollsClear) return 'Awaiting Tolls';
  return 'Pending';
}

/** True only when Consumption Reconciliation week is locked (fuelStatus), not money-posted events. */
export function periodFuelWeekLocked(p: DriverFinancialPeriodClient): boolean {
  const fs = String(p.fuelStatus || '').toLowerCase();
  if (fs === 'finalized') return true;
  if (fs === 'n/a' || fs === 'pending' || fs === 'in_progress') return false;
  return !!p.fuelFinalized;
}

function periodMoneyUnlocked(p: DriverFinancialPeriodClient): boolean {
  const tollsClear =
    (String(p.tollStatus || '').toLowerCase() === 'reconciled' ||
      String(p.tollStatus || '').toLowerCase() === 'n/a') &&
    Number(p.tollWorkflowActionable || 0) === 0 &&
    Number(p.tollUnmatchedCount || 0) === 0;
  const force =
    !!(p.metadata as any)?.forceRelease?.at || !!(p.metadata as any)?.forceReleasedAt;
  return (periodFuelWeekLocked(p) && tollsClear) || force;
}

/** Build Settlement/Payout weekly rows directly from the shared period projection. */
export function periodsToPayoutPeriodRows(
  periods: DriverFinancialPeriodClient[] | undefined | null,
): PayoutPeriodRow[] {
  if (!periods?.length) return [];
  return [...periods]
    .sort((a, b) => String(b.periodAnchor).localeCompare(String(a.periodAnchor)))
    .map((p) => {
      const periodStart = parseISO(`${String(p.periodAnchor).slice(0, 10)}T00:00:00`);
      const periodEnd = parseISO(`${String(p.periodEnd).slice(0, 10)}T23:59:59`);
      const driverShare = Number(p.driverShare) || 0;
      const fuelDeduction = Number(p.fuelDeduction) || 0;
      const fuelCredits = Number(p.fuelFleetShare) || 0;
      const passengerCash = Number(p.cashCollected) || 0;
      const cashPaid = Number(p.cashReturned) || 0;
      const cashWrittenOff = Number(p.cashWrittenOff) || 0;
      const settlementPaid = Number(p.settlementPaid) || 0;
      const tollPersonal = Number(p.tollChargedToDriver) || 0;
      const cashTollWash = resolvePeriodTollCashWash(p);
      const netPayout = Number(p.payoutNet) || 0;
      const fc =
        p.metadata && typeof p.metadata.financeCore === 'object'
          ? (p.metadata.financeCore as Record<string, unknown>)
          : {};
      const postedAdjustments = Math.round((Number(fc.postedAdjustments) || 0) * 100) / 100;
      const openingCashCustody = Math.round(Math.max(0, Number(fc.openingCashCustody) || 0) * 100) / 100;
      const savedSettlement = Number(p.settlementAmount);
      const cashBalance = Math.round((passengerCash - cashPaid) * 100) / 100;
      const expenseDeductions = Math.round((fuelDeduction + tollPersonal) * 100) / 100;

      return {
        periodStart,
        periodEnd,
        grossRevenue: Number(p.earningsGross) || 0,
        driverSharePercent: Number(p.driverSharePercent) || 0,
        driverShare,
        tollExpenses: tollPersonal,
        tollReconciled: Number(p.tollReconciledCount) || 0,
        tollUnreconciled: Number(p.tollUnmatchedCount) || 0,
        disputeRefundMatched: Number(p.disputeRefundMatched) || 0,
        disputeRefundUnmatched: Number(p.disputeRefundUnmatched) || 0,
        fuelDeduction,
        fuelCredits,
        totalDeductions: fuelDeduction,
        expenseDeductions,
        netPayout,
        isFinalized: periodMoneyUnlocked(p),
        isEstimate: !periodMoneyUnlocked(p),
        tripCount: Number(p.tripCount) || 0,
        tierName: p.tierName || 'Default',
        cashOwed: passengerCash,
        cashPaid,
        cashBalance,
        passengerCash,
        cashTollWash,
        personalTollCharge: tollPersonal,
        cashWrittenOff,
        settlementPaid,
        settlementAmount: Number.isFinite(savedSettlement) ? Math.round(savedSettlement * 100) / 100 : undefined,
        postedAdjustments,
        openingCashCustody,
        tipsPaidToDriver: Number(p.tipsPaidToDriver) || Number((p.metadata as any)?.financeCore?.tipsPaidToDriver) || 0,
        tipsWithheld: Number(p.tipsWithheld) || Number((p.metadata as any)?.financeCore?.tipsWithheld) || 0,
        fleetShare: Number(p.fleetShare) || 0,
        bankSettled: 0,
        status: mapPayoutStatus(p),
        cashPaidBreakdown: {
          allocatedPayments: cashPaid,
          tollCredits: 0,
          fuelCreditsInCashPaid: 0,
          fifoPayments: 0,
          surplusPayments: 0,
        },
      };
    });
}

/**
 * @deprecated Prefer periodsToPayoutPeriodRows — kept for daily/monthly fallback overlays.
 * Overlay shared-period toll/fuel fields onto weekly payout rows (Monday anchors).
 */
export function overlaySharedPeriodsOntoPayoutRows<T extends {
  periodStart: Date;
  tollExpenses: number;
  tollReconciled: number;
  tollUnreconciled: number;
  disputeRefundMatched: number;
  disputeRefundUnmatched: number;
  fuelDeduction: number;
  fuelCredits: number;
  personalTollCharge?: number;
  cashTollWash?: number;
  isFinalized: boolean;
  driverShare?: number;
  grossRevenue?: number;
  netPayout?: number;
  cashOwed?: number;
  cashPaid?: number;
  cashBalance?: number;
  passengerCash?: number;
  tripCount?: number;
  driverSharePercent?: number;
  tierName?: string;
}>(rows: T[], periods: DriverFinancialPeriodClient[] | undefined | null): T[] {
  if (!periods?.length || !rows.length) return rows;
  const byAnchor = new Map<string, DriverFinancialPeriodClient>();
  for (const p of periods) {
    const a = String(p.periodAnchor || '').slice(0, 10);
    if (a) byAnchor.set(a, p);
  }
  return rows.map((row) => {
    const key = [
      row.periodStart.getFullYear(),
      String(row.periodStart.getMonth() + 1).padStart(2, '0'),
      String(row.periodStart.getDate()).padStart(2, '0'),
    ].join('-');
    const p = byAnchor.get(key);
    if (!p) return row;
    const passengerCash = Number(p.cashCollected) || 0;
    const cashPaid = Number(p.cashReturned) || 0;
    return {
      ...row,
      tollExpenses: Number(p.tollChargedToDriver) || 0,
      tollReconciled: Number(p.tollReconciledCount) || 0,
      tollUnreconciled: Number(p.tollUnmatchedCount) || 0,
      disputeRefundMatched: Number(p.disputeRefundMatched) || 0,
      disputeRefundUnmatched: Number(p.disputeRefundUnmatched) || 0,
      personalTollCharge: Number(p.tollChargedToDriver) || 0,
      cashTollWash: resolvePeriodTollCashWash(p),
      cashWrittenOff: Number(p.cashWrittenOff) || 0,
      settlementPaid: Number(p.settlementPaid) || 0,
      fuelDeduction: Number.isFinite(Number(p.fuelDeduction)) ? Number(p.fuelDeduction) : row.fuelDeduction,
      fuelCredits: Number.isFinite(Number(p.fuelDriverSpend)) ? Number(p.fuelDriverSpend) : row.fuelCredits,
      isFinalized: periodMoneyUnlocked(p) ? true : row.isFinalized,
      driverShare: Number.isFinite(Number(p.driverShare)) ? Number(p.driverShare) : row.driverShare,
      grossRevenue: Number.isFinite(Number(p.earningsGross)) ? Number(p.earningsGross) : row.grossRevenue,
      netPayout: Number.isFinite(Number(p.payoutNet)) ? Number(p.payoutNet) : row.netPayout,
      cashOwed: passengerCash,
      cashPaid,
      cashBalance: Math.round((passengerCash - cashPaid) * 100) / 100,
      passengerCash,
      tripCount: Number.isFinite(Number(p.tripCount)) ? Number(p.tripCount) : row.tripCount,
      driverSharePercent: Number.isFinite(Number(p.driverSharePercent))
        ? Number(p.driverSharePercent)
        : row.driverSharePercent,
      tierName: p.tierName || row.tierName,
    };
  });
}

/**
 * Cash Wallet week status from passenger cash, cash returned and cash written off.
 * A write-off settles the week (nothing left to collect) but is never counted as cash returned.
 */
export function cashWeekStatus(
  amountOwed: number,
  amountPaid: number,
  writtenOff = 0,
): CashWeekData['status'] {
  const settled = amountPaid + Math.max(0, writtenOff);
  if (amountOwed === 0 && settled === 0) return 'No Activity';
  if (amountPaid > amountOwed + STATUS_SETTLED_EPS) return 'Over-collected';
  if (settled >= amountOwed - STATUS_SETTLED_EPS) return 'Paid';
  if (settled > 0) return 'Partial';
  return 'Unpaid';
}

/** Cash still with the driver after returns and write-offs (never below zero from a write-off). */
function cashWeekBalance(amountOwed: number, amountPaid: number, writtenOff: number): number {
  const afterReturns = amountOwed - amountPaid;
  const afterWriteOff = afterReturns > 0 ? Math.max(0, afterReturns - Math.max(0, writtenOff)) : afterReturns;
  return Math.round(afterWriteOff * 100) / 100;
}

/**
 * Cash Wallet weeks built straight from the shared period projection.
 * Used when trips / CSV metrics are not loaded (e.g. a direct /drivers/<id>/wallet
 * link), so the wallet still lists every settlement week instead of J$0 / no weeks.
 * Most recent week first, same as computeWeeklyCashSettlement.
 */
export function cashWeeksFromPeriods(
  periods: DriverFinancialPeriodClient[] | undefined | null,
): CashWeekData[] {
  if (!periods?.length) return [];
  const seen = new Set<string>();
  const weeks: CashWeekData[] = [];
  for (const p of periods) {
    const anchor = String(p.periodAnchor || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(anchor) || seen.has(anchor)) continue;
    seen.add(anchor);
    const start = ymdToLocalDate(anchor);
    if (Number.isNaN(start.getTime())) continue;
    const end = endOfWeek(start, { weekStartsOn: 1 });
    const amountOwed = Number(p.cashCollected) || 0;
    const amountPaid = Number(p.cashReturned) || 0;
    const writtenOff = Number(p.cashWrittenOff) || 0;
    weeks.push({
      start,
      end,
      amountOwed,
      amountPaid,
      balance: cashWeekBalance(amountOwed, amountPaid, writtenOff),
      bankSettled: 0,
      status: cashWeekStatus(amountOwed, amountPaid, writtenOff),
      tripCount: Number(p.tripCount) || 0,
      cashTripCount: 0,
      isFromCsv: false,
      weeklyFuelCredits: 0,
      breakdown: {
        cashCollected: amountOwed,
        floatIssued: 0,
        allocatedPayments: amountPaid,
        fifoPayments: 0,
        surplusPayments: 0,
        tollExpenses: 0,
        fuelCredits: 0,
        tollCharges: 0,
        bankSettled: 0,
        uberCash: 0,
        nonUberTripCash: 0,
      },
    });
  }
  return weeks.sort((a, b) => b.start.getTime() - a.start.getTime());
}

/** Overlay Cash Wallet weeks with persisted projection passenger cash (Phase 4). */
export function overlayCashWeeksFromPeriods<T extends {
  start: Date;
  amountOwed: number;
  amountPaid: number;
  balance: number;
  status?: CashWeekData['status'];
  breakdown: { cashCollected: number };
}>(weeks: T[], periods: DriverFinancialPeriodClient[] | undefined | null): T[] {
  if (!periods?.length || !weeks.length) return weeks;
  const byAnchor = new Map<string, DriverFinancialPeriodClient>();
  for (const p of periods) {
    const a = String(p.periodAnchor || '').slice(0, 10);
    if (a) byAnchor.set(a, p);
  }
  return weeks.map((week) => {
    const key = [
      week.start.getFullYear(),
      String(week.start.getMonth() + 1).padStart(2, '0'),
      String(week.start.getDate()).padStart(2, '0'),
    ].join('-');
    const p = byAnchor.get(key);
    if (!p) return week;
    const amountOwed = Number(p.cashCollected) || 0;
    const amountPaid = Number(p.cashReturned) || 0;
    const writtenOff = Number(p.cashWrittenOff) || 0;
    return {
      ...week,
      amountOwed,
      amountPaid,
      balance: cashWeekBalance(amountOwed, amountPaid, writtenOff),
      // Status follows the overlaid numbers (the trip-built status can disagree with them).
      ...('status' in week ? { status: cashWeekStatus(amountOwed, amountPaid, writtenOff) } : {}),
      breakdown: { ...week.breakdown, cashCollected: amountOwed },
    };
  });
}
