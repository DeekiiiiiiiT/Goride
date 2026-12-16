/**
 * Fuel Flags monitor — problem fills only (integrity / exception / location / outliers).
 * Disposition (not week lock) resolves open → resolved; lock is a separate status.
 */
import type { FuelEntry } from '../types/fuel';
import { toEntryYmd } from './fuelWeekPeriod';
import { isFuelReconPeriodLocked } from '@roam/fuel-core';
import {
  getDisposition,
  isFlagCodeDisposed,
  type FuelFlagDispositionMap,
  type FuelFlagDispositionRecord,
} from './fuelFlagDisposition';

/** Monitor badges on fill rows. */
export type FuelFillFlagCategory = 'Integrity' | 'Outlier';

export type FuelFillFlagSeverity = 'critical' | 'warning' | 'info';

export type FuelFillFlagReason = {
  code: string;
  label: string;
  category: FuelFillFlagCategory;
  severity: FuelFillFlagSeverity;
  /** Disposition answered this claim — keep for desk/audit, not a close blocker. */
  resolved?: boolean;
  disposition?: FuelFlagDispositionRecord | null;
};

export type FuelFillFlagClassification = {
  entryId: string;
  dateYmd: string;
  categories: FuelFillFlagCategory[];
  reasons: FuelFillFlagReason[];
  primarySeverity: FuelFillFlagSeverity;
  /** True when the fill has at least one monitor flag (open or resolved). */
  isFlagged: boolean;
  /** True when any critical reason is still open (undisposed). */
  hasOpenCritical: boolean;
};

const SEVERITY_RANK: Record<FuelFillFlagSeverity, number> = {
  critical: 3,
  warning: 2,
  info: 1,
};

function meta(entry: FuelEntry): Record<string, unknown> {
  return (entry.metadata || {}) as Record<string, unknown>;
}

function pushReason(
  reasons: FuelFillFlagReason[],
  categories: Set<FuelFillFlagCategory>,
  reason: FuelFillFlagReason,
) {
  reasons.push(reason);
  categories.add(reason.category);
}

/**
 * Classify a fill for the Fuel Flags monitor desk.
 * Pass `outlierEntryIds` (price/station) for Outlier category.
 * Pass `dispositions` so accepted flags show as resolved (not dropped).
 */
