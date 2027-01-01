/**
 * A booklet that names two cars ("Tank/Roomy"), matched to the exact catalogue versions it is for.
 *
 * Such a booklet often prints no build dates and no model codes: only the two names and the day it was printed. The
 * names say which cars, and the print date says which versions were on sale. So Roam lists every version of the named
 * cars, ticks the ones on sale that day, and the owner confirms them. The saved build dates come from the confirmed
 * versions, never from the print date itself (that once gave "June 2020 – now", which reaches the September 2020 Roomy).
 *
 * The basis is saved with the book ("matched by print date, confirmed by you"): it is the owner's answer, and is never
 * shown as something the car maker printed. The preview and the upload both call `resolveCarChoice`, so what the
 * window shows is what is saved. A book with one name never comes here.
 *
 * A schedule that names NO car is matched here too: Honda prints one booklet for all its petrol cars and one for its
 * hybrids, and each car's owner's manual says which one goes with it. Roam lists the maker's cars whose owner's manual is
 * on file (`manualChoicesOf`), ticks none, and the book covers only the ones the owner ticks.
 *
 * Any book can also be matched by hand: Roam read the wrong car, or none. The owner picks the model, Roam lists its
 * versions (`pickedChoicesOf`), ticks none, and the book covers only the ticked ones, whatever Roam read from it.
 */
import {
  badgeInFull,
  badgeNames,
  builtInListedMonths,
  carByModelName,
  runOf,
  sameCode,
  sameModelName,
  type BuiltRun,
  type ListedCar,
} from "./maintenance_manual_identify.ts";
import { compactCode, toMarket } from "./manual_placement.ts";

/** The catalogue columns a version is listed with. */
export type ChoiceCar = {
  id: string;
  platform_id?: string | null;
  make?: string | null;
  model?: string | null;
  chassis_code?: string | null;
  engine_code?: string | null;
  engine_type?: string | null;
  engine_displacement_l?: number | null;
  drivetrain?: string | null;
  catalog_trim?: string | null;
  market?: string | null;
  production_start_year?: number | null;
  production_start_month?: number | null;
  production_end_year?: number | null;
  production_end_month?: number | null;
  powertrain?: string | null;
};

/** A book on file that covers a catalogue car (`mm_books_on_cars`). */
export type CarBook = { car_id: string; manual_id: string; doc_type: string; printed_date?: string | null };

export type ChoiceBasis = "print_date" | "first_edition" | "owner" | "owners_manuals" | "picked";

/** Chosen one by one by the owner: the book covers the ticked versions and no other car, now or later. */
const onlyTheTicked = (basis: unknown): boolean => basis === "owners_manuals" || basis === "picked";

export type ChoiceState =
  /** On sale on the booklet's day. */
  | "on_sale"
  /** The catalogue does not say enough (no start, or the same year with no month). */
  | "not_sure"
  /** Ended before the booklet's day. */
  | "ended_before"
  /** Started after the first edition but before this printing, or just after a first edition. */
  | "started_between"
  /** Started after the booklet was printed: the booklet cannot be about it. */
  | "started_after"
  /** The booklet prints a model code or an engine, and this version has another one. */
  | "not_named"
  /** On sale that day, but the catalogue row cannot carry a book yet (no model family). */
  | "not_ready"
  /** It already has a schedule printed on the same day or later. */
  | "has_newer";

export type CarChoice = {
  id: string;
  platform_id: string | null;
  make: string;
  model: string;
  chassis_code: string | null;
  engine_code: string | null;
  engine_type: string | null;
  engine_displacement_l: number | null;
  drivetrain: string | null;
  trim: string | null;
  market: string | null;
  year_from: number | null;
  month_from: number | null;
  year_to: number | null;
  month_to: number | null;
  state: ChoiceState;
  can_tick: boolean;
  /** Ticked before the owner touches anything. */
  ticked: boolean;
  /** Why it is not ticked, or what the catalogue does not say. Blank when there is nothing to add. */
  reason: string;
  /** The owner's manuals on file for it. Only for a booklet that names no car. */
  owners_manuals?: string[];
  /** Petrol, hybrid or electric, as the catalogue has it. Only for a book matched by hand. */
  powertrain?: string | null;
};

