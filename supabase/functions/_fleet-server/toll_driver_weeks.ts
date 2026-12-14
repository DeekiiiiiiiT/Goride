/**
 * Toll charges in a week with no trips (14 Dec 2026).
 *
 * A driver week is only built from trips, fuel, cash and fares. A driver who used the
 * toll tag in a week with no trips had no week, so a "driver pays" toll never reached
 * their pay. After a toll seal or week close, give every driver with toll money in the
 * week their own week, so the toll line lands on it.
 */
import { getServiceClient } from "./service_client.ts";
import { parseWeekDriversRpc, type V2DriverTollLine } from "./toll_v2_settlement_inputs.ts";
import { isTollV2RpcMissing } from "./toll_v2_rpc.ts";

const WEEK_RE = /^\d{4}-\d{2}-\d{2}$/;

export type TollDriverWeekDeps = {
  isTollsV2On: (orgId: string) => Promise<boolean>;
  weekTollLines: (orgId: string, week: string) => Promise<V2DriverTollLine[]>;
  driversWithWeek: (orgId: string, week: string) => Promise<Set<string>>;
  createWeek: (driverId: string, week: string) => Promise<void>;
  /** Alias driver id → the id the driver's other records use. */
  aliasMap: () => Promise<Map<string, string>>;
};

/** True when the toll line has any money: tag or cash spend, owed to fleet, or owed by fleet. */
export function tollLineHasMoney(line: V2DriverTollLine): boolean {
  return [line.spendMinor, line.owesFleetMinor, line.fleetOwesMinor].some(
    (v) => Math.abs(Number(v) || 0) > 0,
  );
}

/** Drivers who have toll money in the week but no driver week yet, under any of their ids. */
export function driversNeedingTollWeek(
  lines: V2DriverTollLine[],
  existing: Set<string>,
  aliasMap: Map<string, string> = new Map(),
): string[] {
  const canon = (id: string) => aliasMap.get(id) ?? id;
  const covered = new Set([...existing].map(canon));
  const out = new Set<string>();
  for (const line of lines) {
    const id = String(line.driverId ?? "").trim();
    if (!id || existing.has(id) || covered.has(canon(id))) continue;
    if (!tollLineHasMoney(line)) continue;
    out.add(id);
  }
  return [...out].sort();
}

function defaultDeps(): TollDriverWeekDeps {
  const sb = getServiceClient();
  return {
    isTollsV2On: async (orgId) => {
      const { data, error } = await sb.rpc("toll_sys_tolls_v2_on", { p_company: orgId });
      if (error) {
        if (isTollV2RpcMissing(error)) return false;
        throw new Error(`toll_sys_tolls_v2_on failed: ${error.message}`);
      }
      return data === true;
    },
    weekTollLines: async (orgId, week) => {
      const { data, error } = await sb.rpc("toll_sys_week_drivers", {
        p_company: orgId,
        p_week: week,
      });
      if (error) throw new Error(`toll_sys_week_drivers failed: ${error.message}`);
      return parseWeekDriversRpc(data).drivers;
    },
    driversWithWeek: async (orgId, week) => {
      const { data, error } = await sb
        .from("driver_financial_periods")
        .select("driver_id")
        .eq("organization_id", orgId)
        .eq("period_anchor", week);
      if (error) throw new Error(error.message);
      return new Set(
        (data ?? [])
          .map((r) => String((r as { driver_id?: unknown }).driver_id || ""))
          .filter(Boolean),
      );
    },
    aliasMap: async () => {
      const { getDriverAliasMap } = await import("./driver_alias_map.ts");
      return await getDriverAliasMap();
    },
    createWeek: async (driverId, week) => {
      const { rebuildPeriodsForAnchors } = await import("./driver_financial_periods.ts");
      await rebuildPeriodsForAnchors(driverId, [week]);
    },
  };
}

/**
 * Create the missing driver weeks for drivers with toll money in this week.
 * Never throws: a failure here must not stop a seal or a week close.
 */
export async function ensureTollDriverWeeks(
  orgId: string,
  weekKey: string,
  deps: TollDriverWeekDeps = defaultDeps(),
): Promise<{ created: string[]; errors: string[] }> {
  const week = String(weekKey || "").slice(0, 10);
  const created: string[] = [];
  const errors: string[] = [];
  if (!orgId || !WEEK_RE.test(week)) return { created, errors };
  try {
    if (!(await deps.isTollsV2On(orgId))) return { created, errors };
    const [lines, existing] = await Promise.all([
      deps.weekTollLines(orgId, week),
      deps.driversWithWeek(orgId, week),
    ]);
    const needing = lines.some(tollLineHasMoney)
      ? driversNeedingTollWeek(lines, existing, await deps.aliasMap())
      : [];
    for (const driverId of needing) {
      try {
        await deps.createWeek(driverId, week);
        created.push(driverId);
      } catch (e) {
        errors.push(`${driverId}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }
  if (errors.length > 0) {
    console.warn("[toll-driver-weeks] some weeks not created", { orgId, week, errors: errors.slice(0, 8) });
  }
  return { created, errors };
}
