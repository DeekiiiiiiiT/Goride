/**
 * Business Finance Overview — one answer from database totals.
 *
 * Input: `svc_business_finance_totals` (the database adds up the ledger) plus the
 * week read (sealed statements, coverage). Output: the four cards, money out by
 * type, and the Profit & Loss lines. Same maths the old browser bundle used
 * (businessFinancePnL + profitAfterCompanyFuel), but on totals, never raw rows.
 *
 * Driver pay (each driver's fare share + the tips passed on to them) is a cost like
 * fuel: it is in money out, and fleet profit = money in − money out (after driver pay).
 * `beforeDriverPay` is kept for the Fleet vs Drivers split.
 */

export type FinanceTotalsPlatform = {
  platform: string;
  explicitFees: number;
  impliedFees: number;
  fareGross: number;
  tips: number;
};

export type FinanceTotalsMoney = {
  fuelGross: number;
  fuelRecovered: number;
  fuelReinstated: number;
  tollPlaza: number;
  tollTripWashed: number;
  tollTripCoverage: number;
  tollRefund: number;
  tollOffsetPlatform: number;
  tollOffsetOther: number;
  tollReinstated: number;
  fixed: number;
  fixedCoveredLump: number;
  maintenance: number;
  operating: number;
  otherIncome: number;
  /** Rental: hire and charges, less discounts. Missing from an older database read = 0. */
  rentalIncome?: number;
  /** Fuel bought for rented cars: no driver week holds it. Part of fuelGross. */
  rentalFuel?: number;
  rowCount: number;
};

export type FinanceTotalsBankWeek = {
  weekStartYmd: string;
  allSum: number;
  orgSum: number;
  platform: string;
};

export type FinanceTotalsDrivers = {
  driverShare: number;
  /** Tips the drivers kept (quota met). Missing from an older database read = 0. */
  tipsPaidToDriver?: number;
  cashWrittenOff: number;
  cashStillHeld: number;
  driversHoldingCash: number;
  weekCount: number;
};

export type FinanceTotals = {
  platforms: FinanceTotalsPlatform[];
  money: FinanceTotalsMoney;
  bankWeeks: FinanceTotalsBankWeek[];
  drivers: FinanceTotalsDrivers;
};

export type FinanceWeekReadLike = {
  weekStatus: 'Closed' | 'Open';
  companyFuelSealed: boolean;
  sealedCompanyShare: number;
  engineCompanyShare: number;
  coverageRecognised: number;
  coveredSourceIds: string[];
};

export type BusinessFinanceSummary = {
  from: string;
  to: string;
  weekStatus: 'Closed' | 'Open';
  moneyIn: { fares: number; tips: number; otherIncome: number; rentalIncome: number; total: number };
  moneyOut: {
    fuel: number;
    tolls: number;
    /** Fleet tag rebates already subtracted from tolls. Never a driver/passenger amount. */
    rebatesMinor: number;
    maintenance: number;
    fixed: number;
    other: number;
    /** Drivers' fare share + tips passed on to them. */
    driverPay: number;
    /** Every cost, driver pay included. */
    total: number;
  };
  /** fleetProfit = money in − money out (after driver pay); marginPercent is on fleetProfit. */
  profit: { beforeDriverPay: number; marginPercent: number | null; driverPay: number; fleetProfit: number };
  driverCash: { stillHeld: number; drivers: number };
  bankWeeks: Array<{ weekStartYmd: string; expected: number; platform: 'uber' | 'indrive' | 'roam' }>;
  notes: string[];
};

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

export function round2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

/** finance-core platformFeeRecognition on per-platform totals. */
export function recognizeFromPlatformTotals(rows: FinanceTotalsPlatform[]): {
  gross: number;
  fees: number;
  tips: number;
} {
  let gross = 0;
  let fees = 0;
  let tips = 0;
  for (const r of rows || []) {
    const explicit = n(r.explicitFees);
    const platformFees = explicit > 0 ? explicit : n(r.impliedFees);
    const platformGross = n(r.fareGross) + n(r.tips);
    if (platformFees < 0.005 && platformGross < 0.005) continue;
    fees += platformFees;
    gross += platformGross;
    tips += n(r.tips);
  }
  return { gross: round2(gross), fees: round2(fees), tips: round2(tips) };
}

/** computeFuelFleetLossNetting on totals. */
export function fuelNetFromTotals(m: FinanceTotalsMoney): { net: number; clipped: boolean } {
  const raw = n(m.fuelGross) - n(m.fuelRecovered) + n(m.fuelReinstated);
  return { net: round2(Math.max(0, raw)), clipped: raw < -0.005 };
}

/** toll-core computeTollFleetLossNetting on totals. */
export function tollNetFromTotals(m: FinanceTotalsMoney): { net: number; clipped: boolean } {
  const coverage = n(m.tollTripCoverage);
  const recovered =
    n(m.tollRefund) + n(m.tollOffsetOther) + coverage + Math.max(0, n(m.tollOffsetPlatform) - coverage);
  const gross = n(m.tollPlaza) + n(m.tollTripWashed);
  const raw = gross - recovered + n(m.tollReinstated);
  return { net: round2(Math.max(0, raw)), clipped: raw < -0.005 };
}

