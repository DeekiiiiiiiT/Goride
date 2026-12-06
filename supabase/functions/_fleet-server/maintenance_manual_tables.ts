/**
 * B4 (docs/manuals-self-running-audit.md, Batch B): "Choose the right figure" — one decision per unclear table.
 *
 * A book's waiting figures that the placement rule could not give cars to (the clash note "… Choose the right one." or a
 * "… Choose the cars." note) are grouped into tables: one table is one item of the book (kind + the key the figure is
 * filed under), across its pages. A person gives each figure its cars, or says it is not for our cars, and saves the
 * whole table at once.
 *
 * The "two figures on one car with no words" rule (the rose card) is the worker's own rule: `resolveDraftClashes` runs on
 * what the person picked, with the book's already-approved figures of the same item frozen beside them, so a person can
 * never save what the worker would take apart again. The screen gets the same facts per figure (its label key, its value
 * core and the condition each car would store it under) to show the rose card before the button is pressed.
 */
import { resolveDraftClashes, type DraftRow, type SpecVersion } from "./maintenance_manual_specs_prompt.ts";
import { placingRemark, specKeyFor, specValueCore } from "./manual_placement.ts";
import { conditionForCar } from "./spec_condition.ts";
import { specLabelFor, specLabelKey } from "./maintenance_manual_item.ts";

/** The end of the clash note `resolveDraftClashes` writes. */
export const CLASH_WORDS = "Choose the right one.";
/** The end of every "Roam cannot tell which cars" note the placement rule writes. */
export const CHOOSE_CARS_WORDS = "Choose the cars.";

/** One spec row of the book, as the route reads it. */
export type TableSpecRow = {
  id: string;
  evidence_page: number | null;
  kind: string;
  key: string;
  applies_to: string | null;
  value: unknown;
  version_ids: string[] | null;
  status: string;
  confidence?: string | null;
  draft_note: string | null;
  set_aside_kind?: string | null;
};

/** One car the book covers, in the words of a car chip. */
export type TableCar = {
  id: string;
  /** "Diesel · XZB40" */
  name: string;
  /** "2011–2015" / "2018–now" / "" */
  years: string;
  /** Words the quick buttons group by ("Diesel", "4WD", "Automatic"); null when the catalogue does not say. */
  fuel: string | null;
  drive: string | null;
  gearbox: string | null;
};

/** One figure of a table (a waiting row, or an approved one the book already holds for the same item). */
export type TableFigure = {
  id: string;
  /** The PDF page the figure was read on. */
  page: number | null;
  value_text: string;
  /** The book's own printed words for this figure, or null when it prints none. */
  words: string | null;
  /** The label identity the clash rule compares ("" = no label). */
  label_key: string;
  /** The value identity the clash rule compares (two spellings of one value share it). */
  core: string;
  /** The cars the figure is on now (an approved figure) or ticked for (a draft, normally none). */
  cars: string[];
  /** Per car of the book: the condition that car would store this figure under ("" = its base figure). */
  condition_by_car: Record<string, string>;
  /** The cars whose recorded details (fuel, drive, gearbox, model or engine code) the figure's words name — Roam's own
   *  tick, which the person checks. Empty when the words name nothing the cars record. */
  suggested: string[];
  /** The phrases of the words Roam cannot check against the cars ("Short frame vehicle", "without heater"): what the
   *  person looks up. */
  unchecked: string[];
};

export type DecideTable = {
  /** kind + ":" + the key the figures are filed under — the table's id within the book. */
  id: string;
  kind: string;
  key: string;
  /** The PDF pages the table's figures were read on, in order. */
  pages: number[];
  /** True when at least one figure waits because the book prints two figures for one car (the clash note). */
  clash: boolean;
  figures: TableFigure[];
  /** Figures of the same item the book already put on cars (they count for the rose rule). */
  held: TableFigure[];
};

export type BookTables = {
  cars: TableCar[];
  tables: DecideTable[];
  /** How many of the book's figures are already on their cars. */
  on_cars: number;
};

/** A choice a person made: these cars for this figure. */
export type TableChoice = { figure_id: string; car_ids: string[] };

/** One figure the rule refuses: the cars it would share with another figure that has no words to tell them apart. */
export type TableProblem = { figure_id: string; car_ids: string[]; others: string[] };

/** True when a draft waits for a person to choose its cars (the rows a table is made of). */
export function waitsForTable(row: Pick<TableSpecRow, "status" | "set_aside_kind" | "draft_note" | "version_ids">): boolean {
  if (row.status !== "draft") return false;
  if (row.set_aside_kind) return false;
  if ((row.version_ids ?? []).length) return false;
  const note = String(row.draft_note ?? "");
  return note.includes(CLASH_WORDS) || note.includes(CHOOSE_CARS_WORDS);
}

