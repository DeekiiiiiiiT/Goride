import { describe, expect, it } from 'vitest';
import { checkPeriodVsLedgerEvents } from './periodLedgerRecon.ts';

describe('periodLedgerRecon', () => {
  it('flags fuel_deduction drift vs events', () => {
    const drifts = checkPeriodVsLedgerEvents(
      {
        driver_id: 'd1',
        period_anchor: '2026-08-04',
        fuel_deduction: 500,
      },
      [{ event_type: 'fuel_deduction', amount_minor: 30000 }],
    );
    expect(drifts.some((d) => d.kind === 'ledger_fuel_deduction')).toBe(true);
  });

  it('counts the unexplained-km charge as part of the driver share', () => {
    const drifts = checkPeriodVsLedgerEvents(
      { driver_id: 'd1', period_anchor: '2026-08-04', fuel_deduction: 2400 },
      [
        { event_type: 'fuel_deduction', amount_minor: -40000 },
        { event_type: 'fuel_leftover_driver_share', amount_minor: -200000 },
      ],
    );
    expect(drifts).toEqual([]);
  });

  it('compares fares and tolls only when the week has such events', () => {
    const row = { driver_id: 'd1', period_anchor: '2026-12-07', earnings_gross: 72104.67, toll_spend: 3290, toll_reimbursed: 3140, toll_charged_to_driver: 270 };
    expect(checkPeriodVsLedgerEvents(row, [])).toEqual([]);
    expect(checkPeriodVsLedgerEvents(row, [{ event_type: 'fare_earning', amount_minor: 6000000 }]).map((d) => d.kind)).toEqual(['ledger_fare_earning']);
  });
});
