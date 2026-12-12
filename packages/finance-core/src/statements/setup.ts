/**
 * Financial statements — Set up (docs/financial-statements-plan.md FS-01..FS-04, Stitch Screens 11–16).
 * Raw rows from svc_fs_setup_get → what the Set up tab shows, and the checks every save goes through.
 */
import {
  bookValue,
  carSaleGainBetween,
  depreciationBetween,
  loanBalance,
  loanInterestBetween,
  loanPaymentIn,
  monthlyDepreciation,
  type FixedAsset,
  type Loan,
} from './assets.ts';

export type SetupBooks = {
  booksStart: string;
  cashAtBank: number;
  cashWithDrivers: number;
  gasCard: number;
  tollTags: number;
  billsOwed: number;
  updatedAt?: string | null;
};

/** own = your own money · cash = business money · loan = a loan (add it under Loans). */
export type CarPaidWith = 'own' | 'cash' | 'loan';
export type SetupAssetRow = FixedAsset & { vehicleId: string | null; paidWith: CarPaidWith };

function paidWithOf(v: unknown): CarPaidWith {
  return v === 'loan' ? 'loan' : v === 'own' ? 'own' : 'cash';
}

/** A car you paid for with your own money, bought between from and to. */
export type CarPaidByYou = { id: string; label: string; boughtOn: string; amount: number };

/** Cars bought with your own money in [from, to]: money you put into the business. */
export function carsPaidByYou(raw: Pick<SetupRaw, 'assets'>, from: string, to: string): CarPaidByYou[] {
  return raw.assets
    .filter((a) => a.paidWith === 'own' && a.boughtOn >= from && a.boughtOn <= to)
    .map((a) => ({ id: a.id, label: a.label, boughtOn: a.boughtOn, amount: r2(n(a.price)) }));
}

/**
 * What Set up shows under "Money between you and the business" as already counted, so the
 * owner never types the same money twice. Built by the server from booksStart to today.
 */
export type OwnerMoneyElsewhere = {
  from: string;
  to: string;
  /** Cars you paid for yourself after the books start. */
  cars: CarPaidByYou[];
  /** Cars bought before the books start: in "what the business had" on day 1. */
  carsBeforeStart: CarPaidByYou[];
  /** Expense Hub payments made with "My own money". */
  expenses: { total: number; count: number };
  /** Company fuel you paid yourself: owed back to you, not money put in. */
  fuelOwedToYou: number;
  putIn: number;
  tookOut: number;
};

export function buildOwnerMoneyElsewhere(i: {
  setup: Pick<SetupRaw, 'assets'>;
  from: string;
  to: string;
  expenses: { total: number; count: number };
  fuelOwedToYou: number;
}): OwnerMoneyElsewhere {
  const cars = carsPaidByYou(i.setup, i.from, i.to);
  const carsBeforeStart = i.setup.assets
    .filter((a) => a.boughtOn < i.from && !(a.disposedOn && a.disposedOn < i.from))
    .map((a) => ({ id: a.id, label: a.label, boughtOn: a.boughtOn, amount: r2(n(a.price)) }));
  const expenses = { total: r2(n(i.expenses.total)), count: Math.max(0, Math.round(n(i.expenses.count))) };
  return {
    from: i.from,
    to: i.to,
    cars,
    carsBeforeStart,
    expenses,
    fuelOwedToYou: r2(n(i.fuelOwedToYou)),
    putIn: r2(cars.reduce((s, c) => s + c.amount, 0) + expenses.total),
    tookOut: 0,
  };
}
export type SetupLoanRow = Loan & { vehicleId: string | null; paidFromAccountId: string | null };
export type OwnerMoneyRow = {
  id: string;
  direction: 'in' | 'out';
  amount: number;
  onDate: string;
  how: 'bank' | 'cash';
  accountId: string | null;
  note: string | null;
};
/** What drivers pay toward insurance (FS-06): a weekly or monthly amount from a day, for one car or all. */
export type InsuranceShareRow = {
  id: string;
  vehicleId: string | null;
  amount: number;
  per: 'week' | 'month';
  fromOn: string;
  toOn: string | null;
  note: string | null;
};
export type SetupVehicle = { id: string; plate: string; make: string | null; model: string | null; year: number | null; status: string | null };
export type SetupAccount = { id: string; bankName: string | null; nickname: string | null; last4: string | null };

