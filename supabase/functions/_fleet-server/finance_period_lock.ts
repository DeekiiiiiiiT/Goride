import { getServiceClient } from "./service_client.ts";
import { periodKeyFor } from "../../../packages/finance-core/src/periodKey.ts";

/**
 * True when the week containing this date is locked. If the lock can't be read, the write is
 * refused (CLOSE-05): a closed week must never change because a lookup failed.
 */
export async function financeWeekIsLocked(orgId: string, dateYmd: string): Promise<boolean> {
  const week = periodKeyFor(dateYmd);
  if (!orgId || !week) return false;
  const { data, error } = await getServiceClient().rpc("svc_finance_week_locked", {
    p_org: orgId,
    p_week: week,
  });
  if (error) {
    console.warn(JSON.stringify({
      event: "finance_week_lock_lookup_failed",
      organizationId: orgId,
      week,
      error: error.message,
    }));
    throw new Error("Couldn't check whether this week is closed. Nothing was saved. Try again.");
  }
  return Boolean(data);
}
