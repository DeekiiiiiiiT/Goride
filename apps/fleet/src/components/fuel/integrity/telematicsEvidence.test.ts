import { describe, expect, it } from 'vitest';
import { kmDifferenceNeedsLook, minutesLabel, summarizeVehicleWeek, type TelematicsDay } from './telematicsEvidence';

const day = (d: Partial<TelematicsDay>): TelematicsDay => ({
  vehicleId: 'CAR1',
  day: '2026-12-01',
  trackerId: '60918244',
  distanceKm: 0,
  startOdometerKm: null,
  endOdometerKm: null,
  engineMinutes: 0,
  idleMinutes: 0,
  movingMinutes: 0,
  maxSpeedKmh: null,
  positions: 10,
  lastFixAt: null,
  ...d,
});

describe('summarizeVehicleWeek', () => {
  it('adds the week’s GPS days for one car and compares with fill odometers', () => {
    const w = summarizeVehicleWeek(
      'CAR1',
      [
        day({ day: '2026-12-01', distanceKm: 100.04, movingMinutes: 90, idleMinutes: 10, maxSpeedKmh: 80, lastFixAt: '2026-12-01T20:00:00Z' }),
        day({ day: '2026-12-03', distanceKm: 50, movingMinutes: 40, maxSpeedKmh: 95, lastFixAt: '2026-12-03T21:00:00Z' }),
        day({ day: '2026-12-09', distanceKm: 999 }),
        day({ vehicleId: 'CAR2', distanceKm: 777 }),
      ],
      [
        { vehicleId: 'CAR1', date: '2026-12-01', odometer: 10000 } as never,
        { vehicleId: 'CAR1', date: '2026-12-05', odometer: 10230 } as never,
        { vehicleId: 'CAR2', date: '2026-12-05', odometer: 1 } as never,
      ],
      '2026-12-01',
      '2026-12-07',
    );
    expect(w.gpsKm).toBe(150);
    expect(w.movingMinutes).toBe(130);
    expect(w.idleMinutes).toBe(10);
    expect(w.daysTracked).toBe(2);
    expect(w.maxSpeedKmh).toBe(95);
    expect(w.lastFixAt).toBe('2026-12-03T21:00:00Z');
    expect(w.fillOdometerKm).toBe(230);
    expect(w.differenceKm).toBe(80);
    expect(kmDifferenceNeedsLook(w)).toBe(true);
  });

  it('no difference when there are fewer than 2 odometer readings', () => {
    const w = summarizeVehicleWeek('CAR1', [day({ distanceKm: 40 })], [{ vehicleId: 'CAR1', date: '2026-12-02', odometer: 5 } as never], '2026-12-01', '2026-12-07');
    expect(w.fillOdometerKm).toBeNull();
    expect(w.differenceKm).toBeNull();
    expect(kmDifferenceNeedsLook(w)).toBe(false);
  });

  it('small differences are fine', () => {
    const w = summarizeVehicleWeek(
      'CAR1',
      [day({ distanceKm: 200 })],
      [
        { vehicleId: 'CAR1', date: '2026-12-01', odometer: 1000 } as never,
        { vehicleId: 'CAR1', date: '2026-12-06', odometer: 1210 } as never,
      ],
      '2026-12-01',
      '2026-12-07',
    );
    expect(w.differenceKm).toBe(10);
    expect(kmDifferenceNeedsLook(w)).toBe(false);
  });
});

describe('driving outside the fill span', () => {
  it('only compares GPS km from the first fill day to the last fill day', () => {
    const w = summarizeVehicleWeek(
      'CAR1',
      [
        day({ day: '2026-12-01', distanceKm: 80 }),
        day({ day: '2026-12-02', distanceKm: 100 }),
        day({ day: '2026-12-04', distanceKm: 100 }),
        day({ day: '2026-12-06', distanceKm: 300 }),
      ],
      [
        { vehicleId: 'CAR1', date: '2026-12-02T08:00:00', odometer: 10000 } as never,
        { vehicleId: 'CAR1', date: '2026-12-04T17:00:00', odometer: 10200 } as never,
      ],
      '2026-12-01',
      '2026-12-07',
    );
    expect(w.gpsKm).toBe(580);
    expect(w.gpsKmBetweenFills).toBe(200);
    expect(w.differenceKm).toBe(0);
    expect(kmDifferenceNeedsLook(w)).toBe(false);
  });
});

describe('minutesLabel', () => {
  it('reads plainly', () => {
    expect(minutesLabel(0)).toBe('0 min');
    expect(minutesLabel(40)).toBe('40 min');
    expect(minutesLabel(85)).toBe('1 h 25 min');
    expect(minutesLabel(120)).toBe('2 h');
  });
});
