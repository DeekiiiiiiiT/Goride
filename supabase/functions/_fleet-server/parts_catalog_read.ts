/**
 * Shared read of the parts browser. Dominion and Fleet both call these.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { readComponentListingHints } from "./parts_find_parts_overlay_meta.ts";

export function shapeBrowse(rows: Array<Record<string, unknown>>) {
  const parts = rows.filter((row) => row.is_part !== false);
  const systems = parts.filter((row) => row.parent_id == null && String(row.kind ?? "") !== "component");
  const components = parts.filter((row) => row.parent_id != null);
  return {
    systems: systems.map((system) => ({
      id: String(system.id),
      plainName: system.plain_name || system.name,
      icon: system.icon_key ?? null,
      components: components
        .filter((row) => row.parent_id === system.id)
        .map((row) => ({
          id: String(row.id),
          plainName: row.plain_name || row.name,
          positionAware: Boolean(row.position_aware),
          opCode: row.op_code ? String(row.op_code) : null,
          description: row.description ? String(row.description).trim() : null,
          iconKey: row.icon_key ? String(row.icon_key) : null,
        })),
    })),
    common: parts
      .filter((row) => Number(row.common_rank) >= 1 && Number(row.common_rank) <= 8)
      .sort((a, b) => Number(a.common_rank) - Number(b.common_rank))
      .map((row) => ({
        id: String(row.id),
        plainName: row.plain_name || row.name,
        positionAware: Boolean(row.position_aware),
        opCode: row.op_code ? String(row.op_code) : null,
        description: row.description ? String(row.description).trim() : null,
        iconKey: row.icon_key ? String(row.icon_key) : null,
      })),
  };
}

export async function readPartsBrowse(supabase: SupabaseClient) {
  const { data, error } = await supabase
    .from("maintenance_service_categories")
    .select("id, name, plain_name, icon_key, parent_id, is_part, common_rank, position_aware, kind, op_code, description")
    // G9: a draft type is not in the parts browser or a person's type picker.
    .eq("part_type_status", "active")
    .order("name");
  if (error) throw error;
  return shapeBrowse((data || []) as Array<Record<string, unknown>>);
}

export function mergeBrowseCoverage(
  browse: ReturnType<typeof shapeBrowse>,
  coverageAreas: Array<{ id: string; count: number }>,
) {
  const counts = new Map(coverageAreas.map((row) => [row.id, row.count]));
  const componentMeta = new Map<string, { positionAware: boolean; count: number }>();
  for (const system of browse.systems) {
    for (const component of system.components) {
      componentMeta.set(component.id, {
        positionAware: component.positionAware,
        count: counts.get(component.id) ?? 0,
      });
    }
  }
  const systems = browse.systems.map((system, index) => {
    const components = system.components.map((row) => ({
      ...row,
      count: counts.get(row.id) ?? 0,
    }));
    const areaCount = components.reduce((sum, row) => sum + row.count, 0);
    return {
      ...system,
      areaIndex: String(index + 1).padStart(2, "0"),
      count: areaCount,
      components,
    };
  });
  const common = browse.common.map((row) => {
    const meta = componentMeta.get(row.id);
    return {
      ...row,
      positionAware: meta?.positionAware ?? false,
      count: meta?.count ?? counts.get(row.id) ?? 0,
    };
  });
  return { systems, common };
}

export async function readPartsBrowseForVariant(supabase: SupabaseClient, variantId?: string) {
  const browse = await readPartsBrowse(supabase);
  if (!variantId) return browse;
  const coverage = await readFindPartsCoverage(supabase, variantId);
  const merged = mergeBrowseCoverage(browse, coverage.areas);
  const componentIds = merged.systems.flatMap((s) => s.components.map((c) => c.id));
  const hints = await readComponentListingHints(supabase, variantId, componentIds);
  const systems = merged.systems.map((system) => ({
    ...system,
    components: system.components.map((row) => {
      const hint = hints.get(row.id);
      return {
        ...row,
        bestOemPartNumber: hint?.oemPartNumber ?? null,
        bestListingPosition: hint?.position ?? null,
      };
    }),
  }));
  return { ...merged, systems };
}

/** A part group: the 13 system rows a part type sits under (Brakes, Engine, Filters…), by name. */
export type PartGroup = { id: string; name: string };

