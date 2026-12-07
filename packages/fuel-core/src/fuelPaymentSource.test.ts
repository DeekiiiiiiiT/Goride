import { describe, expect, it } from 'vitest';
import {
  companyPaidFromOf,
  fuelPaymentPartitionKind,
  fuelPaymentSourceDisplayLabel,
  isCashStyleFuelPaymentSource,
  isCompanyCashFuelEntry,
  isCompanyCashFuelPaymentSource,
  isGasCardFuelEntry,
  isOutOfPocketFuelEntry,
  resolveFuelPaymentSource,
} from './fuelPaymentSource.ts';

describe('F-6 payment partition', () => {
  it('company_card meta-only is gas card', () => {
    const e = { type: 'Manual_Entry', metadata: { paymentSource: 'company_card' } };
    expect(isGasCardFuelEntry(e)).toBe(true);
    expect(isOutOfPocketFuelEntry(e)).toBe(false);
    expect(fuelPaymentPartitionKind(e)).toBe('gas_card');
  });

  it('Cash + Card_Transaction is out of pocket (not silent gas card)', () => {
    const e = { type: 'Card_Transaction', paymentSource: 'Cash' };
    expect(resolveFuelPaymentSource('Cash').enum).toBe('Personal');
    expect(isGasCardFuelEntry(e)).toBe(false);
    expect(isOutOfPocketFuelEntry(e)).toBe(true);
    expect(fuelPaymentPartitionKind(e)).toBe('out_of_pocket');
  });

  it('Gas_Card Card_Transaction is gas card', () => {
    const e = { type: 'Card_Transaction', paymentSource: 'Gas_Card' };
    expect(fuelPaymentPartitionKind(e)).toBe('gas_card');
  });
});

describe('Company paid (Petty_Cash)', () => {
  it('is not driver money', () => {
    expect(isCashStyleFuelPaymentSource('Petty_Cash')).toBe(false);
    expect(isCashStyleFuelPaymentSource('petty_cash')).toBe(false);
    expect(isCashStyleFuelPaymentSource('Other')).toBe(false);
    expect(isCashStyleFuelPaymentSource('Personal')).toBe(true);
    expect(isCashStyleFuelPaymentSource('RideShare_Cash')).toBe(true);
  });

  it('is company cash; blank is not', () => {
    expect(isCompanyCashFuelPaymentSource('Petty_Cash')).toBe(true);
    expect(isCompanyCashFuelPaymentSource('Other')).toBe(true);
    expect(isCompanyCashFuelPaymentSource('')).toBe(false);
    expect(isCompanyCashFuelPaymentSource(null)).toBe(false);
    expect(isCompanyCashFuelPaymentSource('Gas_Card')).toBe(false);
  });

  it('manual petty fill is neither gas card nor out of pocket', () => {
    const e = { type: 'Fuel_Manual_Entry', paymentSource: 'Petty_Cash' };
    expect(isGasCardFuelEntry(e)).toBe(false);
    expect(isOutOfPocketFuelEntry(e)).toBe(false);
    expect(isCompanyCashFuelEntry(e)).toBe(true);
    expect(fuelPaymentPartitionKind(e)).toBe('company_cash');
  });

  it('meta-only petty on a Card_Transaction is still company cash', () => {
    const e = { type: 'Card_Transaction', metadata: { paymentSource: 'petty_cash' } };
    expect(isGasCardFuelEntry(e)).toBe(false);
    expect(fuelPaymentPartitionKind(e)).toBe('company_cash');
  });

  it('reads where the money came from; missing means petty cash', () => {
    expect(companyPaidFromOf({ metadata: { companyPaidFrom: 'owner' } })).toBe('owner');
    expect(companyPaidFromOf({ metadata: {} })).toBe('petty_cash');
    expect(companyPaidFromOf({})).toBe('petty_cash');
  });

  it('labels as Company paid', () => {
    expect(fuelPaymentSourceDisplayLabel('Petty_Cash')).toBe('Company paid');
    expect(fuelPaymentSourceDisplayLabel('Petty_Cash', { companyPaidFrom: 'owner' })).toBe('Company paid · Owner');
    expect(fuelPaymentSourceDisplayLabel('Petty_Cash', {})).toBe('Company paid · Petty cash');
  });
});
