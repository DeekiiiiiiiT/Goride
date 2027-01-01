/**
 * Step 6b — DOC-01: what document is this, and which years does it cover?
 *
 * The two real files are read here, not described:
 *   C:/Users/deeki/Downloads/maintenancelist_2106_roomy_passenger.pdf   (the June 2021 maintenance sheet, 5 pages)
 *   C:/Users/deeki/Downloads/roomy-2021.pdf                             (the 568-page owner's manual)
 *
 * What this test proves:
 *   - the sheet HAS a readable Japanese text layer (so identifying it from text is free and exact),
 *   - the owner's manual's useful pages do NOT (so those pages go to the model as pictures, and Roam must not
 *     pretend it read them),
 *   - a page cut out of the real file is the page we asked for,
 *   - and, from the answers those documents actually give, the form is filled in as the plan says: Toyota, Roomy,
 *     JP, the right document type, the printed-page offset, the page list, and the years a dated sheet covers.
 *
 * The model call itself is exercised against a fake `fetch` (no key and no spend here): what is asserted is the
 * request Roam sends and what it does with the answer, never a canned "model result" standing in for a real file.
 *
 * deno test --no-check --allow-read supabase/functions/_fleet-server/maintenance_manual_identify.test.ts
 */
import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { DEEPSEEK_VISION_MODEL } from "./deepseek_models.ts";
import { JsonAnswerError, MORE_THAN_ONE_BOOK_MESSAGE, MoreThanOneBookError, readJsonAnswer } from "./manual_json_answer.ts";
import {
  buildIdentifyPrompt,
  callDeepSeekIdentify,
  chooseYears,
  DEEPSEEK_API_BASE,
  type CatalogueFamily,
  IDENTIFY_ROUTE,
  carByModelName,
  badgeNames,
  carsByBookName,
  engineCoversEveryCars,
  listedCarsOf,
  matchListedCars,
  matchCatalogueFamily,
  bookOwnRun,
  bookKindFromBookFacts,
  parseIdentifyAnswer,
  parseFileMade,
  parsePageEngineCc,
  offsetFromPageHeads,
  withCountedOffset,
  withPrintedCodes,
  printedPageOrNull,
  toDate,
  toDocType,
  toMarket,
} from "./maintenance_manual_identify.ts";
import { countPdfPages, extractPdfPage } from "./maintenance_manual_pdf.ts";
import { isTypedPageText, readPageText } from "./maintenance_manual_text.ts";
import type { ProviderCallEntry } from "./api_usage_logger.ts";

const SHEET_PATH = "C:/Users/deeki/Downloads/maintenancelist_2106_roomy_passenger.pdf";
const OWNERS_PATH = "C:/Users/deeki/Downloads/roomy-2021.pdf";

async function readIfPresent(path: string): Promise<Uint8Array | null> {
  try {
    return await Deno.readFile(path);
  } catch {
    return null;
  }
}

const SHEET = await readIfPresent(SHEET_PATH);
const OWNERS = await readIfPresent(OWNERS_PATH);

// ---------------------------------------------------------------------------
// The real sheet
// ---------------------------------------------------------------------------

Deno.test({
  name: "the June 2021 sheet is 5 pages and its own text says Toyota Roomy, printed 2021年6月1日",
  ignore: SHEET == null,
  fn: async () => {
    const bytes = SHEET!;
    assertEquals(await countPdfPages(bytes), 5);

    const first = await extractPdfPage(bytes, 1);
    const firstText = await readPageText(first);
    if (!firstText.includes("ルーミー")) throw new Error(`the model name is not in the page text:\n${firstText}`);
    if (!firstText.includes("2021年6月1日")) throw new Error(`the printed date is not in the page text:\n${firstText}`);
    assertEquals(isTypedPageText(firstText), true);

    // Page 5 is the only page with the replacement table, which is why the reader suggests it.
    const fifth = await extractPdfPage(bytes, 5);
    const fifthText = await readPageText(fifth);
    if (!fifthText.includes("交換時期")) throw new Error(`page 5 has no replacement table:\n${fifthText}`);
    if (!fifthText.includes("単位：年")) throw new Error("page 5 lost its years unit");
    if (!fifthText.includes("交換:千ｋm")) throw new Error("page 5 lost its thousand-km unit");
  },
});

const SHEET_FIRST_TEXT = SHEET ? await readPageText(await extractPdfPage(SHEET, 1)) : "";
const SHEET_FIFTH_TEXT = SHEET ? await readPageText(await extractPdfPage(SHEET, 5)) : "";

/** The answer a correct read of the sheet gives (the document's own facts, not a canned model result). */
const SHEET_ANSWER = {
  make: "Toyota",
  model: "Roomy",
  printed_date: "2021-06-01",
  market: "JP",
  doc_type: "schedule",
  title: "Toyota Roomy maintenance sheet, June 2021",
  page_offset: 0,
  pages: [
    { pdf_page: 1, reason: "the header that dates the sheet and names the car" },
    { pdf_page: 5, reason: "the replacement table (交換時期)" },
  ],
  fields: {
    make: { sure: true, reason: "" },
    model: { sure: true, reason: "" },
    printed_date: { sure: true, reason: "printed in every page header" },
    market: { sure: true, reason: "Japanese sheet" },
    doc_type: { sure: true, reason: "a maintenance sheet, not an owner's manual" },
    title: { sure: true, reason: "" },
    page_offset: { sure: true, reason: "the sheet prints no page numbers" },
    pages: { sure: true, reason: "" },
  },
};

/** Roomy in the catalogue: a 2016–2020 run and a 2020-on run. */
const ROOMY_YEARS = [
  { from: 2016, to: 2020 },
  { from: 2020, to: null },
];

const ROOMY: CatalogueFamily = {
  platform_id: "6990b04f-0000-4000-8000-000000000001",
  name: "Toyota Roomy",
  make: "Toyota",
  model: "Roomy",
  years: ROOMY_YEARS,
};

Deno.test("the sheet's identify answer fills the form: Toyota, Roomy, JP, schedule, page 5, offset 0", () => {
  const answer = parseIdentifyAnswer(SHEET_ANSWER, 5);

  assertEquals(answer.make, "Toyota");
  assertEquals(answer.model, "Roomy");
  assertEquals(answer.printed_date, "2021-06-01");
  assertEquals(answer.market, "JP");
  assertEquals(answer.doc_type, "schedule");
  assertEquals(answer.page_offset, 0);
  assertEquals(answer.pages.map((p) => p.pdf_page), [1, 5]);
  // The sheet prints no page numbers, so printed page = PDF page.
  assertEquals(answer.pages.map((p) => p.printed_page), [1, 5]);
  // Nothing was unsure, so the screen shows no "check this" line.
  // (The engine is asked on the form when the sheet names none, so it is not counted here.)
  assertEquals(Object.entries(answer.fields).filter(([k, f]) => k !== "engine" && !f.sure).length, 0);
});

Deno.test("a June 2021 sheet covers the 2020-on cars, never the 2016-2020 ones", () => {
  const years = chooseYears("2021-06-01", ROOMY.years);
  assertEquals(years.year_from, 2020);
  assertEquals(years.year_to, null);
  assertEquals(years.fromPrintedDate, false);

  // A 2019 document would cover the earlier run instead.
  const earlier = chooseYears("2019-03-01", ROOMY.years);
  assertEquals(earlier.year_from, 2016);
  assertEquals(earlier.year_to, 2020);
});

Deno.test("with no printed date the document covers the whole catalogue range, and says it came from there", () => {
  const years = chooseYears(null, ROOMY.years);
  assertEquals(years.year_from, 2016);
  assertEquals(years.year_to, null);
  assertEquals(years.fromPrintedDate, false);

  // No catalogue years at all: the printed year is all Roam has.
  const bare = chooseYears("2021-06-01", []);
  assertEquals(bare.year_from, 2021);
  assertEquals(bare.year_to, null);
  assertEquals(bare.fromPrintedDate, true);
});

Deno.test("the sheet's own text is what reaches the model, and the prompt asks for plain words", () => {
  const prompt = buildIdentifyPrompt({
    fileName: "maintenancelist_2106_roomy_passenger.pdf",
    pageCount: 5,
    pages: [
      { pdf_page: 1, text: SHEET_FIRST_TEXT },
      { pdf_page: 5, text: SHEET_FIFTH_TEXT },
    ],
  });

  if (!prompt.includes(SHEET_FIRST_TEXT.slice(0, 200))) throw new Error("the page text must be in the prompt");
  if (!prompt.includes("2021年6月1日")) throw new Error("the printed date must reach the model");
  if (!prompt.includes("printed = PDF page - page_offset")) throw new Error("the offset rule must be spelled out");
  if (!prompt.includes("JSON only")) throw new Error("the prompt must ask for JSON only");
  if (!prompt.includes("never codes")) throw new Error("titles are plain words, never codes");
});

// ---------------------------------------------------------------------------
// The real owner's manual
// ---------------------------------------------------------------------------

Deno.test({
  name: "the owner's manual is 568 pages and its useful pages are pictures, not a text layer",
  ignore: OWNERS == null,
  fn: async () => {
    const bytes = OWNERS!;
    assertEquals(await countPdfPages(bytes), 568);

    // The specifications pages carry no text at all: the reader must send the page itself, not an empty string.
    for (const pageNo of [524, 525, 530]) {
      const text = await readPageText(await extractPdfPage(bytes, pageNo));
      assertEquals(isTypedPageText(text), false, `page ${pageNo} must not look typed`);
    }

    // Page 407 does carry some printable text, so the cut page is really page 407 and not another one.
    const fourOhSeven = await readPageText(await extractPdfPage(bytes, 407));
    if (!fourOhSeven.includes("ABTH720201")) {
      throw new Error(`page 407 was not the page we cut: ${fourOhSeven.slice(0, 120)}`);
    }
  },
});

/** The useful pages of this book, in PDF numbering (docs/manual-data-value-review.md D). */
const OWNERS_PAGES = [3, 406, 407, 408, 409, 410, 411, 416, 417, 524, 525, 526, 527, 528, 529, 530];

const OWNERS_ANSWER = {
  make: "Toyota",
  model: "Roomy",
  printed_date: null,
  market: "JP",
  doc_type: "owners_manual",
  title: "Toyota Roomy owner's manual",
  page_offset: 4,
  pages: OWNERS_PAGES.map((pdfPage) => ({ pdf_page: pdfPage, reason: "specifications" })),
  fields: {
    make: { sure: true, reason: "" },
    model: { sure: true, reason: "" },
    printed_date: { sure: false, reason: "the book prints an edition, not a date" },
    market: { sure: true, reason: "Japanese edition" },
    doc_type: { sure: true, reason: "the maker's owner's manual" },
    title: { sure: true, reason: "" },
    page_offset: { sure: true, reason: "PDF 409 is printed 405" },
    pages: { sure: true, reason: "" },
  },
};

Deno.test("the owner's manual fills the form: owner's manual, offset 4, 16 pages to read, not 568", () => {
  const answer = parseIdentifyAnswer(OWNERS_ANSWER, 568);

  assertEquals(answer.doc_type, "owners_manual");
  assertEquals(answer.page_offset, 4);
  assertEquals(answer.pages.length, 16);
  assertEquals(answer.pages.map((p) => p.pdf_page), OWNERS_PAGES);

  // Printed page = PDF - 4. Front matter has no printed number, so it is null, never -1.
  assertEquals(answer.pages[0].printed_page, null);
  assertEquals(printedPageOrNull(406, 4), 402);
  assertEquals(printedPageOrNull(530, 4), 526);
  assertEquals(answer.pages.find((p) => p.pdf_page === 406)?.printed_page, 402);
  assertEquals(answer.pages.find((p) => p.pdf_page === 530)?.printed_page, 526);

  // The one field the book cannot answer is marked unsure, with a reason a person can read.
  assertEquals(answer.fields.printed_date.sure, false);
  if (!answer.fields.printed_date.reason) throw new Error("an unsure field must say why");
});

Deno.test("pages outside the PDF are dropped, and a repeated page is kept once", () => {
  const answer = parseIdentifyAnswer(
    { ...SHEET_ANSWER, pages: [{ pdf_page: 2 }, { pdf_page: 2 }, { pdf_page: 900 }, { pdf_page: 0 }] },
    5,
  );
  assertEquals(answer.pages.map((p) => p.pdf_page), [2]);
});

// ---------------------------------------------------------------------------
// Which family
// ---------------------------------------------------------------------------

