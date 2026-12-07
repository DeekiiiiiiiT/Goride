/**
 * Business Finance DTOs — owner read-only views.
 * Does not feed settlement math.
 */

export type BusinessFinanceTab =
  | 'overview'
  | 'pnl'
  | 'cash-bank'
  | 'expenses'
  | 'budgets'
  | 'driver-balances'
  | 'workbench';

export type PeriodPreset =
  | 'today'
  | 'this_week'
  | 'last_week'
  | 'last_90_days'
  | 'this_month'
  | 'custom';

export type BusinessFinancePeriod = {
  preset: PeriodPreset;
  startYmd: string;
  endYmd: string;
};

export type PnLLineId =
  | 'gross'
  | 'platform_fees'
  | 'net_trip'
  | 'driver_commission'
  | 'fuel'
  | 'tolls'
  | 'maintenance'
  | 'fixed_overhead'
  | 'other_income'
  /** InDrive bonus credits — InDrive money on driver wallets. Shown, not fleet income. */
  | 'indrive_bonus_credits'
  | 'operating_expenses'
  | 'cash_write_offs'
  | 'driver_payouts'
  | 'operating_profit';

export type PnLLine = {
  id: PnLLineId | 'tolls_memo';
  label: string;
  /** null when not tracked yet — never display as $0 */
  amount: number | null;
  kind: 'total' | 'subtotal' | 'expense' | 'result' | 'memo';
  tracked?: boolean;
  /** Optional owner-facing caption under the label. */
  hint?: string;
};

export type PlatformSplitRow = {
  platform: string;
  gross: number;
  fees: number;
  net: number;
};

export type ServiceLineSplitRow = {
  serviceLine: 'rideshare' | 'rush_delivery';
  label: string;
  gross: number;
  fees: number;
  net: number;
};

/** Owner-facing Tolls accordion — same story as Toll Recon cards, P&L math. */
export type PnLTollBreakdown = {
  /** All tag/trip toll charges in the period (gross). */
  grossCharges: number;
  /** Cash-wash / personal / phantom / real refunds — already removed from fleet loss. */
  alreadyCovered: number;
  /** Posted Charge Driver amounts (wallet path; not double-counted in fleet loss). */
  chargedToDrivers: number;
  /** What hits the Tolls P&L line (unrecovered fleet loss). */
  fleetLoss: number;
};

/** Owner-facing Fuel accordion — Consumption Recon → Business Finance. */
export type PnLFuelBreakdown = {
  /** All fill spend in the period (gross fuel_expense). */
  grossSpend: number;
  /** Pump $ on the fleet gas card (when paymentSource is known). */
  gasCardSpend: number;
  /** Pump $ the driver paid in cash / fare cash (when paymentSource is known). */
  driverCashSpend: number;
  /** Pump $ the company paid in cash — petty cash or the owner's own money. Optional on old bundles. */
  companyCashSpend?: number;
  /** Driver-share offsets already removed from fleet loss. */
  alreadyCovered: number;
  /** Wallet fuel reimbursements to drivers (memo only; not netted into fleet loss). */
  reimbursedToDrivers: number;
  /** What hits the Fuel P&L line (unrecovered fleet loss). */
  fleetLoss: number;
};

export type BusinessFinancePnL = {
  lines: PnLLine[];
  operatingRatio: number | null;
  platformSplit: PlatformSplitRow[];
  /** Revenue segmented by service line (rideshare vs Rush delivery). */
  serviceLineSplit?: ServiceLineSplitRow[];
  coverageNote?: string;
  /** Tolls that were recovered (refund) or washed out (cash_wash/phantom/personal) — NOT a fleet loss, excluded from the Tolls expense line but shown for transparency. */
  tollsRecoveredWashed?: number;
  /** Collapsible Tolls detail for owners; omit when no toll activity in period. */
  tollBreakdown?: PnLTollBreakdown;
  /** Fuel already charged to drivers — excluded from Fuel expense line. */
  fuelRecoveredWashed?: number;
  /** Collapsible Fuel detail; omit when no fuel activity in period. */
  fuelBreakdown?: PnLFuelBreakdown;
};

