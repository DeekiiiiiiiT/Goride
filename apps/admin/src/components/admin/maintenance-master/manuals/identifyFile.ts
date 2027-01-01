/**
 * The two steps every upload screen shares (the one-file dialog and the bulk overlay): reading a PDF so Roam can
 * identify it, and turning the check step's answers into the upload's start request. One implementation, so the two
 * screens can never drift apart.
 *
 * R9-2: the book's own readers live in `bookFacts.ts` now, and `readBookFacts` is run once here, before the identify
 * call, so the answer, the Add-car form and the upload all read the same facts. The names this file used to define are
 * re-exported at the top, so every caller and test keeps working.
 */
import {
  bookSpecPages,
  listSplitsEngines,
  coversEveryEngine,
  editionDate,
  NOT_A_MANUAL_REASONS,
  notAManualKindOf,
  printedPageOf,
  readBookFacts,
  specificationPages,
  petrolCarSplitPages,
  valueTablePages,
  type BookEdition,
  type BookFacts,
  type BookFactsNotAManual,
  type BookPage,
} from "./bookFacts";
import {
  familyYears,
  identifyDocument,
  manualYear,
  type DocType,
  type IdentifyResult,
  type Market,
  type UploadStart,
} from "./manualsApi";
import { pageAsJpegBase64, readPagesText, readPagesItems, type PdfInfo, type PdfTextItem } from "./pdfTools";

