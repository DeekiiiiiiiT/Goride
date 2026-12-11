import { describe, expect, it } from 'vitest';
import { bankBalanceOn, buildCashFlow, type BankLineLike, type BankStatementLike } from './cashFlow.ts';
import { buildBalanceSheet, cardBalanceOnDay } from './balanceSheet.ts';
import { normaliseSetup } from './setup.ts';
import { billDueDates, buildProjection, monthlyFromWeeks } from './projection.ts';

const statements: BankStatementLike[] = [
  { accountId: 'a', periodFrom: '2026-10-01', periodTo: '2026-10-31', openingBalance: 380000, closingBalance: 412300 },
];
const line = (postedOn: string, amount: number, kind: string, status: string, linkType: string | null = null): BankLineLike => ({
  accountId: 'a', postedOn, amount, kind, status, linkType,
});
const lines: BankLineLike[] = [
  line('2026-10-05', 318000, 'payout', 'linked', 'deposit_week'),
  line('2026-10-06', -88000, 'spending', 'linked', 'fuel_topup'),
  line('2026-10-07', -1200, 'bank_fee', 'recorded', 'expense_doc'),
  line('2026-10-08', -60400, 'spending', 'not_business'),
  line('2026-10-09', -136100, 'spending', 'linked', 'expense_doc'),
];

describe('Cash Flow (done-test 3)', () => {
  it('opening + every line = the closing balance on the statement', () => {
    const cf = buildCashFlow({ from: '2026-10-01', to: '2026-10-31', statements, lines });
    expect(cf.openingCash).toBe(380000);
    expect(cf.closingCash).toBe(412300);
    expect(cf.workedOutClosing).toBe(412300);
    expect(cf.matchesBank).toBe(true);
    expect(cf.groups.map((g) => g.key)).toEqual(['running', 'loanYou']);
    expect(cf.groups[1].lines[0]).toMatchObject({ label: 'Money you took out', amount: -60400 });
    expect(cf.groups[0].lines.find((l) => l.label === 'Gas card top-ups')!.amount).toBe(-88000);
  });

  it('says which part of the period has no statement', () => {
    const cf = buildCashFlow({ from: '2026-10-01', to: '2026-11-30', statements, lines });
    expect(cf.missing).toEqual([{ from: '2026-11-01', to: '2026-11-30' }]);
    expect(cf.matchesBank).toBe(false);
    const now = buildCashFlow({ from: '2026-10-01', to: '2026-11-30', statements, lines, today: '2026-11-10' });
    expect(now.missing).toEqual([{ from: '2026-11-01', to: '2026-11-10' }]);
  });

  it('a part month uses the opening balance plus the lines before it', () => {
    const cf = buildCashFlow({ from: '2026-10-07', to: '2026-10-31', statements, lines });
    expect(cf.openingCash).toBe(380000 + 318000 - 88000);
    expect(cf.workedOutClosing).toBe(412300);
  });

  it('puts unsorted lines in their own group', () => {
    const cf = buildCashFlow({ from: '2026-10-01', to: '2026-10-31', statements, lines: [...lines.slice(0, 4), line('2026-10-09', -136100, 'spending', 'new')] });
    expect(cf.unsortedCount).toBe(1);
    expect(cf.groups.at(-1)!.key).toBe('unsorted');
  });

  it('bank balance on a day inside a statement', () => {
    expect(bankBalanceOn(statements, lines, '2026-10-31')).toEqual({ amount: 412300, coveredTo: '2026-10-31' });
    expect(bankBalanceOn(statements, lines, '2026-10-08').amount).toBe(412300 + 136100);
    expect(bankBalanceOn(statements, lines, '2026-09-01').amount).toBeNull();
  });
});

