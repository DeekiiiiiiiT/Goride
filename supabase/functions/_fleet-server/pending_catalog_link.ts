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
  for (const sibling of siblings) {
    const fleetId = String((sibling as { fleet_vehicle_id?: string }).fleet_vehicle_id ?? "");
    if (!fleetId) continue;
    const raw = await kv.get(`vehicle:${fleetId}`);
    const car = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
    const conflict = catalogVersionConflict(catalog as Record<string, unknown>, sibling as Record<string, unknown>, car);
    if (conflict) {
      console.info(`[catalog-link] ${fleetId} left waiting: ${conflict}`);
      continue;
    }
    if (raw && typeof raw === "object") {
      await kv.set(`vehicle:${fleetId}`, {
        ...(raw as Record<string, unknown>),
        vehicle_catalog_id: catalogId,
        catalogStatus: "matched",
      });
    }
    await supabase.from("vehicle_catalog_pending_requests").update({
      status: "approved",
      resolved_vehicle_catalog_id: catalogId,
      resolved_at: new Date().toISOString(),
      resolved_by: actor,
      updated_at: new Date().toISOString(),
    }).eq("id", (sibling as { id: string }).id);
  }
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
  await linkMatchingFleetVehicles(supabase, lead, catalogId, actor);
  return { fleetVehicleId: fleetId, linked };
}
