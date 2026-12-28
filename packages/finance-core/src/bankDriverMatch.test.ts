import { describe, expect, it } from 'vitest';
import { driverSigns, findSet, gapWords, matchDriverMoney, referenceInLine, splitOverWeeks, type DriverPool, type PoolCollect } from './bankDriverMatch.ts';
import { sortStatementLines, type SortInput, type SortLine } from './bankStatementSort.ts';

const accounts: SortInput['accounts'] = [
  { id: 'bank', kind: 'bank', last4: '4821', nickname: 'Main account', paidFromAccountId: null },
  { id: 'visa', kind: 'card', last4: '1234', nickname: 'Card', paidFromAccountId: 'bank' },
];
const drivers: DriverPool['drivers'] = [
  { id: 'andre', otherId: 'old-andre', name: 'Andre Campbell', code: 'ANDRE47' },
  { id: 'keisha', name: 'Keisha Ann Brown', code: 'KEISHA22' },
  { id: 'twin1', name: 'Mark Reid', code: 'MARK31' },
  { id: 'twin2', name: 'Mark Reid', code: 'MARK88' },
];
const nothing: DriverPool = { collects: [], payouts: [], transfers: [], owes: [], drivers };
const base: SortInput = { accounts, rules: [], bills: [], fuel: [], tolls: [], confirmedWeeks: [], otherLines: [] };
const line = (id: string, amount: number, description: string, postedOn = '2026-12-22', accountId = 'bank'): SortLine => ({ id, accountId, postedOn, amount, description });
const pay = (id: string, driverId: string, amount: number, paidOn: string, extra: Partial<PoolCollect> = {}): PoolCollect => ({
  id, driverId, week: '2026-12-14', amountMinor: Math.round(amount * 100), paidOn, method: 'Bank Transfer', reference: null, byBank: true, ...extra,
});
const out = (id: string, driverId: string, amount: number, paidOn: string, extra: Partial<DriverPool['payouts'][number]> = {}) => ({ ...pay(id, driverId, amount, paidOn), waiting: false, ...extra });
const sort = (lines: SortLine[], pool: Partial<DriverPool>, extra: Partial<SortInput> = {}) =>
  sortStatementLines(lines, { ...base, ...extra, drivers: { ...nothing, ...pool } });

