/**
 * R9-3 — "Cars this book can fill", shown before a book is sent.
 *
 * The upload builds a `maintenance_manual` row and placement's own loader `placeCarsOf` turns it into the catalogue cars
 * the book may fill (`maintenance_manual_car_match.ts`), then `gateCovers` decides per car (engine, market, powertrain,
 * 型式 codes — `manual_placement.ts`). This file does exactly that on a row that was never written: one pure planner over
 * in-memory cars, and the route only loads them. No AI call, no database write.
 *
 * The owner wanted three things named in plain words before the PDF is sent, each one found by the 5 Dec Step 8
 * re-check only after an upload (S8-01 … S8-03):
 *   (a) a family the identify answer adds whose cars are ALL a different powertrain from the book's own facts (the petrol
 *       GE books were given the IMA hybrid family). It is dropped from the preview and from `extra_platform_ids`.
 *   (b) the book's engine left unanswered while its scope is one engine size with exactly one car that has an engine
 *       code: Roam will use that code (the same proof `engineProven`, R8-05f, accepts), and the upload sends it.
 *   (c) a car in the book's own families with no engine code, no years or no market (a quick-added car): the row goes to
 *       Needs you with the car named, so the owner fills it in Vehicles first.
 *
 * The cars the preview lists are exactly the cars the placement rule accepts — the cars `planDraftTicks` can tick. A car
 * that is turned away is named as a blocker in plain words; the preview never guesses a car in.
 */
import {
  compactCode,
  gateCovers,
  powertrainOfCar,
  toMarket,
  toPowertrain,
  type GateWhy,
  type PlaceCar,
} from "./manual_placement.ts";
import { placeBookOf } from "./maintenance_manual_car_match.ts";

/** One specifications page's own grade and the size its grade prints (`仕様：13G` → 1317). */
export type ScopeGrade = { pdf_page: number; grade: string; cc: number | null };

/** The cars of one family as the catalogue holds them (for (a): a whole family is judged, not just the book's model). */
export type ScopeFamilyCars = Record<string, PlaceCar[]>;

/** The engine / page facts the browser read once (`readBookFacts`), narrowed to what the preview reads. */
export type ScopeFacts = {
  /** `{ pdf page → cc }`: the engine size each specifications page is for. Empty: the book has no such page. */
  pageEngineCc: Record<string, number> | null;
  grades: ScopeGrade[];
};

export type ScopePreviewCar = {
  id: string;
  /** The car's short 型式 code ("GK3"), or its trim / engine code when the catalogue has none. */
  code: string;
  /** The car's own engine size in cc (the catalogue's `engine_displacement_cc`). */
  cc: number | null;
  /** The specifications pages whose own size is this car's (empty: no such page in the book). */
  pages: number[];
  /** The grades those pages print ("13G"), in page order. */
  grades: string[];
};

/** One page group: a specifications page's own engine size and the cars that size fills. */
export type ScopePreviewGroup = { title: string; pages: number[]; grades: string[]; cars: string[] };

export type ScopePreviewAnswer = {
  /** "Cars this book can fill: GK3 (13G pages) · GK5 (15X / RS pages)" — or "…: none". */
  line: string;
  /** Exactly the cars `gateCovers` accepts: the cars `planDraftTicks` can tick. */
  cars: ScopePreviewCar[];
  /** The same cars, per specifications page group (R9-3: "returns the cars per page group"). */
  groups: ScopePreviewGroup[];
  /** Information only: a family (a) dropped, an engine (b) Roam will answer with. */
  notes: string[];
  /** Why the cars outside the list are not filled, in plain words (information only). */
  blockers: string[];
  /** The main family, and the extras the upload must send — (a) drops the families left out here. */
  platform_id: string;
  extra_platform_ids: string[];
  dropped_families: Array<{ platform_id: string; name: string; reason: string }>;
  /** (b) The engine the upload must send (the answer above), or the client's own answer as it stands. */
  engine_codes: string[] | null;
  /** (b) "Roam will use L15Z (the only 1,498 cc car)" — null when the book itself answered the engine. */
  engine_note: string | null;
  /** (c) The plain Needs-you line when a car of the book's own families is not filled in. */
  needs_you: string | null;
  /** "No car can be filled: …" — set only when the list has no car at all. */
  no_cars_reason: string | null;
};