/**
 * The part groups on file. Same predicate as part_pictures' template seed: a system row with no parent that is a
 * part and (being a group) has part types under it. It excludes the five import-only system rows.
 */
export async function readPartGroups(supabase: SupabaseClient): Promise<PartGroup[]> {
  const { data, error } = await supabase
    .from("maintenance_service_categories")
    .select("id, name")
    .eq("kind", "system")
    .eq("is_part", true)
    .is("parent_id", null)
    .order("name")
    .limit(50);
  if (error) throw error;
  return ((data ?? []) as Array<{ id: string; name: string }>).map((row) => ({ id: String(row.id), name: String(row.name) }));
}

export type TermComponent = { id: string; name?: string | null; plain_name?: string | null };export type TermSynonym = { term?: string | null; maintenance_component_id?: string | null };
export type TermPart = {
  id: string;
  name?: string | null;
  oem_part_number?: string | null;
  oem_part_number_norm?: string | null;
  maintenance_component_id?: string | null;
  interchange_group_id?: string | null;
};

export type TermSearchResult = ReturnType<typeof rankTermResults>;

/** Keep component/synonym hits; drop part rows not listed for this catalog variant. */
export function filterTermPartsForCatalog(
  result: TermSearchResult,
  partsWithGroups: TermPart[],
  allowedGroupIds: ReadonlySet<string>,
): TermSearchResult {
  if (!allowedGroupIds.size) {
    return {
      ...result,
      parts: [],
      hits: result.hits.filter((row) => row.kind !== "part"),
    };
  }
  const allowedPartIds = new Set(
    partsWithGroups
      .filter((row) => {
        const g = String(row.interchange_group_id ?? "");
        return g && allowedGroupIds.has(g);
      })
      .map((row) => row.id),
  );
  return {
    ...result,
    parts: result.parts.filter((row) => allowedPartIds.has(row.id)),
    hits: result.hits.filter((row) => row.kind !== "part" || allowedPartIds.has(row.id)),
  };
}

export type TermHit = {
  kind: "part" | "synonym" | "name";
  id: string;
  plainName: string;
  number?: string | null;
  componentId?: string | null;
};

