/**
 * Financial statements — Profit & Loss (docs/financial-statements-plan.md §3.1, build step 1).
 *
 * Built on the same Business Finance answer the Overview uses (svc_business_finance_totals
 * → buildBusinessFinanceSummary), so "Profit before depreciation" is always the Overview
 * profit for the same dates (done-test 1). The database adds up; this only lays out lines.
 *
 * Fares are shown in full with Platform fees as their own line (FS-05). Depreciation and
 * loan interest come from the Set up step (FS-01, FS-02); until cars and loans are entered
 * they are null and the statement says so instead of showing J$0.
 *
 * Insurance is the full cost; what drivers pay toward it (Set up, FS-06) is its own line, so
 * once that is entered Profit before depreciation is the Overview profit plus that line.
 */
import type { FinanceTotalsPlatform } from '../businessFinanceSummary.ts';

export type PnlCategory = { kind: string; category: string; amount: number };

/** One period's inputs: the Overview summary pieces plus the per-platform and per-bill totals. */
export type PnlPeriodInput = {
  platforms: FinanceTotalsPlatform[];
  categories: PnlCategory[];
  moneyIn: { fares: number; tips: number; otherIncome: number; rentalIncome?: number; total: number };
  moneyOut: {
    fuel: number;
    tolls: number;
    maintenance: number;
    fixed: number;
    other: number;
    driverPay?: number;
    total: number;
  };
  profit: { fleetProfit: number };
  /** From Set up (cars). null = no car has a price yet. */
  depreciation?: number | null;
  /** From Set up (loans). null = no loan entered yet. */
  loanInterest?: number | null;
  /** From Set up: what drivers paid toward insurance. null = nothing entered. */
  insuranceShare?: number | null;
  /** From Set up: profit (− loss) on cars sold in the period. null = no sale price entered. */
  carSaleGain?: number | null;
};

export type PnlLineKey =
  | 'fares'
  | 'platformFees'
  | 'tips'
  | 'otherIncome'
  | 'rentalIncome'
  | 'driverPay'
  | 'fuel'
  | 'tolls'
  | 'maintenance'
  | 'insurance'
  | 'insuranceShare'
  | 'licences'
  | 'otherCosts'
  | 'depreciation'
  | 'loanInterest'
  | 'carSale';

export type PnlLine = {
  key: PnlLineKey;
  label: string;
  note: string | null;
  /** Signed: money in is +, costs are −. null = not set up yet. */
  amount: number | null;
  compare: number | null;
  /** Fleet page that explains the line. */
  page: string | null;
};

export type PnlTotalKey = 'revenue' | 'grossProfit' | 'beforeDepreciation' | 'profitBeforeTax';

export type PnlSection = {
  key: 'revenue' | 'carCosts' | 'running' | 'carsLoans';
  title: string;
  lines: PnlLine[];
  total: { key: PnlTotalKey; label: string; amount: number; compare: number | null };
};

export type ProfitLossStatement = {
  sections: PnlSection[];
  revenue: number;
  grossProfit: number;
  beforeDepreciation: number;
  profitBeforeTax: number;
  /** Profit before tax ÷ revenue, whole percent. */
  marginPercent: number | null;
  grossMarginPercent: number | null;
  /** Revenue change vs the compare period, whole percent. */
  revenueChangePercent: number | null;
  carsSetUp: boolean;
  loansSetUp: boolean;
};

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function r2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

function pct(part: number, whole: number): number | null {
  return Math.abs(whole) > 0.005 ? Math.round((part / whole) * 100) : null;
}

const PLATFORM_NAMES: Record<string, string> = { uber: 'Uber', indrive: 'InDrive', roam: 'Roam' };

function platformName(raw: string): string {
  const p = String(raw || '').toLowerCase().replace(/[^a-z]/g, '');
  return PLATFORM_NAMES[p] || (raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'Other');
}

/** Same fee rule as recognizeFromPlatformTotals: explicit fees win, else implied fees. */
function platformFee(r: FinanceTotalsPlatform): number {
  const explicit = n(r.explicitFees);
  return explicit > 0 ? explicit : n(r.impliedFees);
}

function activePlatforms(rows: FinanceTotalsPlatform[]): FinanceTotalsPlatform[] {
  return (rows || []).filter((r) => !(platformFee(r) < 0.005 && n(r.fareGross) + n(r.tips) < 0.005));
}

/**
 * Add this period's share of each spread-over-months bill back under the bill's own category
 * (the totals read leaves the one-off payment out), so every P&L line reads its own category
 * (LEDGER-04 / FS-06).
 */
export function withSpreadBillCategories(
  categories: Array<{ kind: string; category: string; amount: number }>,
  coverageByBill: Record<string, number> | null | undefined,
  coveredCategories: Record<string, string> | null | undefined,
): Array<{ kind: string; category: string; amount: number }> {
  const out = (categories || []).map((c) => ({ ...c }));
  for (const [bill, amountRaw] of Object.entries(coverageByBill || {})) {
    const amount = n(amountRaw);
    if (Math.abs(amount) < 0.005) continue;
    const category = String(coveredCategories?.[bill] || 'Fixed overhead');
    const hit = out.find((c) => c.kind === 'fixed' && c.category === category);
    if (hit) hit.amount = r2(n(hit.amount) + amount);
    else out.push({ kind: 'fixed', category, amount: r2(amount) });
  }
  return out;
}

