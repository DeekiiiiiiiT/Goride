/**
 * B4 "Choose the right figure" (docs/stitch/manuals-choose-figure-dominion-prompt.txt): what the page shows for the
 * person's picks. The rose rule here mirrors the server's (maintenance_manual_tables.ts → resolveDraftClashes): on one
 * car, two figures of one item under the same condition and the same printed words, with different values, cannot both
 * stay. The figure picked first keeps the car; the later one turns rose. The server checks again before it saves.
 */
import type { DecideTable, TableCar, TableFigure } from "./manualsApi";
import { specLabel } from "./specsFormat";

export type FigurePick = { cars: string[]; aside: boolean };
export type Picks = Record<string, FigurePick>;

export type FigureStatus = "none" | "cars" | "choice" | "conflict" | "aside";

/** The four figure colours of the screens (violet, aqua, coral, sunshine), repeated past the fourth figure. */
export const FIGURE_TONES = [
  { stripe: "border-[#6d4aff]", tint: "bg-[#ede9fe]", ring: "border-[#6d4aff]", badge: "bg-[#6d4aff] text-[#ffffff]", text: "text-[#4500d8]", tick: "text-[#4500d8]" },
  { stripe: "border-[#0891b2]", tint: "bg-[#cffafe]", ring: "border-[#0891b2]", badge: "border-2 border-[#0891b2] bg-[#cffafe] text-[#1d1b3a]", text: "text-[#1d1b3a]", tick: "text-[#0891b2]" },
  { stripe: "border-[#f43f5e]", tint: "bg-[#ffe4e6]", ring: "border-[#f43f5e]", badge: "bg-[#e11d48] text-[#ffffff]", text: "text-[#1d1b3a]", tick: "text-[#e11d48]" },
  { stripe: "border-[#d97706]", tint: "bg-[#fff3d6]", ring: "border-[#d97706]", badge: "border-2 border-[#d97706] bg-[#fff3d6] text-[#92400e]", text: "text-[#92400e]", tick: "text-[#d97706]" },
] as const;

export function toneOf(index: number) {
  return FIGURE_TONES[index % FIGURE_TONES.length];
}

/** How a table opens: each figure starts with the cars Roam could tell from its words (the person checks them). */
export function emptyPicks(table: DecideTable): Picks {
  const out: Picks = {};
  for (const f of table.figures) out[f.id] = { cars: [...(f.suggested ?? [])], aside: false };
  return out;
}

/** Every phrase Roam cannot check, once each, in the order the figures print them. */
export function lookUpWords(table: Pick<DecideTable, "figures">): string[] {
  const seen = new Map<string, string>();
  for (const f of table.figures) {
    for (const w of f.unchecked ?? []) {
      const k = w.toLowerCase();
      if (!seen.has(k)) seen.set(k, w);
    }
  }
  return [...seen.values()];
}

/** The page's own instructions, in order, for this table. */
export function guideSteps(table: DecideTable, cars: TableCar[]): string[] {
  const item = tableItemName(table).toLowerCase();
  const n = table.figures.length;
  const ticked = table.figures.filter((f) => (f.suggested ?? []).length).length;
  const look = lookUpWords(table);
  const code = cars[0]?.name.split(" · ").pop() ?? "";
  const steps = [
    n === 1
      ? `The book prints one ${item} figure here. Say which of your cars it is for.`
      : `The book prints ${n} different ${item} figures here. Each is for a different kind of car — the words under each figure say which.`,
  ];
  if (ticked) {
    steps.push(
      ticked === n
        ? "Roam already ticked the cars it could tell from the words (fuel, drive, gearbox, model or engine code). Check each one against the page."
        : `Roam ticked the cars for ${ticked} of the ${n} figures from their words (fuel, drive, gearbox, model or engine code). Check those, then do the rest.`,
    );
  }
  if (look.length) {
    const shown = look.slice(0, 5).map((w) => `“${w}”`).join(", ");
    const more = look.length > 5 ? " and more" : "";
    const example = code ? ` (for example “Toyota ${code} ${look[0].toLowerCase()}”)` : "";
    steps.push(
      `Your cars don't record ${shown}${more}. Find out which of your cars have them — search the web for the model code${example}, or look at the car — then tick each figure's cars.`,
    );
  }
  steps.push("A figure for a kind of car you don't have: press “Not for our cars”. A car can take two figures when their words differ — it keeps both as choices.");
  steps.push("When every figure is done, press “Use these”. You can undo it straight after. Can't find out yet? Press “Set this table aside” — the figures stay in the book, and you can undo it.");
  return steps;
}

