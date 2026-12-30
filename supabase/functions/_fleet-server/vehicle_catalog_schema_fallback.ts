/**
 * Support both DB schemas: legacy `year` only, or migrated `production_*` + `chassis_code`.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

/** True when DB still requires legacy `year NOT NULL` but payload only has `production_start_year`. */
export function isLegacyVehicleCatalogYearNotNullError(err: { message?: string; code?: string } | null): boolean {
  if (!err) return false;
  const msg = String(err.message ?? "");
  const code = String(err.code ?? "");
  if (code === "23502" && (msg.includes('"year"') || msg.includes("'year'"))) return true;
  if (msg.includes("null value in column") && (msg.includes('"year"') || msg.includes("'year'"))) return true;
  return false;
}

/**
 * PostgREST: column missing from **schema cache** (not necessarily missing from Postgres).
 * Never strip INSERT payload keys for these errors — that produces rows with NULL in columns that exist.
 */
export function isPostgrestVehicleCatalogSchemaCacheError(err: { message?: string; code?: string } | null): boolean {
  if (!err) return false;
  const raw = String(err.message ?? "");
  const lower = raw.toLowerCase();
  const code = String(err.code ?? "");
  if (code === "PGRST204" || code === "PGRST205") return true;
  if (code.startsWith("PGRST") && lower.includes("schema cache") && lower.includes("could not find")) return true;
  return false;
}

/** Only strip optional columns on insert retry for real missing-column errors — not stale PostgREST cache. */
export function shouldStripVehicleCatalogInsertPayloadOnRetry(err: { message?: string; code?: string } | null): boolean {
  return isVehicleCatalogSchemaMismatchError(err) && !isPostgrestVehicleCatalogSchemaCacheError(err);
}

/**
 * True when the failure is almost certainly "this column/table is not on the exposed schema"
 * (safe to retry with fewer columns or legacy mapping).
 *
 * Important: do NOT match generic messages that merely name a column (e.g. check-constraint text),
 * or inserts will incorrectly use `stripVehicleCatalogOptionalMigrationColumns` and silently drop data.
 */
export function isVehicleCatalogSchemaMismatchError(err: { message?: string; code?: string } | null): boolean {
  if (!err) return false;
  const raw = String(err.message ?? "");
  const lower = raw.toLowerCase();
  const code = String(err.code ?? "");

  if (isLegacyVehicleCatalogYearNotNullError(err)) return true;

  // PostgreSQL: undefined_column
  if (code === "42703") return true;

  // PostgREST: missing column / stale schema cache (codes vary by version)
  if (code === "PGRST204" || code === "PGRST205") return true;
  if (code.startsWith("PGRST") && (lower.includes("schema cache") || lower.includes("could not find"))) return true;

  if (lower.includes("schema cache")) return true;
  if (lower.includes("could not find") && lower.includes("column")) return true;
  if (lower.includes("undefined column")) return true;
  if (lower.includes("column") && lower.includes("does not exist")) return true;

  return false;
}

/**
 * Best-effort parse of a missing column name from Postgres / PostgREST errors (42703, schema cache).
 * Used to retry inserts/updates after dropping only the offending key instead of stripping whole groups.
 */
export function parseMissingColumnFromVehicleCatalogDbError(
  err: { message?: string; details?: string } | null,
): string | null {
  if (!err) return null;
  const msg = String(err.message ?? "");
  const det = String(err.details ?? "");
  const blob = `${msg}\n${det}`;

  let m = msg.match(/column\s+"([^"]+)"\s+of\s+relation/i);
  if (m) return m[1];

  m = msg.match(/Could not find the '([^']+)' column/i);
  if (m) return m[1];

  m = blob.match(/column\s+"([^"]+)"\s+does not exist/i);
  if (m) return m[1];

  return null;
}

