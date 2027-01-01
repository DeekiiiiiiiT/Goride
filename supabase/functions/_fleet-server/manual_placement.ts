// MIRROR of packages/vehicle-catalog-core/src/manualPlacement.ts. Do not edit here: edit the package, then run node scripts/sync-manual-placement.mjs
/**
 * Which catalogue cars a manual's printed value goes on — the ONE rule for Dominion and the edge.
 *
 * Owner rules (29 Nov 2026): the manual is law; nothing is guessed. A value goes on a car only when the book covers
 * that car (its engine, its market) and the page's own remark points at it. Anything Roam cannot prove ticks NO car
 * and asks the owner — never every car.
 *
 * Plans: docs/manuals-section-full-review.md (§3 one scope + gate, §5.1 fail-closed, §5.3 part words, §6.3
 * automatic gearbox) and docs/catalogue-market-design.md (§1 market list, §3 JP type codes, §4 the phrase table).
 *
 * The edge cannot import this package, so supabase/functions/_fleet-server/manual_placement.ts is a byte-for-byte
 * copy below its first line; manual_placement.drift.test.ts fails the moment the two differ. Keep this file free of
 * imports so the copy stays exact.
 */

// ---------------------------------------------------------------------------
// Markets
// ---------------------------------------------------------------------------

export const MARKET_CODES = ["JP", "EU", "US", "GCC", "AU", "GEN", "JM"] as const;
export type Market = (typeof MARKET_CODES)[number];

/** The Japanese type-designation prefixes that prove a car is a Japanese build (catalogue-market-design §3). */
export const JP_TYPE_PREFIXES = [
  "E", "M", "GF", "GH", "TA", "UA", "CBA", "ABA", "DBA", "DAA", "DLA", "ZAA", "ZBA", "LA", "LDA",
  "3BA", "4BA", "5BA", "6BA", "7BA", "5AA", "6AA", "5LA", "6LA", "XBU", "KK", "PB", "PDG", "SDG", "KC", "KS",
] as const;

export const MARKET_LABELS: Record<Market, string> = {
  JP: "Japan",
  EU: "Europe",
  US: "United States",
  GCC: "Gulf (GCC)",
  AU: "Australia",
  GEN: "General export",
  JM: "Jamaica",
};

/** One of the seven codes, or null. "OTHER" is retired: it meant "don't know", which is a guess. */
export function toMarket(value: unknown): Market | null {
  const v = String(value ?? "").trim().toUpperCase();
  return (MARKET_CODES as readonly string[]).includes(v) ? (v as Market) : null;
}

export function marketLabel(value: unknown): string {
  const m = toMarket(value);
  return m ? MARKET_LABELS[m] : "Market unknown";
}

/** The market a catalogue row proves for itself (a JP type code on the model code), or null. */
export function marketOfCar(car: { full_model_code?: string | null }):
  { market: Market; source: "jp_type_code"; evidence: string } | null {
  const code = String(car.full_model_code ?? "").trim().toUpperCase();
  const hit = /^([0-9A-Z]{1,3})-/.exec(code);
  if (!hit) return null;
  return (JP_TYPE_PREFIXES as readonly string[]).includes(hit[1])
    ? { market: "JP", source: "jp_type_code", evidence: `${hit[1]}-` }
    : null;
}

