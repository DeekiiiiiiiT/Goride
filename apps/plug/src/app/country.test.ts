import { describe, expect, it } from 'vitest';
import { clockCountry, farLabel, howFarLabel, inBox, metresTo, money, openLine, telLink, weekStart, whatsappLink, type Pack } from './country';
import { JM } from './testPack';

const UK: Pack = { ...JM, code: 'GB', money: { currency: 'GBP', sign: '£' }, timeZone: 'Europe/London', distanceUnit: 'mi', phone: { dialCode: '44', pattern: '', example: '7700 900123', localAreaCode: null } };
const week = { mon: ['08:30', '17:30'], tue: ['08:30', '17:30'], wed: null, thu: ['08:30', '17:30'], fri: ['20:00', '02:00'], sat: ['09:00', '12:00'], sun: null } as Record<string, [string, string] | null>;
/** 21 Dec 2026 is a Monday. The times are Jamaica's. */
const at = (day: number, time: string) => Date.parse(`2026-12-${day}T${time}:00-05:00`);
const open = (day: number, time: string, hours = week) => openLine(hours, JM.timeZone, at(day, time));

describe('opening hours, by the place\'s own clock', () => {
  it('says open or closed, and what comes next', () => {
    expect(open(21, '08:29')).toEqual({ open: false, more: 'opens 8:30 AM' });
    expect(open(21, '08:30')).toEqual({ open: true, more: 'until 5:30 PM' });
    expect(open(21, '17:30')).toEqual({ open: false, more: 'opens Tue 8:30 AM' });
    expect(open(22, '20:00')).toEqual({ open: false, more: 'opens Thu 8:30 AM' });
    expect(open(26, '12:00')).toEqual({ open: false, more: 'opens Mon 8:30 AM' });
    expect(open(21, '14:00', { mon: ['12:00', '13:00'] })).toEqual({ open: false, more: 'opens Mon 12 PM' });
  });
  it('stays open past midnight', () => {
    expect(open(25, '23:00')).toEqual({ open: true, more: 'until 2 AM' });
    expect(open(26, '01:59')).toEqual({ open: true, more: 'until 2 AM' });
    expect(open(26, '02:00')).toEqual({ open: false, more: 'opens 9 AM' });
  });
  it('knows all day, and midnight', () => {
    const always = Object.fromEntries(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((d) => [d, ['00:00', '24:00'] as [string, string]]));
    expect(open(21, '03:00', always)).toEqual({ open: true, more: 'all day' });
    expect(open(21, '23:00', { mon: ['08:00', '24:00'] })).toEqual({ open: true, more: 'until 12 AM' });
  });
  it('uses that country\'s clock, summer time too', () => {
    const nine = { mon: ['09:00', '10:00'] } as typeof week;
    expect(openLine(nine, UK.timeZone, Date.parse('2026-07-06T08:30:00Z'))?.open).toBe(true);
    expect(openLine(nine, JM.timeZone, Date.parse('2026-07-06T08:30:00Z'))?.open).toBe(false);
  });
  it('says nothing without hours', () => { expect([openLine(null, JM.timeZone), openLine({ mon: null }, JM.timeZone), openLine(week, undefined)]).toEqual([null, null, null]); });
});
describe('how far', () => {
  it('never says minutes, and never 0', () => { expect([3, 304, 994, 996, 1240, 9949, 9951, 43_200].map((m) => farLabel(m))).toEqual(['10 m', '300 m', '990 m', '1.0 km', '1.2 km', '9.9 km', '10 km', '43 km']); });
  it('uses miles where they do', () => { expect([100, 1609, 40_000].map((m) => farLabel(m, 'mi'))).toEqual(['0.1 mi', '1.0 mi', '25 mi']); expect([0, 402, 1609].map((m) => howFarLabel(m, 'mi'))).toEqual(['Any', '¼ mi', '1 mi']); });
  it('measures', () => { expect(Math.round(metresTo({ lat: 18.01, lng: -76.79 }, { lat: 18.02, lng: -76.79 }))).toBe(1112); });
});
describe('money and phones', () => {
  it('writes money that country\'s way', () => { expect([money(4500, JM), money(178.4, JM), money(178, JM, true), money(null, JM), money(5, null), money(9.5, UK)]).toEqual(['J$4,500', 'J$178.40', 'J$178.00', '', '', '£9.50']); });
  it('rings the right number', () => {
    expect(['876-555-0101', '(658) 555 0101', '1 876 555 0101', '555-0101', '+44 7700 900123', '', null, 'none'].map((n) => telLink(n, JM))).toEqual(['tel:+18765550101', 'tel:+16585550101', 'tel:+18765550101', 'tel:+18765550101', 'tel:+447700900123', null, null, null]);
    expect([whatsappLink('6585550100', JM), whatsappLink('7700 900123', UK), whatsappLink(null, JM)]).toEqual(['https://wa.me/16585550100', 'https://wa.me/447700900123', null]);
  });
});
describe('where and when', () => {
  it('starts the week on that country\'s day and clock', () => {
    expect([weekStart(JM, Date.parse('2026-12-28T04:59:00Z')), weekStart(JM, Date.parse('2026-12-28T05:01:00Z')), weekStart(JM, Date.parse('2027-01-03T20:00:00Z')), weekStart({ ...JM, weekStartsOn: 7 }, Date.parse('2026-12-28T20:00:00Z'))]).toEqual(['2026-12-21', '2026-12-28', '2026-12-28', '2026-12-27']);
  });
  it('knows a country by its box, or by the phone\'s clock', () => { expect([inBox({ lat: 18, lng: -77 }, JM), inBox({ lat: 13.1, lng: -59.6 }, JM)]).toEqual([true, false]); expect(clockCountry('America/Jamaica')).toEqual({ code: 'JM', name: 'Jamaica' }); expect(clockCountry('America/Barbados')?.code).toBe('BB'); expect(clockCountry('Nowhere/Real')).toBeNull(); });
});