/** The item in the owner's words ("Coolant amount"). */
export function tableItemName(table: Pick<DecideTable, "kind" | "key">): string {
  return specLabel({ kind: table.kind, key: table.key } as never);
}

/** A PDF page as the printed page the person sees. */
export function printedPage(pdfPage: number, offset = 0): number {
  const p = pdfPage - offset;
  return p >= 1 ? p : pdfPage;
}

/** "page 215" / "pages 215, 216". */
export function pagesText(pages: number[], offset = 0): string {
  const list = pages.map((p) => printedPage(p, offset));
  if (!list.length) return "";
  return list.length === 1 ? `page ${list[0]}` : `pages ${list.join(", ")}`;
}

type Claim = { figure: string; held: boolean; core: string; value: string; order: number };

/**
 * Per figure: the cars it may not keep (another figure, earlier in the table or already on the car, holds a different
 * value there under the same condition and the same printed words), and those other values.
 */
export function figureConflicts(table: DecideTable, picks: Picks): Map<string, { cars: string[]; others: string[] }> {
  const claims = new Map<string, Claim[]>();
  const add = (f: TableFigure, car: string, held: boolean, order: number) => {
    const id = `${car}\u0000${f.condition_by_car[car] ?? ""}\u0000${f.label_key}`;
    const list = claims.get(id) ?? [];
    list.push({ figure: f.id, held, core: f.core, value: f.value_text, order });
    claims.set(id, list);
  };
  table.held.forEach((f) => f.cars.forEach((car) => add(f, car, true, -1)));
  table.figures.forEach((f, i) => {
    const pick = picks[f.id];
    if (!pick || pick.aside) return;
    pick.cars.forEach((car) => add(f, car, false, i));
  });

  const out = new Map<string, { cars: string[]; others: string[] }>();
  if (table.kind === "tyre") return out;
  for (const [id, list] of claims) {
    const car = id.split("\u0000")[0];
    for (const claim of list) {
      if (claim.held) continue;
      const before = list.filter((o) => (o.held || o.order < claim.order) && o.core !== claim.core);
      if (!before.length) continue;
      const entry = out.get(claim.figure) ?? { cars: [], others: [] };
      if (!entry.cars.includes(car)) entry.cars.push(car);
      for (const o of before) if (o.value && !entry.others.includes(o.value)) entry.others.push(o.value);
      out.set(claim.figure, entry);
    }
  }
  return out;
}

/** Cars a figure shares with another picked figure without a clash: two choices named by the book's words. */
function sharedCars(table: DecideTable, picks: Picks, figure: TableFigure): string[] {
  const mine = picks[figure.id];
  if (!mine || mine.aside) return [];
  return mine.cars.filter((car) =>
    table.figures.some((o) => o.id !== figure.id && !picks[o.id]?.aside && picks[o.id]?.cars.includes(car) && o.core !== figure.core) ||
    table.held.some((h) => h.cars.includes(car) && h.core !== figure.core),
  );
}

export function figureStatus(table: DecideTable, picks: Picks, figure: TableFigure, conflicts = figureConflicts(table, picks)): FigureStatus {
  const pick = picks[figure.id];
  if (!pick) return "none";
  if (pick.aside) return "aside";
  if (!pick.cars.length) return "none";
  if (conflicts.has(figure.id)) return "conflict";
  return sharedCars(table, picks, figure).length ? "choice" : "cars";
}

export function choiceCount(table: DecideTable, picks: Picks, figure: TableFigure): number {
  return sharedCars(table, picks, figure).length;
}

