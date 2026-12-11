/**
 * Financial statements — Cash Flow Projection (docs/financial-statements-plan.md §3.4).
 *
 * "If the next 12 months are like the last 12 weeks": money in and money out a month come
 * from the average of the last 12 weeks, scaled by the cars working and trips compared with
 * now. Loan payments are added from each loan's plan (they are cash leaving the bank, the
 * whole payment). A planned car purchase adds its deposit, its loan payments, and the
 * average a car earns and costs from the month it starts working.
 */
import { loanSchedule, type Loan } from './assets.ts';

export type ProjectionBase = {
  /** First month shown, YYYY-MM. */
  startMonth: string;
  startCash: number;
  /** Averages a month from the last 12 weeks (whole fleet). */
  moneyInMonth: number;
  moneyOutMonth: number;
  carsNow: number;
  loans: Loan[];
};

export type CarPurchase = {
  label: string;
  price: number;
  /** YYYY-MM */
  buyMonth: string;
  deposit: number;
  payWith: 'loan' | 'cash';
  loanPaymentMonth: number;
  /** YYYY-MM the car starts earning. */
  earnFrom: string;
};

/** cars = cars working from now; a purchase adds one more car from its earnFrom month. */
export type WhatIf = { cars: number; tripsPercent: number; purchase: CarPurchase | null };

export type ProjectionMonth = {
  month: string;
  moneyIn: number;
  moneyOut: number;
  change: number;
  endCash: number;
  notes: string[];
};

export type Projection = {
  months: ProjectionMonth[];
  totalIn: number;
  totalOut: number;
  endCash: number;
  lowest: { month: string; endCash: number };
  belowZero: { from: string; to: string } | null;
  backAboveZero: string | null;
};

function r2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

export function addMonth(ym: string, k: number): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7)) - 1 + k;
  const ny = y + Math.floor(m / 12);
  const nm = ((m % 12) + 12) % 12 + 1;
  return `${ny}-${String(nm).padStart(2, '0')}`;
}

/** 12 weekly totals → a month (52 weeks ÷ 12 months). */
export function monthlyFromWeeks(total: number, weeks: number): number {
  return weeks > 0 ? r2((total / weeks) * (52 / 12)) : 0;
}

export function buildProjection(base: ProjectionBase, whatIf: WhatIf, count = 12): Projection {
  const carsNow = Math.max(1, base.carsNow);
  const perCarIn = base.moneyInMonth / carsNow;
  const perCarOut = base.moneyOutMonth / carsNow;
  const trips = 1 + whatIf.tripsPercent / 100;
  const p = whatIf.purchase;
  const purchaseLoan: Loan | null = p && p.payWith === 'loan' && p.price - p.deposit > 0 && p.loanPaymentMonth > 0
    ? { id: 'plan', lender: 'Planned loan', amount: p.price - p.deposit, startOn: `${p.buyMonth}-01`, annualRate: 0, monthlyPayment: p.loanPaymentMonth }
    : null;
  const schedules = [...base.loans, ...(purchaseLoan ? [purchaseLoan] : [])].map((l) => ({ l, s: loanSchedule(l) }));

  const months: ProjectionMonth[] = [];
  let cash = base.startCash;
  for (let i = 0; i < count; i += 1) {
    const month = addMonth(base.startMonth, i);
    const notes: string[] = [];
    const cars = Math.max(0, whatIf.cars) + (p && month >= p.earnFrom ? 1 : 0);
    let moneyIn = perCarIn * cars * trips;
    let moneyOut = perCarOut * cars * trips;
    for (const { l, s } of schedules) {
      const pay = s.filter((x) => x.on.slice(0, 7) === month).reduce((sum, x) => sum + x.interest + x.principal, 0);
      if (pay > 0) moneyOut += pay;
      if (pay > 0 && l.id === 'plan' && month === addMonth(p!.buyMonth, 1)) notes.push(`Loan for ${p!.label} starts`);
    }
    if (p && month === p.buyMonth) {
      const upfront = p.payWith === 'cash' ? p.price : p.deposit;
      moneyOut += upfront;
      notes.push(`${p.label} ${p.payWith === 'cash' ? 'bought' : 'deposit'} J$${Math.round(upfront).toLocaleString('en-US')}`);
    }
    moneyIn = r2(moneyIn);
    moneyOut = r2(moneyOut);
    const change = r2(moneyIn - moneyOut);
    cash = r2(cash + change);
    months.push({ month, moneyIn, moneyOut, change, endCash: cash, notes });
  }
  const lowest = months.reduce((lo, m) => (m.endCash < lo.endCash ? m : lo), months[0]);
  const below = months.filter((m) => m.endCash < 0);
  const lastBelow = below.length ? below[below.length - 1].month : null;
  const back = lastBelow ? months.find((m) => m.month > lastBelow && m.endCash >= 0)?.month ?? null : null;
  return {
    months,
    totalIn: r2(months.reduce((s, m) => s + m.moneyIn, 0)),
    totalOut: r2(months.reduce((s, m) => s + m.moneyOut, 0)),
    endCash: months.length ? months[months.length - 1].endCash : base.startCash,
    lowest: { month: lowest?.month ?? base.startMonth, endCash: lowest?.endCash ?? base.startCash },
    belowZero: below.length ? { from: below[0].month, to: below[below.length - 1].month } : null,
    backAboveZero: back,
  };
}
