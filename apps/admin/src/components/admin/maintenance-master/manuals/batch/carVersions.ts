/**
 * A booklet that names two cars ("Tank/Roomy"): which exact catalogue versions it is for.
 *
 * Such a booklet often prints no build dates, only the day it was printed. The server lists every version of the named
 * cars and ticks the ones on sale that day; the owner checks the ticks and confirms. The build dates that are saved
 * come from the confirmed versions, never from a typed date. This file holds the words and small rules the window
 * needs; what can be ticked is always the server's answer.
 *
 * A schedule that names no car (Honda prints one for all its petrol cars) uses the same list: the maker's cars whose
 * owner's manual is on file, none ticked. It is saved for the ticked cars only, with no build dates.
 *
 * A model the owner chose by hand uses it too: every version of that model, none ticked, saved for the ticked ones only.
 */
import { builtRunLabel, type CarChoice, type CarChoices, type ScopePreviewAnswer } from "../manualsApi";
import { engineWords } from "./engineWords";

export type CarVersionsAnswer = {
  ticks: string[];
  /** ask: waiting for the owner. checking: the server is checking the ticks. checked: the row can be sent. */
  step: "ask" | "checking" | "checked";
  /** Why the last check could not be made. */
  error: string;
};

type Run = { year_from: number | null; month_from: number | null; year_to: number | null; month_to: number | null };

const sameCountry = (car: CarChoice, market: string | null) => Boolean(market) && car.market === market;

/** The ticks a booklet starts with: its country's versions that were on sale on its date. */
export function defaultVersionTicks(choices: CarChoices, market: string | null): string[] {
  return choices.cars.filter((car) => car.ticked && sameCountry(car, market)).map((car) => car.id);
}

/** Every version of a country that can be ticked. */
export function tickable(choices: CarChoices, market: string | null): string[] {
  return choices.cars.filter((car) => car.can_tick && sameCountry(car, market)).map((car) => car.id);
}

/** Every make in the catalogue with its models, in order, for choosing the car by hand. */
export function catalogueModels(
  catalog: Array<{ make?: string | null; model?: string | null; status?: string | null }>,
): Array<{ make: string; models: string[] }> {
  const makes = new Map<string, { make: string; models: Map<string, string> }>();
  for (const car of catalog) {
    const make = String(car.make ?? "").trim();
    const model = String(car.model ?? "").trim();
    if (!make || !model || car.status === "retired" || car.status === "merged") continue;
    const one = makes.get(make.toLowerCase()) ?? { make, models: new Map<string, string>() };
    if (!one.models.has(model.toLowerCase())) one.models.set(model.toLowerCase(), model);
    makes.set(make.toLowerCase(), one);
  }
  const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
  return [...makes.values()]
    .map((one) => ({ make: one.make, models: [...one.models.values()].sort(byName) }))
    .sort((a, b) => byName(a.make, b.make));
}

export type VersionLine = CarChoice & { locked: boolean; why: string };

/** The versions to show for a country, best first. Another country's versions are not shown; one with no country is. */
export function versionLines(choices: CarChoices, market: string | null): { main: VersionLine[]; others: VersionLine[] } {
  const lines = choices.cars
    .filter((car) => !car.market || !market || car.market === market)
    .map((car): VersionLine => ({
      ...car,
      locked: !car.can_tick || !car.market,
      why: car.can_tick && !car.market ? "The catalogue has no country for this version. Fill it in under Vehicles first." : car.reason,
    }));
  const isMain = (car: VersionLine) =>
    !car.locked && (choices.basis === "owners_manuals" ? car.state !== "ended_before" : car.ticked || car.state === "not_sure");
  const main = lines.filter(isMain);
  // Nothing was on sale that day: show every version, so the owner sees why.
  return main.length ? { main, others: lines.filter((car) => !isMain(car)) } : { main: lines, others: [] };
}

/** True when the list holds more than one make (a Honda booklet may be an Acura's): then every line says its make. */
export const severalMakes = (choices: CarChoices): boolean => new Set(choices.cars.map((car) => car.make)).size > 1;

/** "Roomy M900A · 1.0 turbo petrol". */
export function versionTitle(car: CarChoice, withMake = false): string {
  const engine = engineWords({ type: car.engine_type, litres: car.engine_displacement_l });
  // The catalogue keeps this turbo as plain "Petrol" on some rows: the code tells them apart, so it is always shown.
  return [[withMake ? car.make : "", car.model, car.chassis_code].filter(Boolean).join(" "), [engine, car.engine_code].filter(Boolean).join(" ")].filter(Boolean).join(" · ");
}

