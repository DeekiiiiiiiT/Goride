/**
 * Supplies section — pure helpers (docs/supplies-section-full-review.md, Stitch docs/stitch/supplies-library-dominion).
 * Families, supply icons, filters, "Used on" grouping and the home stat tiles.
 */
import type { Job, JobsPayload, MayNeedItem, Supply } from "../jobs/jobsApi";
import { partIconKey } from "../MmChips";

export type SupplyFamilyKey = "cleaner" | "grease_lube" | "fluid_oil" | "sealant" | "ac" | "tire_wheel" | "workshop";

export type SupplyFamily = {
  key: SupplyFamilyKey;
  /** Card title and drawer chip ("Cleaners & solvents"). */
  label: string;
  /** Filter pill ("Cleaners"). */
  short: string;
  from: string;
  to: string;
  /** Material symbol on the family card. */
  icon: string;
  /** Supply icon key a new supply in this family starts with. */
  defaultIcon: string;
  /** Soft row-icon tint and its ink. */
  tint: string;
  ink: string;
};

/** Order = Stitch Screen 1. Keep keys in sync with the server's SUPPLY_FAMILIES. */
export const SUPPLY_FAMILIES: SupplyFamily[] = [
  { key: "cleaner", label: "Cleaners & solvents", short: "Cleaners", from: "#06b6d4", to: "#3b82f6", icon: "cleaning_services", defaultIcon: "spray_can", tint: "rgba(6,182,212,0.14)", ink: "#0891b2" },
  { key: "grease_lube", label: "Greases & lubricants", short: "Greases", from: "#f59e0b", to: "#f97316", icon: "oil_barrel", defaultIcon: "jug", tint: "rgba(245,158,11,0.16)", ink: "#c2410c" },
  { key: "fluid_oil", label: "Fluids & oils", short: "Fluids", from: "#6d4aff", to: "#a855f7", icon: "water_drop", defaultIcon: "drop", tint: "rgba(109,74,255,0.12)", ink: "#5427e6" },
  { key: "sealant", label: "Sealants & thread lockers", short: "Sealants", from: "#f43f5e", to: "#ec4899", icon: "science", defaultIcon: "tube", tint: "rgba(244,63,94,0.12)", ink: "#be123c" },
  { key: "ac", label: "A/C", short: "A/C", from: "#10b981", to: "#14b8a6", icon: "ac_unit", defaultIcon: "snowflake", tint: "rgba(16,185,129,0.14)", ink: "#047857" },
  { key: "tire_wheel", label: "Tires & wheels", short: "Tires & wheels", from: "#3b82f6", to: "#8b5cf6", icon: "tire_repair", defaultIcon: "tire", tint: "rgba(59,130,246,0.13)", ink: "#1d4ed8" },
  { key: "workshop", label: "Workshop helpers", short: "Workshop", from: "#6366f1", to: "#0ea5e9", icon: "handyman", defaultIcon: "toolbox", tint: "rgba(99,102,241,0.13)", ink: "#4338ca" },
];

const FAMILY_BY_KEY = new Map(SUPPLY_FAMILIES.map((f) => [f.key, f]));

export function familyOf(s: Pick<Supply, "family"> | null | undefined): SupplyFamily {
  return FAMILY_BY_KEY.get(String(s?.family ?? "") as SupplyFamilyKey) ?? FAMILY_BY_KEY.get("workshop")!;
}

export function isFamilyKey(v: string): v is SupplyFamilyKey {
  return FAMILY_BY_KEY.has(v as SupplyFamilyKey);
}

