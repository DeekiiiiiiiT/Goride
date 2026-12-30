/**
 * Hourly: ask the database which jobs, calls or money checks are failing and send each alert to Sentry.
 * One that can't be sent stays in the database and is tried again the next hour.
 */
import { scrubText, sendToSentry, type Delivery, type SentryMessage } from "./reportServerError.ts";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
type Alert = { id: number; key: string; title: string; detail: string; recovered: boolean };

export async function sendJobAlerts(
  rpc: Rpc,
  send: (message: SentryMessage) => Promise<Delivery> = sendToSentry,
): Promise<{ found: number; sent: number; notSent: number; reason?: string }> {
  const { data, error } = await rpc("job_alerts_scan");
  if (error) throw new Error(`job_alerts_scan: ${error.message}`);
  const alerts = (data ?? []) as Alert[];
  let sent = 0;
  let reason: string | undefined;
  for (const alert of alerts) {
    const result = await send({
      title: `${alert.title}${alert.recovered ? " (it works again now)" : ""}`,
      key: `job-alert|${alert.key}`,
      type: "JobAlert",
      tags: { area: "scheduled-jobs", problem: alert.key },
      details: alert.detail,
    });
    if (result.delivered) sent++;
    else {
      reason = result.reason;
      console.error(`[job-alerts] not delivered (${result.reason}): ${scrubText(alert.title, 200)}. ${scrubText(alert.detail, 300)}`);
    }
    const mark = await rpc("job_alerts_mark", { p_id: alert.id, p_error: result.delivered ? null : result.reason });
    // Not marked means it may be sent twice, which is better than not at all.
    if (mark.error) console.error(`[job-alerts] could not mark alert ${alert.id}: ${mark.error.message}`);
  }
  return { found: alerts.length, sent, notSent: alerts.length - sent, ...(reason ? { reason } : {}) };
}
