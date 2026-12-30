/**
 * App-logged trip edits and deletes must not land on a closed pay week.
 * Platform CSV imports are not gated here.
 */
import { getServiceClient } from "./service_client.ts";
import { isPeriodFrozen } from "./settlement_period_freeze.ts";
import { isAppLoggedTrip } from "./trip_save_dedupe.ts";
import { resolveTransactionPeriodAnchor } from "./settlement_transactions.ts";
import { periodKeyFor } from "../../../packages/finance-core/src/periodKey.ts";

export type WeekGate = "missing" | "open" | "frozen" | "unresolved";

export type DeleteDecision =
  | { allow: false; status: 404 | 409; error: string }
  | { allow: true; weekMissing: boolean; rebuild: boolean; anchor: string | null; driverId: string };

export function tripPayAnchor(trip: Record<string, unknown> | null | undefined): string | null {
  if (!trip) return null;
  const raw = String(trip.date ?? trip.requestTime ?? trip.completed_at ?? "").trim();
  if (!raw) return null;
  return periodKeyFor(raw);
}

export function deleteTripDecision(
  trip: Record<string, unknown> | null | undefined,
  week: WeekGate,
): DeleteDecision {
  if (!trip) return { allow: false, status: 404, error: "Trip not found" };
  if (!isAppLoggedTrip(trip)) {
    return { allow: false, status: 409, error: "Imported trips stay in the ledger." };
  }
  if (week === "frozen") {
    return { allow: false, status: 409, error: "That pay week is closed, so this trip stays." };
  }
  if (week === "unresolved") {
    return { allow: false, status: 409, error: "This trip has no driver or date, so it cannot be removed." };
  }
  const driverId = String(trip.driverId ?? "").trim();
  const anchor = tripPayAnchor(trip);
  if (week === "missing") {
    return { allow: true, weekMissing: true, rebuild: false, anchor, driverId };
  }
  return { allow: true, weekMissing: false, rebuild: true, anchor, driverId };
}

/** Null when this save is not an app-logged edit or new log. */
export function appLoggedWriteAnchors(
  incoming: Record<string, unknown>,
  stored: Record<string, unknown> | null | undefined,
): Array<{ driverId: string; anchor: string | null }> | null {
  const incomingApp = isAppLoggedTrip(incoming);
  const storedApp = !!stored && isAppLoggedTrip(stored);
  if (!incomingApp && !storedApp) return null;
  const pairs: Array<{ driverId: string; anchor: string | null }> = [];
  if (storedApp && stored) {
    pairs.push({
      driverId: String(stored.driverId ?? "").trim(),
      anchor: tripPayAnchor(stored),
    });
  }
  if (incomingApp) {
    pairs.push({
      driverId: String(incoming.driverId ?? stored?.driverId ?? "").trim(),
      anchor: tripPayAnchor(incoming),
    });
  }
  return pairs;
}

export function writeBlockedReason(
  pairs: Array<{ driverId: string; anchor: string | null }> | null,
  gates: WeekGate[],
): string | null {
  if (pairs === null) return null;
  if (pairs.length === 0 || pairs.some((p) => !p.driverId || !p.anchor) || gates.includes("unresolved")) {
    return "This trip has no driver or date, so it cannot be changed.";
  }
  if (gates.includes("frozen")) {
    return "That pay week is closed, so this trip cannot be changed.";
  }
  return null;
}

export async function weekGateForAnchor(driverId: string, anchor: string): Promise<WeekGate> {
  const { data, error } = await getServiceClient()
    .from("driver_financial_periods")
    .select("status, metadata, closed_at")
    .eq("driver_id", driverId)
    .eq("period_anchor", anchor)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return "missing";
  const row = data as {
    status?: string | null;
    metadata?: Record<string, unknown> | null;
    closed_at?: string | null;
  };
  return isPeriodFrozen({
    status: row.status,
    metadata: row.metadata,
    closedAt: row.closed_at,
    settlementStatus: row.status,
  })
    ? "frozen"
    : "open";
}

export async function weekGateForTrip(trip: Record<string, unknown>): Promise<WeekGate> {
  const driverId = String(trip.driverId ?? "").trim();
  const anchor = tripPayAnchor(trip);
  if (!driverId || !anchor) return "unresolved";
  return weekGateForAnchor(driverId, anchor);
}

