/**
 * BU-ENG-74 (S5–S7) — a model's stored books read again in the browser, one at a time, and joined into one list.
 *
 * A stored book keeps the pages its first read chose (`maintenance_manual.pages`: the 型式 table, the fluid table, the
 * last page); each is fetched as its one-page PDF through the existing page route and read with the same reader the
 * upload uses (`readBookSpecs`). No new server read, no AI, no guess: a book whose stored pages print no 型式 table
 * gives "Can't add a car" (74-06). Build ends (74-05) are worked out only once every book of the model is read.
 */
import type { VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import { readBookSpecs } from "./bookCar";
import { bookCarList, modelCarList, type BookCarList, type ModelBook } from "./bookCarList";
import { quickAddPlan } from "./quickAddCar";
import type { RowBook } from "./rowStatus";

export type StoredBook = {
  id: string;
  make: string | null;
  model: string | null;
  title: string;
  doc_type: string | null;
  market: string | null;
  year_from: number | null;
  month_from: number | null;
  page_count: number | null;
  /** The pages the book's first read chose. */
  pages: number[];
  /** The 型式 codes already saved on the book (null/empty = none: 74-04 saves the printed ones). */
  model_codes: string[] | null;
};

/** A stored book as the reader's book (`RowBook`): only what the book itself says, nothing invented. */
export function rowBookFromStored(book: StoredBook): RowBook {
  return {
    source: "library",
    make: book.make,
    model: book.model,
    title: book.title,
    doc_type: book.doc_type,
    market: book.market,
    country: null,
    year_from: book.year_from,
    year_to: null,
    month_from: book.month_from,
    month_to: null,
    uploaded_at: null,
    car_year: book.year_from,
    page_count: book.page_count,
    pages: book.pages,
    pages_to_read: book.pages.length,
    families: [],
    close_families: [],
    engines: [],
    engine_text: null,
    engine_codes: [],
    match_problem: null,
  } as RowBook;
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Jul 2021 book": two books of one year are never both "the 2021 book" (R1-05). */
const label = (book: StoredBook) =>
  book.year_from ? `${book.month_from ? `${SHORT_MONTHS[book.month_from - 1]} ` : ""}${book.year_from} book` : book.title;

/** One stored book's list, from the text of its stored pages. */
export function modelBookFor(book: StoredBook, pages: Array<{ pdf_page: number; text: string }>, catalog: VehicleCatalogRecord[]): ModelBook {
  const specs = readBookSpecs(pages);
  const rowBook = rowBookFromStored(book);
  const plan = quickAddPlan({ book: rowBook, result: null, specs, catalog });
  const name = label(book);
  const list = bookCarList({
    plan,
    specs,
    catalog,
    edition: book.year_from ? { year: book.year_from, month: book.month_from } : null,
    market: book.market,
    pagePrefix: `${name} · `,
  });
  const printed = specs?.variants?.length
    ? specs.variants.map((v) => ({ code: String(v.chassis_code ?? ""), engine: v.engine_code ? String(v.engine_code) : null })).filter((p) => p.code)
    : (specs?.model_codes ?? []).map((code) => ({ code, engine: null }));
  return {
    label: name,
    edition: book.year_from ? { year: book.year_from, month: book.month_from } : null,
    printed,
    page: specs?.page?.pdf_page ?? null,
    list,
    model: book.model,
    market: book.market,
    savedCodes: book.model_codes ?? null,
  };
}

export type ModelCheckDeps = {
  /** The text of one stored page (its one-page PDF read in the browser). */
  readPage: (manualId: string, page: number) => Promise<string>;
  /** Called after each book, so the panel can show "Reading 2 of 4". */
  onBook?: (done: number, total: number) => void;
  /** True once Stop was pressed: the model being read finishes, nothing after it starts. */
  stopped?: () => boolean;
  /** 74-25: every 型式 a book of the make has saved (wagon W dropped); a removal of one of these is never listed. */
  savedCodes?: string[] | null;
};

export type ModelCheck = {
  books: ModelBook[];
  list: BookCarList;
  /** The books' own 型式 codes for the server (only books that have none saved). */
  bookCodes: Array<{ manual_id: string; model_codes: string[]; evidence: string }>;
};

/** Every book of one model, read one at a time, then joined (with the build ends). */
export async function checkModelBooks(books: StoredBook[], catalog: VehicleCatalogRecord[], deps: ModelCheckDeps): Promise<ModelCheck> {
  const read: ModelBook[] = [];
  const codes: ModelCheck["bookCodes"] = [];
  let n = 0;
  for (const book of books) {
    const pages: Array<{ pdf_page: number; text: string }> = [];
    let failed = 0;
    let lastError: unknown = null;
    for (const page of book.pages) {
      const text = await deps.readPage(book.id, page).catch((e: unknown) => {
        failed += 1;
        lastError = e;
        return "";
      });
      pages.push({ pdf_page: page, text });
    }
    // A book none of whose pages could be fetched is never read as "prints no table" (74-06 is for real books).
    if (book.pages.length && failed === book.pages.length) {
      throw new Error(`${book.title}: its pages could not be fetched (${lastError instanceof Error ? lastError.message : "no answer"})`);
    }
    const one = modelBookFor(book, pages, catalog);
    read.push(one);
    if (!(book.model_codes?.length) && one.list.bookCodes.length) {
      codes.push({ manual_id: book.id, model_codes: one.list.bookCodes, evidence: one.page ? `${book.title} · page ${one.page}` : book.title });
    }
    n += 1;
    deps.onBook?.(n, books.length);
  }
  return { books: read, list: modelCarList(read, catalog, [], deps.savedCodes ?? null), bookCodes: codes };
}

type ManualLike = {
  id: string;
  make?: string | null;
  model?: string | null;
  title: string;
  doc_type?: string | null;
  market?: string | null;
  year_from?: number | null;
  month_from?: number | null;
  page_count?: number | null;
  status?: string | null;
};

/**
 * The model's stored owner's manuals with the pages their first read chose, oldest edition first, each book once (one
 * book can show under several families). A book still reading, or with no stored pages, is left out.
 */
export function storedBooksOf(
  manuals: ManualLike[],
  details: Record<string, { manual: Record<string, unknown> & { pages?: number[] | null } } | undefined>,
): StoredBook[] {
  const seen = new Set<string>();
  const out: StoredBook[] = [];
  for (const m of manuals) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    if (m.doc_type && m.doc_type !== "owners_manual") continue;
    if (m.status === "reading") continue;
    const detail = details[m.id]?.manual;
    const pages = (detail?.pages ?? []).filter((p) => Number.isInteger(p) && p > 0);
    if (!pages.length) continue;
    const codes = Array.isArray(detail?.model_codes) ? (detail?.model_codes as string[]) : null;
    out.push({
      id: m.id,
      make: m.make ?? (detail?.make as string | null) ?? null,
      model: m.model ?? (detail?.model as string | null) ?? null,
      title: m.title,
      doc_type: m.doc_type ?? null,
      market: m.market ?? null,
      year_from: m.year_from ?? null,
      month_from: m.month_from ?? null,
      page_count: m.page_count ?? null,
      pages,
      model_codes: codes,
    });
  }
  return out.sort((a, b) => (a.year_from ?? 9999) * 12 + (a.month_from ?? 1) - ((b.year_from ?? 9999) * 12 + (b.month_from ?? 1)));
}