/** Columns from specs-enhancement migration; strip when DB is behind migrations but core catalog exists. */
const VEHICLE_CATALOG_SPEC_PACK_KEYS = [
  "front_brake_type",
  "rear_brake_type",
  "brake_size_mm",
  "tire_size",
  "bolt_pattern",
  "wheel_offset_mm",
  "abs_channels",
  "handbrake_type",
  "engine_oil_capacity_l",
  "coolant_capacity_l",
] as const;

export function stripVehicleCatalogSpecPackColumns(row: Record<string, unknown>): Record<string, unknown> {
  const out = { ...row };
  for (const k of VEHICLE_CATALOG_SPEC_PACK_KEYS) {
    delete out[k];
  }
  return out;
}

/** Fuel economy columns (`20260501120000_*`); strip when DB is behind migration. */
const VEHICLE_CATALOG_FUEL_ECONOMY_KEYS = ["fuel_economy_km_per_l", "estimated_km_per_refuel"] as const;

export function stripVehicleCatalogFuelEconomyColumns(row: Record<string, unknown>): Record<string, unknown> {
  const out = { ...row };
  for (const k of VEHICLE_CATALOG_FUEL_ECONOMY_KEYS) {
    delete out[k];
  }
  return out;
}

/** CSV-alignment migration (`20260427120000_*`); strip when PostgREST schema cache / DB is behind. */
const VEHICLE_CATALOG_CSV_ALIGNMENT_KEYS = [
  "full_model_code",
  "catalog_trim",
  "emissions_prefix",
  "trim_suffix_code",
  "fuel_category",
  "fuel_grade",
] as const;

/** Fold catalog trim into `trim_series` before dropping `catalog_trim` (CSV parity on narrow schemas). */
export function mergeCatalogTrimIntoTrimSeriesInPlace(row: Record<string, unknown>): void {
  const ct = typeof row.catalog_trim === "string" ? row.catalog_trim.trim() : "";
  const ts = row.trim_series != null && row.trim_series !== "" ? String(row.trim_series).trim() : "";
  if (ct) {
    if (!ts) row.trim_series = ct;
    else if (ts !== ct) row.trim_series = `${ts} · ${ct}`;
  }
}

/**
 * Removes PIM-only columns not present on older `vehicle_catalog` rows.
 * Preserves CSV "Trim" / full model hints on legacy columns where possible.
 */
export function stripVehicleCatalogCsvAlignmentColumns(row: Record<string, unknown>): Record<string, unknown> {
  const out = { ...row };
  mergeCatalogTrimIntoTrimSeriesInPlace(out);
  for (const k of VEHICLE_CATALOG_CSV_ALIGNMENT_KEYS) {
    delete out[k];
  }
  return out;
}

/** Motorcycle class migration (`20260914010000_*`); strip when DB is behind. */
const VEHICLE_CATALOG_MOTORCYCLE_KEYS = [
  "vehicle_class",
  "final_drive",
  "cooling_type",
  "starter_type",
  "seat_height_mm",
  "front_tire_size",
  "rear_tire_size",
  "front_suspension",
  "rear_suspension",
  "gear_count",
  "dry_weight_kg",
  "wheel_size_front",
  "wheel_size_rear",
] as const;

export function stripVehicleCatalogMotorcycleColumns(row: Record<string, unknown>): Record<string, unknown> {
  const out = { ...row };
  for (const k of VEHICLE_CATALOG_MOTORCYCLE_KEYS) {
    delete out[k];
  }
  return out;
}

/** Spec-pack + CSV-alignment columns removed (insert/update fallback for aged schemas). */
export function stripVehicleCatalogOptionalMigrationColumns(row: Record<string, unknown>): Record<string, unknown> {
  return stripVehicleCatalogMotorcycleColumns(
    stripVehicleCatalogSpecPackColumns(
      stripVehicleCatalogCsvAlignmentColumns(stripVehicleCatalogFuelEconomyColumns(row)),
    ),
  );
}

