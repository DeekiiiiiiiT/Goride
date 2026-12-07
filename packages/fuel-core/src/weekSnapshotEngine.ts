/**
 * Pure week snapshot money assembly — shared by Deno build-snapshots and golden tests.
 * Aligns settleable spend/shares with scenario Fuel rules (not a raw 50% default).
 */

import {
  assembleLeftoverWeekMoney,
  getCategoryCoverageSplit,
  type FuelCoverageRule,
} from './fuelCoverageSplit.ts';
import {
  isCompanyCashFuelEntry,
  isGasCardFuelEntry,
  isOutOfPocketFuelEntry,
} from './fuelPaymentSource.ts';
import { isJaaStatementLedgerRow } from '../../roam-shared/src/fuel/jaaStatementLedger.ts';

/** Settleable ops spend only — statement ledger rows never count (F2 dual-ledger). */
export function entryCountsInSpend(e: WeekSnapEntry): boolean {
  if (e.countsInFuelSpend === false) return false;
  const meta = e.metadata as Record<string, unknown> | undefined;
  if (isJaaStatementLedgerRow({ entrySource: e.entrySource, metadata: meta })) return false;
  if (meta?.jaaRowKind === 'fee' || meta?.jaaRowKind === 'declined') return false;
  if (meta?.awaitingCardStatement) return false;
  if (meta?.countsInFuelSpend === false) return false;
  return (Number(e.amount) || 0) > 0;
}

/** F-10: partition settleable entries into gas card vs driver cash vs company paid. */
export function partitionWeekSnapSpend(entries: WeekSnapEntry[]): {
  gasCardSpend: number;
  driverSpend: number;
  /** Company paid (petty cash / owner) — not driver money, never paid back to the driver. */
  companyCashSpend: number;
} {
  let gasCardSpend = 0;
  let driverSpend = 0;
  let companyCashSpend = 0;
  for (const e of entries) {
    if (!entryCountsInSpend(e)) continue;
    const amt = Number(e.amount) || 0;
    if (isCompanyCashFuelEntry(e)) companyCashSpend += amt;
    else if (isOutOfPocketFuelEntry(e)) driverSpend += amt;
    else if (isGasCardFuelEntry(e)) gasCardSpend += amt;
    else gasCardSpend += amt; // unclassified settleable → gas (conservative)
  }
  return { gasCardSpend, driverSpend, companyCashSpend };
}

export type WeekSnapFuelRule = {
  coverageType?: string;
  coverageValue?: number;
  rideShareCoverage?: number;
  companyUsageCoverage?: number;
  deadheadCoverage?: number;
  personalCoverage?: number;
  miscCoverage?: number;
  category?: string;
};

export type WeekSnapEntry = {
  id: string;
  amount: number;
  date: string;
  driverId: string;
  vehicleId: string;
  /** Prefer metadata ratio when already stamped by browser calc. */
  driverShareRatio?: number | null;
  /** F-10 / F-6: payment partition fields for gas vs cash freeze. */
  paymentSource?: string | null;
  type?: string;
  entrySource?: string;
  metadata?: unknown;
  /** When false, excluded from spend tiles (countsInFuelSpend). */
  countsInFuelSpend?: boolean;
};

export type WeekSnapCategoryCosts = {
  rideShareCost: number;
  companyUsageCost: number;
  deadheadCost: number;
  personalUsageCost: number;
};

export type WeekSnapDriverContext = {
  driverId: string;
  vehicleId?: string;
  vehicleIds?: string[];
  fuelRule?: WeekSnapFuelRule | null;
  /** When set, leftover + shares use category math (browser parity). */
  categoryCosts?: WeekSnapCategoryCosts | null;
  /** Explicit residual when categories omitted (must not silently wipe). */
  miscellaneousCost?: number | null;
  /** F-1/N-2: first-fill tank-window timing carved before residual. */
  windowTimingCost?: number | null;
  /** N-2: no-odometer fill spend carved before residual. */
  unattributedFillCost?: number | null;
  /** F-10: optional precomputed payment split (client finalize). */
  gasCardSpend?: number | null;
  driverSpend?: number | null;
};

