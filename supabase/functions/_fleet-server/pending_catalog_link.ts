/**
 * Link a parked Fleet car to a catalog row once its pending catalog request is approved.
 * Shared by the pending-request approve routes and the research engine's vehicle-proposal approve.
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import * as kv from "./kv_store.tsx";
import { executeMaintenanceBootstrap } from "./maintenance_bootstrap_core.ts";
import { canonicalOdometerForVehicle } from "./canonical_vehicle_odometer.ts";
import { runPictureLookupAfterCatalogLink } from "./vehicle_picture_catalog_hook.ts";
import { catalogVersionConflict } from "./catalog_version_match.ts";

const OPEN_STATUSES = ["pending", "needs_info"] as const;

/** Seed the car's maintenance schedule from its newly linked catalog row. */
export async function bootstrapMaintenanceAfterLink(
  supabase: SupabaseClient,
  c: Context,
  fleetId: string,
  vehicle: Record<string, unknown>,
  catalogId: string,
) {
  const orgId = String((vehicle as { organizationId?: string }).organizationId ?? "");
  const metricsBase = Number((vehicle as { metrics?: { odometer?: number } }).metrics?.odometer ?? 0) || 0;
  const currentOdo = await canonicalOdometerForVehicle(supabase, fleetId, metricsBase, c);
  return await executeMaintenanceBootstrap({
    supabase,
    organizationId: orgId,
    vehicleId: fleetId,
    currentOdo,
    catalogId,
  });
}

/**
 * Approve the other open requests for the same make + model + year and link their cars too,
 * but only those whose known details fit the approved version (catalog_version_match.ts). A car of
 * another version (different engine, body, trim…) stays waiting for its own approval.
 */
export async function linkMatchingFleetVehicles(
  supabase: SupabaseClient,
  lead: Record<string, unknown>,
  catalogId: string,
  actor: string | null,
  c: Context,
) {
  const make = String(lead.proposed_make ?? "").trim();
  const model = String(lead.proposed_model ?? "").trim();
  const year = Number(lead.proposed_year);
  if (!make || !model || !Number.isFinite(year)) return;
  // The table has proposed_year (the car's year); there is no proposed_production_start_year column,
  // so filtering on that failed and no other car was ever linked.
  const { data: siblings, error } = await supabase
    .from("vehicle_catalog_pending_requests")
    .select("*")
    .eq("proposed_make", make)
    .eq("proposed_model", model)
    .eq("proposed_year", year)
    .in("status", [...OPEN_STATUSES])
    .neq("id", String(lead.id));
  if (error) {
    console.warn("[catalog-link] could not look up other waiting cars", error.message);
    return;
  }
  if (!siblings?.length) return;
  const { data: catalog } = await supabase.from("vehicle_catalog").select("*").eq("id", catalogId).maybeSingle();
  // Without the approved row we can't tell versions apart: link nothing rather than guess.
  if (!catalog) return;
  const leftWaiting: string[] = [];
  for (const sibling of siblings) {
    const requestId = String((sibling as { id: string }).id);
    const fleetId = String((sibling as { fleet_vehicle_id?: string }).fleet_vehicle_id ?? "");
    if (!fleetId) continue;
    const raw = await kv.get(`vehicle:${fleetId}`);
    const car = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
    const conflict = catalogVersionConflict(catalog as Record<string, unknown>, sibling as Record<string, unknown>, car);
    if (conflict) {
      console.info(`[catalog-link] ${fleetId} left waiting: ${conflict}`);
      leftWaiting.push(requestId);
      continue;
    }
    if (car) {
      const prevCatalogId = String(car.vehicle_catalog_id ?? "").trim() || null;
      const vehicle = { ...car, vehicle_catalog_id: catalogId, catalogStatus: "matched" };
      await kv.set(`vehicle:${fleetId}`, vehicle);
      // Same extras as the approved car; best-effort, they must not stop the other cars.
      try {
        await runPictureLookupAfterCatalogLink(supabase, fleetId, catalogId, prevCatalogId, "matched");
      } catch (e) {
        console.warn("[catalog-link] picture lookup failed", fleetId, e);
      }
      try {
        await bootstrapMaintenanceAfterLink(supabase, c, fleetId, vehicle, catalogId);
      } catch (e) {
        console.warn("[catalog-link] maintenance bootstrap failed", fleetId, e);
      }
    }
    await supabase.from("vehicle_catalog_pending_requests").update({
      status: "approved",
      resolved_vehicle_catalog_id: catalogId,
      resolved_at: new Date().toISOString(),
      resolved_by: actor,
      updated_at: new Date().toISOString(),
    }).eq("id", requestId);
  }
  if (leftWaiting.length) {
    try {
      await queueResearchForWaitingRequests(supabase, `vehicle:${make}:${model}:${year}`, leftWaiting, actor);
    } catch (e) {
      console.warn("[catalog-link] could not queue research for cars left waiting", e);
    }
  }
}

/** Job states that count as "still open" (the same list as the catalog_research_job_open_group_key index). */
const OPEN_JOB_STATES = ["queued", "researching", "checking", "needs_review", "auto_added", "browser_check", "browser_check_queued"];

