/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { FuelWeekLockedReceipt } from './FuelWeekLockedReceipt';
import { sumCompanyPaidForReport } from '../../../utils/fuelPaidByDriver';

const basePeriod = {
  id: 'p1',
  label: 'Nov 30 – Dec 6, 2026',
  lockedAt: '2026-12-15T09:46:48Z',
  companyShare: 2376.1,
  driverShare: 123.9,
  netLeakage: 0,
} as any;

describe('locked fuel week money box', () => {
  it('counts money the owner paid themself and balances (30 Nov: J$500 driver + J$2,000 own pocket)', () => {
    render(
      <FuelWeekLockedReceipt
        period={{ ...basePeriod, totalSpend: 2500, gasCardSpend: 0, cashFromEarnings: 500 }}
        onBack={() => {}}
      />,
    );
    expect(screen.queryByText(/Numbers don.t balance/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /See how we got this/ }));
    expect(screen.getByTestId('fuel-why-company-paid')).toHaveTextContent('2,000');
  });

  it('keeps old weeks with no payer split as all gas card', () => {
    render(
      <FuelWeekLockedReceipt
        period={{ ...basePeriod, totalSpend: 2500, gasCardSpend: 0, cashFromEarnings: 0 }}
        onBack={() => {}}
      />,
    );
    expect(screen.queryByText(/Numbers don.t balance/)).toBeNull();
  });
});

describe('sumCompanyPaidForReport', () => {
  it('adds petty cash / own-pocket fills, not card or driver cash', () => {
    const report = { driverId: 'd1', weekStart: '2026-11-30', weekEnd: '2026-12-06', vehicleId: 'v1' } as any;
    const entries = [
      { id: 'a', date: '2026-11-30', amount: 500, driverId: 'd1', vehicleId: 'v1', paymentSource: 'rideshare_cash', type: 'Reimbursement', metadata: { paymentSource: 'rideshare_cash' } },
      { id: 'b', date: '2026-12-05', amount: 2000, driverId: 'd1', vehicleId: 'v1', paymentSource: 'petty_cash', type: 'Fuel_Manual_Entry', metadata: { paymentSource: 'petty_cash' } },
    ] as any[];
    const ctx = { vehicles: [{ id: 'v1', currentDriverId: 'd1' }] as any[], driverByEntryId: new Map([['a', 'd1'], ['b', 'd1']]) };
    expect(sumCompanyPaidForReport(entries, report, [], ctx)).toBe(2000);
  });
});