export type SetupRaw = {
  books: SetupBooks | null;
  assets: SetupAssetRow[];
  loans: SetupLoanRow[];
  ownerMoney: OwnerMoneyRow[];
  insuranceShares: InsuranceShareRow[];
  vehicles: SetupVehicle[];
  accounts: SetupAccount[];
};

export const DEFAULT_BOOKS_START = '2026-01-01';

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function r2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Tidy the database answer (numbers come back as strings from numeric columns). */
export function normaliseSetup(raw: unknown): SetupRaw {
  const r = (raw || {}) as Record<string, unknown>;
  const arr = (k: string) => (Array.isArray(r[k]) ? (r[k] as Array<Record<string, unknown>>) : []);
  const s = (v: unknown) => (v == null ? null : String(v));
  const d = (v: unknown) => String(v || '').slice(0, 10);
  const b = r.books as Record<string, unknown> | null | undefined;
  return {
    books: b
      ? {
        booksStart: d(b.booksStart) || DEFAULT_BOOKS_START,
        cashAtBank: n(b.cashAtBank),
        cashWithDrivers: n(b.cashWithDrivers),
        gasCard: n(b.gasCard),
        tollTags: n(b.tollTags),
        billsOwed: n(b.billsOwed),
        updatedAt: s(b.updatedAt),
      }
      : null,
    assets: arr('assets').map((a) => ({
      id: String(a.id),
      vehicleId: s(a.vehicleId),
      label: String(a.label || ''),
      price: n(a.price),
      boughtOn: d(a.boughtOn),
      lifeYears: n(a.lifeYears) || 5,
      lifeMonths: Math.round(n(a.lifeMonths)) || (n(a.lifeYears) || 5) * 12,
      salvagePercent: n(a.salvagePercent),
      paidWith: paidWithOf(a.paidWith),
      disposedOn: a.disposedOn ? d(a.disposedOn) : null,
      soldFor: a.soldFor == null || a.soldFor === '' ? null : n(a.soldFor),
    })),
    loans: arr('loans').map((l) => ({
      id: String(l.id),
      lender: String(l.lender || ''),
      vehicleId: s(l.vehicleId),
      amount: n(l.amount),
      startOn: d(l.startOn),
      annualRate: n(l.annualRate),
      monthlyPayment: n(l.monthlyPayment),
      paidFromAccountId: s(l.paidFromAccountId),
    })),
    ownerMoney: arr('ownerMoney').map((o) => ({
      id: String(o.id),
      direction: o.direction === 'out' ? 'out' : 'in',
      amount: n(o.amount),
      onDate: d(o.onDate),
      how: o.how === 'cash' ? 'cash' : 'bank',
      accountId: s(o.accountId),
      note: s(o.note),
    })),
    insuranceShares: arr('insuranceShares').map((x) => ({
      id: String(x.id),
      vehicleId: s(x.vehicleId),
      amount: n(x.amount),
      per: x.per === 'month' ? 'month' : 'week',
      fromOn: d(x.fromOn),
      toOn: x.toOn ? d(x.toOn) : null,
      note: s(x.note),
    })),
    vehicles: arr('vehicles').map((v) => ({
      id: String(v.id),
      plate: String(v.plate || ''),
      make: s(v.make),
      model: s(v.model),
      year: v.year == null ? null : n(v.year),
      status: s(v.status),
    })),
    accounts: arr('accounts').map((a) => ({
      id: String(a.id),
      bankName: s(a.bankName),
      nickname: s(a.nickname),
      last4: s(a.last4),
    })),
  };
}

