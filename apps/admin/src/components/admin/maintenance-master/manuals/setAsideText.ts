/**
 * Step 5c item 1 (docs/manuals-self-running-audit.md §5 "Step 5c: older editions"): set aside is not waiting.
 *
 * The decide step marks a draft it decided already — an older edition (the newest edition of the same market decides
 * for every car) or the same lamp printed twice. Those values are shown with the set-aside values, with both books named,
 * and are never counted as "waiting for you". This one small module is the plain words and the predicate the screens
 * share, so the count line, the book cards and the check screen can never disagree.
 */

/** A stored value as the screens read it (the parts this rule needs). */
export type SetAsideRow = {
  status: string;
  set_aside_kind?: string | null;
};

/** The two set-aside types a draft can carry after Step 5c. (A rejected value carries its own kind.) */
export function isSetAsideValue(kind: string | null | undefined): boolean {
  return kind === "newer_edition" || kind === "duplicate";
}

/** A draft the rule set aside: decided, kept as evidence, and not waiting for a person. */
export function isSetAsideDraft(row: SetAsideRow): boolean {
  return row.status !== "active" && row.status !== "rejected" && isSetAsideValue(row.set_aside_kind);
}

/**
 * A draft that still waits for a person: not approved, not rejected, and not set aside. Everything else is decided.
 */
export function waitsForPerson(row: SetAsideRow): boolean {
  return row.status !== "active" && row.status !== "rejected" && !isSetAsideValue(row.set_aside_kind);
}

/** How many values of one book wait for a person, and how many are set aside (decided). */
export function setAsideCounts(rows: SetAsideRow[]): { waiting: number; setAside: number } {
  let waiting = 0;
  let setAside = 0;
  for (const row of rows) {
    if (isSetAsideDraft(row)) setAside += 1;
    else if (waitsForPerson(row)) waiting += 1;
  }
  return { waiting, setAside };
}

/**
 * The plain sentence for a set-aside value, naming both books: the newer edition when its title is known, the earlier
 * row for a lamp printed twice. Never a code, never a doubt about the maker.
 */
export function setAsideReason(args: {
  kind: string | null | undefined;
  /** The newer edition's title, when the screen knows it. */
  newerTitle?: string | null;
  /** The cars the newer edition decides for, named the way the screen names cars. */
  carLabels?: string[];
}): string {
  if (args.kind === "duplicate") {
    return "The same lamp is printed twice in this book. An earlier row keeps the figure, so this row is set aside; it is never approved a second time.";
  }
  const newer = args.newerTitle ? `The newer edition, ${args.newerTitle}, prints` : "A newer edition of the same market prints";
  const cars = (args.carLabels ?? []).filter(Boolean);
  return `An older edition. ${newer} this car's figure, so that book decides${cars.length ? ` for ${cars.join(", ")}` : ""}. This book stays as evidence.`;
}

/** The one line the count panel shows for the set-aside values, in plain words (each its own line on screen). */
export function setAsideLine(olderEdition: number, duplicate: number): string | null {
  if (!olderEdition && !duplicate) return null;
  const parts: string[] = [];
  if (olderEdition) {
    parts.push(
      `an older edition — ${olderEdition.toLocaleString("en-US")} ${olderEdition === 1 ? "value" : "values"} the newest edition of the same market decides for`,
    );
  }
  if (duplicate) {
    parts.push(
      `the same lamp printed twice — ${duplicate.toLocaleString("en-US")} ${duplicate === 1 ? "row" : "rows"} an earlier row of the same book keeps`,
    );
  }
  return `Set aside, not waiting: ${parts.join("; ")}.`;
}
