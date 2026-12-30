/**
 * Late upload rows go forward (15 Dec 2026).
 *
 * Uber's payments file often spans two weeks. When an owner closes a week with nothing in
 * it and uploads the file the next week, rows dated in the closed week must not be written
 * into it (nobody's pay would ever pick them up). They are recorded in the first open week
 * after it, dated that Monday, and keep a link back to their real date and week.
 * acct-close rule 4 (late items go forward) + rule 10 (corrections are visible).
 *
 * Only raw Uber payment rows (eventType payment_line, with a batchId) of a real driver move. Trips in closed
 * weeks are already held back by trip_week_guard.heldForClosedWeeks.
 *
 * Uber corrections (30 Dec 2026): a "trip fare adjust order" row whose trip is not saved with this upload
 * has nowhere else to count, so it becomes a prior_period_adjustment line marked uberCorrection. Pay, the
 * statement ("Adjustments from previous periods") and the company totals count that line. It lands in the week
 * Uber sent it, or in the next open week when that one is closed. When the trip is in the upload and its week
 * is open, the correction is already inside the trip, so the row stays raw.
 * Other moved raw rows stay payment_line (raw grain, not in pay) and are not reported.
 */
import { nextPeriodAnchor, periodKeyFor } from "../../../packages/finance-core/src/periodKey.ts";
import { getServiceClient } from "./service_client.ts";
import { weekGateForAnchor } from "./trip_week_guard.ts";

/** How far forward we look for an open week before giving up (row then stays as it is). */
export const LATE_ROW_MAX_WEEKS_AHEAD = 12;

const NO_DRIVER = "00000000-0000-0000-0000-000000000000";

export type LateRowEvent = {
  date?: string;
  driverId?: string;
  batchId?: string;
  netAmount?: number;
  idempotencyKey?: string;
  eventType?: string;
  description?: string;
  metadata?: Record<string, unknown>;
  [k: string]: unknown;
};

export type MovedForward = {
  driverId: string;
  fromWeek: string;
  toWeek: string;
  rows: number;
  amount: number;
};

export type WeekClosedCheck = (driverId: string, weekKey: string) => Promise<boolean>;

function metaOf(e: LateRowEvent): Record<string, unknown> {
  return (e.metadata && typeof e.metadata === "object" ? e.metadata : {}) as Record<string, unknown>;
}

/** A correction row that carries earnings. A cash-only one is already in the week's cash total. */
function isCorrectionRow(e: LateRowEvent): boolean {
  const meta = metaOf(e);
  if (e.eventType !== "payment_line" || Math.abs(Number(e.netAmount) || 0) < 0.005) return false;
  // tripInUpload is sent only for correction rows, so a late tip (lineKind tip) is known by it too.
  if (meta.lineKind !== "prior_period_adjustment" && typeof meta.tripInUpload !== "boolean") return false;
  return meta.earningsGross === undefined || Math.abs(Number(meta.earningsGross) || 0) >= 0.005;
}

/** All of it is tip: given, or taken back (a minus tip still arrives as a fare adjustment). */
function correctionKindOf(meta: Record<string, unknown>): "tip" | "fare" {
  if (meta.lineKind === "tip") return "tip";
  const tip = Number((meta.fareBreakdown as { tip?: unknown } | undefined)?.tip) || 0;
  const earned = Number(meta.earningsGross) || 0;
  return Math.abs(tip) >= 0.005 && Math.abs(earned - tip) < 0.005 ? "tip" : "fare";
}

/** True when no trip saved with this upload holds the correction. */
async function standsAlone(
  e: LateRowEvent,
  driverId: string,
  rowWeekClosed: boolean,
  tripHeld: WeekClosedCheck,
): Promise<boolean> {
  if (!isCorrectionRow(e)) return false;
  const meta = metaOf(e);
  if (meta.tripInUpload === false) return true;
  const tripWeek = periodKeyFor(String(meta.tripDay || ""));
  // The trip is in the upload, but a closed week keeps its old trip.
  if (tripWeek) return await tripHeld(driverId, tripWeek);
  // Sent by a page opened before this change: only rows of a closed week are known to be missing.
  return meta.tripInUpload === undefined && rowWeekClosed;
}

/** Are this driver's trips of that week held back at upload? The same rule as heldForClosedWeeks. */
export function makeTripHeldCheck(roamId: (driverId: string) => string = (id) => id): WeekClosedCheck {
  const seen = new Map<string, Promise<boolean>>();
  return (driverId, weekKey) => {
    const key = `${roamId(driverId)}|${weekKey}`;
    if (!seen.has(key)) seen.set(key, weekGateForAnchor(roamId(driverId), weekKey).then((g) => g === "frozen"));
    return seen.get(key)!;
  };
}

/** First week from `weekKey` (inclusive) that is not closed for the driver, or null. */
export async function firstOpenWeekFrom(
  driverId: string,
  weekKey: string,
  isClosed: WeekClosedCheck,
  maxAhead = LATE_ROW_MAX_WEEKS_AHEAD,
): Promise<string | null> {
  let wk = weekKey;
  for (let i = 0; i <= maxAhead; i++) {
    if (!(await isClosed(driverId, wk))) return wk;
    wk = nextPeriodAnchor(wk);
  }
  return null;
}

function movableDriver(e: LateRowEvent): string | null {
  const id = typeof e.driverId === "string" ? e.driverId.trim() : "";
  if (!id || id === NO_DRIVER) return null;
  if (!String(e.batchId || "").trim()) return null;
  // Only raw Uber payment rows move. Other upload money (cash, deposits, statement lines) keeps
  // its date and the signed-week confirm, so nothing is counted for trips that were held back.
  if (e.eventType !== "payment_line") return null;
  return id;
}