const POWERTRAIN_WORDS: Record<string, string> = {
  ice: "a petrol car",
  mhev: "a mild-hybrid car",
  hev: "a hybrid car",
  phev: "a plug-in hybrid car",
  erev: "a range-extended electric car",
  bev: "an electric car",
  fcev: "a fuel-cell car",
};

function powertrainWords(kind: string | null): string {
  return (kind && POWERTRAIN_WORDS[kind]) || "a different kind of car";
}

/**
 * The catalogue's 型式 code in the words a person reads: "DBA-GK3" → "GK3", "6AA-MAXH10-AHXEX" → "MAXH10",
 * "NCP58G" → "NCP58G". Null when the car carries none.
 */
export function shortCarCode(value: unknown): string | null {
  const code = String(value ?? "").normalize("NFKC").trim().toUpperCase();
  if (!code) return null;
  const parts = code.split(/[-‐–—\s]+/).filter(Boolean);
  if (!parts.length) return null;
  if (parts.length === 1) return parts[0];
  // "DBA-GK3" and "6AA-MAXH10-AHXEX" both name the chassis in the second part; "GK3-13G" keeps its first.
  return /^[0-9A-Z]{3}$/.test(parts[0]) ? parts[1] ?? parts[0] : parts[0];
}

/** The words the preview names one car by: "Honda Fit GK3". */
function carName(row: Record<string, unknown>, car: PlaceCar): string {
  const make = String(row.make ?? "").trim();
  const model = String(row.model ?? "").trim();
  const code = shortCarCode(car.modelCode) ?? String(car.trim ?? "").trim();
  return [make, model, code].filter(Boolean).join(" ") || car.label || "This car";
}

/** The page-group label of one grade list: "13G" → "13G pages". */
function pagesTitle(grades: string[], cc: number | null): string {
  if (grades.length) return `${grades.join(" / ")} pages`;
  if (cc != null) return `${formatCc(cc)} cc pages`;
  return "all pages";
}

function formatCc(cc: number): string {
  return Number(cc).toLocaleString("en-US");
}

/** A car's own missing facts (c), in the words the row shows: "engine code", "years", "market". */
export function missingCarFacts(car: PlaceCar): string[] {
  const missing: string[] = [];
  if (!compactCode(car.engineCode)) missing.push("engine code");
  if (car.yearFrom == null) missing.push("years");
  if (!toMarket(car.market)) missing.push("market");
  return missing;
}

/** "Honda Fit GK3 has no engine code / years / market — fill it in Vehicles first". */
function notFilledIn(row: Record<string, unknown>, car: PlaceCar): string {
  return `${carName(row, car)} has no ${missingCarFacts(car).join(" / ")} — fill it in Vehicles first.`;
}

/** The engine size every car of a list has; null unless they all carry the same one. */
function oneSize(cars: PlaceCar[]): number | null {
  const sizes = cars.map((car) => (car.engine_displacement_cc == null ? null : Number(car.engine_displacement_cc)));
  if (!sizes.length || sizes.some((size) => size == null || !Number.isFinite(size))) return null;
  const first = sizes[0] as number;
  return sizes.every((size) => size === first) ? first : null;
}

/** The pages of the book whose own engine size is this car's (±10 cc, the placement rule's own tolerance). */
function pagesOfCar(car: PlaceCar, pageEngineCc: Record<string, number> | null): number[] {
  const cc = car.engine_displacement_cc == null ? null : Number(car.engine_displacement_cc);
  if (!pageEngineCc || cc == null || !Number.isFinite(cc)) return [];
  return Object.entries(pageEngineCc)
    .filter(([, pageCc]) => Math.abs(Number(pageCc) - cc) <= 10)
    .map(([page]) => Number(page))
    .filter((page) => Number.isInteger(page) && page >= 1)
    .sort((a, b) => a - b);
}

function gradesOf(pages: number[], facts: ScopeFacts): string[] {
  const byPage = new Map<number, string>();
  for (const grade of facts.grades) {
    const words = String(grade.grade ?? "").trim();
    if (!words) continue;
    // A page may print several grades: keep each, in the page's own order.
    if (!byPage.has(grade.pdf_page)) byPage.set(grade.pdf_page, words);
  }
  const out: string[] = [];
  for (const page of pages) {
    const words = byPage.get(page);
    if (words && !out.includes(words)) out.push(words);
  }
  return out;
}

