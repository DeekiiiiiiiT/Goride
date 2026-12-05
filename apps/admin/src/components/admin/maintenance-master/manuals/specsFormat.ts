/** Plain words for owner's-manual specs (build step 6b). Pure, so it is tested without a screen. */
import {
  bulbPosition,
  bulbPositionName,
  bulbPositionOf,
  placeCondition,
  placeRow,
  placingRemark,
  tickNote,
  tickVersions,
  type BulbPositionGroup,
  type PlaceBook,
  type PlaceCar,
  type Tick,
} from "@roam/vehicle-catalog-core";
import type { ManualPage, SpecRow } from "./manualsApi";

const KEY_LABELS: Record<string, string> = {
  engine_oil_capacity_l: "Engine oil capacity",
  engine_oil_capacity_with_filter_l: "Engine oil capacity with filter",
  engine_oil_grade: "Engine oil grade",
  coolant_capacity_l: "Coolant capacity",
  // BU-ENG-41: the coolant figures a maker prints for one circuit each — the engine's is coolant_capacity_l; these are
  // the power control unit's (hybrid / plug-in), the intercooler's and the fuel-cell stack's own.
  hybrid_coolant_capacity_l: "Power control unit coolant capacity",
  intercooler_coolant_capacity_l: "Intercooler coolant capacity",
  fc_stack_coolant_capacity_l: "FC stack coolant capacity",
  coolant_type: "Coolant",
  transmission_fluid: "Transmission fluid",
  transmission_fluid_capacity_l: "Transmission fluid capacity",
  transfer_oil_grade: "Transfer oil grade",
  transfer_oil_capacity_l: "Transfer oil capacity",
  differential_oil_grade: "Differential oil grade",
  differential_oil_capacity_l: "Differential oil capacity",
  washer_capacity_l: "Washer fluid capacity",
  washer_fluid: "Washer fluid",
  battery_jis: "Battery size",
  battery_type: "Battery type",
  fuel_tank_capacity: "Fuel tank",
  fuel_tank_capacity_l: "Fuel tank",
  fuel_grade: "Fuel",
  front: "Tyres · front",
  rear: "Tyres · rear",
  spare: "Spare tyre",
};

export const SPEC_GROUPS: Array<{ kind: string; title: string; icon: string }> = [
  { kind: "fluid", title: "Fluids", icon: "water_drop" },
  { kind: "fuel", title: "Fuel", icon: "local_gas_station" },
  { kind: "tyre", title: "Tyres", icon: "tire_repair" },
  { kind: "battery", title: "Battery", icon: "battery_charging_full" },
  { kind: "bulb", title: "Bulbs", icon: "lightbulb" },
];

function humanise(key: string): string {
  const s = key.replace(/_l$/, "").replace(/_/g, " ").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "Value";
}

/**
 * G9-6: one draft bulb read against the fixed lamp list. Its `key` is either the words the page printed (rows read
 * before the list) or the position code (rows read since, whose printed words are kept in the value as
 * `printed_name`). `name` is the list's lamp name, and `printed` the words the page printed — never a raw code.
 */
export function bulbPositionLabel(
  key: string,
  value?: Record<string, unknown> | null,
): { name: string; printed: string; group: BulbPositionGroup | null; sort: number } {
  const atKey = String(key ?? "").trim();
  // A code maps onto itself, so the same call reads both spellings of a row.
  const code = bulbPosition(atKey);
  const row = bulbPositionOf(code);
  const name = !atKey ? "" : code ? bulbPositionName(code) : atKey;
  const fromValue = str(value?.printed_name);
  // A row keyed by the code carries none of the page's words itself: they come from the value. A code is never shown
  // as if it were the printed words.
  const printed = fromValue || (bulbPositionOf(atKey) === null ? atKey : "");
  return { name, printed, group: row?.group ?? null, sort: row?.sort ?? 9999 };
}

export function specLabel(row: Pick<SpecRow, "kind" | "key">): string {
  if (row.kind === "bulb") return bulbPositionLabel(row.key).name || "Lamp";
  return KEY_LABELS[row.key] ?? humanise(row.key);
}

