import type { CatalogRevisionRow } from "../vehiclesCatalogApi";

/** Plain words for the car's own columns (Changes tab: never raw column names). */
const FIELD_WORDS: Record<string, string> = {
  vehicle_class: "Vehicle type",
  make: "Maker",
  model: "Model",
  production_start_year: "First year built",
  production_end_year: "Last year built",
  production_start_month: "First month built",
  production_end_month: "Last month built",
  trim_series: "Series",
  generation: "Generation",
  full_model_code: "Model code",
  catalog_trim: "Trim",
  emissions_prefix: "Emissions code",
  trim_suffix_code: "Trim code",
  chassis_code: "Frame code",
  engine_code: "Engine code",
  engine_type: "Engine type",
  body_type: "Body",
  doors: "Doors",
  length_mm: "Length",
  width_mm: "Width",
  height_mm: "Height",
  wheelbase_mm: "Wheelbase",
  ground_clearance_mm: "Ground clearance",
  engine_displacement_l: "Engine size (L)",
  engine_displacement_cc: "Engine size (cc)",
  engine_configuration: "Engine layout",
  fuel_category: "Fuel",
  fuel_type: "Fuel type",
  fuel_grade: "Fuel grade",
  transmission: "Gearbox",
  drivetrain: "Drive",
  horsepower: "Power",
  torque: "Torque",
  torque_unit: "Torque unit",
  fuel_tank_capacity: "Fuel tank",
  fuel_tank_unit: "Fuel tank unit",
  fuel_economy_km_per_l: "Fuel economy",
  estimated_km_per_refuel: "Distance on a full tank",
  seating_capacity: "Seats",
  curb_weight_kg: "Empty weight",
  gross_vehicle_weight_kg: "Full weight",
  max_payload_kg: "Most it carries",
  max_towing_kg: "Most it tows",
  front_brake_type: "Front brakes",
  rear_brake_type: "Rear brakes",
  brake_size_mm: "Brake size",
  tire_size: "Tyre size",
  bolt_pattern: "Bolt pattern",
  abs_channels: "ABS channels",
  handbrake_type: "Handbrake",
  wheel_offset_mm: "Wheel offset",
  engine_oil_capacity_l: "Engine oil amount",
  coolant_capacity_l: "Coolant amount",
  final_drive: "Final drive",
  cooling_type: "Cooling",
  starter_type: "Starter",
  seat_height_mm: "Seat height",
  front_tire_size: "Front tyre size",
  rear_tire_size: "Rear tyre size",
  front_suspension: "Front suspension",
  rear_suspension: "Rear suspension",
  gear_count: "Gears",
  dry_weight_kg: "Dry weight",
  wheel_size_front: "Front wheel size",
  wheel_size_rear: "Rear wheel size",
  powertrain: "What powers it",
  fuel: "Fuel",
  powertrain_status: "Powertrain check",
  powertrain_note: "Powertrain note",
  status: "Status",
  series: "Series",
};

/** Bookkeeping columns that change on every save: never shown as a change. */
const HIDDEN = new Set([
  "id",
  "created_at",
  "updated_at",
  "created_by",
  "updated_by",
  "powertrain_last_confirmed_by",
  "powertrain_last_confirmed_at",
  "platform_id",
  "engine_family_id",
  "search_text",
]);

/** A column name in plain words: known ones from the list, else "some_field_name" → "Some field name". */
export function revisionFieldLabel(key: string): string {
  if (FIELD_WORDS[key]) return FIELD_WORDS[key];
  const t = key.replace(/_/g, " ").replace(/\s+/g, " ").trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : "A fact";
}

function isEmpty(v: unknown): boolean {
  return v == null || v === "";
}

export function revisionPlainSentence(rev: CatalogRevisionRow): string {
  const actor = rev.actor?.trim() || "Someone";
  const oldR = rev.oldRow ?? {};
  const newR = rev.newRow ?? {};
  const hadOld = Object.keys(oldR).length > 0;
  const hasNew = Object.keys(newR).length > 0;
  if (!hadOld && hasNew) return `${actor} added this car`;
  if (hadOld && !hasNew) return `${actor} removed this car`;
  const keys = new Set([...Object.keys(oldR), ...Object.keys(newR)]);
  const changed = [...keys].filter((k) => !HIDDEN.has(k) && JSON.stringify(oldR[k]) !== JSON.stringify(newR[k]));
  if (changed.length === 0) return `${actor} recorded a change`;
  if (changed.length > 1) return `${actor} updated ${changed.length} facts`;
  const key = changed[0]!;
  const label = revisionFieldLabel(key);
  const before = oldR[key];
  const after = newR[key];
  // Objects and lists are never shown raw: just say it changed.
  if ((before != null && typeof before === "object") || (after != null && typeof after === "object")) return `${actor} changed ${label}`;
  if (isEmpty(before) && !isEmpty(after)) return `${actor} added ${label}: ${String(after)}`;
  if (!isEmpty(before) && isEmpty(after)) return `${actor} removed ${label}`;
  return `${actor} changed ${label}: ${String(before)} → ${String(after)}`;
}

export function revisionCanUndo(_rev: CatalogRevisionRow): boolean {
  return false;
}