export type BuiltWeekSnapshot = {
  weekStart: string;
  weekEnd: string;
  driverId: string;
  vehicleId: string;
  vehicleIds: string[];
  totalGasCardCost: number;
  gasCardSpend: number;
  driverSpend: number;
  companyShare: number;
  driverShare: number;
  miscellaneousCost: number;
  pendingCount: number;
  status: 'Finalized';
  finalizedAt: string;
  postedDriverShare: number;
  postedCompanyShare: number;
  netPay: number;
  fuelCycles: unknown[];
  orgId: string;
  org_id: string;
  metadata: {
    builtBy: string;
    settledEntries: Array<{
      id: string;
      amount: number;
      date: string;
      driverId: string;
      vehicleId: string;
    }>;
    blendedRatio: number;
    appliedFuelRule?: WeekSnapFuelRule | null;
    brain?: Record<string, unknown> | null;
    /** F-1/N-2: first-fill tank-window timing carved before residual. */
    windowTimingCost?: number;
    /** N-2: no-odometer fill spend carved before residual. */
    unattributedFillCost?: number;
    /** N-17: PA earned $ stamped for server recompute (meta + snap). */
    personalAllowanceEarnedCost?: number;
    /** Spend provenance for freeze — report SoT vs entry-sum fallback. */
    spendSource?: 'report' | 'entry_sum';
  };
};

const EPS = 0.009;

/**
 * Company coverage % for rideshare-heavy weeks (primary gas-card bucket).
 * H-5: Fixed_Amount is an absolute weekly allowance and CANNOT be expressed as a
 * flat percentage — callers must route Fixed_Amount through getCategoryCoverageSplit
 * (see the Fixed_Amount branch in assembleWeekSnapshotsFromCalcInput). This helper
 * is only a percentage fallback for Percentage/Full rules; the 50 returned for
 * Fixed_Amount is never used by the assembler.
 */
export function companyCoveragePercentFromFuelRule(rule?: WeekSnapFuelRule | null): number {
  if (!rule) return 50;
  if (rule.coverageType === 'Full') return 100;
  if (rule.coverageType === 'Fixed_Amount') return 50;
  const pct =
    rule.rideShareCoverage ??
    rule.coverageValue ??
    50;
  const n = Number(pct);
  if (!Number.isFinite(n)) return 50;
  return Math.min(100, Math.max(0, n));
}

export function driverShareRatioFromFuelRule(rule?: WeekSnapFuelRule | null): number {
  return 1 - companyCoveragePercentFromFuelRule(rule) / 100;
}

export function resolveEntryDriverRatio(
  entry: WeekSnapEntry,
  rule?: WeekSnapFuelRule | null,
): number {
  const stamped = Number(entry.driverShareRatio);
  if (Number.isFinite(stamped) && stamped >= 0 && stamped <= 1) return stamped;
  return driverShareRatioFromFuelRule(rule);
}