/** The words a figure prints as its value ("17.5 L", "0W-16", "H4 60/55 W"). */
export function figureValueText(value: unknown): string {
  const v = (value ?? {}) as Record<string, unknown>;
  const main = String(v.value ?? v.size ?? v.bulb_ref ?? "").trim();
  if (!main) return "";
  const unit = String(v.unit ?? "").trim();
  const watts = String(v.watts ?? "").trim();
  return [main, unit, watts ? `${watts} W` : ""].filter(Boolean).join(" ");
}

function fuelWord(car: SpecVersion): string | null {
  const text = `${car.fuelType ?? ""} ${car.fuelCategory ?? ""}`.toLowerCase();
  const power = String(car.powertrain ?? "").toLowerCase();
  if (power === "bev" || /electric/.test(text) && !/hybrid/.test(text)) return "Electric";
  if (["hev", "phev", "mhev", "erev"].includes(power) || /hybrid/.test(text)) return "Hybrid";
  if (/diesel/.test(text)) return "Diesel";
  if (/lpg/.test(text)) return "LPG";
  if (/cng/.test(text)) return "CNG";
  if (/petrol|gasoline|regular|premium/.test(text)) return "Petrol";
  return null;
}

function driveWord(car: SpecVersion): string | null {
  const d = String(car.drivetrain ?? "").toUpperCase();
  if (!d) return null;
  if (/4WD|AWD|4X4/.test(d)) return "4WD";
  return "2WD";
}

function gearboxWord(car: SpecVersion): string | null {
  const t = String(car.transmission ?? "").toUpperCase();
  if (!t) return null;
  const manual = /\bMT\b|\d\s*MT|MANUAL/.test(t);
  const auto = /AT\b|CVT|DCT|AMT|AUTO/.test(t.replace(/\bMT\b/g, ""));
  if (manual && auto) return null;
  if (manual) return "Manual";
  if (auto) return "Automatic";
  return null;
}

function yearsText(car: SpecVersion): string {
  if (car.yearFrom == null) return "";
  if (car.yearTo == null) return `${car.yearFrom}–now`;
  return car.yearTo === car.yearFrom ? String(car.yearFrom) : `${car.yearFrom}–${car.yearTo}`;
}

const FACT_WORDS: Array<{ group: "fuel" | "drive" | "gearbox"; value: string; re: RegExp }> = [
  { group: "fuel", value: "Diesel", re: /diesel|ディーゼル|軽油/i },
  { group: "fuel", value: "Petrol", re: /gasoline|petrol|ガソリン/i },
  { group: "fuel", value: "Hybrid", re: /hybrid|ハイブリッド/i },
  { group: "fuel", value: "LPG", re: /\blpg\b/i },
  { group: "drive", value: "4WD", re: /\b(4wd|awd|4x4)\b|four[- ]wheel drive/i },
  { group: "drive", value: "2WD", re: /\b(2wd|ff|fr|2x4)\b|two[- ]wheel drive/i },
  { group: "gearbox", value: "Manual", re: /\bmanual\b|\bm\/t\b|\b\d?mt\b/i },
  { group: "gearbox", value: "Automatic", re: /\bautomatic\b|\ba\/t\b|\b\d+at\b|\b(e-?)?cvt\b/i },
];

const compact = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const codesOf = (car: SpecVersion) =>
  [car.modelCode, car.engineCode].map((c) => compact(String(c ?? ""))).filter((c) => c.length >= 3);
const tokensOf = (text: string) => new Set(text.split(/[\s,;:()（）、・/]+/).map(compact).filter((t) => t.length >= 3));

/**
 * The parts of a figure's printed words Roam cannot check against the cars (frame length, heater, body width …): the
 * comma-separated phrases that name no fuel, drive, gearbox or model/engine code the book's cars carry. These are what
 * the person looks up.
 */
export function uncheckedWords(words: string | null, versions: SpecVersion[]): string[] {
  const text = String(words ?? "").trim();
  if (!text) return [];
  const codes = new Set(versions.flatMap(codesOf));
  return text
    .split(/[,;、]+/)
    .map((part) => part.trim())
    .filter((part) => part && !FACT_WORDS.some((f) => f.re.test(part)) && ![...tokensOf(part)].some((t) => codes.has(t)));
}

/**
 * The cars a figure's printed words name, from what the catalogue records about each car. Every kind of detail the
 * words name must match (words "Diesel, 4WD" → diesel 4WD cars only); a car the catalogue says nothing about for that
 * detail is not ticked. Words naming nothing the cars record (frame length, heater) give no cars.
 */