export function classifyFuelFillFlags(
  entry: FuelEntry,
  opts?: {
    outlierEntryIds?: ReadonlySet<string>;
    dispositions?: FuelFlagDispositionMap;
    /** "Was it at the pump?": fills whose car was not at the station, with the plain reason. */
    notAtPump?: ReadonlyMap<string, string>;
  },
): FuelFillFlagClassification {
  const categories = new Set<FuelFillFlagCategory>();
  const reasons: FuelFillFlagReason[] = [];
  const m = meta(entry);
  const anomalyReason = String(m.anomalyReason || '').trim();
  const signalTier = String(m.signalTier || '').trim().toLowerCase();
  const integrity = String(m.integrityStatus || '').trim().toLowerCase();
  const location = String(entry.locationStatus || '').trim();
  const odo = Number(entry.odometer);
  // Stamped before blank readings were excluded: 0 was compared to the last fill.
  const falseRegression =
    anomalyReason.toLowerCase() === 'odometer regression' && !(Number.isFinite(odo) && odo > 0);
  const shownReason = falseRegression ? 'Missing odometer' : anomalyReason;

  if (signalTier === 'exception' && !falseRegression) {
    pushReason(reasons, categories, {
      code: 'signal_exception',
      label: shownReason || 'Exception fill',
      category: 'Integrity',
      severity: 'critical',
    });
  }

  if (integrity === 'critical' && !falseRegression) {
    pushReason(reasons, categories, {
      code: 'integrity_critical',
      label: shownReason || 'Integrity critical',
      category: 'Integrity',
      severity: 'critical',
    });
  } else if (falseRegression) {
    pushReason(reasons, categories, {
      code: 'integrity_warning',
      label: 'Missing odometer',
      category: 'Integrity',
      severity: 'warning',
    });
  } else if (integrity === 'warning') {
    pushReason(reasons, categories, {
      code: 'integrity_warning',
      label: anomalyReason || 'Integrity warning',
      category: 'Integrity',
      severity: 'warning',
    });
  }

  if (entry.isFlagged) {
    pushReason(reasons, categories, {
      code: 'is_flagged',
      label: shownReason || 'Fill flagged',
      category: 'Integrity',
      severity: 'warning',
    });
  }

  if (location === 'anomaly') {
    pushReason(reasons, categories, {
      code: 'location_anomaly',
      label: 'Location anomaly',
      category: 'Integrity',
      severity: 'warning',
    });
  }

  if (opts?.outlierEntryIds?.has(entry.id)) {
    pushReason(reasons, categories, {
      code: 'price_outlier',
      label: 'Price / station outlier',
      category: 'Outlier',
      severity: 'warning',
    });
  }

  const pumpLabel = opts?.notAtPump?.get(entry.id);
  if (pumpLabel) {
    pushReason(reasons, categories, {
      code: 'car_not_at_pump',
      label: pumpLabel,
      category: 'Integrity',
      severity: 'warning',
    });
  }

  // Dedupe by code|label; drop generic is_flagged when a more specific integrity_* shares the label.
  const seen = new Set<string>();
  const uniqueReasons = reasons.filter((r) => {
    if (r.code === 'is_flagged' && anomalyReason) {
      const sameLabel = reasons.some(
        (o) =>
          (o.code === 'integrity_critical' || o.code === 'integrity_warning') &&
          o.label === r.label,
      );
      if (sameLabel) return false;
    }
    const key = `${r.code}|${r.label}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const withDisposition = uniqueReasons.map((r) => {
    const disposed = isFlagCodeDisposed({
      entryId: entry.id,
      flagCode: r.code,
      dispositions: opts?.dispositions,
      metadata: m,
    });
    const disposition = getDisposition(opts?.dispositions, entry.id, r.code);
    return {
      ...r,
      resolved: disposed,
      disposition:
        disposition ||
        (disposed && r.code === 'signal_exception'
          ? {
              entryId: entry.id,
              flagCode: r.code,
              action: 'accepted' as const,
              note: String(m.exceptionResolveNote || '') || null,
              at: String(m.exceptionResolvedAt || '') || null,
            }
          : null),
    };
  });

  let primarySeverity: FuelFillFlagSeverity = 'info';
  const openReasons = withDisposition.filter((r) => !r.resolved);
  const severitySource = openReasons.length > 0 ? openReasons : withDisposition;
  for (const r of severitySource) {
    if (SEVERITY_RANK[r.severity] > SEVERITY_RANK[primarySeverity]) {
      primarySeverity = r.severity;
    }
  }

  const catList = (['Integrity', 'Outlier'] as FuelFillFlagCategory[]).filter((c) =>
    categories.has(c),
  );

  const hasOpenCritical = withDisposition.some(
    (r) => r.severity === 'critical' && !r.resolved,
  );

  return {
    entryId: entry.id,
    dateYmd: toEntryYmd(entry.date),
    categories: catList,
    reasons: withDisposition,
    primarySeverity,
    isFlagged: withDisposition.length > 0,
    hasOpenCritical,
  };
}

/**
 * Flag code to accept for a fill — desk + wizard parity.
 * Prefer open critical; else first unresolved reason.
 */
export function resolveOpenFlagCodeForAccept(
  entry: FuelEntry,
  dispositions?: FuelFlagDispositionMap,
): string | null {
  const c = classifyFuelFillFlags(entry, { dispositions });
  const openCritical = c.reasons.find((r) => r.severity === 'critical' && !r.resolved);
  if (openCritical) return openCritical.code;
  const firstOpen = c.reasons.find((r) => !r.resolved);
  return firstOpen?.code ?? null;
}

/** All unresolved reason codes on a fill (desk edit → corrected). */
export function listOpenFlagCodesForEntry(
  entry: FuelEntry,
  dispositions?: FuelFlagDispositionMap,
): string[] {
  return classifyFuelFillFlags(entry, { dispositions })
    .reasons.filter((r) => !r.resolved)
    .map((r) => r.code);
}

/** Week cleared when SQL recon period is locked. */
export function isFuelFillFlagWeekCleared(period: {
  status?: string | null;
  lockedAt?: string | null;
} | null | undefined): boolean {
  return isFuelReconPeriodLocked(period);
}

export type FuelFlagRowStatus = 'open' | 'resolved' | 'cleared_by_lock';

export type FuelFlagDeskRow = FuelFillFlagClassification & {
  entry: FuelEntry;
  /** @deprecated use status — true when not open (legacy Cleared filter). */
  cleared: boolean;
  status: FuelFlagRowStatus;
  plate: string;
  driverName: string;
};

function resolveDeskRowStatus(
  classification: FuelFillFlagClassification,
  weekLocked: boolean,
): FuelFlagRowStatus {
  const openReasons = classification.reasons.filter((r) => !r.resolved);
  if (openReasons.length === 0 && classification.reasons.length > 0) return 'resolved';
  if (weekLocked) return 'cleared_by_lock';
  return 'open';
}

/**
 * Build desk rows for a period window: monitor-flagged fills only.
 */
export function buildFuelFlagDeskRows(
  entries: FuelEntry[],
  opts: {
    weekStartYmd: string;
    weekEndYmd: string;
    weekLocked: boolean;
    outlierEntryIds?: ReadonlySet<string>;
    dispositions?: FuelFlagDispositionMap;
    notAtPump?: ReadonlyMap<string, string>;
    plateByVehicleId?: Map<string, string>;
    driverNameById?: Map<string, string>;
  },
): FuelFlagDeskRow[] {
  const rows: FuelFlagDeskRow[] = [];
  for (const entry of entries) {
    const day = toEntryYmd(entry.date);
    if (day < opts.weekStartYmd || day > opts.weekEndYmd) continue;
    const classification = classifyFuelFillFlags(entry, {
      outlierEntryIds: opts.outlierEntryIds,
      dispositions: opts.dispositions,
      notAtPump: opts.notAtPump,
    });
    if (!classification.isFlagged) continue;
    const plate = entry.vehicleId
      ? opts.plateByVehicleId?.get(entry.vehicleId) || entry.vehicleId.slice(0, 8)
      : '—';
    const driverName = entry.driverId
      ? opts.driverNameById?.get(entry.driverId) || 'Unknown driver'
      : 'Unknown driver';
    const status = resolveDeskRowStatus(classification, opts.weekLocked);
    rows.push({
      ...classification,
      entry,
      cleared: status !== 'open',
      status,
      plate,
      driverName,
    });
  }
  return rows.sort((a, b) => {
    const sev = SEVERITY_RANK[b.primarySeverity] - SEVERITY_RANK[a.primarySeverity];
    if (sev !== 0) return sev;
    return b.dateYmd.localeCompare(a.dateYmd);
  });
}

export type FuelFlagLegendDetailRow = {
  flag: string;
  meaning: string;
};

export type FuelFlagCategoryLegendItem = {
  id: FuelFillFlagCategory;
  title: string;
  body: string;
  detailTitle: string;
  rows: FuelFlagLegendDetailRow[];
  bulletsTitle?: string;
  bullets?: string[];
  note?: string;
};

export const FUEL_FLAG_CATEGORY_LEGEND: FuelFlagCategoryLegendItem[] = [
  {
    id: 'Integrity',
    title: 'Integrity / exception',
    body: 'Problem fills — exception, integrity warnings, flagged capacity issues, location anomaly.',
    detailTitle: 'Integrity / exception',
    rows: [
      {
        flag: 'Exception',
        meaning: 'Hard problem fill — blocks Finalize until you Accept or Edit.',
      },
      {
        flag: 'Integrity critical',
        meaning: 'Auto rules say this fill is badly wrong — fix or explain before you trust it.',
      },
      {
        flag: 'Integrity warning',
        meaning: 'Suspicious fill — check the named reason before Accepting.',
      },
      {
        flag: 'isFlagged',
        meaning: 'Capacity / outlier-style flag — open the row for the specific reason checklist.',
      },
      {
        flag: 'Location anomaly',
        meaning: 'Station / GPS for this fill does not line up — confirm where they fueled.',
      },
    ],
    bulletsTitle: 'Common reasons you will see on a row',
    bullets: [
      'Approaching Capacity',
      'Fragmented Purchase',
      'Tank Overflow',
      'Tank Overfill Anomaly',
      'Soft Anchor / Tank Overfill',
      'High Fuel Consumption',
      'High Transaction Frequency',
      'High Fuel Velocity ($/km)',
      'Odometer Regression',
      'Odometer Gap Detected',
      'Odometer Stagnation',
    ],
  },
  {
    id: 'Outlier',
    title: 'Price outliers',
    body: 'Paid J$ a litre is high versus this station’s recent median for the period.',
    detailTitle: 'Price outliers',
    rows: [
      {
        flag: 'Station median outlier',
        meaning: 'Price per liter is high vs this station’s recent norm — verify receipt $/L.',
      },
    ],
    note: 'Computed for the selected period and stamped as Outlier on matching fills.',
  },
];

export const FUEL_FLAG_RECON_NOTE =
  'Week health and lock blockers (disputes, unexplained money, thin odometer) → Week Reconciliation.';
