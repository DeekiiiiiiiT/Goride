/**
 * Financial statements — cars as assets and car loans (docs/financial-statements-plan.md FS-01, FS-02).
 *
 * Depreciation is straight line: (price − sale value) spread evenly over the months you
 * expect to keep the car. A month you only partly own the car counts by days, so a car
 * bought on the 1st and kept all month always gives exactly the monthly amount.
 *
 * Loans follow their own repayment plan: each monthly payment is interest on what is
 * still owed (rate ÷ 12) and the rest comes off the loan. Payments fall on the same day
 * of the month as the loan started, from the month after.
 */

export type FixedAsset = {
  id: string;
  label: string;
  price: number;
  /** YYYY-MM-DD */
  boughtOn: string;
  /** Whole years, kept for older rows. `lifeMonths` wins when set. */
  lifeYears: number;
  /** How many months you expect to keep it (1–240). */
  lifeMonths?: number | null;
  /** Expected sale value as a percent of the price (0–100). 100% = no depreciation: the books keep the car at what you paid. */
  salvagePercent: number;
  /** YYYY-MM-DD when sold or written off; null = still owned. */
  disposedOn?: string | null;
  /** What it was sold for. null = not sold, or written off with nothing back. */
  soldFor?: number | null;
};

export type Loan = {
  id: string;
  lender: string;
  amount: number;
  /** YYYY-MM-DD the money was borrowed. */
  startOn: string;
  /** Percent a year, e.g. 6.75. */
  annualRate: number;
  monthlyPayment: number;
};

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function r2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

function parts(ymd: string): [number, number, number] {
  return [Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)), Number(ymd.slice(8, 10))];
}

