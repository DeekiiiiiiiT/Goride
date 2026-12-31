// The one "waiting for you" number of Pending catalog: cars that need you, plus other questions. The database counts it,
// and the menu badge, Vehicles home, Dominion home, Change requests and the page itself all show it.
import { carJobsApi } from "../car-jobs/carJobsApi";
import { PENDING_CATALOG_COUNTS_EVENT } from "./pendingCatalogEvent";

/** Fails when it can't be counted, so a screen never shows a made-up 0. */
export const loadPendingCatalogCount = () => carJobsApi.count();

export function announcePendingCatalogCount(total: number) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(PENDING_CATALOG_COUNTS_EVENT, { detail: { total } }));
}