describe('money in', () => {
  it('1. logged, same amount, first and last name → Roam links it', () => {
    const r = sort([line('l', 2450.75, 'TRANSFER FROM CAMPBELL ANDRE')], { collects: [pay('c', 'andre', 2450.75, '2026-12-21')] }).get('l')!;
    expect(r.driverAuto).toMatchObject({ kind: 'logged', movementIds: ['c'], driverId: 'andre' });
  });
  it('2. only the last name → suggested', () => {
    const r = sort([line('l', 2450.75, 'TRANSFER FROM CAMPBELL')], { collects: [pay('c', 'andre', 2450.75, '2026-12-21')] }).get('l')!;
    expect(r.driverAuto).toBeUndefined();
    expect(r).toMatchObject({ status: 'suggested', suggestion: { type: 'driver', choice: { kind: 'logged', movementIds: ['c'] } } });
  });
  it('3. two drivers logged the same amount → suggested with both', () => {
    const r = sort([line('l', 5000, 'TRANSFER ANDRE CAMPBELL')], { collects: [pay('c', 'keisha', 5000, '2026-12-22'), pay('d', 'andre', 5000, '2026-12-21')] }).get('l')!;
    expect(r.driverAuto).toBeUndefined();
    expect(r.suggestion).toMatchObject({ choice: { driverId: 'andre' }, others: [{ driverId: 'keisha' }] });
  });
  it('5/6. the code and two owing weeks → oldest first, to the cent', () => {
    const owes = [{ driverId: 'andre', week: '2026-12-14', owedMinor: 245075 }, { driverId: 'andre', week: '2026-12-07', owedMinor: 200000 }];
    const r = sort([line('l', 3000, 'ONLINE TFR ANDRE47')], { owes }).get('l')!;
    expect(r.suggestion).toMatchObject({ choice: { kind: 'log', kept: 0, weeks: [{ week: '2026-12-07', amount: 2000 }, { week: '2026-12-14', amount: 1000, owed: 2450.75 }] } });
  });
  it('7. more than owed → the rest is kept', () => {
    const r = sort([line('l', 1000, 'TFR ANDRE47')], { owes: [{ driverId: 'andre', week: '2026-12-14', owedMinor: 90050 }] }).get('l')!;
    expect(r.suggestion).toMatchObject({ choice: { kind: 'log', kept: 99.5 } });
  });
  it('12. cash of the same amount is never matched', () => {
    expect(sort([line('l', 500, 'DEPOSIT ANDRE CAMPBELL')], { collects: [pay('c', 'andre', 500, '2026-12-22', { byBank: false, method: 'Cash' })] }).get('l')).toMatchObject({ status: 'to_review' });
  });
  it('only the amount: one driver owes it → suggested; two → nothing', () => {
    const one = sort([line('l', 500, 'ONLINE DEPOSIT')], { owes: [{ driverId: 'andre', week: '2026-12-14', owedMinor: 50000 }] }).get('l')!;
    expect(one.suggestion).toMatchObject({ choice: { kind: 'log', reasons: ['Only the amount matches'] } });
    const two = sort([line('l', 500, 'ONLINE DEPOSIT')], { owes: [{ driverId: 'andre', week: '2026-12-14', owedMinor: 50000 }, { driverId: 'keisha', week: '2026-12-07', owedMinor: 50000 }] }).get('l')!;
    expect(two).toMatchObject({ status: 'to_review', suggestion: null });
  });
  it('22. two drivers with the same names are never told apart by name; the code still works', () => {
    const collects = [pay('c', 'twin1', 700, '2026-12-22')];
    expect(sort([line('l', 700, 'FROM MARK REID')], { collects }).get('l')!.driverAuto).toBeUndefined();
    expect(sort([line('l', 700, 'FROM MARK31')], { collects }).get('l')!.driverAuto).toMatchObject({ driverId: 'twin1' });
  });
  it('34g. two logged payments add up → one set, and no "log it now"', () => {
    const r = sort([line('l', 1000, 'ANDRE CAMPBELL')], {
      collects: [pay('a', 'andre', 600, '2026-12-20', { week: '2026-12-07' }), pay('b', 'andre', 400, '2026-12-21')],
      owes: [{ driverId: 'andre', week: '2026-12-14', owedMinor: 50000 }],
    }).get('l')!;
    expect(r.driverAuto).toBeUndefined();
    expect(r.suggestion).toMatchObject({ choice: { kind: 'logged', movementIds: ['a', 'b'] }, others: [] });
  });
  it('one logged payment and two bank lines of that amount → neither is linked alone', () => {
    const r = sort([line('l', 500, 'ANDRE CAMPBELL'), line('m', 500, 'CASH DEPOSIT')], { collects: [pay('c', 'andre', 500, '2026-12-22')] });
    expect(r.get('l')!.driverAuto).toBeUndefined();
    const open = sort([line('l', 500, 'ANDRE CAMPBELL')], { collects: [pay('c', 'andre', 500, '2026-12-22')] }, { openLines: [line('old', 500, 'DEPOSIT', '2026-12-21')] });
    expect(open.get('l')!.driverAuto).toBeUndefined();
  });
  it('the same amount every week: the day window decides', () => {
    const collects = [pay('w1', 'andre', 5000, '2026-12-07'), pay('w2', 'andre', 5000, '2026-12-14'), pay('w3', 'andre', 5000, '2026-12-21')];
    const r = sort([line('a', 5000, 'ANDRE CAMPBELL', '2026-12-08'), line('b', 5000, 'ANDRE CAMPBELL', '2026-12-15')], { collects });
    expect(r.get('a')!.driverAuto).toMatchObject({ movementIds: ['w1'] });
    expect(r.get('b')!.driverAuto).toMatchObject({ movementIds: ['w2'] });
  });
  it('two transfers from one driver fill two different weeks', () => {
    const owes = [{ driverId: 'andre', week: '2026-12-07', owedMinor: 10000 }, { driverId: 'andre', week: '2026-12-14', owedMinor: 10000 }];
    const r = sort([line('a', 100, 'ANDRE47'), line('b', 100, 'ANDRE47', '2026-12-23')], { owes });
    expect(r.get('a')!.suggestion).toMatchObject({ choice: { weeks: [{ week: '2026-12-07' }] } });
    expect(r.get('b')!.suggestion).toMatchObject({ choice: { weeks: [{ week: '2026-12-14' }] } });
  });
  it('an old driver id is the same driver', () => {
    expect(sort([line('l', 90, 'ANDRE47')], { collects: [pay('c', 'old-andre', 90, '2026-12-22')] }).get('l')!.driverAuto).toMatchObject({ driverId: 'andre' });
  });
  it('a card statement is never driver money', () => {
    expect(sort([line('l', 90, 'ANDRE47', '2026-12-22', 'visa')], { collects: [pay('c', 'andre', 90, '2026-12-22')] }).get('l')!.suggestion).toBeNull();
  });
});

