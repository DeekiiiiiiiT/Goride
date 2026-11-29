/**
 * The two steps every upload screen shares (the one-file dialog and the bulk overlay): reading a PDF so Roam can
 * identify it, and turning the check step's answers into the upload's start request. One implementation, so the two
 * screens can never drift apart.
 */
import {
  familyYears,
  identifyDocument,
  manualYear,
  type DocType,
  type IdentifyResult,
  type Market,
  type UploadStart,
} from "./manualsApi";
import { pageAsJpegBase64, readPagesText, type PdfInfo } from "./pdfTools";

/** "402–407, 412, 520" (printed) → PDF page list. */
export function parsePrintedPages(input: string, offset: number, pageCount: number): number[] {
  const out = new Set<number>();
  for (const part of input.split(/[,\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:[-–](\d+))?$/);
    if (!m) continue;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let p = Math.min(a, b); p <= Math.max(a, b); p += 1) {
      const pdf = p + offset;
      if (pdf >= 1 && pdf <= pageCount) out.add(pdf);
    }
  }
  return [...out].sort((x, y) => x - y);
}

/** Group PDF pages into chips, shown as printed numbers ("Front page 3" when the printed number would be < 1). */
export function pageChips(pdfPages: number[], offset: number): Array<{ label: string; pages: number[] }> {
  const sorted = [...new Set(pdfPages)].sort((a, b) => a - b);
  const chips: Array<{ label: string; pages: number[] }> = [];
  let run: number[] = [];
  const flush = () => {
    if (!run.length) return;
    const first = run[0] - offset;
    const last = run[run.length - 1] - offset;
    const label = first < 1 ? (run.length === 1 ? `Front page ${run[0]}` : `Front pages ${run[0]}–${run[run.length - 1]}`) : first === last ? String(first) : `${first}–${last}`;
    chips.push({ label, pages: run });
    run = [];
  };
  for (const p of sorted) {
    const prev = run[run.length - 1];
    const crossesFront = prev != null && (prev - offset < 1) !== (p - offset < 1);
    if (prev != null && (p !== prev + 1 || crossesFront)) flush();
    run.push(p);
  }
  flush();
  return chips;
}

/**
 * How many real words a PDF's text layer holds: Japanese characters, and Latin words of 3+ letters that are not
 * codes. Page codes (KBTH040101), page numbers and stray marks ("n", "l") do not count.
 */
export function realWordCount(text: string): number {
  const japanese = (text.match(/[぀-ヿ一-鿿]/g) ?? []).length;
  const latin = text.split(/\s+/).filter((w) => /^[A-Za-z]{3,}[.,;:]?$/.test(w)).length;
  return japanese + latin;
}

/**
 * An engine code as books print it: 8NR-FTS, 2ZR-FXE, M20A-FXS, 1KR-VET. At least one digit in the part before the
 * dash, so a hyphenated word ("BLU-RAY", "FAIL-SAFE", "IN-CAR", "ON-OFF", "B-CAS") is never read as an engine and
 * never scores a page as a specifications page (BU-ENG-05).
 *
 * Read through NFKC and with spaces around the dash (BU-ENG-18): the 型式 table can print a code full-width
 * (１ＮＺ－ＦＮＥ), and pdf.js can join it as "1NZ - FNE"; both are the same code a catalogue car has.
 */
const ENGINE_CODE = /\b(?=[A-Z0-9]*\d)[A-Z0-9]{1,5}\s*-\s*[A-Z]{2,4}\b/g;

/** Every engine code this text prints, full-width and spaced forms read as "1NZ-FNE" (BU-ENG-18). */
export function engineCodesIn(text: string): string[] {
  return (String(text ?? "").normalize("NFKC").match(ENGINE_CODE) ?? []).map((code) =>
    code.replace(/\s+/g, "").toUpperCase(),
  );
}

/**
 * Toyota's own note that a book is written for petrol and hybrid cars alike: "ハイブリッド車特有の語句はガソリン車特有
 * の語句の後ろに書かれています" ("words only a hybrid car uses come after the words only a petrol car uses"), and the
 * English books' "petrol and hybrid" wording.
 */
const BOTH_FUELS =
  /ガソリン車特有|ハイブリッド車特有|ガソリン車[／/・]ハイブリッド車|ガソリン車とハイブリッド車|petrol (and|or|\/) hybrid|gasoline (and|or|\/) hybrid/i;

