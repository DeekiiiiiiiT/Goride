/**
 * A car a fleet asked Roam to add or choose (`vehicle_catalog_pending_requests`), as the fleet sees it:
 * waiting (`pending`), or sent back with a reason (`rejected`). Answered ones aren't sent.
 */
export type VehicleCatalogPendingStatus = "pending" | "needs_info" | "approved" | "rejected" | "superseded";

export interface VehicleCatalogPendingRequest {
  id: string;
  fleet_vehicle_id: string;
  status: VehicleCatalogPendingStatus;
  proposed_make: string;
  proposed_model: string;
  /** Missing when the papers have no year. */
  proposed_year: number | null;
  source: "scan" | "manual" | "find_parts";
  /** What to check, when Roam sent the car back. */
  rejection_reason: string | null;
  created_at: string;
  updated_at: string;
}