// ── Deleting or rewriting many records at once ─────────────────────────────

/** One driver's pay week that a change would touch. */
export type DriverWeek = { driverId: string; week: string };

type WeekRow = { driver_id?: unknown; period_anchor?: unknown; status?: string | null; metadata?: unknown; closed_at?: string | null };

/** Tests swap the database here. */
export const tripWeekGuardTestHooks = {
  loadAliases: undefined as (() => Promise<Map<string, string>>) | undefined,
  loadWeeks: undefined as ((driverIds: string[], weeks: string[]) => Promise<WeekRow[]>) | undefined,
};

const GUARD_PAGE = 1000;

/** The pay week a trip belongs to, or null when it is in nobody's week. */
export function tripDriverWeek(trip: Record<string, unknown> | null | undefined): DriverWeek | null {
  const driverId = String(trip?.driverId ?? "").trim();
  const week = tripPayAnchor(trip);
  return driverId && week ? { driverId, week } : null;
}

/** The same for a money record. A company cost with no driver is in nobody's pay week. */
export function moneyDriverWeek(record: Record<string, unknown> | null | undefined): DriverWeek | null {
  const driverId = String(record?.driverId ?? "").trim();
  if (!record || !driverId) return null;
  const anchor = resolveTransactionPeriodAnchor(record);
  const week = anchor && /^\d{4}-\d{2}-\d{2}$/.test(anchor) ? periodKeyFor(anchor) : null;
  return week ? { driverId, week } : null;
}

/** The same for a row in the books. */
export function ledgerDriverWeek(row: Record<string, unknown>): DriverWeek | null {
  const driverId = String(row.driver_id ?? "").trim();
  const stamped = String(row.week_key ?? row.period_start ?? "").slice(0, 10);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(stamped) ? stamped : String(row.effective_at ?? "").slice(0, 10);
  const week = /^\d{4}-\d{2}-\d{2}$/.test(day) ? periodKeyFor(day) : null;
  return driverId && week ? { driverId, week } : null;
}

/** The columns ledgerDriverWeek reads. */
export const LEDGER_WEEK_COLUMNS =
  "id, organization_id, driver_id, effective_at, week_key:metadata->>weekKey, period_start:metadata->>periodStart";

async function loadAliases(): Promise<Map<string, string>> {
  if (tripWeekGuardTestHooks.loadAliases) return await tripWeekGuardTestHooks.loadAliases();
  const { getDriverAliasMap } = await import("./driver_alias_map.ts");
  return await getDriverAliasMap();
}

async function loadWeekRows(driverIds: string[], weeks: string[]): Promise<WeekRow[]> {
  if (tripWeekGuardTestHooks.loadWeeks) return tripWeekGuardTestHooks.loadWeeks(driverIds, weeks);
  const out: WeekRow[] = [];
  for (let d = 0; d < driverIds.length; d += 50) {
    for (let w = 0; w < weeks.length; w += 60) {
      for (let from = 0; ; from += GUARD_PAGE) {
        const { data, error } = await getServiceClient()
          .from("driver_financial_periods")
          .select("driver_id, period_anchor, status, metadata, closed_at")
          .in("driver_id", driverIds.slice(d, d + 50))
          .in("period_anchor", weeks.slice(w, w + 60))
          .order("driver_id", { ascending: true })
          .order("period_anchor", { ascending: true })
          .range(from, from + GUARD_PAGE - 1);
        if (error) throw new Error(error.message);
        const rows = (data || []) as WeekRow[];
        out.push(...rows);
        if (rows.length < GUARD_PAGE) break;
      }
    }
  }
  return out;
}

