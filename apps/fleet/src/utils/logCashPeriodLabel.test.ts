import { describe, expect, it } from 'vitest';
import { logCashPeriodSublabel } from './logCashPeriodLabel';

describe('logCashPeriodSublabel', () => {
  it('says "Fully returned" only when the cash was handed back', () => {
    expect(logCashPeriodSublabel({ amountOwed: 5000, amountPaid: 5000, balance: 0, status: 'Paid' })).toBe('Fully returned');
    expect(logCashPeriodSublabel({ amountOwed: 5000, amountPaid: 6000, balance: -1000, status: 'Over-collected' })).toBe(
      'Fully returned',
    );
  });

  it('a week settled by a write-off says so', () => {
    expect(logCashPeriodSublabel({ amountOwed: 23010, amountPaid: 0, balance: 0, status: 'Paid' })).toBe(
      'Settled (written off)',
    );
    expect(logCashPeriodSublabel({ amountOwed: 5000, amountPaid: 2000, balance: 0, status: 'Paid' })).toBe(
      'Settled (written off)',
    );
  });

  it('open weeks keep the still-held amount', () => {
    expect(logCashPeriodSublabel({ amountOwed: 5000, amountPaid: 1000, balance: 4000, status: 'Partial' })).toMatch(
      /still held$/,
    );
    expect(logCashPeriodSublabel({ amountOwed: 0, amountPaid: 0, balance: 0, status: 'No Activity' })).toBe('No cash held');
  });
});
