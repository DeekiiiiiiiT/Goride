import { afterEach, describe, expect, it } from 'vitest';
import { addDays, clock, date, dayOf, isoDay, money, setPlace, span, time, weekOf } from './format';
import { change, daysIn, salesDates } from './salesDates';

const at = (range: string | null, today: string, from: string | null = null, to: string | null = null) => { const d = salesDates({ range, from, to }, today); return [d.range, d.from, d.to, d.before.from, d.before.to]; };
describe('the dates on the Sales page', () => {
  it('compares each choice with the right days', () => {
    expect(at(null, '2026-12-22')).toEqual(['month', '2026-12-01', '2026-12-22', '2026-11-01', '2026-11-22']);
    expect(at('today', '2026-12-01')).toEqual(['today', '2026-12-01', '2026-12-01', '2026-11-30', '2026-11-30']);
    expect(at('week', '2026-12-22')).toEqual(['week', '2026-12-21', '2026-12-22', '2026-12-14', '2026-12-15']);
    expect(at('week', '2026-12-27')).toEqual(['week', '2026-12-21', '2026-12-27', '2026-12-14', '2026-12-20']);
    expect(at('last-month', '2026-01-15')).toEqual(['last-month', '2025-12-01', '2025-12-31', '2025-11-01', '2025-11-30']);
    expect(at('30-days', '2026-12-30')).toEqual(['30-days', '2026-12-01', '2026-12-30', '2026-11-01', '2026-11-30']);
  });
  it('a longer month is compared with the whole shorter one', () => expect(at('month', '2026-03-31')).toEqual(['month', '2026-03-01', '2026-03-31', '2026-02-01', '2026-02-28']));
  it('picked dates compare with the same number of days before', () => expect(at(null, '2026-12-22', '2026-12-05', '2026-12-09')).toEqual(['picked', '2026-12-05', '2026-12-09', '2026-11-30', '2026-12-04']));
  it('wrong dates in the address open this month', () => {
    for (const [a, b] of [['2026-12-09', '2026-12-05'], ['2026-02-31', '2026-03-02'], ['x', '2026-03-02'], ['2025-01-01', '2026-01-02']]) expect(at(null, '2026-12-22', a, b)[0]).toBe('month');
    expect(at(null, '2026-12-22', '2025-01-01', '2026-01-01')[0]).toBe('picked');
  });
  it('counts days, spans and amounts below 0', () => {
    expect(daysIn({ from: '2026-12-01', to: '2026-12-22' })).toBe(22);
    expect([span('2025-12-01', '2025-12-22'), span('2025-11-28', '2025-12-03'), span('2024-12-28', '2025-01-03')]).toEqual(['1 – 22 Dec 2025', '28 Nov – 3 Dec 2025', '28 Dec 2024 – 3 Jan 2025']);
    expect([money(-4500), money(-0.5), money(0)]).toEqual(['−J$4,500', '−J$0.50', 'J$0']);
  });
  it('hides a comparison with nothing', () => expect([change(112, 100), change(50, 100), change(5, 0), change(5, -3), change(null, 5), change(5, null)]).toEqual([12, -50, null, null, null, null]));
});

describe('a business in another country', () => {
  afterEach(() => setPlace(null));
  it('has its own money and clock, and the same days', () => {
    const at = '2026-12-31T21:30:00Z'; const days = () => [addDays('2026-12-31', 1), date('2027-01-01', true), dayOf('2027-01-01', true), weekOf('2027-01-01').from, clock('08:00')];
    const home = days(); expect([money(80), time(at), isoDay(at)]).toEqual(['J$80', '4:30 pm', '2026-12-31']); expect(home).toEqual(['2027-01-01', '1 Jan 2027', 'Fri 1 Jan 2027', '2026-12-28', '8:00 am']);
    setPlace({ sign: '€', zone: 'Pacific/Auckland' }); expect([money(-80.5), time(at), isoDay(at)]).toEqual(['−€80.50', '10:30 am', '2027-01-01']); expect(days()).toEqual(home);
    setPlace(undefined); expect(money(80)).toBe('J$80');
  });
});
