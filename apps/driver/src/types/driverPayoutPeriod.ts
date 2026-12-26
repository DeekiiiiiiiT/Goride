/** Shared types for Cash Settlement — aligned with fleet PayoutPeriodRow. */

export type PayoutStatus = 'Finalized' | 'Awaiting Cash' | 'Awaiting Tolls' | 'Pending';

export interface CashPaidBreakdown {
  allocatedPayments: number;
  tollCredits: number;
  fuelCreditsInCashPaid: number;
  fifoPayments: number;
  surplusPayments: number;
}

export interface PayoutPeriodRow {
  periodStart: Date;
  periodEnd: Date;
  grossRevenue: number;
  driverSharePercent: number;
  driverShare: number;
  tollExpenses: number;
  tollReconciled: number;
  tollUnreconciled: number;
  disputeRefundMatched: number;
  disputeRefundUnmatched: number;
  fuelDeduction: number;
  fuelCredits: number;
  totalDeductions: number;
  expenseDeductions: number;
  netPayout: number;
  isFinalized: boolean;
  /** The fleet closed this week: nothing can be paid on it any more. */
  isClosed?: boolean;
  isEstimate?: boolean;
  tripCount: number;
  tierName: string;
  cashOwed: number;
  cashPaid: number;
  cashBalance: number;
  /** Physical passenger cash only — context, never shown as Outstanding. */
  passengerCash?: number;
  cashTollWash?: number;
  personalTollCharge?: number;
  cashWrittenOff?: number;
  settlementPaid?: number;
  /** Saved week balance. A finished week shows this, not a second calculation. */
  settlementAmount?: number;
  /** Signed corrections. Positive means the company owes more. */
  postedAdjustments?: number;
  /** Cash brought forward from a prior closed week. */
  openingCashCustody?: number;
  /** Set when this week's after-share balance was carried to a later week (week Monday). */
  custodyTransferredTo?: string;
  bankSettled: number;
  status: PayoutStatus;
  cashPaidBreakdown?: CashPaidBreakdown;
}

/** Server period projection shape from GET /driver-financial-periods. */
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
  /** Fuel week status from the server (finalized / pending / in_progress / n/a). */
  fuelStatus?: string;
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
  settlementStatus: string;
  payoutStatus: string;
  tollStatus: string;
  metadata?: Record<string, unknown>;
};
