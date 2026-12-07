// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { FuelEntry } from '../../../types/fuel';
import { resolvePaymentLogLabel } from './FuelTransactionsTable';

const fill = (paymentSource: string, metadata: Record<string, unknown> = {}) =>
  ({ id: 'f1', paymentSource, metadata: { paymentSource, ...metadata } }) as unknown as FuelEntry;

describe('resolvePaymentLogLabel', () => {
  it('shows company money as Company paid, not Cash', () => {
    expect(resolvePaymentLogLabel(fill('petty_cash', { companyPaidFrom: 'owner' }))).toBe('Company paid · Owner');
    expect(resolvePaymentLogLabel(fill('petty_cash'))).toBe('Company paid · Petty cash');
  });

  it('keeps driver cash and gas card as before', () => {
    expect(resolvePaymentLogLabel(fill('driver_cash'))).toBe('Cash');
    expect(resolvePaymentLogLabel(fill('rideshare_cash'))).toBe('Cash');
    expect(resolvePaymentLogLabel(fill('company_card'))).toBe('Gas Card');
    expect(resolvePaymentLogLabel(fill('company_card'), true)).toBe('Cash + Gas Card');
  });
});
