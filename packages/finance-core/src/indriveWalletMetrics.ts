/**
 * InDrive wallet fee + load + bonus rules — shared by per-driver / fleet endpoints and Business Finance.
 * Period: [startDate, endDate] inclusive (YYYY-MM-DD). Lifetime: all rows (no date filter).
 * Loads: canonical `wallet_credit` only (not raw transaction:*).
 * Bonuses: canonical `wallet_bonus` only — credit InDrive put on the driver's wallet, never
 * fleet money. Bonuses raise the estimate but are not loads.
 * Fees: shared platformFeeRecognition (InDrive only).
 */

import { computePlatformFeesPeriodAndLifetime } from './platformFeeRecognition.ts';

/** Match Wallet Center: estimatedBalance below this = "short". */
export const INDRIVE_WALLET_SHORT_THRESHOLD = -0.005;

export function isIndriveWalletShort(estimatedBalance: number): boolean {
  return estimatedBalance < INDRIVE_WALLET_SHORT_THRESHOLD;
}

function ledgerRowDate(raw: unknown): string {
  return raw != null && typeof raw === 'string' ? String(raw).split('T')[0] : '';
}

/** Absolute wallet row amount (wallet_credit and wallet_bonus share this shape). */
function walletInflowAmount(e: Record<string, unknown>): number {
  const net = Number(e.netAmount);
  if (Number.isFinite(net) && Math.abs(net) > 0) return Math.abs(net);
  const gross = Number(e.grossAmount);
  if (Number.isFinite(gross) && Math.abs(gross) > 0) return Math.abs(gross);
  return 0;
}

export function computeIndriveWalletFeesFromLedgerEntries(
  entries: ReadonlyArray<Record<string, unknown>>,
  startDate: string,
  endDate: string,
): { periodFees: number; lifetimeInDriveFees: number } {
  const { periodFees, lifetimeFees } = computePlatformFeesPeriodAndLifetime(
    entries,
    'InDrive',
    startDate,
    endDate,
  );
  return {
    periodFees,
    lifetimeInDriveFees: lifetimeFees,
  };
}

/** Sum canonical wallet_credit amounts (period + lifetime). Bonuses are excluded. */
export function computeIndriveWalletLoadsFromLedgerEntries(
  entries: ReadonlyArray<Record<string, unknown>>,
  startDate: string,
  endDate: string,
): { periodLoads: number; lifetimeLoads: number } {
  let periodLoads = 0;
  let lifetimeLoads = 0;

  for (const e of entries) {
    if (e.eventType !== 'wallet_credit') continue;
    const amt = walletInflowAmount(e);
    if (amt <= 0) continue;
    const d = ledgerRowDate(e.date);
    lifetimeLoads += amt;
    if (d >= startDate && d <= endDate) periodLoads += amt;
  }

  return {
    periodLoads: Number(periodLoads.toFixed(2)),
    lifetimeLoads: Number(lifetimeLoads.toFixed(2)),
  };
}

/**
 * Sum canonical wallet_bonus amounts (period + lifetime).
 * A bonus is InDrive credit put on the driver's wallet — never fleet money going out.
 * Keep in sync with `computeIndriveWalletLoadsFromLedgerEntries` (same row shape, other type).
 */
export function computeIndriveWalletBonusesFromLedgerEntries(
  entries: ReadonlyArray<Record<string, unknown>>,
  startDate: string,
  endDate: string,
): { periodBonuses: number; lifetimeBonuses: number } {
  let periodBonuses = 0;
  let lifetimeBonuses = 0;

  for (const e of entries) {
    if (e.eventType !== 'wallet_bonus') continue;
    const amt = walletInflowAmount(e);
    if (amt <= 0) continue;
    const d = ledgerRowDate(e.date);
    lifetimeBonuses += amt;
    if (d >= startDate && d <= endDate) periodBonuses += amt;
  }

  return {
    periodBonuses: Number(periodBonuses.toFixed(2)),
    lifetimeBonuses: Number(lifetimeBonuses.toFixed(2)),
  };
}

export type IndriveWalletDriverSummaryRow = {
  driverId: string;
  periodLoads: number;
  /** InDrive bonuses credited in the period (not loads, not fleet spend). */
  periodBonuses: number;
  periodFees: number;
  lifetimeLoads: number;
  lifetimeBonuses: number;
  lifetimeInDriveFees: number;
  estimatedBalance: number;
};

export type IndriveWalletFleetTotals = {
  periodLoads: number;
  /** InDrive bonuses credited in the period — separate from loads. */
  periodBonuses: number;
  periodFees: number;
  shortDriverCount: number;
};

type DriverIdRecord = {
  id: string;
  uberDriverId?: string | null;
  inDriveDriverId?: string | null;
};

