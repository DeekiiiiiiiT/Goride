/**
 * Companies a job leaves out because the feature isn't theirs (docs/plans/fleet-packages.md, section 10).
 * `automatic` also leaves everyone out while the feature is paused: only for updates, pulls and emails, never for
 * closing, sealing or matching. Can't tell = throw, so the job tries again next time instead of running for everyone.
 */
import type { FeatureKey } from "./plan_addresses.ts";

export async function planSkips(feature: FeatureKey, automatic = false): Promise<Set<string>> {
  const { getServiceClient } = await import("./service_client.ts");
  const { data, error } = await getServiceClient().rpc("svc_plan_skips", { p_feature: feature, p_automatic: automatic });
  if (error) throw new Error(`plan skips (${feature}): ${error.message}`);
  return new Set((data as string[] | null) ?? []);
}