/** Which of these pay weeks are closed, as Mondays in order. Read in a few queries, not one a record. */
export async function closedWeeksAmong(pairs: Array<DriverWeek | null>): Promise<string[]> {
  const asked = pairs.filter((p): p is DriverWeek => p !== null);
  if (!asked.length) return [];
  // One person can be stored under a Roam, Uber, InDrive or old id: a week is theirs whichever id it carries.
  const aliases = await loadAliases();
  const person = (id: string) => aliases.get(id) ?? aliases.get(id.toLowerCase()) ?? id;
  const wanted = new Set<string>();
  const people = new Set<string>();
  const drivers = new Set<string>();
  const weeks = new Set<string>();
  for (const p of asked) {
    wanted.add(`${person(p.driverId)}|${p.week}`);
    people.add(person(p.driverId));
    drivers.add(p.driverId).add(person(p.driverId));
    weeks.add(p.week);
  }
  for (const [alias, who] of aliases) if (people.has(who)) drivers.add(alias);
  const closed = new Set<string>();
  for (const row of await loadWeekRows([...drivers].sort(), [...weeks].sort())) {
    const week = String(row.period_anchor ?? "").slice(0, 10);
    if (!wanted.has(`${person(String(row.driver_id ?? ""))}|${week}`)) continue;
    if (
      isPeriodFrozen({
        status: row.status,
        metadata: row.metadata as Record<string, unknown> | null,
        closedAt: row.closed_at,
        settlementStatus: row.status,
      })
    ) closed.add(week);
  }
  return [...closed].sort();
}

function plainDay(ymd: string): string {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function closedWeeksMessage(weeks: string[], doing: "deleted" | "changed"): string {
  const shown = weeks.slice(0, 6).map(plainDay).join(", ");
  const more = weeks.length > 6 ? ` and ${weeks.length - 6} more` : "";
  return weeks.length === 1
    ? `Nothing was ${doing}. The pay week starting ${shown} is closed. Reopen it first.`
    : `Nothing was ${doing}. These pay weeks are closed: ${shown}${more}. Reopen them first.`;
}

export type ClosedWeekRefusal = { error: string; code: "CLOSED_WEEK"; closedWeeks: string[] };

/** The 409 answer when any of these pay weeks is closed, or null. Call it before anything is changed. */
export async function closedWeekRefusal(
  pairs: Array<DriverWeek | null>,
  doing: "deleted" | "changed" = "deleted",
): Promise<ClosedWeekRefusal | null> {
  const weeks = await closedWeeksAmong(pairs);
  return weeks.length ? { error: closedWeeksMessage(weeks, doing), code: "CLOSED_WEEK", closedWeeks: weeks } : null;
}

/** The pay week behind a stored record, by its key. Null for anything that is not in a pay week. */
export function storedRecordDriverWeek(key: string, value: unknown): DriverWeek | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (key.startsWith("trip:")) return tripDriverWeek(record);
  if (/^(transaction|fuel_entry|toll_ledger):/.test(key)) return moneyDriverWeek(record);
  return null;
}

/**
 * Pay weeks behind many stored records already read. A record that came back empty is looked up once
 * more, and a failed look-up throws: "could not read" must not pass for "no such record".
 */
export async function storedRecordWeeks(keys: string[], values: unknown[]): Promise<Array<DriverWeek | null>> {
  const empty = keys.filter((k, i) => values[i] == null && /^(trip|transaction|fuel_entry|toll_ledger):/.test(k));
  const again = new Map<string, unknown>();
  if (empty.length) {
    const { readMappedKvKeysStrict } = await import("./fleet_table_read_thru.ts");
    for (let i = 0; i < empty.length; i += 100) {
      for (const [k, v] of await readMappedKvKeysStrict(empty.slice(i, i + 100))) again.set(k, v);
    }
  }
  return keys.map((k, i) => storedRecordDriverWeek(k, values[i] ?? again.get(k)));
}

/** Pay weeks behind the money rows of an upload. */
export async function batchLedgerDriverWeeks(batchId: string, orgId: string | null): Promise<Array<DriverWeek | null>> {
  const out: Array<DriverWeek | null> = [];
  let after = "00000000-0000-0000-0000-000000000000";
  while (true) {
    let q = getServiceClient().from("ledger_entries").select(LEDGER_WEEK_COLUMNS).eq("metadata->>batchId", batchId).gt("id", after);
    if (orgId) q = q.eq("organization_id", orgId);
    const { data, error } = await q.order("id", { ascending: true }).limit(GUARD_PAGE);
    if (error) throw new Error(error.message);
    const rows = (data || []) as unknown as Record<string, unknown>[];
    out.push(...rows.map(ledgerDriverWeek));
    if (rows.length < GUARD_PAGE) return out;
    after = String(rows[rows.length - 1].id);
  }
}