Deno.test("the make and model pick the catalogue family", () => {
  const families: CatalogueFamily[] = [
    ROOMY,
    { platform_id: "p2", name: "Toyota Tank", make: "Toyota", model: "Tank", years: [{ from: 2016, to: 2020 }] },
    { platform_id: "p3", name: "Daihatsu Thor", make: "Daihatsu", model: "Thor", years: [{ from: 2016, to: 2020 }] },
  ];

  const match = matchCatalogueFamily(families, "Toyota", "Roomy");
  assertEquals(match.family?.platform_id, ROOMY.platform_id);
  assertEquals(match.families.map((f) => f.platform_id), [ROOMY.platform_id]);

  // The document says "Roomy (Japan)"; the catalogue says "Roomy".
  assertEquals(matchCatalogueFamily(families, "toyota", "Roomy (Japan)").family?.platform_id, ROOMY.platform_id);
  // A different maker with the same model word is not a match.
  assertEquals(matchCatalogueFamily(families, "Daihatsu", "Roomy").family, null);
});

Deno.test("a family shared by several makers is found from any of its cars (M900: Roomy, Tank, Thor, Justy)", () => {
  const m900: CatalogueFamily = {
    platform_id: "m900",
    name: "Toyota Roomy",
    make: "Toyota",
    model: "Roomy",
    years: [{ from: 2016, to: 2020 }],
    cars: [
      { make: "Toyota", model: "Roomy" },
      { make: "Toyota", model: "Tank" },
      { make: "Daihatsu", model: "Thor" },
      { make: "Subaru", model: "Justy" },
    ],
  };
  // The live bug: the platform row's maker is the word "family", which once hid every family from the match.
  const live = { ...m900, make: "family" };
  assertEquals(matchCatalogueFamily([live], "Toyota", "Roomy").family?.platform_id, "m900");
  assertEquals(matchCatalogueFamily([m900], "Daihatsu", "Thor").family?.platform_id, "m900");
  assertEquals(matchCatalogueFamily([m900], "Honda", "Fit").family, null);
});

Deno.test("a model name keeps its letters however its words are spaced: the book's 'Town Ace' is the catalogue's 'Townace' (BU-ENG-30)", () => {
  const cars = [{ make: "Toyota", model: "Townace", chassis_code: "S402M" }];
  // The same model, whichever way the book spaces its name; the catalogue's own spelling wins.
  assertEquals(carByModelName(cars, "Town Ace")?.model, "Townace");
  assertEquals(carByModelName(cars, "Townace")?.model, "Townace");
  assertEquals(carByModelName(cars, "TOWN-ACE")?.model, "Townace");
  // Only the separators are dropped: a different word is still a different model.
  assertEquals(carByModelName(cars, "Town Car"), undefined);
  assertEquals(carByModelName(cars, "Liteace"), undefined);

  // The live family (S402M) against a 2020 S403M book: the name is one model, the codes are not, so the car is not in
  // the catalogue — the Townace family is offered as the nearest one, and the book is never put on the S402M cars.
  const townace: CatalogueFamily = {
    platform_id: "townace",
    name: "Toyota Townace",
    make: "Toyota",
    model: "Townace",
    years: [{ from: 2008, to: null }],
    cars: [{ make: "Toyota", model: "Townace", chassis_code: "S402M", years: [{ from: 2008, to: null }] }],
  };
  const other = matchCatalogueFamily([townace], "Toyota", "Town Ace", ["S403M"], 2023, { year: 2020, month: 6 });
  assertEquals(other.problem, "not_in_catalogue");
  assertEquals(other.families, []);
  assertEquals(other.close.map((family) => family.platform_id), ["townace"]);

  // A book whose own codes are the catalogue's car's: the spaced name matches the family.
  const own = matchCatalogueFamily([townace], "Toyota", "Town Ace", ["S402M"], 2018, { year: 2018, month: 5 });
  assertEquals(own.family?.platform_id, "townace");
  assertEquals(own.run, { from_year: 2018, from_month: 5, to_year: null, to_month: null });
});

/**
 * BU-ENG-32 — the owner's two Lite Ace / Town Ace books (townacevan_201006.pdf, 244 pages; townacevan_201204.pdf,
 * 256 pages). Both print both badges: the 2010 back page (PDF p.244) reads
 * `M BZ066 01999-BZ066  KB-2010年00月00日 2010年00月00日 初版 版  ライ トエース／タウンエース`, and the 型式 / 車両仕様 table
 * (2010 PDF p.222, printed p.220; 2012 PDF p.234, printed p.232) prints
 * `車両型式 エンジン 車両形状 駆動方式 S402M 3SZ-VE バン FR （後輪駆動） S412M …` — so the reader answers
 * "Lite Ace / Town Ace" and the codes are S402M. The live catalogue keeps both cars in family b707cc77.
 */
const TOWN_ACE_S402_CARS = [
  { make: "Toyota", model: "Liteace", chassis_code: "S402M" },
  { make: "Toyota", model: "Townace", chassis_code: "S402M" },
];

Deno.test("a book printed for two badges names both, and the separators Toyota prints are read (BU-ENG-32)", () => {
  // The reader's answer for the owner's 2010 book, and the back page's own words.
  assertEquals(badgeNames("Lite Ace / Town Ace"), ["Lite Ace", "Town Ace"]);
  assertEquals(badgeNames("ライ トエース／タウンエース"), ["ライ トエース", "タウンエース"]);
  // One badge, no separator.
  assertEquals(badgeNames("Town Ace"), ["Town Ace"]);
  assertEquals(badgeNames("Voxy"), ["Voxy"]);
  // The other separators, and a title's body words are not badges of their own (one model name, not two).
  assertEquals(badgeNames("Esquire・Noah・Voxy"), ["Esquire", "Noah", "Voxy"]);
  assertEquals(badgeNames("Every Wagon & Van"), ["Every Wagon", "Van"]);
  assertEquals(badgeNames(""), []);
});

Deno.test("a two-badge book is saved for both badges the family has, and a one-badge book is never on its twin (BU-ENG-32)", () => {
  // The owner's 2010/2012 books: "Lite Ace / Town Ace" → the family's two cars, by the same name rule that already
  // knows the book's "Town Ace" is the catalogue's "Townace".
  assertEquals(carsByBookName(TOWN_ACE_S402_CARS, "Lite Ace / Town Ace").map((car) => car.model), ["Liteace", "Townace"]);
  assertEquals(carsByBookName(TOWN_ACE_S402_CARS, "Town Ace / Lite Ace").map((car) => car.model), ["Townace", "Liteace"]);
  // A badge it does not name is never added, and a badge the family does not have is skipped, not invented.
  assertEquals(carsByBookName(TOWN_ACE_S402_CARS, "Lite Ace / Noah").map((car) => car.model), ["Liteace"]);
  // A one-badge book: exactly its own car, never the twin (the Town Ace books since BU-ENG-30).
  assertEquals(carsByBookName(TOWN_ACE_S402_CARS, "Lite Ace").map((car) => car.model), ["Liteace"]);
  assertEquals(carsByBookName(TOWN_ACE_S402_CARS, "Town Ace").map((car) => car.model), ["Townace"]);
  assertEquals(carsByBookName(TOWN_ACE_S402_CARS, ""), []);

  // The twin families that were already right stay right: a Voxy book is never on the Noah or the Esquire.
  const twins = [
    { make: "Toyota", model: "Noah" },
    { make: "Toyota", model: "Voxy" },
    { make: "Toyota", model: "Esquire" },
  ];
  assertEquals(carsByBookName(twins, "Voxy").map((car) => car.model), ["Voxy"]);
  assertEquals(carsByBookName(twins, "Noah/Voxy").map((car) => car.model), ["Noah", "Voxy"]);
  assertEquals(carsByBookName(twins, "Esquire / Noah / Voxy").map((car) => car.model), ["Esquire", "Noah", "Voxy"]);
  // The Probox / Succeed rule: their own books are separate cars, a book for both reaches both.
  const proboxSucceed = [
    { make: "Toyota", model: "Probox" },
    { make: "Toyota", model: "Succeed" },
  ];
  assertEquals(carsByBookName(proboxSucceed, "Probox").map((car) => car.model), ["Probox"]);
  assertEquals(carsByBookName(proboxSucceed, "Probox / Succeed").map((car) => car.model), ["Probox", "Succeed"]);
  // Body words a title prints are still left out by the one-name rule ("Probox Van & Wagon" is the Probox car).
  assertEquals(carsByBookName([{ make: "Toyota", model: "Probox" }], "Probox Van & Wagon").map((car) => car.model), ["Probox"]);
  // R8-05d: a powertrain badge is the hybrid car of that model, not another model ("Fit e:HEV" is the Fit).
  for (const title of ["Fit e:HEV", "Fit e-HEV", "Fit Hybrid", "Fit ハイブリッド"]) {
    assertEquals(carsByBookName([{ make: "Honda", model: "Fit" }], title).map((car) => car.model), ["Fit"]);
  }
  // The exact name still wins when the catalogue keeps the hybrid as its own model.
  assertEquals(
    carsByBookName([{ make: "Toyota", model: "Corolla" }, { make: "Toyota", model: "Corolla Hybrid" }], "Corolla Hybrid").map((car) => car.model),
    ["Corolla Hybrid"],
  );
});

Deno.test("a run of pages comes back as every page in it, and the page headers reach the prompt", () => {
  const answer = parseIdentifyAnswer(
    { doc_type: "owners_manual", page_offset: 4, pages: [{ pdf_page: 3 }, { from: 524, to: 530, reason: "Specifications" }, { from: 600, to: 610 }] },
    568,
  );
  assertEquals(answer.pages.map((p) => p.pdf_page), [3, 524, 525, 526, 527, 528, 529, 530]);
  assertEquals(answer.pages[1].printed_page, 520);

  const prompt = buildIdentifyPrompt({
    fileName: "roomy.pdf",
    pageCount: 568,
    pages: [{ pdf_page: 1, text: "トヨタ ルーミー 取扱書" }],
    pageHeads: [{ pdf_page: 524, text: "520 8-1. 仕様一覧 メンテナンスデータ" }],
  });
  assertEquals(prompt.includes("524: 520 8-1. 仕様一覧"), true);
});

Deno.test("a document that fits two families belongs to both, unless its chassis codes name one", () => {
  const families: CatalogueFamily[] = [
    { platform_id: "m900", name: "Toyota Roomy", make: "Toyota", model: "Roomy", years: [{ from: 2016, to: null }], label: "Roomy / Tank / Thor / Justy · 2WD (M900)" },
    { platform_id: "m910", name: "Toyota Roomy", make: "Toyota", model: "Roomy", years: [{ from: 2016, to: null }], label: "Roomy / Tank / Thor / Justy · 4WD (M910)" },
    { platform_id: "fit", name: "Honda Fit", make: "Honda", model: "Fit", years: [], label: "Fit · GK3" },
  ];
  // No codes, or codes for both: the manual goes to both families, nobody picks.
  assertEquals(matchCatalogueFamily(families, "Toyota", "Roomy").families.map((f) => f.platform_id), ["m900", "m910"]);
  assertEquals(matchCatalogueFamily(families, "Toyota", "Roomy").family, null);
  assertEquals(
    matchCatalogueFamily(families, "Toyota", "Roomy", ["M900A", "M910A"]).families.map((f) => f.platform_id),
    ["m900", "m910"],
  );
  // The book prints only the 4WD code: only the 4WD family.
  assertEquals(matchCatalogueFamily(families, "Toyota", "Roomy", ["DBA-M910A"]).families.map((f) => f.platform_id), ["m910"]);
  // A code no family carries is a car that is not in the catalogue: nothing is matched.
  assertEquals(matchCatalogueFamily(families, "Toyota", "Roomy", ["XYZ123"]).families, []);
  // Not in the catalogue: nothing, never a guess.
  assertEquals(matchCatalogueFamily(families, "Suzuki", "Swift").families, []);
});

Deno.test("the reader's chassis codes are kept, and the prompt asks for them", () => {
  assertEquals(parseIdentifyAnswer({ model_codes: ["M900A", "M910A", "M900A", "none"] }).model_codes, ["M900A", "M910A"]);
  assertEquals(parseIdentifyAnswer({ model_codes: "M900A, M910A" }).model_codes, ["M900A", "M910A"]);
  assertEquals(parseIdentifyAnswer({}).model_codes, []);
  const prompt = buildIdentifyPrompt({ fileName: "roomy.pdf", pageCount: 10, pages: [{ pdf_page: 1, text: "x" }] });
  assertEquals(prompt.includes('"model_codes"'), true);
});

// ---------------------------------------------------------------------------
// What the model is asked, and what it is given
// ---------------------------------------------------------------------------

function fakeFetch(handler: (body: Record<string, unknown>) => Response) {
  const calls: Array<{ url: string; body: Record<string, unknown>; headers: Headers }> = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    calls.push({ url: String(input), body, headers: new Headers(init?.headers ?? {}) });
    return handler(body);
  }) as typeof fetch;
  return { fetchImpl, calls };
}

