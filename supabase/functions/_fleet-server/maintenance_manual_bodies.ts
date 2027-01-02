/**
 * The bodies a book's own tables print, and the cars those bodies belong to (BU-ENG-39 / BU-ENG-40).
 *
 * Owner's rule: **the manual is law.** The Lite Ace / Town Ace book prints one 型式 table for the van (`バン`) and the
 * truck (`トラック`), so one book covers both bodies and the library shows it under each. The catalogue is where that
 * proof lands: a car exists only because a book's table printed it (BU-ENG-31/36/37), so the bodies a book covers are
 * the bodies of the catalogue cars it covers — the same gate the approve path uses (model, dates, engine), with the
 * market left out: a car whose market is not proven yet is still a car the book describes.
 *
 * No new column and no new table: the evidence is the catalogue rows the book itself created.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { gateCovers, type PlaceCar } from "./manual_placement.ts";
import { versionsInYears } from "./maintenance_manual_specs_prompt.ts";

/** The catalogue columns the body rule reads (a car is a PlaceCar plus the body it prints). */
export const BODY_CAR_COLUMNS =
  "id, platform_id, make, model, chassis_code, body_type, engine_code, engine_type, drivetrain, transmission, catalog_trim, full_model_code, market, fuel_type, fuel_category, powertrain, production_start_year, production_end_year, production_start_month, production_end_month, book_details";

export type CarBodyRow = {
  id: string;
  platform_id: string | null;
  make: string;
  model: string;
  body_type: string | null;
  engine_code: string | null;
  engine_type: string | null;
  drivetrain: string | null;
  transmission: string | null;
  catalog_trim: string | null;
  full_model_code: string | null;
  market: string | null;
  fuel_type: string | null;
  fuel_category: string | null;
  production_start_year: number | null;
  production_start_month: number | null;
  production_end_year: number | null;
  production_end_month: number | null;
};

export type CarSummary = {
  make: string;
  model: string;
  body_type: string | null;
  from_year: number | null;
  from_month: number | null;
  to_year: number | null;
  to_month: number | null;
};

const text = (v: unknown): string => (v == null ? "" : String(v).trim());
const num = (v: unknown): number | null => (v == null || v === "" ? null : Number(v));

export function sameName(a: unknown, b: unknown): boolean {
  return text(a).toLowerCase() === text(b).toLowerCase();
}

/** The library's section key for one vehicle: "toyota|liteace|van" (the client's sectionKey is the same, BU-ENG-40). */
export function sectionKey(make: string, model: string, body: string | null | undefined): string {
  const base = `${text(make).toLowerCase()}|${text(model).toLowerCase()}`;
  const b = text(body);
  return b ? `${base}|${b.toLowerCase()}` : base;
}

/** The catalogue row as the placement rule reads a car (manual_placement.ts PlaceCar). */
export function specOfCarRow(row: Record<string, unknown>): PlaceCar {
  return {
    id: String(row.id),
    label: [num(row.production_start_year), row.drivetrain, row.engine_type, row.catalog_trim, row.full_model_code]
      .map((v) => (v == null ? "" : String(v).trim()))
      .filter(Boolean)
      .join(" · "),
    yearFrom: num(row.production_start_year),
    yearTo: num(row.production_end_year),
    monthFrom: num(row.production_start_month),
    monthTo: num(row.production_end_month),
    drivetrain: text(row.drivetrain) || null,
    engineType: text(row.engine_type) || null,
    engineCode: text(row.engine_code) || null,
    bodyType: text(row.body_type) || null,
    trim: text(row.catalog_trim) || null,
    transmission: text(row.transmission) || null,
    fuelType: text(row.fuel_type) || null,
    fuelCategory: text(row.fuel_category) || null,
    market: text(row.market) || null,
    // The car's powertrain and 型式 code, so the same gate the drafts use decides the bodies too (BU-ENG-41).
    powertrain: text(row.powertrain) || null,
    modelCode: text(row.chassis_code) || null,
    platformId: text(row.platform_id) || null,
    // Batch C: the words the book's own model-code table prints for this car ("bus", "short frame").
    bookDetails: Array.isArray(row.book_details) ? (row.book_details as unknown[]).map(String) : null,
  };
}

/** One car as the library's sections read it (make + model + body + its build period). */
export function carSummary(row: Record<string, unknown>): CarSummary {
  return {
    make: text(row.make),
    model: text(row.model),
    body_type: text(row.body_type) || null,
    from_year: num(row.production_start_year),
    from_month: num(row.production_start_month),
    to_year: num(row.production_end_year),
    to_month: num(row.production_end_month),
  };
}

type CarRow = Record<string, unknown>;

const nameKey = (make: unknown, model: unknown) => `${text(make).toLowerCase()}\n${text(model).toLowerCase()}`;