export type CarChoices = {
  basis: ChoiceBasis;
  /** The day the versions are judged by (YYYY-MM-DD), or null when the booklet prints none. */
  date: string | null;
  /** Every name the booklet prints, and the catalogue's own name for it (null: no such car in the catalogue). */
  names: Array<{ printed: string; model: string | null }>;
  cars: CarChoice[];
  /** The versions were ticked by the maker's own list of cars for this note, not by the day it was printed. */
  listed?: true;
  /** The booklet's own words the versions were judged by. The upload sends them back, so both judge the same thing. */
  asked: {
    first_edition_date: string | null;
    printed_date: string | null;
    model_codes: string[];
    engine_codes: string[];
    /** The booklet names no car; `powertrain` is the kind its cover prints (null: it does not say). */
    names_no_car?: boolean;
    powertrain?: string | null;
    /** The cars the maker's own list gives this note. */
    listed?: ListedCar[];
    /** The model the owner picked by hand. */
    picked?: PickedModel;
  };
};

export type PickedModel = { make: string; model: string };

export type BookDates = { first_edition_date?: string | null; printed_date?: string | null };

/** What the book keeps about its confirmed versions (`maintenance_manual.car_scope`). */
export type CarScope = {
  v: 1;
  basis: ChoiceBasis;
  note: string;
  date: string | null;
  confirmed: string[];
  /** Versions of the named cars the owner did not confirm: the book never fills them. */
  left_out: string[];
  /** Only for a booklet that names no car: the owner's manuals on file of the confirmed versions. */
  owners_manuals?: string[];
  missing_names: string[];
  confirmed_by: string | null;
  confirmed_at: string;
};