Deno.test("a typed document is sent as text, in JSON mode, and its tokens are logged", async () => {
  const logged: ProviderCallEntry[] = [];
  const { fetchImpl, calls } = fakeFetch(() =>
    new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify(SHEET_ANSWER) } }],
        usage: { prompt_tokens: 1500, completion_tokens: 180 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )
  );

  const reader = callDeepSeekIdentify("sk-test", {
    fetchImpl,
    guards: () => Promise.resolve(),
    log: (entry) => {
      logged.push(entry);
      return Promise.resolve();
    },
  });

  const raw = await reader({
    fileName: "maintenancelist_2106_roomy_passenger.pdf",
    pageCount: 5,
    pages: [{ pdf_page: 1, text: SHEET_FIRST_TEXT }],
  });

  assertEquals(parseIdentifyAnswer(raw, 5).model, "Roomy");
  assertEquals(calls.length, 1);
  assertEquals(calls[0].url, `${DEEPSEEK_API_BASE}/chat/completions`);
  assertEquals(calls[0].headers.get("authorization"), "Bearer sk-test");
  assertEquals(calls[0].body.model, DEEPSEEK_VISION_MODEL);
  assertEquals(calls[0].body.response_format, { type: "json_object" });
  assertEquals(calls[0].body.temperature, 0);
  assertEquals(calls[0].body.thinking, { type: "disabled" });
  if (typeof calls[0].body.messages !== "object") throw new Error("messages must be sent");

  assertEquals(logged.length, 1);
  assertEquals(logged[0].provider, "deepseek");
  assertEquals(logged[0].route, IDENTIFY_ROUTE);
  assertEquals(logged[0].inputTokens, 1500);
  assertEquals(logged[0].outputTokens, 180);
});

