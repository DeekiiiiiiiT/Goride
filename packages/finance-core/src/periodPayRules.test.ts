import { describe, expect, it } from 'vitest';
import { periodMoneyUnlocked, periodPayStatus } from './periodPayRules.ts';

describe('periodPayRules (PAY-03: one rule for Fleet and Roam Driver)', () => {
  const fuelLocked = { fuelStatus: 'finalized', fuelFinalized: true };

  it('is not final while tolls are still open, even with fuel locked', () => {
    const p = { ...fuelLocked, tollStatus: 'pending', tollUnmatchedCount: 2, tollWorkflowActionable: 0 };
    expect(periodMoneyUnlocked(p)).toBe(false);
    expect(periodPayStatus(p)).toBe('Awaiting Tolls');
  });

  it('is final when fuel is locked and tolls are clear', () => {
    const p = { ...fuelLocked, tollStatus: 'reconciled', tollUnmatchedCount: 0, tollWorkflowActionable: 0, cashStillHeld: 0 };
    expect(periodMoneyUnlocked(p)).toBe(true);
    expect(periodPayStatus(p)).toBe('Finalized');
    expect(periodPayStatus({ ...p, cashStillHeld: 1200 })).toBe('Awaiting Cash');
  });

  it('a force release makes it final, and the status says so', () => {
    const p = { fuelStatus: 'pending', metadata: { forceRelease: { at: '2026-12-01' } } };
    expect(periodMoneyUnlocked(p)).toBe(true);
    expect(periodPayStatus(p)).toBe('Finalized');
  });

  it('pending fuel status wins over an old fuelFinalized flag', () => {
    expect(periodMoneyUnlocked({ fuelStatus: 'pending', fuelFinalized: true, tollStatus: 'n/a' })).toBe(false);
  });

  it('server payout status is used as given', () => {
    expect(periodPayStatus({ payoutStatus: 'awaiting_tolls', fuelStatus: 'finalized', tollStatus: 'reconciled' })).toBe('Awaiting Tolls');
  });
});