/** An owner's manual is printed a little before its car goes on sale; a dated first edition may be this early. */
const FIRST_EDITION_EARLY_MONTHS = 3;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function num(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function month(value: unknown): number | null {
  const n = num(value);
  return n != null && n >= 1 && n <= 12 ? n : null;
}

function words(value: unknown): string | null {
  const t = String(value ?? "").trim();
  return t || null;
}

function monthYear(year: number, m: number | null): string {
  return m ? `${MONTHS[m - 1]} ${year}` : String(year);
}

/** "2020-06-01" as a month number, with its own words. Null when the text is not a date. */
function dateMonth(value: string | null | undefined): { at: number; words: string } | null {
  const match = String(value ?? "").trim().match(/^(\d{4})-(\d{2})(?:-\d{2})?$/);
  if (!match) return null;
  const m = Number(match[2]);
  if (m < 1 || m > 12) return null;
  return { at: Number(match[1]) * 12 + (m - 1), words: monthYear(Number(match[1]), m) };
}

/**
 * The two or more car names a booklet prints, each with the catalogue's own name for it. Null for every other book: one
 * name, or a name the catalogue already keeps whole ("Probox Van & Wagon" is the Probox).
 */
export function namedCarsOf(
  cars: Array<{ model?: string | null }>,
  bookModel: string | null | undefined,
): Array<{ printed: string; model: string | null }> | null {
  const names = badgeNames(bookModel);
  if (names.length < 2) return null;
  const list = cars.map((car) => ({ model: car.model ?? null }));
  if (carByModelName(list, bookModel)) return null;
  const find = (name: string) => carByModelName(list, name)?.model ?? null;
  const out = names.map((printed) => ({
    printed,
    model: find(printed) ?? find(badgeInFull(printed, names, list.map((car) => car.model))),
  }));
  return out.some((name) => name.model) ? out : null;
}

type Judged = Pick<CarChoice, "state" | "can_tick" | "ticked" | "reason">;

/** A version that fits but has no model family yet cannot carry a book; one that does not fit keeps that reason. */
function judge(car: ChoiceCar, day: Parameters<typeof judgeFacts>[1], printed: Parameters<typeof judgeFacts>[2], listed: ListedCar[] | null): Judged {
  const judged = (listed && judgeListed(car, listed)) ?? judgeFacts(car, day, printed);
  if (car.platform_id || !judged.can_tick) return judged;
  const reason = "This version has no model family yet, so a book can't be added to it.";
  return { state: judged.ticked ? "not_ready" : judged.state, can_tick: false, ticked: false, reason };
}

/**
 * A version judged by the maker's own list of cars for this note: that settles it, whenever the note was printed. Null
 * when the list cannot say (no model code in the catalogue, or a listed code built in other months): the date then does.
 */
function judgeListed(car: ChoiceCar, listed: ListedCar[]): Judged | null {
  const code = words(car.chassis_code);
  if (!code) return null;
  const own = listed.filter((one) => sameCode(shortCode(one.code), shortCode(code)));
  if (!own.length) return { state: "not_named", can_tick: false, ticked: false, reason: `The maker's list of cars for this note does not have the ${code}.` };
  const span = { from: num(car.production_start_year), fromMonth: month(car.production_start_month), to: num(car.production_end_year), toMonth: month(car.production_end_month) };
  return span.from != null && own.some((one) => builtInListedMonths(span, one)) ? { state: "on_sale", can_tick: true, ticked: true, reason: "" } : null;
}

function judgeFacts(
  car: ChoiceCar,
  day: { basis: ChoiceBasis; anchor: ReturnType<typeof dateMonth>; last: ReturnType<typeof dateMonth> },
  printed: { codes: string[]; engines: string[] },
): Judged {
  const no = (state: ChoiceState, reason: string) => ({ state, can_tick: false, ticked: false, reason });
  const maybe = (state: ChoiceState, reason: string) => ({ state, can_tick: true, ticked: false, reason });

  const code = words(car.chassis_code);
  if (printed.codes.length && code && !printed.codes.some((one) => sameCode(shortCode(one), shortCode(code)))) {
    return no("not_named", `The booklet is for ${printed.codes.join(", ")}. This version is ${code}.`);
  }
  if (printed.engines.length && car.engine_code && !printed.engines.some((one) => compactCode(one) === compactCode(car.engine_code))) {
    return no("not_named", `The booklet is for the ${printed.engines.join(", ")} engine. This version has the ${car.engine_code}.`);
  }

  const from = num(car.production_start_year);
  const fromMonth = month(car.production_start_month);
  const to = num(car.production_end_year);
  const toMonth = month(car.production_end_month);
  if (!day.anchor || !day.last) {
    return maybe("not_sure", from == null ? "The catalogue has no build dates for this version." : "");
  }
  if (from == null) return maybe("not_sure", "Not sure: the catalogue has no start date for this version.");

  const earliest = from * 12 + ((fromMonth ?? 1) - 1);
  const latest = from * 12 + ((fromMonth ?? 12) - 1);
  const when = monthYear(from, fromMonth);
  if (earliest > day.anchor.at) {
    if (day.basis === "first_edition") {
      if (earliest <= day.last.at) {
        return maybe("started_between", `Started ${when}, after the first edition (${day.anchor.words}).`);
      }
      if (earliest <= day.anchor.at + FIRST_EDITION_EARLY_MONTHS) {
        return maybe("started_between", `Started ${when}, just after the first edition (${day.anchor.words}).`);
      }
    }
    return no("started_after", `Started ${when}, after the booklet was printed (${day.last.words}).`);
  }
  if (latest > day.anchor.at) {
    return maybe("not_sure", `Not sure: it started in ${from}, but the catalogue has no month.`);
  }
  if (to != null) {
    const end = to * 12 + ((toMonth ?? 12) - 1);
    if (end < day.anchor.at) {
      return maybe("ended_before", `Ended ${monthYear(to, toMonth)}, before the booklet (${day.anchor.words}).`);
    }
  }
  return { state: "on_sale", can_tick: true, ticked: true, reason: "" };
}

/** "DBA-M900A" → "m900a": the chassis part, as `sameCode` compares it. */
function shortCode(value: string): string {
  const parts = value.normalize("NFKC").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const part = parts.length > 1 && /^[0-9a-z]{3}$/.test(parts[0]) ? parts[1] : parts[0];
  return part ?? "";
}

/** The catalogue facts a version is listed with. */
function choiceOf(car: ChoiceCar): Omit<CarChoice, keyof Judged> {
  return {
    id: String(car.id),
    platform_id: words(car.platform_id),
    make: String(car.make ?? "").trim(),
    model: String(car.model ?? "").trim(),
    chassis_code: words(car.chassis_code),
    engine_code: words(car.engine_code),
    engine_type: words(car.engine_type),
    engine_displacement_l: num(car.engine_displacement_l),
    drivetrain: words(car.drivetrain),
    trim: words(car.catalog_trim),
    market: toMarket(car.market),
    year_from: num(car.production_start_year),
    month_from: month(car.production_start_month),
    year_to: num(car.production_end_year),
    month_to: month(car.production_end_month),
  };
}

/** Oldest first, then by model code and engine. */
function byBuild(a: CarChoice, b: CarChoice): number {
  return (a.year_from ?? 0) * 12 + (a.month_from ?? 0) - ((b.year_from ?? 0) * 12 + (b.month_from ?? 0)) ||
    String(a.chassis_code ?? "").localeCompare(String(b.chassis_code ?? "")) ||
    String(a.engine_code ?? "").localeCompare(String(b.engine_code ?? "")) ||
    a.id.localeCompare(b.id);
}

/**
 * Every version of the cars a two-name booklet names, judged by its date. Null when the booklet names one car (nothing
 * changes for it) or none of its names is in the catalogue.
 */
export function carChoicesOf(args: {
  /** Every catalogue car of the booklet's maker. */
  cars: ChoiceCar[];
  model: string | null | undefined;
  dates: BookDates;
  modelCodes?: string[] | null;
  engineCodes?: string[] | null;
  listed?: ListedCar[] | null;
}): CarChoices | null {
  const names = namedCarsOf(args.cars, args.model);
  if (!names) return null;
  const edition = dateMonth(args.dates.first_edition_date);
  const print = dateMonth(args.dates.printed_date);
  const anchor = edition ?? print;
  const last = edition && print ? (print.at > edition.at ? print : edition) : anchor;
  const basis: ChoiceBasis = edition ? "first_edition" : print ? "print_date" : "owner";
  const printed = {
    codes: (args.modelCodes ?? []).map((code) => String(code ?? "").trim().toUpperCase()).filter((code) => shortCode(code)),
    engines: (args.engineCodes ?? []).map((code) => String(code ?? "").trim().toUpperCase()).filter(Boolean),
  };
  const order = names.map((name) => name.model).filter((name): name is string => Boolean(name));
  const wanted = args.cars.filter((car) => order.some((name) => sameModelName(name, car.model)));
  const cars = wanted.map((car): CarChoice => ({ ...choiceOf(car), ...judge(car, { basis, anchor, last }, printed, args.listed ?? null) }));
  const place = (car: CarChoice) => order.findIndex((name) => sameModelName(name, car.model));
  cars.sort((a, b) => place(a) - place(b) || byBuild(a, b));
  return {
    basis,
    date: edition ? String(args.dates.first_edition_date) : print ? String(args.dates.printed_date) : null,
    names,
    cars,
    ...(args.listed ? { listed: true as const } : {}),
    asked: {
      first_edition_date: args.dates.first_edition_date ?? null,
      printed_date: args.dates.printed_date ?? null,
      model_codes: printed.codes,
      engine_codes: printed.engines,
      ...(args.listed ? { listed: args.listed } : {}),
    },
  };
}

/** Words that say what a booklet is or what it runs on, never which car it is for. A bare "Note" is a Nissan. */
const NOT_A_CAR_NAME =
  /maintenance(?: notes?)?|service|schedule|guide|booklet|gasoline|petrol|hybrid|e:?hev|passenger|private|vehicles?|cars?|models?|all|general|various|multiple|メンテナンス(?:ノート)?|ガイド|ガソリン|ハイブリッド|自家用|乗用|車/gi;

/**
 * True for a schedule whose cover says it is for all its maker's petrol cars or all its hybrids, and that prints no car:
 * no name, no model code and no engine. A schedule whose car could not be read is not one: it is placed by hand.
 */
export function namesNoCar(answer: {
  doc_type?: string | null;
  make?: string | null;
  model?: string | null;
  model_codes?: string[] | null;
  engine_codes?: string[] | null;
}, cover: string | null | undefined): boolean {
  if (!coverPowertrain(cover)) return false;
  if (answer.doc_type !== "schedule" || !words(answer.make)) return false;
  if ((answer.model_codes ?? []).length || (answer.engine_codes ?? []).length) return false;
  const make = String(answer.make).normalize("NFKC").trim().toLowerCase();
  const left = String(answer.model ?? "").normalize("NFKC").toLowerCase().replaceAll(make, " ").replace(NOT_A_CAR_NAME, " ");
  return !/[\p{L}\p{N}]/u.test(left);
}

/** The kind of car a booklet's own cover names: Honda prints "Maintenance Guide" and, under it, "Gasoline" or "Hybrid". */
export function coverPowertrain(cover: string | null | undefined): "ice" | "hev" | null {
  const flat = String(cover ?? "").normalize("NFKC").replace(/\s+/g, " ");
  if (!/maintenance guide/i.test(flat)) return null;
  const petrol = /\bgasoline\b/i.test(flat);
  const hybrid = /\bhybrid\b/i.test(flat);
  return petrol === hybrid ? null : petrol ? "ice" : "hev";
}

/** The maker's own second badge, filed as its own make: Honda prints the Acura Integra's booklet with "Honda" only. */
const OWN_BADGES: Record<string, string[]> = { honda: ["Acura"] };

/** Every make a booklet that names no car may be for: the one it prints, and that maker's own second badge. */
export function makesOfBooklet(make: string): string[] {
  return [make, ...(OWN_BADGES[make.trim().toLowerCase()] ?? [])];
}

/**
 * The cars a booklet that names none may be for: the maker's cars of the kind its cover prints whose owner's manual is
 * on file. None is ticked, because nothing in the booklet says which. A car that has a schedule from the same day or
 * later keeps it: the older printing cannot be put on it too.
 */
export function manualChoicesOf(args: {
  /** Every catalogue car of the booklet's maker. */
  cars: ChoiceCar[];
  /** Every book on file for the maker's cars. */
  books: CarBook[];
  printedDate?: string | null;
  powertrain?: string | null;
}): CarChoices {
  const print = dateMonth(args.printedDate);
  const day = { basis: "print_date" as const, anchor: print, last: print };
  const kind = words(args.powertrain);
  const booksOf = (car: ChoiceCar, type: string) => args.books.filter((book) => book.car_id === String(car.id) && book.doc_type === type);
  const judged = (car: ChoiceCar): Judged => {
    const no = (state: ChoiceState, reason: string): Judged => ({ state, can_tick: false, ticked: false, reason });
    if (!car.platform_id) return no("not_ready", "This version has no model family yet, so a book can't be added to it.");
    if (kind && !car.powertrain) return no("not_ready", "The catalogue doesn't say if this version is petrol or hybrid. Fill it in under Vehicles first.");
    const dated = judgeFacts(car, day, { codes: [], engines: [] });
    // Its owner's manual names the booklet even when the car came out after it was printed.
    const open: Judged = { ...dated, can_tick: true, ticked: false };
    const others = booksOf(car, "schedule");
    if (!others.length) return open;
    const dates = others.map((book) => dateMonth(String(book.printed_date ?? "").slice(0, 10)));
    const newest = dates.reduce((best, one) => (one && (!best || one.at > best.at) ? one : best), null);
    if (print && newest && newest.at >= print.at) return no("has_newer", `It already has the schedule printed ${newest.words}.`);
    const which = newest ? `an older schedule (${newest.words})` : "a schedule";
    return { ...open, reason: [dated.reason, `It already has ${which}: where both give a figure, you choose.`].filter(Boolean).join(" ") };
  };
  const cars = args.cars
    .filter((car) => booksOf(car, "owners_manual").length && (!kind || !car.powertrain || car.powertrain === kind))
    .map((car): CarChoice => ({ ...choiceOf(car), ...judged(car), owners_manuals: booksOf(car, "owners_manual").map((book) => book.manual_id) }));
  cars.sort((a, b) => a.model.localeCompare(b.model) || byBuild(a, b));
  return {
    basis: "owners_manuals",
    date: print ? String(args.printedDate) : null,
    names: [],
    cars,
    asked: { first_edition_date: null, printed_date: args.printedDate ?? null, model_codes: [], engine_codes: [], names_no_car: true, powertrain: kind },
  };
}

/** The model the owner picked, as the browser sends it back. Null: this book was not matched by hand. */
export function pickedModelIn(value: unknown): PickedModel | null {
  const picked = value as { make?: unknown; model?: unknown } | null | undefined;
  const make = words(picked?.make);
  const model = words(picked?.model);
  return make && model && make.length <= 80 && model.length <= 80 ? { make, model } : null;
}

/**
 * Every version of the one model the owner picked by hand, none ticked. What Roam read from the book is not used: it is
 * what the owner is correcting. Only the exact model: a Note is never listed with a Note Aura.
 */
export function pickedChoicesOf(args: {
  /** Every catalogue car of the picked make. */
  cars: ChoiceCar[];
  picked: PickedModel;
}): CarChoices {
  const same = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
  const day = { basis: "picked" as const, anchor: null, last: null };
  const cars = args.cars
    .filter((car) => same(car.make, args.picked.make) && same(car.model, args.picked.model))
    .map((car): CarChoice => ({ ...choiceOf(car), ...judge(car, day, { codes: [], engines: [] }, null), powertrain: words(car.powertrain) }));
  cars.sort(byBuild);
  return {
    basis: "picked",
    date: null,
    names: [],
    cars,
    asked: { first_edition_date: null, printed_date: null, model_codes: [], engine_codes: [], picked: args.picked },
  };
}

/** The versions of the book's own country. A version with no country is listed too, but nothing can be put on it yet. */
function ofMarket(choices: CarChoices, market: string | null): CarChoice[] {
  const wanted = toMarket(market);
  return wanted ? choices.cars.filter((car) => !car.market || car.market === wanted) : choices.cars;
}

/**
 * The build months the ticked versions give: the earliest start to the latest end, stopping before the first version
 * that started after them. Without that stop an end with no month (or no end at all) would reach the next version.
 */
export function runOfChoice(choices: CarChoices, market: string | null, ids: string[]): BuiltRun | null {
  // Many models share no one build period, and a wide one would reach other versions: the ticked list is the only answer.
  if (choices.basis === "owners_manuals") return null;
  const cars = ofMarket(choices, market);
  const ticked = cars.filter((car) => ids.includes(car.id));
  if (!ticked.length) return null;
  const first = choices.basis === "first_edition" ? dateMonth(choices.date) : null;
  const run = runOf(
    ticked.map((car) => ({ from: car.year_from, to: car.year_to, fromMonth: car.month_from, toMonth: car.month_to })),
    first ? { year: Math.floor(first.at / 12), month: (first.at % 12) + 1 } : null,
  );
  if (!run) return null;
  const next = cars
    .filter((car) => car.state === "started_after" && car.year_from != null)
    .map((car) => (car.year_from as number) * 12 + ((car.month_from ?? 1) - 1));
  if (!next.length) return run;
  const stop = Math.min(...next) - 1;
  const end = run.to_year == null ? Infinity : run.to_year * 12 + ((run.to_month ?? 12) - 1);
  if (end <= stop) return run;
  return { ...run, to_year: Math.floor(stop / 12), to_month: (stop % 12) + 1 };
}

/** The ids ticked before the owner touches anything, for one country. */
export function defaultTicks(choices: CarChoices, market: string | null): string[] {
  const wanted = toMarket(market);
  return choices.cars.filter((car) => car.ticked && wanted != null && car.market === wanted).map((car) => car.id);
}

export type ResolvedChoice = {
  run: BuiltRun | null;
  platformIds: string[];
  /** Every engine the confirmed versions have; [] when one of them has no engine on record. */
  engineCodes: string[];
  make: string;
  model: string;
  models: string[];
  /**
   * The kind of car the cover of a booklet that names no car prints, or the one kind the versions picked by hand share.
   * Null for every other book.
   */
  powertrain: string | null;
  scope: CarScope;
};

/** The kind of car the book is saved for. For a book matched by hand the ticked cars say it, never what Roam read. */
export function savedPowertrain(chosen: ResolvedChoice | null, read: string | null): string | null {
  return chosen?.scope.basis === "picked" ? chosen.powertrain : chosen?.powertrain ?? read;
}

/**
 * The owner's confirmed versions, checked again on the server and turned into what the book is saved with. Nothing the
 * browser worked out is trusted: a version that cannot be ticked is refused with its reason.
 */
export function resolveCarChoice(args: {
  choices: CarChoices | null;
  market: string | null;
  confirmed: unknown;
  /** The family the book was opened from, kept as the main one when it is one of the confirmed families. */
  mainPlatformId?: string | null;
  /** Child platform → its family. */
  familyOf?: Map<string, string>;
  actor?: string | null;
  now?: string;
}): { ok: true; value: ResolvedChoice } | { ok: false; error: string } {
  const again = "Remove this file and add it again.";
  const { choices } = args;
  if (!choices) return { ok: false, error: `Roam can no longer find the cars this booklet names. ${again}` };
  const ids = [...new Set((Array.isArray(args.confirmed) ? args.confirmed : []).map((id) => String(id ?? "").trim()).filter(Boolean))];
  const byHand = choices.basis === "picked";
  if (!ids.length) return { ok: false, error: `Tick at least one car version this ${byHand ? "book" : "booklet"} is for.` };
  const cars = ofMarket(choices, args.market);
  const ticked: CarChoice[] = [];
  for (const id of ids) {
    const car = cars.find((one) => one.id === id);
    if (!car) {
      return {
        ok: false,
        error: byHand
          ? "One of the ticked versions is no longer in your catalogue. Choose the cars again."
          : `One of the ticked versions is not a car this booklet ${choices.basis === "owners_manuals" ? "can be for" : "names"}. ${again}`,
      };
    }
    if (!car.can_tick) return { ok: false, error: `The ${car.model} can't be used for this ${byHand ? "book" : "booklet"}. ${car.reason}` };
    if (!car.market) return { ok: false, error: `The ${car.model} has no country recorded. Fill it in under Vehicles first.` };
    ticked.push(car);
  }
  const tickedOnly = onlyTheTicked(choices.basis);
  const makes = [...new Map(ticked.map((car) => [car.make.trim().toLowerCase(), car.make.trim()])).values()];
  // A book is saved under one make, and covers only that make's cars.
  if (makes.length > 1) return { ok: false, error: `Tick ${makes.join(" or ")} cars, not both: one booklet is saved for one make.` };
  const order = tickedOnly
    ? [...new Set(ticked.map((car) => car.model))]
    : choices.names.map((name) => name.model).filter((name): name is string => Boolean(name));
  const tickedNames = order.filter((name) => ticked.some((car) => sameModelName(name, car.model)));
  const missing = choices.names.filter((name) => !name.model).map((name) => name.printed);
  const families = [...new Set(ticked.map((car) => args.familyOf?.get(String(car.platform_id)) ?? String(car.platform_id)))];
  const main = args.mainPlatformId && families.includes(args.mainPlatformId) ? args.mainPlatformId : families[0];
  const everyEngine = ticked.every((car) => car.engine_code);
  const kinds = [...new Set(ticked.map((car) => car.powertrain ?? null))];
  const confirmed = ticked.map((car) => car.id);
  return {
    ok: true,
    value: {
      run: runOfChoice(choices, args.market, confirmed),
      platformIds: [main, ...families.filter((id) => id !== main)],
      engineCodes: everyEngine ? [...new Set(ticked.map((car) => String(car.engine_code)))] : [],
      make: ticked[0].make,
      model: tickedNames[0],
      // Every name the booklet prints stays with the book: the ones in the catalogue, and the ones that are not yet.
      models: [...tickedNames, ...order.filter((name) => !tickedNames.includes(name)), ...missing],
      powertrain: byHand ? (kinds.length === 1 ? kinds[0] : null) : tickedOnly ? choices.asked.powertrain ?? null : null,
      scope: {
        v: 1,
        basis: choices.basis,
        note: choices.listed ? "Matched by the maker's own list, confirmed by you" : BASIS_WORDS[choices.basis],
        date: choices.date,
        confirmed,
        // A version waiting for a fact was never the owner's to leave out: the book covers it once the fact is filled in.
        // A book that covers the ticked versions only has nothing to leave out: a list here would shut out the car kept
        // when a ticked copy is joined into one that was not ticked.
        left_out: tickedOnly ? [] : choices.cars.filter((car) => !confirmed.includes(car.id) && !waitsForFacts(car)).map((car) => car.id),
        ...(choices.basis === "owners_manuals" ? { owners_manuals: [...new Set(ticked.flatMap((car) => car.owners_manuals ?? []))] } : {}),
        missing_names: missing,
        confirmed_by: args.actor ?? null,
        confirmed_at: args.now ?? new Date().toISOString(),
      },
    },
  };
}

/** On sale on the booklet's day, and only a blank fact in the catalogue (its country or family) kept it from being ticked. */
function waitsForFacts(car: CarChoice): boolean {
  return car.state === "not_ready" || (car.state === "on_sale" && !car.market);
}

/** How the versions were chosen, in plain words. Never "printed by the maker". */
export const BASIS_WORDS: Record<ChoiceBasis, string> = {
  print_date: "Matched by print date, confirmed by you",
  first_edition: "Matched by first edition date, confirmed by you",
  owner: "Chosen by you: the booklet prints no date",
  owners_manuals: "Chosen by you: the booklet names no car",
  picked: "Chosen by you",
};

/** What the owner's answer allows a book to fill, as `mm_manual_covers_car` reads it in the database. */
export type ScopeLimit = {
  /** Versions the owner left out. Empty for every book saved without this answer. */
  leftOut: string[];
  /** Only for a booklet that names no car, or a book matched by hand: the ticked versions, and nothing else. */
  onlyCars?: string[];
};

export function scopeLimitOf(row: Record<string, unknown> | null | undefined): ScopeLimit {
  const scope = (row?.car_scope && typeof row.car_scope === "object" ? row.car_scope : {}) as { basis?: unknown; confirmed?: unknown; left_out?: unknown };
  const list = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);
  return { leftOut: list(scope.left_out), ...(onlyTheTicked(scope.basis) ? { onlyCars: list(scope.confirmed) } : {}) };
}

/** True when a book with this limit may fill the car. `joined`: ids of copies since joined into it. */
export function withinLimit(limit: Partial<ScopeLimit> | null | undefined, id: string, joined: string[] = []): boolean {
  if (limit?.leftOut?.includes(id)) return false;
  return !limit?.onlyCars || [id, ...joined].some((one) => limit.onlyCars!.includes(one));
}