/** Lowercase words only: "EU area: EN228" → "eu area en228". */
export function flatWords(value: string | null | undefined): string {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** What a page says about where a car is sold. Read on flat words. */
const MARKET_PHRASES: Array<{ market: Market; words: RegExp }> = [
  { market: "EU", words: /\b(eu|e u|europe|european|european union|uk|united kingdom|norway|switzerland|turkey)( area| countries| market| models?| union| spec)?\b/g },
  { market: "US", words: /\b(usa|u s a|united states|north america|north american|us (models?|spec|market|vehicles?))\b/g },
  { market: "GCC", words: /\b(gcc|gulf( countries| states)?|middle east)\b/g },
  { market: "AU", words: /\b(australia|australian( models?)?|new zealand)\b/g },
  { market: "JP", words: /\b(japan|japanese( models?| market)?)\b/g },
  { market: "GEN", words: /\b(general export|general countries|export( models?| market)?)\b/g },
  { market: "JM", words: /\b(jamaica|caribbean)\b/g },
];

/** "Except EU area", "Outside the EU", "non-EU", "Other than EU" — the European countries outside the EU. */
const EU_EXCLUSION = /\b(except|outside|other than|non)( the)? (eu|e u|europe|european)( area| countries| market| union)?\b/g;

/** Places the page can name that Roam has no market code for: never placed, always asked. */
const UNKNOWN_PLACES = /\b(canada|canadian|mexico|korea|korean|china|chinese|taiwan|hong kong|india|indian|russia|russian|south america|latin america|brazil|argentina|chile|africa|south africa|asia|southeast asia|philippines|thailand|indonesia|malaysia|singapore|israel|egypt)\b/g;

export type MarketRemark = {
  /** The book's own market, when the remark only narrows inside it ("EU area" in a European book). */
  include: Market[];
  /** A market the page names that is not the book's: the value belongs to another edition. */
  otherEdition: Market | null;
  /** Places Roam has no code for ("Canada"). */
  unknown: string[];
  /** The reader merged two markets into one row ("EU area: EN228; Except EU area: …"). */
  merged: boolean;
  /** The remark with every market phrase taken out (what is left may still name a version). */
  rest: string;
};

/**
 * The markets a printed remark names, read against the book's own market. Null when the remark names no market.
 * An EU book's "Except EU area" is still EU: the European edition also covers Europe outside the EU (owner, 28 Nov).
 */
export function marketsNamedBy(remark: string | null | undefined, bookMarket: unknown): MarketRemark | null {
  let rest = flatWords(remark);
  if (!rest) return null;
  const book = toMarket(bookMarket);
  const named = new Set<Market>();
  let euIn = false;
  let euOut = false;

  if (new RegExp(EU_EXCLUSION.source).test(rest)) {
    euOut = true;
    named.add("EU");
    rest = rest.replace(EU_EXCLUSION, " ");
  }
  for (const p of MARKET_PHRASES) {
    if (new RegExp(p.words.source).test(rest)) {
      named.add(p.market);
      if (p.market === "EU") euIn = true;
      rest = rest.replace(p.words, " ");
    }
  }
  const unknown = [...new Set([...rest.matchAll(UNKNOWN_PLACES)].map((m) => m[1]))];
  rest = rest.replace(UNKNOWN_PLACES, " ").replace(/\s+/g, " ").trim();
  if (!named.size && !unknown.length) return null;

  const merged = (euIn && euOut) || named.size > 1 || (named.size > 0 && unknown.length > 0);
  const only = named.size === 1 ? [...named][0] : null;
  return {
    include: !merged && only && only === book ? [only] : [],
    otherEdition: !merged && only && only !== book ? only : null,
    unknown,
    merged,
    rest,
  };
}

export type MarketFitWhy = "book" | "remark" | "other-edition" | "unknown-remark" | "merged" | "unknown-car" | "no-book-market";

/**
 * The market rule (catalogue-market-design §4):
 *   1. an unknown car market never fits;
 *   2. no market remark → the car must be the book's market;
 *   3. a remark naming the book's market → the book's cars;
 *   4. another market, a place Roam has no code for, or two markets in one line → no car (the owner is asked).
 */
export function marketFits(args: { bookMarket: unknown; remark: string | null | undefined; carMarket: unknown }):
  { fits: boolean; why: MarketFitWhy } {
  const book = toMarket(args.bookMarket);
  const named = marketsNamedBy(args.remark, book);
  if (named?.merged) return { fits: false, why: "merged" };
  if (named?.unknown.length) return { fits: false, why: "unknown-remark" };
  if (named?.otherEdition) return { fits: false, why: "other-edition" };
  if (!book) return { fits: false, why: "no-book-market" };
  const car = toMarket(args.carMarket);
  if (!car) return { fits: false, why: "unknown-car" };
  return car === book ? { fits: true, why: named ? "remark" : "book" } : { fits: false, why: "other-edition" };
}

// ---------------------------------------------------------------------------
// The car and the book
// ---------------------------------------------------------------------------

export type PlaceCar = {
  id: string;
  /** The catalogue row in plain words, e.g. "2021-2024 · 2WD · 1KR-FE". */
  label: string;
  /** The model's own name ("Fit"): how a car with no code on file is named. */
  model?: string | null;
  yearFrom?: number | null;
  yearTo?: number | null;
  monthFrom?: number | null;
  monthTo?: number | null;
  drivetrain?: string | null;
  engineType?: string | null;
  /** The engine code (1KR-FE, 8NR-FTS): how a manual names one engine of a model. */
  engineCode?: string | null;
  /** Step 7 item 3: the car's own displacement in litres (1.5), read by an "except 1.5L" phrase. */
  engineDisplacementL?: number | null;
  /**
   * R8-05: the car's own engine size in cc (vehicle_catalog.engine_displacement_cc). A page that names its own grade
   * (`仕様：13G`) prints that grade's 排気量, so the figure goes only on the car of that size — a 1,317 cc page never
   * ticks the 1,496 cc car. A car with no size is never ticked by such a page (fail closed).
   */
  engine_displacement_cc?: number | null;
  /** The catalogue's body type ("Van", "Truck", "Station Wagon", "Minivan", "Bus"): the shape the page prints. */
  bodyType?: string | null;
  trim?: string | null;
  /** The catalogue's gearbox as written ("CVT", "6MT/CVT", "eCVT"). */
  transmission?: string | null;
  /** The car's own fuel columns (vehicle_catalog.fuel_type / fuel_category): "Petrol", "Diesel", "CNG", "Hybrid(petrol)". */
  fuelType?: string | null;
  fuelCategory?: string | null;
  /** The car's proven market (vehicle_catalog.market), null when not proven. */
  market?: string | null;
  /** The car's powertrain family, as the catalogue derives it (ice / mhev / hev / phev / erev / bev / fcev). */
  powertrain?: string | null;
  /** The car's own 型式 code (vehicle_catalog.chassis_code), which a book's printed table names it by (BU-ENG-41). */
  modelCode?: string | null;
  /** The car's model family (vehicle_catalog.platform_id): the family a book is linked to covers its cars. */
  platformId?: string | null;
  /**
   * Batch C (6 Dec 2026, the book is the law): the words a book's own model-code (型式) table prints beside this car's
   * code, in English, one phrase each ("bus", "super long frame"). Written from the book (vehicle_catalog.book_details).
   */
  bookDetails?: string[] | null;
};

/**
 * Batch C: a remark that names a phrase the book's own model-code table printed for some of the cars ("Super long
 * frame, standard") narrows the cars to the ones the book printed it for, and the phrase leaves the remark; what is left
 * places as before. Longest phrase first, so "super long frame" is never read as "long frame". A phrase every car in
 * scope carries narrows nothing. A phrase no car in scope carries means the book's figure is for a car Roam does not
 * have yet: `missing` names it, so the value is set aside until that car exists.
 */
export function bookDetailNarrow(
  note: string,
  cars: PlaceCar[],
): { cars: PlaceCar[]; note: string; matched: string[]; missing: string | null } {
  const detailsOf = (car: PlaceCar) => (car.bookDetails ?? []).map((d) => flatWords(d)).filter((d) => d.length >= 3);
  const phrases = [...new Set(cars.flatMap(detailsOf))].sort((a, b) => b.length - a.length);
  if (!phrases.length) return { cars, note, matched: [], missing: null };
  let rest = ` ${note} `;
  const matched: string[] = [];
  for (const phrase of phrases) {
    if (!rest.includes(` ${phrase} `)) continue;
    rest = rest.replace(` ${phrase} `, " ");
    matched.push(phrase);
  }
  const out = rest.replace(/\s+/g, " ").trim();
  // A phrase every car carries ("bus") tells no car apart. The cars that carry the MOST of the other phrases win:
  // "van, short frame" → the short-frame van; "Long frame / super long frame" → both frames (one phrase each).
  const telling = matched.filter((p) => !cars.every((car) => detailsOf(car).includes(p)));
  if (!telling.length) return { cars, note: out, matched, missing: null };
  const score = (car: PlaceCar) => telling.filter((p) => detailsOf(car).includes(p)).length;
  const best = Math.max(...cars.map(score));
  return { cars: cars.filter((car) => score(car) === best), note: out, matched, missing: null };
}

export type PlaceBook = {
  /**
   * The engines the book is written for, as the owner confirmed them ("8NR-FTS"). Empty = the owner said "the
   * whole line". Null/undefined = not answered yet: Roam does not know which engine the book is for.
   */
  engineCodes?: readonly string[] | null;
  /** The book's market. Only used when `marketGate` is on. */
  market?: string | null;
  /** The market gate (catalogue-market-design §4). ON since the market release (29 Nov 2026): a car whose market is
   *  not proven, or is another market, is never filled. Off only in tests of the other rules. */
  marketGate?: boolean;
  /**
   * The powertrain the book proves from its own words (BU-ENG-41): its contents chapter, its fuel table and whether it
   * prints an engine and a charging port. Null/undefined = the book proves none, and no car is turned away for its
   * powertrain (today's rule).
   */
  powertrain?: string | null;
  /**
   * The 型式 codes the book's own table prints (BU-ENG-41). A book that prints them fills only the cars it covers: a
   * car carrying one of these codes, or a car of the families the book is linked to. Empty/null = the book prints no
   * 型式 table (the Pixis Van 2011) and keeps today's rule.
   */
  modelCodes?: readonly string[] | null;
  /** The families the book is linked to (its main family and the other families it covers). */
  families?: readonly string[] | null;
  /**
   * R8-05 (R8-05b): the engine size each specifications page is for, `{ pdf page → cc }`, read from its own 仕様：<grade>
   * header. Null/undefined = the book has no such page (every Toyota book), so no page narrows by size and placement is
   * exactly as it was. A page that names its grade's 排気量 keeps only the cars of that size (±10 cc).
   */
  pageEngineCc?: Readonly<Record<string, number>> | null;
};

/** A code with its separators taken out: "1KR-VET" and "1KRVET" are the same engine, "1KR-FE" is not. */
export function compactCode(value: string | null | undefined): string {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export type GateWhy =
  | "fits"
  | "wrong-engine"
  | "unknown-engine"
  | "wrong-market"
  | "unknown-market"
  | "wrong-powertrain"
  | "unknown-powertrain"
  | "other-car";

/**
 * Whether the book can put anything on this car at all (review §3.3). The engine the owner confirmed must be the
 * car's engine; with the market gate on, the car's market must be the book's; the powertrain the book proves must be
 * the car's (BU-ENG-41: a PHEV book never fills an HEV car on the same engine); and a book that prints 型式 codes
 * fills only the cars those codes — or the families it is linked to — name.
 */
export function gateCovers(book: PlaceBook | null | undefined, car: PlaceCar): { fits: boolean; why: GateWhy } {
  const engines = (book?.engineCodes ?? null)?.map(compactCode).filter(Boolean) ?? null;
  if (engines && engines.length) {
    const own = compactCode(car.engineCode);
    if (!own) return { fits: false, why: "unknown-engine" };
    if (!engines.includes(own)) return { fits: false, why: "wrong-engine" };
  }
  if (book?.marketGate) {
    const carMarket = toMarket(car.market);
    if (!carMarket) return { fits: false, why: "unknown-market" };
    if (carMarket !== toMarket(book.market)) return { fits: false, why: "wrong-market" };
  }
  // The book's own powertrain (BU-ENG-41). The manual is law: fuel_type cannot tell a PHEV from an HEV, so a book that
  // says プラグインハイブリッド fills only the cars the catalogue derives as phev. A car whose powertrain is not
  // proven is never filled by a book that proves one (fail-closed).
  const wantPowertrain = toPowertrain(book?.powertrain);
  if (wantPowertrain) {
    const carPowertrain = powertrainOfCar(car);
    if (!carPowertrain) return { fits: false, why: "unknown-powertrain" };
    if (carPowertrain !== wantPowertrain) return { fits: false, why: "wrong-powertrain" };
  }
  // The 型式 codes the book prints (BU-ENG-41): a car that carries one of them, or that sits in one of the book's own
  // families, is the book's car. A book with no 型式 table keeps today's rule (no gate).
  const codes = (book?.modelCodes ?? []).map(compactCode).filter(Boolean);
  if (codes.length) {
    const own = compactCode(car.modelCode);
    const families = (book?.families ?? []).map((f) => String(f ?? "").trim()).filter(Boolean);
    const inFamily = Boolean(car.platformId) && families.includes(String(car.platformId));
    if (!(own && codes.includes(own)) && !inFamily) return { fits: false, why: "other-car" };
  }
  return { fits: true, why: "fits" };
}

/** The book's engine is settled: the owner confirmed it, or every car the book may fill has one engine. */
export function engineSettled(book: PlaceBook | null | undefined, cars: PlaceCar[]): boolean {
  if (book?.engineCodes != null) return true;
  const codes = new Set(cars.map((c) => compactCode(c.engineCode)));
  return cars.length > 0 && codes.size === 1 && !codes.has("");
}

// ---------------------------------------------------------------------------
// Powertrain: the kind of car the catalogue derives (BU-ENG-41)
// ---------------------------------------------------------------------------

export const POWERTRAIN_CODES = ["ice", "mhev", "hev", "phev", "erev", "bev", "fcev"] as const;
export type Powertrain = (typeof POWERTRAIN_CODES)[number];

/** "PHEV" / "phev" / "Plug-in Hybrid" → phev; anything else the catalogue does not derive → null (never a guess). */
export function toPowertrain(value: unknown): Powertrain | null {
  const v = flatWords(value == null ? "" : String(value));
  if (!v) return null;
  if (v === "phev" || v === "plugin hybrid" || v === "plug in hybrid") return "phev";
  return (POWERTRAIN_CODES as readonly string[]).includes(v) ? (v as Powertrain) : null;
}

/** A car with an electric drive: a hybrid, a plug-in hybrid, a range extender, a battery car or a fuel-cell car. */
export const ELECTRIC_DRIVE: readonly Powertrain[] = ["hev", "phev", "erev", "bev", "fcev"];

/**
 * The powertrain the car's own row proves: its `powertrain` column when the catalogue derived one (the trigger's
 * seven families), else the same facts read from its fuel and engine words — the shape the tests and an older caller
 * still send.
 */
export function powertrainOfCar(car: PlaceCar): Powertrain | null {
  const own = toPowertrain(car.powertrain);
  if (own) return own;
  const engine = flatWords(car.engineType);
  if (/\bmild\b/.test(engine)) return "mhev";
  const fuel = fuelText(car);
  const words = `${fuel} ${engine}`;
  if (/\b(hydrogen|fuel cell)\b/.test(fuel)) {
    if (/fuel cell/.test(words)) return "fcev";
    // Only a named hydrogen engine is ice; an unnamed hydrogen car is not proven (the catalogue trigger says the same).
    return /hydrogen engine|\bh2 ?ice\b|combustion/.test(engine) ? "ice" : null;
  }
  if (/\belectric\b/.test(fuel) && !/hybrid/.test(fuel)) return "bev";
  if (/\b(hybrid|petrol electric|plugin|plug in|phev|phv|reev|erev)\b|range extender/.test(words) || /\be ?cvt\b/.test(flatWords(car.transmission))) {
    if (/\b(plugin|plug in|phev|phv)\b/.test(words)) return "phev";
    if (/\b(reev|erev)\b|range extender/.test(words)) return "erev";
    return "hev";
  }
  if (/\b(petrol|gasoline|cng|lng|diesel|lpg|e85|e100|flex|compressed natural gas)\b/.test(fuel)) return "ice";
  return null;
}

/** A hybrid / plug-in / range-extender / battery / fuel-cell car: the cars an inverter, PCU or electric motor is on. */
export function isElectricDrive(car: PlaceCar): boolean {
  const pt = powertrainOfCar(car);
  if (pt) return ELECTRIC_DRIVE.includes(pt);
  return isHybridCar(car) || isElectricCar(car) || isHydrogenCar(car);
}

/** A fuel-cell car: the only car an FC stack is on. */
export function isFcevCar(car: PlaceCar): boolean {
  const pt = powertrainOfCar(car);
  if (pt) return pt === "fcev";
  return /\b(hydrogen|fuel cell)\b/.test(fuelText(car));
}

/** A plug-in hybrid (PHV / PHEV): the only car a plug-in / charging figure or remark is for. */
export function isPluginCar(car: PlaceCar): boolean {
  const pt = powertrainOfCar(car);
  if (pt) return pt === "phev";
  return /\b(plugin|plug in|phev|phv)\b/.test(`${fuelText(car)} ${flatWords(car.engineType)}`);
}

/** A hydrogen car, fuel-cell or hydrogen engine alike (the book's 水素 / 圧縮水素ガス / 燃料電池). */
export function isHydrogenCar(car: PlaceCar): boolean {
  return /\b(hydrogen|fuel cell)\b/.test(`${fuelText(car)} ${flatWords(car.engineType)}`);
}

/** An LPG car (the JPN Taxi's 燃料 LPG), whatever its powertrain. */
export function isLpgCar(car: PlaceCar): boolean {
  return /\b(lpg|autogas)\b/.test(fuelText(car));
}

/** A flex-fuel car (E85 / E100 / バイオ混合ガソリン): a petrol engine on a blended fuel. */
export function isFlexCar(car: PlaceCar): boolean {
  return /\b(e85|e100|flex|ethanol)\b/.test(fuelText(car));
}

// ---------------------------------------------------------------------------
// Gearbox
// ---------------------------------------------------------------------------

export type Gearbox = "manual" | "cvt" | "automatic";

/** How a missing vehicle with that gearbox is named. */
export const GEARBOX_NAME: Record<Gearbox, string> = { manual: "MANUAL GEARBOX", cvt: "CVT", automatic: "AUTOMATIC GEARBOX" };
export const GEARBOX_LABEL: Record<Gearbox, string> = { manual: "manual gearbox", cvt: "CVT", automatic: "automatic gearbox" };

export const GEARBOX_WORDS: Record<Gearbox, RegExp> = {
  manual: /\bmanual (transmission|transaxle|gearbox)\b|\bm t\b|\b\d ?mt\b|\bmt\b|\b\d[- ]?speed manual\b/g,
  cvt: /\bmulti ?drive\b|\bcvt\b|\bcontinuously variable( transmission)?\b/g,
  // BU-ENG-45: the Hiace books print the gearbox as `4速オートマチック` / `6速オートマチック`, which the reader writes
  // `4-speed automatic` / `6-speed automatic`; "automatic" alone is a gearbox word here because the remark is a
  // transmission figure. The speeds are read by `gearSpeedsOf` so a 4-speed figure never lands on a 6-speed car.
  automatic: /\bautomatic (transmission|transaxle|gearbox)\b|\ba t\b|\b\d ?at\b|\b\d[- ]?speed automatic\b/g,
};

/** The number of speeds a printed remark names ("4-speed automatic" → 4), or null. */
export function gearSpeedsOf(note: string): number | null {
  const m = /\b(\d)[- ]?speed\b/.exec(note);
  return m ? Number(m[1]) : null;
}

/** The one gearbox a printed remark names (flat lowercase words), or null when it names none or more than one. */
export function gearboxOf(note: string): Gearbox | null {
  const hits = (Object.keys(GEARBOX_WORDS) as Gearbox[]).filter((g) => new RegExp(GEARBOX_WORDS[g].source).test(note));
  return hits.length === 1 ? hits[0] : null;
}

/**
 * Whether a catalogue gearbox ("6MT/CVT", "eCVT", "9HAT") includes this kind. A hybrid's e-CVT is not a CVT.
 * "Automatic transmission" in a maker's book means every gearbox that is not a manual — a Toyota book calls its
 * CVT an automatic (review §6.3: the C-HR 2017 book's CVT fluid ticked 0 cars).
 */
export function hasGearbox(transmission: string | null | undefined, gearbox: Gearbox): boolean {
  const t = String(transmission ?? "").toLowerCase().trim();
  if (!t) return false;
  const manual = /(^|[^a-z])\d*mt\b|manual/.test(t);
  if (gearbox === "manual") return manual;
  if (gearbox === "cvt") return /cvt|multi/.test(t.replace(/\be-?cvt\b/g, " "));
  return /(^|[^a-z])\d*h?at\b|automatic|\bdct\b|\d+dct|dsg/.test(t);
}

/**
 * The gearbox kinds one catalogue column names. Most cars record one ("4AT", "CVT", "5MT"); a version that came with
 * both records both ("AT / MT", "4AT / MT", "CVT / 5MT") — that is the whole cause of S5: the Townace / Liteace 2008
 * book's "Manual transmission, 4WD" 2.4 L and "Automatic transmission" 4.8 L ticked all 8 cars, because each car's own
 * column answers yes to both words. `hasGearbox` still answers "does the column include it" (unchanged); placement uses
 * this to see that the car is not ONE gearbox, so a gearbox word cannot prove which figure is its own.
 */
export function gearboxKindsOf(transmission: string | null | undefined): Gearbox[] {
  const kinds = (["manual", "cvt", "automatic"] as Gearbox[]).filter((g) => hasGearbox(transmission, g));
  // BU-ENG-78: an automated manual ("5MT/AMT", "6AMT") is the automatic-shift gearbox of the same column. `hasGearbox`
  // keeps its own, narrower meaning (an AMT is not a torque-converter automatic for the fluid rule); this function
  // answers only "how many gearbox kinds does the column name", so a multi-gearbox column is visible.
  if (!kinds.includes("automatic") && /\b\d*\s*amt\b/.test(String(transmission ?? "").toLowerCase())) kinds.push("automatic");
  return kinds;
}

/** Whether the placement rule's own test puts this car under that gearbox word (the CVT-as-automatic reading kept). */
function carTakesGearbox(car: PlaceCar, gearbox: Gearbox): boolean {
  return gearbox === "automatic" ? automaticCars([car]).length > 0 : hasGearbox(car.transmission, gearbox);
}

/**
 * The cars an "Automatic transmission" line is for: the real automatics (AT, DCT) when the scope has any. A Toyota
 * book calls its CVT an "automatic" (C-HR 2017, 28 Nov), so only when no car in scope has a real automatic does the
 * line go on the cars with any gearbox that is not a manual. A model with a 4AT and a CVT never gets the AT fluid on
 * its CVT cars (code review 29 Nov).
 *
 * BU-ENG-49: a hybrid's e-CVT is not a petrol car's automatic gearbox. The Raize book prints its gearboxes as two
 * parts — `オートマチックトランスミッション` (the petrol cars' CVT fluid FE, p.610) and `ハイブリッドトランスミッション`
 * (the hybrid transaxle's ATF WS, same page) — so when the scope holds a car with a gearbox that is not a hybrid's
 * e-CVT, the automatic-transmission figure is that car's and never the hybrid's. Only a scope of nothing but e-CVT
 * hybrids keeps the line on them: there the book's only gearbox is the hybrid's own.
 */
function automaticCars(cars: PlaceCar[]): PlaceCar[] {
  const real = cars.filter((v) => hasGearbox(v.transmission, "automatic"));
  if (real.length) return real;
  const notManual = cars.filter((v) => {
    const parts = String(v.transmission ?? "").toLowerCase().split(/[\/,+]| or /).map((p) => p.trim()).filter(Boolean);
    return parts.some((p) => !/(^|[^a-z])\d*mt\b|manual/.test(p));
  });
  const notHybrid = notManual.filter((v) => !/\be ?cvt\b/.test(flatWords(v.transmission)));
  return notHybrid.length ? notHybrid : notManual;
}

/**
 * The remark Roam places a value by. A gearbox fluid whose own name says its gearbox ("Toyota Genuine CVT Fluid FE",
 * "Manual Transmission Gear Oil") is for that gearbox even when the reader dropped the table heading ("Multidrive").
 *
 * Step 5b item 2: a bulb's own printed note is part of its remark. The book prints one lamp per system ("12V
 * (gasoline/LPG)", "24V (diesel)") and per lamp type (halogen / LED / discharge), so those words narrow the cars and
 * name the lamp's option exactly like the row's label does.
 */
export function placingRemark(kind: string, key: string, appliesTo: string | null, value: unknown): string | null {
  if (kind === "bulb") {
    const v = (value ?? {}) as { grade_note?: unknown; printed_name?: unknown };
    const note = String(v.grade_note ?? "").trim();
    const printedName = String(v.printed_name ?? "").trim();
    const parts = [appliesTo, note, printedName].map((x) => String(x ?? "").trim()).filter(Boolean);
    const uniq: string[] = [];
    for (const p of parts) if (!uniq.some((u) => u.toLowerCase() === p.toLowerCase())) uniq.push(p);
    return uniq.length ? uniq.join(", ") : null;
  }
  if (kind !== "fluid" || !/^transmission_fluid/.test(key)) return appliesTo;
  // The book's own gearbox words count here too (`A/T車`, `A車`, `M車` — BU-ENG-38).
  if (gearboxOf(flatWords(canonicalRemarkWords(appliesTo)))) return appliesTo;
  const v = value as { value?: unknown; also?: unknown } | null;
  const words = flatWords([v?.value, ...(Array.isArray(v?.also) ? v.also : [])].map((x) => String(x ?? "")).join(" "));
  const hint = /\bcvt\b|\bmulti ?drive\b/.test(words)
    ? "Multidrive"
    : /\bmanual (transmission|transaxle|gearbox)\b|\bmt gear oil\b/.test(words)
    ? "Manual transmission"
    : null;
  if (!hint) return appliesTo;
  return appliesTo ? `${hint}, ${appliesTo}` : hint;
}

// ---------------------------------------------------------------------------
// Engine codes and parts of the car
// ---------------------------------------------------------------------------

/**
 * A standard a fluid or fuel must meet ("EN228", "ISO4925", "DIN51524", "JISK2234"), never an engine. Short codes
 * stay engines (Subaru EN07).
 */
const STANDARD_CODE = /^(en\d{3,}|iso\d{3,}|din\d{3,}|jis[a-z]\d{3,}|sae[a-z]?\d{3,}|astm[a-z]?\d+|mil[a-z]?\d{3,})/;

/**
 * A word shaped like an engine code but naming something else: a seat count or a gearbox's speeds (`3-seater`,
 * `4-speed`, `6-door`). BU-ENG-45: the Hiace books print `3 / 6 / 9 人乗り` and `4速` / `6速`, and reading `3-seater`
 * as an engine code is what made those rows ask for a "3-SEATER" car the catalogue can never have.
 */
const NOT_ENGINE = /^\d+[- ]?(speed|seater|seat|door|doors|wd|person|persons|passenger|passengers)$/;

/**
 * 6 Dec Batch B (B3): a load or a tyre size is never an engine either. `100kg or more load` is a load class, and
 * `185/55R16` splits at the slash into `55R16`; both made rows ask for a "100KG" / "55R16" car the catalogue can never
 * have. Tested on the compacted word.
 */
const NOT_ENGINE_SIZE = /^(\d+(kg|kgs|lb|lbs)|\d{2,3}z?r\d{2}c?)$/;

/** The engine codes as the page prints them ("1KR-VET"), without fluid or fuel standards. */
export function printedEngineCodes(appliesTo: string | null | undefined): string[] {
  return String(appliesTo ?? "")
    .split(/[\s,;:/()]+/)
    .map((w) => w.replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, ""))
    .filter((w) => {
      const c = compactCode(w);
      return c.length >= 4 && /[a-z]/.test(c) && /\d/.test(c) && !STANDARD_CODE.test(c) && !NOT_ENGINE.test(w.trim()) && !NOT_ENGINE_SIZE.test(c);
    });
}

/** Engine-code-like words of a printed remark, compacted ("1krvet"). */
export function engineCodesIn(appliesTo: string | null | undefined): string[] {
  return printedEngineCodes(appliesTo).map(compactCode);
}

/**
 * An engine code as the books print it, in a tyre / bulb label: `1NZ-FE`, `2ZR-FXE`, `M20A-FXS` (BU-ENG-46). A code
 * has a letter AND a digit in its family part and only letters after the hyphen, so a size is never one: `18-inch` and
 * `4-speed` have no letter before the hyphen, and `185R14C-8PR` has a digit after it. A family with no digit (`KF-VE`)
 * is recognised by the car's own code instead — the same BU-ENG-37 rule as `engineCodesNamed`, below.
 */
export function engineCodesInLabel(printed: string | null | undefined, cars: PlaceCar[]): string[] {
  const codes: string[] = [];
  const family = /^([0-9a-z]{2,4})-([a-z]{2,4})$/i;
  for (const word of String(printed ?? "").split(/[^a-z0-9-]+/i)) {
    const m = family.exec(word);
    if (!m || !/[a-z]/i.test(m[1]) || !/\d/.test(m[1])) continue;
    const code = compactCode(word);
    if (!codes.includes(code)) codes.push(code);
  }
  const carried = new Set(cars.map((v) => compactCode(v.engineCode)).filter(Boolean));
  for (const word of String(printed ?? "").split(/[^a-z0-9-]+/i)) {
    const code = compactCode(word);
    if (code && carried.has(code) && !codes.includes(code)) codes.push(code);
  }
  return codes;
}

/**
 * The engine codes a remark names to leave out: `Except 2NR-FKE engine vehicles`, `without 1NZ-FE`, `1NZ-FE以外`.
 * BU-ENG-46 keeps the owner's guard: such a remark excludes that engine and keeps every other car, so it must never be
 * read as "only that engine". The exclusion word has to sit in the same clause as the code (no comma between), so
 * `Except turbo, 1NZ-FE` still names 1NZ-FE and `FR, except Just Low` excludes no engine.
 */
export function engineCodesExcluded(printed: string | null | undefined): string[] {
  const pattern = /\b(?:except|other than|without|excluding)\s+(?:the\s+)?(?:[a-z0-9.]+\s+){0,3}?([0-9a-z]{2,4})-([a-z]{2,4})\b/gi;
  const codes: string[] = [];
  const text = String(printed ?? "");
  for (const m of text.matchAll(pattern)) {
    if (!/[a-z]/i.test(m[1]) || !/\d/.test(m[1])) continue;
    const code = compactCode(`${m[1]}-${m[2]}`);
    if (!codes.includes(code)) codes.push(code);
  }
  return codes;
}

/** The remark with every "except <engine>" phrase taken out: what is left names the other cars. */
function withoutExcludedEngines(printed: string): string {
  return String(printed ?? "")
    .replace(/\b(?:except|other than|without|excluding)\s+(?:the\s+)?(?:[a-z0-9.]+\s+){0,3}?[0-9a-z]{2,4}-[a-z]{2,4}\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The engine codes a remark names, compacted: the codes `engineCodesIn` reads (each needs a digit in the family) plus
 * any code the cars in scope actually carry, written whole in the remark. Toyota's KF engines have no digit in the
 * family (`KF-VE`, `KF-VET`), so the cars' own codes are the proof that the remark names an engine (BU-ENG-37: the
 * 2021-12 Pixis Van's `KF-VET` figure ticks its turbo cars and never its `KF-VE` ones).
 */
export function engineCodesNamed(printed: string | null | undefined, cars: PlaceCar[]): string[] {
  const codes = engineCodesIn(printed);
  const carried = new Set(cars.map((v) => compactCode(v.engineCode)).filter(Boolean));
  if (!carried.size) return codes;
  for (const word of String(printed ?? "").split(/[^A-Za-z0-9-]+/)) {
    const code = compactCode(word);
    if (code && carried.has(code) && !codes.includes(code)) codes.push(code);
  }
  return codes;
}

export type CarPart = "engine" | "electric_drive" | "fuel_cell" | "turbo" | "transfer" | "neutral";

/**
 * "Part of the car" words (review §5.3): the remark says which part a fluid is for, not which car. An electric-drive
 * part ("Power control unit", "inverter", "electric motor", "rear electric motor") is on every car with an electric
 * drive — hev, phev, erev, bev, fcev — and never on a petrol car or a mild hybrid (BU-ENG-41); an FC stack is on a
 * fuel-cell car only; an intercooler only on turbo cars, a transfer only on 4WD cars; "Gasoline engine", "Transaxle",
 * "Differential" are on every car the book covers.
 *
 * BU-ENG-44 follow-up: the Harrier books print the same parts as `Motor and inverter` and `Rear motor transaxle
 * (fluid)` (Harrier Hybrid 2012 p.512). Both are electric-drive words; the rear motor is the E-Four's, so a rear-motor
 * figure goes on a 4WD electric-drive car only (tickVersions).
 */
export const PART_WORDS: Array<{ part: CarPart; words: RegExp }> = [
  { part: "fuel_cell", words: /\b(fuel ?cell ?(stack|module)|fc ?stack)\b/g },
  {
    part: "electric_drive",
    // BU-ENG-65: the traction battery is an electric-drive part too. The RAV4 PHEV 2026 book's own table heads it
    // `駆動用電池` (PDF p.622) and the reader saved the row as "Drive battery coolant"; `traction battery` is the same
    // part's English name. Never on a petrol car or a mild hybrid, exactly like the motor and the PCU.
    words: /\b(rear (electric )?motor( transaxle)?( fluid)?|(electric )?motor and inverter|power control unit|pcu|inverter( with converter)?|electric (drive |traction )?motor|motor generator|drive battery( coolant)?|traction battery( coolant)?|hybrid (system|transaxle|battery))\b/g,
  },
  { part: "turbo", words: /\b(intercooler|inter cooler|charge air cooler)\b/g },
  { part: "transfer", words: /\b(transfer( case)?|rear differential|propeller shaft)\b/g },
  { part: "engine", words: /\b(gasoline|petrol|diesel)? ?engine( coolant| oil| cooling system)?\b/g },
  { part: "neutral", words: /\b(e ?axle( ev transaxle)?|transaxle|front differential|differential|brake( system)?|clutch|power steering|washer)\b/g },
];

/** The parts a remark names, and what is left once they are taken out. */
export function remarkTargets(note: string): { parts: CarPart[]; rest: string } {
  let rest = note;
  const parts: CarPart[] = [];
  for (const p of PART_WORDS) {
    if (new RegExp(p.words.source).test(rest)) {
      parts.push(p.part);
      rest = rest.replace(p.words, " ");
    }
  }
  return { parts, rest: rest.replace(/\s+/g, " ").trim() };
}

function carWords(car: PlaceCar): string {
  return flatWords([car.label, car.drivetrain, car.engineType, car.engineCode, car.trim].filter(Boolean).join(" "));
}

function isHybrid(car: PlaceCar): boolean {
  return /hybrid/.test(flatWords(car.engineType)) || /\be ?cvt\b/.test(flatWords(car.transmission));
}

function isTurbo(car: PlaceCar): boolean {
  return /turbo/.test(flatWords(car.engineType)) || (!isHybrid(car) && /turbo/.test(carWords(car)));
}

function isDiesel(car: PlaceCar): boolean {
  return /\bdiesel\b/.test(carWords(car));
}

function is4wd(car: PlaceCar): boolean {
  return /\b4wd\b|\bawd\b|four wheel/.test(carWords(car));
}

/**
 * A rear-driven car (BU-ENG-45): the catalogue's own `FR` / `RWD` word, or its coarse `2WD` — that word does not say
 * which wheels are driven, and the live rear-drive cars carry it (BU-ENG-36/42 already read it that way). A `FWD` / `FF`
 * car is never rear-driven.
 */
function isRearDrive(car: PlaceCar): boolean {
  const words = carWords(car);
  if (/\bfwd\b|\bff\b|front wheel/.test(words)) return false;
  return /\bfr\b|\brwd\b|rear wheel/.test(words) || flatWords(car.drivetrain) === "2wd";
}

// ---------------------------------------------------------------------------
// Fuel
// ---------------------------------------------------------------------------

export type FuelKind = "cng" | "diesel" | "petrol" | "hybrid" | "plugin" | "electric" | "fcev" | "hydrogen" | "lpg" | "flex";

/**
 * The fuel words a manual prints (owner rule, BU-ENG-21; BU-ENG-41 adds the electric ones): CNG車 / ＣＮＧ車 /
 * 圧縮天然ガス, ガソリン車, ディーゼル車, ハイブリッド車, プラグインハイブリッド車 / PHV, 電気自動車, 燃料電池車 /
 * 水素, LPG, エタノール / E85, and the English the reader writes. Read on flat lowercase words, so the caller turns
 * the Japanese into these words first (canonicalFuelWords).
 *
 * The more specific word wins: プラグインハイブリッド is a plug-in hybrid and ticks only phev cars, never every hybrid;
 * "fuel cell" is a fuel-cell car and is read before the plain hydrogen word; "electric motor" / "electric drive" are
 * part words (PART_WORDS), never a fuel.
 */
export const FUEL_WORDS: Array<{ fuel: FuelKind; words: RegExp }> = [
  { fuel: "cng", words: /\b(cng|compressed natural gas)\b/g },
  { fuel: "diesel", words: /\bdiesel\b/g },
  { fuel: "fcev", words: /\bfuel ?cell\b(?! ?(stack|module))/g },
  { fuel: "hydrogen", words: /\bhydrogen\b/g },
  { fuel: "plugin", words: /\b(plug[- ]?in hybrid|plug[- ]?in|phev|phv)\b/g },
  {
    fuel: "electric",
    words: /\belectric\b(?! (motor|drive|traction|parking|power|windows?|sliding|tailgate|a\/c|heater|fan|water|rear|seat))/g,
  },
  { fuel: "lpg", words: /\b(lpg|autogas)\b/g },
  { fuel: "flex", words: /\b(e85|e100|flex(?:ible)? fuel)\b/g },
  { fuel: "hybrid", words: /\bhybrid\b/g },
  { fuel: "petrol", words: /\b(gasoline|petrol)\b/g },
];

/** "Except hybrid", "without diesel": a fuel word that takes the cars away, not toward. */
const FUEL_EXCEPT =
  /\b(except|without|non|other than)( the)? (cng|diesel|hybrid|petrol|gasoline|plug-in hybrid|plug-in|phev|phv|electric|hydrogen|fuel cell|lpg)\b/g;

/** A "hybrid" that names a part ("hybrid system", "power control unit") is a part word, never a fuel (review §5.3). */
const HYBRID_PART =
  /\b(power control unit|pcu|inverter( with converter)?|hybrid (system|transaxle|battery)|electric (drive |traction )?motor|rear (electric )?motor|motor generator|fuel ?cell ?(stack|module))\b/i;

/**
 * The book's Japanese fuel words in the English the rule reads: ＣＮＧ車 → CNG, ガソリン車 → petrol, ハイブリッド車 →
 * hybrid, ディーゼル車 → diesel, 圧縮天然ガス → CNG; and, since BU-ENG-41, プラグインハイブリッド / ＰＨＶ →
 * plug-in hybrid, 電気自動車 → electric, 燃料電池 / 水素 → hydrogen (a fuel cell), ＬＰＧ → LPG, エタノール → flex.
 * NFKC turns the full-width words into ASCII first.
 */
export function canonicalFuelWords(printed: string | null | undefined): string {
  return String(printed ?? "")
    .normalize("NFKC")
    // The book's own note about its wording (`ハイブリッド車特有の語句はガソリン車特有の語句の後ろに…`) names both kinds but
    // is no car kind at all: it is read as the two fuels before the car-kind words below (BU-ENG-48).
    .replace(/ガソリン車特有/g, " petrol ")
    .replace(/ハイブリッド車特有/g, " hybrid ")
    .replace(/圧縮水素ガス|水素/g, " hydrogen ")
    .replace(/燃料電池/g, " fuel cell ")
    .replace(/プラグインハイブリッド|プラグイン ?ハイブリッド/g, " plug-in hybrid ")
    .replace(/電気自動車/g, " electric ")
    .replace(/圧縮天然ガス|天然ガス/g, " CNG ")
    .replace(/ハイブリッド/g, " hybrid ")
    .replace(/ディーゼル/g, " diesel ")
    // BU-ENG-48: `ガソリン車` names the petrol CAR, not the fuel. A book written for both kinds of car splits its figures
    // between `ガソリン車` and `ハイブリッド車` (the Raize's radiator table, its fuel table), so the petrol car's figure
    // is never the hybrid's. `ガソリン` alone stays plain petrol, which keeps a hybrid's petrol engine.
    .replace(/ガソリン車/g, " petrol car ")
    .replace(/ガソリン/g, " petrol ")
    // The Japanese `車` after a fuel word is the car kind, exactly as `ガソリン車` is: `ハイブリッド車` → "hybrid car".
    // Not `車両` / `車検` (the book's words for "vehicle" and "inspection"): those are not a car kind.
    .replace(/(hybrid|petrol|diesel|electric|plug in hybrid)\s*車(?!両|検|種|台|内|外|名|型)/g, "$1 car")
    .replace(/エタノール/g, " flex fuel ")
    .replace(/LPG/gi, " LPG ");
}

/**
 * The book's own Japanese words for the *kind of car* a remark names, in the English the rule reads: `ターボ車` →
 * turbo, `ターボ車以外` / `ターボ車を除く` → except turbo, `４ＷＤ車` / `四輪駆動` → 4WD, `２ＷＤ車` / `後輪駆動` → 2WD,
 * on top of the fuel words above (BU-ENG-37). The 2021-12 Pixis Van table prints `2WD 車（後輪駆動）` and
 * `4WD 車（4 輪駆動）`, and its service pages print `ターボ車以外` / `ターボ車`; a remark handed over in Japanese must
 * still tick only the cars it names, never the whole book.
 *
 * BU-ENG-38: the same books print the gearbox as `A/T車` / `M/T車` (2011 p.255-256, 2018/2020 p.323-324), and the
 * reader also wrote the short `A車` / `M車`. Both are the gearbox word, never a car word, so they become the English
 * the gearbox branch already reads. `T車` / `T/M` are deliberately absent: they are not words these books print (the
 * reader's truncation of `A/T車` / `M/T車`), and on the live rows they carry two different rows' figures, so the rule
 * must ask rather than guess a gearbox for them.
 */
export function canonicalRemarkWords(printed: string | null | undefined): string {
  // BU-ENG-49: the book's own gearbox part names. `オートマチックトランスミッション` is the petrol cars' automatic
  // gearbox (the Raize book's CVT fluid FE, p.610 / printed p.606) and `ハイブリッドトランスミッション` is the hybrid's
  // own transaxle part (its ATF WS, same page). They are read BEFORE the fuel words, because `ハイブリッド` inside the
  // second one would otherwise become the plain hybrid fuel and the part name would be lost. The reader writes the
  // second one in English as "Hybrid transmission" (live rows): it is the same part, so it is read as the same words.
  const parts = String(printed ?? "")
    .normalize("NFKC")
    .replace(/ハイブリッドトランスミッション/g, " hybrid transaxle ")
    .replace(/オートマチックトランスミッション/g, " automatic transmission ")
    .replace(/\bhybrid transmission\b/gi, " hybrid transaxle ");
  return canonicalFuelWords(parts)
    // The book's own electric-drive words (BU-ENG-41): リヤ電動モーター is the rear motor of a PHEV/4WD, and FC
    // スタック is the fuel-cell stack. Neither is a car's fuel, so they become the part words the rule reads.
    .replace(/燃料電池スタック/g, " fuel cell stack ")
    .replace(/FC ?スタック/g, " FC stack ")
    .replace(/リヤ電動モーター|電動モーター/g, " electric motor ")
    // BU-ENG-65: the traction battery's own Japanese names (`駆動用電池` / `駆動用バッテリー`) are an electric-drive
    // part, never a fuel.
    .replace(/駆動用電池|駆動用バッテリー/g, " drive battery ")
    .replace(/インバーター/g, " inverter ")
    .replace(/パワーコントロールユニット/g, " power control unit ")
    // BU-ENG-46: the book's own `<engine>以外` / `<engine>を除く` is an "except <engine>" line, so the engine is left out
    // exactly as the English wording does (the Corolla books print `2NR-FKEエンジン車以外`).
    .replace(/([0-9a-z]{2,4}-[a-z]{2,4})[^\s,;]{0,8}?(?:以外|を除く|をのぞく)/gi, " except $1 ")
    .replace(/A\/T車?/gi, " automatic transmission ")
    .replace(/M\/T車?/gi, " manual transmission ")
    .replace(/A車/g, " automatic transmission ")
    .replace(/M車/g, " manual transmission ")
    // The reader sometimes drops the slash (`Except turbo, AT`). Only the upper-case token is a gearbox: a lower-case
    // "at" is an English word.
    .replace(/\bAT\b/g, " automatic transmission ")
    .replace(/\bMT\b/g, " manual transmission ")
    .replace(/ターボ車?(を除く|以外)/g, " except turbo ")
    .replace(/ターボ/g, " turbo ")
    // BU-ENG-73: the Yaris books print "AWD (4-wheel drive)"; "4-wheel" flattened to "4 wheel" and read as a kind of
    // car no family has, so the figure waited even with MXPA15 in scope.
    .replace(/\b4[- ]?wheel[- ]drive\b/gi, " 4WD ")
    .replace(/4WD/g, " 4WD ")
    .replace(/2WD/g, " 2WD ")
    .replace(/四輪駆動|4\s*輪駆動/g, " 4WD ")
    .replace(/後輪駆動/g, " rear wheel drive ")
    .replace(/前輪駆動/g, " front wheel drive ")
    // The book's own body words (BU-ENG-39): the Lite Ace / Town Ace 型式 table prints `バン` / `トラック`, and its
    // service pages tag a figure with them. ミニバン before バン, or "minivan" would read as "mini van".
    .replace(/ミニバン/g, " minivan ")
    .replace(/ワゴン/g, " station wagon ")
    .replace(/トラック/g, " truck ")
    .replace(/バン/g, " van ")
    .replace(/セダン/g, " sedan ")
    .replace(/ハッチバック/g, " hatchback ");
}

// ---------------------------------------------------------------------------
// The body a printed remark names (BU-ENG-39)
// ---------------------------------------------------------------------------

/**
 * The catalogue's body types in the words the rule reads. A body is a part of the car, not a version: the Lite Ace /
 * Town Ace book prints one 型式 table for the van (`バン`) and the truck (`トラック`), and its service pages tag a
 * figure "Van, full load" or "Truck, light load". The manual is law, so a truck figure never goes on a van.
 */
export const BODY_KINDS = ["van", "minivan", "truck", "wagon", "bus", "suv", "sedan", "hatchback", "coupe", "convertible"] as const;
export type BodyKind = (typeof BODY_KINDS)[number];

const BODY_WORDS: Array<{ kind: BodyKind; words: RegExp }> = [
  { kind: "minivan", words: /\bmini ?van\b|\bmpv\b/g },
  { kind: "van", words: /\bvan\b/g },
  { kind: "truck", words: /\btruck\b|\bpick ?up\b|\bute\b/g },
  { kind: "wagon", words: /\bstation wagon\b|\bestate car\b|\bwagon\b/g },
  { kind: "bus", words: /\bbus\b|\bminibus\b|\bcoaster\b/g },
  { kind: "suv", words: /\bsuv\b|\bcrossover\b/g },
  { kind: "sedan", words: /\bsedan\b|\bsaloon\b/g },
  { kind: "hatchback", words: /\bhatchback\b|\bhatch\b/g },
  { kind: "coupe", words: /\bcoupe\b/g },
  { kind: "convertible", words: /\bconvertible\b|\bcabriolet\b/g },
];

/** One body kind from a catalogue `body_type` word, or null when it names none Roam knows. */
export function bodyKindOf(bodyType: string | null | undefined): BodyKind | null {
  const text = flatWords(bodyType);
  if (!text) return null;
  for (const b of BODY_WORDS) if (new RegExp(b.words.source).test(text)) return b.kind;
  return null;
}

/** The body kinds a printed remark names (flat lowercase English, after canonicalRemarkWords), in kind order. */
export function bodiesNamed(note: string | null | undefined): BodyKind[] {
  const text = String(note ?? "");
  return BODY_KINDS.filter((k) => {
    const b = BODY_WORDS.find((x) => x.kind === k);
    return b ? new RegExp(b.words.source).test(text) : false;
  });
}

/** Every body word in one expression, to take the body out of a remark before the rest is read. */
const BODY_ALL_WORDS = new RegExp(BODY_WORDS.map((b) => b.words.source).join("|"), "gi");

/**
 * The words that describe the *figure*, not the car (BU-ENG-38): `including transfer` / `including transmission`
 * say what the quantity covers, and `Except above` is the row's own qualifier. They narrow nothing, so they are
 * taken out before the remark is placed — but never off the row: `applies_to` keeps them so the check screen still
 * shows "As printed: A/T, 2WD".
 *
 * BU-ENG-75 (3 Dec 2026, docs/manuals-self-running-audit.md S1): `drain`, `total capacity`, `cold-weather
 * specification` and `with / without rear heater` are NOT stripped here any more. The first two are the quantity the
 * figure is (see `quantityOf`, below); the last two are options of the car, and stripping them is what put the
 * HiAce's 13.2 L "with rear heater" and 11.2 L "without rear heater" coolant on the same five cars. A word left over
 * now makes the value wait ("the page says ... Roam cannot tell which cars that is"), never fall back to every car.
 *
 * BU-ENG-39 adds the load condition of a tyre figure (`Van, full load` / `Truck, light load`): it says how heavily the
 * car is loaded, not which car, so the body word alone decides the section.
 */
export const FIGURE_WORDS =
  /\b(including transfer|including transmission|incl\.? transfer|incl\.? transmission|except above|(?:light|full|half)[- ]load(?:ed)?|fully loaded|unladen|laden)\b/gi;

/** A printed remark with only its figure wording taken out (what placement reads); the row keeps the original. */
export function withoutFigureWords(printed: string | null | undefined): string {
  return String(printed ?? "").replace(FIGURE_WORDS, " ").replace(/\s+/g, " ").trim();
}

/**
 * BU-ENG-76: the quantity a figure is, when the page names one. A gearbox / transfer / differential table prints the
 * same part twice — the drain (refill) capacity and the total (dry) capacity (`drain` / `total capacity`, `(drain)`),
 * the Pixis Van's transfer oil 1.7 L against 4.6 L. These are two quantities of one part, not two cars.
 *
 * `drain` is the capacity Roam's `*_capacity_l` key holds (what a technician refills), so it is read and taken out of
 * the remark like a body word. `total capacity` is the dry fill, which Roam has no key for: that value waits with a
 * note naming it (S2: "each gets its own key, or waits if Roam has no key for it").
 */
const DRAIN_WORDS = /\b(drain(?:ed|age)?|refill(?: capacity)?)\b/i;
const TOTAL_FILL = /\btotal (?:capacity|fill)\b|\bdry (?:capacity|fill)\b|\boverhaul fill\b/i;

/** Why a total-capacity figure waits: it is a different quantity from the one Roam's capacity key holds. */
export const TOTAL_FILL_NOTE =
  "The page prints this as the total (dry) capacity, which Roam has no key for - its capacity key holds the drain (refill) figure - so no car is ticked. Choose the cars.";

/** Why a front-differential figure waits: Roam has one differential key, and it is the rear one. */
export const FRONT_DIFFERENTIAL_NOTE =
  "The page prints this for the front differential, and Roam's differential key is the rear one, so no car is ticked. Choose the cars.";

/**
 * BU-ENG-80 (S1b, docs/manuals-self-running-audit.md §0 "Leak left"): a car option no catalogue column records. When
 * one of these words is left in a remark the value waits — whichever branch placed the cars (an engine code, turbo, a
 * hybrid, a gearbox, a body or a drive word). The same list routes a tyre / bulb label through the placement rule
 * instead of the whole book, because "With rear wiper" is not every car of the book.
 *
 * The 22 live rows this closes: Pixis Van "Automatic transmission, with rear heater, turbo" 6.1 L, "Except turbo, A/T
 * (6.1 with rear heater)" 5.7 L (the bracket holds a second figure), HiAce "2TR-FE, with rear heater" 14 L, and the
 * Prius tyre rows "With rear wiper, standard tyre".
 */
export const OPTION_WORDS =
  /\b(rear heater|rear wiper|rear window wiper|cold[- ]?weather( specification)?|cold[- ]?climate( specification)?|rear a\/?c|rear air conditioning|air conditioning|lsd|limited slip( differential)?|differential lock|power heater|sunroof|moon ?roof|lamp type|halogen|led|discharge|hid|xenon)\b/i;

/** Why a value waits when the page prints a second figure in brackets for an option. */
export const SECOND_FIGURE_NOTE =
  'The page prints a second figure in brackets for an option ("(6.1 with rear heater)"), so which figure this row carries is not proved. Choose the cars.';

/**
 * Step 4c / C4c-1: the sentence a value waits with when the page names a condition Roam does not know for this
 * figure ("a rear wiper" on a tyre). The value is kept, never guessed onto a car.
 */
export function unknownConditionNote(printed: string | null | undefined, condition: string): string {
  return `The page says "${String(printed ?? "").trim()}" and Roam does not know the condition "${condition}" for this figure, so no car is ticked. Choose the cars.`;
}

/**
 * Step 4c / C4c-1/C4c-3: the condition words the page printed, as the one shared mapping read them (the caller's
 * `conditionOf` in packages/vehicle-catalog-core/src/specCondition.ts, mirrored for the edge). This file stays
 * import-free so the edge copy stays exact, so the mapping is handed in, never imported here.
 *
 * `note` is `<code>` when the figure is the option, `!<code>` when "without / except" makes it the base one, and
 * `?<code>` when Roam knows the word but it cannot qualify this figure's key.
 */
export type PlaceCondition = {
  note: string;
  /** The remark with every condition word taken out: the rest of it still places the cars. */
  stripped: string | null;
  /** For a drive / gearbox / turbo / fuel word: the cars whose own row names the opposite figure (never this figure's). */
  otherCars?: string[];
  /** C4c-10: said instead of "Roam cannot tell which cars" when the narrowing left no car at all. */
  noCarsNote?: string;
};

/** The codes a condition note names (its parts, without the `!` / `?` flags): `a+!b` → `a`, `b`. */
function conditionNoteCodes(note: string | null | undefined): string[] {
  const t = String(note ?? "").replace(/^\?/, "");
  if (!t) return [];
  return t.split("+").map((part) => part.replace(/^[!?]/, "")).filter(Boolean);
}

/**
 * Whether the note names a condition the value may carry (an option or a base one), and its option word: the last part
 * of the note (the mapping writes the narrowing words first, then the one option word). Null when the value waits or
 * when the note only says "without" (the figure is the car's base value).
 */
export function conditionCodeOf(note: string | null | undefined): string | null {
  const t = String(note ?? "");
  if (!t || t.startsWith("?")) return null;
  const last = t.split("+").pop() ?? "";
  if (!last || last.startsWith("!") || last.startsWith("?")) return null;
  return last;
}

/** A second figure printed in brackets for an option: "A/T (6.1 with rear heater)", "(5.8 with rear A/C)". */
const BRACKET_CLAUSE = /[（(]([^）)]*)[）)]/g;

/**
 * Whether the remark as printed carries a second figure in brackets for an option (S1b). Both halves are needed: a
 * decimal figure (a capacity always prints one) AND one of `OPTION_WORDS`. A bracket that names the car instead —
 * `1NZ-FNE（1.5L CNG）`, `Van, loaded (1.5L gasoline FF AT)` — is the page's own description of the car, not a second
 * figure, so it keeps placing.
 */
export function hasSecondFigure(printed: string | null | undefined): boolean {
  for (const m of String(printed ?? "").matchAll(BRACKET_CLAUSE)) {
    if (/\d+\.\d+/.test(m[1]) && OPTION_WORDS.test(m[1])) return true;
  }
  return false;
}

/** The remark with the engine codes it names taken out — what is left still has to be checked (S1b). */
function withoutEngineCodes(note: string, codes: string[]): string {
  const set = new Set(codes.map(compactCode));
  const words = note.split(" ").filter(Boolean);
  const kept: string[] = [];
  for (let i = 0; i < words.length; i += 1) {
    let take = 0;
    // `flatWords` splits a printed code ("2TR-FE" -> "2tr fe"), so a code is a run of up to three words.
    for (let n = 1; n <= 3 && i + n <= words.length; n += 1) {
      if (set.has(compactCode(words.slice(i, i + n).join("")))) {
        take = n;
        break;
      }
    }
    if (take) i += take - 1;
    else kept.push(words[i]);
  }
  return kept.join(" ").trim();
}


/** A key about a differential: its "Front" / "Rear" remark names the differential, not a car (BU-ENG-38). */
export function isDifferentialKey(key: string | null | undefined): boolean {
  return /^differential/i.test(String(key ?? ""));
}

/**
 * Step 5b item 5: the position word a tyre row's own label repeats from its key ("Front" on `tyre:front`,
 * "Rear, normal" on `tyre:rear`). The key already says which wheel the figure is for, so the word names the row, never
 * a car, and it is dropped before the label is placed.
 */
export function withoutOwnTyrePosition(kind: string, key: string, printed: string | null | undefined): string | null {
  const s = String(printed ?? "").trim();
  const k = String(key ?? "").toLowerCase().trim();
  if (kind !== "tyre" || !s || (k !== "front" && k !== "rear" && k !== "spare")) return printed ?? null;
  const left = s
    .replace(new RegExp(`(^|[\\s,(/])${k}(?=$|[\\s,)/])`, "gi"), " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;]+|[\s,;]+$/g, "")
    .trim();
  return left ? left : null;
}

/**
 * BU-ENG-76: one key holds one system. Two systems under one key are what made 1,843 car + key pairs carry two
 * "likely" values from one book: the engine's coolant against the power control unit's, a front differential against
 * the rear one, a drain capacity against the total fill, brake fluid against clutch fluid, and a power-steering
 * figure under the washer's key.
 *
 * The keys this returns already exist in the live `spec_key` table (`hybrid_coolant_capacity_l`,
 * `intercooler_coolant_capacity_l`, `fc_stack_coolant_capacity_l`), and the database's own `mm_spec_key_for` routes a
 * coolant line the same way at approve time, so the draft row and the approved value never disagree.
 *
 * `wait` is set when Roam has no key for the system the remark names: the value must wait with that sentence, never
 * be written under a key that belongs to another system.
 */
export function specKeyFor(kind: string, key: string, appliesTo: string | null): { key: string; wait?: string } {
  const k = String(key ?? "");
  if (kind !== "fluid") return { key: k };
  const note = flatWords(canonicalRemarkWords(appliesTo));
  const printed = String(appliesTo ?? "");
  // A hybrid prints two coolant circuits: the engine's and the power control unit's (inverter). The FC stack and the
  // intercooler have their own too. Anything else (engine, radiator, `coolant`) stays the car's main coolant.
  if (k === "coolant_capacity_l") {
    if (/fc ?stack|fuel ?cell ?(stack|module)|エフシースタック|fcスタック/.test(note) || /FC\s*(スタック|スタッククーラント)/i.test(printed)) {
      return { key: "fc_stack_coolant_capacity_l" };
    }
    if (/\b(power control unit|pcu|inverter|hybrid system|hybrid transaxle)\b/.test(note) || /パワーコントロールユニット|インバーター|ハイブリッドシステム/.test(printed)) {
      return { key: "hybrid_coolant_capacity_l" };
    }
    if (/\bintercooler\b|\binter cooler\b|\bcharge air\b/.test(note) || /インタークーラー/.test(printed)) {
      return { key: "intercooler_coolant_capacity_l" };
    }
    return { key: k };
  }
  // C4c-4: a front differential is a different part from the rear one — and it has its own key now, so its figure is
  // kept rather than waiting.
  if (isDifferentialKey(k)) {
    const front = /\bfront\b|フロント/.test(note);
    const rear = /\brear\b|リア/.test(note);
    if (front && !rear) {
      return { key: k.startsWith("differential_front_") ? k : k.replace(/^differential_/, "differential_front_") };
    }
    return { key: k };
  }
  // C4c-4: the total (dry) fill is a different quantity from the drain figure the capacity key holds, and has its own key.
  if (/_capacity_l$/.test(k) && TOTAL_FILL.test(note)) {
    if (k === "transmission_fluid_capacity_l") return { key: "transmission_total_capacity_l" };
    if (k === "transfer_oil_capacity_l") return { key: "transfer_total_capacity_l" };
    return { key: k };
  }
  // C4c-4: clutch fluid and power-steering fluid have their own keys: they never go under the brake or washer key
  // (or under a transmission fluid, which is what a "Power steering" row under that key really is).
  if (/\bclutch\b|クラッチ/.test(note) && kind === "fluid") return { key: "clutch_fluid" };
  if (/\bpower steering\b|パワーステアリング/.test(note) && (kind === "fluid")) return { key: "power_steering_fluid" };
  return { key: k };
}

/**
 * BU-ENG-77: whether two printed values are the same value written two ways (S3). A grade is compared by its core
 * grade (`0W-16` and `Toyota Genuine Motor Oil SP 0W-16` are one value), a fuel by its core fuel (`Regular unleaded`
 * and `Regular unleaded gasoline`), a capacity by its number. The row keeps its own wording; only the comparison is
 * by core, so two spellings of one grade never look like a clash.
 */

export function specValueCore(kind: string, key: string, value: unknown): string {
  const v = (value ?? {}) as Record<string, unknown>;
  const raw = String(v.value ?? v.size ?? v.bulb_ref ?? "").trim();
  const text = raw.toLowerCase().replace(/\s+/g, " ").trim();
  if (!text) return "";
  // A number is its value: 4.6 and 4.60 are one figure.
  if (/^\d+(?:\.\d+)?$/.test(text)) return String(Number(text));
  // A viscosity grade is the grade, whatever the brand printed beside it. Batch C4: "0W-8" has a one-digit second number.
  const grade = /\b(\d{1,2})\s*w\s*-\s*(\d{1,2})\b/.exec(text);
  if (grade) return `${grade[1]}w-${grade[2]}`;
  // A fuel is its own words: "Regular unleaded gasoline" is "Regular unleaded".
  const FUEL_CORE: Array<[RegExp, string]> = [
    [/\bregular\b/, "regular"],
    [/\bpremium\b|\bhigh octane\b/, "premium"],
    [/\bunleaded\b/, "unleaded"],
    [/\bleaded\b/, "leaded"],
    [/\bdiesel\b/, "diesel"],
    [/\belectric\b/, "electric"],
    [/\bhybrid\b/, "hybrid"],
    [/\blpg\b|\bautogas\b/, "lpg"],
    [/\be ?85\b/, "e85"],
    [/\be ?100\b/, "e100"],
    [/\bcng\b|\bcompressed natural gas\b/, "cng"],
  ];
  const fuels = (kind === "fuel" || /fuel|grade/.test(key) ? FUEL_CORE : []).filter(([re]) => re.test(text)).map(([, word]) => word);
  if (fuels.length) return `fuel:${fuels.join(" ")}`;
  // Everything else: the words that name the product, without the maker's own brand and packaging words.
  // G8-2: "Auto Fluid" is "ATF" and never decides a clash against "ATF WS". Keep in step with
  // supabase/functions/_fleet-server/manual_placement.ts and private.mm_spec_value_core. Step 8 item 1: a Japanese /
  // Korean maker's own name is a wrapper word too ("Honda Genuine ..."); a plain-word make (MG, Seat, Smart, MAN) is not.
  return text
    .replace(/\b(?:toyota|lexus|daihatsu|honda|acura|nissan|infiniti|datsun|mazda|suzuki|mitsubishi|subaru|isuzu|hino|hyundai|kia)\b|\bgenuine\b|\bcastle\b|\bmotor oil\b|\bengine oil\b|\bgear oil\b|\boil\b|\bfluid\b|\btype\b|\bor equivalent\b/g, " ")
    .replace(/\bauto\b/g, "atf")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}


/** The car's own fuel words: its fuel_type / fuel_category, never its name or label. */
function fuelText(car: PlaceCar): string {
  return flatWords([car.fuelType, car.fuelCategory].filter(Boolean).join(" "));
}

/** A CNG engine (Toyota's 1NZ-FNE) proves CNG when the row carries no fuel columns (the Probox van NCP52V). */
function isCngEngineCode(car: PlaceCar): boolean {
  return /fne$/.test(compactCode(car.engineCode));
}

export function isCngCar(car: PlaceCar): boolean {
  const text = fuelText(car);
  return /\b(cng|lng|compressed natural gas)\b/.test(text) || (!text && isCngEngineCode(car));
}

export function isDieselCar(car: PlaceCar): boolean {
  const text = fuelText(car);
  return /\bdiesel\b/.test(text) || (!text && /\bdiesel\b/.test(flatWords(car.engineType)));
}

/** A hybrid is its own fuel, but its engine is petrol: a "petrol" word keeps it (a hybrid book's ガソリン line). */
export function isHybridCar(car: PlaceCar): boolean {
  const pt = powertrainOfCar(car);
  if (pt) return pt === "hev" || pt === "phev" || pt === "erev";
  return isHybrid(car) || /\bhybrid\b|petrol electric/.test(fuelText(car));
}

function isElectricCar(car: PlaceCar): boolean {
  const pt = powertrainOfCar(car);
  if (pt) return pt === "bev";
  return !isHybridCar(car) && /\belectric\b/.test(fuelText(car));
}

/** Petrol, and every car whose fuel columns do not prove another fuel (the hybrid's engine is petrol). */
export function isPetrolCar(car: PlaceCar): boolean {
  if (isCngCar(car) || isDieselCar(car) || isElectricCar(car) || isLpgCar(car)) return false;
  return !/\b(hydrogen|fuel cell)\b/.test(fuelText(car));
}

function matchesFuel(car: PlaceCar, fuel: FuelKind): boolean {
  if (fuel === "cng") return isCngCar(car);
  if (fuel === "diesel") return isDieselCar(car);
  if (fuel === "hybrid") return isHybridCar(car);
  if (fuel === "plugin") return isPluginCar(car);
  if (fuel === "electric") return isElectricCar(car);
  if (fuel === "fcev") return isFcevCar(car);
  if (fuel === "hydrogen") return isHydrogenCar(car);
  if (fuel === "lpg") return isLpgCar(car);
  if (fuel === "flex") return isFlexCar(car);
  return isPetrolCar(car);
}

/** The fuel a word in an "except …" line names ("Except EU area" style: the word as printed). */
function fuelOfWord(word: string): FuelKind {
  const w = flatWords(word);
  if (w === "cng") return "cng";
  if (w === "diesel") return "diesel";
  if (w === "hybrid") return "hybrid";
  if (w === "plug in hybrid" || w === "plug in" || w === "phev" || w === "phv") return "plugin";
  if (w === "electric") return "electric";
  if (w === "hydrogen" || w === "fuel cell") return "fcev";
  if (w === "lpg") return "lpg";
  return "petrol";
}

/**
 * The fuels a printed remark names, the fuels it rules out ("except hybrid"), and what is left of it. A part word
 * ("hybrid system", "power control unit", "FC stack") stays out of this: it belongs to remarkTargets. Read on the
 * remark itself (after canonicalFuelWords), so a dash keeps an engine code whole when the rest is placed again.
 *
 * BU-ENG-41: the more specific word wins. "plug-in hybrid" is a plug-in hybrid, never every hybrid; "fuel cell" is a
 * fuel-cell car and is not also read as plain hydrogen.
 */
export function fuelsIn(printed: string): { fuels: FuelKind[]; except: FuelKind[]; rest: string } {
  let rest = String(printed ?? "");
  const except: FuelKind[] = [];
  for (const m of rest.matchAll(new RegExp(FUEL_EXCEPT.source, "gi"))) except.push(fuelOfWord(m[3]));
  rest = rest.replace(new RegExp(FUEL_EXCEPT.source, "gi"), " ");
  let fuels: FuelKind[] = [];
  const hybridIsPart = HYBRID_PART.test(rest);
  // "Hydrogen fuel cell" is a fuel-cell car, not also every hydrogen car: the more specific word wins. The test is on
  // the remark as printed, because the fuel-cell words are taken out of the rest below.
  const fuelCellNamed = /\bfuel ?cell\b/.test(String(printed ?? ""));
  for (const f of FUEL_WORDS) {
    if (f.fuel === "hybrid" && hybridIsPart) continue;
    if (f.fuel === "hydrogen" && fuelCellNamed) continue;
    const words = new RegExp(f.words.source, "gi");
    if (words.test(rest)) {
      fuels.push(f.fuel);
      rest = rest.replace(words, " ");
    }
  }
  // A plug-in hybrid is a hybrid too, but its own word already said which: never tick every hybrid for it.
  if (fuels.includes("plugin")) fuels = fuels.filter((f) => f !== "hybrid");
  return { fuels: [...new Set(fuels)], except: [...new Set(except)], rest: rest.replace(/\s+/g, " ").trim() };
}


/**
 * Whether what is left of a remark still names a version (drivetrain, engine, gearbox, fuel), not only filler words.
 * BU-ENG-45: `FR` / `RWD` / `rear wheel` is a drive word exactly like `2WD` is, and `4-speed` / `6-speed` names a
 * gearbox's speeds (the Hiace books print `4速オートマチック` / `6速オートマチック`), so all of them narrow.
 */
function namesVersion(rest: string): boolean {
  return /\b(2wd|4wd|awd|fwd|fr|rwd|ff|turbo|hybrid|plugin|plug in|phev|phv|diesel|cng|gasoline|petrol|electric|hydrogen|lpg|e85|e100|flex|manual|automatic|cvt|multidrive)\b|front wheel|rear wheel|four wheel|\b\d[- ]?speed\b/.test(rest) ||
    engineCodesIn(rest).length > 0;
}

/**
 * A car version the catalogue records nowhere (BU-ENG-45). The Hiace / Regius Ace books print their rear-differential,
 * tyre and payload figures for versions no car row can be proved to be: `標準ボデー` / `ワイドボデー` (standard / wide
 * body), `LSD あり` / `LSD なし`, `積載量` (payload) and `3 / 6 / 9 人乗り` (seats). The owner's rule is that such a
 * word waits: a figure left with only one of them after the drive, body, gearbox and engine have been read ticks NO car
 * and keeps the plain "cannot tell" reason — an LSD-only 3.35 L figure never falls back onto every car the book covers
 * (the non-LSD FR standard body car's own figure is 3.10 L, HiAce Van 2010 PDF p. 366 / printed p. 364).
 *
 * `積載量` (payload) is deliberately NOT here: like `light load` / `full load` it is the load a tyre pressure is given
 * for, not a version of the car, and the same car carries both figures (the books' tyre table prints one row per payload
 * class of the same van). The books' own payload rows have ticked since BU-ENG-39 and still do.
 *
 * BU-ENG-45 check: `standard tyre` is the tyre, not the car (≈670 Toyota tyre rows in other books tick on it), so
 * `standard` / `wide` followed by tyre / wheel is not a version; and `light` / `full load` stays out, as said above.
 */
const UNPROVABLE_VERSION = /\blsd\b|\b(?:standard|wide)\b(?! (?:tyres?|tires?|wheels?)\b)|\b\d[- ]?seater\b/;

/** Words that say nothing about which car ("Vehicles with", "models", "type"). */
const FILLER = /\b(vehicles?|cars?|models?|with|without|equipped|type|for|the|a|an|and|or|all|except|only|grade|area|countries)\b/g;

/** Whether what is left of a remark says "without / except" — then the value is not an option of the car. */
const NEGATION_IN_REMARK = /\b(except|without|no|not|non)\b/;

/** What is left of a remark once every word a rule reads has been taken out (filler words never count). */
function leftoverWords(rest: string): string {
  return flatWords(rest).replace(FILLER, " ").replace(/\s+/g, " ").trim();
}

/**
 * BU-ENG-75: the words that name the part, the figure or its unit — never a car, and never a version. A leftover made
 * only of these is harmless: `1NZ-FE engine vehicles` leaves "engine", and a differential row that has already read
 * "rear" leaves "differential". They are kept out of the wait below so a part name never turns a right figure into a
 * question.
 *
 * Anything else left over names something Roam does not record — an option of the car ("rear heater", "cold weather
 * specification", "rear wiper", "differential lock"), a trim, a system the catalogue cannot tell apart ("dynamic torque
 * vectoring") — and that value waits. This is the fail-closed rule of the audit's S1: a word no rule uses never ends
 * as "every car".
 */
const HARMLESS_WORDS = new Set([
  // parts of the car
  "engine", "engines", "motor", "motors", "transmission", "transmissions", "transaxle", "transaxles",
  "gearbox", "gearboxes", "differential", "differentials", "diff", "transfer", "case", "propeller",
  "shaft", "driveshaft", "radiator", "cooler", "intercooler", "condenser", "tank", "filter", "pump",
  "steering", "brake", "brakes", "clutch", "clutches", "washer", "washers", "battery", "batteries",
  "tyre", "tyres", "tire", "tires", "wheel", "wheels", "bulb", "bulbs", "lamp", "lamps", "light", "lights",
  "unit", "units", "stack", "pcu", "inverter", "module", "modules", "system", "systems",
  // the figure and its unit
  "capacity", "capacities", "level", "levels", "grade", "grades", "fluid", "fluids", "oil", "oils",
  "coolant", "coolants", "grease", "size", "sizes", "pressure", "pressures", "load", "loads", "index",
  "speed", "speeds", "spec", "specs", "specification", "specifications", "type", "types", "refill",
  "litre", "litres", "liter", "liters", "l", "ml", "kg", "kpa", "psi", "bar", "volt", "volts", "voltage",
  "amp", "amps", "ah", "watt", "watts", "w", "v", "approx", "minimum", "maximum", "min", "max", "nominal",
  // how many people a version seats: a count, never a version the catalogue records (a `3-seater` still waits,
  // because "seater" is in UNPROVABLE_VERSION)
  "passenger", "passengers", "person", "persons", "people",
  // the tyre table's own row words: "standard tyre" against "emergency tyre". They never decide a car; the version
  // sense of "standard" ("standard body") still waits, because "body" is not a harmless word.
  "standard", "emergency",
  // where on the car a part is (never on its own a version)
  "front", "rear", "upper", "lower", "inner", "outer", "left", "right", "back", "side", "sides", "center", "centre",
  // how long the body is ("Long van", "Super long van"): the body word itself already decided the section
  "long", "short", "super",
]);

/**
 * A number with its unit, as `flatWords` leaves it ("5l" from "1.5L", "1", "250"): a figure the page prints beside a
 * code or a part, never a version word (`4wd`, `5mt`, `2at` are not numbers with a unit).
 */
const FIGURE_TOKEN = /^\d+(?:\.\d+)?(?:l|ml|cc|cm3|kg|kw|ps|nm|ah|v|w|kpa|bar|psi|mm|in)?$/;

/** Whether a leftover word is one placement may ignore: a part / figure word, or a printed number. */
function harmlessWord(word: string): boolean {
  return HARMLESS_WORDS.has(word) || FIGURE_TOKEN.test(word);
}

/** The cars whose own words carry every word of the remark (a trim or code the catalogue does record), or none. */
function trimMatch(note: string, cars: PlaceCar[]): string[] {
  const words = note.replace(FILLER, " ").split(" ").filter((w) => w.length >= 3);
  if (!words.length) return [];
  return cars.filter((v) => words.every((word) => carWords(v).includes(word))).map((v) => v.id);
}

/** What is left of a reduced remark once the part names in it are set aside: a part of the car is not a car (S1b). */
function withoutParts(rest: string): string {
  const t = remarkTargets(rest);
  return t.parts.length ? t.rest : rest;
}

/**
 * BU-ENG-75 (S1): the answer for what is left of a remark after a branch has narrowed the cars. Empty (only filler
 * such as "vehicles with") means the page prints the figure for every car the branch kept, so they are sure.
 *
 * Step 5b item 4: a word no rule reads names the OPTION the figure is for ("Long van, Just Low", "standard tyre",
 * "sub-radiator"), so it does not make the value wait any more: the rest of the remark placed the cars, and the value
 * is kept as that option — the plain car column and its stamp are written only from a value with no option words, so
 * it can never become a car's own figure by accident. A "without / except" remark still waits: which cars lack the
 * thing is not proved, so the car is unclear (rule 1), and that is the only reason a value waits here.
 */
function leftoverTick(rest: string, cars: PlaceCar[]): Tick {
  const left = leftoverWords(rest);
  if (!left) return wholeScope(cars);
  const words = left.split(" ");
  if (words.every(harmlessWord)) return wholeScope(cars);
  // A trim or code the catalogue does record ("Deluxe") is a proof, exactly as the last branch of `place` reads it.
  const trim = trimMatch(left, cars);
  if (trim.length) return { ids: trim, resolved: true };
  // Batch C3 (6 Dec, the book is the law): a "without / except" remark the book ties to no car field is the book's own
  // labelled option on every car the rest of the remark covers ("Without steering heater"), never a wait.
  return wholeScope(cars);
}

// ---------------------------------------------------------------------------
// Ticking
// ---------------------------------------------------------------------------

export type Tick = {
  ids: string[];
  /** True only when Roam can prove the cars from the page and the book (review §8.1 "sure"). */
  resolved: boolean;
  /** The kind of car the page names and the family does not have ("4WD", "1KR-VET", "MANUAL GEARBOX"). */
  missing?: string;
  /** The market the page names when it is not the book's ("Europe"). */
  otherMarket?: string;
  /** Why no car was ticked, when none was and nothing is missing. */
  ask?: "engine" | "remark" | "market" | "merged" | "none-in-scope" | "car-market" | "split" | "gearbox";
  /** The cars the gate turned away (wrong engine / market), for the check screen's banner. */
  refused?: string[];
  /**
   * The plain sentence the reviewer reads instead of the generic one: why this value waits (a system Roam has no key
   * for), or which cars were left out and why (a car recorded with both gearboxes). BU-ENG-75/76/78.
   */
  note?: string;
  /**
   * Step 4c / C4c-1: the condition code the page printed for this figure (rear_heater, cold_climate, lsd, drive_4wd…),
   * or null. The figure is that condition's option unless the car's own row decides it (the database's
   * private.mm_spec_condition_of answers base or option per car).
   */
  condition?: string | null;
};

/**
 * The cars a printed remark points at (fail-closed). The gate first keeps only the cars the book covers; then the
 * remark narrows. A remark Roam cannot place ticks NO car and says so — the owner chooses.
 *
 * `opts.differential` is set for a differential key only: there "Front" / "Rear" name which differential the figure is
 * for (BU-ENG-38).
 */
export function tickVersions(appliesTo: string | null, versions: PlaceCar[], book?: PlaceBook | null, opts?: { differential?: boolean; driveDecides?: boolean; labelRule?: boolean }): Tick {
  const gated = versions.filter((v) => gateCovers(book, v).fits);
  const refused = versions.filter((v) => !gated.includes(v)).map((v) => v.id);
  const withRefused = (t: Tick): Tick => (refused.length ? { ...t, refused } : t);
  if (!versions.length) return { ids: [], resolved: false, ask: "none-in-scope" };
  if (!gated.length) return withRefused({ ids: [], resolved: false, ask: noneWhy(book, versions) });
  // BU-ENG-80 (S1b): a figure printed with a second figure in brackets for an option ("A/T (6.1 with rear heater)") is
  // two values in one row. Which one this row carries is not proved, so it waits instead of taking every car.
  if (hasSecondFigure(appliesTo)) return withRefused({ ids: [], resolved: false, ask: "remark", note: SECOND_FIGURE_NOTE });
  // The book prints its fuel, turbo and drive words in Japanese: read them as the English the rule speaks (BU-ENG-21,
  // BU-ENG-37). The words that only describe the figure are taken out here, never off the row (BU-ENG-38).
  const printed = withoutFigureWords(canonicalRemarkWords(appliesTo));
  const differential = opts?.differential === true;
  // A tyre / bulb row's remark is the load table's own row label ("4WD, full load", "FR, light load"): its drive word
  // decides the cars there, exactly as a body word does (BU-ENG-39). A fluid row's bare FR still asks (BU-ENG-42).
  const negatedRemark = NEGATION_IN_REMARK.test(flatWords(printed));
  const t = place(flatWords(printed), printed, gated, book, differential, opts?.driveDecides === true, opts?.labelRule !== false, negatedRemark);
  // The kind of car the page names exists, but the gate turned it away (another engine or market, or a market not
  // proven yet): it is another book's car, never a "missing vehicle" to add again (code review 29 Nov: the European
  // manual-gearbox C-HR seen from a Japanese book).
  const codes = engineCodesIn(appliesTo);
  if (t.missing) {
    const others = versions.filter((v) => !gated.includes(v));
    const alt = others.length ? place(flatWords(printed), printed, others, { ...book, marketGate: false }, differential, false, opts?.labelRule !== false, negatedRemark) : null;
    if (alt && alt.ids.length) return withRefused({ ids: [], resolved: false, ask: noneWhy(book, others) });
  }
  return withRefused(engineProven(t, gated, book, codes.length > 0));
}

/**
 * The last check on every placement: the cars picked must be the book's own engine. Proven when the owner said
 * which engine the book is for, when the page itself prints the engine code, or when every picked car has the same
 * engine. Otherwise no car is ticked and Roam asks for the book's engine (review §2.2, live case 1: the 1.8 hybrid
 * book's values on the 1.2 turbos).
 */
function engineProven(t: Tick, cars: PlaceCar[], book: PlaceBook | null | undefined, pageNamesEngine: boolean): Tick {
  if (!t.ids.length || book?.engineCodes != null || pageNamesEngine) return t;
  // R8-05f: a book whose whole scope is one car is for that car's engine, whatever the catalogue calls it. The Honda
  // Fit the owner added from a book has no engine code yet, so its 459- and 463-page books ticked no car at all.
  if (cars.length === 1 && t.ids.length === 1 && t.ids[0] === cars[0].id) return t;
  const picked = cars.filter((v) => t.ids.includes(v.id));
  return engineSettled(null, picked) ? t : { ids: [], resolved: false, ask: "engine" };
}

/** Why the book covers none of the cars: some have no proven market yet (the owner answers once), or none fits. */
function noneWhy(book: PlaceBook | null | undefined, versions: PlaceCar[]): "car-market" | "none-in-scope" {
  return versions.some((v) => gateCovers(book, v).why === "unknown-market") ? "car-market" : "none-in-scope";
}

/** Every car the book covers (the engine check above decides whether that is proven). */
function wholeScope(cars: PlaceCar[]): Tick {
  return { ids: cars.map((v) => v.id), resolved: true };
}

/**
 * `narrowed` is true on every recursive call, i.e. once a fuel, body, gearbox, market or engine word has already picked
 * the cars: only then may a bare `FR` / `RWD` narrow them (BU-ENG-45). A bare FR with nothing else around it still asks,
 * because the Crown books print one FR figure for both engines (BU-ENG-42).
 */
function place(note: string, printed: string, cars: PlaceCar[], book: PlaceBook | null | undefined, differential = false, narrowed = false, labelRule = true, negated = false): Tick {
  if (!note) return wholeScope(cars);

  // BU-ENG-76 (S2): the quantity a figure is, not the car it fits. `total capacity` is the dry fill, which Roam has no
  // key for, so that value waits and says so; `drain` is the capacity the key holds, so it is read and taken out. Both
  // belong to the same table row of the same part (the Pixis Van's transfer oil 1.7 L drain / 4.6 L total).
  if (TOTAL_FILL.test(note)) return { ids: [], resolved: false, ask: "remark", note: TOTAL_FILL_NOTE };
  if (DRAIN_WORDS.test(note)) {
    note = note.replace(new RegExp(DRAIN_WORDS.source, "gi"), " ").replace(/\s+/g, " ").trim();
    if (!note) return wholeScope(cars);
  }

  // Batch C: the book's own model-code table decides first ("short frame" → the codes the book printed as short frame).
  if (!narrowed) {
    const byBook = bookDetailNarrow(note, cars);
    if (byBook.missing) return { ids: [], resolved: false, missing: byBook.missing };
    if (byBook.matched.length) {
      cars = byBook.cars;
      note = byBook.note;
      if (!note) return wholeScope(cars);
    }
  }

  // BU-ENG-55: in a book that covers a hybrid AND a non-hybrid car, a remark that STARTS with the bare fuel word is the
  // book's own section label (`ガソリン車` / `ハイブリッド車`, which the reader wrote as just `Gasoline` / `Hybrid, …`
  // because it dropped the 車). The Raize book's radiator part prints the hybrid's `ガソリンエンジン 4.1` under
  // `ハイブリッド車`, and the battery table prints the petrol cars' `M-42` under `ガソリン車`: without the label the bare
  // petrol word kept the hybrid (a hybrid's engine is petrol) and the hybrid word kept the petrol cars. A label is the
  // word alone (`Gasoline`) or before a comma (`Hybrid, gasoline engine`); `Gasoline engine` / `Hybrid system` are
  // parts, never labels. A hybrid-only scope keeps today's reading: there the bare `ガソリン` line is the hybrid's own.
  const mixedScope = cars.some(isHybridCar) && cars.some((v) => !isHybridCar(v));
  if (labelRule && mixedScope) {
    // The label is read from the remark as printed (it keeps its comma); `note` is already flat words.
    const label = /^(hybrid|gasoline|petrol)\s*(?:,|$)/i.exec(printed.trim());
    if (label) {
      const wantsHybrid = label[1].toLowerCase() === "hybrid";
      const kindCars = cars.filter((v) => (wantsHybrid ? isHybridCar(v) : !isHybridCar(v)));
      if (kindCars.length) {
        cars = kindCars;
        // The label itself is the car kind, not a remark to place again. What follows it (`gasoline engine`) is read
        // as the hybrid's own engine part, exactly as the book printed it.
        note = note.replace(/^(hybrid|gasoline|petrol)\b\s*/, "").trim();
        printed = printed.replace(/^(hybrid|gasoline|petrol)\b\s*,?\s*/i, "").trim();
        if (!note) return wholeScope(cars);
      } else if (!engineCodesNamed(printed, cars).length) {
        return { ids: [], resolved: false, missing: wantsHybrid ? "HYBRID" : "PETROL CAR" };
      }
    }
  }

  // BU-ENG-48: the book's own car kind narrows the cars before anything else. A book written for both kinds of car
  // splits its figures by `ガソリン車` / `ハイブリッド車` (the Raize's fuel table: 36 L petrol / 33 L hybrid; its battery
  // table: M-42 petrol / LN0 hybrid), so a figure printed for the petrol car is never the hybrid's, and the hybrid's
  // own `ガソリンエンジン` row is the hybrid's. The kind never empties the list: an engine the remark names still proves
  // its own car (a `ガソリン車` figure beside a 2ZR-FXE code is that hybrid engine's, BU-ENG-42/45 kept).
  // Claude's check (1 Dec): the reader writes nearly every remark in English (live: 7,044 English, 67 Japanese; 115 say
  // "Gasoline vehicle(s)"), so the English car-kind words count exactly as `ガソリン車` / `ハイブリッド車` do. A remark
  // naming both kinds restricts nothing. With no car of that kind in scope and no engine named, the value waits
  // ("missing HYBRID" / "missing PETROL CAR") instead of landing on the other kind of car.
  const petrolCarKind = /\b(petrol|gasoline) (cars?|vehicles?|models?)\b/.test(note);
  const hybridCarKind = /\bhybrid (cars?|vehicles?|models?)\b/.test(note);
  if (petrolCarKind !== hybridCarKind) {
    const kindCars = cars.filter((v) => (hybridCarKind ? isHybridCar(v) : !isHybridCar(v)));
    if (kindCars.length) cars = kindCars;
    else if (!engineCodesNamed(printed, cars).length) {
      return { ids: [], resolved: false, missing: hybridCarKind ? "HYBRID" : "PETROL CAR" };
    }
  }

  // BU-ENG-46: an engine code the remark prints ALWAYS narrows the cars, whatever other words come with it (a gearbox,
  // a drive, a fuel, a body, a speed count). Read BEFORE every branch: the gearbox / drive branches used to return
  // first, so `Automatic transmission, 1TR-FE` ticked every automatic car and `CVT, 1NZ-FE, 2WD` every CVT 2WD car.
  // An engine the scope does not have waits with the plain "missing <engine>" reason — the owner's fail-closed rule —
  // and an "except / other than / without <engine>" line keeps the other engines and drops that one.
  const engineNames = engineCodesNamed(printed, cars);
  if (engineNames.length) {
    const excluded = engineCodesExcluded(printed);
    if (excluded.length) {
      // A car whose engine is not on record cannot be proved to be one of the others, so it is not ticked either.
      const keep = cars.filter((v) => {
        const own = compactCode(v.engineCode);
        return own !== "" && !excluded.includes(own);
      });
      if (!keep.length) return { ids: [], resolved: false, ask: "remark" };
      cars = keep;
      // The "except <engine>" phrase comes out of the remark, so the rest of it ("FF", "2WD", a gearbox) still places
      // the value and the excluded code is never read again as the one engine the figure is for.
      printed = withoutExcludedEngines(printed);
      note = flatWords(printed);
      if (!note) return wholeScope(cars);
    } else {
      const matched = cars.filter((v) => {
        const own = compactCode(v.engineCode);
        if (own) return engineNames.includes(own);
        // No engine code on record: the code may still be in the car's own words (BU-ENG-37's label rule).
        return engineNames.some((c) => compactCode(carWords(v)).includes(c));
      });
      if (!matched.length) {
        const rearDrive = /\bfr\b|\brwd\b|rear wheel/.test(note);
        const shown = printedEngineCodes(printed).map((c) => c.toUpperCase()).join(", ") ||
          engineNames.map((c) => c.toUpperCase()).join(", ");
        return { ids: [], resolved: false, missing: rearDrive ? "FR" : shown };
      }
      cars = matched;
    }
  }

  // A differential figure (BU-ENG-38): its own "Front" / "Rear" names which differential the figure is for, never a
  // car. A front differential is on the front-drive (FF / FWD) and 4WD cars, a rear one on the rear-drive (FR / RWD)
  // and 4WD cars. What is left ("Front (4WD vehicles)", "4WD, front") narrows it again, exactly like the drive branch.
  // BU-ENG-45: a rear-driven car the catalogue records with its coarse `2WD` word counts as rear-drive here too — the
  // Hiace bus books print `Rear differential, FR` and the FR bus is the one the catalogue calls `2WD`.
  if (differential) {
    const front = /\bfront\b/.test(note);
    const rear = /\brear\b/.test(note);
    // C4c-4: the front differential has its own key now, so its figure is kept and placed on the front / four-wheel
    // drive cars instead of waiting (live: the HiAce's "Front, 4WD" 1.3 L and "Rear, 4WD" 3.4 L on the same two vans).
    if (front || rear) {
      // A coarse `2WD` car is read as rear-drive ONLY when the row itself says FR / RWD: a front-drive car the catalogue
      // calls `2WD` (C-HR 2016, Crown 2022 A25A-FXS) never takes a plain "Rear differential" figure.
      const saysRearDrive = /\bfr\b|\brwd\b|rear wheel/.test(note);
      const fit = cars.filter((v) => {
        const words = carWords(v);
        const fourWheel = /\b4wd\b|\bawd\b|four wheel/.test(words);
        const frontDrive = /\bfwd\b|\bff\b|front wheel/.test(words);
        const rearDrive = saysRearDrive ? isRearDrive(v) : /\bfr\b|\brwd\b|rear wheel/.test(words);
        return (front && (fourWheel || frontDrive)) || (rear && (fourWheel || rearDrive));
      });
      if (!fit.length) return { ids: [], resolved: false, ask: "remark" };
      const rest = note.replace(/\b(front|rear)\b/g, " ").replace(/\s+/g, " ").trim();
      // BU-ENG-42: what is left narrows by the engine too, when the remark names one. The Crown's own table prints the
      // rear differential as `リヤディファレンシャル 4GR-FSE 1.15 / 2GR-FSE 1.35` (2012 book, PDF p. 391, printed p. 389),
      // so a figure naming an engine must never land on the other engine's car. `flatWords` turns `2GR-FSE` into
      // `2gr fse`, which `namesVersion` cannot read as a code, so the code is read from the remark as printed.
      return rest && (namesVersion(rest) || engineCodesNamed(printed, fit).length)
        ? place(rest, printed, fit, book, true, true, labelRule, negated)
        : leftoverTick(rest, fit);
    }
  }

  // Market: where the car is sold, read against the book's own market.
  const market = marketsNamedBy(note, book?.market);
  if (market) {
    if (market.merged) return { ids: [], resolved: false, ask: "merged" };
    if (market.unknown.length) return { ids: [], resolved: false, ask: "market", otherMarket: market.unknown.join(", ") };
    if (market.otherEdition) return { ids: [], resolved: true, otherMarket: MARKET_LABELS[market.otherEdition] };
    const fit = book?.marketGate ? cars.filter((v) => toMarket(v.market) === market.include[0]) : cars;
    if (!fit.length) return { ids: [], resolved: false, ask: "market" };
    return namesVersion(market.rest) ? place(market.rest, market.rest, fit, book, false, true, labelRule, negated) : leftoverTick(market.rest, fit);
  }

  // Fuel (owner rule, BU-ENG-21): a value printed for CNG / diesel / petrol / hybrid cars goes on the cars whose own
  // fuel columns say that fuel — the same way a drive or gearbox word narrows it today. A fuel word only narrows:
  // with no car of that fuel the value stays waiting, and its own reason says why. Petrol keeps hybrids (a hybrid's
  // engine is petrol), so a hybrid book's "ガソリン" line never pushes its values off the hybrid cars.
  const fuel = fuelsIn(printed);
  if (fuel.fuels.length) {
    const fit = cars.filter((v) => !fuel.except.some((f) => matchesFuel(v, f)) && fuel.fuels.some((f) => matchesFuel(v, f)));
    if (!fit.length) return { ids: [], resolved: false, ask: "none-in-scope" };
    // What is left still has to name the cars better than the fuel alone: a version word, an engine code, or a part.
    const rest = flatWords(fuel.rest).replace(FILLER, " ").replace(/\s+/g, " ").trim();
    if (!rest) return wholeScope(fit);
    if (namesVersion(rest) || engineCodesNamed(fuel.rest, fit).length || remarkTargets(rest).parts.length) {
      return place(rest, fuel.rest, fit, book, false, true, labelRule, negated);
    }
    return leftoverTick(rest, fit);
  }

  // The body the page names (BU-ENG-39): the Lite Ace / Town Ace book prints one table for the van and the truck, and
  // tags its tyre and service figures "Van, full load" / "Truck, light load". A truck figure never goes on a van; a
  // body the book's cars do not have asks the owner (nothing is guessed). The body word comes out, then the rest of the
  // remark narrows again exactly like the gearbox above.
  const bodies = bodiesNamed(note);
  if (bodies.length) {
    const fit = cars.filter((v) => {
      const kind = bodyKindOf(v.bodyType);
      return kind != null && bodies.includes(kind);
    });
    if (!fit.length) return { ids: [], resolved: false, ask: "remark" };
    const rest = note.replace(BODY_ALL_WORDS, " ").replace(/\s+/g, " ").trim();
    if (!rest) return { ids: fit.map((v) => v.id), resolved: true };
    return namesVersion(rest) || engineCodesNamed(printed, fit).length || remarkTargets(rest).parts.length
      ? place(rest, printed, fit, book, false, true, labelRule, negated)
      : leftoverTick(rest, fit);
  }

  // A gearbox the page names ("Vehicles with a manual transmission", "Multidrive", "Automatic transmission").
  const gearbox = gearboxOf(note);
  if (gearbox) {
    let fit = gearbox === "automatic" ? automaticCars(cars) : cars.filter((v) => hasGearbox(v.transmission, gearbox));
    if (!fit.length) {
      // BU-ENG-38: no car in scope records a gearbox at all, so the page's gearbox is not on record for any of them —
      // the catalogue is missing that version, and the book's banner offers it. When some cars do record one, the old
      // answer stands: every car on record without it is a missing version, a half-recorded scope is asked about.
      const onRecord = cars.filter((v) => String(v.transmission ?? "").trim());
      if (!onRecord.length || onRecord.length === cars.length) {
        return { ids: [], resolved: false, missing: GEARBOX_NAME[gearbox] };
      }
      return { ids: [], resolved: false, ask: "remark" };
    }
    // BU-ENG-45: the books print the speeds too (`4速オートマチック`, `6速オートマチック`). A 4-speed figure is the
    // 4-speed car's, never the 6-speed car's of the same book; a car whose gearbox the catalogue does not record cannot
    // be proved to be either, so it is not ticked.
    const speeds = gearSpeedsOf(note);
    if (speeds != null) {
      fit = fit.filter((v) => {
        const m = /^(\d)/.exec(String(v.transmission ?? "").trim());
        return m != null && Number(m[1]) === speeds;
      });
      if (!fit.length) return { ids: [], resolved: false, missing: `${speeds}-SPEED ${GEARBOX_NAME[gearbox]}` };
    }
    const rest = note.replace(GEARBOX_WORDS[gearbox], " ").replace(/\b\d[- ]?speed\b/g, " ").replace(/\s+/g, " ").trim();
    // BU-ENG-72: the engine code is read from the remark as printed, like every other branch. `flatWords` turns
    // `M15A-FKS` into `m15a fks`, which read as a code is "M15A" — no car — so "M15A-FKS, Automatic transmission"
    // (GR Yaris 2022 book, CVT fluid FE 8.42) waited "no M15A version" with MXPA12 in scope.
    return namesVersion(rest) || engineCodesNamed(printed, fit).length
      ? place(rest, printed, fit, book, false, true, labelRule, negated)
      : leftoverTick(rest, fit);
  }

  // A drive word plus another version word ("2WD turbo", `4WD車 ターボ車以外`): the drive narrows the cars, then what is
  // left of the remark narrows them again, exactly like the gearbox above (BU-ENG-37 check: "2WD (turbo)" must never
  // tick the 2WD non-turbo van). Null when nothing but the drive is named.
  const afterDrive = (fit: PlaceCar[]): Tick | null => {
    const rest = note
      .replace(/\b(4wd|awd|2wd|fwd|ff|fr|rwd)\b|\b(four|front|rear) wheel( drive)?\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (rest && (namesVersion(rest) || engineCodesNamed(printed, fit).length)) return place(rest, printed, fit, book, false, true, labelRule, negated);
    // BU-ENG-75: a word no rule reads after the drive ("4WD, cold-weather specification") waits, never every 4WD car.
    return rest ? leftoverTick(rest, fit) : null;
  };

  // The manual is law: a 4WD figure never goes on a 2WD car. No version of that kind → it is missing.
  if (/\b4wd\b|\bawd\b|four wheel/.test(note)) {
    const fit = cars.filter((v) => is4wd(v));
    if (!fit.length) return { ids: [], resolved: false, missing: "4WD" };
    return afterDrive(fit) ?? { ids: fit.map((v) => v.id), resolved: true };
  }
  if (/\b2wd\b|\bfwd\b|\bff\b|front wheel/.test(note)) {
    // A bare 2WD names every two-wheel-drive car, rear-drive vans included (a `2WD 車（後輪駆動）` van is kept as FR —
    // BU-ENG-30/36); FWD / FF / front wheel still names only the front-drive ones, exactly as before.
    const twoWheel = /\b2wd\b/.test(note)
      ? /\b2wd\b|\bfwd\b|\bff\b|\bfr\b|\brwd\b|front wheel|rear wheel/
      : /\b2wd\b|\bfwd\b|\bff\b|front wheel/;
    const fit = cars.filter((v) => twoWheel.test(carWords(v)));
    if (!fit.length) return { ids: [], resolved: false, missing: "2WD" };
    return afterDrive(fit) ?? { ids: fit.map((v) => v.id), resolved: true };
  }
  // A rear-drive word (`FR`, `後輪駆動`, `RWD`): the rear-driven cars of what is already in scope (BU-ENG-45). Only
  // once a fuel, body, gearbox or market word has narrowed the scope — a bare `FR` with nothing around it still asks
  // (BU-ENG-42: the Crown books print one FR figure for both engines and Roam cannot tell them apart).
  if (narrowed && /\bfr\b|\brwd\b|rear wheel/.test(note)) {
    const fit = cars.filter((v) => isRearDrive(v));
    if (!fit.length) return { ids: [], resolved: false, missing: "FR" };
    return afterDrive(fit) ?? { ids: fit.map((v) => v.id), resolved: true };
  }

  // An engine code the page prints ("1KR-VET"), matched whole, so 1KR-VET never ticks a 1KR-FE car. A code the cars in
  // scope carry but `engineCodesIn` cannot read (a family with no digit: `KF-VE`, `KF-VET`) is named too — the car's
  // own code is the proof (BU-ENG-37).
  const codes = engineCodesNamed(printed, cars);
  // BU-ENG-80 (S1b): the code is not the whole remark. `2TR-FE, with rear heater` printed the code AND an option no
  // catalogue column records, so the value waits; `2TR-FE, 4WD` still places because 4WD is a version word. The check
  // runs only when THIS note still names the code, so a remark another branch already reduced ("turbo" after the 4WD
  // branch read it) is never re-read here — that is what made the recursion safe.
  const codesRest = codes.length ? withoutEngineCodes(note, codes) : note;
  if (codes.length && codesRest !== note) {
    const matched = cars.filter((v) => codes.includes(compactCode(v.engineCode)));
    // BU-ENG-42: an engine named together with a rear-drive word (`4GR-FSE / 2GR-FSE, FR`, the Crown's own engine-oil
    // row) is the rear-drive car of that engine — the 4WD car of the same engine is never it. The 4WD and 2WD branches
    // above take that word out before this; `FR` / `後輪駆動` had no branch, so it is read here. A car the catalogue
    // records with its coarse `2WD` word counts as rear-drive: that word does not say which wheels are driven, and the
    // live rear-drive cars (the Hiace vans, the Crowns before their own page corrects them) carry it.
    const rearDrive = /\bfr\b|\brwd\b|rear wheel/.test(note);
    const ids = (rearDrive ? matched.filter((v) => /\b2wd\b|\bfr\b|\brwd\b|rear wheel/.test(carWords(v))) : matched)
      .map((v) => v.id);
    if (ids.length) {
      const fit = cars.filter((v) => ids.includes(v.id));
      return codesRest && namesVersion(codesRest)
        ? place(codesRest, printed, fit, book, differential, true, labelRule, negated)
        : leftoverTick(withoutParts(codesRest), fit);
    }
    if (cars.every((v) => compactCode(v.engineCode))) {
      return { ids: [], resolved: false, missing: rearDrive ? "FR" : printedEngineCodes(printed).map((c) => c.toUpperCase()).join(", ") };
    }
    // Some cars have no engine code on record: the code may still be in their own words (the label), below.
  }

  if (/\bhybrid\b/.test(note)) {
    const except = /\b(except|without|non|other than)( the)? hybrid\b/.test(note);
    const fit = cars.filter((v) => isHybrid(v) !== except);
    if (!fit.length) return { ids: [], resolved: false, missing: except ? "NON-HYBRID" : "HYBRID" };
    // BU-ENG-80 (S1b): "Hybrid, with rear heater" still has the option word left, so it waits, never every hybrid car.
    // What is left may also name a version or a part ("hybrid car, power control unit"), and then it places as usual.
    const rest = note.replace(/\b(non[-\s]?)?hybrid( cars?| vehicles?| models?)?\b/g, " ").replace(/\s+/g, " ").trim();
    if (rest && namesVersion(rest)) return place(rest, printed, fit, book, differential, true, labelRule, negated);
    return leftoverTick(withoutParts(rest), fit);
  }
  if (/\bturbo\b/.test(note)) {
    const except = /except|without|non turbo/.test(note);
    const fit = cars.filter((v) => isTurbo(v) !== except);
    if (!fit.length) return { ids: [], resolved: false, ask: "remark" };
    // BU-ENG-80 (S1b): an option word beside "turbo" ("… with rear heater, turbo") makes the value wait; a version or a
    // part that is left ("turbo, intercooler") still places.
    const rest = note.replace(/\b(non[-\s]?)?(twin[-\s]?)?turbo(charged)?\b/g, " ").replace(/\s+/g, " ").trim();
    if (rest && namesVersion(rest)) return place(rest, printed, fit, book, differential, true, labelRule, negated);
    return leftoverTick(withoutParts(rest), fit);
  }

  // A part of the car ("Power control unit", "Gasoline engine", "Intercooler", "FC stack").
  const target = remarkTargets(note);
  if (target.parts.length) {
    let fit = cars;
    // "Diesel engine" / "Gasoline engine" name the fuel: a diesel figure never goes on a petrol car, nor the other
    // way round (code review 29 Nov). In a book with no diesel cars, "gasoline engine" is every car it covers.
    if (/\bdiesel\b/.test(note)) {
      fit = fit.filter(isDiesel);
      if (!fit.length) return { ids: [], resolved: false, ask: "none-in-scope" };
    } else if (/\b(gasoline|petrol)\b/.test(note)) {
      fit = fit.filter((v) => !isDiesel(v));
    }
    // BU-ENG-41: the electric-drive parts belong on every car with an electric drive (hev / phev / erev / bev / fcev),
    // never on a petrol car or a mild hybrid; an FC stack only on a fuel-cell car.
    // The rear motor is the E-Four's (BU-ENG-44 follow-up): a rear-motor figure is a 4WD car's, never a 2WD one's.
    const rearMotor = /\brear (electric )?motor\b/.test(note);
    const narrow: Array<[boolean, (v: PlaceCar) => boolean, string]> = [
      [target.parts.includes("electric_drive"), isElectricDrive, "ELECTRIC DRIVE"],
      [target.parts.includes("fuel_cell"), isFcevCar, "FUEL CELL"],
      [target.parts.includes("turbo"), isTurbo, "TURBO"],
      [target.parts.includes("transfer") || rearMotor, is4wd, "4WD"],
    ];
    for (const [named, keep, need] of narrow) {
      if (!named) continue;
      fit = fit.filter(keep);
      if (!fit.length) return { ids: [], resolved: false, missing: need };
    }
    const rest = target.rest.replace(FILLER, " ").replace(/\s+/g, " ").trim();
    if (namesVersion(rest)) return place(rest, rest, fit, book, false, true, labelRule, negated);
    // Step 5b item 4: what a part's own row leaves ("sub-radiator", "steering heater") is the figure's option on the
    // cars the part placed, never a wait; "without / except" it keeps waiting (which cars lack it is not proved).
    // Batch C3: "without / except" it is the book's own labelled option too.
    if (rest) return wholeScope(fit);
    return wholeScope(fit);
  }

  // A trim or code the version's own words carry ("Facelift"): every word must be in the version's words.
  const trim = trimMatch(note, cars);
  if (trim.length) return { ids: trim, resolved: true };

  // Step 5b item 4: a remark made only of words Roam cannot map to a car field ("RC grade", "with the electric parking
  // brake") is that option on every car this remark still covers. The value is kept as an option, so the car's own
  // figure is never overwritten by it. A remark left with nothing but part / figure words ("Rear") proves no car at all
  // here, and a "without / except" remark names which cars lack the thing without saying which they are: both wait.
  const left = leftoverWords(note);
  if (!left) return wholeScope(cars);
  if (left.split(" ").every(harmlessWord)) return { ids: [], resolved: false, ask: "remark" };
  // BU-ENG-42's guard is untouched by Step 5b: a bare rear-drive word with nothing else around it names no engine, so
  // Roam still asks instead of filling every rear-drive car (the Crown books print one FR figure for both engines).
  if (/\bfr\b|\brwd\b|rear wheel/.test(note)) return { ids: [], resolved: false, ask: "remark" };
  // Batch C3: a "without / except" remark is the book's own labelled option on these cars, never a wait.
  return wholeScope(cars);
}

/**
 * Tyres and bulbs: every size and lamp the page lists is for the cars the book covers (a car has one of them; the
 * owner narrows). The book's engine must still be known, or the sizes could be another engine's.
 *
 * BU-ENG-39: a tyre row that names a body ("Van, full load", "Truck, light load") is not the whole book — the load
 * condition belongs to that body's figure, so the row is placed by its remark and never put on the other body.
 * BU-ENG-45: a tyre row that names a drive ("4WD, full load", "FR, light load") is not the whole book either: a 4WD
 * tyre pressure never goes on an FR car. Any version word in the row's own label routes it through the placement rule.
 */
export function tickWholeBook(versions: PlaceCar[], book?: PlaceBook | null, appliesTo?: string | null): Tick {
  if (appliesTo != null) {
    const printed = flatWords(canonicalRemarkWords(appliesTo));
    // BU-ENG-80 (S1b): a tyre / bulb label that prints a second figure in brackets for an option is two values in one
    // row, and "With rear wiper, standard tyre" is not every car of the book. Both wait instead of taking the book.
    if (hasSecondFigure(appliesTo)) {
      const gatedByFigure = versions.filter((v) => gateCovers(book, v).fits);
      const refusedByFigure = versions.filter((v) => !gatedByFigure.includes(v)).map((v) => v.id);
      const t: Tick = { ids: [], resolved: false, ask: "remark", note: SECOND_FIGURE_NOTE };
      return refusedByFigure.length ? { ...t, refused: refusedByFigure } : t;
    }
    // What a tyre / bulb row's own label names about the car: a body, a drive, a fuel, a gearbox, an engine, a version
    // word no car carries, or a car option the catalogue does not record. A size string ("165R13 8PR") names none of
    // them and keeps today's whole-book placement.
    // BU-ENG-46: an engine code in the label is a version too (`2ZR-FXE`, `2NR-FKE engine vehicles`), so the row is
    // placed by its remark and never put on another engine's car.
    const named = bodiesNamed(printed).length > 0 ||
      /\b(4wd|awd|2wd|fwd|ff|fr|rwd)\b|front wheel|rear wheel|four wheel/.test(printed) ||
      fuelsIn(canonicalRemarkWords(appliesTo)).fuels.length > 0 ||
      gearboxOf(printed) != null ||
      UNPROVABLE_VERSION.test(printed) ||
      OPTION_WORDS.test(printed) ||
      engineCodesInLabel(canonicalRemarkWords(appliesTo), versions).length > 0 ||
      engineCodesInLabel(appliesTo, versions).length > 0;
    if (named) return tickVersions(appliesTo, versions, book, { driveDecides: true });
  }
  const gated = versions.filter((v) => gateCovers(book, v).fits);
  const refused = versions.filter((v) => !gated.includes(v)).map((v) => v.id);
  const t: Tick = gated.length
    ? engineProven(wholeScope(gated), gated, book, false)
    : { ids: [], resolved: false, ask: noneWhy(book, versions) };
  return refused.length ? { ...t, refused } : t;
}

/** One row of a book, as the sibling rule reads it: its kind, key, page remark and value. */
export type PlaceRowLike = {
  kind: string;
  key: string;
  appliesTo: string | null;
  value: unknown;
  /**
   * R8-05: the PDF page this row was read from. The book's own `pageEngineCc` for that page names the engine size the
   * page is for (a Honda 仕様：13G page prints 1,317), so only that size's car takes the figure. Null/undefined = the
   * row's page is not known (a value placed by an older caller), and nothing narrows.
   */
  evidencePage?: number | null;
};

/** C4c-9: the plain sentence a clutch-fluid figure waits with when the book's cars have no manual gearbox. */
export const CLUTCH_FLUID_NOTE =
  "The cars this book covers have no manual gearbox, so no car is ticked. Choose the cars.";

/**
 * C4c-5: whether another row of the same book already ALLOWS this row's grade ("Also allowed: 0W-20"): the page marks
 * one grade as recommended and the other as one that may also be used, so the book prints one value twice. The
 * recommended row keeps the cars and its note already lists the other grade (L2); this row waits and says where its
 * grade is kept. With no such mark both rows keep waiting, as before.
 */
function alsoRepeatOf(row: PlaceRowLike, key: string, siblings: PlaceRowLike[] | null | undefined): PlaceRowLike | null {
  if (!siblings?.length) return null;
  const mine = specValueCore(row.kind, key, row.value);
  if (!mine) return null;
  for (const s of siblings) {
    if (s === row || s.kind !== row.kind) continue;
    if (specKeyFor(s.kind, s.key, s.appliesTo).key !== key) continue;
    const v = (s.value ?? {}) as Record<string, unknown>;
    const also = Array.isArray(v.also) ? (v.also as unknown[]).map(String) : [];
    if (!also.length) continue;
    if (also.some((grade) => specValueCore(s.kind, key, { value: grade }) === mine)) return s;
  }
  return null;
}



/**
 * Whether a no-remark row of a key has a sibling row of the SAME key that names an engine or a gearbox (BU-ENG-52 /
 * 56). The page split that key's figures: a Raize engine-oil chart prints `0W-16` under the `WA-VE、WA-VEX エンジン搭載車`
 * heading and `0W-20` under `1KR-VET エンジン搭載車`, and its transmission page prints one fluid under
 * `オートマチックトランスミッション` and another under `ハイブリッドトランスミッション`. A row with no remark of its own
 * is not proved to be all of them, so it waits ("cannot tell") instead of ticking every car. A sibling remark that names
 * neither (a tyre's load condition, a figure's own words, a drive) leaves the blank row exactly as it was.
 */
/** A car's gearbox as one word for comparing cars ("cvt", "ecvt", "4at"); "" when the catalogue records none. */
function gearboxWordOf(car: PlaceCar): string {
  return flatWords(car.transmission).replace(/\s+/g, "");
}

function siblingNamesEngineOrGearbox(row: PlaceRowLike, key: string, siblings: PlaceRowLike[], versions: PlaceCar[], book?: PlaceBook | null): boolean {
  // BU-ENG-52: the gearbox heading only splits a transmission-fluid key. A brake-fluid row beside a `Clutch fluid
  // (manual transmission)` row is not split by it — the same brake fluid is every car's.
  const transmissionKey = /^transmission_fluid/.test(String(key));
  // Claude's check (1 Dec): a heading splits the figures only when the book's own cars DIFFER in it. A book whose cars
  // all have one engine (Aqua NHP10, Camry AVV50, C-HR NGX10, Crown TZSH35, Corolla Axio NZE141/161/164 — all 1NZ-FE)
  // proves its blank row is that engine's, so the row keeps its car; the replay had ~120 such right values waiting.
  const scope = versions.filter((v) => gateCovers(book, v).fits);
  const distinct = new Set(scope.map((v) => (transmissionKey ? gearboxWordOf(v) : compactCode(v.engineCode))));
  if (distinct.size < 2) return false;
  for (const s of siblings) {
    if (s === row || s.kind !== row.kind || specKeyFor(s.kind, s.key, s.appliesTo).key !== key) continue;
    const remark = placingRemark(s.kind, s.key, s.appliesTo, s.value);
    if (!remark) continue;
    if (engineCodesIn(remark).length || engineCodesNamed(remark, versions).length) return true;
    if (!transmissionKey) continue;
    const canonical = flatWords(canonicalRemarkWords(remark));
    if (gearboxOf(canonical) != null || /\b(transmission|transaxle)\b/.test(canonical)) return true;
  }
  return false;
}

/** A value's own fields in a fixed order, so two rows that print the same figure compare equal. */
function valueKey(value: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sort(x)]));
    }
    return v;
  };
  return JSON.stringify(sort(value) ?? null);
}

