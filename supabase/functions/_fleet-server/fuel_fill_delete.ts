/**
 * The one way a logged fuel fill leaves Roam.
 *
 * A fill has two other records hanging off it: its odometer reading (a stop in the car's
 * km chain) and, for a gas card fill, the statement line that was matched to it. Deleting only
 * the fill left a stop no fill closes (the fuel week could never be locked) and a card charge
 * "matched" to nothing (its money dropped out of the week with no prompt). 24 Dec 2026.
 *
 * Order: reading, then statement line, then the fill. Each step is safe to repeat and a failure
 * throws before the fill is gone, so trying again finishes the job.
 */
import * as kv from "./kv_store.tsx";
import { fromKvStore } from "./fleet_sql_bridge.ts";
import { voidOdometerReading } from "./odometer_ledger.ts";
import { unlinkStatementFromDeletedOps } from "../../../packages/roam-shared/src/fuel/jaaStatementAdoption.ts";

type Row = Record<string, unknown>;

export type FuelFillDeleteDeps = {
  get: (key: string) => Promise<unknown>;
  set: (key: string, value: unknown) => Promise<unknown>;
  del: (key: string) => Promise<unknown>;
  voidReading: (ref: { vehicleId: string; source: string; referenceId: string }, reason: string) => Promise<void>;
  /** Ids of the fuel entries that share a Gas Card + Cash fill. */
  fillGroupEntryIds: (fillGroupId: string) => Promise<string[]>;
};

const liveDeps: FuelFillDeleteDeps = {
  get: (key) => kv.get(key),
  set: (key, value) => kv.set(key, value),
  del: (key) => kv.del(key),
  voidReading: voidOdometerReading,
  fillGroupEntryIds: async (fillGroupId) => {
    const { data, error } = await fromKvStore()
      .select("value")
      .like("key", "fuel_entry:%")
      .eq("value->metadata->>fillGroupId", fillGroupId);
    if (error) throw new Error(String((error as { message?: unknown }).message ?? error));
    return ((data || []) as Array<{ value?: Row }>).map((r) => String(r.value?.id || "")).filter(Boolean);
  },
};

function metaOf(entry: Row): Row {
  const m = entry.metadata;
  return m && typeof m === "object" ? (m as Row) : {};
}

/** A Gas Card + Cash fill has one reading for both halves: it stays while the other half does. */
async function otherHalfRemains(
  entryId: string,
  fillGroupId: string,
  goingToo: Set<string>,
  deps: FuelFillDeleteDeps,
): Promise<boolean> {
  const ids = await deps.fillGroupEntryIds(fillGroupId);
  if (ids.some((id) => id !== entryId && !goingToo.has(id))) return true;
  const marker = (await deps.get(`fuel_split:${fillGroupId}`)) as Row | null;
  const cashId = String(marker?.cashTransactionId || "");
  if (!cashId || goingToo.has(cashId)) return false;
  const cash = (await deps.get(`transaction:${cashId}`)) as Row | null;
  return Boolean(cash) && String(cash?.status || "") !== "Rejected";
}

/** Everything that must happen before the fill row itself goes. Throws when a step fails. */
export async function releaseFuelFillRecords(
  entry: Row,
  reason: string,
  opts: { alsoDeleting?: string[] } = {},
  deps: FuelFillDeleteDeps = liveDeps,
): Promise<void> {
  const id = String(entry.id || "").trim();
  if (!id) return;
  const meta = metaOf(entry);

  const vehicleId = String(entry.vehicleId || "").trim();
  const fillGroupId = String(meta.fillGroupId || "").trim();
  if (vehicleId) {
    if (!fillGroupId) {
      await deps.voidReading({ vehicleId, source: "fuel", referenceId: id }, reason);
    } else if (!(await otherHalfRemains(id, fillGroupId, new Set(opts.alsoDeleting || []), deps))) {
      await deps.voidReading({ vehicleId, source: "fuel", referenceId: fillGroupId }, reason);
    }
  }

  const statementId = String(meta.jaaMatchedStatementId || "").trim();
  if (statementId) {
    const statement = (await deps.get(`fuel_entry:${statementId}`)) as Row | null;
    if (statement && String(metaOf(statement).jaaMatchedDriverEntryId || "") === id) {
      await deps.set(`fuel_entry:${statementId}`, unlinkStatementFromDeletedOps(statement));
    }
  }
}

export async function deleteFuelFill(
  entry: Row,
  reason: string,
  opts: { alsoDeleting?: string[] } = {},
  deps: FuelFillDeleteDeps = liveDeps,
): Promise<void> {
  await releaseFuelFillRecords(entry, reason, opts, deps);
  await deps.del(`fuel_entry:${String(entry.id)}`);
}