/** Ensure API responses match VehicleCatalogRecord after migration or on legacy rows. */
export function catalogRowForApi(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  if ((out.engine_type === null || out.engine_type === "") && out.engine_induction != null && out.engine_induction !== "") {
    out.engine_type = out.engine_induction;
  }
  delete out.engine_induction;

  if (out.production_start_year != null && out.production_start_year !== "") {
    return out;
  }
  const y = out.year;
  if (y == null || y === "") return out;
  const yn = Number(y);
  if (!Number.isFinite(yn)) return out;
  return {
    ...out,
    production_start_year: yn,
    production_end_year: out.production_end_year ?? yn,
    chassis_code: out.chassis_code ?? out.generation_code ?? null,
  };
}

/**
 * Explicit column list for PostgREST (avoids empty fields in `.select()` / `*` when the schema
 * cache lags or the return projection omits newly added columns that still exist in Postgres).
 */
export const VEHICLE_CATALOG_SUPABASE_SELECT =
  "id,created_at,updated_at,created_by,updated_by,import_batch_id,source,make,model,vehicle_class,production_start_year,production_end_year,production_start_month,production_end_month,trim_series,generation,full_model_code,catalog_trim,emissions_prefix,trim_suffix_code,chassis_code,generation_code,model_code,engine_code,engine_type,body_type,doors,length_mm,width_mm,height_mm,wheelbase_mm,ground_clearance_mm,engine_displacement_l,engine_displacement_cc,engine_configuration,fuel_category,fuel_type,fuel_grade,transmission,drivetrain,horsepower,torque,torque_unit,fuel_tank_capacity,fuel_tank_unit,fuel_economy_km_per_l,estimated_km_per_refuel,seating_capacity,curb_weight_kg,gross_vehicle_weight_kg,max_payload_kg,max_towing_kg,front_brake_type,rear_brake_type,brake_size_mm,tire_size,bolt_pattern,abs_channels,handbrake_type,wheel_offset_mm,engine_oil_capacity_l,coolant_capacity_l,final_drive,cooling_type,starter_type,seat_height_mm,front_tire_size,rear_tire_size,front_suspension,rear_suspension,gear_count,dry_weight_kg,wheel_size_front,wheel_size_rear";

const LIST_PAGE = 500;
const LIST_MAX_OFFSET = 50000;

export async function listVehicleCatalogWithFallback(
  supabase: SupabaseClient,
): Promise<{ items: Record<string, unknown>[]; total: number }> {
  const modernItems: Record<string, unknown>[] = [];
  let from = 0;
  let modernOk = true;
  for (;;) {
    const modern = await supabase
      .from("vehicle_catalog_live")
      .select("*")
      .order("make", { ascending: true })
      .order("model", { ascending: true })
      .order("production_start_year", { ascending: false })
      .order("production_start_month", { ascending: false })
      .range(from, from + LIST_PAGE - 1);
    if (modern.error) {
      if (!isVehicleCatalogSchemaMismatchError(modern.error)) throw modern.error;
      modernOk = false;
      break;
    }
    const page = (modern.data || []).map((r: Record<string, unknown>) => catalogRowForApi(r));
    modernItems.push(...page);
    if (page.length < LIST_PAGE) break;
    from += LIST_PAGE;
    if (from > LIST_MAX_OFFSET) break;
  }
  if (modernOk) {
    return { items: modernItems, total: modernItems.length };
  }

  const legItems: Record<string, unknown>[] = [];
  from = 0;
  for (;;) {
    const leg = await supabase
      .from("vehicle_catalog_live")
      .select("*")
      .order("make", { ascending: true })
      .order("model", { ascending: true })
      .order("year", { ascending: false })
      .range(from, from + LIST_PAGE - 1);
    if (leg.error) throw leg.error;
    const page = (leg.data || []).map((r: Record<string, unknown>) => catalogRowForApi(r));
    legItems.push(...page);
    if (page.length < LIST_PAGE) break;
    from += LIST_PAGE;
    if (from > LIST_MAX_OFFSET) break;
  }
  return { items: legItems, total: legItems.length };
}