export type SetupView = SetupRaw & {
  booksStart: string;
  checklist: {
    books: boolean;
    carsPriced: number;
    carsTotal: number;
    loans: number;
    loansOwed: number;
    ownerEntries: number;
    insuranceShares: number;
    noLoans: boolean;
  };
  assetRows: Array<SetupAssetRow & { worthToday: number; monthly: number; car: string }>;
  loanRows: Array<SetupLoanRow & { owedToday: number; car: string | null; thisMonth: { interest: number; principal: number } }>;
  ownerTotals: { putIn: number; tookOut: number };
  insuranceShareRows: Array<InsuranceShareRow & { car: string | null; thisMonth: number }>;
};

export function carName(v: SetupVehicle | undefined): string {
  if (!v) return '';
  return [v.make, v.model, v.year].filter((x) => x != null && String(x).trim() !== '').join(' ');
}

export function buildSetupView(raw: SetupRaw, today: string): SetupView {
  const byId = new Map(raw.vehicles.map((v) => [v.id, v]));
  const monthStart = `${today.slice(0, 8)}01`;
  const activeVehicles = raw.vehicles.filter((v) => String(v.status || '').toLowerCase() !== 'inactive');
  const pricedVehicleIds = new Set(raw.assets.filter((a) => a.vehicleId && !a.disposedOn).map((a) => a.vehicleId as string));
  const assetRows = raw.assets.map((a) => ({
    ...a,
    worthToday: bookValue(a, today),
    monthly: monthlyDepreciation(a),
    car: carName(a.vehicleId ? byId.get(a.vehicleId) : undefined),
  }));
  const loanRows = raw.loans.map((l) => ({
    ...l,
    owedToday: loanBalance(l, today),
    car: l.vehicleId ? byId.get(l.vehicleId)?.plate ?? null : null,
    thisMonth: loanPaymentIn(l, monthStart, today.slice(0, 8) + '31'),
  }));
  return {
    ...raw,
    booksStart: raw.books?.booksStart || DEFAULT_BOOKS_START,
    checklist: {
      books: Boolean(raw.books),
      carsPriced: activeVehicles.filter((v) => pricedVehicleIds.has(v.id)).length,
      carsTotal: activeVehicles.length,
      loans: raw.loans.length,
      loansOwed: r2(loanRows.reduce((s, l) => s + l.owedToday, 0)),
      ownerEntries: raw.ownerMoney.length,
      insuranceShares: raw.insuranceShares.length,
      noLoans: raw.loans.length === 0,
    },
    assetRows,
    loanRows,
    ownerTotals: {
      putIn: r2(raw.ownerMoney.filter((o) => o.direction === 'in').reduce((s, o) => s + o.amount, 0)),
      tookOut: r2(raw.ownerMoney.filter((o) => o.direction === 'out').reduce((s, o) => s + o.amount, 0)),
    },
    insuranceShareRows: raw.insuranceShares.map((x) => ({
      ...x,
      car: x.vehicleId ? byId.get(x.vehicleId)?.plate ?? null : null,
      thisMonth: insuranceShareBetween(x, monthStart, monthEnd(today)),
    })),
  };
}