/** The figure a row prints, in plain words ("4.8 L", "Toyota Genuine ATF WS"): what a note names beside another value. */
export function valueText(value: unknown): string {
  const v = (value ?? {}) as Record<string, unknown>;
  const main = String(v.value ?? v.size ?? v.bulb_ref ?? "").trim();
  const unit = String(v.unit ?? "").trim();
  if (!main) return "";
  return unit ? `${main} ${unit}` : main;
}

/**
 * BU-ENG-78 (S5, 3 Dec 2026): one book, one value per car and key. When the same book prints two figures for one key
 * that differ by gearbox, a car whose own catalogue row records BOTH gearboxes ("AT / MT", "4AT / MT") cannot be given
 * either one: the two figures are the two versions of that one row, and only one value fits a car + key.
 *
 * This is the Townace / Liteace 2008 case: "Manual transmission, 4WD" 2.4 L and "Automatic transmission" 4.8 L were
 * both "likely" on all 8 cars, because the catalogue records each of them as `AT / MT` — `hasGearbox` answers yes to
 * both words. A car that records one gearbox still takes that gearbox's figure; a book with only one of the two
 * figures keeps today's reading (nothing is at stake).
 */
function withoutGearboxClash(tick: Tick, row: PlaceRowLike, key: string, appliesTo: string | null, siblings: PlaceRowLike[] | null | undefined, versions: PlaceCar[]): Tick {
  if (!tick.ids.length || !siblings?.length) return tick;
  const mine = gearboxOf(flatWords(canonicalRemarkWords(appliesTo)));
  if (!mine) return tick;
  const other = siblings.find((s) => {
    if (s === row || s.kind !== row.kind || specKeyFor(s.kind, s.key, s.appliesTo).key !== key) return false;
    const theirs = gearboxOf(flatWords(canonicalRemarkWords(placingRemark(s.kind, s.key, s.appliesTo, s.value))));
    return theirs != null && theirs !== mine;
  });
  if (!other) return tick;
  const theirs = gearboxOf(flatWords(canonicalRemarkWords(placingRemark(other.kind, other.key, other.appliesTo, other.value))))!;
  const clash = versions.filter((v) => tick.ids.includes(v.id) && carTakesGearbox(v, mine) && carTakesGearbox(v, theirs));
  if (!clash.length) return tick;
  const ids = tick.ids.filter((id) => !clash.some((v) => v.id === id));
  const printedOther = valueText(other.value) || "another figure";
  const note = `The page prints ${valueText(row.value) || "this figure"} for the ${GEARBOX_LABEL[mine]} and ${printedOther} for the ${GEARBOX_LABEL[theirs]}, and ${ids.length ? "the cars it records" : "this car is recorded"} with both gearboxes, so ${ids.length ? "they are left out" : "no car is ticked"}. Choose the cars.`;
  if (!ids.length) return { ids: [], resolved: false, ask: "gearbox", note };
  return { ...tick, ids, note };
}