const LICENCE_RE = /licen[cs]e|fitness|registration|permit/i;
const INSURANCE_RE = /insur/i;

type Pieces = {
  fares: number;
  faresNote: string | null;
  platformFees: number;
  tips: number;
  otherIncome: number;
  rentalIncome: number;
  driverPay: number;
  fuel: number;
  tolls: number;
  maintenance: number;
  insurance: number;
  insuranceShare: number | null;
  licences: number;
  otherCosts: number;
  depreciation: number | null;
  loanInterest: number | null;
  carSale: number | null;
};

/**
 * Split one period into statement pieces. Fares − fees + tips + other + rental = Overview money in,
 * and the cost lines add up to Overview money out (insurance takes whatever of "fixed" is not
 * licences or other bills, so the spread-over-months fix in fixed stays exact).
 */
export function pnlPieces(p: PnlPeriodInput): Pieces {
  const rows = activePlatforms(p.platforms);
  const fees = r2(rows.reduce((s, r) => s + platformFee(r), 0));
  // Gross fares from the summary so the lines always tie: fares(after fees) + fees.
  const fares = r2(n(p.moneyIn.fares) + fees);
  const byPlatform = rows
    .map((r) => ({ name: platformName(r.platform), amount: r2(n(r.fareGross)) }))
    .filter((x) => x.amount > 0.005)
    .sort((a, b) => b.amount - a.amount);
  const faresNote = byPlatform.length > 1
    ? byPlatform.map((x) => `${x.name} J$${Math.round(x.amount).toLocaleString('en-US')}`).join(' · ')
    : null;

  // Each line reads its own category (LEDGER-04 / FS-06). Anything in "fixed" that no category
  // explains (rounding, or a cost with no category) goes to Other costs, never to Insurance,
  // so the lines still add up to Overview money out.
  const fixedCats = (p.categories || []).filter((c) => c.kind === 'fixed');
  const sumOf = (pick: (c: { category: string }) => boolean) =>
    r2(fixedCats.filter(pick).reduce((s, c) => s + n(c.amount), 0));
  const licences = sumOf((c) => LICENCE_RE.test(c.category));
  const insurance = sumOf((c) => !LICENCE_RE.test(c.category) && INSURANCE_RE.test(c.category));
  const otherFixedRaw = sumOf((c) => !LICENCE_RE.test(c.category) && !INSURANCE_RE.test(c.category));
  const fixed = n(p.moneyOut.fixed);
  const otherFixed = r2(otherFixedRaw + (fixed - licences - insurance - otherFixedRaw));

  return {
    fares,
    faresNote,
    platformFees: fees,
    tips: r2(n(p.moneyIn.tips)),
    otherIncome: r2(n(p.moneyIn.otherIncome)),
    rentalIncome: r2(n(p.moneyIn.rentalIncome)),
    driverPay: r2(n(p.moneyOut.driverPay)),
    fuel: r2(n(p.moneyOut.fuel)),
    tolls: r2(n(p.moneyOut.tolls)),
    maintenance: r2(n(p.moneyOut.maintenance)),
    insurance,
    insuranceShare: p.insuranceShare == null ? null : r2(n(p.insuranceShare)),
    licences,
    otherCosts: r2(otherFixed + n(p.moneyOut.other)),
    depreciation: p.depreciation == null ? null : r2(n(p.depreciation)),
    loanInterest: p.loanInterest == null ? null : r2(n(p.loanInterest)),
    carSale: p.carSaleGain == null ? null : r2(n(p.carSaleGain)),
  };
}

function totalsOf(x: Pieces) {
  const revenue = r2(x.fares - x.platformFees + x.tips + x.otherIncome + x.rentalIncome);
  const grossProfit = r2(revenue - x.driverPay - x.fuel - x.tolls);
  const beforeDepreciation = r2(grossProfit - x.maintenance - x.insurance + (x.insuranceShare ?? 0) - x.licences - x.otherCosts);
  const profitBeforeTax = r2(beforeDepreciation - (x.depreciation ?? 0) - (x.loanInterest ?? 0) + (x.carSale ?? 0));
  return { revenue, grossProfit, beforeDepreciation, profitBeforeTax };
}

const neg = (v: number | null) => (v == null ? null : r2(-v));

