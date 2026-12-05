/**
 * BU-ENG-74 — what "Add these cars" does with a `BookCarList`:
 *   1. each New car is created through the catalogue's own create route (which gives a new 型式 its own family, 74-03);
 *      a 409 means the car is there already, which is the result wanted;
 *   2. the Fills in and Build ends lines, and the books' 型式 codes, go to `POST /maintenance-manuals/book-cars` in one
 *      request (`mm_apply_book_cars`: one transaction, a car that changed since it was read is skipped and named).
 * The panel shows the outcome (S2) or the error (nothing changed on a failed step 2; step 1's cars stay, and pressing
 * Try again finds them as Complete).
 */
import type { VehicleCatalogCreatePayload, VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import type { BookCarsApplyBody, BookCarsApplyResult } from "../manualsApi";
import type { BookCarLine, BookCarList } from "./bookCarList";
import { isAlreadyInCatalogue } from "./quickAddCar";

export type BookCarsDeps = {
  createCar: (payload: VehicleCatalogCreatePayload) => Promise<VehicleCatalogRecord>;
  apply: (body: BookCarsApplyBody) => Promise<BookCarsApplyResult>;
};

export type BookCarsOutcome = {
  added: VehicleCatalogRecord[];
  /** New lines the catalogue answered 409 for (already there). */
  already: number;
  filled: number;
  ended: number;
  queued: number;
  /** Lines the server skipped, in the car's own words. */
  skipped: Array<{ title: string; why: string }>;
  /** Cars no book prints that went: deleted, merged into the printed car, or retired (people's records use them). */
  removed: number;
  /** Line key → what happened, for the done chips. */
  done: Record<string, "added" | "already" | "filled" | "ended" | "skipped" | "deleted" | "merged" | "hidden">;
};

type RemoveLine = Extract<BookCarLine, { kind: "remove" }>;

/** One server remove line: the car, the printed car to merge into, what the car held when the list was built. */
export function removeLine(line: RemoveLine): NonNullable<BookCarsApplyBody["removes"]>[number] {
  return { car_id: line.carId, into_id: line.intoId, expect: line.expect, evidence: `${line.title}: ${line.detail}`.slice(0, 500) };
}

type FactLine = Extract<BookCarLine, { kind: "fill" | "ends" }>;

/** One server line per car: every fact's value and the value read, the pages as the proof. */
export function applyLine(line: FactLine): BookCarsApplyBody["lines"][number] {
  const set: Record<string, string | number> = {};
  const expect: Record<string, string | null> = {};
  for (const fact of line.facts) {
    Object.assign(set, fact.set);
    Object.assign(expect, fact.expect);
  }
  const pages = [...new Set(line.facts.map((f) => f.page).filter(Boolean))];
  return { car_id: line.carId, set, expect, evidence: `${line.title}: ${pages.join("; ")}`.slice(0, 500) };
}

export async function addBookCars(
  list: BookCarList,
  opts: { books: BookCarsApplyBody["books"]; reason: string },
  deps: BookCarsDeps,
): Promise<BookCarsOutcome> {
  const out: BookCarsOutcome = { added: [], already: 0, filled: 0, ended: 0, queued: 0, removed: 0, skipped: [], done: {} };

  for (const line of list.lines) {
    if (line.kind !== "new") continue;
    try {
      out.added.push(await deps.createCar(line.car.payload));
      out.done[line.key] = "added";
    } catch (error) {
      if (!isAlreadyInCatalogue(error)) throw error;
      out.already += 1;
      out.done[line.key] = "already";
    }
  }

  const factLines = list.lines.filter((l): l is FactLine => l.kind === "fill" || l.kind === "ends");
  const removeLines = list.lines.filter((l): l is RemoveLine => l.kind === "remove");
  if (!factLines.length && !opts.books.length && !removeLines.length) return out;
  const result = await deps.apply({
    lines: factLines.map(applyLine),
    books: opts.books,
    reason: opts.reason,
    ...(removeLines.length ? { removes: removeLines.map(removeLine) } : {}),
  });
  const skippedIds = new Set(result.skipped.map((s) => s.car_id));
  for (const line of removeLines) {
    const how = result.removed?.find((r) => r.car_id === line.carId)?.how;
    if (how) {
      out.removed += 1;
      out.done[line.key] = how;
    } else {
      out.done[line.key] = "skipped";
      out.skipped.push({ title: line.title, why: result.skipped.find((s) => s.car_id === line.carId)?.why ?? "the server did not remove it" });
    }
  }
  for (const line of factLines) {
    if (skippedIds.has(line.carId)) {
      out.done[line.key] = "skipped";
      out.skipped.push({ title: line.title, why: result.skipped.find((s) => s.car_id === line.carId)?.why ?? "" });
    } else if (line.kind === "ends") {
      out.ended += 1;
      out.done[line.key] = "ended";
    } else {
      out.filled += 1;
      out.done[line.key] = "filled";
    }
  }
  out.queued = result.queued;
  return out;
}

/** The done banner: "Done. 1 car added and 1 car filled in. Roam is putting this book's numbers on them now." */
export function doneWords(outcome: BookCarsOutcome, books = 1): string {
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  const parts = [
    outcome.added.length ? n(outcome.added.length, "car added", "cars added") : "",
    outcome.already ? n(outcome.already, "car was already there", "cars were already there") : "",
    outcome.filled ? n(outcome.filled, "car filled in", "cars filled in") : "",
    outcome.ended ? n(outcome.ended, "build end set", "build ends set") : "",
    outcome.removed ? n(outcome.removed, "car no book prints removed", "cars no book prints removed") : "",
  ].filter(Boolean);
  const said = parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  const whose = books === 1 ? "this book's" : "these books'";
  return `Done. ${said || "Nothing needed changing"}. Roam is putting ${whose} numbers on them now.`;
}
