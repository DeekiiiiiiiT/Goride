/**
 * The catalogue cars a manual may be for: every car in sight, and every car hidden only because it had no manual yet
 * (`catalog_placeholder_pass` hides those when another car of its model has a checked one, and brings them back once a
 * book covers them). Read from `vehicle_catalog_live` alone, a hidden car could never get the very book that brings it
 * back: the upload window said "not in your catalogue". A car a person hid, or one joined to its twin, stays out.
 */
// deno-lint-ignore no-explicit-any
type Client = { from: (table: string) => any };

const HIDDEN_FOR_NO_MANUAL = "placeholder_hidden:";

// deno-lint-ignore no-explicit-any
export function carsForBooks(supabase: Client, columns: string): any {
  return supabase
    .from("vehicle_catalog")
    .select(columns)
    .is("merged_into_id", null)
    .or(`status.is.null,status.neq.retired,status_reason.like."${HIDDEN_FOR_NO_MANUAL}*"`);
}

/** Hidden only because it had no manual yet: still a car a book may be for. */
export function hiddenForNoManual(car: Record<string, unknown>): boolean {
  return String(car.status_reason ?? "").startsWith(HIDDEN_FOR_NO_MANUAL);
}
