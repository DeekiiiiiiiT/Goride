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
 * Uber fare adjustments (raw payment rows with lineKind prior_period_adjustment) become a
 * prior_period_adjustment line when moved: that is the line driver pay already counts and the
 * statement shows as "Adjustments from previous periods · Carried from week …". They are not
 * posted as trips: the adjusted trip is usually already stored under the same id.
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
 * Re-dates upload rows that fall in a closed week. Pure apart from `isClosed`.
 * The duplicate key is never changed, so uploading the same file again adds nothing.
 */
export async function moveLateRowsForward<T extends LateRowEvent>(
  events: T[],
  isClosed: WeekClosedCheck,
): Promise<{ events: T[]; moved: MovedForward[] }> {
  const memo = new Map<string, Promise<string | null>>();
  const out: T[] = [];
  for (const e of events) {
    const driverId = movableDriver(e);
    const fromWeek = driverId ? periodKeyFor(String(e.date || "")) : null;
    if (!driverId || !fromWeek) {
      out.push(e);
      continue;
    }
    const key = `${driverId}|${fromWeek}`;
    if (!memo.has(key)) memo.set(key, firstOpenWeekFrom(driverId, fromWeek, isClosed));
    const toWeek = await memo.get(key)!;
    if (!toWeek || toWeek === fromWeek) {
      out.push(e);
      continue;
    }
    const meta = (e.metadata && typeof e.metadata === "object" ? e.metadata : {}) as Record<string, unknown>;
    const fareAdjust = e.eventType === "payment_line" && meta.lineKind === "prior_period_adjustment";
    out.push({
      ...e,
      date: toWeek,
      ...(fareAdjust
        ? {
          eventType: "prior_period_adjustment",
          description: "Adjustment from previous period (Uber)",
          direction: (Number(e.netAmount) || 0) >= 0 ? "inflow" : "outflow",
        }
        : {}),
      metadata: {
        ...meta,
        lateFrom: { date: String(e.date).slice(0, 10), weekKey: fromWeek },
        lateReason: "dated in a closed week",
        ...(fareAdjust ? { carriedFromWeek: fromWeek } : {}),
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
    const meta = (e.metadata && typeof e.metadata === "object" ? e.metadata : {}) as Record<string, unknown>;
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

/**
 * A driver's week is closed when their pay week is frozen, or the company's rideshare week
 * was closed (covers drivers with no week row, e.g. a week closed with nothing in it).
 */
export function makeWeekClosedCheck(orgId: string): WeekClosedCheck {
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
    if ((await weekGateForAnchor(driverId, weekKey)) === "frozen") return true;
    return await orgWeekClosed(weekKey);
  };
}