export function assembleWeekSnapshotsFromCalcInput(input: {
  weekStart: string;
  weekEnd: string;
  orgId: string;
  entriesByDriver: Map<string, WeekSnapEntry[]>;
  driverContexts: Map<string, WeekSnapDriverContext>;
  brainByDriver?: Map<string, Record<string, unknown>>;
  builtBy?: string;
}): BuiltWeekSnapshot[] {
  const {
    weekStart,
    weekEnd,
    orgId,
    entriesByDriver,
    driverContexts,
    brainByDriver,
    builtBy = 'fuel_week_engine',
  } = input;
  const snapshots: BuiltWeekSnapshot[] = [];

  for (const [driverId, entries] of entriesByDriver) {
    if (!entries.length) continue;
    const ctx = driverContexts.get(driverId) || { driverId };
    const rule = ctx.fuelRule || null;
    let totalGasCardCost = 0;
    for (const e of entries) {
      if (!entryCountsInSpend(e)) continue;
      totalGasCardCost += Number(e.amount) || 0;
    }
    if (totalGasCardCost <= EPS) continue;
    let companyShare: number;
    let driverShare: number;
    let miscellaneousCost: number;

    if (ctx.categoryCosts) {
      const money = assembleLeftoverWeekMoney({
        totalSpend: totalGasCardCost,
        rideShareCost: Number(ctx.categoryCosts.rideShareCost) || 0,
        companyUsageCost: Number(ctx.categoryCosts.companyUsageCost) || 0,
        deadheadCost: Number(ctx.categoryCosts.deadheadCost) || 0,
        personalUsageCost: Number(ctx.categoryCosts.personalUsageCost) || 0,
        windowTimingCost: Number(ctx.windowTimingCost) || 0,
        unattributedFillCost: Number(ctx.unattributedFillCost) || 0,
        rule: rule as FuelCoverageRule | null,
      });
      companyShare = money.companyShare;
      driverShare = money.driverShare;
      miscellaneousCost = money.miscellaneousCost;
    } else if (rule?.coverageType === 'Fixed_Amount') {
      // H-5: Fixed_Amount is an absolute weekly allowance, not a percentage. The
      // old ratio path fell back to a flat 50% split (via companyCoveragePercent…)
      // which is wrong. Apply the allowance once through getCategoryCoverageSplit
      // over the settleable spend (treated as the rideShare bucket). Per-entry
      // stamped ratios from browser calc still win.
      let stampedDriver = 0;
      let unstampedSpend = 0;
      for (const e of entries) {
        const amt = Number(e.amount) || 0;
        if (amt <= 0) continue;
        const stamped = Number(e.driverShareRatio);
        if (Number.isFinite(stamped) && stamped >= 0 && stamped <= 1) {
          stampedDriver += amt * stamped;
        } else {
          unstampedSpend += amt;
        }
      }
      const split = getCategoryCoverageSplit(
        'rideShare',
        unstampedSpend,
        rule as FuelCoverageRule,
      );
      driverShare = stampedDriver + split.driver;
      companyShare = Math.max(0, totalGasCardCost - driverShare);
      const explicitMisc = Number(ctx.miscellaneousCost);
      miscellaneousCost = Number.isFinite(explicitMisc) ? explicitMisc : 0;
    } else {
      driverShare = 0;
      for (const e of entries) {
        const amt = Number(e.amount) || 0;
        if (amt <= 0) continue;
        driverShare += amt * resolveEntryDriverRatio(e, rule);
      }
      companyShare = Math.max(0, totalGasCardCost - driverShare);
      const explicitMisc = Number(ctx.miscellaneousCost);
      miscellaneousCost = Number.isFinite(explicitMisc) ? explicitMisc : 0;
    }
    const vehicleIds = [
      ...new Set(
        [
          ...(ctx.vehicleIds || []),
          ctx.vehicleId || '',
          ...entries.map((e) => e.vehicleId),
        ].filter(Boolean),
      ),
    ];
    const vehicleId = ctx.vehicleId || vehicleIds[0] || '';
    const blendedRatio = totalGasCardCost > 0 ? driverShare / totalGasCardCost : 0;

    // F-10: prefer explicit ctx split; else partition from entry payment fields.
    const partitioned = partitionWeekSnapSpend(entries);
    const gasCardSpend =
      ctx.gasCardSpend != null && Number.isFinite(Number(ctx.gasCardSpend))
        ? Number(ctx.gasCardSpend)
        : partitioned.gasCardSpend;
    const driverSpend =
      ctx.driverSpend != null && Number.isFinite(Number(ctx.driverSpend))
        ? Number(ctx.driverSpend)
        : partitioned.driverSpend;

    snapshots.push({
      weekStart,
      weekEnd,
      driverId,
      vehicleId,
      vehicleIds,
      totalGasCardCost,
      gasCardSpend,
      driverSpend,
      companyShare,
      driverShare,
      miscellaneousCost,
      pendingCount: entries.length,
      status: 'Finalized',
      finalizedAt: new Date().toISOString(),
      postedDriverShare: driverShare,
      postedCompanyShare: companyShare,
      netPay: driverSpend - driverShare,
      fuelCycles: [],
      orgId,
      org_id: orgId,
      metadata: {
        builtBy,
        settledEntries: entries.map((e) => ({
          id: e.id,
          amount: Number(e.amount) || 0,
          date: String(e.date || '').split('T')[0],
          driverId: e.driverId || driverId,
          vehicleId: e.vehicleId || vehicleId,
        })),
        blendedRatio,
        appliedFuelRule: rule,
        brain: brainByDriver?.get(driverId) || null,
        windowTimingCost: Number(ctx.windowTimingCost) || 0,
        unattributedFillCost: Number(ctx.unattributedFillCost) || 0,
      },
    });
  }

  return snapshots;
}