/** A car's specifications page: the 型式 (model code) row, or an English "model code" header. */
const SPECIFICATIONS_PAGE = /型式|model code/i;

/**
 * Whether the book is written for every engine of its car rather than one (BU-ENG-05): a book that says, in its own
 * words, that its petrol and hybrid wording are both meant (Toyota's ガソリン車／ハイブリッド車 note) and that prints
 * no specifications page (型式) and no engine code anywhere is not a one-engine book. Its engine is then "every
 * engine it names", answered — the owner is only asked when the book truly does not say.
 *
 * A car's owner's manual always prints 型式 (the eight C-HR books print it on three pages) and its engine code, so
 * those books never take this path: their own codes settle the engine first. A book that never prints them, like the
 * C-HR multimedia book (c-hr_mm_202007.pdf, 244 pages, no 型式, no engine code), is the case this rule is for.
 */
export function coversEveryEngine(pages: Array<{ pdf_page: number; text: string }>): boolean {
  let both = false;
  for (const page of pages) {
    const text = page.text;
    if (!text) continue;
    // It prints its own car's specifications, or an engine code: the book knows one engine, so it is never "every".
    if (SPECIFICATIONS_PAGE.test(text)) return false;
    if (engineCodesIn(text).length) return false;
    if (BOTH_FUELS.test(text)) both = true;
  }
  return both;
}

/**
 * The specifications pages that name the car's model code and engine (BU-ENG-02, 29 Nov): a Japanese Toyota book
 * prints `車両仕様 · 型式 · エンジン · NGX10 8NR-FTS` deep in 仕様一覧 (p. 467 of 512), past the 100-character head
 * the reader gets for every other page, so the reader never saw the book's own codes and Roam asked for the engine.
 * Pages are scored by those headings and by printed engine codes; the best `max` pages with a model-code table or
 * an engine code win, best first. Pages already sent in full are left out by the caller.
 */
export function specificationPages(
  pages: Array<{ pdf_page: number; text: string }>,
  max = 2,
): Array<{ pdf_page: number; text: string }> {
  const scored = pages.map((page) => {
    const t = String(page.text ?? "").normalize("NFKC");
    const codes = new Set(engineCodesIn(t)).size;
    const table = (/型式/.test(t) && /エンジン/.test(t)) || (/\bmodel code\b/i.test(t) && /\bengine\b/i.test(t));
    let score = 0;
    if (table) score += 4;
    if (/車両仕様|主要諸元/.test(t) || /\bvehicle specifications?\b/i.test(t)) score += 2;
    if (/仕様一覧/.test(t) || /\bspecifications\b/i.test(t)) score += 1;
    score += Math.min(codes, 3);
    return { page, score, useful: table || codes > 0 };
  });
  return scored
    .filter((s) => s.useful && s.score >= 3)
    .sort((a, b) => b.score - a.score || a.page.pdf_page - b.page.pdf_page)
    .slice(0, max)
    .map((s) => s.page);
}

/**
 * The codes a book prints on its own specifications pages also count (BU-ENG-18): the reader can miss one the page
 * prints (the 2010 Probox's 1NZ-FNE), and since BU-ENG-17 the printed engine codes decide the engine. Every engine
 * code on a specifications page that is also an engine of the book's offered cars is added to `engine_codes`; a code
 * no offered car has is never added, and no other page is read (a feature page names other engines).
 *
 * The model codes the same page prints are added the same way (`model_codes`), because BU-ENG-17 intersects the two:
 * without the missing code, the model-code step would narrow the freshly added engine straight back out. Only a code
 * an offered car has is added, so the Probox's six printed codes become the six cars' codes, nothing else.
 */
