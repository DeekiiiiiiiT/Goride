/**
 * Vehicles a manual describes that the catalogue is missing (owner, 28 Nov 2026: "the manual is letting me know my
 * catalogue is missing something").
 *
 * The manual is the law. When one of its values names a version by its own label ("1KR-VET", "4WD") and no car of
 * the book's model built inside the book's dates has it, the catalogue lacks that vehicle; the value is not wrong.
 * This file finds those gaps and builds the new catalogue version from the book, for the owner to add in one click.
 */
import {
  canonicalFuelWords,
  flatWords,
  gearboxOf,
  GEARBOX_NAME,
  placingRemark,
  printedEngineCodes,
  tickVersions,
  type PlaceBook,
} from "./manual_placement.ts";
import type { SpecVersion } from "./maintenance_manual_specs_prompt.ts";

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
  /** What the book names that no car has: an engine code ("1KR-VET"), a drivetrain ("4WD"), "TURBO", a gearbox
   * ("MANUAL GEARBOX"), or (Step 5a) a printed 型式 code of its own ("XZU605"). */
  key: string;
  kind: "engine" | "drivetrain" | "turbo" | "gearbox" | "code";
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

/** The printed remark of a schedule rule, kept in brackets at the end of its name ("Engine oil (Turbo)"). */
export function ruleRemark(taskName: string | null | undefined): string | null {
  const m = /\(([^)]*)\)\s*$/.exec(String(taskName ?? ""));
  return m ? m[1].trim() : null;
}

/** A remark that names a turbo car ("Turbo", "CVT, turbo"), not one that excludes it ("Except turbo"). */
function namesTurbo(appliesTo: string | null): boolean {
  const note = String(appliesTo ?? "").toLowerCase();
  return /\bturbo\b/.test(note) && !/except turbo|non[- ]?turbo|without turbo/.test(note);
}

/**
 * Every vehicle a page's own remark names: the engine codes it prints, a drive ("4WD" / "2WD"), a gearbox
 * ("MANUAL GEARBOX") and "TURBO". Used when the book's model has no catalogue car at all inside its dates — then
 * nothing in the catalogue can cover what the book prints, so each vehicle it names is a gap (BU-ENG-34).
 */
function namedVehicles(appliesTo: string | null): string[] {
  const printed = canonicalFuelWords(appliesTo);
  const note = flatWords(printed);
  const keys: string[] = printedEngineCodes(printed).map((code) => code.toUpperCase());
  if (/\b4wd\b|\bawd\b|four wheel/.test(note)) keys.push("4WD");
  if (/\b2wd\b|\bfwd\b|\bff\b|front wheel/.test(note)) keys.push("2WD");
  const gearbox = gearboxOf(note);
  if (gearbox) keys.push(GEARBOX_NAME[gearbox]);
  if (namesTurbo(note)) keys.push("TURBO");
  return [...new Set(keys)];
}

/**
 * The vehicles a book describes that are not in the catalogue. `versions` are the cars of the book's own make and
 * model built inside its dates. A value with no remark, a tyre or a bulb never points at a missing vehicle.
 *
 * The manual is the law (BU-ENG-34): when the catalogue has no car of the book's model inside its dates, the book's
 * own pages still name its vehicles, so every vehicle they name is a gap. A car of the same family under another
 * name (a Hiace for a Regius Ace book) is not the book's own car, so it never covers one of the book's values.
 */
