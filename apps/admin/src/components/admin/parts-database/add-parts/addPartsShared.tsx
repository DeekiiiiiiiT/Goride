import { MaterialIcon } from "../import/MaterialIcon";
import { catalystPositionsFor, isOxygenSensorJob } from "@roam/types/partPositions";
import type { SelfServePreview } from "./addPartsApi";
import type { AddPartsDraft, CatalogPartRow, FitMode, PartTypeRow, SourceType } from "./addPartsTypes";

/** Maps DB icon_key values to valid Material Symbols names (audit V1). */
const PART_TYPE_ICON_MAP: Record<string, string> = {
  wrench: "build",
  oil: "filter_alt",
  droplet: "water_drop",
  brakes: "radio_button_checked",
  disc_full: "radio_button_checked",
  suspension: "settings_b_roll",
  spark: "offline_bolt",
  gears: "settings",
  wind: "air",
  tires: "tire_repair",
  belt: "sync",
  wipers: "straighten",
  straighten: "straighten",
  filter_alt: "filter_alt",
  lightbulb: "lightbulb",
  bolt: "offline_bolt",
  inventory_2: "inventory_2",
  battery: "battery_charging_full",
};

export function partTypeIconMaterialName(iconKey: string | null | undefined): string {
  if (!iconKey) return "inventory_2";
  const key = iconKey.trim().toLowerCase();
  if (PART_TYPE_ICON_MAP[key]) return PART_TYPE_ICON_MAP[key];
  if (/^[a-z0-9_]+$/.test(key) && key.length > 2) return key;
  return "inventory_2";
}

export function PartTypeIcon({ iconKey, className, filled }: { iconKey: string | null | undefined; className?: string; filled?: boolean }) {
  return <MaterialIcon name={partTypeIconMaterialName(iconKey)} className={className} filled={filled} />;
}

export type PartTypeAreaGroup = {
  areaIds: string[];
  label: string;
  num: number;
  sectionIcon: string;
};

/** Stitch AP2 area order and labels (maps to maintenance_service_categories parent area ids). */
export const PART_TYPE_AREA_ORDER: PartTypeAreaGroup[] = [
  { areaIds: ["b1000000-0000-4000-8000-000000000004"], label: "Brakes", num: 1, sectionIcon: "trip_origin" },
  { areaIds: ["b1000000-0000-4000-8000-000000000001"], label: "Engine", num: 2, sectionIcon: "engineering" },
  {
    areaIds: ["b1000000-0000-4000-8000-000000000002", "b1000000-0000-4000-8000-00000000000a"],
    label: "Filters & HVAC",
    num: 3,
    sectionIcon: "air",
  },
  {
    areaIds: ["b1000000-0000-4000-8000-000000000005", "b1000000-0000-4000-8000-000000000009"],
    label: "Fluids & transmission",
    num: 4,
    sectionIcon: "water_drop",
  },
  { areaIds: ["b1000000-0000-4000-8000-000000000006"], label: "Belts & hoses", num: 5, sectionIcon: "sync" },
  { areaIds: ["b1000000-0000-4000-8000-00000000000b"], label: "Battery & electrical", num: 6, sectionIcon: "bolt" },
  { areaIds: ["b1000000-0000-4000-8000-000000000007"], label: "Lighting & visibility", num: 7, sectionIcon: "lightbulb" },
  { areaIds: ["b1000000-0000-4000-8000-000000000008"], label: "Suspension & steering", num: 8, sectionIcon: "settings_b_roll" },
  { areaIds: ["b1000000-0000-4000-8000-000000000003"], label: "Tires & wheels", num: 9, sectionIcon: "tire_repair" },
];

export function groupPartTypesByArea(types: PartTypeRow[]): Array<{ area: PartTypeAreaGroup | null; types: PartTypeRow[] }> {
  const byArea = new Map<string, PartTypeRow[]>();
  const other: PartTypeRow[] = [];
  for (const t of types) {
    if (t.areaId && byArea.has(t.areaId)) byArea.get(t.areaId)!.push(t);
    else if (t.areaId) byArea.set(t.areaId, [t]);
    else other.push(t);
  }
  const groups: Array<{ area: PartTypeAreaGroup | null; types: PartTypeRow[] }> = [];
  for (const area of PART_TYPE_AREA_ORDER) {
    const list: PartTypeRow[] = [];
    for (const id of area.areaIds) {
      const chunk = byArea.get(id);
      if (chunk?.length) list.push(...chunk);
    }
    if (list.length) groups.push({ area, types: list });
  }
  if (other.length) groups.push({ area: null, types: other });
  return groups;
}