export function addPrintedCodes(
  result: IdentifyResult,
  pages: Array<{ pdf_page: number; text: string }>,
): IdentifyResult {
  const offeredEngines = new Map<string, string>();
  const offeredModels = new Map<string, string>();
  for (const engine of result.engines ?? []) {
    const code = String(engine.code ?? "").trim();
    if (code) offeredEngines.set(code.toUpperCase(), code);
    for (const model of engine.models ?? []) {
      const display = String(model ?? "").normalize("NFKC").trim();
      if (display) offeredModels.set(display.toUpperCase(), display);
    }
  }
  if (!offeredEngines.size) return result;
  const haveEngines = new Set((result.engine_codes ?? []).map((code) => String(code).toUpperCase()));
  const haveModels = new Set(
    (result.model_codes ?? []).map((code) => String(code).normalize("NFKC").trim().toUpperCase()),
  );
  const addedEngines: string[] = [];
  const addedModels: string[] = [];
  for (const page of specificationPages(pages)) {
    for (const printed of engineCodesIn(page.text)) {
      const key = printed.toUpperCase();
      const code = offeredEngines.get(key);
      if (!code || haveEngines.has(key)) continue;
      haveEngines.add(key);
      addedEngines.push(code);
    }
    // Model codes are short whole tokens (NCP52V). Only the pages specificationPages picked are read, so a feature
    // page that mentions a code never adds it.
    for (const token of String(page.text ?? "").normalize("NFKC").toUpperCase().split(/[^A-Z0-9]+/)) {
      const code = offeredModels.get(token);
      if (!token || !code || haveModels.has(token)) continue;
      haveModels.add(token);
      addedModels.push(code);
    }
  }
  if (!addedEngines.length && !addedModels.length) return result;
  return {
    ...result,
    ...(addedEngines.length ? { engine_codes: [...(result.engine_codes ?? []), ...addedEngines] } : {}),
    ...(addedModels.length ? { model_codes: [...(result.model_codes ?? []), ...addedModels] } : {}),
  };
}

/** Read the pages Roam needs and ask it what the document is. `scanned`: the PDF has no text layer. */
export async function identifyPdf(
  token: string,
  fileName: string,
  read: PdfInfo,
): Promise<{
  result: IdentifyResult;
  scanned: boolean;
  /** The specifications pages' text, already read here: the Add vehicle form is filled from them (BU-ENG-20). */
  specifications: Array<{ pdf_page: number; text: string }>;
}> {
  const first = Array.from({ length: Math.min(15, read.pageCount) }, (_, i) => i + 1);
  // The last pages too: a book prints its edition and model year there (2019年10月 発行). They go first so they
  // always fit inside the size the server reads.
  const last = Array.from({ length: Math.min(3, Math.max(0, read.pageCount - 15)) }, (_, i) => read.pageCount - i);
  const texts = (await readPagesText(read.doc, [...last, ...first])).filter((t) => t.text.length > 20);
  const isScan = texts.length === 0;
  // The first words of every page (its running header), read here for free, so the reader can find the
  // specifications chapter at the back of a 500-page book.
  const everyPage = isScan ? [] : await readPagesText(read.doc, Array.from({ length: read.pageCount }, (_, i) => i + 1));
  const heads = everyPage
    .map((t) => ({ pdf_page: t.pdf_page, text: t.text.slice(0, 100) }))
    .filter((t) => t.text.length > 0);
  // The specifications page in full, first, so it always fits inside the size the server reads: that is where the
  // book prints its own model code and engine (BU-ENG-02).
  const sentInFull = new Set(texts.map((t) => t.pdf_page));
  // Every specifications page, kept whole for the Add vehicle form (BU-ENG-20); the server gets the first 6,000
  // characters of the same pages only when they were not already sent in full.
  const allSpecs = specificationPages(everyPage);
  const specs = allSpecs
    .filter((t) => !sentInFull.has(t.pdf_page))
    .map((t) => ({ pdf_page: t.pdf_page, text: t.text.slice(0, 6000) }));
  // A scan: pictures of the first pages. A typed book can still print its cover and back pages as pictures
  // (the Roomy's edition dates are on its back cover): those go as pictures too, beside the text.
  const withText = new Set(texts.map((t) => t.pdf_page));
  // A book whose text layer holds no real words (the Roomy book draws its Japanese as shapes; only page codes
  // like KBTH040101 come out) is read from pictures: the cover, the contents pages (where the specifications
  // chapter's page number is) and the back cover (edition dates).
  const wordless = !isScan && realWordCount(texts.map((t) => t.text).join(" ")) < 40;
  const picturePages = isScan
    ? first.slice(0, 6)
    : wordless
      ? [...new Set([1, 2, 3, 4, read.pageCount - 1, read.pageCount])].filter((p) => p >= 1 && p <= read.pageCount).slice(0, 6)
      : [...new Set([1, ...[...last].reverse()])].filter((p) => p >= 1 && !withText.has(p)).slice(0, 4);
  const shots = await Promise.all(
    // Wider for a typed book's cover and back pages: their edition lines are small print.
    picturePages.map(async (p) => ({ p, data: await pageAsJpegBase64(read.doc, p, isScan ? 900 : 1400).catch(() => "") })),
  );
  const images = shots.filter((s) => s.data);
  const result = await identifyDocument(token, {
    file_name: fileName,
    page_count: read.pageCount,
    pages_text: [...specs, ...texts],
    page_heads: heads,
    page_images: images.map((s) => s.data),
    page_images_pages: images.map((s) => s.p),
    page_images_type: "image/jpeg",
  });
  // The engine the book settles itself is already read from its codes; when it prints none, its own words say
  // whether it is for one engine or for all of them (BU-ENG-05). A scan has no words: it stays a question.
  const every = coversEveryEngine(everyPage);
  // The reader can miss a code the specifications page prints: add every offered engine and model code it prints
  // (BU-ENG-18), so a missed model code cannot narrow the missed engine back out.
  const filled = addPrintedCodes(result, everyPage);
  return {
    result: every ? { ...filled, engine_covers_every: true } : filled,
    scanned: isScan,
    specifications: allSpecs.map((page) => ({ pdf_page: page.pdf_page, text: page.text })),
  };
}

