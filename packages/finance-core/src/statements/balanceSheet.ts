/**
 * Financial statements — Balance Sheet (docs/financial-statements-plan.md §3.2).
 *
 * What the business owns, what it owes, and the owner's share, on one day. Roam never
 * forces it to balance: anything left over shows as "Not yet explained" with the usual
 * reasons (a missing bank statement, a car with no price, no opening balances), so the
 * owner can fix the cause.
 */
import { bookValue, depreciationToDate, loanBalance, loanDueWithinYear } from './assets.ts';
import type { SetupRaw } from './setup.ts';

export type BsLine = { key: string; label: string; note: string | null; amount: number; page: string | null };
export type BsSection = { key: string; title: string; lines: BsLine[]; total: number; totalLabel: string };

export type BsReason = {
  key: 'bank-missing' | 'car-no-price' | 'no-opening' | 'unsorted' | 'owner-money';
  text: string;
  sub: string;
  button: string;
  /** Page id, or 'fs-setup' for the Set up tab. */
  page: string;
  done: boolean;
};

export type BalanceSheet = {
  asAt: string;
  owns: BsSection[];
  owes: BsSection;
  share: BsSection;
  totalOwns: number;
  totalOwes: number;
  totalShare: number;
  /** owns − (owes + share). 0 = balanced. */
  gap: number;
  balanced: boolean;
  reasons: BsReason[];
};

export type BalanceSheetInput = {
  asAt: string;
  booksStart: string;
  setup: SetupRaw;
  /** Bank balance on asAt from the statements; null = no statement reaches that far. */
  cashAtBank: number | null;
  bankCoveredTo: string | null;
  cashWithDrivers: number;
  tollTagBalances: number | null;
  owedToOwner: number;
  /** Prepaid fuel left on Roam gas cards; null = no Roam gas cards. */
  gasCardBalance?: number | null;
  /** Parts and supplies in store, not fitted yet; null = no stock kept. */
  partsInStore?: number | null;
  /** Weeks confirmed as paid out by the platform, money not in the bank on asAt. */
  payoutsOnTheWay?: number;
  /** Driver pay worked out and not paid yet. */
  owedToDrivers?: number;
  /** Bills entered and not paid yet. */
  unpaidBills?: number;
  /** Bills paid ahead (insurance, GPS, registration…) not used yet on asAt. */
  billsPaidAhead?: number;
  /** The same on the day before the books start: part of what the business had then. */
  billsPaidAheadAtStart?: number;
  /** Profit before tax from booksStart to asAt (the P&L for that range). */
  profitSinceStart: number;
  /** Bank lines marked Not business between booksStart and asAt. */
  notBusinessIn: number;
  notBusinessOut: number;
  unsortedLines: number;
  /** Ids of cars still working (not Inactive). */
  activeVehicleIds: string[];
  /** Bank lines marked Not business. An owner entry paid through the bank that matches one
   *  (same direction and amount, within 3 days) is already counted there, so not twice. */
  notBusinessLines?: Array<{ postedOn: string; amount: number }>;
  /** Short day label, e.g. "Sat 31 Oct 2026". */
  dayLabel: (ymd: string) => string;
};

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function r2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

function jmd(v: number): string {
  return `J$${Math.round(v).toLocaleString('en-US')}`;
}

function section(key: string, title: string, totalLabel: string, lines: BsLine[]): BsSection {
  return { key, title, lines, totalLabel, total: r2(lines.reduce((s, l) => s + l.amount, 0)) };
}

/** One month of a prepaid gas card account (start, money in, fuel, card charges, end). */
export type CardMonth = { month: string; final: boolean; start: number; topups: number; fuel: number; cardCharges: number; end: number };

/**
 * Gas card balance on one day: the month's opening balance, plus top-ups dated up to the day,
 * less fuel bought up to the day. Card charges land on the month's statement, so they count
 * only from the month's last day. A finished month on its last day is the statement's end.
 * fuelUpToDay null = no day-by-day fills: the month's fuel is spread evenly over its days.
 * null = no month at or before the day.
 */
export function cardBalanceOnDay(
  months: CardMonth[],
  topups: Array<{ date: string; amount: number }>,
  asAt: string,
  fuelUpToDay: number | null,
): number | null {
  const ym = asAt.slice(0, 7);
  const sorted = [...months].sort((a, b) => a.month.localeCompare(b.month));
  const m = sorted.find((x) => x.month === ym);
  if (!m) {
    const before = sorted.filter((x) => x.month < ym);
    return before.length ? r2(before[before.length - 1].end) : null;
  }
  const [y, mo] = ym.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
  if (asAt >= lastDay && m.final) return r2(m.end);
  const topIn = topups.filter((t) => t.date.slice(0, 7) === ym && t.date.slice(0, 10) <= asAt).reduce((s, t) => s + n(t.amount), 0);
  const charges = asAt >= lastDay ? n(m.cardCharges) : 0;
  const fuel = fuelUpToDay == null
    ? (n(m.fuel) * Number(asAt.slice(8, 10))) / Number(lastDay.slice(8, 10))
    : Math.min(n(fuelUpToDay), n(m.fuel) || n(fuelUpToDay));
  return r2(n(m.start) + topIn - fuel - charges);
}