export function fitModeLabel(mode: string | undefined): string {
  if (mode === "engine") return "By engine";
  if (mode === "spec") return "By size or spec";
  return "Specific cars";
}

export function positionSchemeLabel(scheme: string | undefined | null): string {
  if (!scheme || scheme === "none") return "No position";
  if (scheme === "axle" || scheme === "axle_inner_outer") return "Front · Rear";
  if (scheme === "four_corners" || scheme === "axle_left_right") return "Four corners";
  if (scheme === "axle_numbered") return "Front · Rear · No.1–3";
  if (scheme === "driver_passenger_rear") return "Driver · Passenger · Rear";
  if (scheme === "low_high_beam") return "Low · High beam";
  if (scheme === "front_rear_side") return "Front · Rear · Side";
  if (scheme === "before_after_catalyst") return "Front · Rear";
  return scheme.replace(/_/g, " ");
}

/** Single reach number for AP8 badge, plain-words sentence, and save footer. */
export function defaultListingTrust(
  preview: SelfServePreview | null | undefined,
  vehicleId: string,
): "confirmed" | "needs_checking" | undefined {
  const row = preview?.listingTrustPreview?.find((x) => x.catalogId === vehicleId);
  if (row?.trust === "confirmed") return "confirmed";
  if (row?.trust === "needs_checking") return "needs_checking";
  return undefined;
}

/** Apply server trust defaults only for listings the owner has not set manually. */
export function applyPreviewListingTrust(
  listings: AddPartsDraft["listings"],
  preview: SelfServePreview | null | undefined,
): AddPartsDraft["listings"] {
  if (!preview?.listingTrustPreview?.length) return listings;
  return listings.map((l) => {
    if (l.listingTrustManual) return l;
    const auto = defaultListingTrust(preview, l.vehicleId);
    if (auto === undefined) return l;
    if (l.listingTrust === undefined || l.listingTrust === null) {
      return { ...l, listingTrust: auto };
    }
    return l;
  });
}

export function patchSpecificListing(
  draft: AddPartsDraft,
  vehicleId: string,
  patch: Partial<AddPartsDraft["listings"][number]>,
): AddPartsDraft {
  return {
    ...draft,
    listings: draft.listings.map((l) => (l.vehicleId === vehicleId ? { ...l, ...patch } : l)),
  };
}

function positionAdjectiveForReview(draft: AddPartsDraft, structuredPositionLabel?: string | null): string | null {
  const pos = draft.position || draft.listings[0]?.position;
  const scheme = draft.partType?.positionScheme;
  if (structuredPositionLabel) {
    const lower = structuredPositionLabel.toLowerCase();
    if (lower.startsWith("front")) return "front";
    if (lower.startsWith("rear")) return "rear";
  }
  if (pos === "front" && (scheme === "axle" || scheme === "axle_inner_outer")) return "front";
  if (pos === "rear" && (scheme === "axle" || scheme === "axle_inner_outer")) return "rear";
  if (pos === "before_cat") return "before-cat";
  if (pos === "after_cat") return "after-cat";
  if (pos && !pos.includes("_")) return pos;
  return pos ? pos.replace(/_/g, " ") : null;
}