describe('"I sent it" from a driver', () => {
  const note = (id: string, driverId: string, amount: number | null, sentOn = '2026-12-21', weeks = ['2026-12-14']) => ({
    id, driverId, sentOn, amountMinor: amount === null ? null : Math.round(amount * 100), weeks: weeks.map((week) => ({ week, owedMinor: 1 })),
  });
  const owes = [{ driverId: 'andre', week: '2026-12-14', owedMinor: 245075 }, { driverId: 'andre', week: '2026-12-07', owedMinor: 100000 }];
  it('same amount, no name → "they said they sent it", never "log it now", never by itself', () => {
    const r = sort([line('l', 2450.75, 'ONLINE DEPOSIT')], { owes, notices: [note('n', 'andre', 2450.75)] }).get('l')!;
    expect(r.driverAuto).toBeUndefined();
    expect(r.suggestion).toMatchObject({ choice: { kind: 'notice', noticeId: 'n', kept: 0, weeks: [{ week: '2026-12-14', amount: 2450.75, owed: 2450.75 }], reasons: ['Same amount', 'Driver said they sent it on Mon 21 Dec'] }, others: [] });
  });
  it('only the weeks they named take the money, the rest is kept', () => {
    const r = sort([line('l', 4000, 'ONLINE DEPOSIT')], { owes, notices: [note('n', 'andre', 4000)] }).get('l')!;
    expect(r.suggestion).toMatchObject({ choice: { weeks: [{ week: '2026-12-14', amount: 2450.75 }], kept: 1549.25 } });
  });
  it('a logged payment comes before a message, and the message stops Roam linking alone', () => {
    const r = sort([line('l', 500, 'TRANSFER FROM CAMPBELL ANDRE')], { collects: [pay('c', 'andre', 500, '2026-12-21')], notices: [note('n', 'andre', 500)] }).get('l')!;
    expect(r.driverAuto).toBeUndefined();
    expect(r.suggestion).toMatchObject({ choice: { kind: 'logged' }, others: [{ kind: 'notice', noticeId: 'n' }] });
  });
  it('another amount counts only when the line names the driver', () => {
    const notices = [note('n', 'andre', null)];
    expect(sort([line('l', 900, 'ONLINE DEPOSIT')], { notices }).get('l')).toMatchObject({ status: 'to_review' });
    expect(sort([line('l', 900, 'TFR ANDRE47')], { owes, notices }).get('l')!.suggestion).toMatchObject({ choice: { kind: 'notice', weeks: [{ week: '2026-12-14', amount: 900 }] } });
  });
  it('a line that names another driver is not this message', () => {
    expect(sort([line('l', 900, 'TFR KEISHA22')], { notices: [note('n', 'andre', 900)] }).get('l')?.suggestion ?? null).not.toMatchObject({ choice: { kind: 'notice' } });
  });
  it('two drivers said the same amount → both listed, nearest day first', () => {
    const r = sort([line('l', 900, 'ONLINE DEPOSIT')], { notices: [note('a', 'keisha', 900, '2026-12-15'), note('b', 'andre', 900)] }).get('l')!;
    expect(r.suggestion).toMatchObject({ choice: { noticeId: 'b' }, others: [{ noticeId: 'a' }] });
  });
});