function monthEnd(ymd: string): string {
  const [y, m] = ymd.slice(0, 7).split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

function dayNumber(ymd: string): number {
  return Math.round(Date.parse(`${ymd}T00:00:00Z`) / 86400000);
}

/**
 * What drivers paid toward insurance between two days: a weekly amount counts 1/7 a day,
 * a monthly amount 12/365 a day, over the days the entry runs inside the range.
 */
export function insuranceShareBetween(x: InsuranceShareRow, from: string, to: string): number {
  const start = x.fromOn > from ? x.fromOn : from;
  const end = x.toOn && x.toOn < to ? x.toOn : to;
  if (!YMD.test(start) || !YMD.test(end) || end < start) return 0;
  const days = dayNumber(end) - dayNumber(start) + 1;
  const perDay = x.per === 'month' ? (n(x.amount) * 12) / 365 : n(x.amount) / 7;
  return r2(perDay * days);
}

/** Depreciation, loan interest and drivers' share of insurance for the P&L; null when nothing is set up. */
export function setupCostsBetween(
  raw: SetupRaw,
  from: string,
  to: string,
): { depreciation: number | null; loanInterest: number | null; insuranceShare: number | null; carSaleGain: number | null } {
  const shares = raw.insuranceShares || [];
  return {
    insuranceShare: shares.length ? r2(shares.reduce((s, x) => s + insuranceShareBetween(x, from, to), 0)) : null,
    depreciation: raw.assets.length ? r2(raw.assets.reduce((s, a) => s + depreciationBetween(a, from, to), 0)) : null,
    loanInterest: raw.loans.length ? r2(raw.loans.reduce((s, l) => s + loanInterestBetween(l, from, to), 0)) : null,
    carSaleGain: raw.assets.some((a) => a.soldFor != null)
      ? r2(raw.assets.reduce((s, a) => s + carSaleGainBetween(a, from, to), 0))
      : null,
  };
}

// ── Checks every save goes through ─────────────────────────────────────

type Clean<T> = { ok: true; data: T } | { ok: false; error: string };

function money(v: unknown): number | null {
  const x = Number(String(v ?? '').replace(/[J$,\s]/g, ''));
  return Number.isFinite(x) ? r2(x) : null;
}

export function cleanBooks(body: Record<string, unknown>, today: string): Clean<Omit<SetupBooks, 'updatedAt'>> {
  const booksStart = String(body.booksStart || '').slice(0, 10);
  if (!YMD.test(booksStart) || booksStart > today) return { ok: false, error: 'Pick the day your books start (not in the future).' };
  const out: Omit<SetupBooks, 'updatedAt'> = { booksStart, cashAtBank: 0, cashWithDrivers: 0, gasCard: 0, tollTags: 0, billsOwed: 0 };
  for (const k of ['cashAtBank', 'cashWithDrivers', 'gasCard', 'tollTags', 'billsOwed'] as const) {
    const v = money(body[k] ?? 0);
    if (v == null || Math.abs(v) > 1e11) return { ok: false, error: 'Amounts must be numbers.' };
    if (k !== 'cashAtBank' && v < 0) return { ok: false, error: 'Only the bank balance can be below zero.' };
    out[k] = v;
  }
  return { ok: true, data: out };
}

export function cleanAsset(
  body: Record<string, unknown>,
  today: string,
): Clean<Omit<SetupAssetRow, 'id'>> {
  const price = money(body.price);
  const boughtOn = String(body.boughtOn || '').slice(0, 10);
  const lifeMonths = Math.round(
    body.lifeMonths != null && body.lifeMonths !== '' ? Number(body.lifeMonths) : Number(body.lifeYears ?? 5) * 12,
  );
  const salvagePercent = Number(body.salvagePercent ?? 20);
  const vehicleId = body.vehicleId ? String(body.vehicleId) : null;
  const label = String(body.label || '').trim().slice(0, 80);
  const disposedOn = body.disposedOn ? String(body.disposedOn).slice(0, 10) : null;
  if (!label) return { ok: false, error: 'Say which car this is.' };
  if (price == null || price <= 0) return { ok: false, error: 'Enter the price you paid.' };
  if (!YMD.test(boughtOn) || boughtOn > today) return { ok: false, error: 'Pick the day you bought it (not in the future).' };
  if (!(lifeMonths >= 1 && lifeMonths <= 240)) return { ok: false, error: 'Keep it between 1 month and 20 years.' };
  const lifeYears = Math.ceil(lifeMonths / 12);
  if (!(salvagePercent >= 0 && salvagePercent <= 100)) return { ok: false, error: 'Sale value must be between 0% and 100%.' };
  if (disposedOn && (!YMD.test(disposedOn) || disposedOn < boughtOn || disposedOn > today)) {
    return { ok: false, error: 'The day it was sold must be after the day you bought it, and not in the future.' };
  }
  const soldForRaw = body.soldFor == null || body.soldFor === '' ? null : money(body.soldFor);
  if (body.soldFor != null && body.soldFor !== '' && (soldForRaw == null || soldForRaw < 0 || soldForRaw > 1e11)) {
    return { ok: false, error: 'Sold for must be an amount.' };
  }
  const soldFor = disposedOn ? soldForRaw : null;
  return {
    ok: true,
    data: {
      vehicleId,
      label,
      price,
      boughtOn,
      lifeYears,
      lifeMonths,
      salvagePercent,
      paidWith: paidWithOf(body.paidWith),
      disposedOn,
      soldFor,
    },
  };
}

export function cleanLoan(body: Record<string, unknown>, today: string): Clean<Omit<SetupLoanRow, 'id'>> {
  const lender = String(body.lender || '').trim().slice(0, 80);
  const amount = money(body.amount);
  const startOn = String(body.startOn || '').slice(0, 10);
  const annualRate = Number(String(body.annualRate ?? '').replace('%', ''));
  const monthlyPayment = money(body.monthlyPayment);
  const paidFromAccountId = body.paidFromAccountId && UUID.test(String(body.paidFromAccountId)) ? String(body.paidFromAccountId) : null;
  if (!lender) return { ok: false, error: 'Enter who lent you the money.' };
  if (amount == null || amount <= 0) return { ok: false, error: 'Enter the amount borrowed.' };
  if (!YMD.test(startOn) || startOn > today) return { ok: false, error: 'Pick the day you got the loan (not in the future).' };
  if (!(annualRate >= 0 && annualRate <= 100)) return { ok: false, error: 'Enter the interest rate a year, like 6.75.' };
  if (monthlyPayment == null || monthlyPayment <= 0) return { ok: false, error: 'Enter the payment a month.' };
  if (r2((amount * annualRate) / 1200) >= monthlyPayment) {
    return { ok: false, error: 'That payment is not more than the interest, so the loan would never be paid off. Check the numbers.' };
  }
  return {
    ok: true,
    data: { lender, vehicleId: body.vehicleId ? String(body.vehicleId) : null, amount, startOn, annualRate, monthlyPayment, paidFromAccountId },
  };
}

export function cleanInsuranceShare(body: Record<string, unknown>, today: string): Clean<Omit<InsuranceShareRow, 'id'>> {
  const amount = money(body.amount);
  const fromOn = String(body.fromOn || '').slice(0, 10);
  const toOn = body.toOn ? String(body.toOn).slice(0, 10) : null;
  if (amount == null || amount <= 0) return { ok: false, error: 'Enter what drivers pay.' };
  if (body.per !== 'week' && body.per !== 'month') return { ok: false, error: 'Pick a week or a month.' };
  if (!YMD.test(fromOn) || fromOn > today) return { ok: false, error: 'Pick the day it started (not in the future).' };
  if (toOn && (!YMD.test(toOn) || toOn < fromOn)) return { ok: false, error: 'The day it stopped must be after the day it started.' };
  const note = String(body.note || '').trim().slice(0, 500) || null;
  return {
    ok: true,
    data: { vehicleId: body.vehicleId ? String(body.vehicleId) : null, amount, per: body.per, fromOn, toOn, note },
  };
}

export function cleanOwnerMoney(body: Record<string, unknown>, today: string): Clean<Omit<OwnerMoneyRow, 'id'>> {
  const amount = money(body.amount);
  const onDate = String(body.onDate || '').slice(0, 10);
  if (body.direction !== 'in' && body.direction !== 'out') return { ok: false, error: 'Pick "I put money in" or "I took money out".' };
  if (amount == null || amount <= 0) return { ok: false, error: 'Enter the amount.' };
  if (!YMD.test(onDate) || onDate > today) return { ok: false, error: 'Pick the day (not in the future).' };
  const note = String(body.note || '').trim().slice(0, 500) || null;
  const how = body.how === 'cash' ? 'cash' : 'bank';
  const accountId = how === 'bank' && body.accountId && UUID.test(String(body.accountId)) ? String(body.accountId) : null;
  return { ok: true, data: { direction: body.direction, amount, onDate, how, accountId, note } };
}