// ---------------------------------------------------------------------------------------------------------------
// R9-2: the book readers themselves live in bookFacts.ts. These names are the ones this file always exported, so the
// screens and the tests that import them from here keep working unchanged.
// ---------------------------------------------------------------------------------------------------------------
export {
  bookEngineCcs,
  bookPowertrainClue,
  bookPowertrainOf,
  bookSpecPages,
  contentsNameBothFuels,
  coversEveryEngine,
  displacementCcIn,
  displacementCcsIn,
  editionDate,
  engineCodesIn,
  engineColumnIn,
  engineOnlySpecBlock,
  firstChapterPageOf,
  firstEditionFromPages,
  gearboxProofPages,
  gradeHeaderOf,
  manualGearboxProofPages,
  MANUAL_GEAR_OIL,
  MANUAL_GEARBOX_ROW,
  motorColumnIn,
  nameAndSizeSpecBlock,
  navigationManual,
  pageEngineCcMap,
  petrolCarParts,
  petrolCarSplitPages,
  pdfFileMade,
  powertrainWords,
  printedPageOf,
  readBookFacts,
  specificationPages,
  uploadPowertrainOfFacts,
  vehicleSpecTable,
  type BookEdition,
  type BookFact,
  type BookFacts,
  type BookPage,
  type BookPowertrain,
  type BookPowertrainKind,
} from "./bookFacts";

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
 * The reader's answer with the book's own first edition applied (BU-ENG-30). The read answer cannot be trusted for it:
 * its printing date can be a later reprint (the Town Ace's 5th edition, Nov 2023), and a back page that prints its
 * 初版 line as a template plus overprinted digits is not a date a reader can read. When no catalogue family matched,
 * any run the answer carries came from those own dates, so the book's line wins; a matched book keeps its run.
 */
export function withBookEdition(answer: IdentifyResult, edition: BookEdition | null): IdentifyResult {
  if (!edition) return answer;
  const ownRun = (answer.families ?? []).length === 0;
  return {
    ...answer,
    first_edition_date: editionDate(edition),
    ...(ownRun || answer.year_from == null
      ? { year_from: edition.year, month_from: edition.month, year_to: null, month_to: null }
      : {}),
  };
}

/**
 * The answer for a book that says it is for every engine of its car. A maintenance list names an engine only to say
 * which figure is whose ("8NR原動機搭載車"), so a code the reader took from it must not narrow the list to that engine.
 * Any other book keeps its codes: one can be printed on a page that is a picture, which the browser's words never show.
 */
export function everyEngineAnswer(result: IdentifyResult, pages: Array<{ text: string }>): IdentifyResult {
  return { ...result, ...(pages.some((page) => listSplitsEngines(page.text)) ? { engine_codes: [] } : {}), engine_covers_every: true };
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
 *
 * R9-2: the printed codes are the facts' own `engine_codes` / `model_codes`, so this reads the facts when it is given
 * them (the identify step already has them) and reads the pages when it is not (the older callers and the tests).
 */
export function addPrintedCodes(
  result: IdentifyResult,
  pages: Array<{ pdf_page: number; text: string }> | BookFacts,
  known?: BookFacts | null,
): IdentifyResult {
  const facts = known ?? (Array.isArray(pages) ? readBookFacts(pages as BookPage[]) : (pages as BookFacts));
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
  for (const printed of facts.engine_codes.value) {
    const key = printed.toUpperCase();
    const code = offeredEngines.get(key);
    if (!code || haveEngines.has(key)) continue;
    haveEngines.add(key);
    addedEngines.push(code);
  }
  // Model codes are short whole tokens (NCP52V). Only the codes the book's own specifications pages print are read, so
  // a feature page that mentions a code never adds it.
  for (const printed of facts.model_codes.value) {
    const token = String(printed).normalize("NFKC").trim().toUpperCase();
    const code = offeredModels.get(token);
    if (!token || !code || haveModels.has(token)) continue;
    haveModels.add(token);
    addedModels.push(code);
  }
  if (!addedEngines.length && !addedModels.length) return result;
  return {
    ...result,
    ...(addedEngines.length ? { engine_codes: [...(result.engine_codes ?? []), ...addedEngines] } : {}),
    ...(addedModels.length ? { model_codes: [...(result.model_codes ?? []), ...addedModels] } : {}),
  };
}

/** What reading one PDF came to: the reader's answer, or a navigation book recognised here without spending a call. */
export type ReadOutcome = {
  /** The reader's answer; null for a navigation manual (Roam recognised it from the book's own text, no AI call). */
  result: IdentifyResult | null;
  scanned: boolean;
  /** The specifications pages' text, already read here: the Add vehicle form is filled from them (BU-ENG-20). */
  specifications: Array<{ pdf_page: number; text: string }>;
  /** True: the book is a navigation / multimedia manual (BU-ENG-23). It is never read, uploaded or put on a car. */
  navigation: boolean;
  /**
   * The file is not a car maker's manual at all (a scan, a sales brochure, an accessories or parts catalogue, a
   * warranty booklet, or a document that is not about a car). Recognised from the book's own text before any reader
   * call, or from the reader's own answer. It is never read for values, never uploaded and never put on a car.
   */
  notManual?: BookFactsNotAManual | null;
  /**
   * R9-2: what the book says, read once from every page. The upload sends it and the server saves it in `identified`.
   * Optional only for a caller that read no pages (an older test double); `identifyPdf` always gives it.
   */
  facts?: BookFacts;
};

/** Read the pages Roam needs and ask it what the document is. `scanned`: the PDF has no text layer. */
export async function identifyPdf(
  token: string,
  fileName: string,
  read: PdfInfo,
): Promise<ReadOutcome> {
  const first = Array.from({ length: Math.min(15, read.pageCount) }, (_, i) => i + 1);
  // The last pages too: a book prints its edition and model year there (2019年10月 発行). They go first so they
  // always fit inside the size the server reads.
  const last = Array.from({ length: Math.min(3, Math.max(0, read.pageCount - 15)) }, (_, i) => read.pageCount - i);
  const texts = (await readPagesText(read.doc, [...last, ...first])).filter((t) => t.text.length > 20);
  const isScan = texts.length === 0;
  // The first words of every page (its running header), read here for free, so the reader can find the
  // specifications chapter at the back of a 500-page book.
  const everyPage = isScan ? [] : await readPagesText(read.doc, Array.from({ length: read.pageCount }, (_, i) => i + 1));
  // R9-2: the book's own facts, read ONCE from every page the browser holds, before the reader is asked anything. The
  // grade headers (`仕様：13G`) and the edition line (初版) need the page's own text runs, so those pages' runs are
  // read here too — they are the only two readers that need the layout.
  const metadata = await read.doc.getMetadata().catch(() => null);
  const itemsByPage = new Map<number, PdfTextItem[]>();
  const gradePageNumbers = everyPage
    // R9-2 review (R9-2-01): only a page that prints a `仕様：<grade>` header — the one form `gradeHeaderOf` reads. A
    // Toyota book says 仕様 in ordinary sentences on hundreds of pages; re-reading all their runs only slows the read.
    .filter((page) => /仕\s*様\s*[:：]/.test(String(page.text ?? "").normalize("NFKC")))
    .map((page) => page.pdf_page);
  if (gradePageNumbers.length) {
    for (const page of await readPagesItems(read.doc, gradePageNumbers)) itemsByPage.set(page.pdf_page, page.items);
  }
  if (last.length) {
    for (const page of await readPagesItems(read.doc, last)) {
      if (!itemsByPage.has(page.pdf_page)) itemsByPage.set(page.pdf_page, page.items);
    }
  }
  const factPages: BookPage[] = [];
  for (const page of everyPage) {
    factPages.push({ pdf_page: page.pdf_page, text: page.text, items: itemsByPage.get(page.pdf_page) });
  }
  // A scanned book has no text: its back pages' runs are still the only edition line it may give.
  for (const [pdfPage, items] of itemsByPage) {
    if (!factPages.some((page) => page.pdf_page === pdfPage)) factPages.push({ pdf_page: pdfPage, text: "", items });
  }
  const facts = readBookFacts(factPages, (metadata?.info ?? {}) as Record<string, unknown>);
  // A navigation / multimedia book is not an owner's manual: it holds no maintenance values, and its own 目次 says so.
  // Recognised from the facts, before any reader call, so the book costs nothing and is never queued (BU-ENG-23).
  if (facts.navigation.value) {
    return { result: null, scanned: false, specifications: [], navigation: true, facts };
  }
  // A file that is not a car maker's manual at all — a scan with no readable text, a sales brochure, an accessories or
  // parts catalogue, a warranty booklet, or a document that is not about a car (owner, 4 Dec) — is refused here, from
  // the book's own text, before the reader call: it costs nothing and is never queued, saved or put on a car.
  const notManual = facts.not_a_manual.value;
  if (notManual) {
    return { result: null, scanned: isScan, specifications: [], navigation: false, notManual, facts };
  }
  const heads = everyPage
    .map((t) => ({ pdf_page: t.pdf_page, text: t.text.slice(0, 100) }))
    .filter((t) => t.text.length > 0);
  // The specifications page in full, first, so it always fits inside the size the server reads: that is where the
  // book prints its own model code and engine (BU-ENG-02).
  const sentInFull = new Set(texts.map((t) => t.pdf_page));
  // Every specifications page, kept whole for the Add vehicle form (BU-ENG-20); the server gets the first 6,000
  // characters of the same pages only when they were not already sent in full.
  // BU-ENG-48: the page that proves which engine is the petrol one is a specifications page too (the Raize radiator
  // table), so it is read and sent with them; `bookSpecPages` also adds the book's memo when the table prints no 総排気量.
  const specPicks = specificationPages(everyPage);
  const splitPages = petrolCarSplitPages(everyPage).filter(
    (page) => !specPicks.some((spec) => spec.pdf_page === page.pdf_page),
  );
  const readSpecs = [...specPicks, ...splitPages];
  const bookPages = bookSpecPages(everyPage);
  const specs = readSpecs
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
    // R9-2: the clues a quiet book gives, read from the facts (R8-02): the date the file was made, every 排気量 its
    // pages print, the petrol / hybrid kind, and each specifications page's own engine size (R8-05b). The facts travel
    // with them, so the server reads the same record instead of a second copy of the same numbers.
    file_made: facts.file_made.value,
    engine_cc: facts.engine_cc.value,
    powertrain: facts.powertrain_clue.value,
    page_engine_cc: facts.page_engine_cc.value,
    book_facts: facts,
  });
  // The reader's own answer can name a file the browser's readers could not decide as not a manual (a brochure that
  // prints a specifications page, a foreign-language warranty booklet). It becomes its own kind, in the same plain
  // words, and is never kept as an owner's manual or a schedule: an unknown answer is never "schedule" either.
  if (result.doc_type === "not_a_manual") {
    const kind = notAManualKindOf(result.fields?.doc_type?.reason);
    return {
      result: null,
      scanned: isScan,
      specifications: [],
      navigation: false,
      notManual: { kind, reason: NOT_A_MANUAL_REASONS[kind] },
      facts,
    };
  }
  // The engine the book settles itself is already read from its codes; when it prints none, its own words say
  // whether it is for one engine or for all of them (BU-ENG-05). A scan has no words: it stays a question.
  const every = facts.covers_every_engine.value;
  // The reader can miss a code the specifications page prints: add every offered engine and model code it prints
  // (BU-ENG-18), so a missed model code cannot narrow the missed engine back out.
  const filled = addPrintedCodes(result, facts);
  // The book's own first edition, read here from the back page's own places (BU-ENG-30). It beats the reader's guess
  // and is the build start when nothing in the catalogue matched; a book that prints none keeps whatever was answered.
  const editionFact = facts.edition.value;
  const edition: BookEdition | null = editionFact
    ? { year: editionFact.year, month: editionFact.month, pdf_page: facts.edition.pdf_page ?? 0 }
    : null;
  const withEdition = withBookEdition(filled, edition);
  // BU-ENG-36: the book's own specifications page is always read for the row. The reader usually names it, but when
  // it does not, the page the browser proved is still added — the engine on the Pixis Van lives on that page.
  // The same for every page of that chapter that prints a table of values: the reader picks from the headings alone and
  // left tyre, bulb and oil tables out (1 Jan 2027, `valueTablePages`).
  const havePage = new Set(withEdition.pages.map((page) => page.pdf_page));
  const provedPages = new Map([...readSpecs, ...valueTablePages(everyPage)].map((page) => [page.pdf_page, page]));
  const pagesWithSpecs = [
    ...withEdition.pages,
    ...[...provedPages.values()]
      .filter((page) => !havePage.has(page.pdf_page))
      .map((page) => ({ pdf_page: page.pdf_page, printed_page: printedPageOf(String(page.text ?? "").normalize("NFKC"), page.pdf_page), reason: "specifications" })),
  ].sort((a, b) => a.pdf_page - b.pdf_page);
  // BU-ENG-41: the powertrain the book's own words prove, so the car it adds carries the catalogue's words and the
  // trigger derives the right family. Read from every page's text, which the browser already holds.
  const proof = facts.powertrain.value?.proved ? facts.powertrain.value : null;
  return {
    result: {
      ...(every ? everyEngineAnswer(withEdition, everyPage) : withEdition),
      pages: pagesWithSpecs,
      // BU-ENG-41: the powertrain the book's own words prove, so the car it adds carries the catalogue's words and the
      // trigger derives the right family. A clue is never sent here: it is the matcher's, not a proof.
      ...(proof
        ? {
          book_powertrain: {
            kind: proof.kind,
            fuel_type: proof.fuel_type,
            fuel_category: proof.fuel_category,
            engine_type: proof.engine_type,
            evidence: proof.evidence,
            pdf_page: facts.powertrain.pdf_page ?? 0,
          },
        }
        : {}),
    },
    scanned: isScan,
    specifications: bookPages.map((page) => ({ pdf_page: page.pdf_page, text: page.text })),
    navigation: false,
    facts,
  };
}

