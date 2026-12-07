import { describe, expect, it } from 'vitest';
import { fuelFillEditRight, fuelFillLoggedFrom, fuelFillLockMessage } from './fuelFillEditRight.ts';

describe('fuelFillEditRight', () => {
  it('a fill typed into Fleet can be edited or deleted while its week is open', () => {
    expect(fuelFillEditRight({ type: 'Fuel_Manual_Entry', metadata: { entrySource: 'admin-manual' } })).toBe('edit_delete');
    expect(fuelFillEditRight({ metadata: { loggedFrom: 'fleet' } })).toBe('edit_delete');
    expect(fuelFillEditRight({ metadata: { source: 'Bulk Log' } })).toBe('edit_delete');
  });

  it('closing the week locks a Fleet fill', () => {
    expect(fuelFillEditRight({ metadata: { loggedFrom: 'fleet', finalizedByReport: 'd1_2026-11-30' } })).toBe('locked_week_closed');
    expect(fuelFillEditRight({ status: 'Finalized', metadata: { entrySource: 'admin-manual' } })).toBe('locked_week_closed');
  });

  it('driver app fills are always locked — even if office-edited before', () => {
    expect(fuelFillEditRight({ metadata: { loggedFrom: 'driver_app' } })).toBe('locked_driver_app');
    expect(fuelFillEditRight({ type: 'Manual_Entry', source: 'Driver Portal' })).toBe('locked_driver_app');
    expect(fuelFillEditRight({ metadata: { entrySource: 'admin-edit' } })).toBe('locked_driver_app');
    expect(fuelFillEditRight({ type: 'Reimbursement' })).toBe('locked_driver_app');
  });

  it('the server stamp wins over what the caller wrote', () => {
    expect(fuelFillLoggedFrom({ metadata: { loggedFrom: 'driver_app', entrySource: 'admin-manual' } })).toBe('driver_app');
  });

  it('reads the newer server source stamp', () => {
    expect(fuelFillLoggedFrom({ source: 'manual' })).toBe('fleet');
    expect(fuelFillLoggedFrom({ source: 'scan' })).toBe('driver_app');
    expect(fuelFillLoggedFrom({ source: 'card_statement' })).toBe('statement');
  });

  it('gas card statement rows are always locked', () => {
    expect(fuelFillEditRight({ type: 'Card_Transaction' })).toBe('locked_statement');
    expect(fuelFillEditRight({ metadata: { importSource: 'jaa_raw' } })).toBe('locked_statement');
    expect(fuelFillEditRight({ metadata: { jaaRowKind: 'fee' } })).toBe('locked_statement');
  });

  it('unknown authorship is never treated as office-typed', () => {
    expect(fuelFillEditRight({})).toBe('locked_driver_app');
    expect(fuelFillEditRight({ type: 'Fuel_Manual_Entry', source: 'Fuel Log', geofenceMetadata: { lat: 1 } })).toBe('locked_driver_app');
  });

  it('every lock has a plain reason; an open fill has none', () => {
    expect(fuelFillLockMessage('edit_delete')).toBe('');
    for (const r of ['locked_driver_app', 'locked_statement', 'locked_week_closed'] as const) {
      expect(fuelFillLockMessage(r).length).toBeGreaterThan(10);
    }
  });
});
