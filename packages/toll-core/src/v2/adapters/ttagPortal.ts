import {
  normalizeTagForLookup,
  resolvePlazaIdByName,
} from './common.ts';
import { createTagKeyCounter, nextTollSourceRef, nextTopupSourceRef } from './tollKeys.ts';
import type {
  AdapterProblem,
  TagStatementChargeRow,
  TagStatementCtx,
  TopupRow,
} from './types.ts';

export interface TtagPortalTollRow {
  tagNumber: string;
  plazaName: string;
  laneId: string;
  occurredAt: string;
  amountMinor: number;
}

export interface TtagPortalTopupRow {
  tagNumber: string;
  occurredAt: string;
  amountMinor: number;
}

export interface TtagPortalResult {
  rows: TagStatementChargeRow[];
  topups: TopupRow[];
  problems: AdapterProblem[];
}

/**
 * T-Tag passage rows. The page kind is explicit: a positive amount here is
 * always a toll, never inferred from the sign (Finding F-03 / Rule 7).
 */
export function ttagPortalTolls(
  input: TtagPortalTollRow[],
  ctx: TagStatementCtx,
): TtagPortalResult {
  const counter = createTagKeyCounter();
  const rows: TagStatementChargeRow[] = [];
  const problems: AdapterProblem[] = [];

  input.forEach((row, index) => {
    const rowNum = index + 1;
    const tagNumber = String(row.tagNumber ?? '').trim();
    const tagKey = normalizeTagForLookup(tagNumber);
    const vehicleId = ctx.tagToVehicle[tagKey] ?? ctx.tagToVehicle[tagNumber];
    if (!vehicleId) {
      problems.push({ row: rowNum, reason: `Vehicle not found for tag ${tagNumber}` });
      return;
    }
    const plazaId = resolvePlazaIdByName(row.plazaName, ctx.plazaIdByName);
    if (!plazaId) {
      problems.push({ row: rowNum, reason: `Plaza not known: ${row.plazaName}` });
      return;
    }
    const key = nextTollSourceRef(counter, {
      tag: tagNumber,
      plaza: row.plazaName,
      lane: row.laneId,
      occurredAt: row.occurredAt,
      amountMinor: row.amountMinor,
    });
    const charge: TagStatementChargeRow = {
      source_ref: key.sourceRef,
      occurred_at: key.minuteIso + ':00-05:00',
      amount_minor: Math.abs(row.amountMinor),
      plaza_id: plazaId,
      vehicle_id: vehicleId,
      time_precision: 'minute',
    };
    const driverId = ctx.vehicleToDriver[vehicleId];
    if (driverId) charge.driver_id = driverId;
    rows.push(charge);
  });

  return { rows, topups: [], problems };
}

/**
 * T-Tag top-ups. Same key builder as the CSV top-up rows; status filtering
 * (Success only) happens before this adapter sees a row.
 */
export function ttagPortalTopups(
  input: TtagPortalTopupRow[],
  ctx: TagStatementCtx,
): TtagPortalResult {
  const counter = createTagKeyCounter();
  const topups: TopupRow[] = [];
  const problems: AdapterProblem[] = [];

  input.forEach((row, index) => {
    const rowNum = index + 1;
    const tagNumber = String(row.tagNumber ?? '').trim();
    const tagKey = normalizeTagForLookup(tagNumber);
    const vehicleId = ctx.tagToVehicle[tagKey] ?? ctx.tagToVehicle[tagNumber];
    if (!vehicleId) {
      problems.push({ row: rowNum, reason: `Vehicle not found for tag ${tagNumber}` });
      return;
    }
    const key = nextTopupSourceRef(counter, {
      tag: tagNumber,
      occurredAt: row.occurredAt,
      amountMinor: row.amountMinor,
    });
    topups.push({
      source_ref: key.sourceRef,
      topped_up_on: row.occurredAt.slice(0, 10),
      amount_minor: Math.abs(row.amountMinor),
      provider: 'transjam',
      account_ref: tagKey,
      vehicle_id: vehicleId,
    });
  });

  return { rows: [], topups, problems };
}