export type BusinessFinanceOverview = {
  moneyIn: {
    grossEarnings: number;
    bankExpected: number;
    bankReceived: number;
    cashCollected: number;
    cashStillHeld: number;
    /** Overpayment the driver owes. Not cash they are carrying. */
    owedByDrivers?: number;
  };
  moneyOut: {
    fuel: number;
    tolls: number;
    maintenance: number;
    fixedOverhead: number;
    operatingExpenses: number;
    driverPayouts: number;
    /** Cash Wallet write-offs — company loss; never cash collected. */
    cashWrittenOff: number;
    platformFees?: number;
    driverCommission?: number;
    otherIncome?: number;
    /** Pump spend. Profit uses fleet cost, not this headline. */
    fuelSpend?: number;
    fleetFuelCost?: number;
  };
  /** Bank → platform wallet transfers (not an expense). */
  transfers: {
    bankToIndriveWallet: number;
    tagTopUps?: number;
  };
  courier?: {
    moneyIn: number;
    moneyOut: number;
  };
  agreement?: Array<{
    id: string;
    label: string;
    ok: boolean;
    difference: number;
    held?: boolean;
    pending?: string;
  }>;
  weekStatus?: 'Closed' | 'Open' | 'Unavailable';
  profit: {
    operatingProfit: number;
    operatingRatio: number | null;
    withheld?: boolean;
  };
  basis?: 'accrual' | 'cash';
  risks: {
    needsStatementWeeks: number;
    highCashDrivers: number;
    tollVarianceFlags: number;
    fuelVarianceFlags: number;
    /** Drivers with estimated InDrive wallet balance below short threshold. */
    walletShortDriverCount: number;
  };
  incompleteSources: string[];
};

export type CashBankSnapshot = {
  platformBank: {
    expected: number;
    received: number;
    variance: number;
    needsStatementWeeks: number;
  };
  driverCash: {
    totalStillHeld: number;
    topDebtors: Array<{ driverId: string; name: string; amount: number }>;
  };
  walletLoads: {
    periodLoads: number;
    shortDriverCount: number;
  };
  businessPayments: {
    periodOutflows: number;
    bankOrCardOutflows: number;
    cashOutflows: number;
    otherInflows: number;
  };
  incompleteSources: string[];
};

export type ExpenseCategoryId =
  | 'fuel'
  | 'toll'
  | 'maintenance'
  | 'insurance'
  | 'lease'
  | 'security'
  | 'software'
  | 'permits'
  | 'equipment'
  | 'other';

export type ExpenseCategorySummary = {
  id: ExpenseCategoryId;
  label: string;
  amount: number | null;
  tracked: boolean;
  deepLinkPage?: string;
  deepLinkLabel?: string;
  /** Short caption under the amount, e.g. "$X business-absorbed · $Y recovered/washed" */
  note?: string;
};

export type ExpenseRow = {
  id: string;
  dateYmd: string;
  category: string;
  description: string;
  amount: number;
  source: string;
};

export type ExpensesSnapshot = {
  categories: ExpenseCategorySummary[];
  rows: ExpenseRow[];
  rowCount?: number;
  incompleteSources: string[];
};

export type DriverBalanceRow = {
  driverId: string;
  name: string;
  cashStillHeld: number;
  companyOwes: number;
  bankSettled: 'pending' | 'confirmed' | 'unknown';
  weekLabel: string;
  periodAnchor: string;
  status: string;
  note?: string;
  owedByDriver?: number;
};

export type DriverBalancesSnapshot = {
  rows: DriverBalanceRow[];
  incompleteSources: string[];
  /** True when fetch capped at first N drivers */
  truncated?: boolean;
  truncateCap?: number;
};

export type BusinessFinanceBundle = {
  period: BusinessFinancePeriod;
  overview: BusinessFinanceOverview;
  pnl: BusinessFinancePnL;
  cashBank: CashBankSnapshot;
  expenses: ExpensesSnapshot;
  driverBalances: DriverBalancesSnapshot;
};