/**
 * The cars by make + model. The library asks for the cars of every book, and the body of every car: going through the whole
 * catalogue for each of them used more computing time than the server gives a run (2 Jan 2027: 4,344 cars, 2,511 books).
 */
export type CarsByName = { cars: CarRow[]; at: Map<string, number[]> };

export function carsByName(cars: CarRow[]): CarsByName {
  const at = new Map<string, number[]>();
  cars.forEach((car, i) => {
    const key = nameKey(car.make, car.model);
    const list = at.get(key);
    if (list) list.push(i);
    else at.set(key, [i]);
  });
  return { cars, at };
}

/** The cars of one book's make and every badge it names (its own model and its `models` list, BU-ENG-32). */
export function carsOfBook(
  manual: Record<string, unknown>,
  all: CarsByName,
): Array<Record<string, unknown>> {
  const make = text(manual.make);
  const wanted = [
    ...new Set([
      ...(Array.isArray(manual.models) ? (manual.models as unknown[]).map(text) : []),
      text(manual.model),
    ].filter(Boolean)),
  ];
  if (!make || !wanted.length) return [];
  // In the catalogue's own order, whatever order the book names its badges in.
  return [...new Set(wanted.flatMap((model) => all.at.get(nameKey(make, model)) ?? []))]
    .sort((a, b) => a - b)
    .map((i) => all.cars[i]);
}

/**
 * The body a car belongs to. A car whose `body_type` is not recorded joins the one body its model has when every
 * other car of that model prints the same body (a Noah joins Noah Minivan); when the model prints more than one body,
 * it keeps no body and gets its own "body not recorded" section. Never guessed.
 */
export function resolvedBodyOf(
  make: string,
  model: string,
  body: string | null | undefined,
  all: CarsByName,
): string | null {
  const own = text(body) || null;
  if (own) return own;
  const bodies = new Set(
    (all.at.get(nameKey(make, model)) ?? [])
      .map((i) => text(all.cars[i].body_type))
      .filter(Boolean),
  );
  return bodies.size === 1 ? [...bodies][0] : null;
}

/**
 * The bodies a book's tables print, from the cars it covers: its own model and every badge it lists, the cars built in
 * its run, and its own engine. The market is not asked: an unproven market is the catalogue's gap, not a reason the
 * book does not describe the car. Empty = the catalogue proves no body for it, and the library falls back to every body
 * of the book's badges.
 */
export function bodyTypesOfBook(
  manual: Record<string, unknown>,
  cars: CarsByName,
  resolve: (car: Record<string, unknown>) => string | null = (car) => text(car.body_type) || null,
): string[] {
  const own = carsOfBook(manual, cars);
  if (!own.length) return [];
  const specs = own.map(specOfCarRow);
  const inRun = versionsInYears(
    specs,
    num(manual.year_from),
    num(manual.year_to),
    num(manual.month_from),
    num(manual.month_to),
  );
  const book = {
    engineCodes: Array.isArray(manual.engine_codes) ? (manual.engine_codes as unknown[]).map(String) : null,
    marketGate: false,
    // BU-ENG-41: the same powertrain and 型式 proof the drafts use, so a body is never read from a car the book is
    // not for. Both are null on every book uploaded before this.
    powertrain: manual.powertrain == null ? null : String(manual.powertrain),
    modelCodes: Array.isArray(manual.model_codes) ? (manual.model_codes as unknown[]).map(String) : null,
  };
  const byId = new Map(own.map((car) => [String(car.id), car]));
  const out = new Set<string>();
  for (const spec of inRun) {
    if (!gateCovers(book, spec).fits) continue;
    const row = byId.get(spec.id);
    const body = row ? resolve(row) : null;
    if (body) out.add(body);
  }
  return [...out].sort();
}

/** Read the catalogue cars of the given families and of the given makes (a book's badge can sit in another family). */
export async function readBodyCars(
  supabase: SupabaseClient,
  args: { platformIds?: string[]; makes?: string[] },
): Promise<Array<Record<string, unknown>>> {
  const out: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();
  const add = (rows: Array<Record<string, unknown>>) => {
    for (const row of rows) {
      const id = String(row.id ?? "");
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push(row);
    }
  };
  const families = [...new Set((args.platformIds ?? []).map(text).filter(Boolean))];
  const makes = [...new Set((args.makes ?? []).map(text).filter(Boolean))];
  for (const [column, values] of [["platform_id", families], ["make", makes]] as const) {
    if (!values.length) continue;
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from("vehicle_catalog_live")
        .select(BODY_CAR_COLUMNS)
        .in(column, values as string[])
        .order("id", { ascending: true })
        .range(from, from + 999);
      if (error) throw error;
      add((data ?? []) as unknown as Array<Record<string, unknown>>);
      if (!data || data.length < 1000) break;
    }
  }
  return out;
}
