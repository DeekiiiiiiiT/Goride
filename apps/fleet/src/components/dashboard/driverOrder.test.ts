import { describe, expect, it } from 'vitest';
import { orderDrivers } from './driverOrder';

const d = (id: string, name: string, status = 'Active', vehicleId?: string) => ({ id, name, status, vehicleId });

describe('orderDrivers', () => {
  const sadiki = d('s', 'Sadiki Thomas');
  const indep = d('i', 'Indep Test Driver 2', 'Active', 'car-2');
  const kenny = d('k', 'Kenny Rattray', 'Active', 'car-1');
  const old = d('o', 'Aaron Old', 'Inactive', 'car-3');

  it('puts working drivers with trips first, then car, then no car, then inactive', () => {
    const out = orderDrivers([sadiki, old, indep, kenny], { tripsToday: { k: 4 } });
    expect(out.map((r) => r.id)).toEqual(['k', 'i', 's', 'o']);
  });

  it('more trips today goes higher', () => {
    const out = orderDrivers([kenny, indep], { tripsToday: { k: 2, i: 6 } });
    expect(out.map((r) => r.id)).toEqual(['i', 'k']);
  });

  it('cash owed or a car waiting for hand-over jumps to the top, even if inactive', () => {
    const out = orderDrivers([kenny, sadiki, old], {
      tripsToday: { k: 9 },
      cashOwed: { o: 2500 },
      awaitingHandover: new Set(['s']),
    });
    expect(out.map((r) => r.id)).toEqual(['o', 's', 'k']);
  });

  it('ties go by name A–Z and the input is not changed', () => {
    const a = d('a', 'zara', 'Active');
    const b = d('b', 'Andre', 'Active');
    const input = [a, b];
    expect(orderDrivers(input, {}).map((r) => r.id)).toEqual(['b', 'a']);
    expect(input.map((r) => r.id)).toEqual(['a', 'b']);
  });
});
