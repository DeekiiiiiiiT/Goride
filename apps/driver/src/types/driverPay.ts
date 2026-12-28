/** GET /fleet-ops/driver-pay-info. The full account number is only ever in memory, never saved on the phone. */
export type DriverPayNotice = {
  id: string;
  weeks: Array<{ week: string; owed: number }>;
  /** null = another amount than what was owed; the fleet reads it from the receipt. */
  amount: number | null;
  /** What the bank showed, once received. Absent from an older server. */
  arrived?: number | null;
  /** Kept money they counted on top of what they sent. */
  keptUsed?: number;
  sentOn: string;
  status: 'sent' | 'received' | 'not_received';
  reason: string | null;
  answeredAt: string | null;
  /** The driver opened this answer. */
  seen: boolean;
};
/** An open week the fleet is still reconciling. No amount: it can still move. */
export type PendingWeek = {
  week: string;
  /** It ended and the driver owes so far, so there will likely be something to pay. */
  toPay: boolean;
};
export type DriverPayInfo = {
  /** Weeks that ended, are reconciled, and still owe: the only ones that can be paid. */
  weeks: Array<{ week: string; owed: number }>;
  pendingWeeks: PendingWeek[];
  account: {
    accountName: string;
    bankName: string;
    branch: string;
    accountNumber: string;
    accountType: string;
    version: number;
    /** Only for 14 days after a change. */
    changedAt: string | null;
    isNew: boolean;
  } | null;
  code: string | null;
  kept: number;
  /** The part of `kept` not promised to a payment yet: it comes off the next one. */
  keptFree?: number;
  notices: DriverPayNotice[];
};

/** GET /fleet-ops/driver-bank-account: where the fleet pays this driver. The whole number never comes back. */
export type MyBankAccount = {
  accountName: string;
  bankName: string;
  branch: string;
  accountType: 'savings' | 'chequing' | null;
  last4: string | null;
  /** Goes back with a change, so an old screen can't save over a newer one. */
  seen: string;
};