export function settledCount(table: DecideTable, picks: Picks): number {
  const conflicts = figureConflicts(table, picks);
  return table.figures.filter((f) => {
    const s = figureStatus(table, picks, f, conflicts);
    return s === "aside" || s === "cars" || s === "choice";
  }).length;
}

/** The quick buttons a card offers: one per word the book's cars actually differ on ("All diesel cars", "All 4WD cars"). */
export function quickGroups(cars: TableCar[]): Array<{ label: string; ids: string[] }> {
  const out: Array<{ label: string; ids: string[] }> = [];
  const by = (field: "fuel" | "drive" | "gearbox", word: (v: string) => string) => {
    const values = [...new Set(cars.map((c) => c[field]).filter((v): v is string => Boolean(v)))];
    if (values.length < 2) return;
    for (const v of values) out.push({ label: `All ${word(v)} cars`, ids: cars.filter((c) => c[field] === v).map((c) => c.id) });
  };
  by("fuel", (v) => (v === v.toUpperCase() ? v : v.toLowerCase()));
  by("drive", (v) => v);
  by("gearbox", (v) => v.toLowerCase());
  return out;
}

function list(words: string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

function cars(n: number): string {
  return `${n} car${n === 1 ? "" : "s"}`;
}

/** The soft summary above the bottom bar: what will happen when "Use these" is pressed. Empty until something is picked. */
export function summaryLine(table: DecideTable, picks: Picks, allCars: TableCar[]): string {
  const item = tableItemName(table).toLowerCase();
  const used = table.figures.filter((f) => !picks[f.id]?.aside && (picks[f.id]?.cars.length ?? 0) > 0);
  const aside = table.figures.filter((f) => picks[f.id]?.aside);
  if (!used.length && !aside.length) return "";
  const parts: string[] = [];
  const seen = new Set<string>();
  for (const f of used) {
    if (seen.has(f.id)) continue;
    const key = [...(picks[f.id]?.cars ?? [])].sort().join(",");
    const same = used.filter((o) => [...(picks[o.id]?.cars ?? [])].sort().join(",") === key && o.core !== f.core);
    if (same.length) {
      const group = [f, ...same.filter((o) => o.id !== f.id)];
      group.forEach((o) => seen.add(o.id));
      parts.push(
        `${cars(picks[f.id].cars.length)} get ${group.length === 2 ? "two" : group.length} choices: ` +
          list(group.map((o) => (o.words ? `${o.value_text} (${o.words})` : o.value_text))) + ".",
      );
    } else {
      seen.add(f.id);
      parts.push(`${f.value_text} goes on ${cars(picks[f.id].cars.length)}.`);
    }
  }
  const covered = new Set(used.flatMap((f) => picks[f.id].cars));
  const left = allCars.filter((c) => !covered.has(c.id) && !table.held.some((h) => h.cars.includes(c.id)));
  if (used.length && left.length) parts.push(`${left.length === 1 ? "1 car gets" : `${left.length} cars get`} no ${item} figure from this table.`);
  if (aside.length) parts.push(`${list(aside.map((f) => f.value_text))} stay${aside.length === 1 ? "s" : ""} in the book, set aside.`);
  return parts.join(" ");
}

/** The rose note on a card: which cars already hold another figure, and what to do. */
export function conflictLine(carNames: string[], others: string[]): string {
  return `${list(carNames)} already get${carNames.length === 1 ? "s" : ""} ${list(others)} for this item. Two amounts on one car need the book's words to tell them apart. Give this figure different cars, or mark it not for our cars.`;
}

/** The request the save button sends. */
export function decideBody(table: DecideTable, picks: Picks) {
  return {
    table_id: table.id,
    choices: table.figures
      .filter((f) => !picks[f.id]?.aside && (picks[f.id]?.cars.length ?? 0) > 0)
      .map((f) => ({ figure_id: f.id, car_ids: picks[f.id].cars })),
    set_aside: table.figures.filter((f) => picks[f.id]?.aside).map((f) => f.id),
  };
}
