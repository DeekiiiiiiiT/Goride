import { formatJMD } from './formatJMD';

/** Settlement Week as listed in the Log Cash week picker. */
export type LogCashPeriodSummary = {
  amountOwed: number;
  amountPaid: number;
  balance: number;
  status: string;
};

const EPS = 0.005;

/**
 * Short line after the week in the Log Cash picker.
 * A week settled by a write-off (not by cash handed back) says so, never "Fully returned".
 */
export function logCashPeriodSublabel(period: LogCashPeriodSummary): string {
  if (period.status === 'Paid' || period.status === 'Over-collected') {
    const returnedAll = (Number(period.amountPaid) || 0) >= (Number(period.amountOwed) || 0) - EPS;
    return returnedAll ? 'Fully returned' : 'Settled (written off)';
  }
  if (period.balance > EPS) return `${formatJMD(period.balance, 2)} still held`;
  return 'No cash held';
}