/**
 * R8-05b: how near a catalogue car's engine size must be to the page's own 排気量. 1,317 and 1,339 are different
 * engines (the 1.3 Fit petrol and the 1.3 Fit hybrid), so the tolerance is the matcher's own 10 cc.
 */
export const PAGE_ENGINE_TOLERANCE = 10;

/**
 * R8-05b: the engine size this row's own page is for, from the book's `page_engine_cc` map, or null when the page has
 * none (a Toyota book prints no `仕様：<grade>` page, so its map is empty and nothing narrows).
 */
export function pageEngineCcOf(book: PlaceBook | null | undefined, page: number | null | undefined): number | null {
  if (page == null || !book?.pageEngineCc) return null;
  const raw = (book.pageEngineCc as Record<string, unknown>)[String(page)];
  const cc = raw == null ? null : Number(raw);
  return cc != null && Number.isFinite(cc) && cc > 0 ? cc : null;
}

/** R8-05b: the plain sentence a figure waits with when its page names an engine no car this book covers has. */
export function pageEngineNote(cc: number): string {
  return `The page is the ${cc} cc engine's own section of the book, and no car this book covers has that engine size, so no car is ticked.`;
}

/** One row of a book, placed: tyres and bulbs take the whole book, everything else its own remark. */
export function placeRow(
  row: PlaceRowLike,
  versions: PlaceCar[],
  book?: PlaceBook | null,
  siblings?: PlaceRowLike[] | null,
  condition?: PlaceCondition | null,
): Tick {
  const appliesTo = placingRemark(row.kind, row.key, row.appliesTo, row.value);
  // C4c-1: a condition word Roam knows but cannot use on this figure keeps the value waiting, naming the word.
  if (condition && condition.note.startsWith("?")) {
    return {
      ids: [],
      resolved: false,
      ask: "remark",
      note: unknownConditionNote(appliesTo, condition.note.slice(1)),
    };
  }
  // R8-05b: a book whose pages each name their own grade's engine (`仕様：13G`, `仕様：RS`) prints one figure per engine.
  // The page's own size keeps only the cars of that size, for every kind of value — tyres and bulbs included, because
  // the 13G's tyres are not the RS's. A car with no size is never ticked (fail closed); a page with no size, and a book
  // with no such pages, narrow nothing and place exactly as before.
  const pageCc = pageEngineCcOf(book, row.evidencePage);
  let scope = versions;
  if (pageCc != null) {
    scope = versions.filter((v) => {
      const cc = v.engine_displacement_cc == null ? null : Number(v.engine_displacement_cc);
      return cc != null && Number.isFinite(cc) && Math.abs(cc - pageCc) <= PAGE_ENGINE_TOLERANCE;
    });
    if (versions.length && !scope.length) return { ids: [], resolved: false, ask: "remark", note: pageEngineNote(pageCc) };
  }
  const first = placeRowOnce(row, appliesTo, scope, book, siblings, condition);
  return withCondition(first, row, scope, book, siblings, condition);
}