/** True when the server works out the build run (it sends month_from); an older one sends years only. */
export function hasBuildRun(found: IdentifyResult | null): boolean {
  return Boolean(found && "month_from" in found && found.year_from);
}

/**
 * The upload's start request. One book, one check: the book is saved once for every family it covers (2WD and 4WD),
 * read once and checked once; each value goes to the cars its own label names. The opened family is the main one.
 * `engineCodes` travels whenever the book's engine is settled — one engine or several (BU-ENG-22). Only a book
 * Roam truly could not answer leaves it out (null), and placement then waits for the owner.
 */
export function buildUploadStart(input: {
  found: IdentifyResult;
  targets: IdentifyResult["families"];
  presetPlatformId: string | null;
  market: Market;
  docType: DocType;
  title: string;
  sha256: string;
  pageCount: number;
  fileBytes: number;
  pdfPages: number[];
  offset: number;
  engineCodes?: string[];
  country: string | null;
}): UploadStart {
  const { found, targets } = input;
  const main = targets.find((t) => t.platform_id === input.presetPlatformId) ?? targets[0];
  const others = targets.filter((t) => t.platform_id !== main.platform_id).map((t) => t.platform_id);
  // Without a build run from the book, the years are the widest the covered families span.
  const modelYear = manualYear(found);
  const yearHint = { printed_date: modelYear ? String(modelYear) : found.printed_date ?? null, year_from: found.year_from ?? null };
  const spans = targets.map((t) => familyYears(t, yearHint));
  const froms = spans.map((y) => y.from).filter((y): y is number => y != null);
  const tos = spans.map((y) => y.to);
  const span = { from: froms.length ? Math.min(...froms) : null, to: tos.some((y) => y == null) ? null : Math.max(...(tos as number[])) };
  return {
    platform_id: main.platform_id,
    extra_platform_ids: others,
    // The book's own vehicle: only its cars are filled, never the Tank, Thor or Justy from a Roomy book.
    make: found.make ?? null,
    model: found.model ?? null,
    market: input.market,
    title: input.title.trim(),
    file_sha256: input.sha256,
    page_count: input.pageCount,
    page_from: Math.min(...input.pdfPages),
    page_to: Math.max(...input.pdfPages),
    file_bytes: input.fileBytes,
    doc_type: input.docType,
    pages: input.pdfPages,
    page_offset: input.offset,
    // The build run Roam worked out (first edition to the end of the catalogue version), else that family's years.
    ...(hasBuildRun(found)
      ? { year_from: found.year_from ?? null, year_to: found.year_to ?? null, month_from: found.month_from ?? null, month_to: found.month_to ?? null }
      : { year_from: span.from, year_to: span.to }),
    printed_date: found.printed_date ?? null,
    ...(input.engineCodes ? { engine_codes: input.engineCodes } : {}),
    country: input.country || null,
  };
}
