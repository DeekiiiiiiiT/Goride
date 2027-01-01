import { describe, expect, it } from 'vitest';
import { reconDriverSettlementBreakdown } from './reconDriverSettlementBreakdown';

describe('reconDriverSettlementBreakdown', () => {
  it('splits this week from posted corrections on the landing week', () => {
    const b = reconDriverSettlementBreakdown({
      settlementAmount: 32_879.43,
      metadata: {
        financeCore: {
          postedAdjustments: 40_192.43,
          correctionLines: [
            { sourceWeek: '2026-02-02', amount: 6_432.41, sentence: 'Fuel', kind: 'fuel_share' },
            { sourceWeek: '2026-01-19', amount: 5_208.2, sentence: 'Fuel', kind: 'fuel_share' },
          ],
        },
      },
    });
    expect(b).not.toBeNull();
    expect(b!.thisWeek).toBeCloseTo(-7_313, 1);
    expect(b!.correctionCount).toBe(2);
    expect(b!.correctionTotal).toBeCloseTo(40_192.43, 2);
  });

  it('returns null when there are no correction lines', () => {
    expect(reconDriverSettlementBreakdown({ settlementAmount: 100, metadata: {} })).toBeNull();
  });

  it('splits driver-owes landing week (WRA-62 Keron after carry)', () => {
    const b = reconDriverSettlementBreakdown({
      settlementAmount: -1_427.74,
      metadata: {
        financeCore: {
          postedAdjustments: -9_329.63,
          correctionLines: [
            {
              sourceWeek: '2026-02-02',
              amount: -9_355.13,
              sentence: 'Week of 2026-02-02: the rest of his balance, he owes $9355.13.',
              kind: 'carried_balance',
            },
          ],
        },
      },
    });
    expect(b).not.toBeNull();
    expect(b!.thisWeek).toBeCloseTo(7_901.89, 2);
    expect(b!.correctionTotal).toBeCloseTo(-9_329.63, 2);
  });
});