export function defaultPartNamePreview(
  plainName: string,
  scheme: string,
  position?: string,
  side?: string,
  catalogueNumber?: number,
): string {
  const pos = (position ?? "").toLowerCase();
  const parts: string[] = [];
  if (pos === "front" || pos === "before_cat") parts.push("Front");
  else if (pos === "rear" || pos === "after_cat") parts.push("Rear");
  parts.push(plainName.toLowerCase());
  if (scheme === "axle_numbered" && catalogueNumber != null) {
    parts.push(`No.${catalogueNumber}`);
  } else if ((scheme === "four_corners" || scheme === "axle_left_right") && side) {
    if (side !== "both") parts.push(side === "left" ? "left" : "right");
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

export function trustLabelFromSource(sourceType: string) {
  if (sourceType === "car_maker_catalogue") return "Verified · car maker's catalogue";
  if (sourceType === "part_maker_catalogue") return "Verified · part maker's catalogue";
  return "Needs checking · other source";
}

export function plainWordsSentence(draft: {
  brand: string;
  partNumber: string;
  partTypeName?: string;
  fitMode: FitMode;
  previewReach?: number;
  sourceType: string;
}) {
  const trust = trustLabelFromSource(draft.sourceType);
  const reach = draft.previewReach != null ? ` · about ${draft.previewReach} car version(s)` : "";
  return `${draft.brand} ${draft.partNumber} (${draft.partTypeName ?? "part"}) · ${draft.fitMode}${reach} · ${trust}`;
}

/* ---------------------------------------------------------------------------------------------------------
 * Catalogue-page helpers (redesign plan §4, §5, F-06, F-07, F-10, F-12).
 * One place decides the words for a place, the name a row will save as, and what still stops a row.
 * ------------------------------------------------------------------------------------------------------ */

/** Plain words for a place. Never a raw code: `before_cat` reads "Front (before converter)". */
export function plainPlaceLabel(
  position?: string | null,
  side?: string | null,
  catalogueNumber?: number | null,
): string {
  const p = String(position ?? "").trim().toLowerCase();
  const base =
    p === "before_cat" ? "Front (before converter)"
      : p === "after_cat" ? "Rear (after converter)"
        : p === "front" ? "Front"
          : p === "rear" ? "Rear"
            : p === "driver" ? "Driver"
              : p === "passenger" ? "Passenger"
                : p === "low" ? "Low beam"
                  : p === "high" ? "High beam"
                    : p === "side" ? "Side"
                      : "";
  if (!base) return "";
  const bits = [base];
  const s = String(side ?? "").trim().toLowerCase();
  if ((p === "front" || p === "rear") && (s === "left" || s === "right")) bits.push(s);
  if (catalogueNumber != null) bits.push(`No.${catalogueNumber}`);
  return bits.join(" ");
}

/** The catalogue's own names for front/rear, shown under the place buttons (oxygen sensor only). */
export function cataloguePlaceHint(type?: PartTypeRow | null): string | null {
  if (!type || type.positionScheme !== "before_after_catalyst") return null;
  if (!isOxygenSensorJob({ opCode: type.opCode })) return null;
  const [front, rear] = catalystPositionsFor({ opCode: type.opCode });
  const strip = (label: string) =>
    label.replace(/^Front\s*\(/, "").replace(/^Rear\s*\(/, "").replace(/\)\s*$/, "").trim();
  return `The catalogue calls these '${strip(front.label)}' (front) and '${strip(rear.label)}' (rear).`;
}

/** The name the save will write: the place first, then the type (same rule as the database). */
export function savedPartName(type: PartTypeRow | null | undefined, row: CatalogPartRow): string {
  if (!type) return "";
  return defaultPartNamePreview(type.name, type.positionScheme, row.position, row.side, row.catalogueNumber);
}

export function normalizedPartNumber(number: string): string {
  return number.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** What still stops this row from moving on, in plain words. Null when the row is ready. */
export function catalogueRowBlocker(row: CatalogPartRow, types: PartTypeRow[]): string | null {
  const type = row.partType ?? types.find((t) => t.id === row.partTypeId) ?? null;
  if (!type) return "needs a type";
  if (row.partNumber.trim().length < 4) return "needs a part number";
  const scheme = type.positionScheme;
  if (scheme !== "none" && !row.position) return "needs a place";
  if ((scheme === "four_corners" || scheme === "axle_left_right") && !row.side) return "needs a place";
  return null;
}

/** "Part 2 has the same number as part 1 (89467-B1040). Change one, or remove it." */
export function duplicatePartNumberMessage(rows: CatalogPartRow[]): string | null {
  const seen: string[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const key = normalizedPartNumber(rows[i].partNumber);
    if (!key) continue;
    const first = seen.indexOf(key);
    if (first >= 0) {
      return `Part ${i + 1} has the same number as part ${first + 1} (${rows[i].partNumber.trim()}). Change one, or remove it.`;
    }
    seen.push(key);
  }
  return null;
}