function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

/** "2.9 L", "0W-20 (also 5W-30)", "165/65R14 79S · 14×5J · 260 kPa · optional", "H4 · 60/55 W", "LED". */
export function specValueText(row: Pick<SpecRow, "kind" | "value">): string {
  const v = (row.value ?? {}) as Record<string, unknown>;
  if (row.kind === "tyre") {
    const bits = [
      [str(v.size), str(v.load_speed_index)].filter(Boolean).join(" "),
      str(v.wheel_size),
      v.pressure_kpa != null ? `${str(v.pressure_kpa)} kPa` : "",
      v.is_optional === true ? "optional" : "",
    ].filter(Boolean);
    return bits.join(" · ") || "—";
  }
  if (row.kind === "bulb") {
    if (v.is_led === true || str(v.bulb_ref).toUpperCase() === "LED") return "LED";
    const ref = str(v.bulb_ref);
    // BU-ENG-57: a lamp the page prints without a bulb number keeps the wattage it does print ("21 W").
    const watts = str(v.watts ?? v.wattage_w);
    if (!ref || ref === "Unknown") return watts ? `${watts.replace(/\s*W$/i, "")} W` : "Not printed — check the page";
    return watts ? `${ref} · ${watts.replace(/\s*W$/i, "")} W` : ref;
  }
  const main = str(v.value);
  const unit = str(v.unit);
  const also = Array.isArray(v.also) && v.also.length ? ` (also ${(v.also as unknown[]).map(str).join(", ")})` : "";
  const withFilter = v.with_filter != null ? ` · ${str(v.with_filter)} ${unit || "L"} with filter` : "";
  const value = main ? `${main}${unit && !main.endsWith(unit) ? ` ${unit}` : ""}` : "—";
  return `${value}${withFilter}${also}`;
}

/** A catalogue version as the check screen lists it (the server sends these names). */
export type TickVersion = {
  id: string;
  label: string;
  drivetrain?: string | null;
  engine_code?: string | null;
  engine_type?: string | null;
  /** R8-05b: the car's own engine size in cc, so a page that names its engine (仕様：13G) ticks only that size's car. */
  engine_displacement_cc?: number | null;
  /** The catalogue's gearbox as written ("CVT", "6MT/CVT", "eCVT"). */
  transmission?: string | null;
  /** The car's own fuel columns: a CNG / diesel / petrol / hybrid note narrows to them (BU-ENG-21). */
  fuel_type?: string | null;
  fuel_category?: string | null;
  /** The car's proven market, when known. */
  market?: string | null;
  /** The car's powertrain family and its own 型式 code (BU-ENG-41). */
  powertrain?: string | null;
  chassis_code?: string | null;
  platform_id?: string | null;
};

/** The book as the placement rule reads it: its confirmed engine, its market, and what it proves (BU-ENG-41). */
export function placeBookOf(manual: {
  engine_codes?: string[] | null;
  market?: string | null;
  powertrain?: string | null;
  model_codes?: string[] | null;
  platform_id?: string | null;
  extra_platform_ids?: string[] | null;
  /** R8-05b: the engine size each specifications page is for (`{ pdf page → cc }`), from the book's own 仕様 headers. */
  page_engine_cc?: Record<string, number> | null;
}): PlaceBook {
  // The market release (29 Nov): only proven cars of the book's own market are filled.
  return {
    engineCodes: Array.isArray(manual.engine_codes) ? manual.engine_codes : null,
    market: manual.market ?? null,
    marketGate: true,
    powertrain: manual.powertrain ?? null,
    modelCodes: Array.isArray(manual.model_codes) ? manual.model_codes : null,
    pageEngineCc: manual.page_engine_cc && typeof manual.page_engine_cc === "object" ? manual.page_engine_cc : null,
    families: [manual.platform_id ?? "", ...(Array.isArray(manual.extra_platform_ids) ? manual.extra_platform_ids : [])].filter(Boolean),
  };
}

