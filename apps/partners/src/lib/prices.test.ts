import { describe, expect, it } from 'vitest';
import { byRule, cleanAmount, newPrice, ruleProblem, type Rule } from './prices';

const rule = (o: Partial<Rule> = {}): Rule => ({ how: 'raise', unit: '%', by: '8', round: 10, ...o });
const to = (price: number | null, o: Partial<Rule> = {}) => byRule(price, rule(o)).to;
const why = (price: number | null, o: Partial<Rule> = {}) => byRule(price, rule(o)).why;
describe('new prices', () => {
  it('the worked example: 8% up, to the nearest J$10', () => {
    expect([4500, 850, 17000, 6200, 900, 40].map((p) => to(p))).toEqual([4860, 920, 18360, 6700, 970, null]);
    expect(why(40)).toBe('same');
  });
  it('percent and J$, up and down, every rounding', () => {
    expect(to(850, { round: 1 })).toBe(918); expect(to(850, { round: 50 })).toBe(900); expect(to(850, { round: 100 })).toBe(900);
    expect(to(4500, { how: 'lower' })).toBe(4140); expect(to(4500, { how: 'lower', round: 100 })).toBe(4100);
    expect(to(4500, { unit: 'J$', by: '50' })).toBe(4550); expect(to(4500, { unit: 'J$', by: '125.50', how: 'lower', round: 1 })).toBe(4375);
  });
  it('exactly half goes up, and cents never drift', () => {
    expect(to(100, { by: '5' })).toBe(110); // 105 is half way between 100 and 110
    expect(to(100, { by: '0.5', round: 1 })).toBe(101); // 100.50
    expect(to(100, { by: '0.49', round: 1 })).toBe(null); // 100.49 is J$100 again
    expect(to(1.1, { by: '10', round: 1 })).toBe(null); // 1.21 rounds to J$1, under the old price
    expect(to(145, { how: 'lower', unit: 'J$', by: '20' })).toBe(130); // 125: up
    expect(to(8.25, { by: '100', round: 1 })).toBe(17); // 16.50
    expect(to(9_999_999.99, { by: '0.01', round: 1 })).toBe(10_001_000);
  });
  it('rounding never turns a change around', () => {
    expect([why(103, { by: '1' }), why(6, { how: 'lower', by: '1' }), why(96, { how: 'lower', by: '1', round: 100 })]).toEqual(['same', 'same', 'same']);
    for (let p = 1; p < 400; p += 0.37) for (const round of [1, 10, 50, 100] as const) for (const how of ['raise', 'lower'] as const) {
      const price = Math.round(p * 100) / 100; const n = to(price, { how, round, by: '7.5' });
      if (n !== null) { expect(how === 'raise' ? n > price : n < price && n > 0).toBe(true); expect(n % round).toBe(0); }
    }
  });
  it('too low, too high, no price', () => {
    expect(why(3, { how: 'lower', by: '90' })).toBe('low'); expect(why(50, { how: 'lower', unit: 'J$', by: '50' })).toBe('low'); expect(why(50, { how: 'lower', unit: 'J$', by: '70' })).toBe('low');
    expect(why(null)).toBe('none'); expect(why(0)).toBe('same'); expect(why(0, { how: 'lower' })).toBe('same'); expect(to(0, { unit: 'J$', by: '50' })).toBe(50);
    expect(why(9_999_999_999)).toBe('high');
  });
  it('what can be typed', () => {
    expect(ruleProblem(rule({ by: '' }))).toBe(''); expect(ruleProblem(rule({ by: '.' }))).toBe(''); expect(ruleProblem(rule({ by: '0' }))).toBeTruthy(); expect(ruleProblem(rule({ by: '0.00' }))).toBeTruthy();
    expect(ruleProblem(rule({ by: '500' }))).toBe(null); expect(ruleProblem(rule({ by: '500.01' }))).toBeTruthy(); expect(ruleProblem(rule({ how: 'lower', by: '99' }))).toBe(null); expect(ruleProblem(rule({ how: 'lower', by: '99.01' }))).toBeTruthy();
    expect(ruleProblem(rule({ how: 'lower', unit: 'J$', by: '5000' }))).toBe(null); expect(why(40, { by: '' })).toBe('waiting');
    expect(['1,250.505', 'abc', '1.2.3', '12345678901234', '-5'].map(cleanAmount)).toEqual(['1250.50', '', '1.23', '1234567890', '5']);
  });
  it('typed by hand wins, isn’t rounded, and 0 is allowed', () => {
    const p = { price: 850, cost: 900 };
    expect(newPrice(p, rule(), '913.25')).toEqual({ to: 913.25, why: null, typed: true, belowCost: false });
    expect(newPrice(p, rule(), '0')).toEqual({ to: 0, why: null, typed: true, belowCost: true });
    expect(newPrice(p, rule(), '850')).toMatchObject({ to: null, why: 'same', typed: true });
    expect(newPrice(p, rule(), '')).toMatchObject({ to: 920, typed: false }); expect(newPrice({ price: null, cost: null }, rule(), '5')).toMatchObject({ to: 5, belowCost: false });
    expect(newPrice({ price: 900, cost: 980 }, rule())).toMatchObject({ to: 970, belowCost: true }); expect(newPrice({ price: 900, cost: 980 }, rule({ by: '' }))).toMatchObject({ to: null, belowCost: false });
  });
});