/** Maintenance-master pickers: labels only — avoids multi-megabyte Sentry HTTP warnings. */
// Plain-words version labels in Dominion pickers (trim, 2WD/4WD, engine size, gearbox, body) — research Test on a car.
// One string literal: supabase-js parses it for types.
const PICKER_SELECT =
  "id,make,model,chassis_code,production_start_year,production_end_year,production_start_month,production_end_month,trim_series,status,catalog_trim,drivetrain,engine_displacement_l,engine_type,transmission,body_type";

export async function listVehicleCatalogPickerWithFallback(
  supabase: SupabaseClient,
): Promise<{ items: Record<string, unknown>[]; total: number }> {
  const modernItems: Record<string, unknown>[] = [];
  let from = 0;
  let modernOk = true;
  for (;;) {
    const modern = await supabase
      .from("vehicle_catalog_live")
      .select(PICKER_SELECT)
      .order("make", { ascending: true })
      .order("model", { ascending: true })
      .order("production_start_year", { ascending: false })
      .range(from, from + LIST_PAGE - 1);
    if (modern.error) {
      if (!isVehicleCatalogSchemaMismatchError(modern.error)) throw modern.error;
      modernOk = false;
      break;
    }
    const page = (modern.data || []).map((r: Record<string, unknown>) => catalogRowForApi(r));
    modernItems.push(...page);
    if (page.length < LIST_PAGE) break;
    from += LIST_PAGE;
    if (from > LIST_MAX_OFFSET) break;
  }
  if (modernOk) {
    return { items: modernItems, total: modernItems.length };
  }

  const legItems: Record<string, unknown>[] = [];
  from = 0;
  for (;;) {
    const leg = await supabase
      .from("vehicle_catalog_live")
      .select("id,make,model,year,generation_code,trim_series,status")
      .order("make", { ascending: true })
      .order("model", { ascending: true })
      .order("year", { ascending: false })
      .range(from, from + LIST_PAGE - 1);
    if (leg.error) throw leg.error;
    const page = (leg.data || []).map((r: Record<string, unknown>) => catalogRowForApi(r));
    legItems.push(...page);
    if (page.length < LIST_PAGE) break;
    from += LIST_PAGE;
    if (from > LIST_MAX_OFFSET) break;
  }
  return { items: legItems, total: legItems.length };
}

/** Insert payload built for modern schema → legacy table (single `year`, `generation_code` for chassis). */
export function insertRowForLegacyDb(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  const ps = out.production_start_year;
  delete out.production_start_year;
  delete out.production_end_year;
  delete out.production_start_month;
  delete out.production_end_month;
  if (ps != null && ps !== "") out.year = ps;
  const ch = out.chassis_code;
  if (ch != null && ch !== "") {
    if (!out.generation_code || out.generation_code === "") out.generation_code = ch;
  }
  delete out.chassis_code;
  delete out.engine_type;
  delete out.engine_code;
  delete out.engine_induction;
  return out;
}

/** PATCH payload: only map keys that are present. */
export function patchRowForLegacyDb(row: Record<string, unknown>): Record<string, unknown> {
  const out = { ...row };
  if ("production_start_year" in out && out.production_start_year !== undefined) {
    out.year = out.production_start_year;
    delete out.production_start_year;
  }
  if ("production_end_year" in out) {
    delete out.production_end_year;
  }
  if ("production_start_month" in out) {
    delete out.production_start_month;
  }
  if ("production_end_month" in out) {
    delete out.production_end_month;
  }
  if ("chassis_code" in out) {
    const ch = out.chassis_code;
    if (ch != null && ch !== "" && (out.generation_code === undefined || out.generation_code === "")) {
      out.generation_code = ch;
    }
    delete out.chassis_code;
  }
  if ("engine_type" in out) {
    delete out.engine_type;
  }
  if ("engine_code" in out) {
    delete out.engine_code;
  }
  if ("engine_induction" in out) {
    delete out.engine_induction;
  }
  return out;
}