export function buildProfitLoss(current: PnlPeriodInput, compare: PnlPeriodInput | null): ProfitLossStatement {
  const c = pnlPieces(current);
  const p = compare ? pnlPieces(compare) : null;
  const ct = totalsOf(c);
  const pt = p ? totalsOf(p) : null;

  const line = (
    key: PnlLineKey,
    label: string,
    note: string | null,
    amount: number | null,
    prev: number | null,
    page: string | null,
  ): PnlLine => ({ key, label, note, amount, compare: p ? prev : null, page });

  const has = (v: number | undefined) => Math.abs(v ?? 0) > 0.005;
  const hasRental = has(c.rentalIncome) || has(p?.rentalIncome);
  // A company that only rents cars has no fares and no drivers to pay, so those lines would only be J$0.
  const rentalOnly = hasRental && ![c, p].some((x) => x && (has(x.fares) || has(x.platformFees) || has(x.tips) || has(x.driverPay)));

  const revenueLines: PnlLine[] = rentalOnly ? [] : [
    line('fares', 'Fares', c.faresNote, c.fares, p?.fares ?? null, 'reports'),
    line('platformFees', 'Platform fees', 'What Uber and InDrive kept', neg(c.platformFees), neg(p?.platformFees ?? null), 'reports'),
    line('tips', 'Tips', null, c.tips, p?.tips ?? null, 'reports'),
  ];
  if (hasRental) {
    revenueLines.push(line('rentalIncome', 'Rental income', 'Hire and charges, less discounts', c.rentalIncome, p?.rentalIncome ?? null, 'rentals'));
  }
  if (Math.abs(c.otherIncome) > 0.005 || Math.abs(p?.otherIncome ?? 0) > 0.005) {
    revenueLines.push(line('otherIncome', 'Other income', null, c.otherIncome, p?.otherIncome ?? null, 'fleet-financials'));
  }

  const runningLines: PnlLine[] = [
    line('maintenance', 'Maintenance and repairs', null, neg(c.maintenance), neg(p?.maintenance ?? null), 'expense-hub'),
    line('insurance', 'Insurance', 'Full cost, spread over the months each policy covers', neg(c.insurance), neg(p?.insurance ?? null), 'expense-hub'),
    ...(c.insuranceShare != null || p?.insuranceShare != null
      ? [line('insuranceShare', "Drivers' share of insurance", 'What drivers pay toward insurance', c.insuranceShare ?? 0, p ? p.insuranceShare ?? 0 : null, 'fs-setup')]
      : []),
    line('licences', 'Licences and fitness', null, neg(c.licences), neg(p?.licences ?? null), 'expense-hub'),
    line('otherCosts', 'Other costs', null, neg(c.otherCosts), neg(p?.otherCosts ?? null), 'expense-hub'),
  ];

  const sections: PnlSection[] = [
    {
      key: 'revenue',
      title: 'Revenue',
      lines: revenueLines,
      total: { key: 'revenue', label: 'Revenue', amount: ct.revenue, compare: pt?.revenue ?? null },
    },
    {
      key: 'carCosts',
      title: 'Costs of running the cars',
      lines: [
        ...(rentalOnly ? [] : [line('driverPay', 'Driver pay', "Drivers' share of fares, plus tips they kept", neg(c.driverPay), neg(p?.driverPay ?? null), 'driver-settlements')]),
        line('fuel', 'Fuel', 'Company share', neg(c.fuel), neg(p?.fuel ?? null), 'reports'),
        line('tolls', 'Tolls', 'After refunds and paybacks', neg(c.tolls), neg(p?.tolls ?? null), 'reports'),
      ],
      total: { key: 'grossProfit', label: 'Gross profit', amount: ct.grossProfit, compare: pt?.grossProfit ?? null },
    },
    {
      key: 'running',
      title: 'Running the business',
      lines: runningLines,
      total: {
        key: 'beforeDepreciation',
        label: 'Profit before depreciation',
        amount: ct.beforeDepreciation,
        compare: pt?.beforeDepreciation ?? null,
      },
    },
    {
      key: 'carsLoans',
      title: 'Cars and loans',
      lines: [
        line(
          'depreciation',
          'Depreciation',
          c.depreciation == null ? 'Add your car prices in Set up' : 'Cars losing value',
          neg(c.depreciation),
          neg(p?.depreciation ?? null),
          'fs-setup',
        ),
        line(
          'loanInterest',
          'Loan interest',
          c.loanInterest == null ? 'Add any car loan in Set up' : null,
          neg(c.loanInterest),
          neg(p?.loanInterest ?? null),
          'fs-setup',
        ),
        ...(Math.abs(c.carSale ?? 0) > 0.005 || Math.abs(p?.carSale ?? 0) > 0.005
          ? [line('carSale', 'Profit on selling cars', 'Sold for, less what the car was worth in the books', c.carSale ?? 0, p ? p.carSale ?? 0 : null, 'fs-setup')]
          : []),
      ],
      total: { key: 'profitBeforeTax', label: 'Profit before tax', amount: ct.profitBeforeTax, compare: pt?.profitBeforeTax ?? null },
    },
  ];

  return {
    sections,
    ...ct,
    marginPercent: pct(ct.profitBeforeTax, ct.revenue),
    grossMarginPercent: pct(ct.grossProfit, ct.revenue),
    revenueChangePercent: pt && Math.abs(pt.revenue) > 0.005 ? Math.round(((ct.revenue - pt.revenue) / Math.abs(pt.revenue)) * 100) : null,
    carsSetUp: c.depreciation != null,
    loansSetUp: c.loanInterest != null,
  };
}