export function suggestCars(words: string | null, versions: SpecVersion[]): string[] {
  const text = String(words ?? "").trim();
  if (!text || !versions.length) return [];
  const named = new Map<string, Set<string>>();
  for (const f of FACT_WORDS) {
    if (!f.re.test(text)) continue;
    const set = named.get(f.group) ?? new Set<string>();
    set.add(f.value);
    named.set(f.group, set);
  }
  const tokens = tokensOf(text);
  const namedCodes = new Set(versions.flatMap(codesOf).filter((c) => tokens.has(c)));
  if (!named.size && !namedCodes.size) return [];
  return versions
    .filter((car) => {
      const facts: Record<string, string | null> = { fuel: fuelWord(car), drive: driveWord(car), gearbox: gearboxWord(car) };
      for (const [group, values] of named) {
        const have = facts[group];
        if (!have || !values.has(have)) return false;
      }
      if (namedCodes.size && !codesOf(car).some((c) => namedCodes.has(c))) return false;
      return true;
    })
    .map((car) => car.id);
}

/** A car chip: its fuel and model code, then whatever else tells it apart from the book's other cars. */
export function tableCars(versions: SpecVersion[]): TableCar[] {
  const cars = versions.map((car) => {
    const fuel = fuelWord(car);
    const drive = driveWord(car);
    const gearbox = gearboxWord(car);
    const code = String(car.modelCode ?? "").trim() || String(car.engineCode ?? "").trim();
    const parts = [fuel, code || null].filter(Boolean) as string[];
    return { car, fuel, drive, gearbox, parts };
  });
  // Two chips that would read the same get the next words that tell them apart (drive, gearbox, grade, engine).
  const extras = (c: (typeof cars)[number]) => [c.drive, c.gearbox, c.car.trim, c.car.engineCode];
  for (let round = 0; round < 4; round += 1) {
    const counts = new Map<string, number>();
    for (const c of cars) counts.set(c.parts.join(" · "), (counts.get(c.parts.join(" · ")) ?? 0) + 1);
    const clashing = cars.filter((c) => (counts.get(c.parts.join(" · ")) ?? 0) > 1 || !c.parts.length);
    if (!clashing.length) break;
    for (const c of clashing) {
      const word = String(extras(c)[round] ?? "").trim();
      if (word && !c.parts.includes(word)) c.parts.push(word);
    }
  }
  return cars.map((c) => ({
    id: c.car.id,
    name: c.parts.join(" · ") || c.car.label || "Car",
    years: yearsText(c.car),
    fuel: c.fuel,
    drive: c.drive,
    gearbox: c.gearbox,
  }));
}

function toFigure(row: TableSpecRow, key: string, versions: SpecVersion[]): TableFigure {
  const value = (row.value ?? null) as Record<string, unknown> | null;
  const label = specLabelKey(specLabelFor(row.kind, row.key, row.applies_to, value)) ?? "";
  const remark = placingRemark(row.kind, row.key, row.applies_to, row.value);
  const condition_by_car: Record<string, string> = {};
  for (const car of versions) condition_by_car[car.id] = conditionForCar(row.kind, row.key, remark, car, key) ?? "";
  const words = String(row.applies_to ?? "").trim();
  return {
    id: row.id,
    page: row.evidence_page == null ? null : Number(row.evidence_page),
    value_text: figureValueText(row.value),
    words: words || null,
    label_key: label,
    core: specValueCore(row.kind, key, row.value),
    cars: [...(row.version_ids ?? [])],
    condition_by_car,
    suggested: suggestCars(words || null, versions),
    unchecked: uncheckedWords(words || null, versions),
  };
}

/** The key a row is filed under (the table it belongs to). */
export function tableKeyOf(row: Pick<TableSpecRow, "kind" | "key" | "applies_to">): string {
  return specKeyFor(row.kind, row.key, row.applies_to).key;
}