/** 6 Dec Batch B (B2): the remark is only the position word(s) the key itself already names ("Front", "front"). */
export function positionOnlyOfKey(key: string, appliesTo: string | null | undefined): boolean {
  const words = String(appliesTo ?? "").toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (!words.length || !words.every((w) => w === "front" || w === "rear")) return false;
  const keyWords = String(key ?? "").toLowerCase().split("_");
  return words.every((w) => keyWords.includes(w));
}

/** One pass of the placement rule for a row, on one remark. */
function placeRowOnce(
  row: PlaceRowLike,
  appliesTo: string | null,
  versions: PlaceCar[],
  book?: PlaceBook | null,
  siblings?: PlaceRowLike[] | null,
  condition?: PlaceCondition | null,
  retrying = false,
): Tick {
  // BU-ENG-76: one key holds one system. A system Roam has no key for waits and says which system it is, instead of
  // being written under another part's key.
  const choice = specKeyFor(row.kind, row.key, appliesTo);
  // C4c-4: the quantity a figure is. On a total (dry) capacity key the word is the key itself, so the row places under
  // its own key; on every other key the word still makes the value wait (it is a quantity Roam has no key for there).
  if (appliesTo && /_total_capacity_l$/.test(choice.key)) {
    appliesTo = String(appliesTo).replace(new RegExp(TOTAL_FILL.source, "gi"), " ").replace(/\s+/g, " ").trim() || null;
  }
  if (row.kind === "tyre") appliesTo = withoutOwnTyrePosition(row.kind, row.key, appliesTo);
  if (row.kind === "tyre" || row.kind === "bulb") return tickWholeBook(versions, book, appliesTo);
  if (choice.wait) return { ids: [], resolved: false, ask: "remark", note: choice.wait };
  const key = choice.key;
  // 6 Dec Batch B (B2): a remark that only repeats the position the item's own key already names ("Front" on
  // washer_front_capacity_l) says nothing about which car: it is read as no remark. "Rear" on a differential is NOT
  // this (the key names no position, and a rear differential is a rear-drive / 4WD car's), and a footnote mark (※1)
  // is not either (the footnote may name the cars), so both still wait.
  // The row's OWN key is compared (a differential's "Front" is turned into the front-differential key above, and that
  // figure belongs to the front-drive and 4WD cars only), and a drive part is never read this way.
  if (appliesTo && !/differential|diff|axle|transfer/.test(`${row.key} ${key}`) && positionOnlyOfKey(row.key, appliesTo)) appliesTo = null;
  // C4c-5: another row of this book already allows this very grade ("Also allowed: 0W-20"), so the page printed one
  // value twice. The recommended row keeps the cars and its note lists the other grade; this row waits and says so.
  if (key === "engine_oil_grade") {
    const repeat = alsoRepeatOf(row, key, siblings);
    if (repeat) {
      return {
        ids: [],
        resolved: false,
        ask: "remark",
        note: `This grade is already allowed on ${valueText(repeat.value) || "the grade the page recommends"}, so the book prints this one value twice and it waits here; the note on that value keeps this grade.`,
      };
    }
  }
  // C4c-9: a clutch-fluid figure belongs to the cars that have a manual gearbox. It is the base value of a
  // manual-only car and an option under `gearbox_manual` of a car recorded with both; an automatic-only car is not its
  // car at all (the database reads the condition per car).
  let scope = versions;
  if (key === "clutch_fluid" && !conditionNoteCodes(condition?.note).some((c) => /^gearbox_/.test(c))) {
    scope = versions.filter((v) => gearboxKindsOf(v.transmission).includes("manual"));
    if (!scope.length) return { ids: [], resolved: false, ask: "remark", note: CLUTCH_FLUID_NOTE };
  }
  // BU-ENG-55: a petrol label narrows a figure only when the book prints a different figure for the hybrid. When the
  // same figure is printed under the hybrid label too (the Raize book's one coolant type), the value is shared by both
  // kinds of car, so the petrol row keeps every car it kept before — the hybrid's own row already carries it.
  const own = String(appliesTo ?? "").trim();
  if (siblings?.length && /^(gasoline|petrol)$/i.test(own)) {
    const shared = siblings.some(
      (s) => s !== row && s.kind === row.kind && specKeyFor(s.kind, s.key, s.appliesTo).key === key &&
        /^hybrid$/i.test(String(placingRemark(s.kind, s.key, s.appliesTo, s.value) ?? "").trim()) &&
        valueKey(s.value) === valueKey(row.value),
    );
    if (shared) {
      return tickVersions(appliesTo, scope, book, { differential: isDifferentialKey(key), labelRule: false });
    }
  }
  // BU-ENG-52 / 56: a row with no remark of its own, whose key the same book prints again under another heading, waits.
  if (!retrying && appliesTo == null && siblings && siblings.length && siblingNamesEngineOrGearbox(row, key, siblings, scope, book)) {
    return { ids: [], resolved: false, ask: "split" };
  }
  const tick = tickVersions(appliesTo, scope, book, {
    differential: isDifferentialKey(key),
  });
  // C4c-9: the key itself already names the part ("Clutch fluid" is a clutch figure), so a remark whose only words
  // name the part narrows nothing: the figure is the manual cars the scope holds.
  if (key === "clutch_fluid" && !tick.ids.length && tick.ask === "remark" && !tick.missing && !tick.otherMarket) {
    const whole = tickWholeBook(scope, book, null);
    if (whole.ids.length) return whole;
  }
  // C4c-3 / C4c-8: a car recorded with both gearboxes is not "left out" any more — it takes each gearbox's figure as
  // an option row under that gearbox, which is where a book's two figures belong.
  if (conditionNoteCodes(condition?.note).some((c) => /^gearbox_/.test(c))) return tick;
  // BU-ENG-78: never both gearbox figures on one car.
  return withoutGearboxClash(tick, row, key, appliesTo, siblings, scope);
}

