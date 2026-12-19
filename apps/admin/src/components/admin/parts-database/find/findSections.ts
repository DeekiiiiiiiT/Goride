// Turns a find-parts answer into match-type groups (moved from the old ResultsView).
import { PART_MATCH_TIERS } from "../../../../../../../packages/types/src/partsResolution";
import { formatMatchWhyLine } from "@roam/types/partMatchReason";
import type { FindPartsResult, FoundPartRow, PlainSection } from "../partsDatabaseApi";

function readItemFields(item: FoundPartRow & Record<string, unknown>) {
  return {
    derivedId: String((item as { derivedId?: string }).derivedId || (item as { derived_id?: string }).derived_id || ""),
    reasonCode: item.matchReasonCode ?? (item as Record<string, unknown>).match_reason_code as string | null,
    reasonParams: item.matchReasonParams ?? (item as Record<string, unknown>).match_reason_params as Record<string, unknown> | null,
    matchStatus: item.matchStatus ?? (item as Record<string, unknown>).match_status as string | null,
    fitSource: item.fitSource ?? (item as Record<string, unknown>).fit_source as string | null,
    via: item.via ?? (item as Record<string, unknown>).via as string | null,
    position: item.position ?? null,
    side: item.side ?? null,
    wva: item.wva ?? null,
    groupId: String((item as { groupId?: string }).groupId || (item as { group_id?: string }).group_id || ""),
  };
}

export function sectionsFrom(result: FindPartsResult): PlainSection[] {
  if (result.plainSections && result.plainSections.length > 0) return result.plainSections;
  return (result.sections ?? []).map((section) => {
    const tier = PART_MATCH_TIERS.find((row) => row.tier === section.tier);
    const sisters = String((section as { sisterNames?: string }).sisterNames || "");
    return {
      tier: section.tier,
      plainLabel: tier?.plainLabel ?? section.label,
      tag: tier?.tag ?? "",
      plainReason: sisters || tier?.plainReason || "",
      items: (section.items ?? []).map((item) => {
        const part = (item.part ?? {}) as Record<string, unknown>;
        const decision = String(item.catalogDecision ?? part.catalog_decision ?? "");
        const extra = readItemFields(item as FoundPartRow & Record<string, unknown>);
        const reasonCode = extra.reasonCode;
        const reasonParams = extra.reasonParams;
        return {
          partId: String(part.id ?? item.fitmentId ?? ""),
          name: String(part.name ?? "Part"),
          brand: String(part.manufacturer ?? ""),
          number: String(part.oem_part_number ?? ""),
          tier: section.tier,
          reason: formatMatchWhyLine(reasonCode, reasonParams, extra.fitSource),
          status: extra.matchStatus === "needs_checking" || decision !== "confirmed" ? "needs_checking" as const : "verified" as const,
          fitsVariantIds: [],
          matchReasonCode: reasonCode,
          matchReasonParams: reasonParams,
          matchStatus: extra.matchStatus,
          fitSource: extra.fitSource,
          via: extra.via,
          position: extra.position,
          side: extra.side,
          wva: extra.wva,
          derivedId: extra.derivedId,
          groupId: extra.groupId,
        } as FoundPartRow;
      }),
    };
  }).filter((section) => section.items.length > 0);
}
