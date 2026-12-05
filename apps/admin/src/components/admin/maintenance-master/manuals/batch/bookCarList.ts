/**
 * BU-ENG-74 — "Cars this book prints": the list a book's 型式 table and fluid table give, set against the catalogue.
 *
 * Every BU-ENG-69 paste was this list done by hand: the cars a book prints that Roam lacked (New), the cars Roam had
 * with a fact missing or less precise than the book's (Fills in — market, gearbox, drive, start month, fuel, turbo /
 * hybrid word, body), and, when a model's books are read together, the builds the next edition no longer prints
 * (Build ends). A car Roam already has with every fact the book prints is Complete.
 *
 * Nothing is guessed: each fact is the book's own printed value (the payload `quickAddPlan` already builds from the
 * printed row, BU-ENG-20/24/31/36/41/64/74-01), with the page it is on. A fact is never cleared. A build ends only
 * where a later edition of the same model prints its table without that car, never from one book.
 *
 * Client only: the list is what the panel shows. `Add these cars` creates the New ones through the catalogue's own
 * create route and sends the rest to `POST /maintenance-manuals/book-cars` (`mm_apply_book_cars`).
 */
import type { VehicleCatalogCreatePayload, VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import { engineWords } from "./engineWords";
import type { BookSpecs } from "./bookCar";
import type { QuickAddCar, QuickAddPlan } from "./quickAddCar";

export type BookCarFactKey =
  | "market"
  | "transmission"
  | "drivetrain"
  | "production_start_month"
  | "production_end_year"
  | "production_end_month"
  | "fuel_category"
  | "fuel_type"
  | "engine_type"
  | "body_type";

export type BookCarFact = {
  key: BookCarFactKey;
  /** "Gearbox", "Drive", "Market", "Build start month", "Built". */
  label: string;
  /** What Roam has now, in plain words ("" = nothing). */
  from: string;
  /** What the book prints, in plain words. */
  to: string;
  /** The values sent to the server. `production_end_*` travel together. */
  set: Partial<Record<BookCarFactKey, string | number>>;
  /** What the car held when the list was built (the server checks it is still so). */
  expect: Partial<Record<BookCarFactKey, string | null>>;
  /** The page chip: "page 441" or "2019 book · page 342". */
  page: string;
  /** True when the book contradicts a value Roam already has (not just a blank or a less precise one). */
  disagrees?: boolean;
};

export type BookCarLine =
  | { kind: "new"; key: string; title: string; detail: string; page: string; car: QuickAddCar }
  | { kind: "fill"; key: string; carId: string; title: string; detail: string; facts: BookCarFact[] }
  | { kind: "ends"; key: string; carId: string; title: string; detail: string; facts: BookCarFact[] }
  | { kind: "complete"; key: string; carId: string; title: string; detail: string }
  /**
   * 2 Dec owner rule (the book is the truth): a catalogue car of the model, inside the years the books cover and of
   * the books' market, that no book prints. Removed on "Add these cars"; merged into `intoId` (the one printed car of
   * the same 型式) when people's records use it. The server decides delete / merge / hide.
   */
  | {
      kind: "remove";
      key: string;
      carId: string;
      title: string;
      detail: string;
      intoId: string | null;
      expect: { model: string | null; chassis_code: string | null; engine_code: string | null };
    };

export type BookCarList = {
  lines: BookCarLine[];
  /** True when the book prints no 型式 table (74-06): no car can be added from it. */
  noTable: boolean;
  /** The 型式 codes the book prints — saved on the book when it has none (74-04). */
  bookCodes: string[];
  /** "This book prints 3 cars. 1 is new, 1 needs a fact filled in, 1 is complete." */
  summary: string;
  /** "Add these cars (1 new · 1 filled in)"; "" when nothing is to be added. */
  buttonLabel: string;
};

export type BookEdition = { year: number; month: number | null };

export type BookCarListInput = {
  plan: QuickAddPlan;
  specs: BookSpecs | null;
  /** Every catalogue car of the book's make (retired copies are skipped here). */
  catalog: VehicleCatalogRecord[];
  /** The book's first edition (its own date): the build start of a New car, and which catalogue rows it speaks for. */
  edition: BookEdition | null;
  /** The book's market (JP, EU …) when the book proves it. */
  market: string | null;
  /** "2019 book · " on the model page, "" on the book's own row. */
  pagePrefix?: string;
};

const norm = (v: unknown) => String(v ?? "").trim().toUpperCase();
const blank = (v: unknown) => String(v ?? "").trim() === "";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

type CarLike = Partial<VehicleCatalogRecord> & { market?: string | null; status?: string | null; merged_into_id?: string | null };

function isLive(car: CarLike): boolean {
  return !car.merged_into_id && (car.status == null || car.status === "active");
}

/** month index (year*12+month) of a car's start / end; an end that is blank is open. */
const at = (year: number | null | undefined, month: number | null | undefined, fallback: number) =>
  year ? year * 12 + (month ?? fallback) : null;

function runCovers(car: CarLike, edition: BookEdition | null): boolean {
  if (!edition) return true;
  const ed = edition.year * 12 + (edition.month ?? 1);
  const start = at(car.production_start_year, car.production_start_month, 1) ?? -Infinity;
  const end = at(car.production_end_year, car.production_end_month, 12) ?? Infinity;
  return start <= ed && ed <= end;
}

function sameCar(car: CarLike, payload: VehicleCatalogCreatePayload): boolean {
  if (norm(car.make) !== norm(payload.make)) return false;
  const code = norm(payload.chassis_code);
  if (code) {
    if (norm(car.chassis_code) !== code) return false;
  } else if (norm(car.model) !== norm(payload.model) || !blank(car.chassis_code)) {
    return false;
  }
  const engine = norm(payload.engine_code);
  return !engine || blank(car.engine_code) || norm(car.engine_code) === engine;
}

/** Drive in one key: FF / FR / 4WD / 2WD; null = none. */
function driveKey(v: unknown): string | null {
  const d = norm(v);
  if (!d) return null;
  if (/4WD|AWD|4X4/.test(d)) return "4WD";
  if (/\bFR\b|RWD/.test(d)) return "FR";
  if (/\bFF\b|FWD/.test(d)) return "FF";
  if (/2WD/.test(d)) return "2WD";
  return d;
}

/** Two drives that can be the same car: equal, one blank, or "2WD" against the book's FF / FR. */
function driveFits(roam: unknown, book: unknown): boolean {
  const r = driveKey(roam);
  const b = driveKey(book);
  if (!r || !b || r === b) return true;
  const two = new Set(["2WD", "FF", "FR"]);
  return (r === "2WD" && two.has(b)) || (b === "2WD" && two.has(r));
}

const DRIVE_WORDS: Record<string, string> = { FF: "front-wheel drive", FR: "rear-wheel drive", "4WD": "4WD", "2WD": "2WD" };
const driveWords = (v: unknown) => DRIVE_WORDS[driveKey(v) ?? ""] ?? String(v ?? "").trim();

function gearboxWords(v: unknown): string {
  const t = String(v ?? "").trim();
  if (!t) return "";
  const parts = t.split("/").map((p) => p.trim()).filter(Boolean);
  const word = (p: string) => {
    const u = p.toUpperCase();
    if (/^\d*MT$/.test(u)) return "manual";
    if (u === "ECVT") return "automatic (hybrid)";
    if (u === "CVT") return "automatic (CVT)";
    if (/^\d+AT$/.test(u)) return `automatic (${u.replace("AT", "-speed")})`;
    if (u === "AT" || u === "AUTOMATIC") return "automatic";
    return p;
  };
  const words = parts.map(word);
  return words.length > 1 ? `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}` : words[0];
}

/**
 * The book's gearbox set against Roam's (BU-ENG-74): blank → the book's; the book adds a manual one Roam lacks →
 * Roam's own automatic word kept (`4AT` stays `4AT`) plus `/ MT`. Anything else is left as Roam has it.
 */
export function mergedGearbox(roam: unknown, book: unknown): string | null {
  const r = String(roam ?? "").trim();
  const b = String(book ?? "").trim();
  if (!b) return null;
  if (!r) return b;
  const hasMt = (t: string) => /\bMT\b|\d+MT\b/i.test(t);
  if (hasMt(b) && !hasMt(r)) return `${r} / MT`;
  return null;
}

/** The engine_type the book adds: blank → the book's; a turbo word Roam lacks → added to Roam's own words. */
export function mergedEngineType(roam: unknown, book: unknown): string | null {
  const r = String(roam ?? "").trim();
  const b = String(book ?? "").trim();
  if (!b) return null;
  if (!r) return b;
  if (/turbo/i.test(b) && !/turbo/i.test(r)) return /hybrid/i.test(r) ? `${r} Turbo` : `Turbo ${r}`;
  return null;
}

function carTitle(car: CarLike | VehicleCatalogCreatePayload): string {
  const engine = engineWords({
    type: (car.engine_type as string | null) ?? null,
    litres: (car.engine_displacement_l as number | null) ?? null,
    fuel: (car.fuel_type as string | null) ?? (car.fuel_category as string | null) ?? null,
  });
  return [`${car.make ?? ""} ${car.model ?? ""}`.trim(), engine, driveWords(car.drivetrain), gearboxWords(car.transmission)]
    .filter(Boolean)
    .join(" · ");
}

function runWords(year: number | null | undefined, month: number | null | undefined, endYear?: number | null, endMonth?: number | null): string {
  const side = (y: number, m: number | null | undefined) => (m ? `${MONTHS[m - 1]} ${y}` : String(y));
  if (!year) return "";
  if (endYear == null) return `built from ${side(year, month)}`;
  return `built ${side(year, month)} – ${side(endYear, endMonth)}`;
}

const pageChip = (prefix: string, page: number | null | undefined) => (page ? `${prefix}page ${page}` : prefix.replace(/ · $/, ""));

/** The facts one printed car fills on one catalogue car. */
function factsFor(
  car: CarLike,
  payload: VehicleCatalogCreatePayload,
  opts: { edition: BookEdition | null; market: string | null; tablePage: string; gearboxPage: string },
): BookCarFact[] {
  const facts: BookCarFact[] = [];
  const add = (key: BookCarFactKey, label: string, from: unknown, to: string | number, page: string, disagrees = false) =>
    facts.push({
      key,
      label,
      from: String(from ?? ""),
      to: String(to),
      set: { [key]: to },
      expect: { [key]: from == null || from === "" ? null : String(from) },
      page,
      ...(disagrees ? { disagrees } : {}),
    });

  const market = opts.market ? norm(opts.market) : "";
  if (market && blank(car.market)) add("market", "Market", "", market, opts.tablePage);

  // 74-19: a battery or fuel-cell car has no hybrid gearbox — the Pixis Van BEV book's p.452 fluid word read as one.
  const electric = fuelKindOf(car) === "electric" || fuelKindOf(payload as CarLike) === "electric";
  const rawGearbox = mergedGearbox(car.transmission, payload.transmission);
  const gearbox = rawGearbox && electric && /hybrid|ecvt|e-cvt/i.test(rawGearbox) ? null : rawGearbox;
  if (gearbox) {
    const f = { from: car.transmission ?? "", to: gearbox };
    facts.push({
      key: "transmission",
      label: "Gearbox",
      from: gearboxWords(f.from),
      to: gearboxWords(f.to),
      set: { transmission: f.to },
      expect: { transmission: blank(f.from) ? null : String(f.from) },
      page: opts.gearboxPage,
    });
  }

  const bookDrive = driveKey(payload.drivetrain);
  const roamDrive = driveKey(car.drivetrain);
  if (bookDrive && bookDrive !== "2WD" && bookDrive !== roamDrive) {
    const lessPrecise = roamDrive == null || (roamDrive === "2WD" && (bookDrive === "FF" || bookDrive === "FR"));
    facts.push({
      key: "drivetrain",
      label: "Drive",
      from: driveWords(car.drivetrain),
      to: driveWords(bookDrive),
      set: { drivetrain: bookDrive },
      expect: { drivetrain: blank(car.drivetrain) ? null : String(car.drivetrain) },
      page: opts.tablePage,
      ...(lessPrecise ? {} : { disagrees: true }),
    });
  }

  if (opts.edition?.month && car.production_start_month == null && car.production_start_year === opts.edition.year) {
    facts.push({
      key: "production_start_month",
      label: "Build start",
      from: String(car.production_start_year),
      to: `${MONTHS[opts.edition.month - 1]} ${opts.edition.year}`,
      set: { production_start_month: opts.edition.month },
      expect: { production_start_month: null },
      page: opts.tablePage,
    });
  }

  if (blank(car.fuel_category) && !blank(payload.fuel_category)) add("fuel_category", "Fuel", "", String(payload.fuel_category), opts.tablePage);
  if (blank(car.fuel_type) && !blank(payload.fuel_type)) add("fuel_type", "Fuel type", "", String(payload.fuel_type), opts.tablePage);
  // 74-19: a car with no 型式 of its own cannot be told from its non-turbo twin (the Pixis Van's KF rows print both),
  // so the book never makes it Turbo.
  const mergedType = mergedEngineType(car.engine_type, payload.engine_type);
  const engineType = mergedType && blank(car.chassis_code) && /turbo/i.test(mergedType) && !/turbo/i.test(String(car.engine_type ?? "")) ? null : mergedType;
  if (engineType) add("engine_type", "Engine", car.engine_type ?? "", engineType, opts.tablePage);
  if (blank(car.body_type) && !blank(payload.body_type)) add("body_type", "Body", "", String(payload.body_type), opts.tablePage);
  return facts;
}

/**
 * One book's list (S1–S4): New / Fills in / Complete. The book's printed cars come from `plan.addable` — each one the
 * payload the Add vehicle form would send for that printed row.
 */
export function bookCarList(input: BookCarListInput): BookCarList {
  const prefix = input.pagePrefix ?? "";
  const specs = input.specs;
  const printedCodes = [...new Set((specs?.model_codes ?? []).map(norm).filter(Boolean))];
  const noTable = !specs || (printedCodes.length === 0 && (specs.variants?.length ?? 0) === 0);
  if (noTable) {
    return { lines: [], noTable: true, bookCodes: [], summary: "", buttonLabel: "" };
  }
  const tablePage = pageChip(prefix, specs?.page?.pdf_page ?? null);
  const manual = specs?.gearboxes?.find((g) => g.kind === "manual");
  const automatic = specs?.gearboxes?.find((g) => g.kind !== "manual");
  const live = input.catalog.filter((car) => isLive(car as CarLike)) as CarLike[];

  // 74-20: a table that never paired its codes with its engines (several of each, no rows) cannot say which engine each
  // 型式 has — the June 2010 Probox p.333 made NCP58G a 2NZ-FE and a 1NZ-FNE car. Such a book adds and fills no car;
  // it still saves the codes it prints.
  const unpaired = Boolean(specs && !(specs.variants?.length) && specs.model_codes.length > 1 && specs.engine_codes.length > 1);
  const lines: BookCarLine[] = [];
  for (const car of unpaired ? [] : input.plan.addable) {
    const payload = car.payload;
    const sameCode = live.filter((c) => sameCar(c, payload));
    // R1-04: one 型式 can be filed under two models (Corolla NZE141 and Corolla Axio NZE141). When the book's own model
    // has that code, only its own model's cars are spoken for.
    const ownModel = sameCode.filter((c) => norm(c.model) === norm(payload.model));
    const same = ownModel.length ? ownModel : sameCode;
    const speaking = same.filter((c) => runCovers(c, input.edition));
    if (!speaking.length) {
      // R1-02 / R1-03: a book's saved edition is often its generation's first month, not its own (the 2026 Corolla
      // Cross book is saved as 2021-09), and Roam's "2WD" is the book's "FF". A car Roam already has with this 型式,
      // engine and a drive that fits is that car under another run: never a second one. Only a car Roam truly lacks
      // is New.
      if (same.some((c) => driveFits(c.drivetrain, payload.drivetrain))) continue;
      lines.push({
        kind: "new",
        key: `new:${car.id}`,
        title: carTitle(payload),
        detail: [payload.chassis_code, payload.market ? flagWords(String(payload.market)) : "", runWords(payload.production_start_year, payload.production_start_month)]
          .filter(Boolean)
          .join(" · "),
        page: tablePage,
        car,
      });
      continue;
    }
    for (const c of speaking) {
      const gearboxPage = pageChip(prefix, (/MT/.test(String(payload.transmission ?? "")) ? manual : automatic)?.pdf_page ?? specs?.page?.pdf_page ?? null);
      const facts = factsFor(c, payload, { edition: input.edition, market: input.market, tablePage, gearboxPage });
      const detail = [c.chassis_code, c.market ? flagWords(String(c.market)) : "", runWords(c.production_start_year, c.production_start_month, c.production_end_year, c.production_end_month)]
        .filter(Boolean)
        .join(" · ");
      if (facts.length) lines.push({ kind: "fill", key: `fill:${c.id}`, carId: String(c.id), title: carTitle(c), detail, facts });
      else if (!lines.some((l) => l.kind === "complete" && l.carId === String(c.id))) {
        lines.push({ kind: "complete", key: `ok:${c.id}`, carId: String(c.id), title: carTitle(c), detail });
      }
    }
  }
  // One fill line per car: two printed rows that speak for the same catalogue car merge their facts.
  const merged = mergeFills(lines);
  return { lines: merged, noTable: false, bookCodes: printedCodes, ...countsOf(merged, printedCodes.length) };
}

function mergeFills(lines: BookCarLine[]): BookCarLine[] {
  const out: BookCarLine[] = [];
  const fills = new Map<string, Extract<BookCarLine, { kind: "fill" }>>();
  for (const line of lines) {
    if (line.kind !== "fill") {
      if (line.kind === "complete" && (fills.has(line.carId) || out.some((l) => l.kind !== "new" && l.carId === line.carId))) continue;
      out.push(line);
      continue;
    }
    const seen = fills.get(line.carId);
    if (!seen) {
      const copy = { ...line, facts: [...line.facts] };
      fills.set(line.carId, copy);
      const idx = out.findIndex((l) => l.kind === "complete" && l.carId === line.carId);
      if (idx >= 0) out.splice(idx, 1, copy);
      else out.push(copy);
      continue;
    }
    for (const fact of line.facts) if (!seen.facts.some((f) => f.key === fact.key)) seen.facts.push(fact);
  }
  return out;
}

const FLAGS: Record<string, string> = { JP: "🇯🇵 Japan", EU: "🇪🇺 Europe", US: "🇺🇸 United States", GCC: "Gulf", AU: "🇦🇺 Australia", GEN: "General", JM: "🇯🇲 Jamaica" };
const flagWords = (market: string) => FLAGS[norm(market)] ?? market;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function countsOf(lines: BookCarLine[], printed: number): { summary: string; buttonLabel: string } {
  const n = (kind: BookCarLine["kind"]) => lines.filter((l) => l.kind === kind).length;
  const fresh = n("new");
  const fill = n("fill");
  const ends = n("ends");
  const done = n("complete");
  const gone = n("remove");
  const parts = [
    fresh ? `${fresh} ${fresh === 1 ? "is" : "are"} new` : "",
    fill ? `${fill} ${fill === 1 ? "needs a fact" : "need facts"} filled in` : "",
    ends ? `${plural(ends, "build ends", "builds end")}` : "",
    done ? `${done} ${done === 1 ? "is" : "are"} complete` : "",
  ].filter(Boolean);
  const cars = Math.max(printed, fresh + fill + done + ends);
  const removeWords = gone ? ` ${plural(gone, "car Roam has is", "cars Roam has are")} printed in no book and ${gone === 1 ? "goes" : "go"}.` : "";
  const summary = parts.length || gone ? `${cars === 1 ? "This book prints 1 car" : `This book prints ${cars} cars`}.${parts.length ? ` ${listWords(parts)}.` : ""}${removeWords}` : "";
  const button = [
    fresh ? `${fresh} new` : "",
    fill ? `${fill} filled in` : "",
    ends ? `${plural(ends, "build ends", "builds end")}` : "",
    gone ? `${gone} removed` : "",
  ].filter(Boolean);
  return { summary, buttonLabel: button.length ? `Add these cars (${button.join(" · ")})` : "" };
}

function listWords(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// The model page (S5–S6): every book of the model read together, and the builds a later edition no longer prints.
// ---------------------------------------------------------------------------------------------------------------------

export type ModelBook = {
  /** "2019 book". */
  label: string;
  edition: BookEdition | null;
  /** The printed (型式, engine) pairs of the book's table; empty when it prints none. */
  printed: Array<{ code: string; engine: string | null }>;
  /** The table's page. */
  page: number | null;
  list: BookCarList;
  /** The book's own model name ("Corolla Axio") and market (JP): which catalogue cars it speaks for. */
  model?: string | null;
  market?: string | null;
  /** The 型式 codes already saved on the stored book (74-14): a car one of them names is never removed, even when
   *  this read of the table missed its row (Crown 2018 AZSH21, 2022 AZSH35, Crossover 2026 AZSH34). */
  savedCodes?: string[] | null;
};

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthWords = (index: number) => `${MONTH_SHORT[((index - 1) % 12 + 12) % 12]} ${Math.floor((index - 1) / 12)}`;

/**
 * 2 Dec owner rule — the maker's book is the truth. Once a model's books are read together, a live catalogue car of
 * that model that no book prints is removed, never left to be verified. Only where the books can speak:
 *   * the car's model is one these books are filed under or speak for (never another model with the same 型式);
 *   * its build overlaps the years the books cover (first to last edition that prints a 型式 table) — the Axio's books
 *     start May 2010, so the Oct 2006 – Sep 2008 NZE141 (no book yet) stays;
 *   * its market is the books' market, set by a book or a person (never blank, never guessed);
 *   * its 型式 code is printed by no book (code only: never on an engine mismatch);
 *   * a 型式 table was read in at least one book, and the books have a market.
 * A removed car that has a printed car of the same model and 型式 names it, so the server can move people's records.
 */
export function bookRemovals(books: ModelBook[], catalog: VehicleCatalogRecord[], models: string[], savedCodes: string[] | null = null): BookCarLine[] {
  // 74-25: a 型式 any book of the make has saved is kept by the server (mm_remove_book_cars 74-16): never listed.
  const makeSaved = new Set((savedCodes ?? []).map((c) => norm(c).replace(/W$/, "")));
  const table = books.filter((b) => b.edition && b.printed.length > 0);
  if (!table.length) return [];
  const markets = new Set(books.map((b) => norm(b.market)).filter(Boolean));
  if (!markets.size) return [];
  const names = new Set(models.map(norm).filter(Boolean));
  if (!names.size) return [];
  const idx = (e: BookEdition) => e.year * 12 + (e.month ?? 1);
  const first = Math.min(...table.map((b) => idx(b.edition!)));
  const last = Math.max(...table.map((b) => idx(b.edition!)));
  // Run 2 (2 Dec): by 型式 code only. The reader can pair a code with the wrong engine (the Coaster's XZB50 prints
  // N04C-UP and N04C-VF), so an engine mismatch never removes a car whose 型式 the books print.
  // Every 型式 the books name, from their table rows and their own 型式 list (the Coaster's stacked XZB40 is in the
  // list even where a row reading misses it).
  const printedCodes = new Set(
    books.flatMap((b) => [...b.printed.map((p) => norm(p.code)), ...b.list.bookCodes.map(norm), ...(b.savedCodes ?? []).map(norm)]).filter(Boolean),
  );
  const prints = (car: CarLike) => !blank(car.chassis_code) && printedCodes.has(norm(car.chassis_code));

  const ofModel = (catalog as CarLike[]).filter((c) => isLive(c) && names.has(norm(c.model)));
  const out: BookCarLine[] = [];
  for (const car of ofModel) {
    // Run 2: only a car whose market a book or a person set ("manual" / "owner"). A blank market, or JP guessed from
    // the look of the 型式 (`jp_type_code`: the European C-HR MAXH10), is a car these books cannot speak for.
    const source = norm((car as { market_source?: string | null }).market_source);
    if (blank(car.market) || !markets.has(norm(car.market)) || (source !== "MANUAL" && source !== "OWNER")) continue;
    if (prints(car)) continue;
    if (!blank(car.chassis_code) && makeSaved.has(norm(car.chassis_code).replace(/W$/, ""))) continue;
    // Run 2: inside the books' years only when it surely is — an unknown month is read the way that keeps the car
    // (the Camry ACV40 "2006 – 2011" ended before the Sep 2011 book).
    const start = at(car.production_start_year, car.production_start_month, 12);
    const end = at(car.production_end_year, car.production_end_month, 1) ?? Infinity;
    if (end < first || (start != null && start > last)) continue;
    const into = blank(car.chassis_code)
      ? []
      : ofModel.filter((c) => c.id !== car.id && norm(c.chassis_code) === norm(car.chassis_code) && prints(c) && driveFits(c.drivetrain, car.drivetrain));
    const code = blank(car.chassis_code) ? "no 型式" : String(car.chassis_code);
    out.push({
      kind: "remove",
      key: `remove:${car.id}`,
      carId: String(car.id),
      title: carTitle(car),
      detail: [
        code,
        car.engine_code ? String(car.engine_code) : "",
        car.production_start_year ? runWords(car.production_start_year, car.production_start_month, car.production_end_year, car.production_end_month) : "no build years",
        `no book from ${monthWords(first)} to ${monthWords(last)} prints it`,
      ]
        .filter(Boolean)
        .join(" · "),
      intoId: into.length === 1 ? String(into[0].id) : null,
      expect: { model: car.model ?? null, chassis_code: car.chassis_code ?? null, engine_code: car.engine_code ?? null },
    });
  }
  return out;
}

/** 74-17: diesel / electric / hybrid / petrol, from the car's own powertrain and fuel words. */
function fuelKindOf(car: CarLike): string {
  const c = car as Record<string, unknown>;
  const words = [c.powertrain, c.fuel_category, c.fuel_type, c.engine_type, c.fuel].map((w) => String(w ?? "").toLowerCase()).join(" ");
  if (/diesel/.test(words)) return "diesel";
  if (/\bbev\b|electric/.test(words) && !/hybrid|hev/.test(words)) return "electric";
  if (/phev|plug-in/.test(words)) return "phev";
  if (/hybrid|\bhev\b/.test(words)) return "hybrid";
  return "petrol";
}


/**
 * 74-05: a catalogue car with an open build whose 型式 (+ engine) one edition prints and the NEXT edition of the same
 * model — one that prints its own table, with a month — no longer prints, and no later edition prints again, ends the
 * month before that next edition. Never from one book; never before the car's own start.
 */
export function buildEnds(books: ModelBook[], catalog: VehicleCatalogRecord[]): BookCarLine[] {
  const editions = books
    .filter((b) => b.edition && b.printed.length > 0)
    .sort((a, b) => a.edition!.year * 12 + (a.edition!.month ?? 1) - (b.edition!.year * 12 + (b.edition!.month ?? 1)));
  if (editions.length < 2) return [];
  const prints = (book: ModelBook, car: CarLike) =>
    book.printed.some(
      (p) => norm(p.code) === norm(car.chassis_code) && (!p.engine || blank(car.engine_code) || norm(p.engine) === norm(car.engine_code)),
    );
  const out: BookCarLine[] = [];
  for (const car of catalog as CarLike[]) {
    if (!isLive(car) || car.production_end_year != null || blank(car.chassis_code)) continue;
    let last = -1;
    editions.forEach((book, i) => {
      if (prints(book, car)) last = i;
    });
    if (last < 0 || last === editions.length - 1) continue;
    // R1-05 / R1-06: Toyota prints separate books side by side — a petrol and a hybrid Corolla book, a Crown Crossover
    // and a Crown Sedan book. A later book is this car's next edition only when it prints at least one 型式 the car's
    // last book printed (the same line of books). A book of another line proves nothing about this car's end.
    const lastCodes = new Set(editions[last].printed.map((p) => norm(p.code)));
    const next = editions.slice(last + 1).find((b) => b.printed.some((p) => lastCodes.has(norm(p.code))));
    if (!next?.edition?.month) continue;
    if (next.edition.year * 12 + next.edition.month <= editions[last].edition!.year * 12 + (editions[last].edition!.month ?? 1)) continue;
    // 74-17: the next edition (with any book of the same month beside it) must print a car that takes this one's place
    // — the same engine, or the same fuel and powertrain (KDH → GDH diesel, GRJ150W → TRJ150W petrol, VJA300W → the
    // V35A VJH300W). The Apr 2026 Land Cruiser 250 book prints only the petrol TRJ250W: it says nothing about the diesel
    // GDJ250W, whose own 2026 book is simply not uploaded, so the diesel is not ended.
    const nextIdx = next.edition.year * 12 + next.edition.month;
    const sameMonth = editions.filter((b) => b.edition?.month && b.edition.year * 12 + b.edition.month === nextIdx);
    // When Roam has none of the next edition's cars yet (they are New on this list), nothing says the fuel differs: end.
    let known = false;
    const replaced = sameMonth.some((b) =>
      b.printed.some((p) => {
        if (p.engine && !blank(car.engine_code) && norm(p.engine) === norm(car.engine_code)) return true;
        const twins = (catalog as CarLike[]).filter((c) => isLive(c) && norm(c.chassis_code) === norm(p.code));
        if (twins.length) known = true;
        return twins.some((c) => fuelKindOf(c) === fuelKindOf(car));
      }),
    );
    if (known && !replaced) continue;
    // 74-24: the next edition still prints this car's 型式 with only another body letter (S403U truck → only the
    // S403M van). The book covers fewer bodies; it does not say this body stopped (Town Ace Jun 2025 is a van-only book).
    const stem = (code: unknown) => /^([A-Z]+\d+)[A-Z]*$/.exec(norm(code))?.[1] ?? null;
    const carStem = stem(car.chassis_code);
    if (carStem && sameMonth.some((b) => b.printed.some((p) => stem(p.code) === carStem && norm(p.code) !== norm(car.chassis_code)))) continue;
    const endIndex = next.edition.year * 12 + next.edition.month - 1; // the month before
    const endYear = Math.floor((endIndex - 1) / 12);
    const endMonth = ((endIndex - 1) % 12) + 1;
    const start = at(car.production_start_year, car.production_start_month, 1) ?? 0;
    if (endYear * 12 + endMonth < start) continue;
    const lastBook = editions[last];
    out.push({
      kind: "ends",
      key: `end:${car.id}`,
      carId: String(car.id),
      title: carTitle(car),
      detail: `${car.chassis_code} · printed up to the ${lastBook.label}, not in the ${next.label}`,
      facts: [
        {
          key: "production_end_year",
          label: "Built",
          from: runWords(car.production_start_year, car.production_start_month).replace("built from ", "") + " – now",
          to: `${runWords(car.production_start_year, car.production_start_month).replace("built from ", "")} – ${MONTHS[endMonth - 1]} ${endYear}`,
          set: { production_end_year: endYear, production_end_month: endMonth },
          expect: { production_end_year: null, production_end_month: car.production_end_month == null ? null : String(car.production_end_month) },
          page: [pageChip(`${lastBook.label} · `, lastBook.page), pageChip(`${next.label} · `, next.page)].join(" and "),
        },
      ],
    });
  }
  return out;
}

/** S6: the model's books joined — one line per car (a New car printed by several books once), plus the ends. */
export function modelCarList(books: ModelBook[], catalog: VehicleCatalogRecord[], models: string[] = [], savedCodes: string[] | null = null): BookCarList {
  const lines: BookCarLine[] = [];
  const seenNew = new Set<string>();
  for (const book of books) {
    for (const line of book.list.lines) {
      if (line.kind === "new") {
        const id = `${norm(line.car.payload.chassis_code)}:${norm(line.car.payload.engine_code)}:${norm(line.car.payload.drivetrain)}`;
        if (seenNew.has(id)) continue;
        seenNew.add(id);
      }
      lines.push(line);
    }
  }
  const joined = mergeFills(lines).filter(
    (line, i, all) => line.kind !== "complete" || all.findIndex((l) => l.kind === "complete" && l.carId === line.carId) === i,
  );
  const ends = buildEnds(books, catalog);
  const ended = new Set(ends.map((e) => (e.kind === "ends" ? e.carId : "")));
  // The models these books speak for: their own names, the New cars' and every car a line names.
  const byId = new Map((catalog as CarLike[]).map((c) => [String(c.id), c]));
  const named = [
    ...models,
    ...books.map((b) => b.model ?? ""),
    ...joined.map((l) => (l.kind === "new" ? String(l.car.payload.model ?? "") : String(byId.get(l.carId)?.model ?? ""))),
  ];
  const removes = bookRemovals(books, catalog, named, savedCodes);
  const all = [
    ...joined.filter((l) => l.kind === "new"),
    ...removes,
    ...ends,
    ...joined.filter((l) => l.kind === "fill"),
    ...joined.filter((l) => l.kind === "complete" && !ended.has(l.carId)),
  ];
  const codes = [...new Set(books.flatMap((b) => b.list.bookCodes))];
  const counts = countsOf(all, 0);
  return {
    lines: all,
    noTable: books.every((b) => b.list.noTable),
    bookCodes: codes,
    summary: counts.summary.replace(/^This book prints/, "These books print"),
    buttonLabel: counts.buttonLabel,
  };
}
