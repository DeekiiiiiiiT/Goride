import { describe, expect, it } from 'vitest';
import { FUEL_COLUMNS, checkChip, matchSearch, paidBy, pricePerL, tankLabel, weekOf } from './fuelTabModel';

describe('fuel tab helpers', () => {
  it('names who paid', () => {
    expect(paidBy({ paymentSource: 'Gas_Card' } as never)?.label).toBe('Gas card');
    expect(paidBy({ paymentSource: 'Petty_Cash' } as never)?.label).toBe('Company paid');
    expect(paidBy({ paymentSource: undefined } as never)).toBeNull();
  });
  it('full tank vs top-up', () => {
    expect(tankLabel({ entryMode: 'Anchor' })).toBe('Full tank');
    expect(tankLabel({ entryMode: 'Floating' })).toBe('Top-up');
    expect(tankLabel({ entryMode: null })).toBeNull();
  });
  it('flagged fills need a look', () => {
    expect(checkChip({ auditStatus: 'Flagged' } as never)?.label).toBe('Needs a look');
    expect(checkChip({ isFlagged: true } as never)?.label).toBe('Needs a look');
  });
  it('price per litre falls back to amount / litres', () => {
    expect(pricePerL({ amount: -4240, liters: 20 } as never)).toBe('J$212.00 / L');
    expect(pricePerL({ amount: 100, liters: 0 } as never)).toBe('—');
  });
  it('search picks one driver or one plate, else asks the server', () => {
    const d = [{ id: 'd1', name: 'Andre Clarke' }, { id: 'd2', name: 'Andre Brown' }];
    const v = [{ id: 'v1', plate: '5432 KX' }];
    expect(matchSearch('andre clarke', d, v)).toEqual({ driverId: 'd1' });
    expect(matchSearch('5432kx', d, v)).toEqual({ vehicleId: 'v1' });
    expect(matchSearch('andre', d, v)).toEqual({ search: 'andre' });
  });
  it('pay week runs Monday to Sunday', () => {
    expect(weekOf('2026-12-06')).toEqual({ start: '2026-11-30', end: '2026-12-06' });
    expect(weekOf('2026-11-30')).toEqual({ start: '2026-11-30', end: '2026-12-06' });
  });
  it('export price per litre matches the table when none is stored', () => {
    const col = FUEL_COLUMNS.find((c) => c.key === 'pricePerLiter')!;
    const ctx = { driverName: () => '', plate: () => '' };
    expect(col.csv({ amount: -2000, liters: 9.25 } as never, ctx)).toBe(216.22);
    expect(col.csv({ amount: -2000, liters: 0 } as never, ctx)).toBe('');
  });
});