/** Compare browser vs Deno money fields within tolerance. */
export function weekSnapshotMoneyDelta(
  a: {
    totalGasCardCost?: number;
    driverShare?: number;
    companyShare?: number;
    miscellaneousCost?: number;
  },
  b: {
    totalGasCardCost?: number;
    driverShare?: number;
    companyShare?: number;
    miscellaneousCost?: number;
  },
): { spend: number; driver: number; company: number; misc: number } {
  return {
    spend: Math.abs((Number(a.totalGasCardCost) || 0) - (Number(b.totalGasCardCost) || 0)),
    driver: Math.abs((Number(a.driverShare) || 0) - (Number(b.driverShare) || 0)),
    company: Math.abs((Number(a.companyShare) || 0) - (Number(b.companyShare) || 0)),
    misc: Math.abs((Number(a.miscellaneousCost) || 0) - (Number(b.miscellaneousCost) || 0)),
  };
}

/** Pending/Verified pool, else all entries (matches Deno settle semantics). */
export function pickSettlePoolEntries<T extends { reconciliationStatus?: string }>(
  weekEntries: T[],
): T[] {
  const pending = weekEntries.filter((e) => {
    const status = String(e.reconciliationStatus || 'Pending');
    return status === 'Pending' || status === 'Verified';
  });
  return pending.length ? pending : weekEntries;
}

/**
 * Map raw week fills + optional per-driver fuel rules into snapshots via the shared assembler.
 * Used by Deno build-snapshots (scenario path + 50% emergency path) and Node parity tests.
 */
export function assembleWeekSnapshotsFromRawEntries(input: {
  weekStart: string;
  weekEnd: string;
  orgId: string;
  entries: Array<{
    id: string;
    amount: number;
    date: string;
    driverId: string;
    vehicleId: string;
    reconciliationStatus?: string;
    driverShareRatio?: number | null;
    paymentSource?: string | null;
    type?: string;
    entrySource?: string;
    metadata?: unknown;
  }>;
  /** Per-driver fuel rule; omit / null → 50% company default. */
  fuelRuleByDriver?: Map<string, WeekSnapFuelRule | null>;
  brainByDriver?: Map<string, Record<string, unknown>>;
  builtBy?: string;
}): BuiltWeekSnapshot[] {
  const byDriver = new Map<string, typeof input.entries>();
  for (const e of input.entries) {
    const driverId = String(e.driverId || '').trim() || `vehicle:${e.vehicleId || 'unknown'}`;
    const list = byDriver.get(driverId) || [];
    list.push({ ...e, driverId });
    byDriver.set(driverId, list);
  }

  const entriesByDriver = new Map<string, WeekSnapEntry[]>();
  const driverContexts = new Map<string, WeekSnapDriverContext>();

  for (const [driverId, weekEntries] of byDriver) {
    const settlePool = pickSettlePoolEntries(weekEntries);
    if (!settlePool.length) continue;
    const snapEntries: WeekSnapEntry[] = settlePool.map((e) => ({
      id: String(e.id),
      amount: Number(e.amount) || 0,
      date: String(e.date || '').split('T')[0],
      driverId: e.driverId || driverId,
      vehicleId: String(e.vehicleId || ''),
      driverShareRatio: e.driverShareRatio,
      paymentSource: e.paymentSource,
      type: e.type,
      entrySource: e.entrySource,
      metadata: e.metadata,
    }));
    entriesByDriver.set(driverId, snapEntries);
    const vehicleIds = [...new Set(snapEntries.map((e) => e.vehicleId).filter(Boolean))];
    driverContexts.set(driverId, {
      driverId,
      vehicleId: vehicleIds[0] || '',
      vehicleIds,
      fuelRule: input.fuelRuleByDriver?.get(driverId) ?? null,
    });
  }

  return assembleWeekSnapshotsFromCalcInput({
    weekStart: input.weekStart,
    weekEnd: input.weekEnd,
    orgId: input.orgId,
    entriesByDriver,
    driverContexts,
    brainByDriver: input.brainByDriver,
    builtBy: input.builtBy,
  });
}
