/**
 * Does a waiting car fit an approved catalog version? Used when one approval would also link the
 * other open requests for the same make + model + year: a car only rides along when none of
 * its known details disagree with the approved version. Unknown details never block (most parked
 * cars have few). A car that disagrees stays waiting for its own approval.
 */

type Row = Record<string, unknown>;

const norm = (v: unknown): string =>
  v === null || v === undefined ? "" : String(v).toLowerCase().replace(/[^a-z0-9]/g, "");

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const first = (...vals: unknown[]): string => {
  for (const v of vals) {
    const s = norm(v);
    if (s) return s;
  }
  return "";
};

/** Gearbox family: research writes "Automatic" where papers say CVT / AT / DCT; only manual vs automatic differs. */
const gearbox = (s: string): string => {
  if (!s) return "";
  if (s === "manual" || s === "mt" || s.startsWith("manual")) return "manual";
  return "automatic";
};

/** Engine sizes within this many cc are the same engine (1496 vs 1497, rounding on papers). */
const CC_TOLERANCE = 60;

/**
 * Returns why the car does not fit `catalog` (e.g. "body type: hatchback vs sedan"), or null when
 * nothing known disagrees. `request` is the car's pending catalog request; `car` its Fleet record.
 */
export function catalogVersionConflict(catalog: Row, request: Row, car: Row | null): string | null {
  const c = car ?? {};
  const textChecks: Array<[string, string, string[]]> = [
    ["trim", first(request.proposed_trim_series, c.vehicle_catalog_trim_hint), [norm(catalog.trim_series), norm(catalog.catalog_trim)]],
    ["body type", first(request.proposed_body_type, c.bodyType), [norm(catalog.body_type)]],
    ["engine code", first(request.proposed_engine_code, c.vehicle_catalog_engine_code_hint), [norm(catalog.engine_code)]],
    [
      "generation",
      first(c.vehicle_catalog_generation_hint, c.vehicle_catalog_chassis_hint),
      [norm(catalog.generation), norm(catalog.generation_code), norm(catalog.chassis_code)],
    ],
    ["fuel", first(c.vehicle_catalog_fuel_type_hint), [norm(catalog.fuel_type)]],
    ["transmission", gearbox(first(c.vehicle_catalog_transmission_hint)), [gearbox(norm(catalog.transmission))]],
    ["drivetrain", first(c.vehicle_catalog_drivetrain_hint), [norm(catalog.drivetrain)]],
  ];
  for (const [label, mine, theirs] of textChecks) {
    const known = theirs.filter(Boolean);
    if (mine && known.length && !known.includes(mine)) return `${label}: ${mine} vs ${known[0]}`;
  }

  const cc = num(c.ccRating);
  const catalogCc = num(catalog.engine_displacement_cc);
  if (cc !== null && catalogCc !== null && Math.abs(cc - catalogCc) > CC_TOLERANCE) {
    return `engine size: ${cc} vs ${catalogCc} cc`;
  }

  const year = num(request.proposed_year) ?? num(c.year);
  const from = num(catalog.production_start_year);
  const to = num(catalog.production_end_year);
  if (year !== null && ((from !== null && year < from) || (to !== null && year > to))) {
    return `year: ${year} outside ${from ?? "?"}-${to ?? "?"}`;
  }
  return null;
}
