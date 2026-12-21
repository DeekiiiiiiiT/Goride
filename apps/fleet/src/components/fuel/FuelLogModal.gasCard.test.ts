/**
 * 21 Dec 2026: gas card fills come only from Roam's card statement — Fleet never offers
 * Gas Card for a new fill, only when editing an older fill already saved as one.
 */
import { describe, expect, it } from 'vitest';
import type { FuelEntry } from '../../types/fuel';
import { savedAsGasCardFill } from './FuelLogModal';

const fill = (p: Partial<FuelEntry>): FuelEntry => ({ id: 'f', date: '2026-12-15', amount: 5000, ...p } as FuelEntry);

describe('Known fill Paid By: no typed gas card', () => {
  it('a new fill never offers Gas Card', () => {
    expect(savedAsGasCardFill(null)).toBe(false);
    expect(savedAsGasCardFill(undefined)).toBe(false);
  });

  it('editing a cash fill does not offer Gas Card (15 Dec case)', () => {
    expect(savedAsGasCardFill(fill({ paymentSource: 'RideShare_Cash', metadata: { paymentSource: 'rideshare_cash' } } as Partial<FuelEntry>))).toBe(false);
    expect(savedAsGasCardFill(fill({ paymentSource: 'Personal' } as Partial<FuelEntry>))).toBe(false);
  });

  it('editing an older gas card fill still shows it, so it can be switched to cash', () => {
    expect(savedAsGasCardFill(fill({ paymentSource: 'Gas_Card' } as Partial<FuelEntry>))).toBe(true);
    expect(savedAsGasCardFill(fill({ metadata: { paymentSource: 'company_card' } } as Partial<FuelEntry>))).toBe(true);
  });
});