Deno.test("a scanned document is sent as its page pictures, and no page text", async () => {
  const { fetchImpl, calls } = fakeFetch(() =>
    new Response(
      JSON.stringify({ choices: [{ message: { content: JSON.stringify(OWNERS_ANSWER) } }] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )
  );

  await callDeepSeekIdentify("sk-test", { fetchImpl, guards: () => Promise.resolve() })({
    fileName: "roomy-2021.pdf",
    pageCount: 568,
    pages: [],
    pageImages: ["AAAA", "BBBB"],
    imagesMimeType: "image/jpeg",
  });

  const content = (calls[0].body.messages as Array<{ content: unknown }>)[0].content;
  if (!Array.isArray(content)) throw new Error("an image request must carry an array of parts");
  assertEquals(content.length, 3); // the prompt and two pictures
  const images = content.filter((part) => (part as { type?: string }).type === "image_url");
  assertEquals(images.length, 2);
  const url = (images[0] as { image_url: { url: string } }).image_url.url;
  if (!url.startsWith("data:image/jpeg;base64,AAAA")) throw new Error(`the picture must be inline: ${url.slice(0, 40)}`);
});

Deno.test("no key: the reader refuses instead of sending a request", async () => {
  const { fetchImpl, calls } = fakeFetch(() => new Response("{}", { status: 200 }));
  await assertRejects(() =>
    callDeepSeekIdentify("", { fetchImpl, guards: () => Promise.resolve() })({
      fileName: "x.pdf",
      pageCount: 5,
      pages: [{ pdf_page: 1, text: "hello" }],
    })
  );
  assertEquals(calls.length, 0);
});

// ---------------------------------------------------------------------------
// The small normalisers
// ---------------------------------------------------------------------------

Deno.test("a date, a market and a document type are read the way people write them", () => {
  assertEquals(toDate("2021-06-01"), "2021-06-01");
  assertEquals(toDate("2021/6/1"), "2021-06-01");
  assertEquals(toDate("2021年6月1日"), "2021-06-01");
  assertEquals(toDate("1 June 2021"), "2021-06-01");
  assertEquals(toDate("June 2021"), null);
  assertEquals(toDate("2021-13-01"), null);
  assertEquals(toDate(""), null);

  assertEquals(toMarket("Japan"), "JP");
  assertEquals(toMarket("JP"), "JP");
  assertEquals(toMarket("Jamaica"), "JM");
  assertEquals(toMarket("export"), "GEN");
  assertEquals(toMarket("Europe"), "EU");
  assertEquals(toMarket("GCC"), "GCC");
  assertEquals(toMarket("United States"), "US");
  assertEquals(toMarket("OTHER"), null);
  assertEquals(toMarket(""), null);

  assertEquals(toDocType("owner's manual"), "owners_manual");
  assertEquals(toDocType("Owners Manual"), "owners_manual");
  assertEquals(toDocType("maintenance sheet"), "schedule");
  assertEquals(toDocType("点検整備方式"), "schedule");
  assertEquals(toDocType("invoice"), null);
  // BU-ENG-23: a navigation / multimedia book has its own type, and Toyota's own English title for it contains
  // "Owner's Manual", so the navigation words must be read before the owner's-manual ones.
  assertEquals(toDocType("navigation manual"), "navigation");
  assertEquals(toDocType("Navigation System Owner's Manual"), "navigation");
  assertEquals(toDocType("ナビゲーションシステム取扱書"), "navigation");
  assertEquals(toDocType("multimedia book"), "navigation");
  assertEquals(toDocType("マルチメディア取扱書"), "navigation");
  assertEquals(toDocType("maintenance list"), "schedule");
  // Owner, 4 Dec: a file that is not a car manual at all has its own type, in the same words the browser's reader uses.
  assertEquals(toDocType("not_a_manual"), "not_a_manual");
  assertEquals(toDocType("not a car manual"), "not_a_manual");
  assertEquals(toDocType("sales brochure"), "not_a_manual");
  assertEquals(toDocType("カタログ"), "not_a_manual");
  assertEquals(toDocType("accessories catalogue"), "not_a_manual");
  assertEquals(toDocType("純正アクセサリー"), "not_a_manual");
  assertEquals(toDocType("warranty booklet"), "not_a_manual");
  // The owner's own word still wins for a real book: it must never be refused for a warranty mention in its answer.
  assertEquals(toDocType("owner's manual (warranty information at the back)"), "owners_manual");
});

Deno.test("an unknown document type is never a maintenance note: it is a question for the owner (owner, 4 Dec)", () => {
  // It used to answer "schedule" for every answer it could not read: any other PDF became a schedule and was read.
  assertEquals(parseIdentifyAnswer({}, 10).doc_type, null);
  assertEquals(parseIdentifyAnswer({ doc_type: "invoice" }, 10).doc_type, null);
  assertEquals(parseIdentifyAnswer({ doc_type: "not_a_manual" }, 10).doc_type, "not_a_manual");
  // The rest of the form is filled exactly as it always was.
  const answer = parseIdentifyAnswer({}, 10);
  assertEquals(answer.title, "Car document");
  assertEquals(answer.page_offset, 0);
  assertEquals(answer.pages, []);
  assertEquals(answer.fields.make.sure, false);
  // A nonsense offset is not carried into the form.
  assertEquals(parseIdentifyAnswer({ page_offset: 999 }, 10).page_offset, 0);
});

Deno.test("the book's own facts say what it is: the upload never trusts the body over the book (owner, 4 Dec)", () => {
  const fact = (value: unknown) => ({ value, pdf_page: null, rule: "test", sure: true });
  const facts = (extra: Record<string, unknown>) => ({
    navigation: fact(false),
    not_a_manual: fact(null),
    ...extra,
  });
  // A real book, an older client, and facts that carry neither fact: nothing to refuse.
  assertEquals(bookKindFromBookFacts(null), null);
  assertEquals(bookKindFromBookFacts(facts({})), null);
  // The navigation fact keeps BU-ENG-23's own answer.
  assertEquals(bookKindFromBookFacts(facts({ navigation: fact(true) }))?.kind, "navigation");
  // A file that is not a car manual, with the book's own plain reason.
  const refused = bookKindFromBookFacts(facts({ not_a_manual: fact({ kind: "brochure", reason: "a sales brochure" }) }));
  assertEquals(refused?.kind, "not_a_manual");
  assertEquals(refused?.reason, "a sales brochure");
  // The reason is optional: the route then says the generic line.
  assertEquals(bookKindFromBookFacts(facts({ not_a_manual: fact({ kind: "no_text" }) }))?.reason, null);
});


Deno.test("the page offset is counted from the numbers printed in the book, not taken from the reader's guess", () => {
  // The Roomy owner's manual: PDF 400 starts "396 6-1. …", PDF 523 ends its line with the chapter number.
  const heads = Array.from({ length: 120 }, (_, i) => ({ pdf_page: 400 + i, text: `${396 + i} 6-1. お手入れのしかた` }));
  heads.push({ pdf_page: 3, text: "ご愛車に関するメモ 記入される記号" });
  assertEquals(offsetFromPageHeads(heads), 4);

  // The reader said 2 on one run: Roam keeps the counted 4 and redoes the printed numbers.
  const answer = parseIdentifyAnswer({ doc_type: "owners_manual", page_offset: 2, pages: [{ from: 524, to: 525 }] }, 568);
  const fixed = withCountedOffset(answer, heads);
  assertEquals(fixed.page_offset, 4);
  assertEquals(fixed.pages.map((p) => p.printed_page), [520, 521]);

  // A sheet with no printed numbers: the reader's answer stands.
  assertEquals(offsetFromPageHeads([{ pdf_page: 1, text: "メンテナンスリスト" }]), null);
});

Deno.test("identify: model year and country come from the manual", () => {
  const answer = parseIdentifyAnswer({ make: "Toyota", model: "Roomy", model_year: "2019年", country: "Japan" }, 484);
  assertEquals(answer.model_year, 2019);
  assertEquals(answer.country, "Japan");
  assertEquals(answer.market, "JP");
  const other = parseIdentifyAnswer({ make: "Toyota", model: "Corolla", country: "Australia", printed_date: "2020-03-01" }, 400);
  assertEquals(other.model_year, 2020);
  assertEquals(other.market, "AU");
  // A country Roam has no market for is left blank (the form asks), never a catch-all.
  assertEquals(parseIdentifyAnswer({ make: "Toyota", model: "Corolla", country: "Canada" }, 400).market, null);
  assertEquals(parseIdentifyAnswer({ model_year: "about 1820" }, 10).model_year, null);
});

// The real catalogue's Corolla families (28 Nov 2026): one model name over many generations, and look-alikes.
const COROLLAS: CatalogueFamily[] = [
  { platform_id: "zze122", name: "Toyota Corolla", make: "Toyota", model: "Corolla", label: "Toyota · ZZE122", years: [{ from: 2000, to: 2006 }] },
  { platform_id: "zre142", name: "Toyota Corolla", make: "Toyota", model: "Corolla", label: "Toyota · ZRE142", years: [{ from: 2006, to: 2013 }] },
  { platform_id: "zre172", name: "Toyota Corolla", make: "Toyota", model: "Corolla", label: "Toyota · ZRE172", years: [{ from: 2013, to: 2019 }] },
  { platform_id: "zre210", name: "Toyota Corolla", make: "Toyota", model: "Corolla", label: "Toyota · ZRE210", years: [{ from: 2019, to: null }] },
  { platform_id: "zre212", name: "Toyota Corolla", make: "Toyota", model: "Corolla", label: "Toyota · ZRE212", years: [{ from: 2019, to: null }] },
  { platform_id: "axio", name: "Toyota Corolla Axio", make: "Toyota", model: "Corolla Axio", label: "NZE164 — Toyota Corolla Axio", years: [{ from: 2012, to: null }] },
  { platform_id: "fielder", name: "Toyota Corolla Fielder", make: "Toyota", model: "Corolla Fielder", label: "NZE164G — Toyota Corolla Fielder", years: [{ from: 2012, to: null }] },
];
const ids = (m: { families: CatalogueFamily[] }) => m.families.map((f) => f.platform_id);

Deno.test("a manual is never put on the wrong car: the model is word for word", () => {
  // A Corolla Axio manual is the Axio only, never the Corolla sedan or the Fielder.
  assertEquals(ids(matchCatalogueFamily(COROLLAS, "Toyota", "Corolla Axio", [], 2015)), ["axio"]);
  // A Corolla Touring is not in the catalogue: never the nearest Corolla.
  assertEquals(matchCatalogueFamily(COROLLAS, "Toyota", "Corolla Touring", [], 2020).problem, "not_in_catalogue");
  // No make: nothing is guessed.
  assertEquals(matchCatalogueFamily(COROLLAS, null, "Corolla", [], 2020).families, []);
});

Deno.test("a manual is never put on the wrong car: the model year picks the generation", () => {
  // A 2020 Corolla manual is the 2019-on Corollas only, never the 2000 or 2013 ones.
  assertEquals(ids(matchCatalogueFamily(COROLLAS, "Toyota", "Corolla", [], 2020)), ["zre210", "zre212"]);
  assertEquals(ids(matchCatalogueFamily(COROLLAS, "Toyota", "Corolla", [], 2004)), ["zze122"]);
  // A year no Corolla in the catalogue covers: not in the catalogue.
  assertEquals(matchCatalogueFamily(COROLLAS, "Toyota", "Corolla", [], 1995).problem, "not_in_catalogue");
  // No year and no code: several generations, Roam can't tell which, nothing is matched.
  const unsure = matchCatalogueFamily(COROLLAS, "Toyota", "Corolla");
  assertEquals(unsure.families, []);
  assertEquals(unsure.problem, "several_generations");
});

Deno.test("a manual is never put on the wrong car: the chassis code picks the family", () => {
  assertEquals(ids(matchCatalogueFamily(COROLLAS, "Toyota", "Corolla", ["DBA-ZRE212"])), ["zre212"]);
  // M900A is M900; ZRE21 is not ZRE210 or ZRE212 (a different digit is a different car).
  assertEquals(matchCatalogueFamily(COROLLAS, "Toyota", "Corolla", ["ZRE21"]).families, []);
});

// ---------------------------------------------------------------------------
// BU-ENG-06: the owner's 2010 Probox Van & Wagon book
// ---------------------------------------------------------------------------

/**
 * The real 型式 table of the owner's book, read with pdf.js and the repo's CJK cmaps from
 * C:/Users/deeki/Documents/My vechile/Owner Manual/probox/probox_201006.pdf, PDF page 333 (printed 331), copied
 * exactly as the text layer gives it: full-width letters, the engine table and the six model codes.
 */
const PROBOX_2010_SPEC_PAGE =
  "1ＮＺ－ＦＥ （1.5Ｌガソリン） 331 メンテナンスデータ メ ン テ ナ ン ス エンジン 名称 プロボックス ワ ゴ ン バ ン 型式 " +
  "ＮＣＰ58Ｇ ＮＣＰ59Ｇ ＮＣＰ50Ｖ ＦＦ （前輪駆動） ＦＦ （前輪駆動） 4ＷＤ （4輪駆動） 4ＷＤ （4輪駆動） Ｆ Ｆ ＤＸ ＧＬ " +
  "1ＮＺ－ＦＥ （1.5Ｌガソリン） 2ＮＺ－ＦＥ （1.3Ｌガソリン） 駆動方式 グレード ＮＣＰ55Ｖ ＤＸ ＧＬ ＮＣＰ51Ｖ ＮＣＰ52Ｖ ＤＸ ＧＬ " +
  "1ＮＺ－ＦＥ （1.5Ｌガソリン） 1ＮＺ－ＦＮＥ （1.5Ｌ ＣＮＧ） ■車両仕様";

/** The model codes the book prints, read the way the reader reads them (full-width letters are letters). */
function printedModelCodes(page: string): string[] {
  return [...new Set(page.normalize("NFKC").match(/\b(?:NCP|NLP)\d{2}[A-Z]\b/g) ?? [])].sort();
}

/** The catalogue rows of the Probox / Succeed families (live, 29 Nov 2026), with each car's own chassis code. */
const PROBOX_FAMILIES: CatalogueFamily[] = [
  {
    platform_id: "ncp50v", name: "Toyota Probox", make: "Toyota", model: "Probox", label: "NCP50V — Toyota Probox",
    years: [{ from: 2002, to: 2014, fromMonth: 7, toMonth: 8 }],
    cars: [{ make: "Toyota", model: "Probox", chassis_code: "NCP50V", years: [{ from: 2002, to: 2014, fromMonth: 7, toMonth: 8 }] }],
  },
  {
    platform_id: "ncp51v", name: "Toyota Probox", make: "Toyota", model: "Probox", label: "NCP51V — Toyota Probox, Toyota Succeed",
    years: [{ from: 2002, to: 2014, fromMonth: 7, toMonth: 8 }],
    cars: [
      { make: "Toyota", model: "Probox", chassis_code: "NCP51V", years: [{ from: 2002, to: 2014, fromMonth: 7, toMonth: 8 }] },
      { make: "Toyota", model: "Succeed", chassis_code: "NCP51V", years: [{ from: 2002, to: 2014, fromMonth: null, toMonth: null }] },
    ],
  },
  {
    platform_id: "ncp55v", name: "Toyota Probox", make: "Toyota", model: "Probox", label: "NCP55V — Toyota Probox",
    years: [{ from: 2002, to: 2014, fromMonth: 7, toMonth: 8 }],
    cars: [{ make: "Toyota", model: "Probox", chassis_code: "NCP55V", years: [{ from: 2002, to: 2014, fromMonth: 7, toMonth: 8 }] }],
  },
  {
    platform_id: "nlp51v", name: "Toyota Probox", make: "Toyota", model: "Probox", label: "NLP51V — Toyota Probox",
    years: [{ from: 2002, to: 2007, fromMonth: 7, toMonth: 8 }],
    cars: [{ make: "Toyota", model: "Probox", chassis_code: "NLP51V", years: [{ from: 2002, to: 2007, fromMonth: 7, toMonth: 8 }] }],
  },
  {
    platform_id: "ncp58g", name: "Toyota Succeed", make: "Toyota", model: "Succeed", label: "NCP58G — Toyota Succeed",
    years: [{ from: 2002, to: 2014 }],
    cars: [{ make: "Toyota", model: "Succeed", chassis_code: "NCP58G", years: [{ from: 2002, to: 2014 }] }],
  },
];

Deno.test("BU-ENG-06: the Probox Van & Wagon book lands on its Probox families (real 型式 page)", () => {
  const codes = printedModelCodes(PROBOX_2010_SPEC_PAGE);
  // The book prints six codes; NCP52V (the CNG van) and NCP59G (the 4WD wagon) are not in the catalogue.
  assertEquals(codes, ["NCP50V", "NCP51V", "NCP52V", "NCP55V", "NCP58G", "NCP59G"]);

  const match = matchCatalogueFamily(PROBOX_FAMILIES, "Toyota", "Probox Van & Wagon", codes, 2010);
  // The catalogue's model is "Probox": the book's body words never stop the match, and the Wagon codes settle the
  // Succeed family (the catalogue keeps the Probox wagon there). NLP51V (diesel, to 2007) is not this 2010 book.
  assertEquals(ids(match), ["ncp50v", "ncp51v", "ncp55v", "ncp58g"]);
  assertEquals(match.problem, null);
  assertEquals(match.family, null); // four families: the file is saved once for each

  // With the first edition the book prints (June 2010), the run starts at the book, not at 2002. The Succeed row
  // has no months, so it must not stretch the end past the vans' 2014-08 (BU-ENG-13: it used to end "2014").
  const dated = matchCatalogueFamily(PROBOX_FAMILIES, "Toyota", "Probox Van & Wagon", codes, 2010, { year: 2010, month: 6 });
  assertEquals(ids(dated), ["ncp50v", "ncp51v", "ncp55v", "ncp58g"]);
  assertEquals(dated.run, { from_year: 2010, from_month: 6, to_year: 2014, to_month: 8 });
});

/** A book's family with the given version spans, for the BU-ENG-13 run-month cases. */
function probeFamily(
  spans: Array<{ from: number | null; to: number | null; fromMonth?: number | null; toMonth?: number | null }>,
): CatalogueFamily[] {
  return [{
    platform_id: "probe",
    name: "Toyota Probox",
    make: "Toyota",
    model: "Probox",
    label: "Probox",
    years: spans,
    cars: [{ make: "Toyota", model: "Probox", chassis_code: "NCP50V", years: spans }],
  }];
}

Deno.test("BU-ENG-13: a version with no months never stretches the run past one that has them", () => {
  // The live shape (BU-ENG-12): the three 1st-gen Probox vans end 2014-08; the Succeed NCP58G row is 2002 → 2014
  // with no months. The 2010 book's run was saved as "2014" (December), so it reached the 2nd-gen Probox (2014-09).
  const dated = matchCatalogueFamily(PROBOX_FAMILIES, "Toyota", "Probox Van & Wagon", printedModelCodes(PROBOX_2010_SPEC_PAGE), 2010, { year: 2010, month: 6 });
  assertEquals(dated.run, { from_year: 2010, from_month: 6, to_year: 2014, to_month: 8 });

  // No version ending in 2014 gives a month: the run keeps no end month, as today (the gate reads December).
  assertEquals(matchCatalogueFamily(probeFamily([{ from: 2002, to: 2014 }]), "Toyota", "Probox", [], 2010).run, {
    from_year: 2002, from_month: null, to_year: 2014, to_month: null,
  });

  // A version still in production keeps the run open, whatever its sister versions say.
  assertEquals(
    matchCatalogueFamily(probeFamily([{ from: 2002, to: 2014, fromMonth: 7, toMonth: 8 }, { from: 2002, to: null }]), "Toyota", "Probox", [], 2010).run,
    { from_year: 2002, from_month: 7, to_year: null, to_month: null },
  );

  // A month given by a version ending in an earlier year does not end the run at that year: the rule is the last
  // year's own months. The 2014 row has none, so the end month stays unknown (null), exactly as before.
  assertEquals(
    matchCatalogueFamily(probeFamily([{ from: 2002, to: 2014 }, { from: 2002, to: 2007, fromMonth: 7, toMonth: 8 }]), "Toyota", "Probox", [], 2005).run,
    { from_year: 2002, from_month: 7, to_year: 2014, to_month: null },
  );
});

Deno.test("BU-ENG-13: the same rule for the start, never later than the book's own first edition", () => {
  const mixed = [{ from: 2002, to: 2014 }, { from: 2002, to: 2014, fromMonth: 7, toMonth: 8 }];
  // One version starts in July 2002 and one gives no month: the run starts in July, not January (and ends in Aug).
  assertEquals(matchCatalogueFamily(probeFamily(mixed), "Toyota", "Probox", [], 2010).run, {
    from_year: 2002, from_month: 7, to_year: 2014, to_month: 8,
  });
  // A book printed in May 2002 (inside the printed-early allowance) proves the cars from May: its own date stands,
  // the row with no month is not evidence to start the run later.
  assertEquals(matchCatalogueFamily(probeFamily(mixed), "Toyota", "Probox", [], null, { year: 2002, month: 5 }).run, {
    from_year: 2002, from_month: 5, to_year: 2014, to_month: 8,
  });
  // A book printed after its first car still starts from the printing, as today.
  assertEquals(matchCatalogueFamily(probeFamily(mixed), "Toyota", "Probox", [], null, { year: 2005, month: 4 }).run, {
    from_year: 2005, from_month: 4, to_year: 2014, to_month: 8,
  });
});

Deno.test("BU-ENG-06: the exact name wins; body words are dropped only when no car has the exact name", () => {
  // The live catalogue keeps Suzuki "Every" (the van) and "Every Wagon" as separate cars.
  const every: CatalogueFamily[] = [
    { platform_id: "da17v", name: "Suzuki Every", make: "Suzuki", model: "Every", label: "DA17V — Suzuki Every", years: [{ from: 2015, to: null }],
      cars: [{ make: "Suzuki", model: "Every", chassis_code: "DA17V", years: [{ from: 2015, to: null }] }] },
    { platform_id: "da17w", name: "Suzuki Every Wagon", make: "Suzuki", model: "Every Wagon", label: "DA17W — Suzuki Every Wagon", years: [{ from: 2015, to: null }],
      cars: [{ make: "Suzuki", model: "Every Wagon", chassis_code: "DA17W", years: [{ from: 2015, to: null }] }] },
  ];
  assertEquals(ids(matchCatalogueFamily(every, "Suzuki", "Every Wagon", [], 2018)), ["da17w"]);
  assertEquals(ids(matchCatalogueFamily(every, "Suzuki", "Every", [], 2018)), ["da17v"]);
  // No exact name in the catalogue ("Every Van" is not a car there): the body word is dropped and the van matches.
  assertEquals(ids(matchCatalogueFamily(every, "Suzuki", "Every Van", [], 2018)), ["da17v"]);
});

// ---------------------------------------------------------------------------
// BU-ENG-16 (code review, 29 Nov): a model name made only of body words (live: Aixam "Coupe", "Crossover")
// ---------------------------------------------------------------------------

/** Two live catalogue families whose whole model name is a body word: there is no body-word-free core to compare. */
const AIXAM: CatalogueFamily[] = [
  { platform_id: "aixam-coupe", name: "Aixam Coupe", make: "Aixam", model: "Coupe", label: "Aixam · Coupe", years: [{ from: 2005, to: null }],
    cars: [{ make: "Aixam", model: "Coupe", chassis_code: null, years: [{ from: 2005, to: null }] }] },
  { platform_id: "aixam-crossover", name: "Aixam Crossover", make: "Aixam", model: "Crossover", label: "Aixam · Crossover", years: [{ from: 2012, to: null }],
    cars: [{ make: "Aixam", model: "Crossover", chassis_code: null, years: [{ from: 2012, to: null }] }] },
];

Deno.test("BU-ENG-16: a model that is only a body word still matches — Coupe is never the Crossover", () => {
  // Both names are body words, so dropping body words leaves nothing: the exact name is what has to count.
  assertEquals(ids(matchCatalogueFamily(AIXAM, "Aixam", "Coupe", [], 2010)), ["aixam-coupe"]);
  assertEquals(ids(matchCatalogueFamily(AIXAM, "Aixam", "Crossover", [], 2015)), ["aixam-crossover"]);
  assertEquals(matchCatalogueFamily(AIXAM, "Aixam", "Coupe", [], 2010).problem, null);
  // The exact name is not a free pass: a year outside the catalogue's run is still refused.
  assertEquals(matchCatalogueFamily(AIXAM, "Aixam", "Coupe", [], 1998).problem, "not_in_catalogue");
  // A book Roam cannot place still offers the family whose name it printed first, not the other body word.
  const close = matchCatalogueFamily(AIXAM, "Aixam", "Coupe", [], 1998).close.map((f) => f.platform_id);
  assertEquals(close, ["aixam-coupe"]);
  // The upload's own car lookup agrees: "Coupe" is the Coupe, never the Crossover.
  assertEquals(carByModelName(AIXAM.flatMap((f) => f.cars ?? []), "Coupe")?.model, "Coupe");
  assertEquals(carByModelName(AIXAM.flatMap((f) => f.cars ?? []), "Crossover")?.model, "Crossover");
  // No name at all is still "not in catalogue".
  assertEquals(matchCatalogueFamily(AIXAM, "Aixam", "", [], 2010).problem, "not_in_catalogue");
});

Deno.test("BU-ENG-06: body words never stop a match, but a model word is never dropped", () => {
  // "Van", "Wagon", "Van & Wagon", "Hatchback", "Sedan" are the shape of the car, not another model.
  for (const model of ["Probox Wagon", "Probox Van", "Probox Van & Wagon", "Probox Hatchback", "Probox Sedan"]) {
    assertEquals(ids(matchCatalogueFamily(PROBOX_FAMILIES, "Toyota", model, [], 2010)).slice(0, 3), ["ncp50v", "ncp51v", "ncp55v"], model);
  }
  // "Axio" is a model, not a body: a Corolla Axio book is the Axio only — the body word is what was dropped.
  assertEquals(ids(matchCatalogueFamily(COROLLAS, "Toyota", "Corolla Axio Hatchback", [], 2015)), ["axio"]);
  assertEquals(ids(matchCatalogueFamily(COROLLAS, "Toyota", "Corolla Sedan", [], 2020)), ["zre210", "zre212"]);
  // A near name is still not a match: the Corolla Cross is not the Corolla, and picking one is the owner's call.
  const cross = matchCatalogueFamily(COROLLAS, "Toyota", "Corolla Cross", [], 2020);
  assertEquals(cross.problem, "not_in_catalogue");
  assertEquals(cross.families, []);
  assertEquals(cross.close.map((f) => f.platform_id), ["zre142", "zre172", "zre210", "zre212", "zze122"]);
});

Deno.test("BU-ENG-06: a printed code adds the family the catalogue files it under, never a different maker", () => {
  // A Wagon-only book (no Probox name) is settled by its own code: NCP58G is Succeed in the catalogue.
  assertEquals(ids(matchCatalogueFamily(PROBOX_FAMILIES, "Toyota", "Unknown Wagon", ["NCP58G"], 2010)), ["ncp58g"]);
  // A code is the car's own, whole: a hand-written NCP58 is not NCP58G, and another maker's family is never added.
  assertEquals(matchCatalogueFamily(PROBOX_FAMILIES, "Toyota", "Unknown Wagon", ["NCP58"], 2010).families, []);
  assertEquals(matchCatalogueFamily(PROBOX_FAMILIES, "Daihatsu", "Unknown Wagon", ["NCP58G"], 2010).families, []);
  // A code that only one generation covers still does not make two generations one.
  assertEquals(matchCatalogueFamily(COROLLAS, "Toyota", "Corolla", ["DBA-ZRE212"]).families.map((f) => f.platform_id), ["zre212"]);
});

Deno.test("the Roomy manual goes on both Roomy families, 2WD and 4WD, and only those", () => {
  const roomy: CatalogueFamily[] = [
    {
      platform_id: "m900", name: "Toyota Roomy", make: "Toyota", model: "Roomy", label: "Roomy / Tank / Thor / Justy · 2WD (M900)",
      years: [{ from: 2016, to: null }, { from: 2016, to: 2020 }],
      cars: [{ make: "Toyota", model: "Roomy", years: [{ from: 2016, to: null }] }, { make: "Toyota", model: "Tank", years: [{ from: 2016, to: 2020 }] }],
    },
    {
      platform_id: "m910", name: "Toyota Roomy", make: "Toyota", model: "Roomy", label: "Roomy / Tank / Thor / Justy · 4WD (M910)",
      years: [{ from: 2016, to: null }, { from: 2016, to: 2022 }],
      cars: [{ make: "Toyota", model: "Roomy", years: [{ from: 2016, to: null }] }, { make: "Toyota", model: "Tank", years: [{ from: 2016, to: 2022 }] }],
    },
    ...COROLLAS,
  ];
  assertEquals(ids(matchCatalogueFamily(roomy, "Toyota", "Roomy", ["M900A", "M910A"], 2019)), ["m900", "m910"]);
  assertEquals(ids(matchCatalogueFamily(roomy, "Toyota", "Roomy", [], 2019)), ["m900", "m910"]);
  assertEquals(ids(matchCatalogueFamily(roomy, "Toyota", "Roomy", ["5BA-M900A"], 2019)), ["m900"]);
  // A Tank manual from 2021: the Tank ended in 2020 in the 2WD family, so only the 4WD family still has it.
  assertEquals(ids(matchCatalogueFamily(roomy, "Toyota", "Tank", [], 2021)), ["m910"]);
});

Deno.test("a typed book whose back cover is a picture: the text and the pictures both reach the reader", () => {
  const prompt = buildIdentifyPrompt({
    fileName: "2019 Toyota Roomy.pdf",
    pageCount: 484,
    pages: [{ pdf_page: 13, text: "はじめに ルーミー 取扱書" }],
    hasImages: true,
    imagePages: [1, 484, 483, 482],
  });
  assertEquals(prompt.includes("--- PDF PAGE 13 ---"), true);
  assertEquals(prompt.includes("PDF pages 1, 484, 483, 482, in that order"), true);
  assertEquals(prompt.includes("3版"), true);
  assertEquals(parseIdentifyAnswer({ make: "Toyota", model: "Roomy", model_year: 2019 }, 484).model_year, 2019);
});

Deno.test("the Roomy book (first edition Nov 2018) is for cars built Nov 2018 – Aug 2020, never the Sep 2020 Roomy", () => {
  const before = { from: 2016, to: 2020, fromMonth: 11, toMonth: 8 };
  const after = { from: 2020, to: null, fromMonth: 9, toMonth: null };
  const fam = (id: string, code: string): CatalogueFamily => ({
    platform_id: id, name: "Toyota Roomy", make: "Toyota", model: "Roomy", label: `M${code}A — Toyota Roomy`,
    years: [before, after], cars: [{ make: "Toyota", model: "Roomy", years: [before, after] }],
  });
  const families = [fam("m900", "900"), fam("m910", "910")];
  const m = matchCatalogueFamily(families, "Toyota", "Roomy", ["M900A", "M910A"], 2019, { year: 2018, month: 11 });
  assertEquals(ids(m), ["m900", "m910"]);
  assertEquals(m.run, { from_year: 2018, from_month: 11, to_year: 2020, to_month: 8 });
  // A Dec 2020 book: the updated Roomy only, still in production.
  assertEquals(matchCatalogueFamily(families, "Toyota", "Roomy", [], null, { year: 2020, month: 12 }).run, {
    from_year: 2020, from_month: 12, to_year: null, to_month: null,
  });
  // Printed a month before the first car (Oct 2016): the run starts with the car, Nov 2016.
  assertEquals(matchCatalogueFamily(families, "Toyota", "Roomy", [], null, { year: 2016, month: 10 }).run?.from_month, 11);
  // Printed long before any Roomy: not in the catalogue.
  assertEquals(matchCatalogueFamily(families, "Toyota", "Roomy", [], null, { year: 2015, month: 1 }).problem, "not_in_catalogue");
  // The reader's answer carries the first edition.
  assertEquals(parseIdentifyAnswer({ first_edition_date: "2018年11月1日" }, 484).first_edition_date, "2018-11-01");
});

Deno.test("a sister car's years never stretch the run (the 4WD family's Tank runs to 2022; the Roomy ends Aug 2020)", () => {
  const roomy = [{ from: 2016, to: 2020, fromMonth: 11, toMonth: 8 }, { from: 2020, to: null, fromMonth: 9, toMonth: null }];
  const tank = [{ from: 2016, to: 2022, fromMonth: null, toMonth: null }];
  const m910: CatalogueFamily = {
    platform_id: "m910", name: "Toyota Roomy", make: "Toyota", model: "Roomy", label: "M910A — Toyota Roomy",
    years: [...roomy, ...tank],
    cars: [{ make: "Toyota", model: "Roomy", years: roomy }, { make: "Toyota", model: "Tank", years: tank }],
  };
  const m = matchCatalogueFamily([m910], "Toyota", "Roomy", ["M910A"], 2019, { year: 2018, month: 11 });
  assertEquals(m.run, { from_year: 2018, from_month: 11, to_year: 2020, to_month: 8 });
});

Deno.test("identify: the book's engine codes are read, never a fuel standard (review 2.2)", () => {
  const answer = parseIdentifyAnswer({ make: "Toyota", model: "C-HR", engine_codes: ["8NR-FTS", "en228", "2zr-fxe"], engine: "1.2 L turbo" }, 400);
  assertEquals(answer.engine_codes, ["8NR-FTS", "2ZR-FXE"]);
  assertEquals(answer.engine, "1.2 L turbo");
  assertEquals(parseIdentifyAnswer({ make: "Toyota", model: "C-HR" }, 400).engine_codes, []);
});

Deno.test("BU-ENG-07: the upload finds the book's car by the same name rule as the match", () => {
  const cars = [
    { make: "Toyota", model: "Probox" },
    { make: "Toyota", model: "Succeed" },
  ];
  // The 2010 book's title: the name rule finds the catalogue's Probox (and since BU-ENG-34 a name it cannot find is
  // kept as the book prints it instead of refusing the book).
  assertEquals(carByModelName(cars, "Probox Van & Wagon")?.model, "Probox");
  assertEquals(carByModelName(cars, "Probox")?.model, "Probox");
  assertEquals(carByModelName(cars, "Corolla"), undefined);
  const suzuki = [{ make: "Suzuki", model: "Every" }, { make: "Suzuki", model: "Every Wagon" }];
  assertEquals(carByModelName(suzuki, "Every Wagon")?.model, "Every Wagon");
  assertEquals(carByModelName(suzuki, "Every Van")?.model, "Every");
});

Deno.test("BU-ENG-34: a name the book's families lack takes the catalogue's spelling from the whole make", () => {
  // The live catalogue: one car named "Regiusace" (1KD-FTV, the van's KDH201V family) and the same van as "Hiace".
  const toyota = [
    { make: "Toyota", model: "Regiusace" },
    { make: "Toyota", model: "Hiace" },
  ];
  // The 2018 book matched the Hiace family, whose cars are all "Hiace": the spelling still comes from the make.
  assertEquals(carsByBookName(toyota, "Regius Ace")[0]?.model, "Regiusace");
  // A name no car of the make carries finds nothing: the upload then keeps the book's own words, never a refusal.
  assertEquals(carsByBookName(toyota, "Regius Ace Super Custom"), []);
  assertEquals(carsByBookName(toyota, "Corolla"), []);
});

// ---------------------------------------------------------------------------
// BU-ENG-29 — a book whose car is not in the catalogue still proves its build start
// ---------------------------------------------------------------------------

Deno.test("BU-ENG-29: the prompt reads a new Toyota back cover's printing line (Printed in Japan 01-2605)", () => {
  const prompt = buildIdentifyPrompt({
    fileName: "NOAH_OM_JP_M28A81_1_2605.pdf",
    pageCount: 400,
    pages: [{ pdf_page: 362, text: "360 8-1. 仕様一覧 車両仕様 名称 型式 エンジン 駆動方式 ノア MZRA92W M20A-FKS （2.0 L ガソリン） FF（前輪駆動） MZRA97W 4WD（4 輪駆動）" }],
    hasImages: true,
    imagePages: [1, 399, 400],
  });
  // The owner's 400-page Noah book prints no 初版 line anywhere in its text; its back cover (PDF p.400, a picture)
  // prints "Printed in Japan 01-2605 ノア" instead. The prompt must spell that code out or the reader answers null.
  assertEquals(prompt.includes("Printed in Japan 01-2605"), true);
  assertEquals(prompt.includes("2605 = May 2026"), true);
  assertEquals(prompt.includes("01 = first edition"), true);
  assertEquals(prompt.includes("first_edition_date"), true);
});

Deno.test("BU-ENG-29: an unmatched book's run is its own first edition, month included", () => {
  // The Noah's back cover: first edition, May 2026. A month is what a catalogue match would have given it.
  assertEquals(bookOwnRun({ first_edition_date: "2026-05-01", printed_date: null }), {
    from_year: 2026, from_month: 5, to_year: null, to_month: null,
  });
  // No first edition printed: the printing date stands in, with its month.
  assertEquals(bookOwnRun({ first_edition_date: null, printed_date: "2024-07-30" }), {
    from_year: 2024, from_month: 7, to_year: null, to_month: null,
  });
  // A year-only date keeps no month; a book that prints no date at all proves none — never this year.
  assertEquals(bookOwnRun({ first_edition_date: "2022", printed_date: null }), {
    from_year: 2022, from_month: null, to_year: null, to_month: null,
  });
  assertEquals(bookOwnRun({ first_edition_date: null, printed_date: null }), null);
  assertEquals(bookOwnRun({ first_edition_date: "", printed_date: "" }), null);
  // The root cause in one line: with no family matched, the catalogue match carries no run at all.
  const nought = matchCatalogueFamily(
    [{ platform_id: "zrr", name: "Toyota Noah", make: "Toyota", model: "Noah", label: "ZRR80W — Toyota Noah", years: [{ from: 2014, to: 2022 }] }],
    "Toyota",
    "Noah",
    ["MZRA92W"],
    null,
    { year: 2026, month: 5 },
  );
  assertEquals(nought.problem, "not_in_catalogue");
  assertEquals(nought.run, null);
});

// ---------------------------------------------------------------------------
// R5-02 (Step 5a item 5): the one tolerant JSON reader
// ---------------------------------------------------------------------------

Deno.test("R5-02: one JSON object is read as it stands", () => {
  const answer = readJsonAnswer('{"make":"Toyota","model":"Roomy"}') as Record<string, unknown>;
  assertEquals(answer.make, "Toyota");
  // A code fence and a sentence around the object are not part of it.
  const fenced = readJsonAnswer('Here you go:\n```json\n{"make":"Toyota","rows":[1,2]}\n```\n') as Record<string, unknown>;
  assertEquals(fenced.rows, [1, 2]);
});

Deno.test("R5-02: an object with extra text after it is still the answer (the toyoacedump failure)", () => {
  const answer = readJsonAnswer('{"make":"Toyota","model":"Dyna"}\nThat is what the page prints.') as Record<string, unknown>;
  assertEquals(answer.model, "Dyna");
  // A `}` inside a string does not end the object early.
  const braces = readJsonAnswer('{"note":"a } inside a string","make":"Toyota"} trailing') as Record<string, unknown>;
  assertEquals(braces.note, "a } inside a string");
  assertEquals(braces.make, "Toyota");
  // Claude review: a note after the answer that holds "[1]" or "{}" is not a second book.
  const note = readJsonAnswer('{"make":"Toyota","model":"Dyna"}\nSee note [1] and {} below.') as Record<string, unknown>;
  assertEquals(note.model, "Dyna");
});

Deno.test("R5-02: two objects mean more than one book, and the first one is never silently used", () => {
  const two = '{"make":"Toyota","model":"Dyna"}\n{"make":"Toyota","model":"Toyoace"}';
  let caught: unknown = null;
  try {
    readJsonAnswer(two);
  } catch (err) {
    caught = err;
  }
  assertEquals(caught instanceof MoreThanOneBookError, true);
  assertEquals((caught as Error).message, MORE_THAN_ONE_BOOK_MESSAGE);
  assertEquals(
    MORE_THAN_ONE_BOOK_MESSAGE,
    "This file looks like more than one book. Split it and upload each book.",
  );
  // A page is never "another book": live 4 Dec, Gemini sent a page's rows as objects one after another, so for a page
  // they are joined into one list (manual_json_answer.test.ts has the mixed case that is still refused).
  assertEquals(readJsonAnswer(two, { moreThanOneBook: false }), [
    { make: "Toyota", model: "Dyna" },
    { make: "Toyota", model: "Toyoace" },
  ]);
});

Deno.test("R5-02: no complete object is a JSON error, never a made-up answer", () => {
  for (const text of ["", "   ", "I could not read this page.", "{not json}"]) {
    let caught: unknown = null;
    try {
      readJsonAnswer(text);
    } catch (err) {
      caught = err;
    }
    assertEquals(caught instanceof JsonAnswerError, true, `no JSON in ${JSON.stringify(text)}`);
  }
  // A truncated object is not read as a shorter one.
  let truncated: unknown = null;
  try {
    readJsonAnswer('{"make":"Toyota","model":');
  } catch (err) {
    truncated = err;
  }
  assertEquals(truncated instanceof JsonAnswerError, true);
});

// ---------------------------------------------------------------------------
// R8-02 (Step 8, the Honda test): a Fit book prints no model code and no date
// ---------------------------------------------------------------------------

/**
 * The live catalogue's Honda Fit families, read on 4 Dec 2026: one platform family per chassis (GD1, GE6, GP1, GK3,
 * GP5, GP5, GR1, GR3, GS4), each car with its own 排気量 and its own engine type. GE6's end is Aug 2013 — the value the
 * data migration `20261204200249_mm_step8_honda_match` sets, and without which the Aug 2012 GE book finds no car.
 */
const HONDA_FIT = (
  id: string,
  chassis: string,
  engineCc: number,
  engineType: string,
  years: Array<{ from: number; to: number | null; fromMonth?: number | null; toMonth?: number | null }>,
): CatalogueFamily => ({
  platform_id: id,
  name: "Honda Fit",
  make: "Honda",
  model: "Fit",
  label: `${chassis} — Honda Fit`,
  years,
  cars: [{
    make: "Honda",
    model: "Fit",
    chassis_code: chassis,
    engine_displacement_cc: engineCc,
    powertrain: engineType === "Hybrid" ? "hev" : "ice",
    fuel: "petrol",
    years,
  }],
});

const HONDA_FITS: CatalogueFamily[] = [
  HONDA_FIT("gd1", "GD1", 1339, "Petrol", [
    { from: 2001, to: 2004, fromMonth: 6, toMonth: 5 },
    { from: 2004, to: 2007, fromMonth: 6, toMonth: 9 },
  ]),
  HONDA_FIT("ge6", "GE6", 1339, "Petrol", [{ from: 2007, to: 2013, fromMonth: 10, toMonth: 8 }]),
  HONDA_FIT("gp1", "GP1", 1339, "Hybrid", [{ from: 2010, to: 2013, fromMonth: 10, toMonth: 8 }]),
  HONDA_FIT("gk3", "GK3", 1317, "Petrol", [
    { from: 2013, to: 2017, fromMonth: 9, toMonth: 5 },
    { from: 2017, to: 2020, fromMonth: 6, toMonth: 1 },
  ]),
  HONDA_FIT("gk5", "GK5", 1496, "Petrol", [{ from: 2013, to: 2020, fromMonth: 9, toMonth: 1 }]),
  HONDA_FIT("gp5", "GP5", 1496, "Hybrid", [{ from: 2013, to: 2020, fromMonth: 9, toMonth: 1 }]),
  HONDA_FIT("gr1", "GR1", 1317, "Petrol", [{ from: 2020, to: 2022, fromMonth: 2, toMonth: 9 }]),
  HONDA_FIT("gr3", "GR3", 1496, "Hybrid", [{ from: 2020, to: null, fromMonth: 2, toMonth: null }]),
  HONDA_FIT("gs4", "GS4", 1496, "Hybrid", [{ from: 2022, to: null, fromMonth: 10, toMonth: null }]),
];

/** The three clues a Honda book gives: the date its file was made, its 排気量 figures, and its petrol / hybrid proof. */
function hondaClues(made: string, engineCc: number[], powertrain: string) {
  return { fileMade: parseFileMade(made), engineCc, powertrain };
}

Deno.test("R8-02: a Fit book that prints no code and no date is placed by the file's made date and its 排気量", () => {
  const place = (made: string, engineCc: number[], powertrain: string) =>
    matchCatalogueFamily(HONDA_FITS, "Honda", "Fit", [], null, null, hondaClues(made, engineCc, powertrain));

  // 1. T5A 6013/6100/6210/6320, 2014–2018, 1,317 + 1,496 petrol → the 1.3 and the 1.5 petrol cars, GK3 + GK5 (they are
  //    one generation, as the Roomy 2WD / 4WD pair is; the 1.5 HYBRID GP5 is not this book's car).
  for (const made of ["2014-05", "2015-12", "2018-02"]) {
    const match = place(made, [1317, 1496], "ice");
    assertEquals(ids(match), ["gk3", "gk5"], made);
    assertEquals(match.problem, null);
    assertEquals(match.family, null);
    // R8-05h: the run is the cars' own months (GK3 + GK5, Sep 2013 – Jan 2020), never the date the file was made — so
    // the Feb 2020 GR cars are outside it.
    assertEquals(match.run, { from_year: 2013, from_month: 9, to_year: 2020, to_month: 1 }, made);
  }
  // R8-05h: the hybrid GR3 book runs from the GR3's own Feb 2020, still open.
  assertEquals(place("2021-03", [1496], "hev").run, { from_year: 2020, from_month: 2, to_year: null, to_month: null });

  // 2. T5C 6030/6101/6210/6310, 2014–2018, 1,496 hybrid → GP5 only.
  for (const made of ["2014-06", "2015-12", "2018-03"]) {
    const match = place(made, [1496], "hev");
    assertEquals(ids(match), ["gp5"], made);
    assertEquals(match.family?.platform_id, "gp5");
  }

  // 3. TF0 6101/6201/6400, 2009–2012, 1,339 (+1,496) petrol → GE6. The Aug 2012 book (30TF06400) lands here only with
  //    GE6's end at Aug 2013 — the catalogue fix this step also carries.
  assertEquals(ids(place("2009-11", [1339, 1496], "ice")), ["ge6"]);
  assertEquals(ids(place("2012-08", [1339, 1496], "ice")), ["ge6"]);

  // 4. TF2 6102/6300, 2012, 1,339 hybrid → GP1, never the 1,339 petrol GE6.
  assertEquals(ids(place("2012-02", [1339], "hev")), ["gp1"]);

  // 5. TZA 6003/6100, 2021, 1,317 petrol → GR1 (the 1,496 hybrid GR3 is not it).
  assertEquals(ids(place("2021-04", [1317], "ice")), ["gr1"]);

  // 6. TZA 6210/6300, 2024/2026, 1,496 petrol → not in the catalogue: the newer Fit's 1.5 PETROL car is missing, so
  //    Roam adds it from the book (the hybrid GR3 / GS4 are not it).
  for (const made of ["2024-06", "2026-07"]) {
    const match = place(made, [1496], "ice");
    assertEquals(match.problem, "not_in_catalogue", made);
    assertEquals(match.families, []);
  }

  // 7. TZB 6002/6100/6210/6300, 2021–2026, 1,496 hybrid → GR3; GR3 and GS4 from Oct 2022.
  assertEquals(ids(place("2021-03", [1496], "hev")), ["gr3"]);
  assertEquals(ids(place("2021-04", [1496], "hev")), ["gr3"]);
  assertEquals(ids(place("2024-06", [1496], "hev")), ["gr3", "gs4"]);
  assertEquals(ids(place("2026-04", [1496], "hev")), ["gr3", "gs4"]);
});

Deno.test("R8-02: a book that prints a code and a date keeps the answer it always had", () => {
  const before = { from: 2016, to: 2020, fromMonth: 11, toMonth: 8 };
  const after = { from: 2020, to: null, fromMonth: 9, toMonth: null };
  const family = (id: string): CatalogueFamily => ({
    platform_id: id,
    name: "Toyota Roomy",
    make: "Toyota",
    model: "Roomy",
    label: `${id} — Toyota Roomy`,
    years: [before, after],
    cars: [{ make: "Toyota", model: "Roomy", years: [before, after] }],
  });
  const families = [family("m900"), family("m910")];
  const asBefore = matchCatalogueFamily(families, "Toyota", "Roomy", ["M900A", "M910A"], 2019, { year: 2018, month: 11 });
  // The file's own date and the engine clues are never read for a book that prints its codes and its edition.
  const withClues = matchCatalogueFamily(
    families,
    "Toyota",
    "Roomy",
    ["M900A", "M910A"],
    2019,
    { year: 2018, month: 11 },
    { fileMade: { year: 2026, month: 1 }, engineCc: [1496], powertrain: "hev", printedDate: "2026-01-01" },
  );
  assertEquals(withClues, asBefore);
  assertEquals(ids(asBefore), ["m900", "m910"]);
  assertEquals(asBefore.run, { from_year: 2018, from_month: 11, to_year: 2020, to_month: 8 });
});

Deno.test("R8-02: no code, no date and no file date still asks which Fit it is", () => {
  // The engine and the powertrain are not a generation: with no date to pick one, they narrow nothing and the owner is
  // asked, exactly as before (the families nearest the name are offered as picks).
  const match = matchCatalogueFamily(HONDA_FITS, "Honda", "Fit", [], null, null, { engineCc: [1496], powertrain: "hev" });
  assertEquals(match.problem, "several_generations");
  assertEquals(match.family, null);
  assertEquals(match.families, []);
  assertEquals(match.close.map((f) => f.platform_id).includes("gp5"), true);
});

// ---------------------------------------------------------------------------
// R8-05 (Step 8, R8-05a / R8-05b): the engine size on a book's own specifications pages
// ---------------------------------------------------------------------------

/**
 * The car the owner added from a Honda book at 20:25 (`5a7b0680…`): make + model only, so no years and no engine size
 * until the migration gives it the 1,496 cc / Petrol its own book (30TZA6210, the newer 1.5 petrol Fit) prints.
 */
const HONDA_FIT_2024_ADDED: CatalogueFamily = {
  platform_id: "fit-2024",
  name: "Honda Fit",
  make: "Honda",
  model: "Fit",
  label: "— Honda Fit",
  years: [{ from: null, to: null }],
  cars: [{
    make: "Honda",
    model: "Fit",
    chassis_code: null,
    engine_displacement_cc: 1496,
    powertrain: "ice",
    fuel: "petrol",
    years: [{ from: null, to: null }],
  }],
};

Deno.test("R8-05b: a book that prints a size for every matched car's engine asks nothing", () => {
  const gk3 = HONDA_FITS.find((family) => family.platform_id === "gk3")!;
  const gk5 = HONDA_FITS.find((family) => family.platform_id === "gk5")!;
  // The 3-GK book: 仕様：13G prints 1,317 and 仕様：15X / RS print 1,496; GK3 is 1,317 and GK5 is 1,496.
  assertEquals(engineCoversEveryCars([gk3, gk5], [1317, 1496]), true);
  // The order the figures were read in does not matter.
  assertEquals(engineCoversEveryCars([gk3, gk5], [1496, 1317]), true);
  // One matched car is never a "Choose one" question.
  assertEquals(engineCoversEveryCars([gk5], [1496]), false);
  // A size the book does not print leaves that car uncovered.
  assertEquals(engineCoversEveryCars([gk3, gk5], [1317]), false);
  // A car the catalogue gives no size is never counted as covered (fail closed).
  const noSize = { ...gk5, cars: [{ ...(gk5.cars ?? [])[0], engine_displacement_cc: null }] };
  assertEquals(engineCoversEveryCars([gk3, noSize], [1317, 1496]), false);
  // A book that prints no 排気量 at all answers nothing.
  assertEquals(engineCoversEveryCars([gk3, gk5], []), false);
  assertEquals(engineCoversEveryCars([gk3, gk5], null), false);
});

Deno.test("R8-05a: the car added from a book is found by its own book, and never competes with a dated generation", () => {
  const fits = [...HONDA_FITS, HONDA_FIT_2024_ADDED];
  const place = (made: string, engineCc: number[], powertrain: string) =>
    matchCatalogueFamily(fits, "Honda", "Fit", [], null, null, hondaClues(made, engineCc, powertrain));

  // The 463-page newer 1.5 petrol book (made 2024): no dated Fit generation holds a 1,496 cc PETROL car (GR3 / GS4 are
  // the 1,496 hybrid), so the car added from the book — no years, 1,496 cc, Petrol — is the match instead of "Not in
  // catalogue", and a second copy of the car is never offered.
  const found = place("2024-06", [1496], "ice");
  assertEquals(ids(found), ["fit-2024"]);
  assertEquals(found.problem, null);
  assertEquals(found.family?.platform_id, "fit-2024");

  // A dated generation that does hold the book's engine wins: the 3-GK book's 1,317 + 1,496 petrol lands on GK3 + GK5,
  // never on the no-year 1,496 car as well (the no-year family is only the last resort).
  assertEquals(ids(place("2014-05", [1317, 1496], "ice")), ["gk3", "gk5"]);
  // The newer Fit Hybrid books stay on their dated hybrid generation, not the no-year petrol car.
  assertEquals(ids(place("2024-06", [1496], "hev")), ["gr3", "gs4"]);
});

Deno.test("R8-05b: the page → engine-size map the browser sends keeps only real pages and real sizes", () => {
  assertEquals(parsePageEngineCc({ "280": 1317, "282": "1496" }, 295), { "280": 1317, "282": 1496 });
  // A page the PDF does not have, an impossible size, and a word are all left out; nothing left is null.
  assertEquals(parsePageEngineCc({ "0": 1317, "999": 1317, "280": 0, "281": "x" }, 295), null);
  assertEquals(parsePageEngineCc(null, 295), null);
  assertEquals(parsePageEngineCc([1317], 295), null);
  assertEquals(parsePageEngineCc({}, 295), null);
});

// Owner upload, 31 Dec 2026: the Grace book (30T9A6001) prints 排気量 1,496 and no code; the reader answered "L15Z1".
const GRACE_SPECS = {
  pdf_page: 243,
  text: "仕様 名称 GRACE 排気量 1,496 cm3 車体形状 4ドアセダン 乗車定員 5名 点火プラグ NGK DILZKAR7C11S 交換時期はメンテナンスノートをご覧ください。燃料種類 無鉛レギュラーガソリン 燃料タンク容量 40L",
};

Deno.test("identify: a code the book does not print is dropped, so a Honda book is matched by its engine size", () => {
  const guessed = parseIdentifyAnswer({ make: "Honda", model: "Grace", engine_codes: ["L15Z1"], model_codes: ["GM6"] }, 251);
  const answer = withPrintedCodes(guessed, [GRACE_SPECS], []);
  assertEquals(answer.engine_codes, []);
  assertEquals(answer.model_codes, []);
  assertEquals(answer.make, "Honda");
});

Deno.test("identify: a printed code is kept, in full-width letters, split by the text layer, or only in a page head", () => {
  const read = parseIdentifyAnswer({ make: "Toyota", model: "C-HR", engine_codes: ["8NR-FTS", "2ZR-FXE", "1BZ-FPE"], model_codes: ["NGX50", "ZYX10"] }, 400);
  const page = { ...GRACE_SPECS, text: `${GRACE_SPECS.text} ８ＮＲ－ＦＴＳ 3BA-NGX50 2ZR - FXE 1BZーFPEエンジン搭載車` };
  const answer = withPrintedCodes(read, [page], [{ pdf_page: 300, text: "ZYX10 サービスデータ" }]);
  assertEquals(answer.engine_codes, ["8NR-FTS", "2ZR-FXE", "1BZ-FPE"]);
  assertEquals(answer.model_codes, ["NGX50", "ZYX10"]);
});

Deno.test("identify: a short code made up of other words' letters is not a printed code", () => {
  const read = parseIdentifyAnswer({ make: "Honda", model: "Odyssey", model_codes: ["RC1", "RC2"] }, 354);
  const page = { ...GRACE_SPECS, text: `${GRACE_SPECS.text} SRC 1 ERC12 DBA-RC2` };
  assertEquals(withPrintedCodes(read, [page], []).model_codes, ["RC2"]);
});

Deno.test("identify: a code the browser read from a page the reader was not given is still the book's", () => {
  const read = parseIdentifyAnswer({ make: "Toyota", model: "Probox", engine_codes: ["1NZ-FNE"] }, 400);
  const facts = { v: 1, engine_codes: { value: ["1NZ-FNE"], pdf_page: 380 } };
  assertEquals(withPrintedCodes(read, [GRACE_SPECS], [], facts).engine_codes, ["1NZ-FNE"]);
});

Deno.test("identify: a book read from pictures keeps its codes: there is no text to check them against", () => {
  const read = parseIdentifyAnswer({ make: "Toyota", model: "Roomy", engine_codes: ["1KR-VET"], model_codes: ["M900A"] }, 400);
  assertEquals(withPrintedCodes(read, [], []), read);
  assertEquals(withPrintedCodes(read, [{ pdf_page: 1, text: "n n l l KBTH040101 KBPA030001 4 7 1" }], []), read);
});

/** A Honda car as the live catalogue holds it: its 型式, its size and the powertrain the catalogue derives. */
const HONDA_CAR = (model: string, code: string, cc: number, powertrain: string, from: number, to: number | null, fuel = "petrol"): CatalogueFamily => ({
  platform_id: code.toLowerCase(),
  name: `Honda ${model}`,
  make: "Honda",
  model,
  label: `${code} — Honda ${model}`,
  years: [{ from, to }],
  cars: [{ make: "Honda", model, chassis_code: code, engine_displacement_cc: cc, powertrain, fuel, years: [{ from, to }] }],
});

Deno.test("a quiet petrol book is never a diesel car's, and a diesel book never a petrol one's", () => {
  const families = [HONDA_CAR("CR-V", "PET", 1997, "ice", 2012, 2016), HONDA_CAR("CR-V", "DSL", 1995, "ice", 2012, 2016, "diesel")];
  const place = (cc: number[], fuel: string | null) =>
    ids(matchCatalogueFamily(families, "Honda", "CR-V", [], null, null, { ...hondaClues("2014-05", cc, "ice"), fuel }));
  assertEquals(place([], null), ["pet"]);
  assertEquals(place([1997], "Petrol"), ["pet"]);
  assertEquals(place([1997], "Diesel"), ["dsl"]);
});

Deno.test("identify: an engine code is printed only whole: 1KR-VE is not the 1KR-VET the page names", () => {
  const read = parseIdentifyAnswer({ make: "Toyota", model: "Roomy", engine_codes: ["1KR-VE", "1KR-VET"], model_codes: ["NCP52"] }, 400);
  const page = { ...GRACE_SPECS, text: `${GRACE_SPECS.text} 1KR-VETエンジン DBE-NCP52V` };
  const answer = withPrintedCodes(read, [page], []);
  assertEquals(answer.engine_codes, ["1KR-VET"]);
  assertEquals(answer.model_codes, ["NCP52"]);
});

Deno.test("identify: a code the reader points to on a page sent as a picture is kept; on any other page it is not", () => {
  const read = (page: unknown) => parseIdentifyAnswer({ make: "Toyota", model: "Roomy", model_codes: ["M900A"], code_pages: { M900A: page } }, 400);
  assertEquals(withPrintedCodes(read(1), [GRACE_SPECS], [], undefined, [1, 400]).model_codes, ["M900A"]);
  assertEquals(withPrintedCodes(read(2), [GRACE_SPECS], [], undefined, [1, 400]).model_codes, []);
  assertEquals(withPrintedCodes(read(GRACE_SPECS.pdf_page), [GRACE_SPECS], [], undefined, [GRACE_SPECS.pdf_page]).model_codes, []);
  assertEquals(withPrintedCodes(read(900), [GRACE_SPECS], [], undefined, [1]).model_codes, []);
});

Deno.test("a quiet book's car is picked by the catalogue's own powertrain, as the placement gate does", () => {
  const families = [
    HONDA_CAR("CR-V", "RW1", 1496, "ice", 2018, 2022), // catalogue engine type "Turbo"
    HONDA_CAR("CR-V", "RT5", 1993, "hev", 2018, 2022),
    HONDA_CAR("CR-V", "RS5", 1993, "hev", 2025, null),
    HONDA_CAR("Accord", "CR6", 1993, "hev", 2013, 2016),
  ];
  const place = (model: string, made: string, cc: number[], powertrain: string) =>
    matchCatalogueFamily(families, "Honda", model, [], null, null, hondaClues(made, cc, powertrain));
  // The petrol turbo CR-V book (30TLA6001) finds the petrol car, whatever word its engine type holds.
  assertEquals(ids(place("CR-V", "2018-10", [1496], "ice")), ["rw1"]);
  assertEquals(ids(place("CR-V", "2023-10", [1993], "hev")), ["rt5"]);
  // The fuel-cell CR-V book (30T956001) prints no 排気量: it is no hybrid's book, so no car is offered.
  assertEquals(place("CR-V", "2025-11", [], "fcev").problem, "not_in_catalogue");
  // The Accord Plug-in Hybrid book (30T3V6011) is never the ordinary Accord Hybrid's.
  assertEquals(place("Accord", "2014-02", [1993], "phev").problem, "not_in_catalogue");
  assertEquals(ids(place("Accord", "2014-03", [1993], "hev")), ["cr6"]);
});

/** One Honda family per frame code, as live has them; a family can hold two models (GM6 is the Grace and the City). */
function hondaFamily(code: string, cars: Array<[string, number | null, string, string, CatalogueFamily["years"][number]]>): CatalogueFamily {
  return {
    platform_id: code.toLowerCase(),
    name: `Honda ${cars[0][0]}`,
    label: `${code} — Honda ${cars[0][0]}`,
    make: "Honda",
    model: cars[0][0],
    years: cars.map((car) => car[4]),
    cars: cars.map(([model, cc, powertrain, fuel, years]) => ({
      make: "Honda", model, chassis_code: code, engine_displacement_cc: cc, powertrain, fuel, years: [years],
    })),
  };
}
const span = (from: number, fromMonth: number, to: number | null = null, toMonth: number | null = null) => ({ from, to, fromMonth, toMonth });

Deno.test("a quiet book reads only its own model's cars in a family two models share (Grace and City are both GM6)", () => {
  const families = [hondaFamily("GM6", [["City", 1497, "ice", "petrol", span(2014, 1, 2020, 12)], ["Grace", 1496, "ice", "petrol", span(2015, 6, 2020, 7)]])];
  const match = matchCatalogueFamily(families, "Honda", "Grace", [], null, null, hondaClues("2017-03-01", [1496], "ice"));
  assertEquals(match.families.map((f) => [f.platform_id, f.model]), [["gm6", "Grace"]]);
  assertEquals(match.run, { from_year: 2015, from_month: 6, to_year: 2020, to_month: 7 });
  // A size only the City has is no proof for a Grace book.
  assertEquals(matchCatalogueFamily(families, "Honda", "Grace", [], null, null, hondaClues("2017-03-01", [1997], "ice")).problem, "not_in_catalogue");
});

Deno.test("a book made just before its car went on sale is that car's, never the older one's", () => {
  const families = [
    hondaFamily("RT5", [["CR-V", 1993, "hev", "petrol", span(2018, 11, 2022, 12)]]),
    hondaFamily("ZC8", [["CR-V", null, "fcev", "hydrogen", span(2024, 7)]]),
    hondaFamily("RS5", [["CR-V", 1993, "hev", "petrol", span(2026, 2)]]),
  ];
  const place = (made: string) => matchCatalogueFamily(families, "Honda", "CR-V e:HEV", [], null, null, hondaClues(made, [1993], "hev"));
  assertEquals(place("2025-09-01").families.map((f) => f.platform_id), ["rs5"]);
  assertEquals(place("2022-04-01").families.map((f) => f.platform_id), ["rt5"]);
  // Too long before: not guessed.
  assertEquals(place("2025-03-01").problem, "not_in_catalogue");
});

Deno.test("a Stepwgn Spada book is the Stepwgn's", () => {
  const families = [
    hondaFamily("RP3", [["Stepwgn", 1496, "ice", "petrol", span(2015, 4, 2022, 4)]]),
    hondaFamily("RP5", [["Stepwgn", 1993, "hev", "petrol", span(2017, 9, 2022, 4)]]),
  ];
  const match = matchCatalogueFamily(families, "Honda", "StepWGN Spada Hybrid", [], null, null, hondaClues("2020-12-01", [1993], "hev"));
  assertEquals(match.families.map((f) => f.platform_id), ["rp5"]);
});

Deno.test("a plug-in or fuel cell name in the title is that kind of the model, not another model", () => {
  const families = [
    hondaFamily("CR6", [["Accord", 1993, "hev", "petrol", span(2013, 6, 2016, 4)]]),
    hondaFamily("CR5", [["Accord", 1993, "phev", "petrol", span(2013, 6, 2016, 3)]]),
    hondaFamily("ZC4", [["Clarity", null, "fcev", "hydrogen", span(2016, 3, 2021, 9)]]),
    hondaFamily("ZC5", [["Clarity", 1496, "phev", "petrol", span(2018, 7, 2021, 9)]]),
    hondaFamily("ZC8", [["CR-V", null, "fcev", "hydrogen", span(2024, 7)]]),
    hondaFamily("RS5", [["CR-V", 1993, "hev", "petrol", span(2026, 2)]]),
  ];
  const place = (model: string, made: string, cc: number[], kind: string) =>
    matchCatalogueFamily(families, "Honda", model, [], null, null, hondaClues(made, cc, kind)).families.map((f) => f.platform_id);
  assertEquals(place("Accord Plug-in Hybrid", "2014-02-01", [1993], "phev"), ["cr5"]);
  assertEquals(place("Clarity Fuel Cell", "2019-10-01", [], "fcev"), ["zc4"]);
  assertEquals(place("Clarity PHEV", "2019-10-01", [], "phev"), ["zc5"]);
  assertEquals(place("CR-V e:FCEV", "2025-11-01", [], "fcev"), ["zc8"]);
});

// Toyota's C-HR notes, with the live catalogue's families on 1 Jan 2027 (MAXH10, ZGX10 and ZYX20 are hidden there).
const chrSpan = (from: string, to: string | null) => {
  const [year, month] = from.split("-").map(Number);
  const [endYear, endMonth] = to ? to.split("-").map(Number) : [null, null];
  return { from: year, fromMonth: month, to: endYear, toMonth: endMonth };
};
const chrFamily = (code: string, spans: Array<ReturnType<typeof chrSpan>>, model = "C-HR"): CatalogueFamily => ({
  platform_id: code, name: `Toyota ${model}`, make: "Toyota", model, label: `${code} — Toyota ${model}`, years: spans,
  cars: spans.map((span) => ({ make: "Toyota", model, chassis_code: code, years: [span] })),
});
const CHR = [
  chrFamily("MAXH10", [chrSpan("2019-10", "2023-9")]), chrFamily("NGX10", [chrSpan("2016-11", "2019-9"), chrSpan("2019-10", "2023-9")]),
  chrFamily("NGX50", [chrSpan("2016-11", "2019-9"), chrSpan("2019-10", "2023-9")]), chrFamily("ZGX10", [chrSpan("2016-11", "2022-12")]),
  chrFamily("ZYX10", [chrSpan("2016-12", "2019-9")]), chrFamily("ZYX11", [chrSpan("2019-10", "2023-9")]), chrFamily("ZYX20", [chrSpan("2023-10", null)]),
];
const chrNote = (fileName: string, printedDate: string | null = null, more: Record<string, string> = {}) =>
  listedCarsOf({ fileName, make: "Toyota", docType: "schedule", printedDate, ...more });

Deno.test("a Toyota note goes to the cars on Toyota's own list: one that ended before the print date too, a hidden namesake never", () => {
  const june = matchListedCars(CHR, "Toyota", "C-HR", chrNote("maintenancelist_2006_c-hr_passenger.pdf", "2020-06-01")!);
  assertEquals(june.families.map((f) => f.platform_id), ["NGX10", "NGX50", "ZYX10", "ZYX11"]);
  assertEquals(june.problem, null);
  // The October 2020 note takes over from its own month.
  assertEquals(june.run, { from_year: 2016, from_month: 11, to_year: 2020, to_month: 9 });
  const october = matchListedCars(CHR, "Toyota", "C-HR", chrNote("maintenancelist_2010_c-hr_passenger.pdf", "2020-10-01")!);
  assertEquals(october.families.map((f) => f.platform_id), ["NGX10", "NGX50", "ZYX11"]);
  assertEquals(october.run, { from_year: 2019, from_month: 10, to_year: 2023, to_month: 9 });
  // By name and date alone it is the wrong answer that reached live: kept here so the difference is plain.
  assertEquals(matchCatalogueFamily(CHR, "Toyota", "C-HR", [], 2020).families.map((f) => f.platform_id), ["MAXH10", "NGX10", "NGX50", "ZGX10", "ZYX11"]);
});

Deno.test("a version of another country never stretches a note's months", () => {
  const european = { from: 2016, fromMonth: null, to: 2023, toMonth: null, market: "EU" };
  const withEurope = CHR.map((f) => f.platform_id === "NGX10" ? { ...f, cars: [...f.cars!, { ...f.cars![0], years: [european] }] } : f);
  const october = chrNote("maintenancelist_2010_c-hr_passenger.pdf", "2020-10-01")!;
  const match = matchListedCars(withEurope, "Toyota", "C-HR", october, "JP");
  assertEquals(match.families.map((f) => f.platform_id), ["NGX10", "NGX50", "ZYX11"]);
  assertEquals(match.run, { from_year: 2019, from_month: 10, to_year: 2023, to_month: 9 });
  // A version with no country recorded still counts.
  const unknown = CHR.map((f) => f.platform_id === "NGX10" ? { ...f, cars: [...f.cars!, { ...f.cars![0], years: [{ ...european, market: null }] }] } : f);
  assertEquals(matchListedCars(unknown, "Toyota", "C-HR", october, "JP").run?.from_year, 2016);
});

Deno.test("the list is found by the note's own file name, and by nothing else", () => {
  const codes = (name: string, date: string | null = null, more = {}) => chrNote(name, date, more)?.map((one) => one.code) ?? null;
  const all = ["NGX10", "NGX50", "ZYX10", "ZYX11"];
  assertEquals(codes("maintenancelist_2006_c-hr_passenger.pdf"), all);
  assertEquals(codes("MaintenanceList_2006_C-HR_passenger (1).PDF", "2020-06-01"), all);
  assertEquals(codes("maintenancelist_2006_c-hr_passenger.pdf", "2020-10-01"), null, "another day's note saved under this name");
  assertEquals(codes("c-hr.pdf"), null);
  assertEquals(codes("maintenancelist_9912_c-hr_passenger.pdf"), null, "a note newer than the saved list");
  assertEquals(codes("maintenancelist_2006_c-hr_passenger.pdf", null, { make: "Honda" }), null);
  assertEquals(codes("maintenancelist_2006_c-hr_passenger.pdf", null, { docType: "owners_manual" }), null);
  assertEquals(codes("maintenancelist_2006_crown(210)_passenger.pdf")?.includes("GRS210"), true);
});

Deno.test("a listed car the catalogue does not have is not swapped for another car of its name", () => {
  const match = matchListedCars(CHR.filter((f) => f.platform_id === "MAXH10"), "Toyota", "C-HR", chrNote("maintenancelist_2006_c-hr_passenger.pdf")!);
  assertEquals([match.families.length, match.problem], [0, "not_in_catalogue"]);
  assertEquals(match.close.map((f) => f.platform_id), ["MAXH10"]);
});

Deno.test("a body letter after the code, and a car of another name with the same code", () => {
  const listed = [{ code: "ZRR80", from: null, until: null }];
  const match = matchListedCars([chrFamily("ZRR80G", [chrSpan("2014-1", "2017-6")], "Noah"), chrFamily("ZRR80", [chrSpan("2014-1", "2017-6")], "Voxy")], "Toyota", "Noah", listed);
  assertEquals(match.families.map((f) => f.platform_id), ["ZRR80G"]);
});

Deno.test("Lexus prints the engine into the name, and Nissan the e-POWER: both are the catalogue's own model (1 Jan 2027)", () => {
  const lexus = ["RX", "NX", "IS", "IS F", "CT", "LBX", "LS", "LM"].map((model) => ({ model }));
  for (const [book, model] of [
    ["RX450h", "RX"], ["RX 350", "RX"], ["RX450hL", "RX"], ["RX450h+", "RX"], ["NX200t", "NX"], ["IS300h", "IS"], ["CT200h", "CT"], ["LS 500h", "LS"], ["LM350h", "LM"], ["LBX HEV", "LBX"], ["IS F", "IS F"],
  ]) assertEquals(carByModelName(lexus, book)?.model, model, book);
  const nissan = ["Note", "Note Aura", "Serena", "Kicks", "NV200", "Leaf"].map((model) => ({ model }));
  for (const [book, model] of [["Note e-POWER", "Note"], ["Serena e-Power", "Serena"], ["Kicks ePOWER", "Kicks"], ["Note Aura e-POWER", "Note Aura"]]) assertEquals(carByModelName(nissan, book)?.model, model, book);
  // Letters and digits are another car everywhere else.
  for (const book of ["NV350", "NV350 Caravan", "NV100"]) assertEquals(carByModelName(nissan, book), undefined, book);
  assertEquals(carByModelName([{ model: "RX-7" }, { model: "CX-5" }], "CX-30"), undefined);
  assertEquals(carByModelName([{ model: "Corolla" }], "Corolla Axio"), undefined);
});
