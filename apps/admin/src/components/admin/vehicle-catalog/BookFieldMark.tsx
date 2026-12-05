/**
 * "Came from the book" marks for Dominion's Add vehicle form (BU-ENG-20).
 *
 * A field filled from a book's own page says which page; a field copied from the badge twin says `copied` and names
 * the car it came from in its tooltip; a field the book was read for but does not print says `Not printed in this
 * book` (BU-ENG-35). Nothing is hidden: the owner can see every value the book (or the twin) supplied before
 * pressing Create, and the facts the book never prints are never a red stop.
 */

export type BookFieldMark =
  | { kind: "book"; page: number | null }
  | { kind: "sister"; label: string }
  /** The book was read and prints this fact nowhere (BU-ENG-35: a book with no 型式 table prints no model code). The
   * field stays empty because nothing is printed, never because the owner forgot something; it never stops Create. */
  | { kind: "not_printed" };

/** What the Add vehicle form needs to show about a book-filled car. */
export type BookFillView = {
  /** The book's own name ("Toyota Succeed 2020 owner's manual"). */
  title: string;
  /** "PDF p. 339 (printed p. 337)", or "" when the book has no specifications page. */
  pageLabel: string;
  /** "🇯🇵 Japan · from the book", or "" when the book did not prove a market. */
  marketLabel: string;
  /** The 型式 sentence kept on the car row as `market_evidence`. */
  evidence: string;
  /** "NHP160V — Toyota Probox", the existing family the printed code links to. */
  familyLabel: string;
  /** A plain line when the book prints something the car's Create needs but cannot supply (BU-ENG-29: the build
   *  start). "" when nothing is missing. */
  note: string;
  /** Which fields came from the book (or the twin): keyed by form field name. */
  marks: Partial<Record<string, BookFieldMark>>;
  /** A book that prints several variants: the owner picks one; never merged into one car. */
  choices: Array<{ id: string; label: string; group: string }>;
  /** Every choice currently in the form (a code and an engine may be picked separately). */
  chosen: string[];
  /** The badge twin in the same family, offered as an opt-in copy, off by default. */
  sister: { label: string; count: number } | null;
};

export function BookMark({ mark }: { mark?: BookFieldMark | null }) {
  if (!mark) return null;
  if (mark.kind === "sister") {
    return (
      <span
        className="inline-flex shrink-0 items-center rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600"
        title={`Copied from ${mark.label}`}
      >
        copied
      </span>
    );
  }
  if (mark.kind === "not_printed") {
    return (
      <span
        className="inline-flex shrink-0 items-center rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500"
        title="The book was read and does not print this. It is left empty until a book or the owner gives it."
        data-testid="book-mark-not-printed"
      >
        Not printed in this book
      </span>
    );
  }
  return (
    <span
      className="inline-flex shrink-0 items-center rounded-full bg-[#ede9fe] px-1.5 py-0.5 text-[10px] font-semibold text-[#5427e6]"
      title={mark.page ? `From the book, page ${mark.page}` : "From the book"}
    >
      {mark.page ? `p. ${mark.page}` : "from book"}
    </span>
  );
}