/**
 * Step 4c / C4c-1 / C4c-8: the condition the page printed for this value. The car narrowing of C4c-3 happens here too:
 * a car whose own row names the opposite figure is never this value's car. When the only thing that stopped the
 * placement was the condition word itself, the remark without its condition words is placed again — the rest of it
 * still says which cars the figure is for. When the narrowing turned away every car, the note names the word (C4c-10).
 */
function withCondition(
  tick: Tick,
  row: PlaceRowLike,
  versions: PlaceCar[],
  book?: PlaceBook | null,
  siblings?: PlaceRowLike[] | null,
  condition?: PlaceCondition | null,
): Tick {
  if (!condition || String(condition.note).startsWith("?")) return tick;
  // The option word the figure is stored under, when the page named one that is not a "without X" word. A note that
  // only narrows (or only says "without X") leaves the car's own row to decide base or option (C4c-3).
  const last = String(condition.note).split("+").pop() ?? "";
  const code = last && !last.startsWith("!") && !last.startsWith("?") ? last : null;
  let t: Tick = { ...tick, condition: code };
  if (!t.ids.length && t.ask === "remark" && !t.missing && !t.otherMarket) {
    // Only the condition words (and the words that name which figure it is) came off: what is left still says which
    // cars the figure is for, and a remark left with nothing ("With rear air conditioner") is every car of the book.
    const stripped = String(condition.stripped).replace(new RegExp(FILLER.source, "gi"), " ").replace(/\s+/g, " ").trim() || null;
    const retry = placeRowOnce(row, stripped, versions, book, siblings, condition, true);
    if (retry.ids.length) t = { ...retry, condition: code };
  }
  if (condition.otherCars?.length) {
    const other = new Set(condition.otherCars);
    if (t.ids.length) {
      const ids = t.ids.filter((id) => !other.has(id));
      t = ids.length ? { ...t, ids, resolved: true } : { ids: [], resolved: false, ask: "remark", condition: code };
    }
    // C4c-10: when the narrowing leaves no car at all, the sentence names the word, never "cannot tell which cars".
    if (!t.ids.length && condition.noCarsNote && !t.missing && !t.otherMarket
        && (t.ask === "remark" || t.ask === "none-in-scope")) {
      return { ids: [], resolved: false, ask: "remark", note: condition.noCarsNote };
    }
  }
  return t;
}

