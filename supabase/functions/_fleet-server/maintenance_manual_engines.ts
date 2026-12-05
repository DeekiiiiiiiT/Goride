/**
 * The engines the upload form offers for a book (29 Nov): only the engines of the cars the book itself matched —
 * its families, built inside its dates, sold in its country. Never every engine the model has ever had (the Japanese
 * 2022 C-HR book was offered the 2016 3ZR-FAE and the 1.8 hybrid of a family it did not match).
 *
 * Each narrowing step is kept only when it leaves at least one car, so a thin catalogue never empties the list.
 *
 * Bulk upload (Part A): each offered engine also carries the car's own size and fuel
 * (`vehicle_catalog.engine_displacement_l`, `fuel_type`), so the row can say "1.8 hybrid" and match a size the book
 * prints against the number. `litres` is null when the catalogue has no displacement for that car.
 */
export type EngineCar = {
  platformId: string | null;
  engineCode: string | null;
  engineType: string | null;
  market: string | null;
  yearFrom: number | null;
  yearTo: number | null;
  monthFrom: number | null;
  monthTo: number | null;
  /** vehicle_catalog.engine_displacement_l, in litres. Null when the catalogue has none. */
  engineDisplacementL: number | null;
  /** vehicle_catalog.fuel_type, in the catalogue's words ("Petrol", "Hybrid(petrol)"). */
  fuelType: string | null;
  /** vehicle_catalog.chassis_code ("MAXH10"): the model code a book prints on its cover. Null when the catalogue has none. */
  chassisCode?: string | null;
};

export type EngineScope = {
  /** The matched families and their child platforms. */
  platformIds: string[];
  market: string | null;
  yearFrom: number | null;
  yearTo: number | null;
  monthFrom: number | null;
  monthTo: number | null;
};

export type OfferedEngine = {
  code: string;
  type: string | null;
  cars: number;
  /** The size a book's printed "1.8" is compared against. Null when the catalogue has none. */
  litres: number | null;
  /** The fuel in the catalogue's words; the client turns it into "hybrid" / "petrol". */
  fuel: string | null;
  /**
   * The model codes (vehicle_catalog.chassis_code) of the cars with this engine, upper case and sorted. A book that
   * prints "MAXH10 · NGX10" is for exactly the engines of those codes, so the client settles the engine from them
   * (29 Nov: every Japanese C-HR book asked "which engine" though its cover named both cars).
   */
  models: string[];
};

const at = (y: number, m: number | null, end: boolean) => y * 12 + ((m != null && m >= 1 && m <= 12 ? m : end ? 12 : 1) - 1);

function builtInside(car: EngineCar, scope: EngineScope): boolean {
  if (scope.yearFrom == null) return true;
  const docStart = at(scope.yearFrom, scope.monthFrom, false);
  const docEnd = scope.yearTo == null ? Infinity : at(scope.yearTo, scope.monthTo, true);
  const start = car.yearFrom == null ? -Infinity : at(car.yearFrom, car.monthFrom, false);
  const end = car.yearTo == null ? Infinity : at(car.yearTo, car.monthTo, true);
  return start <= docEnd && end >= docStart;
}

function keepIfAny<T>(list: T[], test: (item: T) => boolean): T[] {
  const kept = list.filter(test);
  return kept.length ? kept : list;
}

/** A catalogue row as the engine list reads it (the two new columns included). */
export function engineCarFromRow(row: Record<string, unknown>): EngineCar {
  const num = (v: unknown) => (v == null || v === "" ? null : Number(v));
  const litres = num(row.engine_displacement_l);
  return {
    platformId: row.platform_id == null ? null : String(row.platform_id),
    engineCode: row.engine_code == null ? null : String(row.engine_code),
    engineType: row.engine_type == null ? null : String(row.engine_type),
    market: row.market == null ? null : String(row.market),
    yearFrom: num(row.production_start_year),
    yearTo: num(row.production_end_year),
    monthFrom: num(row.production_start_month),
    monthTo: num(row.production_end_month),
    engineDisplacementL: litres != null && Number.isFinite(litres) ? litres : null,
    fuelType: row.fuel_type == null ? null : String(row.fuel_type),
    chassisCode: row.chassis_code == null || String(row.chassis_code).trim() === "" ? null : String(row.chassis_code).trim(),
  };
}

export function bookEngines(cars: EngineCar[], scope: EngineScope): OfferedEngine[] {
  // R8-05c: the book's own family is chosen over every car, coded or not. A family whose only car has no engine code
  // (a car the owner just added) offers no engine, so nothing is asked: it never falls back to every other car of the
  // model name (an added Honda Fit was offered L13A · L13B · L15B · LDA · LEB · LEB-H5 and asked "Choose one").
  let pool = cars;
  const ids = new Set(scope.platformIds.filter(Boolean));
  if (ids.size) pool = keepIfAny(pool, (c) => c.platformId != null && ids.has(c.platformId));
  pool = pool.filter((c) => String(c.engineCode ?? "").trim());
  pool = keepIfAny(pool, (c) => builtInside(c, scope));
  const market = String(scope.market ?? "").trim().toUpperCase();
  if (market) pool = keepIfAny(pool, (c) => !c.market || c.market.trim().toUpperCase() === market);

  const out = new Map<string, OfferedEngine>();
  for (const car of pool) {
    const code = String(car.engineCode).trim();
    const key = code.toUpperCase();
    const cur = out.get(key) ?? { code, type: car.engineType ?? null, cars: 0, litres: null, fuel: null, models: [] };
    cur.cars += 1;
    const model = String(car.chassisCode ?? "").trim().toUpperCase();
    if (model && !cur.models.includes(model)) cur.models.push(model);
    // One engine code can appear on several cars; the first car that knows its size or fuel answers for it.
    if (cur.litres == null && car.engineDisplacementL != null) cur.litres = car.engineDisplacementL;
    if (cur.fuel == null && car.fuelType != null) cur.fuel = car.fuelType;
    if (!cur.type && car.engineType) cur.type = car.engineType;
    out.set(key, cur);
  }
  for (const engine of out.values()) engine.models.sort();
  return [...out.values()].sort((a, b) => a.code.localeCompare(b.code));
}