/** Pay weeks behind every trip and money record of one company (or of every company). */
export async function companyDriverWeeks(orgId: string | null): Promise<DriverWeek[]> {
  const found = new Map<string, DriverWeek>();
  const add = (p: DriverWeek | null) => {
    if (p) found.set(`${p.driverId}|${p.week}`, p);
  };
  const read = async (table: string, columns: string, toWeek: (row: Record<string, unknown>) => DriverWeek | null) => {
    let after = "";
    while (true) {
      let q = getServiceClient().from(table).select(columns).gt("id", after);
      if (orgId) q = q.eq("organization_id", orgId);
      const { data, error } = await q.order("id", { ascending: true }).limit(GUARD_PAGE);
      if (error) throw new Error(error.message);
      const rows = (data || []) as unknown as Record<string, unknown>[];
      for (const row of rows) add(toWeek(row));
      if (rows.length < GUARD_PAGE) return;
      after = String(rows[rows.length - 1].id);
    }
  };
  await read("fleet_trips", "id, driver_id, date, saved_date:payload_json->>date", (r) =>
    tripDriverWeek({ driverId: r.driver_id, date: r.saved_date || r.date }));
  await read("fleet_transactions", "id, driver_id, date, saved_date:payload_json->>date, metadata:payload_json->metadata", (r) =>
    moneyDriverWeek({ driverId: r.driver_id, date: r.saved_date || r.date, metadata: r.metadata }));
  return [...found.values()];
}

/** 409 message when an app-logged save would touch a closed week. CSV imports return null. */
export async function appLoggedWriteBlock(
  incoming: Record<string, unknown>,
  stored: Record<string, unknown> | null | undefined,
): Promise<string | null> {
  const pairs = appLoggedWriteAnchors(incoming, stored);
  if (pairs === null) return null;
  if (pairs.length === 0 || pairs.some((p) => !p.driverId || !p.anchor)) {
    return writeBlockedReason(pairs, ["unresolved"]);
  }
  const gates: WeekGate[] = [];
  const seen = new Set<string>();
  for (const pair of pairs) {
    const key = `${pair.driverId}|${pair.anchor}`;
    if (seen.has(key)) continue;
    seen.add(key);
    gates.push(await weekGateForAnchor(pair.driverId, pair.anchor as string));
  }
  return writeBlockedReason(pairs, gates);
}

/**
 * CLOSE-01: uploaded (not app-logged) trips whose driver's pay week is closed.
 * App-logged trips are refused earlier by appLoggedWriteBlock.
 * tripIds = every trip left out of the save (a closed week never changes).
 * newTripIds / weeks = only trips not already stored: a re-upload of trips already in the
 * books is not reported as "not added".
 */
export async function heldForClosedWeeks(
  trips: Record<string, unknown>[],
  alreadyStored: (id: string) => boolean = () => false,
): Promise<{ tripIds: Set<string>; newTripIds: Set<string>; weeks: Array<{ week: string; trips: number }> }> {
  const gates = new Map<string, WeekGate>();
  const tripIds = new Set<string>();
  const newTripIds = new Set<string>();
  const perWeek = new Map<string, number>();
  for (const trip of trips) {
    if (isAppLoggedTrip(trip)) continue;
    const driverId = String(trip.driverId ?? "").trim();
    const anchor = tripPayAnchor(trip);
    const id = String(trip.id || "");
    if (!driverId || !anchor || !id) continue;
    const key = `${driverId}|${anchor}`;
    if (!gates.has(key)) gates.set(key, await weekGateForAnchor(driverId, anchor));
    if (gates.get(key) === "frozen") {
      tripIds.add(id);
      if (alreadyStored(id)) continue;
      newTripIds.add(id);
      perWeek.set(anchor, (perWeek.get(anchor) || 0) + 1);
    }
  }
  return {
    tripIds,
    newTripIds,
    weeks: [...perWeek.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([week, n]) => ({ week, trips: n })),
  };
}
