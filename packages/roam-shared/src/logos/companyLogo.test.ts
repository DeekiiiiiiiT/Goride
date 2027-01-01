import { describe, expect, it } from 'vitest';
import { logoOf, plainName, type CompanyLogo } from './companyLogo';

const items: CompanyLogo[] = [
  { group: 'bank', name: 'Scotiabank', aliases: ['BNS'], logo: 'scotia.png' },
  { group: 'bank', name: 'Sagicor Bank', aliases: ['Sagicor'], logo: 'sagicor.png' },
  { group: 'bank', name: 'NCB', aliases: [], logo: null },
  { group: 'gas_station', name: 'First', aliases: [], logo: 'first.png' },
  { group: 'car_maker', name: 'Citroën', aliases: [], logo: 'citroen.png' },
];

describe('logoOf', () => {
  it('finds a company however its name was typed', () => {
    expect(logoOf(items, 'bank', 'Scotia bank ')).toBe('scotia.png');
    expect(logoOf(items, 'bank', 'Sagicor')).toBe('sagicor.png');
    expect(logoOf(items, 'car_maker', 'CITROEN')).toBe('citroen.png');
  });
  it('never gives another group or another company', () => {
    expect(logoOf(items, 'bank', 'First')).toBeNull();
    expect(logoOf(items, 'gas_station', 'First Global Bank')).toBeNull();
    expect(logoOf(items, 'bank', 'NCB')).toBeNull();
    expect(logoOf(items, 'bank', '')).toBeNull();
    expect(logoOf(undefined, 'bank', 'NCB')).toBeNull();
  });
  it('plain names keep numbers', () => expect(plainName('Lynk & Co 01')).toBe('lynkco01'));
});