/** The words a gate turned a car away by, and whether more than one car shares them (the preview groups them). */
const WHY_WORDS: Record<Exclude<GateWhy, "fits">, string> = {
  "unknown-market": "has no market yet",
  "wrong-market": "is sold in another market",
  "unknown-engine": "has no engine code",
  "wrong-engine": "is another engine",
  "unknown-powertrain": "has no proven kind of car",
  "wrong-powertrain": "is a different kind of car",
  "other-car": "is outside the 型式 codes the book prints",
};

/**
 * The preview of one book's scope. Pure: every car is handed in, nothing is loaded or written.
 *
 * `familyCars` holds every car of every family the identify answer names (the main family and each extra), so (a) can
 * judge a whole family and (c) can name a car the book's own families hold. `engineCodes` is what the upload would save
 * from the client's own list (null = not answered); `settledEngine` is the engine upload-url settles from the families'
 * own cars when the client answers none (one engine only), so a book that already answers its engine is never asked
 * again.
 */
export function readScopePreview(args: {
  row: Record<string, unknown>;
  cars: PlaceCar[];
  familyCars?: ScopeFamilyCars;
  familyNames?: Record<string, string>;
  facts?: ScopeFacts;
  engineCodes?: string[] | null;
  settledEngine?: string | null;
}): ScopePreviewAnswer {
  const { row, cars } = args;
  const facts: ScopeFacts = args.facts ?? { pageEngineCc: null, grades: [] };
  const platformId = String(row.platform_id ?? "").trim();
  const extraIds = [...new Set((Array.isArray(row.extra_platform_ids) ? row.extra_platform_ids : []).map((id) => String(id ?? "").trim()))]
    .filter((id) => id && id !== platformId);
  const familyCars = args.familyCars ?? {};
  const familyNames = args.familyNames ?? {};

  // (a) A family the answer adds whose cars are ALL a different powertrain from the book's own facts: the petrol GE books
  // were given the IMA hybrid family. Dropped from the preview and from the families the upload sends.
  const bookPowertrain = toPowertrain(row.powertrain);
  const droppedFamilies: ScopePreviewAnswer["dropped_families"] = [];
  const keptExtras: string[] = [];
  for (const id of extraIds) {
    const ofFamily = familyCars[id] ?? [];
    const kinds = ofFamily.map((car) => powertrainOfCar(car));
    const allOther = Boolean(bookPowertrain) && ofFamily.length > 0 &&
      kinds.every((kind) => kind != null && kind !== bookPowertrain);
    if (!allOther) {
      keptExtras.push(id);
      continue;
    }
    const familyName = String(familyNames[id] ?? "That family").trim();
    const kindsWords = [...new Set(kinds.map((kind) => powertrainWords(String(kind))))].join(" / ");
    droppedFamilies.push({
      platform_id: id,
      name: familyName,
      reason: `${familyName} was left out: every car in it is ${kindsWords} and the book is ${powertrainWords(String(bookPowertrain))}.`,
    });
  }

  const families = [...new Set([platformId, ...keptExtras].filter(Boolean))];
  // The engine the upload would save: the caller's answer (the route normalises it), else the row's own list.
  const engineInput = args.engineCodes !== undefined
    ? args.engineCodes
    : Array.isArray(row.engine_codes)
    ? (row.engine_codes as unknown[]).map(String)
    : null;
  const answeredEngine = engineInput == null
    ? args.settledEngine
      ? [args.settledEngine]
      : null
    : [...new Set(engineInput.map((code) => String(code ?? "").trim()).filter(Boolean))];

  const bookOf = (engineCodes: string[] | null) => placeBookOf({ ...row, engine_codes: engineCodes, extra_platform_ids: keptExtras });
  const gated = (engineCodes: string[] | null) =>
    cars.map((car) => ({ car, gate: gateCovers(bookOf(engineCodes), car) }));

  // (b) The book's engine stays unanswered, but its whole scope is one engine size with exactly one car that has a code.
  let engineCodes = answeredEngine;
  let engineNote: string | null = null;
  if (engineCodes == null) {
    const open = gated(null).filter((entry) => entry.gate.fits).map((entry) => entry.car);
    const size = oneSize(open);
    const coded = open.filter((car) => compactCode(car.engineCode));
    if (size != null && coded.length === 1) {
      engineCodes = [String(coded[0].engineCode)];
      engineNote = `Roam will use ${String(coded[0].engineCode)} (the only ${formatCc(size)} cc car).`;
    }
  }

  const book = bookOf(engineCodes);
  const judged = cars.map((car) => ({ car, gate: gateCovers(book, car) }));
  const refused = judged.filter((entry) => !entry.gate.fits);
  const fitted = judged.filter((entry) => entry.gate.fits).map((entry) => entry.car);

  // The cars the book can fill, in the catalogue's own order, with each one's pages and grades.
  const previewCars: ScopePreviewCar[] = fitted.map((car) => {
    const pages = pagesOfCar(car, facts.pageEngineCc);
    const code = (shortCarCode(car.modelCode) ?? String(car.trim ?? "").trim()) ||
      // No code on file: the car's own words, never its database number.
      [String(car.model ?? "").trim(), String(car.drivetrain ?? "").trim(), "(no code on file)"].filter(Boolean).join(" ");
    return { id: car.id, code, cc: car.engine_displacement_cc == null ? null : Number(car.engine_displacement_cc), pages, grades: gradesOf(pages, facts) };
  });

  // One entry per car code: two versions of the same 型式 (2WD and 4WD) are one car on this line.
  const entries = new Map<string, { code: string; pages: number[]; grades: string[]; cc: number | null }>();
  for (const car of previewCars) {
    const key = car.code.toLowerCase();
    const entry = entries.get(key);
    if (!entry) {
      entries.set(key, { code: car.code, pages: [...car.pages], grades: [...car.grades], cc: car.cc });
      continue;
    }
    for (const page of car.pages) if (!entry.pages.includes(page)) entry.pages.push(page);
    for (const grade of car.grades) if (!entry.grades.includes(grade)) entry.grades.push(grade);
  }
  const lineEntries = [...entries.values()].sort((a, b) => (a.pages[0] ?? 9999) - (b.pages[0] ?? 9999) || a.code.localeCompare(b.code));
  const line = lineEntries.length
    ? `Cars this book can fill: ${lineEntries.map((entry) =>
      entry.pages.length || entry.grades.length ? `${entry.code} (${pagesTitle(entry.grades, entry.cc)})` : entry.code
    ).join(" · ")}`
    : "Cars this book can fill: none";

  // The cars per page group: each specifications page's own engine size, and the cars of that size.
  const groups: ScopePreviewGroup[] = [];
  const pageEngineCc = facts.pageEngineCc ?? {};
  const bySize = new Map<number, number[]>();
  for (const [page, cc] of Object.entries(pageEngineCc)) {
    const n = Number(cc);
    if (!Number.isFinite(n)) continue;
    bySize.set(n, [...(bySize.get(n) ?? []), Number(page)]);
  }
  const grouped = new Set<string>();
  for (const [cc, pages] of [...bySize.entries()].sort((a, b) => Math.min(...a[1]) - Math.min(...b[1]))) {
    const groupCars = previewCars.filter((car) => car.cc != null && Math.abs(car.cc - cc) <= 10);
    if (!groupCars.length) continue;
    for (const car of groupCars) grouped.add(car.id);
    const grades = gradesOf([...pages].sort((a, b) => a - b), facts);
    groups.push({
      title: pagesTitle(grades, cc),
      pages: [...pages].sort((a, b) => a - b),
      grades,
      cars: [...new Set(groupCars.map((car) => car.code))],
    });
  }
  const ungrouped = previewCars.filter((car) => !grouped.has(car.id));
  if (ungrouped.length) {
    groups.push({ title: "any page", pages: [], grades: [], cars: [...new Set(ungrouped.map((car) => car.code))] });
  }

  // (c) A car in the book's own families that nothing can be filled on: no engine code, no years or no market.
  const familyCarIds = new Set<string>();
  for (const family of families) for (const car of familyCars[family] ?? []) familyCarIds.add(String(car.id));
  // Every car a family holds, by id when the families were handed in, else by the family's own id.
  const mine = familyCarIds.size
    ? cars.filter((car) => familyCarIds.has(String(car.id)))
    : cars.filter((car) => families.includes(String(car.platformId ?? "")));
  // R9-3-01 (Claude review): a car the book can never fill for a proven reason (another market, another kind of car,
  // another engine) is not the owner's to fill in for THIS book — gateCovers checks the engine first, so a missing engine
  // code would otherwise hide that the car is a UK car or a hybrid and stop a book that uploads today.
  const incomplete = mine.filter((car) => missingCarFacts(car).length > 0 && !provenOut(book, car));
  const needsYou = incomplete.length ? notFilledIn(row, incomplete[0]) : null;

  // Every car turned away, in plain words. Information only: the row's status never changes for these.
  const counts = new Map<string, number>();
  for (const entry of refused) {
    const words = WHY_WORDS[entry.gate.why as Exclude<GateWhy, "fits">];
    if (!words) continue;
    counts.set(words, (counts.get(words) ?? 0) + 1);
  }
  const blockers = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([words, n]) => `${n} ${n === 1 ? "car" : "cars"} ${words}.`);

  // Why nothing can be filled at all (the row then goes to Needs you).
  const noCarsReason = fitted.length ? null : noCarsWords(row, cars, mine, refused);

  return {
    line,
    cars: previewCars,
    groups,
    notes: [...droppedFamilies.map((family) => family.reason), ...(engineNote ? [engineNote] : [])],
    blockers,
    platform_id: platformId,
    extra_platform_ids: keptExtras,
    dropped_families: droppedFamilies,
    engine_codes: engineCodes,
    engine_note: engineNote,
    needs_you: needsYou,
    no_cars_reason: noCarsReason,
  };
}