/** "Built November 2016 – August 2020 · 2WD". */
export function versionLine(car: CarChoice): string {
  const built = builtRunLabel(car);
  return [built ? `Built ${built}` : "No build dates in your catalogue", car.drivetrain, car.trim].filter(Boolean).join(" · ");
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "June 2020" from "2020-06-01". */
function monthOf(date: string | null): string {
  const match = String(date ?? "").match(/^(\d{4})-(\d{2})/);
  return match ? `${MONTHS[Number(match[2]) - 1] ?? ""} ${match[1]}`.trim() : "";
}

/** How the ticks were chosen. Never "printed by the maker". */
export function basisLine(choices: CarChoices): string {
  if (choices.listed) return "Ticked: the versions on the maker's own list for this note.";
  if (choices.basis === "print_date") return `Ticked: the versions on sale when the booklet was printed, ${monthOf(choices.date)}.`;
  if (choices.basis === "first_edition") return `Ticked: the versions on sale at the booklet's first edition, ${monthOf(choices.date)}.`;
  if (choices.basis === "picked") return `You chose the ${pickedName(choices)}. Tick the versions this book is for.`;
  if (choices.basis === "owners_manuals") return "This booklet names no car. Tick the cars whose owner's manual goes with it.";
  return "The booklet prints no date, so Roam can't tell which versions it is for. Tick them yourself.";
}

/** "Nissan Note". */
const pickedName = (choices: CarChoices) => [choices.cars[0]?.make, choices.cars[0]?.model].filter(Boolean).join(" ");

/** "Roomy and Tank". */
const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** A car the booklet names that the catalogue does not have. Always said, never dropped quietly. */
export function missingNamesLine(choices: CarChoices): string {
  const missing = choices.names.filter((name) => !name.model).map((name) => name.printed);
  if (!missing.length) return "";
  const have = [...new Set(choices.names.map((name) => name.model).filter((name): name is string => Boolean(name)))];
  return `The booklet also names the ${list(missing)}, which is not in your catalogue. It will be added for the ${list(have)} only.`;
}

/** The row's one line while the versions are not settled. */
export function carVersionsQuestion(choices: CarChoices, answer: CarVersionsAnswer, market: string | null): string {
  if (answer.step === "checking") return "Checking these cars…";
  if (answer.error) return answer.error;
  const noName = choices.basis === "owners_manuals";
  const { main, others } = versionLines(choices, market);
  if (choices.basis === "picked") {
    if (!main.length) return `Your catalogue has no ${pickedName(choices)} sold in this country. Choose another model, or change the country.`;
    return main.some((car) => !car.locked) ? `Tick the ${pickedName(choices)} versions this book is for.` : main[0].why;
  }
  if (noName && !main.length) return "This booklet names no car, and no owner's manual on file fits it. Add the cars' owner's manuals first.";
  if (!main.some((car) => !car.locked)) {
    const blank = [...main, ...others].filter((car) => car.state === "not_ready" || (car.can_tick && !car.market));
    if (noName && blank.length) return blank[0].why;
    if (blank.length) {
      const what = blank.some((car) => car.state === "not_ready") ? "model family" : "country";
      return `Your catalogue has no ${what} for these cars yet. Fill it in under Vehicles, then add this file again.`;
    }
    return noName
      ? "Every car this booklet could be for already has a schedule from the same day or later."
      : "None of your catalogue's versions of these cars fit this booklet.";
  }
  if (noName) return "This booklet names no car. Tick the cars it goes with.";
  const names = choices.names.map((name) => name.model ?? name.printed);
  return `This booklet names ${names.length === 2 ? "two" : names.length} cars: ${list(names)}. Check the versions it is for.`;
}

/** The build dates of the ticked versions: the server's own answer, or blank while a changed answer is unchecked. */
export function versionBuiltRun(answer: CarVersionsAnswer, preview: ScopePreviewAnswer | null, book: Run, defaults: string[]): Run | null {
  if (preview?.confirmed) return preview.confirmed;
  const untouched = answer.ticks.length === defaults.length && answer.ticks.every((id) => defaults.includes(id));
  return untouched && answer.ticks.length ? book : null;
}