/** The plain sentence a reviewer reads under a row that has no car. Null when the row is placed. */
export function tickNote(tick: Tick, appliesTo: string | null): string | null {
  if (tick.otherMarket && !tick.ask) {
    return `The page prints this for ${tick.otherMarket}, not for this book's market, so no car is ticked; the value stays in the book.`;
  }
  if (tick.missing) {
    return `The manual gives this figure for ${tick.missing}, and the cars this book covers have no ${tick.missing} version, so no car is ticked.`;
  }
  // BU-ENG-75/76/78: the rule's own sentence (which system has no key; which cars were left out and why).
  if (tick.note) return tick.note;
  switch (tick.ask) {
    case "engine":
      return "Roam does not know which engine this book is for, so no car is ticked. Say which engine the book is for.";
    case "merged":
      return "The page prints two markets in one line, so no car is ticked. Split it or choose the cars.";
    case "market":
      return tick.otherMarket
        ? `The page names ${tick.otherMarket}, which Roam has no market for, so no car is ticked. Choose the cars.`
        : "No car this book covers is from the market the page names, so no car is ticked.";
    case "car-market":
      return "The cars this book could fill have no proven market yet, so no car is ticked. Say which market they were sold in.";
    case "none-in-scope":
      return "This book covers none of these cars (another engine or market), so no car is ticked.";
    case "remark":
      return `The page says "${String(appliesTo ?? "").trim()}" - Roam cannot tell which cars that is, so no car is ticked. Choose the cars.`;
    case "split":
      return "The page prints this figure again under another heading, and this row has no heading of its own, so Roam cannot tell which cars it is for. Choose the cars.";
    case "gearbox":
      return "The page prints one figure per gearbox and this car is recorded with both, so no car is ticked. Choose the cars.";
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// R9-4: the words of a remark that no word table knows
// ---------------------------------------------------------------------------

/**
 * Words the placement rule itself reads, so they are never reported as a gap: a drive, a turbo, the quantity a figure
 * is (`drain`, `total capacity`), and the words that say "without" (`NEGATION_IN_REMARK`). They are taken out before the
 * leftover is read, exactly as `place` does. `mild` is deliberately NOT here: a remark "mild hybrid" is a kind of car the
 * remark rule cannot tell from a plain hybrid, which is the sort of gap this check exists to name.
 */
const READ_BY_RULE =
  /\b(4 ?wd|2 ?wd|awd|fwd|rwd|ff|fr|four wheel drive|rear wheel drive|front wheel drive|turbo|drain(?:ed|age)?|refill(?: capacity)?|total|dry|overhaul|fill|except|without|excluding|other than|no|not|non|incl|including)\b/gi;

/** A token that is (or looks like) an engine code the rule reads: `1KR-VET`, `2ZR-FXE`, `L15Z`. */
function engineCodeToken(word: string): boolean {
  return printedEngineCodes(word).length > 0;
}

/**
 * R9-4 (docs/manuals-self-running-audit.md, "problems found by checking against the catalogue, never stored"): the
 * words of a printed remark that **no** placement word table knows — not a part of the car (`PART_WORDS`), not a fuel
 * (`FUEL_WORDS`), not a body (`BODY_KINDS`), not a gearbox (`GEARBOX_WORDS`), not a place, an option, an engine code, a
 * figure or a filler word.
 *
 * This is the gap the audit names: a new maker's word is in no table (Nissan `e-POWER`, Suzuki `マイルドハイブリッド`),
 * so the value waits — or worse, places on every car — and nobody can see why. The check reads the remark exactly as the
 * placement does (`placingRemark` → `canonicalRemarkWords` → the figure words → the parts), then names what is left.
 *
 * Only words are reported; the value itself is never changed. A known remark answers an empty list.
 */
export function unknownRemarkWords(kind: string, key: string, appliesTo: string | null, value: unknown): string[] {
  const remark = placingRemark(kind, key, appliesTo, value);
  return remark ? unknownWordsIn(remark) : [];
}

/**
 * The words `unknownRemarkWords` reports, from a printed remark. It reads the remark the way `tickVersions` does — as
 * flat lowercase words (`place(flatWords(printed), …)`) — so every table's own pattern matches exactly as it does in
 * placement. Unlike `flatWords`, the words are not thrown away: a Japanese word and a hyphen are kept, because those are
 * the ones no table reads.
 */
export function unknownWordsIn(remark: string | null | undefined): string[] {
  let rest = withoutFigureWords(canonicalRemarkWords(remark)).toLowerCase();
  if (!String(rest).trim()) return [];
  // A part of the car, a fuel, a body, a gearbox and a place are all read by the rule (their own tables).
  rest = remarkTargets(rest).rest;
  for (const f of FUEL_WORDS) rest = rest.replace(new RegExp(f.words.source, "gi"), " ");
  rest = rest.replace(BODY_ALL_WORDS, " ");
  for (const g of Object.values(GEARBOX_WORDS)) rest = rest.replace(new RegExp(g.source, "gi"), " ");
  for (const m of MARKET_PHRASES) rest = rest.replace(new RegExp(m.words.source, "gi"), " ");
  rest = rest.replace(new RegExp(EU_EXCLUSION.source, "gi"), " ");
  rest = rest.replace(new RegExp(UNKNOWN_PLACES.source, "gi"), " ");
  rest = rest.replace(new RegExp(OPTION_WORDS.source, "gi"), " ");
  rest = rest.replace(READ_BY_RULE, " ");
  rest = rest.replace(new RegExp(FILLER.source, "gi"), " ");
  // What is left is read as words: a hyphen keeps one word whole (`e-POWER` is one word, never "e" and "power"), a
  // Japanese word stays whole (`マイルドハイブリッド`), and a separator is not part of a word.
  const words: string[] = [];
  const seen = new Set<string>();
  for (const m of String(rest).normalize("NFKC").matchAll(/[\p{L}\p{N}]+(?:[-–][\p{L}\p{N}]+)*/gu)) {
    const word = m[0];
    // A lone letter ("A", "e") says nothing on its own; a number, a unit, a part or an engine code is read already.
    if (word.length < 2 && !/\d/.test(word)) continue;
    if (harmlessWord(word) || engineCodeToken(word)) continue;
    if (seen.has(word)) continue;
    seen.add(word);
    words.push(word);
    if (words.length >= 20) break;
  }
  return words;
}