export function findMissingVehicles(
  rows: MissingSpecRow[],
  versions: SpecVersion[],
  book?: PlaceBook | null,
): MissingVehicle[] {
  /** No catalogue car of the book's model inside its dates: everything the pages name is missing. */
  const modelAbsent = !versions.length;
  const byKey = new Map<string, MissingVehicle>();
  const add = (key: string, row: MissingSpecRow) => {
    const cur = byKey.get(key) ?? { key, kind: kindOf(key), spec_ids: [], pages: [] };
    cur.spec_ids.push(row.id);
    if (row.evidence_page != null && !cur.pages.includes(row.evidence_page)) cur.pages.push(row.evidence_page);
    byKey.set(key, cur);
  };
  for (const row of rows) {
    if (row.status === "rejected") continue;
    if (row.kind === "tyre" || row.kind === "bulb") continue;
    if (!String(row.applies_to ?? "").trim()) continue;
    const remark = placingRemark(row.kind, row.key, row.applies_to, row.value);
    if (modelAbsent) {
      for (const key of namedVehicles(remark)) {
        // "Hybrid" names a kind of car Roam cannot build from the book: the owner adds it by hand.
        if (/HYBRID$/.test(key)) continue;        if (row.kind === "rule" && kindOf(key) === "gearbox") continue;
        add(key, row);
      }
      continue;
    }
    const tick = tickVersions(remark, versions, book ?? null);
    // "Hybrid" / "Non-hybrid" name a kind of car, not one Roam can build from the book: the owner adds it by hand.
    // The same for the electric-drive parts a book prints a figure for (BU-ENG-41): a gasoline book that prints the
    // PCU's coolant wants a hybrid / electric car, which is not a version of this one.
    if (tick.missing && /HYBRID$|^ELECTRIC DRIVE$|^FUEL CELL$/.test(tick.missing)) continue;
    // A turbo the book prints figures or a schedule for, with no turbo car inside its dates.
    const turboGap = !tick.missing && namesTurbo(row.applies_to) && !versions.some((v) => /turbo/i.test(String(v.engineType ?? "")));
    if (!tick.missing && !turboGap) continue;
    const key = (tick.missing ?? "TURBO").toUpperCase();
    // A maintenance note lists jobs for every gearbox the maker builds ("transmission oil (manual transmission)"):
    // only an owner's manual figure (a capacity, a grade) proves this model has that gearbox.
    if (row.kind === "rule" && kindOf(key) === "gearbox") continue;
    add(key, row);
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

/**
 * The catalogue's own words for a powertrain the book proves (BU-ENG-41), so a car the book describes carries the
 * trigger's inputs rather than the template car's: a fuel-cell book never adds a hybrid's car. Mirrors the words the
 * book side writes (`powertrainWords`, apps/admin …/identifyFile.ts) and the trigger's own CASE.
 */
const POWERTRAIN_WORDS: Record<string, { fuel_type: string; fuel_category: string; engine_type: string }> = {
  ice: { fuel_type: "Petrol", fuel_category: "Gas", engine_type: "" },
  mhev: { fuel_type: "Petrol", fuel_category: "Gas", engine_type: "Mild Hybrid" },
  hev: { fuel_type: "Hybrid(petrol)", fuel_category: "Hybrid", engine_type: "Hybrid" },
  phev: { fuel_type: "Hybrid(petrol)", fuel_category: "Hybrid", engine_type: "Plug-in Hybrid" },
  erev: { fuel_type: "Petrol/Electric", fuel_category: "Hybrid", engine_type: "Range Extender" },
  bev: { fuel_type: "Electric", fuel_category: "Electric", engine_type: "Electric" },
  fcev: { fuel_type: "Hydrogen", fuel_category: "Hydrogen", engine_type: "Fuel Cell" },
};

export type CatalogCar = Record<string, unknown> & { id: string; platform_id: string | null };

/** A name with its spaces, hyphens and case taken out: "Regius Ace" and "Regiusace" are one model. */
function squashName(value: unknown): string {
  return String(value ?? "").toLowerCase().normalize("NFKC").replace(/[^a-z0-9]/g, "");
}

/**
 * The "series" a printed model code belongs to ("201" for KDH201V, "200" for TRH200V): the digits, without the letters
 * that name the engine, and without the last letter that names the body (V = van, R = truck/4WD).
 */
function chassisSeries(code: unknown): { digits: string; body: string } | null {
  const text = String(code ?? "").trim().toUpperCase();
  const m = /^[A-Z]*(\d{3})[A-Z]?$/.exec(text);
  return m ? { digits: m[1].slice(0, 2), body: text.slice(-1) } : null;
}

/**
 * Which catalogue car that carries a missing engine best stands for the car the book describes (BU-ENG-34). The
 * catalogue may keep the book's car under another model name — the Regius Ace's 1TR-FE and 1GD-FTV are its Hiace —
 * and the same engine is also sold in other cars (a Hilux pickup), so the pick is scored, never "the first one":
 * the book's own model name, then a car of the book's own families, then the same chassis series (a KDH201V book's
 * 1TR-FE is the TRH200V van), then the book's market, then a car actually sold in the book's years. Ties go to the
 * lowest id, so the same book always proposes the same car.
 */
export function bestEngineCar(
  cars: CatalogCar[],
  opts: {
    /** The missing engine code: only cars that carry it are candidates. */
    engine: string;
    model: string;
    /** Every platform of the book's families (the family and its children). */
    platformIds?: string[];
    /** The model codes the book's own catalogue cars print ("KDH201V"). */
    chassisCodes?: string[];
    market?: string | null;
    yearFrom?: number | null;
    yearTo?: number | null;
  },
): CatalogCar | null {
  const wantModel = squashName(opts.model);
  const wantEngine = String(opts.engine ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!wantEngine) return null;
  const platforms = new Set(opts.platformIds ?? []);
  const series = (opts.chassisCodes ?? []).map(chassisSeries).filter((s): s is { digits: string; body: string } => s != null);
  const market = String(opts.market ?? "").trim().toUpperCase();
  let best: { car: CatalogCar; score: number } | null = null;
  for (const car of cars) {
    if (String(car.engine_code ?? "").toLowerCase().replace(/[^a-z0-9]/g, "") !== wantEngine) continue;
    let score = 0;
    if (wantModel && squashName(car.model) === wantModel) score += 8;
    if (car.platform_id && platforms.has(String(car.platform_id))) score += 4;
    const own = chassisSeries(car.chassis_code);
    if (own && series.some((s) => s.digits === own.digits && s.body === own.body)) score += 2;
    if (market && String(car.market ?? "").trim().toUpperCase() === market) score += 1;
    const from = car.production_start_year == null ? null : Number(car.production_start_year);
    const to = car.production_end_year == null ? null : Number(car.production_end_year);
    const bookFrom = opts.yearFrom ?? null;
    const bookTo = opts.yearTo ?? null;
    if (bookFrom != null && from != null && (to == null || to >= bookFrom) && (bookTo == null || from <= bookTo)) score += 1;
    if (!best || score > best.score || (score === best.score && String(car.id) < String(best.car.id))) {
      best = { car, score };
    }
  }
  return best?.car ?? null;
}

/**
 * The new catalogue version, built from the book: the body of the closest car inside the book's dates, the engine
 * of a car with that engine code (any year), and the book's own dates. Trim, dimensions and capacities are left
 * empty: the book's values fill what it prints.
 *
 * The manual is the law (BU-ENG-34). When the car the book describes is in the catalogue under ANOTHER name — the
 * Regius Ace's 1TR-FE is the catalogue's Hiace TRH200V — the new version is that car under the book's own model
 * name, in that car's own family (`engineCars`), so the owner adds `Regiusace 1TR-FE` on `TRH200V` rather than a
 * row that copies the book's 3.0 diesel chassis. A car of the book's own model with that engine is copied instead,
 * as before, so a Roomy 1KR-VET stays on the Roomy's own family.
 */
/** Catalogue sizes are often rounded litres (1.3 for a 1,317 cc engine), so a page's cc matches within this slack. */
const PAGE_CC_SLACK = 40;

/** A catalogue car's engine size in cc: its own cc, else its litres. */
function carEngineCc(car: CatalogCar): number | null {
  const cc = Number(car.engine_displacement_cc);
  if (car.engine_displacement_cc != null && Number.isFinite(cc) && cc > 0) return cc;
  const l = Number(car.engine_displacement_l);
  return car.engine_displacement_l != null && Number.isFinite(l) && l > 0 ? Math.round(l * 1000) : null;
}

/** 8 Dec: the one engine size all of a gap's pages are for, or null when a page has none or they differ. */
export function gapPageEngineCc(pageEngineCc: unknown, pages: readonly number[] | null | undefined): number | null {
  if (!pageEngineCc || typeof pageEngineCc !== "object" || Array.isArray(pageEngineCc) || !pages?.length) return null;
  const sizes = new Set<number>();
  for (const page of pages) {
    const cc = Number((pageEngineCc as Record<string, unknown>)[String(page)]);
    if (!Number.isFinite(cc) || cc <= 0) return null;
    sizes.add(cc);
  }
  return sizes.size === 1 ? [...sizes][0] : null;
}

export function buildMissingVehicle(args: {
  missing: MissingVehicle;
  make: string;
  model: string;
  run: { year_from: number; month_from: number | null; year_to: number | null; month_to: number | null };
  /** Cars of the book's model inside its dates (the body comes from one of them). */
  inRun: CatalogCar[];
  /** Every car of the book's model (the engine may come from a newer one). */
  allOfModel: CatalogCar[];
  /** Every car of the book's families: the body to copy when the book's own model has no car inside its dates. */
  familyCars?: CatalogCar[];
  /** Cars of the book's make that carry the missing engine (any model, any year). */
  engineCars?: CatalogCar[];
  /** For a missing drivetrain: the family of that drivetrain, if the catalogue has one. */
  drivetrainFamily?: string | null;
  /** The engines the owner said the book is for. Null/undefined = not answered; [] = the whole line. */
  bookEngineCodes?: readonly string[] | null;
  /** The powertrain the book proves from its own words (BU-ENG-41). Null = proved none: the template's words stand. */
  bookPowertrain?: string | null;
  /**
   * 8 Dec: the engine size every page of the gap is for (the book's `page_engine_cc`). A Fit book prints its manual
   * gearbox on the 1,496 cc pages, so the new MT car copies the 1.5 car, never the first car of the run (a 1.3).
   */
  pageEngineCc?: number | null;
}): { row: Record<string, unknown>; platform_id: string | null; based_on: string | null; engine_from: string | null } {
  const { missing } = args;
  const compact = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  // The new car is copied from a car the book is for (review 6.7 / 7.2): with every family of the model in scope a
  // C-HR book also sees the hybrids, so "the first car" could be another engine. A missing gearbox or drive is the
  // book's own engine with another gearbox or drive: when the book's engine is not answered and its cars have more
  // than one engine, Roam does not know which car to copy, and builds nothing.
  const engines = args.bookEngineCodes == null ? null : args.bookEngineCodes.map(compact).filter(Boolean);
  const byEngine = engines && engines.length ? args.inRun.filter((c) => engines.includes(compact(c.engine_code))) : args.inRun;
  // 8 Dec: the cars whose engine size is the one the gap's pages are for, when the catalogue has any.
  const pageCc = args.pageEngineCc != null && Number.isFinite(args.pageEngineCc) && args.pageEngineCc > 0 ? args.pageEngineCc : null;
  const sized = pageCc == null ? [] : byEngine.filter((c) => {
    const cc = carEngineCc(c);
    return cc != null && Math.abs(cc - pageCc) <= PAGE_CC_SLACK;
  });
  const covered = sized.length ? sized : byEngine;
  const oneEngine = new Set(covered.map((c) => compact(c.engine_code))).size === 1;
  const needsOwnEngine = missing.kind === "gearbox" || missing.kind === "drivetrain";
  const unsureWhich = needsOwnEngine && args.bookEngineCodes == null && !oneEngine;
  const ownCar = unsureWhich ? null : covered[0] ?? null;
  // The engine the book names, under the model's own cars first, then under any car of the make (the same car under
  // another name — the Hiace that is the Regius Ace).
  const engineCar = missing.kind === "engine"
    ? args.allOfModel.find((c) => compact(c.engine_code) === compact(missing.key)) ??
      args.engineCars?.find((c) => compact(c.engine_code) === compact(missing.key)) ??
      null
    : null;
  const sameName = (a: unknown, b: unknown) => {
    const left = squashName(a);
    return Boolean(left) && left === squashName(b);
  };
  // The catalogue keeps this exact car under another model name: copy it whole, so the chassis, the body and the
  // family are that car's and only the book's own name and dates are the book's.
  const underAnotherName = missing.kind === "engine" && engineCar != null && !sameName(engineCar.model, args.model);
  // The book's own car first; else the same car outside the book's dates (or under another name); else any car of the
  // book's families. The new row is never copied from nothing.
  const template = underAnotherName ? engineCar : ownCar ?? engineCar ?? args.familyCars?.[0] ?? null;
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
    engineFrom = engineCar;
    for (const f of ENGINE_FIELDS) row[f] = engineFrom ? engineFrom[f] ?? null : null;
    if (template?.drivetrain != null) row.drivetrain = template.drivetrain;
  } else if (missing.kind === "gearbox") {
    // The same car with the gearbox the book prints: its engine and drive from the book's own car.
    row.transmission = missing.key === "CVT" ? "CVT" : missing.key === "MANUAL GEARBOX" ? "MT" : "AT";
    for (const f of ["engine_code", "drivetrain", ...ENGINE_FIELDS]) if (template && template[f] != null) row[f] = template[f];
  } else if (missing.kind === "code") {
    // Step 5a: a 型式 code the catalogue has no car for, whose engine and drive it already has — another load class or
    // body of the same car. The book's own car with the code the page printed; everything else is that car's.
    row.chassis_code = String(missing.key ?? "").toUpperCase();
    for (const f of ["engine_code", "drivetrain", ...ENGINE_FIELDS]) if (template && template[f] != null) row[f] = template[f];
  } else {
    row.drivetrain = missing.key;
    for (const f of ["engine_code", ...ENGINE_FIELDS]) if (template && template[f] != null) row[f] = template[f];
  }
  const platform = missing.kind === "drivetrain" && args.drivetrainFamily ? args.drivetrainFamily : template?.platform_id ?? null;
  // BU-ENG-41: the car the book describes carries the powertrain the book proves, never the template's — a Crown HEV
  // template would otherwise give a fuel-cell book a hybrid car. The words are the catalogue's own, so its trigger
  // derives the same family on insert. A petrol / diesel book keeps the template's own fuel (a diesel template is a
  // diesel car), so only the hybrid / electric kinds are written here.
  const kind = args.bookPowertrain ? String(args.bookPowertrain) : "";
  const words = kind ? POWERTRAIN_WORDS[kind] ?? null : null;
  if (words && kind !== "ice") {
    row.fuel_type = words.fuel_type;
    row.fuel_category = words.fuel_category;
    // The engine_type word is what tells a phev / erev / hev from a plain hybrid, so it is the book's; the book's turbo
    // word (a `KF-VET` engine's "Turbo") is kept: the maintenance rules match `engine_type ~* 'turbo'` (BU-ENG-41).
    const turbo = /turbo/i.test(String(row.engine_type ?? ""));
    row.engine_type = words.engine_type ? (turbo ? `${words.engine_type} Turbo` : words.engine_type) : row.engine_type;
    row.powertrain = kind;
    row.fuel = kind === "bev" ? "electric" : kind === "fcev" ? "hydrogen" : "petrol";
    row.powertrain_status = "derived";
  }
  return {
    row,
    platform_id: platform,
    based_on: template ? String(template.id) : null,
    engine_from: engineFrom ? String(engineFrom.id) : null,
  };
}
