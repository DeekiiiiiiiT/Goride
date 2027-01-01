import { describe, expect, it } from 'vitest';
import { weeksStillOff } from './payoutBackfillCheck';

describe('weeksStillOff', () => {
  it('treats the June 15 gap as a missing payment, and ignores a collect reversal', () => {
    const off = weeksStillOff({
      weeks: [
        { week: '2026-06-15', settlementPaid: 6326.96 },
        { week: '2026-08-31', settlementPaid: 7795.71 },
      ],
      movements: [
        { week: '2026-06-15', kind: 'pay', status: 'posted', amount: 6326.96 },
        {
          week: '2026-06-15',
          kind: 'reverse',
          status: 'posted',
          amount: 2311.98,
          reversedKind: 'legacy_tx',
        },
        { week: '2026-08-31', kind: 'pay', status: 'posted', amount: 7795.71 },
        {
          week: '2026-08-31',
          kind: 'reverse',
          status: 'posted',
          amount: 1300,
          reversedKind: 'collect',
        },
      ],
      extraPays: [
        { week: '2026-06-15', amount: 2311.98, idempotencyKey: 'backfill-payout:d:2026-06-15:2311.98' },
      ],
    });
    expect(off).toEqual([]);
  });

  it('stays off if June 15 is given another reversal instead of the payment', () => {
    const off = weeksStillOff({
      weeks: [{ week: '2026-06-15', settlementPaid: 6326.96 }],
      movements: [
        { week: '2026-06-15', kind: 'pay', status: 'posted', amount: 6326.96 },
        {
          week: '2026-06-15',
          kind: 'reverse',
          status: 'posted',
          amount: 2311.98,
          reversedKind: 'legacy_tx',
        },
      ],
      extraPays: [],
    });
    expect(off[0]?.gap).toBeCloseTo(-2311.98, 2);
  });
});
