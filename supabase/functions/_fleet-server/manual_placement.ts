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
  "E", "M", "GF", "GH", "TA", "UA", "CBA", "ABA", "DBA", "DAA", "ZAA", "LA", "LDA",
  "3BA", "4BA", "5BA", "6BA", "7BA", "5AA", "6AA", "KK", "PB", "PDG", "SDG", "KC", "KS",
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
  yearFrom?: number | null;
  yearTo?: number | null;
  monthFrom?: number | null;
  monthTo?: number | null;
  drivetrain?: string | null;
  engineType?: string | null;
  /** The engine code (1KR-FE, 8NR-FTS): how a manual names one engine of a model. */
  engineCode?: string | null;
  trim?: string | null;
  /** The catalogue's gearbox as written ("CVT", "6MT/CVT", "eCVT"). */
  transmission?: string | null;
  /** The car's own fuel columns (vehicle_catalog.fuel_type / fuel_category): "Petrol", "Diesel", "CNG", "Hybrid(petrol)". */
  fuelType?: string | null;
  fuelCategory?: string | null;
  /** The car's proven market (vehicle_catalog.market), null when not proven. */
  market?: string | null;
};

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
};

/** A code with its separators taken out: "1KR-VET" and "1KRVET" are the same engine, "1KR-FE" is not. */
export function compactCode(value: string | null | undefined): string {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export type GateWhy = "fits" | "wrong-engine" | "unknown-engine" | "wrong-market" | "unknown-market";

/**
 * Whether the book can put anything on this car at all (review §3.3). The engine the owner confirmed must be the
 * car's engine; with the market gate on, the car's market must be the book's.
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
  return { fits: true, why: "fits" };
}

/** The book's engine is settled: the owner confirmed it, or every car the book may fill has one engine. */
export function engineSettled(book: PlaceBook | null | undefined, cars: PlaceCar[]): boolean {
  if (book?.engineCodes != null) return true;
  const codes = new Set(cars.map((c) => compactCode(c.engineCode)));
  return cars.length > 0 && codes.size === 1 && !codes.has("");
}

// ---------------------------------------------------------------------------
// Gearbox
// ---------------------------------------------------------------------------

export type Gearbox = "manual" | "cvt" | "automatic";

/** How a missing vehicle with that gearbox is named. */
export const GEARBOX_NAME: Record<Gearbox, string> = { manual: "MANUAL GEARBOX", cvt: "CVT", automatic: "AUTOMATIC GEARBOX" };
export const GEARBOX_LABEL: Record<Gearbox, string> = { manual: "manual gearbox", cvt: "CVT", automatic: "automatic gearbox" };

export const GEARBOX_WORDS: Record<Gearbox, RegExp> = {
  manual: /\bmanual (transmission|transaxle|gearbox)\b|\bm t\b|\b\d ?mt\b|\bmt\b/g,
  cvt: /\bmulti ?drive\b|\bcvt\b|\bcontinuously variable( transmission)?\b/g,
  automatic: /\bautomatic (transmission|transaxle|gearbox)\b|\ba t\b|\b\d ?at\b/g,
};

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
 * The cars an "Automatic transmission" line is for: the real automatics (AT, DCT) when the scope has any. A Toyota
 * book calls its CVT an "automatic" (C-HR 2017, 28 Nov), so only when no car in scope has a real automatic does the
 * line go on the cars with any gearbox that is not a manual. A model with a 4AT and a CVT never gets the AT fluid on
 * its CVT cars (code review 29 Nov).
 */
function automaticCars(cars: PlaceCar[]): PlaceCar[] {
  const real = cars.filter((v) => hasGearbox(v.transmission, "automatic"));
  if (real.length) return real;
  return cars.filter((v) => {
    const parts = String(v.transmission ?? "").toLowerCase().split(/[\/,+]| or /).map((p) => p.trim()).filter(Boolean);
    return parts.some((p) => !/(^|[^a-z])\d*mt\b|manual/.test(p));
  });
}

/**
 * The remark Roam places a value by. A gearbox fluid whose own name says its gearbox ("Toyota Genuine CVT Fluid FE",
 * "Manual Transmission Gear Oil") is for that gearbox even when the reader dropped the table heading ("Multidrive").
 */
export function placingRemark(kind: string, key: string, appliesTo: string | null, value: unknown): string | null {
  if (kind !== "fluid" || !/^transmission_fluid/.test(key)) return appliesTo;
  if (gearboxOf(flatWords(appliesTo))) return appliesTo;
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

/** The engine codes as the page prints them ("1KR-VET"), without fluid or fuel standards. */
export function printedEngineCodes(appliesTo: string | null | undefined): string[] {
  return String(appliesTo ?? "")
    .split(/[\s,;:/()]+/)
    .map((w) => w.replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, ""))
    .filter((w) => {
      const c = compactCode(w);
      return c.length >= 4 && /[a-z]/.test(c) && /\d/.test(c) && !STANDARD_CODE.test(c);
    });
}

/** Engine-code-like words of a printed remark, compacted ("1krvet"). */
export function engineCodesIn(appliesTo: string | null | undefined): string[] {
  return printedEngineCodes(appliesTo).map(compactCode);
}

export type CarPart = "engine" | "hybrid" | "turbo" | "transfer" | "neutral";

/**
 * "Part of the car" words (review §5.3): the remark says which part a fluid is for, not which car. A hybrid part
 * ("Power control unit") is only on hybrid cars, an intercooler only on turbo cars, a transfer only on 4WD cars;
 * "Gasoline engine", "Transaxle", "Differential" are on every car the book covers.
 */
export const PART_WORDS: Array<{ part: CarPart; words: RegExp }> = [
  { part: "hybrid", words: /\b(power control unit|pcu|inverter( with converter)?|hybrid (system|transaxle|battery)|electric motor|motor generator)\b/g },
  { part: "turbo", words: /\b(intercooler|inter cooler|charge air cooler)\b/g },
  { part: "transfer", words: /\b(transfer( case)?|rear differential|propeller shaft)\b/g },
  { part: "engine", words: /\b(gasoline|petrol|diesel)? ?engine( coolant| oil| cooling system)?\b/g },
  { part: "neutral", words: /\b(transaxle|front differential|differential|brake( system)?|clutch|power steering|washer)\b/g },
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

// ---------------------------------------------------------------------------
// Fuel
// ---------------------------------------------------------------------------

export type FuelKind = "cng" | "diesel" | "petrol" | "hybrid";

/**
 * The fuel words a manual prints (owner rule, BU-ENG-21): CNG車 / ＣＮＧ車 / 圧縮天然ガス, ガソリン車, ディーゼル車,
 * ハイブリッド車, and the English the reader writes ("CNG vehicles", "Diesel", "Gasoline", "Hybrid"). Read on flat
 * lowercase words, so the caller turns the Japanese into these words first (canonicalFuelWords).
 */
export const FUEL_WORDS: Array<{ fuel: FuelKind; words: RegExp }> = [
  { fuel: "cng", words: /\b(cng|compressed natural gas)\b/g },
  { fuel: "diesel", words: /\bdiesel\b/g },
  { fuel: "hybrid", words: /\bhybrid\b/g },
  { fuel: "petrol", words: /\b(gasoline|petrol)\b/g },
];

/** "Except hybrid", "without diesel": a fuel word that takes the cars away, not toward. */
const FUEL_EXCEPT = /\b(except|without|non|other than)( the)? (cng|diesel|hybrid|petrol|gasoline)\b/g;

/** A "hybrid" that names a part ("hybrid system", "power control unit") is a part word, never a fuel (review §5.3). */
const HYBRID_PART = /\b(power control unit|pcu|inverter( with converter)?|hybrid (system|transaxle|battery)|electric motor|motor generator)\b/i;

/**
 * The book's Japanese fuel words in the English the rule reads: ＣＮＧ車 → CNG, ガソリン車 → petrol, ハイブリッド車 →
 * hybrid, ディーゼル車 → diesel, 圧縮天然ガス → CNG. NFKC turns the full-width ＣＮＧ into CNG first.
 */
export function canonicalFuelWords(printed: string | null | undefined): string {
  return String(printed ?? "")
    .normalize("NFKC")
    .replace(/圧縮天然ガス|天然ガス/g, " CNG ")
    .replace(/ハイブリッド/g, " hybrid ")
    .replace(/ディーゼル/g, " diesel ")
    .replace(/ガソリン/g, " petrol ");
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
  return isHybrid(car) || /\bhybrid\b|petrol electric/.test(fuelText(car));
}

function isElectricCar(car: PlaceCar): boolean {
  return !isHybridCar(car) && /\belectric\b/.test(fuelText(car));
}

/** Petrol, and every car whose fuel columns do not prove another fuel (the hybrid's engine is petrol). */
export function isPetrolCar(car: PlaceCar): boolean {
  if (isCngCar(car) || isDieselCar(car) || isElectricCar(car)) return false;
  return !/\b(hydrogen|fuel cell)\b/.test(fuelText(car));
}

function matchesFuel(car: PlaceCar, fuel: FuelKind): boolean {
  if (fuel === "cng") return isCngCar(car);
  if (fuel === "diesel") return isDieselCar(car);
  if (fuel === "hybrid") return isHybridCar(car);
  return isPetrolCar(car);
}

/**
 * The fuels a printed remark names, the fuels it rules out ("except hybrid"), and what is left of it. A part word
 * ("hybrid system", "power control unit") stays out of this: it belongs to remarkTargets. Read on the remark itself
 * (after canonicalFuelWords), so a dash keeps an engine code whole when the rest is placed again.
 */
export function fuelsIn(printed: string): { fuels: FuelKind[]; except: FuelKind[]; rest: string } {
  const asFuel = (word: string): FuelKind =>
    word === "cng" ? "cng" : word === "diesel" ? "diesel" : word === "hybrid" ? "hybrid" : "petrol";
  let rest = String(printed ?? "");
  const except: FuelKind[] = [];
  for (const m of rest.matchAll(new RegExp(FUEL_EXCEPT.source, "gi"))) except.push(asFuel(m[3].toLowerCase()));
  rest = rest.replace(new RegExp(FUEL_EXCEPT.source, "gi"), " ");
  const fuels: FuelKind[] = [];
  const hybridIsPart = HYBRID_PART.test(rest);
  for (const f of FUEL_WORDS) {
    if (f.fuel === "hybrid" && hybridIsPart) continue;
    const words = new RegExp(f.words.source, "gi");
    if (words.test(rest)) {
      fuels.push(f.fuel);
      rest = rest.replace(words, " ");
    }
  }
  return { fuels: [...new Set(fuels)], except: [...new Set(except)], rest: rest.replace(/\s+/g, " ").trim() };
}


/** Whether what is left of a remark still names a version (drivetrain, engine, gearbox, fuel), not only filler words. */
function namesVersion(rest: string): boolean {
  return /\b(2wd|4wd|awd|fwd|ff|turbo|hybrid|diesel|cng|gasoline|petrol|manual|automatic|cvt|multidrive)\b/.test(rest) ||
    engineCodesIn(rest).length > 0;
}

/** Words that say nothing about which car ("Vehicles with", "models", "type"). */
const FILLER = /\b(vehicles?|cars?|models?|with|without|equipped|type|for|the|a|an|and|or|all|except|only|grade|area|countries)\b/g;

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
  ask?: "engine" | "remark" | "market" | "merged" | "none-in-scope" | "car-market";
  /** The cars the gate turned away (wrong engine / market), for the check screen's banner. */
  refused?: string[];
};

/**
 * The cars a printed remark points at (fail-closed). The gate first keeps only the cars the book covers; then the
 * remark narrows. A remark Roam cannot place ticks NO car and says so — the owner chooses.
 */
export function tickVersions(appliesTo: string | null, versions: PlaceCar[], book?: PlaceBook | null): Tick {
  const gated = versions.filter((v) => gateCovers(book, v).fits);
  const refused = versions.filter((v) => !gated.includes(v)).map((v) => v.id);
  const withRefused = (t: Tick): Tick => (refused.length ? { ...t, refused } : t);
  if (!versions.length) return { ids: [], resolved: false, ask: "none-in-scope" };
  if (!gated.length) return withRefused({ ids: [], resolved: false, ask: noneWhy(book, versions) });
  // The book prints its fuel words in Japanese: read them as the English the rule speaks (BU-ENG-21).
  const printed = canonicalFuelWords(appliesTo);
  const t = place(flatWords(printed), printed, gated, book);
  // The kind of car the page names exists, but the gate turned it away (another engine or market, or a market not
  // proven yet): it is another book's car, never a "missing vehicle" to add again (code review 29 Nov: the European
  // manual-gearbox C-HR seen from a Japanese book).
  const codes = engineCodesIn(appliesTo);
  if (t.missing) {
    const others = versions.filter((v) => !gated.includes(v));
    const alt = others.length ? place(flatWords(printed), printed, others, { ...book, marketGate: false }) : null;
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

function place(note: string, printed: string, cars: PlaceCar[], book: PlaceBook | null | undefined): Tick {
  if (!note) return wholeScope(cars);

  // Market: where the car is sold, read against the book's own market.
  const market = marketsNamedBy(note, book?.market);
  if (market) {
    if (market.merged) return { ids: [], resolved: false, ask: "merged" };
    if (market.unknown.length) return { ids: [], resolved: false, ask: "market", otherMarket: market.unknown.join(", ") };
    if (market.otherEdition) return { ids: [], resolved: true, otherMarket: MARKET_LABELS[market.otherEdition] };
    const fit = book?.marketGate ? cars.filter((v) => toMarket(v.market) === market.include[0]) : cars;
    if (!fit.length) return { ids: [], resolved: false, ask: "market" };
    return namesVersion(market.rest) ? place(market.rest, market.rest, fit, book) : wholeScope(fit);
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
    if (namesVersion(rest) || engineCodesIn(fuel.rest).length || remarkTargets(rest).parts.length) {
      return place(rest, fuel.rest, fit, book);
    }
    return { ids: [], resolved: false, ask: "remark" };
  }

  // A gearbox the page names ("Vehicles with a manual transmission", "Multidrive", "Automatic transmission").
  const gearbox = gearboxOf(note);
  if (gearbox) {
    const fit = gearbox === "automatic" ? automaticCars(cars) : cars.filter((v) => hasGearbox(v.transmission, gearbox));
    if (!fit.length) {
      return cars.every((v) => String(v.transmission ?? "").trim())
        ? { ids: [], resolved: false, missing: GEARBOX_NAME[gearbox] }
        : { ids: [], resolved: false, ask: "remark" };
    }
    const rest = note.replace(GEARBOX_WORDS[gearbox], " ").replace(/\s+/g, " ").trim();
    return namesVersion(rest) ? place(rest, rest, fit, book) : { ids: fit.map((v) => v.id), resolved: true };
  }

  // The manual is law: a 4WD figure never goes on a 2WD car. No version of that kind → it is missing.
  if (/\b4wd\b|\bawd\b|four wheel/.test(note)) {
    const ids = cars.filter((v) => is4wd(v)).map((v) => v.id);
    return ids.length ? { ids, resolved: true } : { ids: [], resolved: false, missing: "4WD" };
  }
  if (/\b2wd\b|\bfwd\b|\bff\b|front wheel/.test(note)) {
    const ids = cars.filter((v) => /\b2wd\b|\bfwd\b|\bff\b|front wheel/.test(carWords(v))).map((v) => v.id);
    return ids.length ? { ids, resolved: true } : { ids: [], resolved: false, missing: "2WD" };
  }

  // An engine code the page prints ("1KR-VET"), matched whole, so 1KR-VET never ticks a 1KR-FE car.
  const codes = engineCodesIn(printed);
  if (codes.length) {
    const ids = cars.filter((v) => codes.includes(compactCode(v.engineCode))).map((v) => v.id);
    if (ids.length) return { ids, resolved: true };
    if (cars.every((v) => compactCode(v.engineCode))) {
      return { ids: [], resolved: false, missing: printedEngineCodes(printed).map((c) => c.toUpperCase()).join(", ") };
    }
    // Some cars have no engine code on record: the code may still be in their own words (the label), below.
  }

  if (/\bhybrid\b/.test(note)) {
    const except = /\b(except|without|non|other than)( the)? hybrid\b/.test(note);
    const ids = cars.filter((v) => isHybrid(v) !== except).map((v) => v.id);
    return ids.length ? { ids, resolved: true } : { ids: [], resolved: false, missing: except ? "NON-HYBRID" : "HYBRID" };
  }
  if (/turbo/.test(note)) {
    const except = /except|without|non turbo/.test(note);
    const ids = cars.filter((v) => isTurbo(v) !== except).map((v) => v.id);
    return ids.length ? { ids, resolved: true } : { ids: [], resolved: false, ask: "remark" };
  }

  // A part of the car ("Power control unit", "Gasoline engine", "Intercooler").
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
    if (target.parts.includes("hybrid")) fit = fit.filter(isHybrid);
    if (target.parts.includes("turbo")) fit = fit.filter(isTurbo);
    if (target.parts.includes("transfer")) fit = fit.filter(is4wd);
    if (!fit.length) {
      const need = target.parts.includes("hybrid") ? "HYBRID" : target.parts.includes("turbo") ? "TURBO" : "4WD";
      return { ids: [], resolved: false, missing: need };
    }
    const rest = target.rest.replace(FILLER, " ").replace(/\s+/g, " ").trim();
    if (namesVersion(rest)) return place(rest, rest, fit, book);
    if (rest) return { ids: [], resolved: false, ask: "remark" };
    return wholeScope(fit);
  }

  // A trim or code the version's own words carry ("Facelift"): every word must be in the version's words.
  const noteWords = note.replace(FILLER, " ").split(" ").filter((w) => w.length >= 3);
  if (noteWords.length) {
    const ids = cars.filter((v) => noteWords.every((word) => carWords(v).includes(word))).map((v) => v.id);
    if (ids.length) return { ids, resolved: true };
  }

  return { ids: [], resolved: false, ask: "remark" };
}

/**
 * Tyres and bulbs: every size and lamp the page lists is for the cars the book covers (a car has one of them; the
 * owner narrows). The book's engine must still be known, or the sizes could be another engine's.
 */
export function tickWholeBook(versions: PlaceCar[], book?: PlaceBook | null): Tick {
  const gated = versions.filter((v) => gateCovers(book, v).fits);
  const refused = versions.filter((v) => !gated.includes(v)).map((v) => v.id);
  const t: Tick = gated.length
    ? engineProven(wholeScope(gated), gated, book, false)
    : { ids: [], resolved: false, ask: noneWhy(book, versions) };
  return refused.length ? { ...t, refused } : t;
}

/** One row of a book, placed: tyres and bulbs take the whole book, everything else its own remark. */
export function placeRow(
  row: { kind: string; key: string; appliesTo: string | null; value: unknown },
  versions: PlaceCar[],
  book?: PlaceBook | null,
): Tick {
  return row.kind === "tyre" || row.kind === "bulb"
    ? tickWholeBook(versions, book)
    : tickVersions(placingRemark(row.kind, row.key, row.appliesTo, row.value), versions, book);
}

/** The plain sentence a reviewer reads under a row that has no car. Null when the row is placed. */
export function tickNote(tick: Tick, appliesTo: string | null): string | null {
  if (tick.otherMarket && !tick.ask) {
    return `The page prints this for ${tick.otherMarket}, not for this book's market, so no car is ticked; the value stays in the book.`;
  }
  if (tick.missing) {
    return `The manual gives this figure for ${tick.missing}, and the cars this book covers have no ${tick.missing} version, so no car is ticked.`;
  }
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
    default:
      return null;
  }
}