function toPlaceCar(v: TickVersion): PlaceCar {
  return {
    id: v.id,
    label: v.label,
    drivetrain: v.drivetrain ?? null,
    engineCode: v.engine_code ?? null,
    engineType: v.engine_type ?? null,
    engine_displacement_cc: v.engine_displacement_cc ?? null,
    transmission: v.transmission ?? null,
    fuelType: v.fuel_type ?? null,
    fuelCategory: v.fuel_category ?? null,
    market: v.market ?? null,
    powertrain: v.powertrain ?? null,
    modelCode: v.chassis_code ?? null,
    platformId: v.platform_id ?? null,
  };
}

export type ScreenTick = Tick & { why: string | null };

/**
 * Which cars a waiting value goes on — the ONE rule the server also uses (@roam/vehicle-catalog-core, fail-closed).
 * Tyres and bulbs take the book's cars; everything else the page's own remark, after the book's engine.
 */
export function placeSpec(
  row: Pick<SpecRow, "kind" | "key" | "applies_to" | "value" | "evidence_page">,
  versions: TickVersion[],
  book: PlaceBook | null,
  /**
   * The book's other values (BU-ENG-52 / 56): a value with no remark whose key the book prints again under another
   * heading waits instead of taking every car.
   */
  siblings?: Array<Pick<SpecRow, "kind" | "key" | "applies_to" | "value">>,
): ScreenTick {
  const bookRows = siblings?.map((s) => ({ kind: s.kind, key: s.key, appliesTo: s.applies_to ?? null, value: s.value })) ?? null;
  const cars = versions.map(toPlaceCar);
  const t = placeRow(
    // R8-05b: the row's own page, so a 13G page's figure is ticked on the 1.3 car only (tyres and bulbs included).
    { kind: row.kind, key: row.key, appliesTo: row.applies_to ?? null, value: row.value, evidencePage: row.evidence_page ?? null },
    cars,
    book,
    bookRows,
    placeCondition(row.kind, row.key, placingRemark(row.kind, row.key, row.applies_to ?? null, row.value), cars),
  );
  return { ...t, why: tickNote(t, row.applies_to ?? null) };
}

/**
 * The versions the manual's own remark names (kept for older callers): null when the page prints no remark.
 * Same rule as placeSpec, for a remark alone.
 */
export function ticksFromLabel(
  appliesTo: string | null | undefined,
  versions: TickVersion[],
  book: PlaceBook | null = null,
): ScreenTick | null {
  if (!String(appliesTo ?? "").trim() || !versions.length) return null;
  const t = tickVersions(String(appliesTo), versions.map(toPlaceCar), book);
  return { ...t, why: tickNote(t, String(appliesTo)) };
}

export function nowText(row: Pick<SpecRow, "now" | "version_ids">): string {
  const values = [
    ...new Set(row.now.filter((n) => row.version_ids.includes(n.vehicle_catalog_id)).map((n) => n.value.trim()).filter(Boolean)),
  ];
  if (!values.length) return "—";
  return values.join(" / ");
}

/**
 * L1 (CR-03): what a page's entry says in the book's page list. A done page that threw values away says how many
 * ("Read, 3 values had no home in Roam") instead of a plain "done"; a page read before this was counted says "Read".
 */
export function pageReadLine(page: Pick<ManualPage, "status" | "rows_dropped">): string {
  if (page.status !== "done") return "";
  const dropped = page.rows_dropped;
  if (dropped == null || dropped <= 0) return "Read";
  return `Read, ${dropped} value${dropped === 1 ? "" : "s"} had no home in Roam`;
}

/** "520–526, 412–413, 3" → compact ranges from a list of printed page numbers. */
export function pageListText(pages: number[]): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const out: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i <= sorted.length; i += 1) {
    const p = sorted[i];
    if (p === prev + 1) {
      prev = p;
      continue;
    }
    if (start !== undefined) out.push(start === prev ? String(start) : `${start}–${prev}`);
    start = p;
    prev = p;
  }
  return out.join(", ");
}
