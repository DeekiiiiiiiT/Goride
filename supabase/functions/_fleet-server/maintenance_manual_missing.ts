/**
 * Vehicles a manual describes that the catalogue is missing (owner, 28 Nov 2026: "the manual is letting me know my
 * catalogue is missing something").
 *
 * The manual is the law. When one of its values names a version by its own label ("1KR-VET", "4WD") and no car of
 * the book's model built inside the book's dates has it, the catalogue lacks that vehicle; the value is not wrong.
 * This file finds those gaps and builds the new catalogue version from the book, for the owner to add in one click.
 */
import { GEARBOX_NAME, placingRemark, tickVersions, type PlaceBook, type SpecVersion } from "./maintenance_manual_specs_prompt.ts";

export type MissingSpecRow = {
  id: string;
  key: string;
  kind: string;
  applies_to: string | null;
  status: string;
  evidence_page: number | null;
  /** The printed value (a gearbox fluid names its gearbox). */
  value?: unknown;
};

export type MissingVehicle = {
  /** What the book names that no car has: an engine code ("1KR-VET"), a drivetrain ("4WD"), "TURBO" or a gearbox
   * ("MANUAL GEARBOX"). */
  key: string;
  kind: "engine" | "drivetrain" | "turbo" | "gearbox";
  /** The book's values that belong on it (waiting and approved). */
  spec_ids: string[];
  pages: number[];
};

/** Drivetrain words only; everything else the reader resolved by an engine code. */
function kindOf(missing: string): "engine" | "drivetrain" | "turbo" | "gearbox" {
  if (/^TURBO$/i.test(missing)) return "turbo";
  if ((Object.values(GEARBOX_NAME) as string[]).includes(missing.toUpperCase())) return "gearbox";
  return /^(2WD|4WD)$/i.test(missing) ? "drivetrain" : "engine";
}

/** A remark that names a turbo car ("Turbo", "CVT, turbo"), not one that excludes it ("Except turbo"). */
function namesTurbo(appliesTo: string | null): boolean {
  const note = String(appliesTo ?? "").toLowerCase();
  return /\bturbo\b/.test(note) && !/except turbo|non[- ]?turbo|without turbo/.test(note);
}

/** The printed remark of a schedule rule, kept in brackets at the end of its name ("Engine oil (Turbo)"). */
export function ruleRemark(taskName: string | null | undefined): string | null {
  const m = /\(([^)]*)\)\s*$/.exec(String(taskName ?? ""));
  return m ? m[1].trim() : null;
}

/**
 * The vehicles a book describes that are not in the catalogue. `versions` are the cars of the book's own make and
 * model built inside its dates. A value with no remark, a tyre or a bulb never points at a missing vehicle.
 */
export function findMissingVehicles(rows: MissingSpecRow[], versions: SpecVersion[], book?: PlaceBook | null): MissingVehicle[] {
  if (!versions.length) return [];
  const byKey = new Map<string, MissingVehicle>();
  for (const row of rows) {
    if (row.status === "rejected") continue;
    if (row.kind === "tyre" || row.kind === "bulb") continue;
    if (!String(row.applies_to ?? "").trim()) continue;
    const tick = tickVersions(placingRemark(row.kind, row.key, row.applies_to, row.value), versions, book ?? null);
    // "Hybrid" / "Non-hybrid" name a kind of car, not one Roam can build from the book: the owner adds it by hand.
    if (tick.missing && /HYBRID$/.test(tick.missing)) continue;
    // A turbo the book prints figures or a schedule for, with no turbo car inside its dates.
    const turboGap = !tick.missing && namesTurbo(row.applies_to) && !versions.some((v) => /turbo/i.test(String(v.engineType ?? "")));
    if (!tick.missing && !turboGap) continue;
    const key = (tick.missing ?? "TURBO").toUpperCase();
    // A maintenance note lists jobs for every gearbox the maker builds ("transmission oil (manual transmission)"):
    // only an owner's manual figure (a capacity, a grade) proves this model has that gearbox.
    if (row.kind === "rule" && kindOf(key) === "gearbox") continue;
    const cur = byKey.get(key) ?? { key, kind: kindOf(key), spec_ids: [], pages: [] };
    cur.spec_ids.push(row.id);
    if (row.evidence_page != null && !cur.pages.includes(row.evidence_page)) cur.pages.push(row.evidence_page);
    byKey.set(key, cur);
  }
  return [...byKey.values()].map((m) => ({ ...m, pages: m.pages.sort((a, b) => a - b) }));
}

