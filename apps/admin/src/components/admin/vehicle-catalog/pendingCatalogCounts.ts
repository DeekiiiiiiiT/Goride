// What the Pending catalog tabs count, in one place, so the sidebar "Vehicles" badge shows the same total as the tabs.
import { researchApi } from "../../../services/researchEngineService";
import { fetchAutoMatchConflicts } from "../../../services/partsAutoMatchApi";
import { PENDING_CATALOG_COUNTS_EVENT } from "./pendingCatalogEvent";

export type PendingCatalogCounts = {
  /** Parts tab: needs review + open browser checks. */
  parts: number;
  /** Vehicles tab: vehicles that need review. */
  vehicles: number;
  /** Matches to check tab: open match conflicts. */
  matches: number;
  engineOff: boolean;
};


export function pendingCatalogTotal(c: Pick<PendingCatalogCounts, "parts" | "vehicles" | "matches">): number {
  return c.parts + c.vehicles + c.matches;
}

/** Each part fails on its own: a count that can't load shows as null and the rest still show. */
export async function loadPendingCatalogCounts(token: string): Promise<{
  parts: number | null;
  vehicles: number | null;
  matches: number | null;
  engineOff: boolean | null;
}> {
  const [summary, matches] = await Promise.allSettled([
    researchApi.summary(token),
    fetchAutoMatchConflicts(token, { status: "open" }),
  ]);
  const s = summary.status === "fulfilled" ? summary.value : null;
  const m = matches.status === "fulfilled" ? matches.value : null;
  return {
    parts: s ? s.needsReview + s.browserCheckOpen : null,
    vehicles: s ? s.vehiclesNeedsReview : null,
    matches: m ? Number(m.totalsByStatus?.open ?? m.filteredCount ?? m.rows?.length ?? 0) : null,
    engineOff: s ? s.enabled === false : null,
  };
}

export function announcePendingCatalogCounts(c: Pick<PendingCatalogCounts, "parts" | "vehicles" | "matches">) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(PENDING_CATALOG_COUNTS_EVENT, { detail: { total: pendingCatalogTotal(c) } }));
}