/** Supply icon keys → Material symbols (Stitch Screen 3 icon grid, in order). Keep in sync with the server. */
export const SUPPLY_ICONS: Array<{ key: string; symbol: string; label: string }> = [
  { key: "spray_can", symbol: "cleaning_services", label: "Spray can" },
  { key: "foam_can", symbol: "sanitizer", label: "Foam can" },
  { key: "tube", symbol: "vaccines", label: "Tube" },
  { key: "bottle", symbol: "water_bottle", label: "Bottle" },
  { key: "jug", symbol: "oil_barrel", label: "Jug" },
  { key: "drop", symbol: "water_drop", label: "Oil drop" },
  { key: "grease_tub", symbol: "takeout_dining", label: "Grease tub" },
  { key: "snowflake", symbol: "ac_unit", label: "Snowflake" },
  { key: "heat", symbol: "thermostat", label: "Heat" },
  { key: "tire", symbol: "tire_repair", label: "Tire" },
  { key: "wheel_weight", symbol: "adjust", label: "Wheel weight" },
  { key: "patch_kit", symbol: "healing", label: "Patch kit" },
  { key: "toolbox", symbol: "home_repair_service", label: "Toolbox" },
  { key: "brush", symbol: "brush", label: "Brush" },
  { key: "meter", symbol: "speed", label: "Meter" },
  { key: "sheet", symbol: "description", label: "Sheet" },
];
export const SUPPLY_ICON_KEYS = SUPPLY_ICONS.map((i) => i.key);
const SYMBOL_BY_KEY = new Map(SUPPLY_ICONS.map((i) => [i.key, i.symbol]));

/** Material symbol for a supply's icon key; old job icon keys still draw their old icon. */
export function supplySymbol(iconKey: string | null | undefined): string {
  return SYMBOL_BY_KEY.get(String(iconKey ?? "")) ?? partIconKey(iconKey);
}

export type SupplyFilter = "all" | SupplyFamilyKey | "no_job" | "retired";

/** Active jobs that list this supply in May need, with the link (S4, S17: active jobs only). */
export function supplyLinks(data: JobsPayload, supplyId: string): Array<{ job: Job; link: MayNeedItem }> {
  const out: Array<{ job: Job; link: MayNeedItem }> = [];
  for (const job of data.jobs) {
    if (job.status !== "active") continue;
    const link = job.items.find((i) => i.kind === "supply" && i.itemId === supplyId);
    if (link) out.push({ job, link });
  }
  return out;
}

/** Index: supply id → number of active jobs using it. One pass over the jobs. */
export function usedOnCounts(data: JobsPayload): Map<string, number> {
  const m = new Map<string, number>();
  for (const job of data.jobs) {
    if (job.status !== "active") continue;
    for (const i of job.items) {
      if (i.kind === "supply") m.set(i.itemId, (m.get(i.itemId) ?? 0) + 1);
    }
  }
  return m;
}

/** Retired supply: the jobs it was on (links stay, only hidden). Active jobs only. */
export function jobsOfSupply(data: JobsPayload, supplyId: string): Job[] {
  return supplyLinks(data, supplyId).map((l) => l.job);
}

export type UsedOnGroup = { groupId: string; groupName: string; rows: Array<{ job: Job; link: MayNeedItem }> };

/** "Used on" tab: by job group (A–Z); inside, Usually first, then by job name (Stitch Screen 4). */
export function usedOnGroups(data: JobsPayload, supplyId: string): UsedOnGroup[] {
  const groupName = new Map(data.groups.map((g) => [g.id, g.name]));
  const byGroup = new Map<string, UsedOnGroup>();
  for (const row of supplyLinks(data, supplyId)) {
    const gid = row.job.homeGroupId ?? "";
    const g = byGroup.get(gid) ?? { groupId: gid, groupName: groupName.get(gid) ?? "Other", rows: [] };
    g.rows.push(row);
    byGroup.set(gid, g);
  }
  const groups = [...byGroup.values()].sort((a, b) => a.groupName.localeCompare(b.groupName));
  for (const g of groups) {
    g.rows.sort((a, b) =>
      a.link.need === b.link.need ? a.job.name.localeCompare(b.job.name) : a.link.need === "usually" ? -1 : 1,
    );
  }
  return groups;
}