/**
 * Cars left waiting share one research job per make:model:year (catalog_research_enqueue_vehicle_job),
 * and that job was just approved for another version. Give them an open job of their own so they show in
 * Dominion's Pending catalog: point an open job for the group at them, or start a new one.
 */
async function queueResearchForWaitingRequests(
  supabase: SupabaseClient,
  groupKey: string,
  requestIds: string[],
  actor: string | null,
) {
  const { data: open } = await supabase
    .from("catalog_research_job")
    .select("id, pending_request_id, fleet_count")
    .eq("group_key", groupKey)
    .eq("job_type", "vehicle")
    .in("state", OPEN_JOB_STATES)
    .limit(1)
    .maybeSingle();
  const openJob = open as { id: string; pending_request_id: string | null; fleet_count: number | null } | null;
  if (openJob) {
    // An open job already stands for this group. If it points at a request that is now approved,
    // repoint it at a car that still needs a version.
    const { data: target } = openJob.pending_request_id
      ? await supabase.from("vehicle_catalog_pending_requests").select("status").eq("id", openJob.pending_request_id).maybeSingle()
      : { data: null };
    const stillOpen = OPEN_STATUSES.includes(String((target as { status?: string } | null)?.status ?? "") as typeof OPEN_STATUSES[number]);
    if (!stillOpen) {
      await supabase.from("catalog_research_job").update({
        pending_request_id: requestIds[0],
        fleet_count: requestIds.length,
        updated_at: new Date().toISOString(),
      }).eq("id", openJob.id);
    }
    return;
  }
  const { data: created, error } = await supabase.from("catalog_research_job").insert({
    job_type: "vehicle",
    group_key: groupKey,
    fleet_count: requestIds.length,
    state: "queued",
    market: "JM",
    origin: "fleet",
    browser_check_allowed: true,
    pending_request_id: requestIds[0],
  }).select("id").single();
  if (error || !created) throw error ?? new Error("job insert returned nothing");
  const jobId = (created as { id: string }).id;
  await supabase.rpc("catalog_research_enqueue_job", { p_job_id: jobId });
  await supabase.rpc("catalog_research_log_event", {
    p_job_id: jobId,
    p_step: "enqueue",
    p_outcome: "queued",
    p_detail: { reason: "left waiting after another version was approved", requests: requestIds.length },
    p_actor: actor,
  });
}

/**
 * After the research engine approved a vehicle proposal (public.approve_vehicle_proposal), link the
 * Fleet car behind the proposal's pending request, plus its open siblings. The SQL function only marks
 * the request approved; without this the car stays parked. Safe to call again: a car already linked
 * to this catalog row is left alone.
 */
export async function linkFleetVehicleAfterProposalApprove(
  supabase: SupabaseClient,
  c: Context,
  proposalId: string,
  catalogId: string,
  actor: string | null,
): Promise<{ fleetVehicleId: string | null; linked: boolean }> {
  const none = { fleetVehicleId: null, linked: false };
  const { data: prop } = await supabase.from("catalog_vehicle_proposal").select("job_id").eq("id", proposalId).maybeSingle();
  const jobId = (prop as { job_id?: string } | null)?.job_id;
  if (!jobId) return none;
  const { data: job } = await supabase.from("catalog_research_job").select("pending_request_id").eq("id", jobId).maybeSingle();
  const requestId = (job as { pending_request_id?: string | null } | null)?.pending_request_id;
  if (!requestId) return none;
  const { data: req } = await supabase.from("vehicle_catalog_pending_requests").select("*").eq("id", requestId).maybeSingle();
  const lead = req as Record<string, unknown> | null;
  // Only when this approval is what resolved the request (not an earlier approve to another row).
  if (!lead || lead.status !== "approved" || String(lead.resolved_vehicle_catalog_id ?? "") !== catalogId) return none;
  const fleetId = String(lead.fleet_vehicle_id ?? "");
  if (!fleetId) return none;

  let linked = false;
  const raw = await kv.get(`vehicle:${fleetId}`);
  const car = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (car && !(car.vehicle_catalog_id === catalogId && car.catalogStatus === "matched")) {
    // The car is saved first; the picture lookup and maintenance setup are extras and must not fail the
    // approve, because the proposal is already approved and the owner has no button to retry it.
    const prevCatalogId = String(car.vehicle_catalog_id ?? "").trim() || null;
    const vehicle = { ...car, vehicle_catalog_id: catalogId, catalogStatus: "matched" };
    await kv.set(`vehicle:${fleetId}`, vehicle);
    linked = true;
    try {
      await runPictureLookupAfterCatalogLink(supabase, fleetId, catalogId, prevCatalogId, "matched");
    } catch (e) {
      console.warn("[research-approve] picture lookup failed", e);
    }
    try {
      await bootstrapMaintenanceAfterLink(supabase, c, fleetId, vehicle, catalogId);
    } catch (e) {
      console.warn("[research-approve] maintenance bootstrap failed", e);
    }
  }
  await linkMatchingFleetVehicles(supabase, lead, catalogId, actor, c);
  return { fleetVehicleId: fleetId, linked };
}