export function bankPlatform(raw: string): 'uber' | 'indrive' | 'roam' {
  const p = String(raw || '').toLowerCase();
  if (p.includes('indrive') || p.includes('in_drive')) return 'indrive';
  if (p.includes('roam')) return 'roam';
  return 'uber';
}

export function buildBusinessFinanceSummary(input: {
  from: string;
  to: string;
  totals: FinanceTotals;
  weekRead: FinanceWeekReadLike | null;
  /**
   * What tolls really cost the company (ledger.toll_fleet_cost_by_day: each toll counted once).
   * When given it replaces the row-sum netting, which counted old-system paybacks twice.
   */
  tollFleetCost?: number | null;
  /** Fleet tag rebates in minor units for the same dates (database sums them). */
  tollFleetRebatesMinor?: number;
}): BusinessFinanceSummary {
  const { totals, weekRead } = input;
  const money = totals.money;
  const notes: string[] = [];

  const recognized = recognizeFromPlatformTotals(totals.platforms);
  const fares = round2(recognized.gross - recognized.fees - recognized.tips);
  const tips = recognized.tips;
  const otherIncome = round2(n(money.otherIncome));
  const rentalIncome = round2(n(money.rentalIncome));
  const moneyInTotal = round2(fares + tips + otherIncome + rentalIncome);

  // Fuel for rented cars is always the fleet's own cost, so it sits beside the driver weeks, never inside them.
  const rentalFuel = round2(Math.max(0, n(money.rentalFuel)));
  const fuelNet = fuelNetFromTotals({ ...money, fuelGross: n(money.fuelGross) - rentalFuel });
  const engine = n(weekRead?.engineCompanyShare);
  const driverFuel = weekRead
    ? round2(weekRead.companyFuelSealed ? n(weekRead.sealedCompanyShare) : engine > 0.005 ? engine : fuelNet.net)
    : fuelNet.net;
  const fuel = round2(driverFuel + rentalFuel);
  if (fuelNet.clipped) notes.push('Fuel paid back was more than fuel bought. Fuel shows J$0.');

  const tollFleetRebates = Math.max(0, Math.round(Number(input.tollFleetRebatesMinor) || 0));
  const tollNet =
    input.tollFleetCost != null && Number.isFinite(Number(input.tollFleetCost))
      ? {
          net: round2(Math.max(0, Number(input.tollFleetCost) - tollFleetRebates / 100)),
          clipped: false,
        }
      : tollNetFromTotals(money);
  if (tollNet.clipped) notes.push('Tolls paid back were more than tolls paid. Tolls show J$0.');

  let fixed = round2(n(money.fixed));
  if (weekRead && n(weekRead.coverageRecognised) > 0.005 && (weekRead.coveredSourceIds || []).length) {
    fixed = round2(fixed - n(money.fixedCoveredLump) + n(weekRead.coverageRecognised));
  }

  const maintenance = round2(n(money.maintenance));
  const writtenOff = round2(n(totals.drivers?.cashWrittenOff));
  const other = round2(n(money.operating) + writtenOff);
  const runningCosts = round2(fuel + tollNet.net + maintenance + fixed + other);
  const driverPay = round2(Math.max(0, n(totals.drivers?.driverShare) + n(totals.drivers?.tipsPaidToDriver)));
  const moneyOutTotal = round2(runningCosts + driverPay);

  const beforeDriverPay = round2(moneyInTotal - runningCosts);
  const fleetProfit = round2(moneyInTotal - moneyOutTotal);

  return {
    from: input.from,
    to: input.to,
    weekStatus: weekRead?.weekStatus ?? 'Open',
    moneyIn: { fares, tips, otherIncome, rentalIncome, total: moneyInTotal },
    moneyOut: {
      fuel,
      tolls: tollNet.net,
      rebatesMinor: input.tollFleetCost != null ? tollFleetRebates : 0,
      maintenance,
      fixed,
      other,
      driverPay,
      total: moneyOutTotal,
    },
    profit: {
      beforeDriverPay,
      marginPercent: moneyInTotal > 0.005 ? Math.round((fleetProfit / moneyInTotal) * 100) : null,
      driverPay,
      fleetProfit,
    },
    driverCash: {
      stillHeld: round2(n(totals.drivers?.cashStillHeld)),
      drivers: Math.max(0, Math.round(n(totals.drivers?.driversHoldingCash))),
    },
    bankWeeks: (totals.bankWeeks || [])
      .map((w) => ({
        weekStartYmd: String(w.weekStartYmd).slice(0, 10),
        expected: round2(n(w.orgSum) > 0.005 ? n(w.orgSum) : n(w.allSum)),
        platform: bankPlatform(w.platform),
      }))
      .filter((w) => w.expected > 0.005),
    notes,
  };
}