function ymdOf(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Same day `months` later, kept inside the month (31 Jan + 1 → 28/29 Feb). */
function addMonthsKeepDay(ymd: string, months: number, day: number): string {
  const [y, m] = parts(ymd);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return ymdOf(ny, nm, Math.min(day, daysInMonth(ny, nm)));
}

function minYmd(a: string, b: string): string {
  return a < b ? a : b;
}

function maxYmd(a: string, b: string): string {
  return a > b ? a : b;
}

/** Months you expect to keep the car: `lifeMonths` when set, else whole years × 12. */
export function lifeMonthsOf(a: Pick<FixedAsset, 'lifeYears' | 'lifeMonths'>): number {
  const m = Math.round(n(a.lifeMonths));
  if (m > 0) return m;
  return Math.max(1, Math.round(n(a.lifeYears) * 12));
}

/** "6 months", "1 year", "2 years 6 months". */
export function lifeWords(a: Pick<FixedAsset, 'lifeYears' | 'lifeMonths'>): string {
  const total = lifeMonthsOf(a);
  const y = Math.floor(total / 12);
  const m = total % 12;
  const yw = y ? `${y} ${y === 1 ? 'year' : 'years'}` : '';
  const mw = m ? `${m} ${m === 1 ? 'month' : 'months'}` : '';
  return [yw, mw].filter(Boolean).join(' ');
}

/** Depreciation for one full month. */
export function monthlyDepreciation(a: FixedAsset): number {
  const months = lifeMonthsOf(a);
  const salvage = n(a.price) * Math.min(100, Math.max(0, n(a.salvagePercent))) / 100;
  return r2(Math.max(0, n(a.price) - salvage) / months);
}

/** Last day the car still loses value: end of its life, or the day it was sold. */
function lastDepreciationDay(a: FixedAsset): string {
  const [, , d] = parts(a.boughtOn);
  const months = lifeMonthsOf(a);
  const lifeEnd = addMonthsKeepDay(a.boughtOn, months, d);
  // lifeEnd is the anniversary; the last owned day is the day before.
  const [ly, lm, ld] = parts(lifeEnd);
  const dayBefore = new Date(Date.UTC(ly, lm - 1, ld - 1)).toISOString().slice(0, 10);
  return a.disposedOn ? minYmd(dayBefore, a.disposedOn) : dayBefore;
}

/** Depreciation for every day in [from, to], month by month, counted by days in part months. */
export function depreciationBetween(a: FixedAsset, from: string, to: string): number {
  if (!(n(a.price) > 0) || !a.boughtOn) return 0;
  const start = maxYmd(from, a.boughtOn);
  const end = minYmd(to, lastDepreciationDay(a));
  if (end < start) return 0;
  const monthly = monthlyDepreciation(a);
  let total = 0;
  let [y, m] = parts(start);
  for (;;) {
    const dim = daysInMonth(y, m);
    const mFrom = maxYmd(start, ymdOf(y, m, 1));
    const mTo = minYmd(end, ymdOf(y, m, dim));
    if (mFrom > end) break;
    const days = parts(mTo)[2] - parts(mFrom)[2] + 1;
    total += days === dim ? monthly : (monthly * days) / dim;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return r2(total);
}

/** Depreciation so far, from the day bought to `asAt`. */
export function depreciationToDate(a: FixedAsset, asAt: string): number {
  return depreciationBetween(a, a.boughtOn, asAt);
}

/** What the car is worth on `asAt` (price less depreciation so far); 0 once sold. */
export function bookValue(a: FixedAsset, asAt: string): number {
  if (asAt < a.boughtOn) return 0;
  if (a.disposedOn && a.disposedOn < asAt) return 0;
  return r2(n(a.price) - depreciationToDate(a, asAt));
}

/**
 * Profit (or, below zero, loss) on selling the car: what it sold for less what it was
 * worth in the books on the day it went. null = not sold, or no sale price entered.
 */
export function carSaleGain(a: FixedAsset): number | null {
  if (!a.disposedOn || a.soldFor == null || !Number.isFinite(Number(a.soldFor))) return null;
  const worth = n(a.price) - depreciationToDate(a, a.disposedOn);
  return r2(n(a.soldFor) - worth);
}

/** The sale profit, counted on the day the car went, when that day is in [from, to]. */
export function carSaleGainBetween(a: FixedAsset, from: string, to: string): number {
  if (!a.disposedOn || a.disposedOn < from || a.disposedOn > to) return 0;
  return carSaleGain(a) ?? 0;
}

export type LoanPayment = { on: string; interest: number; principal: number; balanceAfter: number };

/** The loan's repayment plan until it is paid off (max 50 years). */
export function loanSchedule(l: Loan): LoanPayment[] {
  const out: LoanPayment[] = [];
  let balance = n(l.amount);
  const rate = Math.max(0, n(l.annualRate)) / 100 / 12;
  const pay = n(l.monthlyPayment);
  if (!(balance > 0) || !(pay > 0) || !l.startOn) return out;
  const day = parts(l.startOn)[2];
  for (let i = 1; i <= 600 && balance > 0.005; i += 1) {
    const interest = r2(balance * rate);
    // A payment smaller than the interest never pays the loan off: stop rather than loop forever.
    if (pay <= interest && i > 1) break;
    const principal = r2(Math.min(balance, Math.max(0, pay - interest)));
    balance = r2(balance - principal);
    out.push({ on: addMonthsKeepDay(l.startOn, i, day), interest, principal, balanceAfter: balance });
  }
  return out;
}

/** Interest on payments that fall in [from, to]. */
export function loanInterestBetween(l: Loan, from: string, to: string): number {
  return r2(loanSchedule(l).filter((p) => p.on >= from && p.on <= to).reduce((s, p) => s + p.interest, 0));
}

/** What is still owed on `asAt` (after every payment up to that day). */
export function loanBalance(l: Loan, asAt: string): number {
  if (asAt < l.startOn) return 0;
  let balance = r2(n(l.amount));
  for (const p of loanSchedule(l)) {
    if (p.on > asAt) break;
    balance = p.balanceAfter;
  }
  return balance;
}

/** Part of the balance due in the 12 months after `asAt`. */
export function loanDueWithinYear(l: Loan, asAt: string): number {
  const [y, m, d] = parts(asAt);
  const yearOn = ymdOf(y + 1, m, Math.min(d, daysInMonth(y + 1, m)));
  return r2(loanSchedule(l).filter((p) => p.on > asAt && p.on <= yearOn).reduce((s, p) => s + p.principal, 0));
}

/** This month's split of the payment, for the "Add a loan" result box. */
export function loanPaymentIn(l: Loan, from: string, to: string): { interest: number; principal: number } {
  const ps = loanSchedule(l).filter((p) => p.on >= from && p.on <= to);
  return {
    interest: r2(ps.reduce((s, p) => s + p.interest, 0)),
    principal: r2(ps.reduce((s, p) => s + p.principal, 0)),
  };
}