describe('another amount: the same money, short or over', () => {
  const owes = [{ driverId: 'andre', week: '2026-12-14', owedMinor: 1000000 }];
  const note = (id: string, amount: number) => ({ id, driverId: 'andre', sentOn: '2026-12-21', amountMinor: amount * 100, weeks: [{ week: '2026-12-14', owedMinor: 1 }] });
  it('a logged payment of another amount is asked about, never logged again', () => {
    const r = sort([line('l', 9500, 'TFR ANDRE47')], { owes, collects: [pay('c', 'andre', 10000, '2026-12-21')] }).get('l')!;
    expect(r.driverAuto).toBeUndefined();
    expect(r.suggestion).toMatchObject({ choice: { kind: 'differs', movementIds: ['c'], said: 10000, gap: -500 }, others: [] });
  });
  it('one transfer logged over two weeks is also offered together, nearest amount first', () => {
    const collects = [pay('a', 'andre', 6000, '2026-12-21', { week: '2026-12-07' }), pay('b', 'andre', 4000, '2026-12-21')];
    const r = sort([line('l', 9900, 'TFR ANDRE47')], { collects }).get('l')!;
    expect(r.suggestion).toMatchObject({ choice: { kind: 'differs', movementIds: ['a', 'b'], said: 10000, gap: -100 }, others: [{ movementIds: ['a'] }, { movementIds: ['b'] }] });
  });
  it('a message of another amount shows what they said', () => {
    const r = sort([line('l', 10250.5, 'TFR ANDRE47')], { owes, notices: [note('n', 10000)] }).get('l')!;
    expect(r.suggestion).toMatchObject({ choice: { kind: 'notice', said: 10000, gap: 250.5, kept: 250.5, weeks: [{ amount: 10000 }] } });
  });
  it('a line that names nobody is never given to a driver', () => {
    expect(sort([line('l', 9500, 'ONLINE DEPOSIT')], { owes, collects: [pay('c', 'andre', 10000, '2026-12-21')], notices: [note('n', 10000)] }).get('l')!.suggestion).toBeNull();
  });
  it('not when another line has exactly that amount', () => {
    const r = sort([line('l', 9500, 'TFR ANDRE47'), line('m', 10000, 'TFR ANDRE47')], { owes, collects: [pay('c', 'andre', 10000, '2026-12-21')] });
    expect(r.get('m')!.driverAuto).toMatchObject({ movementIds: ['c'] });
    expect(r.get('l')!.suggestion).toMatchObject({ choice: { kind: 'log' } });
  });
  it('only about that day: 5 days before to 14 after', () => {
    const at = (day: string) => sort([line('l', 9500, 'TFR ANDRE47', day)], { owes, collects: [pay('c', 'andre', 10000, '2026-12-01')] }).get('l')!.suggestion;
    expect(at('2026-12-15')).toMatchObject({ choice: { kind: 'differs' } });
    expect(at('2026-12-16')).toMatchObject({ choice: { kind: 'log' } });
  });
  it('the words', () => {
    expect([gapWords(-500), gapWords(1250.5)]).toEqual(['J$500 short', 'J$1,250.50 extra']);
  });
});

