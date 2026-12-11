import { describe, expect, it } from 'vitest';
import {
  carRows,
  carTotals,
  changeIsGood,
  changePct,
  driverRows,
  emptyOps,
  fuelCarRows,
  fuelTotals,
  initials,
  allocateFuel,
  moneyOutLines,
  moneyOutParts,
  normaliseOps,
  type ReportBusinessSlice,
  type ReportOps,
} from './reportModel.ts';

function ops(): ReportOps {
  const o = emptyOps('2026-11-01', '2026-11-30');
  o.vehicles = [
    { id: '5404LK', plate: '5404LK', name: 'Toyota C-HR 2019', driverId: 'd1', trips: 412, moneyIn: 158900, km: 4820, fuelSpend: 39000, litres: 640, tollPasses: 71, tollPaid: 6100, tollRefunded: 2900, maintenance: 8200, jobs: 2, offRoadDays: 0 },
    { id: '9182HW', plate: '9182HW', name: 'Nissan Note 2017', driverId: 'd2', trips: 289, moneyIn: 104300, km: 3020, fuelSpend: 35000, litres: 574, tollPasses: 47, tollPaid: 4100, tollRefunded: 1300, maintenance: 16400, jobs: 2, offRoadDays: 4 },
    { id: '1505LM', plate: '1505LM', name: 'Honda Fit 2018', driverId: null, trips: 0, moneyIn: 0, km: 0, fuelSpend: 0, litres: 0, tollPasses: 0, tollPaid: 0, tollRefunded: 0, maintenance: 0, jobs: 0, offRoadDays: 0 },
  ];
  o.drivers = [
    { id: 'd1', name: 'Andre Clarke', vehicleId: '5404LK', trips: 412, moneyIn: 158900, driverShare: 41500, cashHandedIn: 62400, stillOwed: 0, fuel: 39000, tolls: 3200, weeksSettled: 4, weeks: 4 },
    { id: 'd2', name: 'Marlon Reid', vehicleId: '9182HW', trips: 289, moneyIn: 104300, driverShare: 26800, cashHandedIn: 38600, stillOwed: 7200, fuel: 35000, tolls: 2800, weeksSettled: 3, weeks: 4 },
  ];
  o.fuel.loggedSpend = 74000;
  o.fuel.litres = 1214;
  o.fuel.byPayment = { gasCard: 50000, cash: 20000, driverPaid: 4000 };
  return o;
}

describe('report model', () => {
  it('works out change against the period before', () => {
    expect(changePct(230700, 204800)).toBe(13);
    expect(changePct(100, 0)).toBeNull();
    expect(changeIsGood(3, false)).toBe(false); // costs up is bad
    expect(changeIsGood(-2, false)).toBe(true);
    expect(changeIsGood(8, true)).toBe(true);
  });

  it('car profit = money in minus the car own costs (tolls net of refunds), best first', () => {
    const rows = carRows({ current: ops(), compare: ops() });
    expect(rows[0]).toMatchObject({ plate: '5404LK', costs: 50400, profit: 108500, costPerKm: 10.46, driverName: 'Andre Clarke', profitChange: 0 });
    expect(rows[1]).toMatchObject({ plate: '9182HW', costs: 54200, profit: 50100 });
    expect(rows[2]).toMatchObject({ plate: '1505LM', costPerKm: null });
  });

  it('averages only the cars that worked', () => {
    const t = carTotals(ops());
    expect(t.activeCars).toBe(2);
    expect(t.profitPerCar).toBe(79300);
    expect(t.km).toBe(7840);
    expect(t.offRoadDays).toBe(4);
  });

  it('ranks drivers and shows the car plate', () => {
    const rows = driverRows({ current: ops(), compare: emptyOps() });
    expect(rows.map((r) => [r.name, r.plate, r.initials])).toEqual([
      ['Andre Clarke', '5404LK', 'AC'],
      ['Marlon Reid', '9182HW', 'MR'],
    ]);
    expect(rows[0].moneyInChange).toBeNull();
    expect(initials('Kenny Gregory Rattray')).toBe('KR');
  });

  it('fuel: payment split adds up to the logged spend', () => {
    const t = fuelTotals(ops());
    expect(t.gasCard + t.cash + t.driverPaid).toBe(t.spend);
    expect(t.kmPerLitre).toBe(6.5);
    expect(fuelCarRows(ops()).map((r) => [r.plate, r.kmPerLitre])).toEqual([
      ['5404LK', 7.5],
      ['9182HW', 5.3],
    ]);
  });

  it('money out parts drop empty types and sort biggest first', () => {
    const slice = {
      moneyOut: { fuel: 110400, tolls: 9100, maintenance: 31200, fixed: 15000, other: 0, total: 165700 },
    } as ReportBusinessSlice;
    expect(moneyOutParts(slice).map((p) => p.key)).toEqual(['fuel', 'maintenance', 'fixed', 'tolls']);
  });

  it('never crashes on a half-empty server answer', () => {
    const o = normaliseOps({ vehicles: [], fuel: { loggedSpend: 5 } });
    expect(o.fuel.byPayment).toEqual({ gasCard: 0, cash: 0, driverPaid: 0 });
    expect(o.maintenance.jobs).toEqual([]);
  });
});

describe('review fixes from the live check', () => {
  it('shares the business fuel between cars by logged fuel', () => {
    const o = ops();
    const a = allocateFuel(o, 37000); // logged 39,000 + 35,000 = 74,000
    expect(a.vehicles.map((v) => v.fuelSpend)).toEqual([19500, 17500, 0]);
    expect(allocateFuel(o, null)).toBe(o);
  });

  it('statement money-out lines always add up to the total', () => {
    const slice = {
      moneyOut: { fuel: 875787.83, tolls: 38790, maintenance: 179499.97, fixed: 17801.67, other: 394.84, total: 1112274.31 },
      categories: [{ kind: 'fixed', category: 'Insurance', amount: 113994.65 }],
    } as unknown as ReportBusinessSlice;
    const lines = moneyOutLines(slice);
    expect(Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100).toBe(1112274.31);
    expect(lines.some((l) => l.name === 'Insurance')).toBe(false);
  });

  it('shows a repeated maintenance rule once and counts it once', () => {
    const o = normaliseOps({
      maintenance: {
        overdueNow: 3,
        due: [
          { vehicleId: 'A', name: 'Brake pads', status: 'overdue', nextDueDate: '2026-11-25', daysOverdue: 1, kmOverdue: null, kmLeft: null },
          { vehicleId: 'A', name: 'Brake pads', status: 'overdue', nextDueDate: '2026-11-25', daysOverdue: 1, kmOverdue: null, kmLeft: null },
          { vehicleId: 'A', name: 'Tire Change', status: 'overdue', nextDueDate: '2026-01-06', daysOverdue: 1, kmOverdue: null, kmLeft: null },
        ],
      },
    });
    expect(o.maintenance.due).toHaveLength(2);
    expect(o.maintenance.overdueNow).toBe(2);
  });
});
