/**
 * Uber corrections and the trips of an upload (30 Dec 2026).
 *
 * 1. A correction to an older trip arrives without the trip itself. Saved as a trip it would replace the
 *    real one and lose its fare, so it is never saved. Its money is booked by late_rows_forward.ts.
 * 2. A later, wider upload can bring the trip and its correction together. When the correction was already
 *    booked on its own, it is taken back out of the trip, so it counts once.
 */
import { getServiceClient } from "./service_client.ts";

type Row = Record<string, unknown>;

/** A page opened before this rule existed sends a correction as if it were the trip. */
export class OldImportPageError extends Error {
  constructor() {
    super("This page is out of date. Refresh it, then upload the files again.");
  }
}

/** One correction the upload added into a trip: the ledger key of its payment row and its parts. */
export type FoldedCorrection = { key: string; earningsGross: number; fareBreakdown?: Record<string, number> };

const FARE_ADJUST = "trip fare adjust order";
const num = (v: unknown) => Number(v) || 0;
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * An older open page sends a correction as if it were the trip. Saving it would replace the full trip already
 * stored, and leaving it out would lose the correction, so that upload has to be done again from a fresh page.
 */
export function replacesTripWithCorrection(trip: Row, stored: Row | null | undefined): boolean {
  if (trip.correctionOnly === true) return false;
  if (!stored || stored.missingTripActivityInExport === true || trip.missingTripActivityInExport !== true) return false;
  const type = String(trip.transactionType || "").trim().toLowerCase();
  return type === FARE_ADJUST || type === "prior period adjustment";
}

/** Payment row parts → where the trip keeps them. */
const BREAKDOWN_FIELDS: Record<string, string> = {
  base: "baseFare",
  tip: "tips",
  waitPickup: "waitTime",
  surge: "surge",
  airportFees: "airportFees",
  timeAtStop: "timeAtStop",
  taxes: "taxes",
  priority: "priority",
  other: "other",
};

export function takeOutCorrection(trip: Row, c: FoldedCorrection): Row {
  const out: Row = { ...trip };
  const parts = c.fareBreakdown ?? {};
  const less = (field: string, by: number) => {
    if (out[field] != null && by) out[field] = round2(num(out[field]) - by);
  };
  const earned = num(c.earningsGross);
  const tip = num(parts.tip);
  for (const field of ["amount", "grossEarnings", "netPayout", "netTransaction", "payouts", "netToDriver"]) less(field, earned);
  less("uberTips", tip);
  less("uberFareComponents", earned - tip);
  less("cancellationFare", num(parts.cancellation));
  if (out.fareBreakdown && typeof out.fareBreakdown === "object") {
    const breakdown: Row = { ...(out.fareBreakdown as Row) };
    for (const [from, to] of Object.entries(BREAKDOWN_FIELDS)) {
      if (breakdown[to] != null && num(parts[from])) breakdown[to] = round2(num(breakdown[to]) - num(parts[from]));
    }
    out.fareBreakdown = breakdown;
  }
  return out;
}

/** Uber corrects trips within weeks; a correction booked longer ago than this is not in a new file. */
const LOOK_BACK_DAYS = 400;

const LEDGER_KEY = "kv_ledger_event:payment_line:";
/** A correction from before this rule, booked by hand next to its raw row, which already has the plain key. */
const CAUGHT_UP = "|caught_up";

export function correctionLedgerKeys(key: string): string[] {
  return [LEDGER_KEY + key, LEDGER_KEY + key + CAUGHT_UP];
}

export function correctionKeyOf(ledgerKey: string): string {
  const key = ledgerKey.slice(LEDGER_KEY.length);
  return key.endsWith(CAUGHT_UP) ? key.slice(0, -CAUGHT_UP.length) : key;
}

/** Which of these payment rows are already booked on their own. */
async function bookedAlone(orgId: string, keys: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  const since = new Date(Date.now() - LOOK_BACK_DAYS * 864e5).toISOString();
  for (let i = 0; i < keys.length; i += 100) {
    const { data, error } = await getServiceClient()
      .from("ledger_entries")
      .select("idempotency_key")
      .eq("organization_id", orgId)
      .eq("entry_type", "prior_period_adjustment")
      .gte("effective_at", since)
      .in("idempotency_key", keys.slice(i, i + 100).flatMap(correctionLedgerKeys));
    if (error) throw new Error(`corrections read failed: ${error.message}`);
    for (const r of (data ?? []) as Array<{ idempotency_key: string }>) found.add(correctionKeyOf(r.idempotency_key));
  }
  return found;
}

/** The trips of an upload, ready to save: no correction-only trips, and no correction counted twice. */
export async function prepareImportedCorrections<T extends Row>(
  trips: T[],
  storedTrip: (id: string) => Row | null | undefined,
  orgId: string | null | undefined,
  lookup: (orgId: string, keys: string[]) => Promise<Set<string>> = bookedAlone,
): Promise<T[]> {
  if (trips.some((t) => replacesTripWithCorrection(t, storedTrip(String(t.id || ""))))) throw new OldImportPageError();
  const kept = trips.filter((t) => t.correctionOnly !== true);
  const foldedOf = (t: T): FoldedCorrection[] =>
    Array.isArray(t.foldedCorrections)
      ? (t.foldedCorrections as FoldedCorrection[]).filter((c) => c && typeof c.key === "string" && c.key)
      : [];
  const keys = [...new Set(kept.flatMap((t) => foldedOf(t).map((c) => c.key)))];
  const booked = keys.length > 0 && orgId ? await lookup(orgId, keys) : new Set<string>();
  return kept.map((t) => {
    if (!("foldedCorrections" in t)) return t;
    const { foldedCorrections: _sent, ...rest } = foldedOf(t)
      .filter((c) => booked.has(c.key))
      .reduce<Row>((trip, c) => takeOutCorrection(trip, c), t);
    return rest as T;
  });
}