describe('Balance Sheet (done-test 2)', () => {
  const setup = normaliseSetup({
    books: { booksStart: '2026-01-01', cashAtBank: 100000, cashWithDrivers: 0, gasCard: 0, tollTags: 0, billsOwed: 0 },
    assets: [{ id: 'c', vehicleId: 'v1', label: 'CAR', price: 3000000, boughtOn: '2026-01-01', lifeYears: 5, salvagePercent: 20 }],
    loans: [],
    ownerMoney: [{ id: 'o', direction: 'in', amount: 3000000, onDate: '2026-01-01', how: 'bank' }],
    vehicles: [{ id: 'v1', plate: 'CAR', status: 'Active' }],
    accounts: [],
  });
  const base = {
    asAt: '2026-01-31',
    booksStart: '2026-01-01',
    setup,
    bankCoveredTo: '2026-01-31',
    cashWithDrivers: 0,
    tollTagBalances: null,
    owedToOwner: 0,
    notBusinessIn: 0,
    notBusinessOut: 0,
    unsortedLines: 0,
    activeVehicleIds: ['v1'],
    dayLabel: (d: string) => d,
  };

  it('owns = owes + share on made-up data that adds up', () => {
    // Bank 100,000 + car bought with the owner's 3,000,000 put in; profit 50,000 earned in cash; depreciation 40,000.
    const bs = buildBalanceSheet({ ...base, cashAtBank: 150000, profitSinceStart: 50000 - 40000 });
    expect(bs.totalOwns).toBe(150000 + 2960000);
    expect(bs.totalShare).toBe(100000 + 3000000 + 10000);
    expect(bs.gap).toBe(0);
    expect(bs.balanced).toBe(true);
  });

  it('owner bank money counts once: skipped only when a Not business line matches it', () => {
    const withLine = buildBalanceSheet({ ...base, cashAtBank: 150000, profitSinceStart: 10000, notBusinessIn: 3000000, notBusinessLines: [{ postedOn: '2026-01-02', amount: 3000000 }] });
    expect(withLine.share.lines.find((l) => l.key === 'putIn')!.amount).toBe(3000000);
    const noLine = buildBalanceSheet({ ...base, cashAtBank: 150000, profitSinceStart: 10000, notBusinessLines: [] });
    expect(noLine.share.lines.find((l) => l.key === 'putIn')!.amount).toBe(3000000);
    expect(noLine.reasons.find((r) => r.key === 'car-no-price')!.done).toBe(true);
  });

  it('a missing bank statement shows as Not yet explained', () => {
    const bs = buildBalanceSheet({ ...base, cashAtBank: null, bankCoveredTo: null, profitSinceStart: 10000 });
    expect(bs.balanced).toBe(false);
    expect(bs.reasons.find((r) => r.key === 'bank-missing')!.done).toBe(false);
  });
});

describe('Projection (done-test 7)', () => {
  const base = { startMonth: '2026-12', startCash: 455900, moneyInMonth: 352000, moneyOutMonth: 254000, carsNow: 3, loans: [] };

  it('with nothing changed, every month repeats the last 12 weeks', () => {
    const p = buildProjection(base, { cars: 3, tripsPercent: 0, purchase: null });
    expect(p.months).toHaveLength(12);
    expect(p.months[0]).toMatchObject({ month: '2026-12', moneyIn: 352000, moneyOut: 254000, change: 98000, endCash: 553900 });
    expect(p.endCash).toBe(455900 + 12 * 98000);
    expect(p.belowZero).toBeNull();
  });

  it('a 4th car bought with a big deposit can take cash below zero, then back', () => {
    const p = buildProjection(base, {
      cars: 3,
      tripsPercent: 0,
      purchase: { label: 'Toyota Axio', price: 2400000, buyMonth: '2027-03', deposit: 1500000, payWith: 'loan', loanPaymentMonth: 35000, earnFrom: '2027-04' },
    });
    expect(p.months[2].moneyIn).toBe(352000);
    expect(p.months[3].notes[0]).toContain('deposit');
    expect(p.belowZero?.from).toBe('2027-03');
    expect(p.lowest.month).toBe('2027-03');
    expect(p.backAboveZero).not.toBeNull();
    const plain = buildProjection(base, { cars: 3, tripsPercent: 0, purchase: null });
    expect(p.months.slice(0, 2)).toEqual(plain.months.slice(0, 2));
    expect(p.months[4].moneyIn).toBeCloseTo((352000 / 3) * 4, 2);
  });

  it('12 weeks to a month', () => {
    expect(monthlyFromWeeks(1200, 12)).toBe(Math.round((100 * 52) / 12 * 100) / 100);
  });
});

