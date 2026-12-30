/**
 * Close Week Uber cash refresh — week-scoped preview/commit.
 * Same write building blocks as Imports, with bundle gates, week filter,
 * duplicate hard-block, and no auto week sync (caller decides).
 */
import { api, fetchFleetTimezone } from '../services/api';
import {
  isReconUnavailable,
  ReconApiError,
  registerReconImport,
} from '../services/reconApi';
import { tripCalibrationService } from '../services/tripCalibrationService';
import { supabase } from '../utils/supabase/client';
import {
  DEFAULT_FIELDS,
  mergeAndProcessData,
  type FileData,
} from './csvHelpers';
import { computeImportBundleFingerprint } from './importBundleFingerprint';
import { uberWeekNeedsStatement } from '@roam/finance-core';
import { uberDriverActivityFromFiles } from './uberDriverActivitySummary';
import { buildCanonicalImportEvents, tripDateBounds } from './buildCanonicalImportEvents';
import { buildPaymentLedgerCanonicalEvents } from './buildPaymentLedgerCanonicalEvents';
import { correctionsForWeek, withoutCorrectionOnlyTrips } from './uberCorrectionLines';
import { validateMergedImportPreview } from './importValidation';
import type { Trip } from '../types/data';
import type { LateRowsMoved } from '../types/ledgerCanonical';
import {
  assertUberCashRefreshBundle,
  isYmdInWeek,
  tripYmd,
  weekEndYmd,
} from './uberCashRefreshScope';

export {
  assertUberCashRefreshBundle,
  isYmdInWeek,
  tripYmd,
  weekEndYmd,
} from './uberCashRefreshScope';

const UBER_FILE_TYPES = new Set([
  'uber_trip',
  'uber_payment',
  'uber_payment_driver',
  'uber_payment_org',
  'uber_driver_quality',
  'uber_vehicle_performance',
  'uber_driver_activity',
  'uber_driver_time_distance',
  'uber_vehicle_time_distance',
]);

export function isUberImportFileType(type: FileData['type']): boolean {
  return UBER_FILE_TYPES.has(type);
}

export type UberCashRefreshPreview = {
  weekKey: string;
  weekEnd: string;
  tripCountInWeek: number;
  tripCountOutsideWeek: number;
  paymentLineCount: number;
  statementCashTotal: number;
  tripCashTotal: number;
  cashDelta: number;
  hasDriverPayments: boolean;
  hasTripOrTx: boolean;
  contentFingerprint: string;
  /** Existing trips in payload that already have cash_wash (best-effort). */
  existingCashWashCount: number;
  overwriteTripCount: number;
};

export type MovedForwardLine = LateRowsMoved & { driverName: string };

export type CommitUberImportResult = {
  /** Uber rows dated in a closed week that were added to the next open week instead. */
  movedForward: MovedForwardLine[];
  batchId: string;
  tripCount: number;
  statementCashTotal: number;
  tripCashTotal: number;
  preview: UberCashRefreshPreview;
};