describe('money out', () => {
  it('13. waiting payout: its reference clears it, a name only suggests', () => {
    const payouts = [out('p', 'andre', 800, '2026-12-20', { waiting: true, reference: 'TRF-90211' })];
    expect(sort([line('l', -800, 'TFR 90211 TRF 90211 CAMPBELL')], { payouts }).get('l')!.driverAuto).toMatchObject({ kind: 'payout', waiting: true });
    const byName = sort([line('l', -800, 'TFR TO ANDRE CAMPBELL')], { payouts }).get('l')!;
    expect(byName.driverAuto).toBeUndefined();
    expect(byName.suggestion).toMatchObject({ choice: { kind: 'payout', waiting: true } });
  });
  it('14. a payout already cleared: the name is enough', () => {
    expect(sort([line('l', -800, 'TFR TO ANDRE CAMPBELL')], { payouts: [out('p', 'andre', 800, '2026-12-20')] }).get('l')!.driverAuto).toMatchObject({ movementId: 'p' });
  });
  it('16. a driver name with no payout of that amount → nothing', () => {
    expect(sort([line('l', -950, 'TFR TO ANDRE CAMPBELL')], { payouts: [out('p', 'andre', 800, '2026-12-20')] }).get('l')).toMatchObject({ status: 'to_review', suggestion: null });
  });
  it('17. a "not business" rule and a payout both fit → suggested with both', () => {
    const r = sort([line('l', -800, 'TFR TO ANDRE CAMPBELL')], { payouts: [out('p', 'andre', 800, '2026-12-20')] }, {
      rules: [{ id: 'r', matchWords: 'ANDRE CAMPBELL', action: 'ignore', category: null, vendorId: null, vendorName: null, vehicleIds: [], transferAccountId: null }],
    }).get('l')!;
    expect(r.driverAuto).toBeUndefined();
    expect(r.suggestion).toMatchObject({ type: 'driver', also: [{ type: 'rule', action: 'ignore' }] });
  });
  it('19. a fuel fill and a payout, same amount and day → one suggestion with both', () => {
    const r = sort([line('l', -800, 'TFR TO ANDRE CAMPBELL')], { payouts: [out('p', 'andre', 800, '2026-12-22')] }, { fuel: [{ id: 'f', date: '2026-12-22', amount: 800, plate: 'T1' }] }).get('l')!;
    expect(r.status).toBe('suggested');
    expect(r.suggestion).toMatchObject({ also: [{ linkType: 'fuel_entry', linkId: 'f' }] });
  });
  it('a bank fee stays a bank fee when only the amount is the same', () => {
    expect(sort([line('l', -100, 'SERVICE CHARGE')], { payouts: [out('p', 'andre', 100, '2026-12-22')] }).get('l')!.suggestion).toMatchObject({ type: 'record' });
  });
});

describe('small rules', () => {
  it('references', () => {
    expect(referenceInLine('TRF-90211', 'X TRF90211 Y')).toBe(true);
    expect(referenceInLine('12', 'PAY 12')).toBe(false);
    expect(referenceInLine('cash', 'CASH')).toBe(false);
    expect(referenceInLine(null, 'CASH')).toBe(false);
  });
  it('names with accents and middle names', () => {
    expect([...driverSigns([{ id: 'x', name: 'José M. Peña', code: null }])('FROM PENA JOSE').keys()]).toEqual(['x']);
    expect(driverSigns(drivers)('ANDREW CAMPBELL').size).toBe(0);
  });
  it('split and set are exact and repeatable', () => {
    expect(splitOverWeeks(500, [])).toEqual({ weeks: [], keptMinor: 500 });
    const pays = [1, 2, 3, 4, 5].map((n) => pay(`p${n}`, 'andre', n * 10, `2026-12-1${n}`));
    expect(findSet(9000, '2026-12-15', pays)!.map((p) => p.id)).toEqual(['p4', 'p5']);
    expect(findSet(99900, '2026-12-15', pays)).toBeNull();
  });
  it('21. the same data gives the same answer', () => {
    const pool = { ...nothing, collects: [pay('b', 'keisha', 500, '2026-12-22'), pay('a', 'andre', 500, '2026-12-22')] };
    const l = [{ id: 'l', postedOn: '2026-12-22', amount: 500, description: 'X' }];
    expect([...matchDriverMoney(l, pool)]).toEqual([...matchDriverMoney(l, { ...pool, collects: [...pool.collects].reverse() })]);
  });
});
