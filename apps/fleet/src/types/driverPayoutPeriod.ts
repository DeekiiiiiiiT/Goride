/** Shared types for Payout tab, Cash Wallet settlement, and period detail overlay. */

export type PayoutStatus =
  | 'Finalized'
  | 'Awaiting Cash'
  | 'Awaiting Tolls'
  | 'Pending';

/** Matches `CashWeekData.breakdown` fields used for drill-down display.
 * Note: tollCredits / fuelCreditsInCashPaid are informational — they are NOT
 * inside Cash Returned (amountPaid = allocated Log Cash only). */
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
  /** Uber support-case adjustments already linked to a real toll for this period. */
  disputeRefundMatched: number;
  /** Uber support-case adjustments still needing a manual match for this period. */
  disputeRefundUnmatched: number;
  fuelDeduction: number;
  fuelCredits: number;
  /** Payout-math deductions (may omit tag tolls in unified mode). */
  totalDeductions: number;
  /**
   * Driver take-home deductions for Settlement: fuel deduction + Charged to Driver.
   * Excludes gross plaza toll spend (cash wash / fleet after reconcile).
   */
  expenseDeductions: number;
  netPayout: number;
  /** True when a finalized fuel reconciliation report overlaps this period. */
  isFinalized: boolean;
  /**
   * Payout-only: fuel not locked — fuelDeduction/netPayout may be draft (or share-only).
   * Settlement must still treat Amount Due as locked until isFinalized.
   */
  isEstimate?: boolean;
  tripCount: number;
  tierName: string;
  cashOwed: number;
  cashPaid: number;
  cashBalance: number;
  /**
   * Physical passenger cash only (Uber payout_cash + InDrive/Roam trip cash).
   * Does not include float or personal tag charges.
   */
  passengerCash?: number;
  /**
   * Cash plaza tolls for the week (full amount) — credits Cash Still Held.
   * Independent of disposition personal/business flags.
   */
  cashTollWash?: number;
  /**
   * Charged to Driver — net Toll Charge wallet rows for the period (same as Expenses /
   * Toll Recon Charge Driver). Increases Cash Still Held; never pads Cash Returned.
   */
  personalTollCharge?: number;
  /**
   * Cash write-offs tagged to this Settlement Week — reduces still held; never cash returned.
   */
  cashWrittenOff?: number;
  /**
   * Cleared Driver Payouts tagged to this Settlement Week — reduces company-owes residual.
   */
  settlementPaid?: number;
  /** Saved week balance. A finished week shows this, not a second calculation. */
  settlementAmount?: number;
  /** Signed corrections. Positive means the company owes more. */
  postedAdjustments?: number;
  /** Cash brought forward from a prior closed week. */
  openingCashCustody?: number;
  /** Set when this week's after-share balance was carried to a later week (week Monday). */
  custodyTransferredTo?: string;
  /** Monthly view only: total of the saved weekly settlements in this month (PAY-07). */
  settlementFromWeeks?: { settlement: number; weeks: number; openWeeks: number };
  /** Tips paid to driver (quota met). */
  tipsPaidToDriver?: number;
  /** Tips withheld (quota miss) — fleet retained. */
  tipsWithheld?: number;
  /** Fleet commission share (includes retained tips when quota missed). */
  fleetShare?: number;
  /** Uber bank settled for the period — informational; never part of cash risk. */
  bankSettled: number;
  status: PayoutStatus;
  /** From weekly cash settlement — drives Cash Paid drill-down */
  cashPaidBreakdown?: CashPaidBreakdown;
}
