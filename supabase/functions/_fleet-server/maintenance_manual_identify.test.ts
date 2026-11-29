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
import {
  buildIdentifyPrompt,
  callDeepSeekIdentify,
  chooseYears,
  DEEPSEEK_API_BASE,
  type CatalogueFamily,
  IDENTIFY_ROUTE,
  carByModelName,
  matchCatalogueFamily,
  parseIdentifyAnswer,
  offsetFromPageHeads,
  withCountedOffset,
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
});

Deno.test("a document the reader cannot place on the form still gets a title and a schedule type", () => {
  const answer = parseIdentifyAnswer({}, 10);
  assertEquals(answer.doc_type, "schedule");
  assertEquals(answer.title, "Car document");
  assertEquals(answer.page_offset, 0);
  assertEquals(answer.pages, []);
  assertEquals(answer.fields.make.sure, false);
  // A nonsense offset is not carried into the form.
  assertEquals(parseIdentifyAnswer({ page_offset: 999 }, 10).page_offset, 0);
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
  // The 2010 book's title: refused at upload before ("Roam could not tell which vehicle this book is for").
  assertEquals(carByModelName(cars, "Probox Van & Wagon")?.model, "Probox");
  assertEquals(carByModelName(cars, "Probox")?.model, "Probox");
  assertEquals(carByModelName(cars, "Corolla"), undefined);
  const suzuki = [{ make: "Suzuki", model: "Every" }, { make: "Suzuki", model: "Every Wagon" }];
  assertEquals(carByModelName(suzuki, "Every Wagon")?.model, "Every Wagon");
  assertEquals(carByModelName(suzuki, "Every Van")?.model, "Every");
});
