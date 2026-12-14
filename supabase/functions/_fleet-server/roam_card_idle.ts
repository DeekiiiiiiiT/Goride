/**
 * Roam fuel card statement: needed only when the card could have been used (14 Dec 2026).
 *
 * Roam sends the card statement only for weeks with card money. A week with no top-up
 * and no money left on the card cannot have Roam card fills, so the app must not wait
 * for a statement that will never come.
 *
 * The balance counts from the first Roam statement the app has (fills before that were
 * never imported, so older top-ups cannot be matched to fuel). The database adds it up
 * (public.fleet_roam_card_week_totals); this file only decides.
 */
import { getServiceClient } from "./service_client.ts";

/** Less than J$1,000 left on the card is too little to fill up (cents). */
export const ROAM_CARD_EMPTY_BELOW_MINOR = 100_000;

export type RoamCardWeekTotals = {
  hasHistory: boolean;
  sentMinor?: number;
  spentMinor?: number;
  topupInWeek?: boolean;
};

/**
 * True when the week needs no Roam statement: no top-up inside the week, and the money
 * sent since the first statement minus card fuel and fees before the week is under the limit.
 * Unknown history (no statement yet) is never idle.
 */
export function roamCardIdleFromTotals(t: RoamCardWeekTotals | null | undefined): boolean {
  if (!t || t.hasHistory !== true) return false;
  if (t.topupInWeek === true) return false;
  const sent = Math.round(Number(t.sentMinor) || 0);
  const spent = Math.round(Number(t.spentMinor) || 0);
  return sent - spent < ROAM_CARD_EMPTY_BELOW_MINOR;
}

/** Asks the database for the week's Roam card totals, then applies the rule. Any error → not idle. */
export async function roamCardIdleForOrgWeek(orgId: string, week: string): Promise<boolean> {
  try {
    const { data, error } = await getServiceClient().rpc("fleet_roam_card_week_totals", {
      p_org: orgId,
      p_week: week,
    });
    if (error) {
      console.warn("[roam-card-idle] totals read failed", error.message);
      return false;
    }
    return roamCardIdleFromTotals(data as RoamCardWeekTotals);
  } catch (e) {
    console.warn("[roam-card-idle] totals read failed", e instanceof Error ? e.message : e);
    return false;
  }
}
