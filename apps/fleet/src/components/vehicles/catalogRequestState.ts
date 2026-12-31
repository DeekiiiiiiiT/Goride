import type { VehicleCatalogPendingRequest } from "../../types/vehicleCatalogPending";

/** Where an unmatched car's request to Roam is. "checking" is only while we don't know yet: never call it sent, or not sent. */
export type CarRequestState = "checking" | "waiting" | "sent_back" | "not_sent";

export function carRequestState(row: Pick<VehicleCatalogPendingRequest, "status"> | null | undefined, known: boolean): CarRequestState {
  if (row?.status === "pending" || row?.status === "needs_info") return "waiting";
  if (row?.status === "rejected") return "sent_back";
  return known ? "not_sent" : "checking";
}

const PARKED = "No driver, fuel or trips until then.";
export const REQUEST_WORDS: Record<CarRequestState, { chip: string; title: string; body: string }> = {
  checking: { chip: "Not matched yet", title: "This car isn't matched yet", body: PARKED },
  waiting: { chip: "Waiting for Roam to check", title: "Waiting for Roam to check this car", body: PARKED },
  sent_back: { chip: "Roam sent it back", title: "Roam sent this car back", body: "Add it again from its papers, or pick it yourself." },
  not_sent: { chip: "Not sent to Roam", title: "We couldn't send this car", body: "It's saved, but Roam doesn't have it yet." },
};

export function waitingFor(since: string, now = Date.now()): string {
  const hours = Math.max(0, (now - new Date(since).getTime()) / 3_600_000);
  return hours < 1 ? `${Math.round(hours * 60)}m` : hours < 48 ? `${Math.round(hours)}h` : `${Math.round(hours / 24)}d`;
}
