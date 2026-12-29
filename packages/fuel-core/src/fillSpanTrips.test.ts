import { describe, expect, it } from 'vitest';
import { resolveWeekFillSpan, tripsInWeekFillSpan } from './fillSpanTrips.ts';
import { FuelCalculationService } from './fuelCalculationService.ts';
import type { FuelEntry } from './fuelTypes.ts';

const week = { weekStart: '2026-12-21', weekEnd: '2026-12-27' };
const fill = (id: string, date: string, odometer: number) =>
  ({ id, date, odometer, liters: 10, amount: 2000, type: 'Reimbursement', vehicleId: 'car', driverId: 'd', paymentSource: 'RideShare_Cash' }) as FuelEntry;
const fills = [fill('a', '2026-12-22T08:39:24', 1100), fill('b', '2026-12-23T08:24:05', 1200), fill('c', '2026-12-25T20:39:57', 1300)];
const prior = { odometer: 1000, at: '2026-12-19T09:18:02' };
const trip = (id: string, requestTime: string, distance = 10) =>
  ({ id, date: requestTime, requestTime, distance, status: 'Completed', vehicleId: 'car', driverId: 'd', platform: 'Roam' });
const trips = [
  trip('before-prior-fill', '2026-12-19T13:00:00Z'), // 8:00 AM, before the 9:18 fill
  trip('sat-after-fill', '2026-12-19T22:06:00Z', 19.45),
  trip('in-week', '2026-12-22T14:16:29Z'),
  trip('after-last-fill', '2026-12-26T14:52:20Z'),
];
const ids = (rows: Array<{ id: string }>) => rows.map((t) => t.id);

describe('trips on the fill-to-fill span', () => {
  it('keeps jobs after the prior fill and drops jobs after the last fill', () => {
    const span = resolveWeekFillSpan(fills, prior);
    expect(span.chain.spanKm).toBe(300);
    expect(ids(tripsInWeekFillSpan(trips, span, week))).toEqual(['sat-after-fill', 'in-week']);
  });

  it('counts each job in one week only', () => {
    const next = resolveWeekFillSpan([fill('d', '2026-12-29T09:00:00', 1400)], { odometer: 1300, at: '2026-12-25T20:39:57' });
    expect(ids(tripsInWeekFillSpan(trips, next, { weekStart: '2026-12-28', weekEnd: '2027-01-03' }))).toEqual(['after-last-fill']);
  });

  it('falls back to the calendar week when the car has no prior fill', () => {
    expect(ids(tripsInWeekFillSpan(trips, resolveWeekFillSpan(fills, null), week))).toEqual(['in-week', 'after-last-fill']);
  });

  it('the driver week report counts a job done two days before the week, after the prior fill', () => {
    const [report] = FuelCalculationService.generateDriverFleetReport(
      [{ id: 'car', currentDriverId: 'd', licensePlate: 'CAR' }] as never,
      [{ id: 'd' }],
      new Date('2026-12-21T12:00:00'),
      new Date('2026-12-27T12:00:00'),
      trips as never,
      fills,
      [],
      [],
      new Map([['car', { deadheadKm: 0, personalKm: 0, tripKm: 0, priorOdometer: 1000, priorAt: prior.at }]]) as never,
    );
    expect(report.totalTripDistance).toBeCloseTo(29.45, 2);
  });
});
