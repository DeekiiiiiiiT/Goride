/**
 * Dominion's Confirmed label for parts read from the maker's own page. A saved page that passes every check marks its
 * listing trusted and says how (trust_route). This only changes the label staff see: it never approves the part
 * (part_master.catalog_decision), which Roam Fleet, Roam Plug swaps and Partners go by.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

type ListingTrust = { interchange_group_id: string | null; trust: string | null; trust_route: string | null };

/** Groups whose every listing on this car passed the page checks: one doubtful listing keeps "Needs checking". */
export function provenGroups(rows: ListingTrust[]): Set<string> {
  const proven = new Set<string>();
  const doubtful = new Set<string>();
  for (const r of rows) {
    if (!r.interchange_group_id) continue;
    (r.trust === "confirmed" && r.trust_route ? proven : doubtful).add(r.interchange_group_id);
  }
  return new Set([...proven].filter((g) => !doubtful.has(g)));
}

export async function readProvenGroups(supabase: SupabaseClient, carId: string): Promise<Set<string>> {
  const rows: ListingTrust[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("part_listing").select("interchange_group_id, trust, trust_route")
      .eq("vehicle_catalog_id", carId).order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []) as ListingTrust[]);
    if ((data ?? []).length < 1000) return provenGroups(rows);
  }
}

const same = (a: string | null | undefined, b: string | null | undefined) => {
  const x = String(a ?? "").trim().toLowerCase();
  return x !== "" && x === String(b ?? "").trim().toLowerCase();
};

/** Only the car maker's own number: a page proves nothing about another brand in the same group. */
export function isProven(
  part: { groupId?: string | null; brand?: string | null; tier?: number | null; matchStatus?: string | null },
  maker: string | null | undefined,
  proven: Set<string>,
): boolean {
  return Boolean(part.groupId && proven.has(part.groupId)) && part.tier === 1 && same(part.brand, maker) && part.matchStatus !== "needs_checking";
}

type FoundBody = {
  pickedVariantId?: string | null;
  car?: { make?: string | null } | null;
  plainSections?: Array<{ items?: Array<Record<string, unknown>> }>;
};

/** The part page's rows, for one chosen car. */
export async function labelProven<T extends FoundBody>(supabase: SupabaseClient, body: T): Promise<T> {
  const items = (body.plainSections ?? []).flatMap((s) => s.items ?? []);
  if (!body.pickedVariantId || !items.some((i) => i.status === "needs_checking")) return body;
  const proven = await readProvenGroups(supabase, body.pickedVariantId);
  for (const i of items) {
    if (i.status === "needs_checking" && isProven(i as Parameters<typeof isProven>[0], body.car?.make, proven)) i.status = "verified";
  }
  return body;
}
