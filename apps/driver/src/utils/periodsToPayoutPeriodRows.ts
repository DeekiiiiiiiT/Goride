/**
 * Map server driver_financial_periods → PayoutPeriodRow.
 * Same mapping as apps/fleet useDriverFinancialPeriods.periodsToPayoutPeriodRows (shared rules in finance-core).
 */

import { parseISO } from 'date-fns';
import { periodMoneyUnlocked, periodPayStatus, resolvePeriodTollCashWash } from '@roam/finance-core';
import type {
  DriverFinancialPeriodClient,
  PayoutPeriodRow,
  PayoutStatus,
} from '../types/driverPayoutPeriod';

function mapPayoutStatus(p: DriverFinancialPeriodClient): PayoutStatus {
  // Same rule as Roam Fleet (finance-core periodPayRules): final = fuel locked and tolls clear.
  return periodPayStatus(p);
}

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
      const fuelCredits = Number(p.fuelDriverSpend) || 0;
      const passengerCash = Number(p.cashCollected) || 0;
      const cashPaid = Number(p.cashReturned) || 0;
      const cashWrittenOff = Number(p.cashWrittenOff) || 0;
      const settlementPaid = Number(p.settlementPaid) || 0;
      const tollPersonal = Number(p.tollChargedToDriver) || 0;
      // Only toll cash that qualifies for credit, same as the saved settlement and Fleet (PAY-03).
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
        isClosed: p.status === 'closed',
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
        custodyTransferredTo: String(fc.custodyTransferredTo || '').trim() || undefined,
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
