import { describe, expect, it } from 'vitest';
import { carCheck, costName, paidIn, dueChip, every, historyFile, months, ours, paperChip, perLitre, serviceTitle, shiftMonth, typed, type Cost, type Due, type Fill, type Mine, type Service } from './carBook';
import { fromKm, kmLabel, toKm } from './settings';

const due = (over: Partial<Due>): Due => ({ code: 'oil', name: 'Engine oil', km: 5000, months: 6, lastOn: null, lastKm: null, dueOn: '2027-06-25', dueKm: 50000, leftKm: 1790, leftDays: 182, state: 'ok', ...over });
const fill = (at: string, odometer: number, litres: number, amount: number): Fill => ({ id: at, litres, amount, price_per_litre: amount / litres, grade: 'e10_87', odometer, station_id: null, station: 'Main Road Gas', created_at: at });
const service = (over: Partial<Service>): Service => ({ id: 's', jobs: ['oil', 'oil_filter'], name: null, odometer: 48500, done_on: '2026-12-10', done_by: 'shop', shop: "=Ward's, Auto", cost: 9500, receipt: false, created_at: '', ...over });

describe('the car book', () => {
  it('says whether the car is verified', () => {
    const at = (label: string | undefined, adding = false, finish = false) => carCheck({ label, adding, finish });
    expect([at('waiting'), at('waiting', true), at('no_code', true)]).toEqual(['verifying', 'verifying', 'verifying']);
    expect([at('confirmed'), at('no_code')]).toEqual(['verified', 'verified']);
    // The label is still to come, or a clearer photo is needed: the card asks for it and claims nothing.
    for (const label of ['not_asked', 'later', 'not_found', 'unreadable']) expect([at(label, false, true), at(label, true, true)]).toEqual([null, 'setting_up']);
    expect(at(undefined)).toBeNull();
  });
  it('keeps an ordered service in the money it was paid in', () => {
    const services = [service({ money: 'J$' }), service({ id: 'b', cost: 90.5, money: '€' })], service_ = (sign?: string) => months({ fills: [], services }, sign).get('2026-12')!;
    expect([service_('J$').service, service_('€').service]).toEqual([9500, 90.5]);
    const file = (sign: string) => historyFile({ fills: [], services, plan: [] } as unknown as Mine, sign);
    expect([file('J$').includes('€90.5'), file('J$').includes('J$9500'), file('€').includes('J$9500')]).toEqual([true, false, true]);
  });
  it('says what is due by what makes it due', () => {
    expect(dueChip(due({}), 'km')).toEqual({ text: '1,790 km left', kind: '' });
    expect(dueChip(due({ leftKm: -216, state: 'late' }), 'km')).toEqual({ text: '216 km over', kind: 'bad' });
    expect(dueChip(due({ leftKm: 484, state: 'soon' }), 'km')).toEqual({ text: '484 km left', kind: 'wait' });
    expect(dueChip(due({ leftKm: 4000, leftDays: 5, state: 'soon' }), 'km')).toEqual({ text: 'In 5 days', kind: 'wait' });
    expect(dueChip(due({ leftKm: 4000, leftDays: -1, state: 'late' }), 'km')).toEqual({ text: '1 day late', kind: 'bad' });
    expect(dueChip(due({ km: null, leftKm: null, dueKm: null }), 'km').text).toBe('25 Jun 2027');
    expect([every({ km: 5000, months: 6 }, 'km'), every({ km: null, months: 24 }, 'km'), every({ km: 10000, months: 12 }, 'mi')]).toEqual(['Every 5,000 km or 6 months', 'Every 2 years', 'Every 6,214 mi or year']);
  });
  it('papers: amber near the end, red only once ended', () => {
    expect(['2027-06-01', '2027-01-24', '2026-12-25', '2026-12-24'].map((d) => paperChip(d, '2026-12-25'))).toEqual([{ text: '158 days', kind: 'good' }, { text: '30 days', kind: 'wait' }, { text: 'Today', kind: 'wait' }, { text: 'Ended', kind: 'bad' }]);
  });
  it('adds up a month, and the first fill has no km per litre', () => {
    const fills = [fill('2026-12-15T12:00:00Z', 48500, 35, 6244), fill('2026-12-03T12:00:00Z', 48000, 30, 5400)];
    const m = months({ fills, services: [service({})] }).get('2026-12')!;
    expect([m.fuel, m.service, m.litres, m.fills, m.rate!.toFixed(2)]).toEqual([11644, 9500, 65, 2, '14.29']);
    expect(perLitre(fills).size).toBe(1);
    expect([shiftMonth('2026-12', 1), shiftMonth('2026-01', -1)]).toEqual(['2027-01', '2025-12']);
  });
  it('puts fuel, a service, a part and a wash in one total, and leaves out another country\'s money', () => {
    const cost = (c: Partial<Cost>): Cost => ({ id: 'c', kind: 'part', name: 'Brake pads', place: 'Hilltop', paid_on: '2026-12-27', amount: 3800, created_at: '2026-12-27T12:00:00Z', ...c });
    const all = { fills: [fill('2026-12-15T12:00:00Z', 48500, 35, 6244)], services: [service({})], costs: [cost({}), cost({ id: 'd', kind: 'wash', name: null, amount: 800 }), cost({ id: 'e', amount: 55, money: '€' }), cost({ id: 'f', amount: 9, paid_on: '2026-11-30' })], plan: [] };
    const m = months(all, 'J$').get('2026-12');
    expect([paidIn(m), paidIn(m, 'fuel'), paidIn(m, 'service'), paidIn(m, 'part'), paidIn(m, 'other'), paidIn(undefined)]).toEqual([20344, 6244, 9500, 3800, 800, 0]);
    expect([costName(all.costs[0]), costName(all.costs[1])]).toEqual(['Brake pads', 'Car wash']);
    // A server of before, or a copy saved then, has none.
    expect(paidIn(months({ fills: all.fills, services: [] }).get('2026-12'))).toBe(6244);
    expect(historyFile(all as unknown as Mine, 'J$').split('\r\n').slice(1, 4)).toEqual(['2026-12-27,Part,Brake pads,3800,,,Hilltop', '2026-12-27,Other,Car wash,800,,,Hilltop', '2026-12-27,Part,Brake pads,€55,,,Hilltop']);
  });
  it('names a service the way it was ticked, in our spelling', () => {
    const plan = [{ code: 'rotate_tires', name: 'Rotate tires' }];
    expect([serviceTitle(service({}), plan), serviceTitle({ jobs: ['oil', 'rotate_tires', 'other'], name: 'Horn' }, plan), serviceTitle({ jobs: ['wiper_fluid'], name: null }, plan)]).toEqual(['Oil and filter', 'Oil, Rotate tyres, Horn', 'Wiper fluid']);
    expect(ours('Tire pressure')).toBe('Tyre pressure');
  });
  it('the download opens in a spreadsheet and no cell runs as a formula', () => {
    expect(historyFile({ fills: [fill('2026-12-15T12:00:00Z', 48500, 35, 6244)], services: [service({})], plan: [] } as unknown as Mine).split('\r\n')).toEqual(['Date,Kind,What,Paid,Litres,Odometer (km),Where', '2026-12-15,Fuel,Main Road Gas,6244,35,48500,', `2026-12-10,Service,Oil and filter,9500,,48500,"'=Ward's, Auto"`]);
  });
  it('kilometres are kept, miles are shown', () => {
    expect([toKm(30000, 'mi'), fromKm(48280, 'mi'), kmLabel(48280, 'mi'), kmLabel(48280)]).toEqual([48280, 30000, '30,000 mi', '48,280 km']);
    expect([typed('6,244.50'), typed(''), typed('abc'), typed('0')]).toEqual([6244.5, null, null, 0]);
  });
});