/** A book's tables to decide, from its spec rows and the cars it covers (the worker's own car list). */
export function bookTables(rows: TableSpecRow[], versions: SpecVersion[]): BookTables {
  const waiting = new Map<string, TableSpecRow[]>();
  for (const row of rows) {
    if (!waitsForTable(row)) continue;
    // A tyre has several sizes per car on purpose; it is never part of the clash rule, so never a table here either.
    if (row.kind === "tyre") continue;
    const id = `${row.kind}:${tableKeyOf(row)}`;
    const list = waiting.get(id) ?? [];
    list.push(row);
    waiting.set(id, list);
  }
  const tables: DecideTable[] = [];
  for (const [id, list] of waiting) {
    const [kind, ...rest] = id.split(":");
    const key = rest.join(":");
    const held = rows.filter((r) => r.status === "active" && r.kind === kind && tableKeyOf(r) === key && (r.version_ids ?? []).length);
    const all = [...list].sort((a, b) => (Number(a.evidence_page ?? 0) - Number(b.evidence_page ?? 0)) || a.id.localeCompare(b.id));
    // Batch C5: the book is the law, so a clash is only a reading doubt when the book prints two DIFFERENT figures under
    // the SAME words (waiting or already on cars). Figures the book tells apart by its words are placed by Roam (the
    // re-place pass), never put to a person. A "Choose the cars." row stays: no rule can tie it to a car.
    const heldFigures = held.map((r) => toFigure(r, key, versions));
    const waitingFigures = all.map((r) => toFigure(r, key, versions));
    const pool = [...waitingFigures, ...heldFigures];
    const sorted = all.filter((r, i) => {
      if (!String(r.draft_note ?? "").includes(CLASH_WORDS)) return true;
      const f = waitingFigures[i];
      return pool.some((o) => o.id !== f.id && o.label_key === f.label_key && o.core !== f.core);
    });
    if (!sorted.length) continue;
    tables.push({
      id,
      kind,
      key,
      pages: [...new Set(sorted.map((r) => Number(r.evidence_page)).filter((p) => Number.isInteger(p) && p > 0))],
      clash: sorted.some((r) => String(r.draft_note ?? "").includes(CLASH_WORDS)),
      figures: sorted.map((r) => waitingFigures[all.indexOf(r)]),
      held: heldFigures,
    });
  }
  tables.sort((a, b) => (a.pages[0] ?? 0) - (b.pages[0] ?? 0) || a.id.localeCompare(b.id));
  return {
    cars: tableCars(versions),
    tables,
    on_cars: rows.filter((r) => r.status === "active" && (r.version_ids ?? []).length).length,
  };
}

/**
 * The worker's clash rule on what a person picked: every figure that would lose a car (because another figure of the
 * same item, under the same condition and the same printed words, sits on it) is a problem. Approved figures of the
 * book are frozen beside them, as the worker does.
 */
export function tableProblems(
  rows: TableSpecRow[],
  table: DecideTable,
  choices: TableChoice[],
  versions: SpecVersion[],
): TableProblem[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const draft = (row: TableSpecRow, cars: string[], confidence: string): DraftRow => ({
    kind: row.kind,
    key: row.key,
    appliesTo: row.applies_to,
    value: row.value,
    confidence,
    version_ids: [...cars],
    draft_note: null,
  });
  const picked: Array<{ figure: string; row: DraftRow; cars: string[] }> = [];
  for (const choice of choices) {
    const row = byId.get(choice.figure_id);
    if (!row || !choice.car_ids.length) continue;
    picked.push({ figure: row.id, row: draft(row, choice.car_ids, "likely"), cars: [...choice.car_ids] });
  }
  const frozen = new Set<DraftRow>();
  const heldRows: Array<{ row: DraftRow; text: string }> = [];
  for (const h of table.held) {
    const row = byId.get(h.id);
    if (!row) continue;
    const d = draft(row, h.cars, "confirmed");
    frozen.add(d);
    heldRows.push({ row: d, text: h.value_text });
  }
  const all = [...picked.map((p) => p.row), ...heldRows.map((h) => h.row)];
  resolveDraftClashes(all, frozen, versions);

  const problems: TableProblem[] = [];
  for (const p of picked) {
    const kept = new Set(p.row.version_ids);
    const lost = p.cars.filter((car) => !kept.has(car));
    if (!lost.length) continue;
    const mine = specValueCore(p.row.kind, table.key, p.row.value);
    const others = new Set<string>();
    for (const other of [...picked.filter((x) => x !== p).map((x) => ({ cars: x.cars, row: x.row })), ...heldRows.map((h) => ({ cars: h.row.version_ids, row: h.row }))]) {
      if (!other.cars.some((car) => lost.includes(car))) continue;
      if (specValueCore(other.row.kind, table.key, other.row.value) === mine) continue;
      const text = figureValueText(other.row.value);
      if (text) others.add(text);
    }
    problems.push({ figure_id: p.figure, car_ids: lost, others: [...others] });
  }
  return problems;
}

/** What is wrong with a request to save a table, in plain words, or null when it can be saved. */
export function tableRequestProblem(table: DecideTable, carIds: Set<string>, choices: TableChoice[], setAside: string[]): string | null {
  const figureIds = new Set(table.figures.map((f) => f.id));
  const named = [...choices.map((c) => c.figure_id), ...setAside];
  if (!named.length) return "Give each figure its cars, or mark it not for our cars.";
  if (new Set(named).size !== named.length) return "A figure was given cars and set aside at once.";
  if (named.some((id) => !figureIds.has(id))) return "This table changed since it was opened. Open it again.";
  if (named.length !== figureIds.size) return "Give each figure its cars, or mark it not for our cars.";
  for (const c of choices) {
    if (!c.car_ids.length) return "Give each figure its cars, or mark it not for our cars.";
    if (c.car_ids.some((car) => !carIds.has(car))) return "A car you picked is not one this book covers. Open the table again.";
  }
  return null;
}
