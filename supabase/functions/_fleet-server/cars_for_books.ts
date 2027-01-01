import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

const HIDDEN_FOR_NO_MANUAL = "placeholder_hidden:";

/**
 * The catalogue cars a manual may be for: every car in sight, and every car hidden only because it had no manual yet
 * (`catalog_placeholder_pass` hides those when another car of its model has a checked one, and brings them back once a
 * book covers them). Read from `vehicle_catalog_live` alone, a hidden car could never get the very book that brings it
 * back: the upload window said "not in your catalogue". A car a person hid, or one joined to its twin, stays out.
 */
export function carsForBooks(supabase: SupabaseClient, columns: string) {
  return supabase
    .from("vehicle_catalog")
    .select<string, Record<string, unknown>>(columns)
    .is("merged_into_id", null)
    .or(`status.is.null,status.neq.retired,status_reason.like."${HIDDEN_FOR_NO_MANUAL}*"`);
}

/** For each car kept when copies were joined: the ids among `ids` that ended up in it, however many joins ago. */
export async function joinedCopiesOf(supabase: SupabaseClient, ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  // Where each of `ids` has got to so far. A kept car can itself be joined into another one later.
  let at = new Map(ids.map((id) => [id, [id]]));
  while (at.size) {
    const here = [...at.keys()];
    const next = new Map<string, string[]>();
    for (let from = 0; from < here.length; from += 100) {
      const { data, error } = await supabase.from("vehicle_catalog").select("id, merged_into_id").in("id", here.slice(from, from + 100)).not("merged_into_id", "is", null);
      if (error) throw error;
      for (const row of (data ?? []) as Array<{ id: string; merged_into_id: string | null }>) {
        if (!row.merged_into_id) continue;
        const kept = String(row.merged_into_id);
        const copies = [...new Set([...(out.get(kept) ?? []), ...(at.get(String(row.id)) ?? [])])];
        if (copies.length === (out.get(kept) ?? []).length) continue;
        out.set(kept, copies);
        next.set(kept, copies);
      }
    }
    at = next;
  }
  return out;
}

/** Hidden only because it had no manual yet: still a car a book may be for. */
export function hiddenForNoManual(car: Record<string, unknown>): boolean {
  return String(car.status_reason ?? "").startsWith(HIDDEN_FOR_NO_MANUAL);
}