/**
 * R8-05h: the powertrain saved on the book at upload, read from a read answer (the older shape). R9-2: the upload reads
 * it from the book's own facts (`uploadPowertrainOfFacts` in `bookFacts.ts`); this keeps the shape the screens and tests
 * have always called, so an answer still answers the same.
 */
export function uploadPowertrain(result: {
  book_powertrain?: { kind?: string | null } | null;
  powertrain_clue?: string | null;
  model_codes?: string[] | null;
  engine_codes?: string[] | null;
}): string | null {
  const proved = result.book_powertrain?.kind ?? null;
  if (proved) return proved;
  if ((result.model_codes ?? []).length || (result.engine_codes ?? []).length) return null;
  return result.powertrain_clue ?? null;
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
 *
 * R9-2: the book's facts and the identify answer travel with it. The server writes the columns placement already reads
 * (`engine_codes`, `model_codes`, `powertrain`, `page_engine_cc`, the years) FROM the facts, and saves the whole record
 * — `{ v: 1, facts, identify_answer }` — in `maintenance_manual.identified`.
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
  /** The cars this book added to the catalogue (BU-ENG-36): the upload stamps them as added from this book. */
  addedCarIds?: string[];
  /** A two-name booklet: the versions the owner confirmed. */
  confirmedCarIds?: string[] | null;
  /** BU-ENG-41: the powertrain the book proves (`phev`, `fcev`, …), so the server's placement and approve judge it too. */
  powertrain?: string | null;
  /** BU-ENG-41: the 型式 codes the book's own table prints. */
  modelCodes?: string[] | null;
  /** R9-2: what the book says. Sent with the upload and saved in `maintenance_manual.identified`. */
  facts?: BookFacts | null;
  /** R9-2: the identify answer the owner checked, saved beside the facts in `identified`. */
  identifyAnswer?: IdentifyResult | null;
  country: string | null;
}): UploadStart {
  const { found, targets } = input;
  const facts = input.facts ?? null;
  const main = targets.find((t) => t.platform_id === input.presetPlatformId) ?? targets[0];
  const others = targets.filter((t) => t.platform_id !== main.platform_id).map((t) => t.platform_id);
  // Without a build run from the book, the years are the widest the covered families span.
  // R9-2: the book's edition is its facts' (`edition`), and the answer already carries it (`withBookEdition`); the hint
  // reads the fact as well, so a book whose answer left the year out still sends the year its own back page prints.
  const edition = facts?.edition.value ?? null;
  const modelYear = manualYear(found);
  const yearHint = {
    printed_date: modelYear ? String(modelYear) : found.printed_date ?? (edition ? String(edition.year) : null),
    year_from: found.year_from ?? edition?.year ?? null,
  };
  const spans = targets.map((t) => familyYears(t, yearHint));
  const froms = spans.map((y) => y.from).filter((y): y is number => y != null);
  const tos = spans.map((y) => y.to);
  const span = { from: froms.length ? Math.min(...froms) : null, to: tos.some((y) => y == null) ? null : Math.max(...(tos as number[])) };
  // R9-2: the book's own 型式 codes and page → engine map come from its facts; the answer's list is still merged in, so
  // a code the reader named but no specifications page prints is never dropped.
  const factModels = facts?.model_codes.value ?? [];
  const modelCodes = [...new Set([...(input.modelCodes ?? []), ...factModels])];
  const pageEngineCc = facts ? facts.page_engine_cc.value : found.page_engine_cc ?? null;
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
    ...(input.powertrain ? { powertrain: input.powertrain } : {}),
    ...(modelCodes.length ? { model_codes: modelCodes } : {}),
    // R8-05b: the book's own page → engine-size map travels with the upload, so the values of a `仕様：13G` page are
    // placed on that grade's engine for as long as the book is in the library.
    ...(pageEngineCc && Object.keys(pageEngineCc).length ? { page_engine_cc: pageEngineCc } : {}),
    ...(input.confirmedCarIds ? { confirmed_car_ids: input.confirmedCarIds } : {}),
    ...(input.addedCarIds?.length ? { added_car_ids: [...new Set(input.addedCarIds)] } : {}),
    ...(facts ? { book_facts: facts } : {}),
    ...(input.identifyAnswer ? { identify_answer: input.identifyAnswer } : {}),
    country: input.country || null,
  };
}
