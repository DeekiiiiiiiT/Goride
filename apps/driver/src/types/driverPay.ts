/** GET /fleet-ops/driver-pay-info. The full account number is only ever in memory, never saved on the phone. */
export type DriverPayNotice = {
  id: string;
  weeks: Array<{ week: string; owed: number }>;
  /** null = another amount than what was owed; the fleet reads it from the receipt. */
  amount: number | null;
  sentOn: string;
  status: 'sent' | 'received' | 'not_received';
  reason: string | null;
  answeredAt: string | null;
  /** The driver opened this answer. */
  seen: boolean;
};
export type DriverPayInfo = {
  /** Open weeks that ended and still owe. */
  weeks: Array<{ week: string; owed: number }>;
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
  notices: DriverPayNotice[];
};