/** Fields that describe the body and are the same for every engine of one generation. */
const SHAPE_FIELDS = [
  "vehicle_class",
  "generation",
  "chassis_code",
  "generation_code",
  "body_type",
  "doors",
  "fuel_category",
  "fuel_type",
  "transmission",
  "seating_capacity",
  // Required by the catalogue (a car is never saved without them): the same for every engine of one generation.
  "fuel",
  "powertrain",
  "powertrain_status",
  "status",
] as const;

/** Fields that describe one engine: taken from any car of the model with that engine code. */
const ENGINE_FIELDS = ["engine_type", "engine_displacement_l", "engine_displacement_cc", "engine_configuration"] as const;

export type CatalogCar = Record<string, unknown> & { id: string; platform_id: string | null };

/**
 * The new catalogue version, built from the book: the body of the closest car inside the book's dates, the engine
 * of a car with that engine code (any year), and the book's own dates. Trim, dimensions and capacities are left
 * empty: the book's values fill what it prints.
 */
export function buildMissingVehicle(args: {
  missing: MissingVehicle;
  make: string;
  model: string;
  run: { year_from: number; month_from: number | null; year_to: number | null; month_to: number | null };
  /** Cars of the book's model inside its dates (the body comes from one of them). */
  inRun: CatalogCar[];
  /** Every car of the book's model (the engine may come from a newer one). */
  allOfModel: CatalogCar[];
  /** For a missing drivetrain: the family of that drivetrain, if the catalogue has one. */
  drivetrainFamily?: string | null;
  /** The engines the owner said the book is for. Null/undefined = not answered; [] = the whole line. */
  bookEngineCodes?: readonly string[] | null;
}): { row: Record<string, unknown>; platform_id: string | null; based_on: string | null; engine_from: string | null } {
  const { missing } = args;
  const compact = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  // The new car is copied from a car the book is for (review 6.7 / 7.2): with every family of the model in scope a
  // C-HR book also sees the hybrids, so "the first car" could be another engine. A missing gearbox or drive is the
  // book's own engine with another gearbox or drive: when the book's engine is not answered and its cars have more
  // than one engine, Roam does not know which car to copy, and builds nothing.
  const engines = args.bookEngineCodes == null ? null : args.bookEngineCodes.map(compact).filter(Boolean);
  const covered = engines && engines.length ? args.inRun.filter((c) => engines.includes(compact(c.engine_code))) : args.inRun;
  const oneEngine = new Set(covered.map((c) => compact(c.engine_code))).size === 1;
  const needsOwnEngine = missing.kind === "gearbox" || missing.kind === "drivetrain";
  const template = needsOwnEngine && args.bookEngineCodes == null && !oneEngine ? null : covered[0] ?? null;
  const row: Record<string, unknown> = {
    make: args.make,
    model: args.model,
    production_start_year: args.run.year_from,
    production_start_month: args.run.month_from,
    production_end_year: args.run.year_to,
    production_end_month: args.run.year_to == null ? null : args.run.month_to,
  };
  for (const f of SHAPE_FIELDS) if (template && template[f] != null) row[f] = template[f];
  let engineFrom: CatalogCar | null = null;
  if (missing.kind === "turbo") {
    // The turbo engine of the model (any year): its code and engine details; the body from the book's own cars.
    engineFrom = args.allOfModel.find((c) => /turbo/i.test(String(c.engine_type ?? ""))) ?? null;
    row.engine_code = engineFrom?.engine_code ?? null;
    for (const f of ENGINE_FIELDS) row[f] = engineFrom ? engineFrom[f] ?? null : f === "engine_type" ? "Turbo" : null;
    if (template?.drivetrain != null) row.drivetrain = template.drivetrain;
  } else if (missing.kind === "engine") {
    row.engine_code = missing.key;
    engineFrom = args.allOfModel.find((c) => compact(c.engine_code) === compact(missing.key)) ?? null;
    for (const f of ENGINE_FIELDS) row[f] = engineFrom ? engineFrom[f] ?? null : null;
    if (template?.drivetrain != null) row.drivetrain = template.drivetrain;
  } else if (missing.kind === "gearbox") {
    // The same car with the gearbox the book prints: its engine and drive from the book's own car.
    row.transmission = missing.key === "CVT" ? "CVT" : missing.key === "MANUAL GEARBOX" ? "MT" : "AT";
    for (const f of ["engine_code", "drivetrain", ...ENGINE_FIELDS]) if (template && template[f] != null) row[f] = template[f];
  } else {
    row.drivetrain = missing.key;
    for (const f of ["engine_code", ...ENGINE_FIELDS]) if (template && template[f] != null) row[f] = template[f];
  }
  const platform = missing.kind === "drivetrain" && args.drivetrainFamily ? args.drivetrainFamily : template?.platform_id ?? null;
  return {
    row,
    platform_id: platform,
    based_on: template ? String(template.id) : null,
    engine_from: engineFrom ? String(engineFrom.id) : null,
  };
}
