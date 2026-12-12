import { describe, expect, it } from 'vitest';
import { buildDailyCostBreakdown } from './vehicleAnalyticsAggregates';

const period = { startYmd: '2026-08-10', endYmd: '2026-08-10' } as never;

describe('buildDailyCostBreakdown fuel offsets', () => {
  it('takes driver share off and puts a reinstated share back', () => {
    const events = [
      { eventType: 'fuel_expense', date: '2026-08-10', netAmount: 2000, direction: 'outflow' },
      // v1 share 352.06 taken off, then put back on reset
      { eventType: 'fuel_charge_offset', date: '2026-08-10', netAmount: 352.06, direction: 'inflow' },
      { eventType: 'fuel_charge_offset', date: '2026-08-10', netAmount: 352.06, direction: 'outflow' },
      // v2 share 251.33 is the live one
      { eventType: 'fuel_charge_offset', date: '2026-08-10', netAmount: 251.33, direction: 'inflow' },
    ];
    const [day] = buildDailyCostBreakdown([], events, period);
    expect(day.fuel).toBeCloseTo(1748.67, 2);
  });
});
