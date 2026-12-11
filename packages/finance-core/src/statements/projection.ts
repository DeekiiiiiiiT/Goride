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
  /** Bills and renewals on their own days. When given, the part of moneyOutMonth that is
   *  those bills spread over the months (fixedMonth) is taken out, so they are not counted twice. */
  bills?: ScheduledBill[];
  fixedMonth?: number;
};

/** A recurring bill (insurance, registration, fitness…) from Business Finance. */
export type ScheduledBill = {
  label: string;
  amount: number;
  startDate: string;
  frequency: string;
  /** Last day of this term; a bill stops here when a newer one (same car, same name) takes over. */
  endDate?: string | null;
  vehicleId?: string | null;
};

/** A bill whose term ended and that a newer bill for the same car and name replaced stops at its end. */
export function withRenewalEnds(bills: ScheduledBill[]): Array<ScheduledBill & { stopAfter: string | null }> {
  return bills.map((b) => {
    const end = b.endDate && /^\d{4}-\d{2}-\d{2}$/.test(b.endDate) ? b.endDate : null;
    const replaced = end != null && bills.some((o) => o !== b && o.label === b.label && (o.vehicleId ?? null) === (b.vehicleId ?? null) && o.startDate > b.startDate && o.startDate >= end);
    return { ...b, stopAfter: replaced ? end : null };
  });
}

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

function addMonthsDay(ymd: string, months: number, anchorDay: number): string {
  const [y, m] = ymd.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(anchorDay, last));
  return target.toISOString().slice(0, 10);
}

/** Days a bill falls on between from and to (YYYY-MM-DD, both included). A bill keeps
 *  repeating after its current term, as a renewal. */
export function billDueDates(bill: ScheduledBill, from: string, to: string): string[] {
  const start = String(bill.startDate || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || start > to) return [];
  const f = String(bill.frequency || '').toLowerCase();
  if (f === 'one_time') return start >= from ? [start] : [];
  const out: string[] = [];
  if (f === 'weekly' || f === 'daily') {
    const days = f === 'weekly' ? 7 : 1;
    const t0 = Date.parse(`${start}T00:00:00Z`);
    const lo = Date.parse(`${from}T00:00:00Z`);
    let k = Math.max(0, Math.ceil((lo - t0) / (days * 86400000)));
    for (let guard = 0; guard < 800; guard += 1, k += 1) {
      const d = new Date(t0 + k * days * 86400000).toISOString().slice(0, 10);
      if (d > to) break;
      out.push(d);
    }
    return out;
  }
  const anchor = Number(start.slice(8, 10));
  const stepMonths = f === 'quarterly' ? 3 : f === 'annually' || f === 'yearly' ? 12 : f === 'semi_annually' || f === 'semiannually' ? 6 : 1;
  for (let k = 0; k < 2000; k += 1) {
    const d = addMonthsDay(start, k * stepMonths, anchor);
    if (d > to) break;
    if (d >= from) out.push(d);
  }
  return out;
}

function monthEnd(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** 12 weekly totals → a month (52 weeks ÷ 12 months). */
export function monthlyFromWeeks(total: number, weeks: number): number {
  return weeks > 0 ? r2((total / weeks) * (52 / 12)) : 0;
}

export function buildProjection(base: ProjectionBase, whatIf: WhatIf, count = 12): Projection {
  const carsNow = Math.max(1, base.carsNow);
  const perCarIn = base.moneyInMonth / carsNow;
  const bills = withRenewalEnds(base.bills || []);
  const outAvg = base.bills ? Math.max(0, base.moneyOutMonth - (base.fixedMonth || 0)) : base.moneyOutMonth;
  const perCarOut = outAvg / carsNow;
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
    for (const b of bills) {
      const due = billDueDates(b, `${month}-01`, monthEnd(month)).filter((x) => !b.stopAfter || x <= b.stopAfter);
      if (!due.length) continue;
      const amount = r2(due.length * Math.max(0, Number(b.amount) || 0));
      moneyOut += amount;
      const f = String(b.frequency || '').toLowerCase();
      if (f !== 'monthly' && f !== 'weekly' && f !== 'daily') notes.push(`${b.label} J$${Math.round(amount).toLocaleString('en-US')}`);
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