/**
 * True when the car is outside the book for a reason its own filled-in facts prove, whatever else it lacks: a market
 * that is not the book's, a kind of car that is not the book's, or an engine code the book's engine is not. Each test is
 * the gate's own, read on its own so the gate's engine-first order cannot hide it.
 */
function provenOut(book: ReturnType<typeof placeBookOf>, car: PlaceCar): boolean {
  if (book?.marketGate) {
    const carMarket = toMarket(car.market);
    if (carMarket && carMarket !== toMarket(book.market)) return true;
  }
  const wantPowertrain = toPowertrain(book?.powertrain);
  if (wantPowertrain) {
    const carPowertrain = powertrainOfCar(car);
    if (carPowertrain && carPowertrain !== wantPowertrain) return true;
  }
  const engines = (book?.engineCodes ?? null)?.map(compactCode).filter(Boolean) ?? null;
  const own = compactCode(car.engineCode);
  if (engines && engines.length && own && !engines.includes(own)) return true;
  return false;
}

/**
 * Why the book fills no car: the cars of its own families first, so the answer is about the cars the book is for (a
 * Toyota book that also reaches other families' cars is never told about those). Null when the scope is empty for a
 * reason no gate word names.
 */
function noCarsWords(
  row: Record<string, unknown>,
  cars: PlaceCar[],
  mine: PlaceCar[],
  refused: Array<{ car: PlaceCar; gate: { why: GateWhy } }>,
): string | null {
  if (!cars.length) return "No car can be filled: no car of this make and model is in the book's build years.";
  const list = mine.length ? mine : cars;
  const whyOf = (car: PlaceCar): GateWhy => refused.find((entry) => entry.car.id === car.id)?.gate.why ?? "fits";
  const has = (why: GateWhy) => list.some((car) => whyOf(car) === why);
  const name = String(row.model ?? row.make ?? "").trim();
  const of = name ? `the ${name}'s cars` : "the cars";
  if (has("unknown-market")) return `No car can be filled: ${name || "the car"} has no market yet.`;
  if (list.every((car) => whyOf(car) === "wrong-market")) return `No car can be filled: ${of} are sold in another market.`;
  if (has("unknown-engine") || has("wrong-engine")) {
    return `No car can be filled: ${of} do not have the book's engine.`;
  }
  if (has("unknown-powertrain") || has("wrong-powertrain")) {
    return `No car can be filled: ${of} are a different kind of car from the book's.`;
  }
  if (has("other-car")) return `No car can be filled: ${of} are outside the 型式 codes the book prints.`;
  return `No car can be filled: ${of} are turned away by the book's own engine, market or 型式 codes.`;
}