export function needSplit(groups: UsedOnGroup[]): { usually: number; sometimes: number } {
  let usually = 0;
  let sometimes = 0;
  for (const g of groups) {
    for (const r of g.rows) {
      if (r.link.need === "usually") usually++;
      else sometimes++;
    }
  }
  return { usually, sometimes };
}

export type SupplyStats = {
  active: number;
  retired: number;
  onNoJob: number;
  mostUsed: { name: string; jobs: number } | null;
  timesLogged: number;
  byFamily: Record<SupplyFamilyKey, number>;
};

export function supplyStats(supplies: Supply[], used: Map<string, number>): SupplyStats {
  const byFamily = Object.fromEntries(SUPPLY_FAMILIES.map((f) => [f.key, 0])) as Record<SupplyFamilyKey, number>;
  let active = 0;
  let retired = 0;
  let onNoJob = 0;
  let timesLogged = 0;
  let mostUsed: SupplyStats["mostUsed"] = null;
  for (const s of supplies) {
    timesLogged += s.loggedCount ?? 0;
    if (s.status === "retired") {
      retired++;
      continue;
    }
    active++;
    byFamily[familyOf(s).key]++;
    const n = used.get(s.id) ?? 0;
    if (n === 0) onNoJob++;
    if (n > 0 && (!mostUsed || n > mostUsed.jobs || (n === mostUsed.jobs && s.name.localeCompare(mostUsed.name) < 0))) {
      mostUsed = { name: s.name, jobs: n };
    }
  }
  return { active, retired, onNoJob, mostUsed, timesLogged, byFamily };
}

/** Rows for a filter + search, A–Z. Search matches name, code and description. */
export function filterSupplies(supplies: Supply[], used: Map<string, number>, filter: SupplyFilter, query: string): Supply[] {
  const q = query.trim().toLowerCase();
  return supplies
    .filter((s) => {
      if (filter === "retired") {
        if (s.status !== "retired") return false;
      } else {
        if (s.status === "retired") return false;
        if (filter === "no_job" && (used.get(s.id) ?? 0) > 0) return false;
        if (filter !== "all" && filter !== "no_job" && familyOf(s).key !== filter) return false;
      }
      if (!q) return true;
      return [s.name, s.code, s.description].some((f) => String(f ?? "").toLowerCase().includes(q));
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Family cards for the home page: rows sorted by most-used first (Stitch Screen 1), then A–Z. */
export function familyCards(rows: Supply[], used: Map<string, number>): Array<{ family: SupplyFamily; rows: Supply[] }> {
  return SUPPLY_FAMILIES.map((family) => ({
    family,
    rows: rows
      .filter((s) => familyOf(s).key === family.key)
      .sort((a, b) => (used.get(b.id) ?? 0) - (used.get(a.id) ?? 0) || a.name.localeCompare(b.name)),
  })).filter((c) => c.rows.length > 0);
}

/** "1 can" / "2 cans" for a qty hint with the supply's unit. */
export function qtyWithUnit(qty: number | null | undefined, one: string, many: string): string {
  const n = qty == null ? 1 : qty;
  return `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0+$/, "")} ${n === 1 ? one : many}`;
}

/** "Logged 1 time by mechanics · last on 15 Nov" / "Not logged by a mechanic yet." */
export function loggedLine(s: Pick<Supply, "loggedCount" | "lastLoggedAt">): string {
  const n = s.loggedCount ?? 0;
  if (n <= 0) return "Not logged by a mechanic yet. It shows here once someone ticks it while logging.";
  const when = s.lastLoggedAt ? new Date(s.lastLoggedAt) : null;
  const day =
    when && !Number.isNaN(when.getTime()) ? when.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "America/Jamaica" }) : "";
  return `Logged ${n} time${n === 1 ? "" : "s"} by mechanics${day ? ` · last on ${day}` : ""}.`;
}