describe('Round 2: database totals, more Balance Sheet lines, renewals', () => {
  it('Cash Flow counts lines the database already added up', () => {
    const summed: BankLineLike[] = [
      { accountId: 'a', postedOn: '2026-10-02', amount: -500, kind: 'spending', status: 'to_review', linkType: null, count: 4 },
      { accountId: 'a', postedOn: '2026-10-05', amount: 318000, kind: 'payout', status: 'linked', linkType: 'deposit_week', count: 2 },
    ];
    const cf = buildCashFlow({ from: '2026-10-01', to: '2026-10-31', statements, lines: summed });
    expect(cf.unsortedCount).toBe(4);
    const running = cf.groups.find((g) => g.key === 'running')!;
    expect(running.lines[0].count).toBe(2);
  });

  it('gas card, payouts on the way, parts, owed to drivers and unpaid bills each get a line', () => {
    const setup = normaliseSetup({ books: null, assets: [], loans: [], ownerMoney: [], vehicles: [], accounts: [] });
    const bs = buildBalanceSheet({
      asAt: '2026-11-30', booksStart: '2026-11-30', setup, cashAtBank: 1000, bankCoveredTo: '2026-11-30', cashWithDrivers: 0,
      tollTagBalances: null, owedToOwner: 0, gasCardBalance: 2000, partsInStore: 300, payoutsOnTheWay: 4000,
      owedToDrivers: 700, unpaidBills: 600, profitSinceStart: 0, notBusinessIn: 0, notBusinessOut: 0, unsortedLines: 0,
      activeVehicleIds: [], dayLabel: (d: string) => d,
    });
    const short = bs.owns.find((s) => s.key === 'short')!;
    expect(short.lines.map((l) => l.key)).toEqual(['bank', 'drivers', 'gas', 'payouts', 'parts']);
    expect(short.total).toBe(7300);
    expect(bs.owes.lines.map((l) => l.key)).toEqual(['drivers', 'bills']);
    expect(bs.totalOwes).toBe(1300);
    expect(bs.gap).toBe(6600);
  });

  it('a yearly bill falls on its anniversary, and keeps renewing', () => {
    const bill = { label: 'Insurance', amount: 114000, startDate: '2026-10-15', frequency: 'annually' };
    expect(billDueDates(bill, '2026-12-01', '2028-12-31')).toEqual(['2027-10-15', '2028-10-15']);
    expect(billDueDates({ ...bill, frequency: 'one_time' }, '2026-12-01', '2027-12-31')).toEqual([]);
    expect(billDueDates({ ...bill, frequency: 'monthly', startDate: '2026-01-31' }, '2027-02-01', '2027-02-28')).toEqual(['2027-02-28']);
    expect(billDueDates({ ...bill, frequency: 'weekly', startDate: '2026-12-01' }, '2026-12-01', '2026-12-31')).toHaveLength(5);
  });

  it('renewals land on their month and the spread part is not counted twice', () => {
    const base = { startMonth: '2026-12', startCash: 0, moneyInMonth: 300000, moneyOutMonth: 210000, carsNow: 3, loans: [] };
    const p = buildProjection(
      { ...base, fixedMonth: 10000, bills: [{ label: 'Insurance', amount: 120000, startDate: '2026-10-15', frequency: 'annually' }] },
      { cars: 3, tripsPercent: 0, purchase: null },
    );
    expect(p.months[0].moneyOut).toBe(200000);
    const oct = p.months.find((m) => m.month === '2027-10')!;
    expect(oct.moneyOut).toBe(320000);
    expect(oct.notes[0]).toBe('Insurance J$120,000');
    expect(p.totalOut).toBe(12 * 200000 + 120000);
  });

  it('a bill replaced by its next term is not counted twice', () => {
    const base = { startMonth: '2026-12', startCash: 0, moneyInMonth: 0, moneyOutMonth: 0, carsNow: 1, loans: [], fixedMonth: 0 };
    const p = buildProjection({ ...base, bills: [
      { label: 'GPS', amount: 100, startDate: '2025-10-15', endDate: '2026-10-15', frequency: 'annually', vehicleId: 'v' },
      { label: 'GPS', amount: 100, startDate: '2026-10-15', endDate: '2027-10-14', frequency: 'annually', vehicleId: 'v' },
    ] }, { cars: 1, tripsPercent: 0, purchase: null });
    expect(p.totalOut).toBe(100);
  });

  it('unpaid bills are owed and taken off your share, so the sheet still balances', () => {
    const setup = normaliseSetup({ books: null, assets: [], loans: [], ownerMoney: [], vehicles: [], accounts: [] });
    const bs = buildBalanceSheet({
      asAt: '2026-11-30', booksStart: '2026-11-30', setup, cashAtBank: 0, bankCoveredTo: '2026-11-30', cashWithDrivers: 0,
      tollTagBalances: null, owedToOwner: 0, unpaidBills: 500, profitSinceStart: 0, notBusinessIn: 0, notBusinessOut: 0,
      unsortedLines: 0, activeVehicleIds: [], dayLabel: (x: string) => x,
    });
    expect(bs.gap).toBe(0);
  });
});

describe('Gas card balance on one day', () => {
  const months = [
    { month: '2026-10', final: true, start: 0, topups: 100000, fuel: 60000, cardCharges: 1000, end: 39000 },
    { month: '2026-11', final: true, start: 39000, topups: 50000, fuel: 30000, cardCharges: 500, end: 58500 },
  ];
  const topups = [{ date: '2026-10-02', amount: 100000 }, { date: '2026-11-20', amount: 50000 }];

  it('mid-month: opening + top-ups so far − fuel so far, no card charges yet', () => {
    expect(cardBalanceOnDay(months, topups, '2026-11-15', 12000)).toBe(27000);
    expect(cardBalanceOnDay(months, topups, '2026-11-25', 20000)).toBe(69000);
  });

  it('a finished month on its last day is the statement end; no month yet uses the last end', () => {
    expect(cardBalanceOnDay(months, topups, '2026-11-30', 30000)).toBe(58500);
    expect(cardBalanceOnDay(months, topups, '2026-12-05', 0)).toBe(58500);
    expect(cardBalanceOnDay(months, topups, '2026-09-05', 0)).toBeNull();
  });

  it('no day-by-day fills: the month\'s fuel is spread over its days', () => {
    expect(cardBalanceOnDay(months, topups, '2026-11-15', null)).toBe(39000 - 15000);
  });
});
