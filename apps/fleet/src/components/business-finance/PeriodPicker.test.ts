import { describe, expect, it } from 'vitest';
import { periodFromRange } from './PeriodPicker';

describe('periodFromRange', () => {
  const today = '2026-12-14';
  it('reads a whole month link as Month, even the current month to its last day', () => {
    expect(periodFromRange('2026-12-01', '2026-12-31', today)).toMatchObject({ kind: 'month', from: '2026-12-01', fullTo: '2026-12-31' });
    expect(periodFromRange('2026-11-01', '2026-11-30', today)).toMatchObject({ kind: 'month' });
  });
  it('reads quarter and year links', () => {
    expect(periodFromRange('2026-07-01', '2026-09-30', today).kind).toBe('quarter');
    expect(periodFromRange('2025-01-01', '2025-12-31', today).kind).toBe('year');
  });
  it('anything else is Custom, as given', () => {
    expect(periodFromRange('2026-12-07', '2026-12-13', today)).toMatchObject({ kind: 'custom', from: '2026-12-07', to: '2026-12-13' });
  });
});