export function buildBalanceSheet(i: BalanceSheetInput): BalanceSheet {
  const owned = i.setup.assets.filter((a) => a.boughtOn <= i.asAt && !(a.disposedOn && a.disposedOn <= i.asAt));
  const paid = r2(owned.reduce((s, a) => s + n(a.price), 0));
  const depSoFar = r2(owned.reduce((s, a) => s + depreciationToDate(a, i.asAt), 0));
  const cars = r2(owned.reduce((s, a) => s + bookValue(a, i.asAt), 0));
  const loans = i.setup.loans.filter((l) => l.startOn <= i.asAt);
  const loanOwed = r2(loans.reduce((s, l) => s + loanBalance(l, i.asAt), 0));
  const loanSoon = r2(Math.min(loanOwed, loans.reduce((s, l) => s + loanDueWithinYear(l, i.asAt), 0)));
  const books = i.setup.books;
  const inRange = (d: string) => d >= i.booksStart && d <= i.asAt;
  const used = new Set<number>();
  const dayGap = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000;
  const inBank = (o: { direction: string; amount: number; onDate: string }) => {
    const want = o.direction === 'in' ? o.amount : -o.amount;
    const k = (i.notBusinessLines || []).findIndex((l, idx) => !used.has(idx) && Math.abs(l.amount - want) < 0.5 && dayGap(l.postedOn, o.onDate) <= 3);
    if (k < 0) return false;
    used.add(k);
    return true;
  };
  const counted = i.setup.ownerMoney.filter((o) => inRange(o.onDate) && !(o.how !== 'cash' && inBank(o)));
  const ownerIn = r2(counted.filter((o) => o.direction === 'in').reduce((s, o) => s + o.amount, 0));
  const ownerOut = r2(counted.filter((o) => o.direction === 'out').reduce((s, o) => s + o.amount, 0));

  // Opening share: what the business had on the first day less what it owed then.
  const startCars = r2(
    i.setup.assets.filter((a) => a.boughtOn < i.booksStart && !(a.disposedOn && a.disposedOn < i.booksStart))
      .reduce((s, a) => s + bookValue(a, i.booksStart), 0),
  );
  const startLoans = r2(i.setup.loans.filter((l) => l.startOn < i.booksStart).reduce((s, l) => s + loanBalance(l, i.booksStart), 0));
  const openingShare = books
    ? r2(n(books.cashAtBank) + n(books.cashWithDrivers) + n(books.gasCard) + n(books.tollTags) + n(i.billsPaidAheadAtStart) + startCars - n(books.billsOwed) - startLoans)
    : 0;

  const longTerm: BsLine[] = [
    {
      key: 'cars',
      label: 'Cars',
      note: owned.length ? `Paid ${jmd(paid)}, less ${jmd(depSoFar)} depreciation so far` : 'Add car prices in Set up',
      amount: cars,
      page: 'fs-setup',
    },
  ];
  const shortTerm: BsLine[] = [
    { key: 'bank', label: 'Cash at bank', note: i.cashAtBank == null ? 'No bank statement for this day yet' : 'From your bank statements', amount: r2(n(i.cashAtBank)), page: 'fleet-financials' },
    { key: 'drivers', label: 'Cash with drivers', note: 'Collected and not handed in yet', amount: r2(n(i.cashWithDrivers)), page: 'driver-settlements' },
  ];
  if (i.tollTagBalances != null) {
    shortTerm.push({ key: 'tags', label: 'Toll tag balances', note: 'Latest balance on each tag', amount: r2(i.tollTagBalances), page: 'toll-tags' });
  }
  if (i.gasCardBalance != null) {
    shortTerm.push({ key: 'gas', label: 'Gas card balance', note: 'Prepaid fuel left on your Roam gas cards', amount: r2(i.gasCardBalance), page: 'fuel-cards' });
  }
  if (n(i.payoutsOnTheWay) > 0.005) {
    shortTerm.push({ key: 'payouts', label: 'Payouts on the way', note: 'Weeks paid out by the platform, not in the bank yet', amount: r2(n(i.payoutsOnTheWay)), page: 'fleet-financials' });
  }
  if (n(i.billsPaidAhead) > 0.005) {
    shortTerm.push({ key: 'prepaid', label: 'Bills paid ahead', note: 'Insurance and other bills not used yet', amount: r2(n(i.billsPaidAhead)), page: 'expense-hub' });
  }
  if (n(i.partsInStore) > 0.005) {
    shortTerm.push({ key: 'parts', label: 'Parts in store', note: 'Parts and supplies not fitted yet', amount: r2(n(i.partsInStore)), page: 'inventory' });
  }

  const owesLines: BsLine[] = [];
  if (n(i.owedToDrivers) > 0.005) {
    owesLines.push({ key: 'drivers', label: 'Owed to drivers', note: 'Driver pay worked out and not paid yet', amount: r2(n(i.owedToDrivers)), page: 'driver-settlements' });
  }
  if (n(i.unpaidBills) > 0.005) {
    owesLines.push({ key: 'bills', label: 'Bills not paid', note: 'Bills entered and not paid yet', amount: r2(n(i.unpaidBills)), page: 'expenses' });
  }
  if (i.owedToOwner > 0.005) {
    owesLines.push({ key: 'owner', label: 'Owed to you', note: 'Company fuel you paid yourself', amount: r2(i.owedToOwner), page: 'fuel-management' });
  }
  if (loans.length) {
    owesLines.push({ key: 'loanSoon', label: 'Car loan · next 12 months', note: null, amount: loanSoon, page: 'fs-setup' });
    owesLines.push({ key: 'loanLater', label: 'Car loan · after that', note: null, amount: r2(loanOwed - loanSoon), page: 'fs-setup' });
  }

  const shareLines: BsLine[] = [
    { key: 'opening', label: `What the business had on ${i.dayLabel(i.booksStart)}`, note: books ? (n(i.billsPaidAheadAtStart) > 0.005 ? `Opening balances and ${jmd(n(i.billsPaidAheadAtStart))} of bills paid ahead, less what it owed` : 'Opening balances, less what it owed') : 'Add opening balances in Set up', amount: openingShare, page: 'fs-setup' },
    { key: 'putIn', label: 'Money you put in', note: i.notBusinessIn > 0.005 ? `Includes ${jmd(i.notBusinessIn)} of bank lines marked Not business` : null, amount: r2(ownerIn + n(i.notBusinessIn)), page: 'fs-setup' },
    { key: 'profit', label: `Profit kept since ${i.dayLabel(i.booksStart)}`, note: 'Profit before tax, from the Profit & Loss', amount: r2(i.profitSinceStart), page: null },
    ...(n(i.unpaidBills) > 0.005
      ? [{ key: 'billsCost', label: 'Bills not paid yet', note: 'A cost not in the Profit & Loss until it is paid', amount: r2(-n(i.unpaidBills)), page: 'expenses' }]
      : []),
    { key: 'tookOut', label: 'Money you took out', note: i.notBusinessOut > 0.005 ? `Includes ${jmd(i.notBusinessOut)} of bank lines marked Not business` : null, amount: r2(-(ownerOut + n(i.notBusinessOut))), page: 'fs-setup' },
  ];

  const owns = [section('long', 'Long-term', 'Long-term', longTerm), section('short', 'Short-term', 'Short-term', shortTerm)];
  const owes = section('owes', 'What the business owes', 'Total owed', owesLines);
  const share = section('share', 'Your share', 'Your share', shareLines);
  const totalOwns = r2(owns.reduce((s, x) => s + x.total, 0));
  const gap = r2(totalOwns - owes.total - share.total);

  const priced = new Set(i.setup.assets.filter((a) => a.vehicleId && !(a.disposedOn && a.disposedOn <= i.asAt)).map((a) => String(a.vehicleId)));
  const unpriced = i.activeVehicleIds.filter((id) => !priced.has(id)).length;
  const reasons: BsReason[] = [
    {
      key: 'bank-missing',
      text: i.cashAtBank == null || (i.bankCoveredTo != null && i.bankCoveredTo < i.asAt)
        ? `Bank statement missing${i.bankCoveredTo ? ` after ${i.dayLabel(i.bankCoveredTo)}` : ''}`
        : 'Bank statements cover this day',
      sub: 'Cash at bank comes from the statements you upload in Bank & Cards.',
      button: 'Upload statement',
      page: 'fleet-financials',
      done: !(i.cashAtBank == null || (i.bankCoveredTo != null && i.bankCoveredTo < i.asAt)),
    },
    {
      key: 'car-no-price',
      text: unpriced ? `${unpriced === 1 ? '1 car has' : `${unpriced} cars have`} no price` : 'Every car has a price',
      sub: 'A car with no price is not counted as something you own.',
      button: 'Add car price',
      page: 'fs-setup',
      done: unpriced === 0,
    },
    {
      key: 'no-opening',
      text: books ? `Opening balances entered (start date ${i.dayLabel(i.booksStart)})` : 'Opening balances not entered',
      sub: 'What the business had and owed on the day your books start.',
      button: 'Open Set up',
      page: 'fs-setup',
      done: Boolean(books),
    },
    {
      key: 'unsorted',
      text: i.unsortedLines ? `${i.unsortedLines} bank ${i.unsortedLines === 1 ? 'line is' : 'lines are'} not sorted yet` : 'Every bank line is sorted',
      sub: 'Lines not sorted cannot be put in the right place.',
      button: 'Open Bank & Cards',
      page: 'fleet-financials',
      done: i.unsortedLines === 0,
    },
  ];

  return {
    asAt: i.asAt,
    owns,
    owes,
    share,
    totalOwns,
    totalOwes: owes.total,
    totalShare: share.total,
    gap,
    balanced: Math.abs(gap) < 1,
    reasons,
  };
}
