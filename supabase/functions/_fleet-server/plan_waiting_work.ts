/**
 * Fills and tolls a driver sent while the feature was paused, still waiting in a week. The week doesn't close until each
 * one is added now or moved to next week, so nothing is left out of a driver's pay (fleet packages, done test 53).
 */
import { getServiceClient } from "./service_client.ts";
import { keptSummary } from "./plan_held.ts";
import type { CloseBlocker } from "../../../packages/finance-core/src/closeInvariants.ts";

type Row = { id: string; driver_id: string; user_id: string; work_type: string; feature_key: string; captured_at: string; vehicle_id: string | null; payload_json: Record<string, unknown> };

export async function waitingWork(orgId: string, week: string): Promise<Record<string, unknown>[]> {
  const { data, error } = await getServiceClient().rpc("svc_plan_waiting_work", { p_org: orgId, p_week: week });
  if (error) throw new Error(`waiting driver work: ${error.message}`);
  return ((data as Row[] | null) ?? []).map((r) => ({
    id: r.id, driverId: r.driver_id, workType: r.work_type, feature: r.feature_key, capturedAt: r.captured_at, vehicleId: r.vehicle_id, summary: keptSummary(r),
  }));
}

/** One line that stops the close. The screen lists the work itself. */
export async function waitingDriverWork(orgId: string, week: string): Promise<CloseBlocker[]> {
  const n = (await waitingWork(orgId, week)).length;
  if (!n) return [];
  return [{
    code: "DRIVER_WORK_WAITING", severity: "block", week, persisted: n, expected: 0, delta: n,
    message: n === 1 ? "1 thing a driver sent is waiting in this week. Add it now or move it to next week." : `${n} things drivers sent are waiting in this week. Add them now or move them to next week.`,
  }];
}
