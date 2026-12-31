/** A Fleet car we couldn't match: its request to Roam (vehicle_catalog_pending_requests, edge service role). */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { carRequestOf, sameRequest, type CarRequest } from "./fleet_car_facts.ts";

const TABLE = "vehicle_catalog_pending_requests";
export const OPEN_REQUEST = ["pending", "needs_info"];
/** sent: Roam has it. sent_back: Roam turned it down and nothing about the car changed since. failed: it wasn't saved. */
export type RequestOutcome = "sent" | "sent_back" | "failed";

export async function upsertPendingFromKvVehicle(
  supabase: SupabaseClient,
  args: { organizationId: string; fleetVehicleId: string; vehicle: Record<string, unknown>; source: "scan" | "manual" | "find_parts" },
): Promise<Exclude<RequestOutcome, "failed">> {
  const row = carRequestOf(args.vehicle);
  const now = new Date().toISOString();
  // Twice, because somebody else can send the same car between the look and the save.
  for (let turn = 0; ; turn++) {
    const { data, error } = await supabase.from(TABLE)
      .select("id, status, proposed_make, proposed_model, proposed_year, proposed_trim_series, proposed_body_type, proposed_vehicle_class, proposed_facts")
      .eq("organization_id", args.organizationId).eq("fleet_vehicle_id", args.fleetVehicleId)
      .order("created_at", { ascending: false }).limit(20);
    if (error) throw error;
    const rows = (data ?? []) as Array<CarRequest & { id: string; status: string }>;
    const open = rows.find((r) => OPEN_REQUEST.includes(r.status));
    if (open) {
      if (open.status === "pending" && sameRequest(open, row)) return "sent";
      const saved = await supabase.from(TABLE).update({ ...row, status: "pending", updated_at: now }).eq("id", open.id).in("status", OPEN_REQUEST).select("id");
      if (saved.error) throw saved.error;
      if (saved.data?.length) return "sent";
      // Answered a moment ago: look again.
      if (turn > 0) return "sent";
      continue;
    }
    if (rows[0]?.status === "rejected" && sameRequest(rows[0], row)) return "sent_back";
    const added = await supabase.from(TABLE).insert({ ...row, organization_id: args.organizationId, fleet_vehicle_id: args.fleetVehicleId, source: args.source, status: "pending" });
    if (!added.error) return "sent";
    if (added.error.code !== "23505" || turn > 0) throw added.error;
  }
}

/** The car was matched another way, or it is gone: nothing left to answer. */
export async function supersedePendingRequestsForVehicle(supabase: SupabaseClient, organizationId: string, fleetVehicleId: string): Promise<void> {
  const { error } = await supabase.from(TABLE).update({ status: "superseded", updated_at: new Date().toISOString() })
    .eq("organization_id", organizationId).eq("fleet_vehicle_id", fleetVehicleId).in("status", OPEN_REQUEST);
  if (error) throw error;
}
