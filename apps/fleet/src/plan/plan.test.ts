import { describe, expect, it } from 'vitest';
import { addFeature, alwaysIn, listWords, removeFeature, rulesFor, type RuleFeature } from './featureRules';
import { planAllows, planOfPage, type PlanState } from './pageFeatures';
import { profitLine, profitWords } from '@roam/finance-core';
import { weekOf } from './WaitingWork';
import { bandsOf, stepsWrong } from '../admin/packages/PackagePrice';
import { dayWords, jmd, lidColours, mustFinish, packName, perVehicle, planName, weekWords } from './planLook';

const f = (key: string, needs: string[] = ['base'], partOf: string | null = null): RuleFeature => ({ key, needs, partOf, name: key });
const ALL = [f('base', []), f('fuel'), f('split_fill', [], 'fuel'), f('fuel_integrity', [], 'fuel'), f('tolls'), f('tag_pull', [], 'tolls'), f('driver_pay', ['fuel', 'tolls']), f('expenses'), f('bank_cards', ['expenses']),
  f('driver_transfer_check', ['driver_pay'], 'bank_cards'), f('statements', ['driver_pay', 'expenses', 'bank_cards'])];

describe('filling a package', () => {
  it('adds what a feature needs, with parts on and split fill off', () => {
    expect(addFeature(ALL, ['base'], 'driver_pay').sort()).toEqual(['base', 'driver_pay', 'fuel', 'fuel_integrity', 'tag_pull', 'tolls']);
  });
  it('leaves a part out when it needs something that is not there', () => {
    expect(addFeature(ALL, ['base'], 'bank_cards')).not.toContain('driver_transfer_check');
  });
  it('takes out everything that needed it', () => {
    const full = addFeature(ALL, ['base'], 'statements');
    expect(removeFeature(ALL, full, 'fuel').sort()).toEqual(['bank_cards', 'base', 'expenses', 'tag_pull', 'tolls']);
  });
  it('does not switch off parts someone chose earlier when another feature is added', () => {
    expect(addFeature(ALL, ['base', 'fuel'], 'tolls')).not.toContain('fuel_integrity');
  });
});

describe('words', () => {
  it('writes money, days and weeks', () => {
    expect([jmd(100000), jmd(1050)]).toEqual(['J$1,000', 'J$10.50']);
    expect(weekWords('2026-12-28')).toBe('28 Dec to 3 Jan');
    expect(weekWords('2027-01-04')).toBe('4 to 10 Jan');
    expect(dayWords('2020-01-06')).toBe('Mon 6 Jan 2020');
    expect(listWords(['Fuel', 'Tolls', 'Expenses'])).toBe('Fuel, Tolls and Expenses');
  });
  it('says what has to finish first', () => {
    expect(mustFinish({ openWeeks: 2, driversOwing: 1, owing: 3200 }).map((x) => x.words)).toEqual(['2 weeks still open', '1 driver owes J$3,200']);
  });
});

describe('pages and rights', () => {
  const look = (s: Record<string, PlanState>) => (f: string) => s[f] ?? 'on';
  it('opens Week Reconciliation with any one of its features, and a Base page always', () => {
    expect(planOfPage('week-reconciliation', look({ driver_pay: 'off', fuel: 'off' }))).toEqual({ feature: 'tolls', state: 'on' });
    expect(planOfPage('week-reconciliation', look({ driver_pay: 'off', fuel: 'view', tolls: 'off' }))?.state).toBe('view');
    expect(planOfPage('vehicles', look({ fuel: 'off' }))).toBeNull();
  });
  it('lets old records be seen and taken out, never changed', () => {
    const view = look({ fuel: 'view', tolls: 'off' });
    expect([planAllows('fuel.view', view, 'view'), planAllows('fuel.export', view, 'view'), planAllows('fuel.edit', view, 'view'), planAllows('toll.view', view, null)]).toEqual([true, true, false, false]);
    expect(planAllows('settlements.pay', view, 'view')).toBe(true);
  });
});

describe('what profit is called', () => {
  const without = (...off: string[]) => profitWords((f) => !off.includes(f));
  it('names the costs that are not counted', () => {
    expect([without().name, without('maintenance').name, without('fuel', 'tolls', 'maintenance').name]).toEqual(['Profit', 'Profit before maintenance', 'Profit before fuel, tolls and maintenance']);
    expect([without('driver_pay').show, profitWords((f) => f !== 'driver_pay', true).full]).toEqual([false, true]);
  });
  it('renames a statement line, and leaves Gross profit alone', () => {
    expect([profitLine('Profit before tax', without('maintenance')), profitLine('Gross profit', without('maintenance')), profitLine('Profit before tax', without())]).toEqual(['Profit before maintenance and tax', 'Gross profit', 'Profit before tax']);
  });
});

it('puts late Sunday night in Jamaica in the week that is ending', () => {
  expect([weekOf('2027-01-04T04:30:00Z'), weekOf('2027-01-04T05:30:00Z')]).toEqual(['2026-12-28', '2027-01-04']);
});

describe('packages for each service', () => {
  it('takes lower-price steps in any order, and says what is wrong with one', () => {
    const s = (...x: [string, string][]) => x.map(([from, percent]) => ({ from, percent }));
    expect(bandsOf(s(['11', '10'], ['1,000', '20'], ['5', '5']))).toEqual([{ from: 5, percent: 5 }, { from: 11, percent: 10 }, { from: 1000, percent: 20 }]);
    expect([s(['11', '10'], ['5', '5']), s(['11', '10'], ['5', '20']), s(['11', '10'], ['11', '20']), s(['1', '10']), s(['5', '91']), s(['5', ''])].map((x) => stepsWrong(x)?.slice(0, 12) ?? null))
      .toEqual([null, 'Each step ha', 'Each step ha', 'A step start', 'Take off bet', 'Fill in both']);
  });
  it('keeps Rental out of Rideshare, and needs no driver pay where nobody drives for the company', () => {
    const all = [...ALL, f('rental')];
    expect(rulesFor(all, 'rideshare').map((x) => x.key)).not.toContain('rental');
    expect(addFeature(rulesFor(all, 'rental'), ['base', 'rental'], 'statements').sort()).toEqual(['bank_cards', 'base', 'expenses', 'rental', 'statements']);
    expect(removeFeature(rulesFor(all, 'rental'), ['base', 'rental', 'expenses', 'bank_cards', 'statements'], 'expenses').sort()).toEqual(['base', 'rental']);
    expect([alwaysIn('rental'), alwaysIn('rideshare'), alwaysIn(null)]).toEqual([['base', 'rental'], ['base'], ['base']]);
  });
  it('names a package with its service, and a plan with both by its level', () => {
    expect([packName({ name: 'Starter', serviceLine: 'rental' }), packName({ name: 'Fleet Ultra', serviceLine: null })]).toEqual(['Rental Starter', 'Fleet Ultra']);
    expect([planName('Starter', [{ serviceLine: 'rideshare' }]), planName('Starter', [{ serviceLine: 'rideshare' }, { serviceLine: 'rental' }]), planName('Made for them', [{ serviceLine: null }])]).toEqual(['Rideshare Starter', 'Starter', 'Made for them']);
    expect([lidColours('Rideshare Starter')[0] === lidColours('Starter')[0], lidColours('Rental Starter')[0] === lidColours('Starter')[0], perVehicle(null), perVehicle(120000)]).toEqual([true, false, 'No price yet', 'J$1,200 a vehicle']);
  });
});