/** Map Roam id + Uber/InDrive aliases → primary Roam driver id. */
export function buildIndriveWalletDriverAliasMap(
  drivers: ReadonlyArray<DriverIdRecord>,
): Map<string, string> {
  const map = new Map<string, string>();
  for (const d of drivers) {
    const primary = String(d.id || '').trim();
    if (!primary) continue;
    const add = (raw: string | null | undefined) => {
      const id = String(raw || '').trim();
      if (!id) return;
      map.set(id, primary);
      const lc = id.toLowerCase();
      if (lc !== id) map.set(lc, primary);
    };
    add(primary);
    add(d.uberDriverId);
    add(d.inDriveDriverId);
  }
  return map;
}

/**
 * One pass over canonical ledger → per-driver wallet summaries + fleet totals.
 * Loads from wallet_credit; bonuses from wallet_bonus; fees via shared InDrive fee recognition.
 * estimatedBalance = lifetimeLoads + lifetimeBonuses − lifetimeInDriveFees.
 *
 * `ledgerEntries` are the LIFETIME rows — week_summary rows dated by `week_start`.
 * Pass `opts.periodEntries` (range_summary rows dated by their Jamaica `day`) when the
 * caller's range does not start on a Monday: a Monday-dated week row would otherwise be
 * dropped by the period check and the whole week would show $0.00.
 */
export function buildIndriveWalletFleetFromLedger(
  drivers: ReadonlyArray<DriverIdRecord>,
  ledgerEntries: ReadonlyArray<Record<string, unknown>>,
  startDate: string,
  endDate: string,
  opts: { periodEntries?: ReadonlyArray<Record<string, unknown>> } = {},
): { drivers: IndriveWalletDriverSummaryRow[]; totals: IndriveWalletFleetTotals } {
  const aliasToPrimary = buildIndriveWalletDriverAliasMap(drivers);
  const periodSource = opts.periodEntries ?? ledgerEntries;

  const bucketByDriver = (
    entries: ReadonlyArray<Record<string, unknown>>,
  ): Map<string, Record<string, unknown>[]> => {
    const byPrimary = new Map<string, Record<string, unknown>[]>();
    for (const d of drivers) {
      const id = String(d.id || '').trim();
      if (id) byPrimary.set(id, []);
    }
    for (const e of entries) {
      const rawId = String(e.driverId || '').trim();
      if (!rawId) continue;
      const primary = aliasToPrimary.get(rawId) || aliasToPrimary.get(rawId.toLowerCase());
      if (!primary) continue;
      const bucket = byPrimary.get(primary);
      if (!bucket) continue;
      bucket.push(e);
    }
    return byPrimary;
  };

  const byPrimary = bucketByDriver(ledgerEntries);
  // Reuse the same buckets when the caller has no separate period row set (old behaviour).
  const periodByPrimary = periodSource === ledgerEntries ? byPrimary : bucketByDriver(periodSource);

  const rows: IndriveWalletDriverSummaryRow[] = [];
  let totalPeriodLoads = 0;
  let totalPeriodBonuses = 0;
  let totalPeriodFees = 0;
  let shortDriverCount = 0;

  for (const [driverId, entries] of byPrimary) {
    const periodEntries = periodByPrimary.get(driverId) ?? [];
    const lifetimeLoads = computeIndriveWalletLoadsFromLedgerEntries(
      entries,
      startDate,
      endDate,
    ).lifetimeLoads;
    const periodLoads = computeIndriveWalletLoadsFromLedgerEntries(
      periodEntries,
      startDate,
      endDate,
    ).periodLoads;
    const lifetimeBonuses = computeIndriveWalletBonusesFromLedgerEntries(
      entries,
      startDate,
      endDate,
    ).lifetimeBonuses;
    const periodBonuses = computeIndriveWalletBonusesFromLedgerEntries(
      periodEntries,
      startDate,
      endDate,
    ).periodBonuses;
    const lifetimeInDriveFees = computeIndriveWalletFeesFromLedgerEntries(
      entries,
      startDate,
      endDate,
    ).lifetimeInDriveFees;
    const periodFees = computeIndriveWalletFeesFromLedgerEntries(
      periodEntries,
      startDate,
      endDate,
    ).periodFees;
    const estimatedBalance = Number((lifetimeLoads + lifetimeBonuses - lifetimeInDriveFees).toFixed(2));
    if (isIndriveWalletShort(estimatedBalance)) shortDriverCount++;
    totalPeriodLoads += periodLoads;
    totalPeriodBonuses += periodBonuses;
    totalPeriodFees += periodFees;
    rows.push({
      driverId,
      periodLoads,
      periodBonuses,
      periodFees,
      lifetimeLoads,
      lifetimeBonuses,
      lifetimeInDriveFees,
      estimatedBalance,
    });
  }

  return {
    drivers: rows,
    totals: {
      periodLoads: Number(totalPeriodLoads.toFixed(2)),
      periodBonuses: Number(totalPeriodBonuses.toFixed(2)),
      periodFees: Number(totalPeriodFees.toFixed(2)),
      shortDriverCount,
    },
  };
}
