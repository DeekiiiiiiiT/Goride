import { describe, expect, it } from 'vitest';
import {
  aggregateProposedFuelByDriverWeek,
  estimateResidualAfterProposedFuel,
  impactFromPeriodAndProposedFuel,
  residualBalanceLabel,
} from './fuelFinalizeSettlementImpact';

const basePeriod = {
  periodAnchor: '2026-08-10',
  driverShare: 25166.52,
  fuelDeduction: 1000,
  fuelFleetShare: 10000,
  cashCollected: 39687.76,
  cashReturned: 0,
  cashWrittenOff: 0,
  tollCashSpend: 0,
  tollChargedToDriver: 0,
  settlementPaid: 3876.51,
  settlementAmount: 0,
};

describe('fuelFinalizeSettlementImpact', () => {
  it('labels residual direction for ops', () => {
    expect(residualBalanceLabel(2839.97)).toContain('Fleet owes');
    expect(residualBalanceLabel(-200)).toContain('Driver owes');
    expect(residualBalanceLabel(0)).toContain('Settled');
  });

  it('flags paid week when driver-paid fuel changes the residual', () => {
    const before = estimateResidualAfterProposedFuel(basePeriod, {
      fuelDeduction: 1000,
      fuelFleetShare: 10000,
      driverPaidFuel: 0,
    });
    const gasCardOnly = estimateResidualAfterProposedFuel(basePeriod, {
      fuelDeduction: 1000,
      fuelFleetShare: 24652.07,
      driverPaidFuel: 0,
    });
    expect(gasCardOnly).toBeCloseTo(before, 2);
    const after = estimateResidualAfterProposedFuel(basePeriod, {
      fuelDeduction: 1000,
      fuelFleetShare: 24652.07,
      driverPaidFuel: 8000,
    });
    expect(after).toBeGreaterThan(before + 0.01);

    const impact = impactFromPeriodAndProposedFuel(
      { ...basePeriod, settlementAmount: before },
      { fuelDeduction: 1000, fuelFleetShare: 24652.07, driverPaidFuel: 8000 },
      'driver-1',
    );
    expect(impact).not.toBeNull();
    expect(impact!.settlementPaid).toBe(3876.51);
    expect(impact!.afterResidual).toBeGreaterThan(impact!.beforeResidual);
  });

  it('does not flag unpaid weeks', () => {
    const impact = impactFromPeriodAndProposedFuel(
      { ...basePeriod, settlementPaid: 0, settlementAmount: 100 },
      { fuelDeduction: 3543.24, fuelFleetShare: 24652.07, driverPaidFuel: 0 },
      'driver-1',
    );
    expect(impact).toBeNull();
  });

  it('does not flag when residual is unchanged', () => {
    const residual = estimateResidualAfterProposedFuel(basePeriod, {
      fuelDeduction: basePeriod.fuelDeduction,
      fuelFleetShare: basePeriod.fuelFleetShare,
    });
    const impact = impactFromPeriodAndProposedFuel(
      { ...basePeriod, settlementAmount: residual },
      {
        fuelDeduction: basePeriod.fuelDeduction,
        fuelFleetShare: basePeriod.fuelFleetShare,
      },
      'driver-1',
    );
    expect(impact).toBeNull();
  });

  it('aggregates multi-vehicle reports for one driver-week', () => {
    const map = aggregateProposedFuelByDriverWeek([
      {
        driverId: 'd1',
        weekStart: '2026-08-10',
        driverShare: 100,
        companyShare: 200,
      },
      {
        driverId: 'd1',
        weekStart: '2026-08-10',
        driverShare: 50,
        companyShare: 75,
      },
    ]);
    const row = map.get('d1|2026-08-10');
    expect(row?.fuelDeduction).toBe(150);
    expect(row?.fuelFleetShare).toBe(275);
    expect(row?.driverPaidFuel).toBe(0);
  });
});
