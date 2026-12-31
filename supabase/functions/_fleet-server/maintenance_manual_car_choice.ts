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
 */
import {
  badgeInFull,
  badgeNames,
  carByModelName,
  runOf,
  sameCode,
  sameModelName,
  type BuiltRun,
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
};

export type ChoiceBasis = "print_date" | "first_edition" | "owner";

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
  | "not_ready";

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
};

export type CarChoices = {
  basis: ChoiceBasis;
  /** The day the versions are judged by (YYYY-MM-DD), or null when the booklet prints none. */
  date: string | null;
  /** Every name the booklet prints, and the catalogue's own name for it (null: no such car in the catalogue). */
  names: Array<{ printed: string; model: string | null }>;
  cars: CarChoice[];
  /** The booklet's own words the versions were judged by. The upload sends them back, so both judge the same thing. */
  asked: { first_edition_date: string | null; printed_date: string | null; model_codes: string[]; engine_codes: string[] };
};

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
function judge(car: ChoiceCar, day: Parameters<typeof judgeFacts>[1], printed: Parameters<typeof judgeFacts>[2]): Judged {
  const judged = judgeFacts(car, day, printed);
  if (car.platform_id || !judged.can_tick) return judged;
  const reason = "This version has no model family yet, so a book can't be added to it.";
  return { state: judged.ticked ? "not_ready" : judged.state, can_tick: false, ticked: false, reason };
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
  const cars = wanted.map((car): CarChoice => ({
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
    ...judge(car, { basis, anchor, last }, printed),
  }));
  const place = (car: CarChoice) => order.findIndex((name) => sameModelName(name, car.model));
  cars.sort((a, b) =>
    place(a) - place(b) ||
    (a.year_from ?? 0) * 12 + (a.month_from ?? 0) - ((b.year_from ?? 0) * 12 + (b.month_from ?? 0)) ||
    String(a.chassis_code ?? "").localeCompare(String(b.chassis_code ?? "")) ||
    String(a.engine_code ?? "").localeCompare(String(b.engine_code ?? "")) ||
    a.id.localeCompare(b.id));
  return {
    basis,
    date: edition ? String(args.dates.first_edition_date) : print ? String(args.dates.printed_date) : null,
    names,
    cars,
    asked: {
      first_edition_date: args.dates.first_edition_date ?? null,
      printed_date: args.dates.printed_date ?? null,
      model_codes: printed.codes,
      engine_codes: printed.engines,
    },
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
  scope: CarScope;
};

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
  if (!ids.length) return { ok: false, error: "Tick at least one car version this booklet is for." };
  const cars = ofMarket(choices, args.market);
  const ticked: CarChoice[] = [];
  for (const id of ids) {
    const car = cars.find((one) => one.id === id);
    if (!car) return { ok: false, error: `One of the ticked versions is not a car this booklet names. ${again}` };
    if (!car.can_tick) return { ok: false, error: `The ${car.model} can't be used for this booklet. ${car.reason}` };
    if (!car.market) return { ok: false, error: `The ${car.model} has no country recorded. Fill it in under Vehicles first.` };
    ticked.push(car);
  }
  const order = choices.names.map((name) => name.model).filter((name): name is string => Boolean(name));
  const tickedNames = order.filter((name) => ticked.some((car) => sameModelName(name, car.model)));
  const missing = choices.names.filter((name) => !name.model).map((name) => name.printed);
  const families = [...new Set(ticked.map((car) => args.familyOf?.get(String(car.platform_id)) ?? String(car.platform_id)))];
  const main = args.mainPlatformId && families.includes(args.mainPlatformId) ? args.mainPlatformId : families[0];
  const everyEngine = ticked.every((car) => car.engine_code);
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
      scope: {
        v: 1,
        basis: choices.basis,
        note: BASIS_WORDS[choices.basis],
        date: choices.date,
        confirmed,
        // A version waiting for a fact was never the owner's to leave out: the book covers it once the fact is filled in.
        left_out: choices.cars.filter((car) => !confirmed.includes(car.id) && !waitsForFacts(car)).map((car) => car.id),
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
};

/** The versions the owner left out of a book. Empty for every book saved without this answer. */
export function leftOutOf(row: Record<string, unknown> | null | undefined): string[] {
  const scope = row?.car_scope;
  const list = scope && typeof scope === "object" ? (scope as { left_out?: unknown }).left_out : null;
  return Array.isArray(list) ? list.map(String) : [];
}