function partNorm(value: string): string {
  return value.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

/** Exact part number, then a search word, then a name. At most 8 components. */
export function rankTermResults(
  q: string,
  input: {
    components: TermComponent[];
    synonyms: TermSynonym[];
    parts: TermPart[];
    /** The part types of the matched parts, so a part-number hit is named ("Air fuel ratio sensor"), not numbered. */
    partTypes?: TermComponent[];
  },
) {
  const needle = q.trim();
  const norm = partNorm(needle);
  const plainOf = new Map<string, string>();
  for (const row of input.components) {
    plainOf.set(row.id, String(row.plain_name || row.name || "").trim());
  }
  const exact = input.parts.filter((row) => {
    if (norm.length < 4) return false;
    const stored = String(row.oem_part_number_norm || "").toUpperCase();
    const raw = partNorm(String(row.oem_part_number || ""));
    return stored === norm || raw === norm;
  });
  const exactIds = new Set(exact.map((row) => row.id));
  const namedParts = input.parts.filter((row) => !exactIds.has(row.id));

  const synonyms = input.synonyms
    .map((row) => {
      const componentId = String(row.maintenance_component_id || "");
      return {
        term: String(row.term || ""),
        componentId,
        plainName: plainOf.get(componentId) || "",
      };
    })
    .filter((row) => row.componentId && row.plainName);

  const seen = new Set<string>();
  const componentHits: TermHit[] = [];
  const pushComponent = (hit: TermHit) => {
    if (!hit.id || seen.has(hit.id) || componentHits.length >= 8) return;
    seen.add(hit.id);
    componentHits.push(hit);
  };
  for (const row of synonyms) {
    pushComponent({ kind: "synonym", id: row.componentId, plainName: row.plainName, componentId: row.componentId });
  }
  for (const row of input.components) {
    const plainName = plainOf.get(row.id) || "";
    if (!plainName) continue;
    pushComponent({ kind: "name", id: row.id, plainName, componentId: row.id });
  }

  const typeNameOf = new Map(plainOf);
  for (const row of input.partTypes ?? []) {
    if (!typeNameOf.get(row.id)) typeNameOf.set(row.id, String(row.plain_name || row.name || "").trim());
  }
  const partHits: TermHit[] = [...exact, ...namedParts].map((row) => ({
    kind: "part" as const,
    id: row.id,
    // 2 Dec: the hit's name is the part's type (or its own name); the number shows on its own line below it.
    plainName: String(typeNameOf.get(String(row.maintenance_component_id || "")) || row.name || row.oem_part_number || ""),
    number: row.oem_part_number ?? null,
    componentId: row.maintenance_component_id ?? null,
  }));

  const hits = [
    ...partHits.filter((row) => exactIds.has(row.id)),
    ...componentHits.filter((row) => row.kind === "synonym"),
    ...componentHits.filter((row) => row.kind === "name"),
    ...partHits.filter((row) => !exactIds.has(row.id)),
  ];

  return {
    components: componentHits.filter((row) => row.kind === "name").map((row) => ({ id: row.id, plainName: row.plainName })),
    synonyms: synonyms.map((row) => ({ term: row.term, componentId: row.componentId, plainName: row.plainName })),
    parts: partHits.map((row) => ({ id: row.id, name: input.parts.find((part) => part.id === row.id)?.name ?? null, number: row.number })),
    hits,
  };
}

function searchLike(q: string): string {
  return `%${q.replace(/[%_,()]/g, "")}%`;
}

const PART_TERM_COLUMNS =
  "id, name, oem_part_number, oem_part_number_norm, maintenance_component_id, interchange_group_id";

export async function readPartTerm(supabase: SupabaseClient, q: string, catalogId?: string | null) {
  const needle = q.trim();
  if (needle.length < 2) return { components: [], synonyms: [], parts: [], hits: [] as TermHit[] };
  const like = searchLike(needle);
  const norm = partNorm(needle);
  const [{ data: names, error: nameError }, { data: synonyms, error: synonymError }, { data: numbers, error: numberError }, exactResult] = await Promise.all([
    supabase.from("maintenance_service_categories").select("id, name, plain_name")
      .eq("part_type_status", "active")
      .or(`name.ilike.${like},plain_name.ilike.${like}`).limit(16),
    supabase.from("part_term_synonym").select("term, maintenance_component_id, canonical").ilike("term", like).limit(16),
    supabase.from("part_master").select(PART_TERM_COLUMNS).or(`name.ilike.${like},oem_part_number.ilike.${like}`).limit(16),
    norm.length >= 4
      ? supabase.from("part_master").select(PART_TERM_COLUMNS).eq("oem_part_number_norm", norm).limit(8)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (nameError) throw nameError;
  if (synonymError) throw synonymError;
  if (numberError) throw numberError;
  if (exactResult.error) throw exactResult.error;
  const components = (names || []) as TermComponent[];
  const synonymRows = (synonyms || []) as TermSynonym[];
  const missing = [...new Set(synonymRows.map((row) => String(row.maintenance_component_id || "")).filter((id) => id && !components.some((row) => row.id === id)))];
  if (missing.length) {
    const { data, error } = await supabase.from("maintenance_service_categories").select("id, name, plain_name")
      .eq("part_type_status", "active").in("id", missing);
    if (error) throw error;
    components.push(...((data || []) as TermComponent[]));
  }
  const byId = new Map<string, TermPart>();
  for (const row of [...((exactResult.data || []) as TermPart[]), ...((numbers || []) as TermPart[])]) byId.set(row.id, row);
  const partTypeIds = [...new Set([...byId.values()].map((row) => String(row.maintenance_component_id || "")).filter((id) => id && !components.some((row) => row.id === id)))];
  let partTypes: TermComponent[] = [];
  if (partTypeIds.length) {
    const { data, error } = await supabase.from("maintenance_service_categories").select("id, name, plain_name").in("id", partTypeIds);
    if (error) throw error;
    partTypes = (data || []) as TermComponent[];
  }
  const ranked = rankTermResults(needle, { components, synonyms: synonymRows, parts: [...byId.values()], partTypes });
  const variant = catalogId?.trim();
  if (!variant) return ranked;
  const { data: listings, error: listingError } = await supabase
    .from("part_listing")
    .select("interchange_group_id")
    .eq("vehicle_catalog_id", variant);
  if (listingError) throw listingError;
  const groupIds = new Set(
    (listings ?? [])
      .map((row) => String((row as { interchange_group_id?: string }).interchange_group_id ?? ""))
      .filter(Boolean),
  );
  return filterTermPartsForCatalog(ranked, [...byId.values()], groupIds);
}

export type CoverageListing = { interchange_group_id?: string | null };
export type CoveragePart = { interchange_group_id?: string | null; maintenance_component_id?: string | null };

/** Count listings by the part's component. Listings do not store the component themselves. */
export function tallyCoverage(listings: CoverageListing[], parts: CoveragePart[]) {
  const componentsByGroup = new Map<string, Set<string>>();
  for (const part of parts) {
    const groupId = String(part.interchange_group_id || "");
    const componentId = String(part.maintenance_component_id || "");
    if (!groupId || !componentId) continue;
    const set = componentsByGroup.get(groupId) ?? new Set<string>();
    set.add(componentId);
    componentsByGroup.set(groupId, set);
  }
  const counts = new Map<string, number>();
  for (const listing of listings) {
    const groupId = String(listing.interchange_group_id || "");
    const components = componentsByGroup.get(groupId);
    if (!components) continue;
    for (const id of components) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return [...counts.entries()].map(([id, count]) => ({ id, count }));
}

export async function readFindPartsCoverage(supabase: SupabaseClient, variantId: string) {
  const { data: listings, error } = await supabase
    .from("part_listing")
    .select("id, interchange_group_id")
    .eq("vehicle_catalog_id", variantId);
  if (error) throw error;
  const groupIds = [...new Set((listings || []).map((row) => String((row as CoverageListing).interchange_group_id || "")).filter(Boolean))];
  if (!groupIds.length) return { variantId, areas: [] as Array<{ id: string; count: number }> };
  const { data: parts, error: partError } = await supabase
    .from("part_master")
    .select("id, interchange_group_id, maintenance_component_id")
    .in("interchange_group_id", groupIds);
  if (partError) throw partError;
  return {
    variantId,
    areas: tallyCoverage((listings || []) as CoverageListing[], (parts || []) as CoveragePart[]),
  };
}

export async function readSymptoms(
  supabase: SupabaseClient,
  options?: { includeInactive?: boolean; variantId?: string },
) {
  let query = supabase
    .from("part_symptom")
    .select("id, label, hint, sort_order, active")
    .order("sort_order");
  if (!options?.includeInactive) query = query.eq("active", true);
  const { data, error } = await query;
  if (error) throw error;
  const symptoms = (data || []) as Array<{ id: string; label: string; hint: string | null; sort_order: number; active?: boolean }>;
  if (!symptoms.length) return { symptoms: [] };
  const { data: links, error: linkError } = await supabase
    .from("part_symptom_component")
    .select("symptom_id, component_id, rank")
    .in("symptom_id", symptoms.map((row) => row.id));
  if (linkError) throw linkError;
  let onFileByComponent = new Map<string, number>();
  const variantId = options?.variantId?.trim();
  if (variantId) {
    const coverage = await readFindPartsCoverage(supabase, variantId);
    for (const row of coverage.areas) onFileByComponent.set(row.id, row.count);
  }
  const bySymptom = new Map<string, Array<{ componentId: string; rank: number; onFileCount?: number }>>();
  for (const link of links || []) {
    const row = link as { symptom_id?: string; component_id?: string; rank?: number };
    const id = String(row.symptom_id ?? "");
    const list = bySymptom.get(id) ?? [];
    list.push({
      componentId: String(row.component_id ?? ""),
      rank: Number(row.rank ?? 1),
      ...(variantId ? { onFileCount: onFileByComponent.get(String(row.component_id ?? "")) ?? 0 } : {}),
    });
    bySymptom.set(id, list);
  }
  return {
    symptoms: symptoms.map((row) => ({
      id: row.id,
      label: row.label,
      hint: row.hint,
      active: row.active !== false,
      components: (bySymptom.get(row.id) ?? []).sort((a, b) => a.rank - b.rank),
    })),
  };
}