/** One line per driver and week; names come from the uploaded payment rows. */
export function summariseMovedForward(
  moved: LateRowsMoved[],
  lines: Array<{ driverId?: string; driverFirstName?: string; driverLastName?: string }>,
): MovedForwardLine[] {
  const names = new Map<string, string>();
  for (const l of lines) {
    const id = String(l.driverId || '');
    const name = [l.driverFirstName, l.driverLastName].filter(Boolean).join(' ').trim();
    if (id && name && !names.has(id)) names.set(id, name);
  }
  const byKey = new Map<string, MovedForwardLine>();
  for (const m of moved) {
    const key = `${m.driverId}|${m.fromWeek}|${m.toWeek}`;
    const cur = byKey.get(key);
    if (cur) {
      cur.rows += m.rows;
      cur.amount = Math.round((cur.amount + m.amount) * 100) / 100;
    } else {
      byKey.set(key, { ...m, driverName: names.get(m.driverId) || 'Driver' });
    }
  }
  return [...byKey.values()];
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "30 Nov" from 2026-11-30. */
export function shortDay(ymd: string): string {
  const [, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
  if (!m || !d) return String(ymd);
  return `${d} ${SHORT_MONTHS[m - 1]}`;
}

/** "1 Uber adjustment from the closed week of 30 Nov was added to the week of 7 Dec: −J$1,190.15 (Keron Brown)." */
export function movedForwardMessage(m: MovedForwardLine): string {
  const sign = m.amount < 0 ? '−' : '';
  const money = Math.abs(m.amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const lines = m.rows === 1 ? '1 Uber adjustment' : `${m.rows} Uber adjustments`;
  const verb = m.rows === 1 ? 'was' : 'were';
  return `${lines} from the closed week of ${shortDay(m.fromWeek)} ${verb} added to the week of ${shortDay(m.toWeek)}: ${sign}J$${money} (${m.driverName}).`;
}

async function chunkedImport<T>(
  items: T[],
  runner: (chunk: T[]) => Promise<{ imported?: number; skipped?: number } | void>,
  size = 200,
): Promise<{ imported: number; skipped: number }> {
  let imported = 0;
  let skipped = 0;
  for (let i = 0; i < items.length; i += size) {
    const chunk = items.slice(i, i + size);
    const r = await runner(chunk);
    imported += r?.imported ?? chunk.length;
    skipped += r?.skipped ?? 0;
  }
  return { imported, skipped };
}

async function buildMergedUberBundle(uploadedFiles: FileData[]) {
  const uberFiles = uploadedFiles.filter((f) => isUberImportFileType(f.type));
  if (uberFiles.length === 0) {
    throw new Error('Drop Uber CSVs (payments_driver, payments_transaction, trips, …).');
  }
  assertUberCashRefreshBundle(uberFiles);

  const fleetTimezone = await fetchFleetTimezone();
  const merged = mergeAndProcessData(uberFiles, DEFAULT_FIELDS, undefined, [], fleetTimezone);
  const trips = (merged.trips || []).map((t) => ({
    ...t,
    platform: (t.platform || 'Uber') as Trip['platform'],
  })) as Trip[];

  const validation = validateMergedImportPreview({
    trips,
    organizationMetrics: merged.organizationMetrics || [],
    uploadedFiles: uberFiles,
    uberStatementsByDriverId: merged.uberStatementsByDriverId,
    disputeRefunds: merged.disputeRefunds || [],
  });
  if (!validation.ok) {
    throw new Error(validation.errors.join(' ') || 'Import validation failed');
  }

  const calibratedTrips = withoutCorrectionOnlyTrips(await tripCalibrationService.calibrateTrips(trips));
  const contentFingerprint = await computeImportBundleFingerprint(uberFiles);
  return { uberFiles, merged, calibratedTrips, contentFingerprint };
}

function scopeTripsToWeek(trips: Trip[], weekKey: string) {
  const inWeek: Trip[] = [];
  let outside = 0;
  for (const t of trips) {
    const ymd = tripYmd(t);
    if (!ymd || isYmdInWeek(ymd, weekKey)) inWeek.push(t);
    else outside += 1;
  }
  return { inWeek, outside };
}

async function countExistingCashWash(weekKey: string): Promise<number> {
  try {
    const end = weekEndYmd(weekKey);
    const res = await api.getTripsFiltered({
      startDate: weekKey,
      endDate: end,
      limit: 500,
    } as Parameters<typeof api.getTripsFiltered>[0]);
    const trips =
      (res as { data?: Trip[] }).data ||
      (res as { trips?: Trip[] }).trips ||
      (Array.isArray(res) ? (res as Trip[]) : []);
    return trips.filter((t) => t?.tollRefundResolution?.status === 'cash_wash').length;
  } catch {
    return 0;
  }
}

export async function previewUberCashRefresh(
  uploadedFiles: FileData[],
  weekKey: string,
): Promise<UberCashRefreshPreview> {
  const wk = weekKey.slice(0, 10);
  const { merged, calibratedTrips, contentFingerprint } = await buildMergedUberBundle(uploadedFiles);
  const { inWeek, outside } = scopeTripsToWeek(calibratedTrips, wk);
  if (calibratedTrips.length > 0 && inWeek.length === 0) {
    throw new Error(`No trips fall in week of ${wk}. Check the CSV dates.`);
  }
  if (outside > 0 && outside > inWeek.length * 2) {
    throw new Error(
      `Most trips (${outside}) are outside week ${wk}. Use Data Imports for multi-week bundles.`,
    );
  }

  // Every payment row goes in. Rows dated in a closed week are moved forward by the server.
  const paymentLines = merged.paymentLedgerLines || [];

  const statementCashTotal = Object.values(merged.uberStatementsByDriverId || {}).reduce(
    (s, t) => s + Math.abs(Number(t?.cashCollected) || 0),
    0,
  );
  const tripCashTotal = inWeek
    .filter((t) => String(t.platform || '').toLowerCase() === 'uber')
    .reduce((s, t) => s + Math.abs(Number(t.cashCollected) || 0), 0);

  const ids = inWeek.map((t) => String(t.id || '')).filter(Boolean);
  let existingCashWashCount = 0;
  try {
    existingCashWashCount = await countExistingCashWash(wk);
  } catch {
    existingCashWashCount = 0;
  }

  return {
    weekKey: wk,
    weekEnd: weekEndYmd(wk),
    tripCountInWeek: inWeek.length,
    tripCountOutsideWeek: outside,
    paymentLineCount: paymentLines.length,
    statementCashTotal,
    tripCashTotal,
    cashDelta: statementCashTotal - tripCashTotal,
    hasDriverPayments: true,
    hasTripOrTx: true,
    contentFingerprint,
    existingCashWashCount,
    overwriteTripCount: inWeek.length,
  };
}

/**
 * @deprecated Prefer previewUberCashRefresh + commitUberCashRefresh for Close Week.
 * Kept for callers that pass files without week scope (still enforces full bundle).
 */
export async function commitUberImportFromFiles(
  uploadedFiles: FileData[],
  opts?: { weekKey?: string; closeWeekMode?: boolean },
): Promise<CommitUberImportResult> {
  return commitUberCashRefresh(uploadedFiles, opts?.weekKey || '', {
    closeWeekMode: opts?.closeWeekMode !== false,
  });
}

/** P2: wrap legacy Uber commit with recon import_batches coverage metadata. */
export async function registerUberBundleWithRecon(opts: {
  batchId: string;
  organizationId?: string | null;
  /** The week the upload is for (Week Reconciliation); the server checks coverage against it. */
  weekKey?: string | null;
  /** Stated statement period. Falls back to the trip span. */
  coverageStart?: string | null;
  coverageEnd?: string | null;
  dataPeriodStart?: string | null;
  dataPeriodEnd?: string | null;
  rowsCommitted?: number;
}): Promise<void> {
  const dataStart = opts.dataPeriodStart?.slice(0, 10);
  const dataEnd = opts.dataPeriodEnd?.slice(0, 10);
  const coverageStart = opts.coverageStart?.slice(0, 10) || dataStart;
  const coverageEnd = opts.coverageEnd?.slice(0, 10) || dataEnd;
  if (!coverageStart || !coverageEnd || !dataStart || !dataEnd) return;
  const importId = crypto.randomUUID();
  try {
    await registerReconImport(importId, {
      batchId: opts.batchId,
      sourceId: 'uber_bundle',
      coverageStart,
      coverageEnd,
      dataStart,
      dataEnd,
      semanticKey: opts.organizationId
        ? `uber:${opts.organizationId}:${coverageStart}:${coverageEnd}`
        : undefined,
      rowsCommitted: opts.rowsCommitted,
      ...(opts.weekKey ? { weekKey: opts.weekKey.slice(0, 10) } : {}),
    });
  } catch (e) {
    // R3-10: only swallow when recon wizard API is not deployed; otherwise surface.
    if (isReconUnavailable(e) || (e instanceof ReconApiError && e.status === 404)) return;
    throw e instanceof Error ? e : new Error(String(e));
  }
}

export async function commitUberCashRefresh(
  uploadedFiles: FileData[],
  weekKey: string,
  opts?: { closeWeekMode?: boolean },
): Promise<CommitUberImportResult> {
  const closeWeekMode = opts?.closeWeekMode !== false;
  const wk = weekKey.slice(0, 10);
  if (!wk) throw new Error('weekKey is required for Uber cash refresh');

  const preview = await previewUberCashRefresh(uploadedFiles, wk);
  const { uberFiles, merged, calibratedTrips, contentFingerprint } = await buildMergedUberBundle(
    uploadedFiles,
  );
  const { inWeek } = scopeTripsToWeek(calibratedTrips, wk);

  const batchId = crypto.randomUUID();
  const orgForBatch = merged.organizationMetrics?.[0] ?? null;
  const tripBounds = tripDateBounds(inWeek);
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const uploadedBy = session?.user?.email?.trim() || session?.user?.id || undefined;

  // Uber's payments file can span two weeks. Every row is sent on its own date
  // (reportingDay); the server moves rows dated in a closed week into the next open week, books
  // corrections to older trips on their own, and reports moved ones in movedForward (late_rows_forward.ts).
  const paymentLines = correctionsForWeek(merged.paymentLedgerLines || [], wk, inWeek);
  const usesLineSsot = paymentLines.length > 0;
  const tripsForSave = inWeek.map((t) => ({
    ...t,
    batchId,
    ...(usesLineSsot ? { usesPaymentLineSsot: true } : {}),
  }));

  await api.createBatch({
    id: batchId,
    fileName: uberFiles.map((f) => f.name).join(', '),
    uploadDate: new Date().toISOString(),
    status: 'processing',
    recordCount: tripsForSave.length,
    type: 'merged_import',
    processedBy: uploadedBy || 'Close Week',
    contentFingerprint,
    periodStart: wk,
    periodEnd: weekEndYmd(wk),
    dataPeriodStart: tripBounds.min || wk,
    dataPeriodEnd: tripBounds.max || weekEndYmd(wk),
    uploadedBy,
    usesPaymentLineSsot: usesLineSsot,
    paymentLedgerLineCount: paymentLines.length,
    driverActivity: uberDriverActivityFromFiles(uberFiles),
  });

  const TRIP_CHUNK = 15;
  for (let i = 0; i < tripsForSave.length; i += TRIP_CHUNK) {
    await api.saveTrips(tripsForSave.slice(i, i + TRIP_CHUNK));
  }
  if ((merged.driverMetrics || []).length > 0) {
    await api.saveDriverMetrics(merged.driverMetrics);
  }
  if ((merged.vehicleMetrics || []).length > 0) {
    try {
      await api.saveVehicleMetrics(merged.vehicleMetrics);
    } catch (e) {
      console.warn('[CloseWeek Uber cash refresh] vehicle metrics skipped', e);
    }
  }
  if (orgForBatch) {
    await api.saveFinancials(orgForBatch);
  }

  const paymentLineEvents =
    paymentLines.length > 0
      ? buildPaymentLedgerCanonicalEvents(
          paymentLines.map((l) => ({ ...l, batchId })),
          batchId,
          contentFingerprint,
        )
      : [];
  const heldWeek = uberWeekNeedsStatement(wk);
  const canonicalEvents = [
    ...paymentLineEvents,
    ...buildCanonicalImportEvents({
      batchId,
      sourceFileHash: contentFingerprint,
      trips: tripsForSave,
      organizationMetrics: orgForBatch,
      uberStatementsByDriverId: merged.uberStatementsByDriverId,
      disputeRefunds: merged.disputeRefunds || [],
      paymentLineEvents,
    }),
  ].map((event) =>
    heldWeek
      ? {
          ...event,
          metadata: { ...(event.metadata || {}), heldUntilUberStatement: true, weekKey: wk },
        }
      : event,
  );

  const moved: LateRowsMoved[] = [];
  const keepMoved = (r: { movedForward?: LateRowsMoved[] } | undefined) => {
    if (Array.isArray(r?.movedForward)) moved.push(...r.movedForward);
  };
  if (canonicalEvents.length > 0) {
    let confirmSignedWeek = false;
    const CANONICAL_APPEND_MAX = 200;
    for (let i = 0; i < canonicalEvents.length; i += CANONICAL_APPEND_MAX) {
      const chunk = canonicalEvents.slice(i, i + CANONICAL_APPEND_MAX);
      try {
        keepMoved(
          await api.appendCanonicalLedgerEvents(chunk, {
            confirmSignedWeek,
            confirmDuplicateFile: false,
          }),
        );
      } catch (err: any) {
        if (err?.code === 'DUPLICATE_FILE_HASH') {
          if (closeWeekMode) {
            const dup = new Error(
              'These CSVs were already imported (same fingerprint). Close Week will not post a second copy of statement cash. Use Accept statement cash, or Data Imports only if you intend a visible restatement.',
            ) as Error & { code?: string };
            dup.code = 'DUPLICATE_FILE_HASH';
            throw dup;
          }
          throw err;
        }
        if (err?.code === 'SIGNED_WEEK' && !confirmSignedWeek) {
          const weeks = Array.isArray(err.signedWeeks)
            ? err.signedWeeks
                .map((w: { periodAnchor?: string }) => w.periodAnchor)
                .filter(Boolean)
                .join(', ')
            : '';
          const ok = window.confirm(
            `This import would change signed week(s)${weeks ? `: ${weeks}` : ''}. Post as a visible adjustment?`,
          );
          if (!ok) throw err;
          confirmSignedWeek = true;
          keepMoved(await api.appendCanonicalLedgerEvents(chunk, { confirmSignedWeek: true }));
          continue;
        }
        throw err;
      }
    }
  }

  if (paymentLines.length > 0) {
    await chunkedImport(
      paymentLines.map((l) => ({ ...l, batchId })),
      (chunk) => api.importPaymentLedgerLines(chunk),
    );
  }
  // Uber support adjustments (toll paybacks and take-backs) are read by the new toll upload of the same files;
  // the old dispute-refund store is gone (docs/toll-old-system-removal-audit.md C1).

  await api.patchImportBatch(batchId, { status: 'completed' });

  const appMeta = (session?.user?.app_metadata || {}) as Record<string, unknown>;
  const orgId =
    (typeof appMeta.organizationId === 'string' && appMeta.organizationId.trim()) ||
    session?.user?.id ||
    null;
  // Rev 25 (WRA-09): this upload is for week wk and its trips are already limited to that
  // week, so it covers exactly Monday–Sunday of wk. (Uber's payments_organization has no
  // period columns, so the "statement period" fell back to today and every in-week upload
  // was refused: "coverage can't start later than the first transaction".)
  const coverageStart = wk;
  const coverageEnd = weekEndYmd(wk);
  await registerUberBundleWithRecon({
    batchId,
    organizationId: orgId,
    weekKey: wk,
    coverageStart,
    coverageEnd,
    dataPeriodStart: tripBounds.min || coverageStart,
    dataPeriodEnd: tripBounds.max || coverageEnd,
    rowsCommitted: tripsForSave.length,
  });

  return {
    movedForward: summariseMovedForward(moved, paymentLines),
    batchId,
    tripCount: tripsForSave.length,
    statementCashTotal: preview.statementCashTotal,
    tripCashTotal: preview.tripCashTotal,
    preview,
  };
}