/**
 * Re-dates upload rows that fall in a closed week and books corrections that have no trip. Pure apart from `isClosed`.
 * The duplicate key is never changed, so uploading the same file again adds nothing.
 */
export async function moveLateRowsForward<T extends LateRowEvent>(
  events: T[],
  isClosed: WeekClosedCheck,
  tripHeld: WeekClosedCheck = isClosed,
): Promise<{ events: T[]; moved: MovedForward[] }> {
  const memo = new Map<string, Promise<string | null>>();
  const closedMemo = new Map<string, Promise<boolean>>();
  const closedOnce: WeekClosedCheck = (driverId, weekKey) => {
    const key = `${driverId}|${weekKey}`;
    if (!closedMemo.has(key)) closedMemo.set(key, isClosed(driverId, weekKey));
    return closedMemo.get(key)!;
  };
  const out: T[] = [];
  for (const e of events) {
    const driverId = movableDriver(e);
    const fromWeek = driverId ? periodKeyFor(String(e.date || "")) : null;
    if (!driverId || !fromWeek) {
      out.push(e);
      continue;
    }
    const key = `${driverId}|${fromWeek}`;
    if (!memo.has(key)) memo.set(key, firstOpenWeekFrom(driverId, fromWeek, closedOnce));
    const toWeek = await memo.get(key)!;
    const moves = Boolean(toWeek) && toWeek !== fromWeek;
    // No open week near enough: the row stays exactly as it is.
    const correction = Boolean(toWeek) && await standsAlone(e, driverId, moves, tripHeld);
    if (!moves && !correction) {
      out.push(e);
      continue;
    }
    const meta = metaOf(e);
    out.push({
      ...e,
      ...(moves ? { date: toWeek } : {}),
      ...(correction
        ? {
          eventType: "prior_period_adjustment",
          description: "Adjustment from previous period (Uber)",
          direction: (Number(e.netAmount) || 0) >= 0 ? "inflow" : "outflow",
        }
        : {}),
      metadata: {
        ...meta,
        ...(correction ? { uberCorrection: true, correctionKind: correctionKindOf(meta) } : {}),
        ...(moves
          ? {
            lateFrom: { date: String(e.date).slice(0, 10), weekKey: fromWeek },
            lateReason: "dated in a closed week",
            ...(correction ? { carriedFromWeek: fromWeek } : {}),
          }
          : {}),
      },
    });
  }
  return { events: out, moved: summariseMovedRows(out) };
}

/**
 * One line per driver and weeks for the fare adjustments that were carried forward.
 * `added(i)` keeps only rows really written (a repeat upload adds and reports nothing).
 */
export function summariseMovedRows(events: LateRowEvent[], added: (index: number) => boolean = () => true): MovedForward[] {
  const summary = new Map<string, MovedForward>();
  events.forEach((e, i) => {
    const meta = metaOf(e);
    const lateFrom = meta.lateFrom as { weekKey?: string } | undefined;
    if (e.eventType !== "prior_period_adjustment" || !lateFrom?.weekKey || !meta.carriedFromWeek) return;
    if (!added(i)) return;
    const driverId = String(e.driverId || "");
    const fromWeek = String(lateFrom.weekKey);
    const toWeek = String(e.date || "").slice(0, 10);
    const key = `${driverId}|${fromWeek}|${toWeek}`;
    const s = summary.get(key) ?? { driverId, fromWeek, toWeek, rows: 0, amount: 0 };
    s.rows += 1;
    s.amount = Math.round((s.amount + (Number(e.netAmount) || 0)) * 100) / 100;
    summary.set(key, s);
  });
  return [...summary.values()];
}

/** Driver and open week of every correction really written, so the pay week can be worked out again. */
export function correctionWeeks(
  events: LateRowEvent[],
  added: (index: number) => boolean,
): Array<{ driverId: string; week: string }> {
  const out = new Map<string, { driverId: string; week: string }>();
  events.forEach((e, i) => {
    if (e.eventType !== "prior_period_adjustment" || metaOf(e).uberCorrection !== true || !added(i)) return;
    const driverId = String(e.driverId || "").trim();
    const week = periodKeyFor(String(e.date || ""));
    if (driverId && week) out.set(`${driverId}|${week}`, { driverId, week });
  });
  return [...out.values()];
}

/**
 * A driver's week is closed when their pay week is frozen, or the company's rideshare week
 * was closed (covers drivers with no week row, e.g. a week closed with nothing in it).
 * Upload rows carry the driver's Uber id, pay weeks the Roam id: `roamId` turns one into the other.
 */
export function makeWeekClosedCheck(
  orgId: string,
  roamId: (driverId: string) => string = (id) => id,
): WeekClosedCheck {
  const orgWeeks = new Map<string, Promise<boolean>>();
  const orgWeekClosed = (weekKey: string): Promise<boolean> => {
    if (!orgWeeks.has(weekKey)) {
      orgWeeks.set(
        weekKey,
        (async () => {
          const { data, error } = await getServiceClient()
            .schema("recon")
            .from("week_runs")
            .select("state")
            .eq("organization_id", orgId)
            .eq("service_line", "rideshare")
            .eq("week_key", weekKey)
            .maybeSingle();
          if (error) throw new Error(`week run read failed: ${error.message}`);
          return (data as { state?: string } | null)?.state === "closed";
        })(),
      );
    }
    return orgWeeks.get(weekKey)!;
  };
  return async (driverId, weekKey) => {
    if ((await weekGateForAnchor(roamId(driverId), weekKey)) === "frozen") return true;
    return await orgWeekClosed(weekKey);
  };
}
