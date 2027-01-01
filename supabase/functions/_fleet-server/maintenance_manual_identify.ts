/**
 * Step 6b — DOC-01: what document is this?
 *
 * The owner drops a PDF in. Before anything is uploaded, the browser reads the text layer of the first pages and
 * the contents page (free, local) and sends that text here. One small DeepSeek call reads the text — or, for a
 * scanned document with no text layer, the first six page pictures — and answers with the things a person would
 * write on the form: the make, the model, the date printed on the document, the market, the document type, a
 * title, the page offset (printed page vs PDF page) and the pages worth reading, each with a reason.
 *
 * This module owns the prompt, the tolerant parsing of the answer, and the two decisions that are ours, not the
 * model's:
 *   - which catalogue family the document belongs to (make and model, in plain words),
 *   - which catalogue years the printed date covers (a June 2021 sheet is the 2020-on cars, never 2016).
 *
 * The answer is always in plain words: never a code, never an ID.
 */
import { localReaderFetch } from "../_shared/localReader.ts";
import { trackedProviderCall, type ProviderCallEntry } from "./api_usage_logger.ts";
import { DEEPSEEK_VISION_MODEL } from "./deepseek_models.ts";
import { readJsonAnswer } from "./manual_json_answer.ts";
import { type Powertrain, toPowertrain } from "./manual_placement.ts";
import { TOYOTA_NOTE_LIST } from "./toyota_note_list.ts";

export const IDENTIFY_ROUTE = "maintenance-manual-reader/identify";
/** One identify call may take this long. */
export const IDENTIFY_TIMEOUT_MS = 30_000;
/** The text the browser sends is trimmed to this before it reaches the model. */
export const MAX_IDENTIFY_TEXT_CHARS = 24_000;
/** A document is never worth more suggested pages than this; a bigger answer is a confused read. */
export const MAX_SUGGESTED_PAGES = 80;

export const DEEPSEEK_API_BASE = "https://api.deepseek.com";

/**
 * What a book can be. `navigation` is the car maker's navigation / multimedia book (ナビゲーション取扱書): its chapters
 * are navigation, audio, phone and ETC, and it holds no maintenance values at all, so it is never read and never put on
 * a car (BU-ENG-23). `not_a_manual` is a file that is not a car maker's manual at all — a scan with no readable text, a
 * sales brochure, an accessories or parts catalogue, a warranty booklet, or a document that is not about a car (owner,
 * 4 Dec): it is never read, saved or put on a car, and it never becomes a `schedule`. The browser recognises one from
 * the book's own text before any reader call; this server recognises it too, so an older screen (or a re-upload) can
 * never file it as an owner's manual.
 */
export const DOC_TYPES = ["schedule", "owners_manual", "navigation", "not_a_manual"] as const;
export type DocType = (typeof DOC_TYPES)[number];
/** The seven markets (docs/catalogue-market-design.md §1). "OTHER" is retired. */
export const MARKETS = ["JP", "EU", "US", "GCC", "AU", "GEN", "JM"] as const;
export type Market = (typeof MARKETS)[number];

export type IdentifyPageText = { pdf_page: number; text: string };

/** One page Roam suggests reading, and why (in plain words). */
export type SuggestedPage = { pdf_page: number; printed_page: number | null; reason: string };

/** How sure Roam is about one field of the form, and why. */
export type FieldConfidence = { sure: boolean; reason: string };

export type IdentifyAnswer = {
  make: string | null;
  model: string | null;
  /** Chassis / model codes the document prints (e.g. M900A, M910A). Tell two families of one model apart. */
  model_codes: string[];
  /** The date printed on the document, YYYY-MM-DD, or null when it prints none. */
  printed_date: string | null;
  /** The first-edition date the document prints (初版), YYYY-MM-DD: the first cars it speaks for were built then. */
  first_edition_date: string | null;
  /** The model year the document is for (the cover, or the edition / publication line), or null. */
  model_year: number | null;
  /** The country the document was written for, in plain words ("Japan", "Australia"), or null. */
  country: string | null;
  market: Market | null;
  /** The engine codes the book prints for the car it covers ("8NR-FTS"), or [] when it prints none (review 2.2). */
  engine_codes: string[];
  /** The PDF page each code above is printed on, as the reader names it: proof for a page that was sent as a picture. */
  code_pages: Record<string, number>;
  /** The engine as the book names it in words ("1.2 L turbo"), or null. */
  engine: string | null;
  /** The kind of document; null when the answer could not tell (never guessed as a maintenance note). */
  doc_type: DocType | null;
  title: string;
  /** printed page = PDF page - this. */
  page_offset: number;
  pages: SuggestedPage[];
  fields: {
    make: FieldConfidence;
    model: FieldConfidence;
    printed_date: FieldConfidence;
    model_year: FieldConfidence;
    market: FieldConfidence;
    engine: FieldConfidence;
    doc_type: FieldConfidence;
    title: FieldConfidence;
    page_offset: FieldConfidence;
    pages: FieldConfidence;
  };
};

const MAX_LINE = 160;

function text(value: unknown, max = MAX_LINE): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function nullableText(value: unknown, max = MAX_LINE): string | null {
  const t = text(value, max);
  if (!t || /^(null|none|n\/?a|unknown|-+|—)$/i.test(t)) return null;
  return t;
}

/** The model may answer "Japan", "JP" or "Japanese market". All three mean JP. */
export function toMarket(value: unknown): Market | null {
  const t = text(value, 40).toLowerCase();
  if (!t) return null;
  if (/^(jp|japan|japanese)\b/.test(t) || t.includes("japan")) return "JP";
  if (/^(jm|jamaica|jamaican)\b/.test(t) || t.includes("jamaica") || t.includes("caribbean")) return "JM";
  // Europe and the Gulf are markets of their own, never "export" (the C-HR's European book was filed GEN).
  if (/^(eu|europe|european)\b/.test(t) || /\b(europe|european union|united kingdom|germany|france)\b/.test(t)) return "EU";
  if (/^(us|usa)\b/.test(t) || /\b(united states|north america)\b/.test(t)) return "US";
  if (/^(gcc|gulf)\b/.test(t) || /\b(gulf|middle east|saudi|emirates|uae|qatar|kuwait|oman|bahrain)\b/.test(t)) return "GCC";
  if (/^(au|australia|australian)\b/.test(t) || /\b(australia|new zealand)\b/.test(t)) return "AU";
  if (/^(gen|export|general)\b/.test(t) || t.includes("export") || t.includes("general countries")) return "GEN";
  // "OTHER" is retired: a market Roam cannot place is left blank, and the upload form asks.
  return null;
}

/** 2019, "2019", "2019年" → 2019. Anything outside 1950 … next year is not a model year. */
export function toModelYear(value: unknown): number | null {
  const m = String(value ?? "").match(/(19[5-9]\d|20\d\d)/);
  if (!m) return null;
  const y = Number(m[1]);
  return y >= 1950 && y <= new Date().getUTCFullYear() + 1 ? y : null;
}

/**
 * "owner's manual", "owners manual", "Owner manual" and "OM" all mean the owner's manual. A navigation / multimedia
 * book is checked FIRST: Toyota's own English title for it is "Navigation System Owner's Manual", which would otherwise
 * be read as an owner's manual (BU-ENG-23). A file that is not a car manual at all (owner, 4 Dec) is checked next, and
 * its own words — a brochure, an accessories or parts catalogue, a warranty booklet, a scan — are recognised here too;
 * anything else answers null, never "schedule": an unknown type is a question for the owner.
 */
export function toDocType(value: unknown): DocType | null {
  const t = text(value, 60).toLowerCase();
  if (!t) return null;
  if (/navigat|ナビ|multimedia|マルチメディア|infotainment|audio ?visual|オーディオ/.test(t)) return "navigation";
  // The owner's own word comes before the not-a-manual words: a reader's answer that says "owner's manual (warranty
  // information at the back)" must never refuse a real book, and the owner's answer is the one that matters.
  if (/owner|instruction manual|user manual|\bom\b/.test(t)) return "owners_manual";
  if (/not.?a.?manual|not a car|brochure|カタログ|アクセサリー|用品|部品|保証書|保証規定|warranty|parts? (?:catalogue|catalog)|accessor/.test(t)) {
    return "not_a_manual";
  }
  if (/schedule|booklet|maintenance (sheet|list|record|table)|点検整備|メンテナンスノート/.test(t)) return "schedule";
  return null;
}

/** A printed date as YYYY-MM-DD, or null. Accepts 2021-06-01, 2021/6/1 and 1 June 2021. */
export function toDate(value: unknown): string | null {
  const t = text(value, 40);
  if (!t) return null;

  const iso = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (iso) {
    const [, y, m, d] = iso;
    return validDate(Number(y), Number(m), Number(d));
  }

  const jp = t.match(/^(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日$/);
  if (jp) return validDate(Number(jp[1]), Number(jp[2]), Number(jp[3]));

  const words = t.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (words) {
    const month = MONTHS[words[2].toLowerCase()];
    if (month) return validDate(Number(words[3]), month, Number(words[1]));
  }

  // A bare month and year (2021-06) is a date to the month: keep the first day.
  const monthOnly = t.match(/^(\d{4})[-/.](\d{1,2})$/);
  if (monthOnly) return validDate(Number(monthOnly[1]), Number(monthOnly[2]), 1);

  return null;
}

const MONTHS: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function validDate(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || year < 1900 || year > 2100) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** The kind of book in a sentence: "owner's manual", "service schedule", "navigation manual", "not a car manual". */
export function docTypeWords(docType: DocType | null | undefined): string {
  if (docType === "owners_manual") return "owner's manual";
  if (docType === "navigation") return "navigation manual";
  if (docType === "not_a_manual") return "not a car manual";
  if (docType === "schedule") return "service schedule";
  return "document of an unknown kind";
}

function toOffset(value: unknown): number {
  const n = typeof value === "number" ? value : Number(text(value, 10));
  if (!Number.isFinite(n)) return 0;
  const whole = Math.round(n);
  if (whole < -50 || whole > 50) return 0;
  return whole;
}

function toConfidence(value: unknown): FieldConfidence {
  if (value === true) return { sure: true, reason: "" };
  if (value === false) return { sure: false, reason: "" };
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return {
      sure: obj.sure === true || obj.confident === true,
      reason: text(obj.reason ?? obj.why ?? obj.note, 240),
    };
  }
  return { sure: false, reason: "" };
}

function toPages(raw: unknown, pageCount: number | null): SuggestedPage[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: SuggestedPage[] = [];
  const seen = new Set<number>();
  const add = (pageNo: number, reason: string) => {
    if (!Number.isInteger(pageNo) || pageNo < 1) return;
    if (pageCount != null && pageNo > pageCount) return;
    if (seen.has(pageNo) || out.length >= MAX_SUGGESTED_PAGES) return;
    seen.add(pageNo);
    out.push({ pdf_page: pageNo, printed_page: null, reason });
  };
  for (const item of list) {
    if (typeof item === "number") {
      add(item, "");
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const reason = text(obj.reason ?? obj.why, 240);
    // A run of pages, e.g. the whole specifications chapter: {"from": 524, "to": 530}.
    const from = Number(obj.from ?? obj.pdf_from ?? obj.start);
    const to = Number(obj.to ?? obj.pdf_to ?? obj.end);
    if (Number.isInteger(from) && Number.isInteger(to) && to >= from && to - from < MAX_SUGGESTED_PAGES) {
      for (let p = from; p <= to; p++) add(p, reason);
      continue;
    }
    const n = Number(obj.pdf_page ?? obj.page ?? obj.page_no);
    if (Number.isFinite(n)) add(n, reason);
  }
  return out.sort((a, b) => a.pdf_page - b.pdf_page);
}

/**
 * Turn the model's answer into the shape the form uses. Anything that does not fit is dropped, and a field the
 * model was silent about is marked unsure — never guessed.
 */
export function parseIdentifyAnswer(raw: unknown, pageCount: number | null = null): IdentifyAnswer {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const fields = obj.fields && typeof obj.fields === "object" ? (obj.fields as Record<string, unknown>) : {};

  const docType = toDocType(obj.doc_type ?? obj.document_type ?? obj.docType);
  const pageOffset = toOffset(obj.page_offset ?? obj.pageOffset ?? obj.offset);
  const pages = toPages(obj.pages ?? obj.suggested_pages ?? obj.suggestedPages, pageCount).map((page) => ({
    ...page,
    printed_page: printedPageOrNull(page.pdf_page, pageOffset),
  }));

  const make = nullableText(obj.make ?? obj.manufacturer, 60);
  const model = nullableText(obj.model, 60);
  const title = text(obj.title, 200) || [make, model].filter(Boolean).join(" ") || "Car document";
  const rawCodes = obj.model_codes ?? obj.modelCodes ?? obj.chassis_codes;
  const model_codes = [...new Set(
    (Array.isArray(rawCodes) ? rawCodes : typeof rawCodes === "string" ? rawCodes.split(/[,;/]+/) : [])
      .map((code) => nullableText(code, 30))
      .filter((code): code is string => !!code),
  )].slice(0, 12);

  const printed_date = toDate(obj.printed_date ?? obj.printedDate ?? obj.date);
  const country = nullableText(obj.country, 60);
  // Engine codes as printed ("8NR-FTS", "2ZR-FXE"): letters and digits, 4+ characters, never a fuel standard.
  const rawEngines = obj.engine_codes ?? obj.engineCodes;
  const engine_codes = [...new Set(
    (Array.isArray(rawEngines) ? rawEngines : typeof rawEngines === "string" ? rawEngines.split(/[,;/]+/) : [])
      .map((code) => String(nullableText(code, 20) ?? "").toUpperCase())
      .filter((code) => {
        const c = code.toLowerCase().replace(/[^a-z0-9]/g, "");
        return c.length >= 4 && /[a-z]/.test(c) && /\d/.test(c) && !/^(en|iso|din|jis|sae|astm)\d/.test(c);
      }),
  )].slice(0, 6);
  const rawCodePages = obj.code_pages ?? obj.codePages;
  const code_pages: Record<string, number> = {};
  if (rawCodePages && typeof rawCodePages === "object" && !Array.isArray(rawCodePages)) {
    for (const [code, value] of Object.entries(rawCodePages as Record<string, unknown>).slice(0, 24)) {
      const page = Number(value);
      if (codeKey(code) && Number.isInteger(page) && page >= 1 && (pageCount == null || page <= pageCount)) code_pages[codeKey(code)] = page;
    }
  }
  const first_edition_date = toDate(obj.first_edition_date ?? obj.firstEditionDate ?? obj.first_edition);
  return {
    first_edition_date,
    make,
    model,
    model_codes,
    printed_date,
    model_year: toModelYear(obj.model_year ?? obj.modelYear ?? obj.year) ?? (printed_date ? Number(printed_date.slice(0, 4)) : null),
    country,
    market: toMarket(obj.market) ?? (country ? toMarket(country) : null),
    engine_codes,
    code_pages,
    engine: nullableText(obj.engine, 60),
    doc_type: docType,
    title,
    page_offset: pageOffset,
    pages,
    fields: {
      make: toConfidence(fields.make),
      model: toConfidence(fields.model),
      printed_date: toConfidence(fields.printed_date ?? fields.printedDate),
      model_year: toConfidence(fields.model_year ?? fields.modelYear ?? fields.printed_date ?? fields.printedDate),
      market: toConfidence(fields.market),
      engine: toConfidence(fields.engine ?? fields.engine_codes),
      doc_type: toConfidence(fields.doc_type ?? fields.docType),
      title: toConfidence(fields.title),
      page_offset: toConfidence(fields.page_offset ?? fields.pageOffset),
      pages: toConfidence(fields.pages),
    },
  };
}

/** Fewer real words than this and a PDF's text layer says nothing: the book is read from its page pictures. */
const READABLE_WORDS = 40;

/** Japanese characters, and Latin words of 3+ letters: page codes and numbers are not words. */
function realWords(value: string): number {
  const japanese = (value.match(/[\u3040-\u30ff\u4e00-\u9fff]/g) ?? []).length;
  const latin = value.split(/\s+/).filter((word) => /^[A-Za-z]{3,}[.,;:]?$/.test(word)).length;
  return japanese + latin;
}

/** Every dash a book prints inside a code: the Coaster books print `1BZーFPE` with the Japanese long mark. */
const CODE_DASHES = "\\u2010-\\u2015\\u2212\\u30fc-";

/** A code's letters and digits only: "2ZR-FXE" and "２ＺＲ ＦＸＥ" are one code. */
function codeKey(code: string): string {
  return code.normalize("NFKC").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * The code as a page prints it: a word of its own, its hyphen or the text layer's spaces allowed inside ("2ZR - FXE").
 * A model code of five characters or more may carry the page's own ending (NCP52 in "DBE-NCP52V"). An engine code never
 * may: one more letter is another engine (1KR-VE and 1KR-VET). Nor may a short code: "RC1" turns up by chance in any
 * run of letters and digits.
 */
function printedCodePattern(code: string, kind: "model" | "engine"): RegExp | null {
  const key = codeKey(code);
  if (!key) return null;
  const short = key.length <= 4;
  const whole = short || kind === "engine";
  return new RegExp(`(?<![A-Z0-9])${[...key].join(short ? `[${CODE_DASHES}]?` : `[\\s${CODE_DASHES}]*`)}${whole ? "(?![A-Z0-9])" : ""}`);
}

/**
 * Only a code the book prints is the book's code. The reader is told never to guess, and still answers one from what it
 * knows of the car: no Honda book prints an engine code, and the Grace book came back as "L15Z1" (its cars are L15B),
 * so no car could be filled. A guessed code also stops the match by engine size and fuel, which is how a book that
 * prints no code finds its car.
 *
 * Every page the reader was given as text is checked, with the codes the browser read from the whole book. A book whose
 * text holds no real words (a scan, or Japanese drawn as shapes) is read from pictures: its codes cannot be checked
 * here, so they are kept as answered. The same holds for one page of a readable book that was sent as a picture (a cover
 * with no text): a code the reader says is printed there is kept.
 */
export function withPrintedCodes(
  answer: IdentifyAnswer,
  pages: IdentifyPageText[],
  heads: IdentifyPageText[],
  bookFacts?: unknown,
  picturePages: number[] = [],
): IdentifyAnswer {
  const texts = [...pages, ...heads].map((page) => String(page.text ?? ""));
  if (realWords(pages.map((page) => String(page.text ?? "")).join(" ").normalize("NFKC")) < READABLE_WORDS) return answer;
  const factCodes = ["engine_codes", "model_codes"].flatMap((name) => {
    const value = factValue(bookFacts, name);
    return Array.isArray(value) ? value.map(String) : [];
  });
  const printed = [...texts, ...factCodes].map((page) => page.normalize("NFKC").toUpperCase());
  const withText = new Set(pages.filter((page) => String(page.text ?? "").trim()).map((page) => page.pdf_page));
  const isPrinted = (kind: "model" | "engine") => (code: string) => {
    const onPage = answer.code_pages[codeKey(code)];
    if (onPage != null && picturePages.includes(onPage) && !withText.has(onPage)) return true;
    const pattern = printedCodePattern(code, kind);
    return pattern != null && printed.some((page) => pattern.test(page));
  };
  return {
    ...answer,
    model_codes: answer.model_codes.filter(isPrinted("model")),
    engine_codes: answer.engine_codes.filter(isPrinted("engine")),
  };
}

/** The prompt. The page text goes below the rules, exactly as it came out of the PDF. */
export function buildIdentifyPrompt(args: {
  fileName: string;
  pageCount: number;
  pages: IdentifyPageText[];
  /** One short line per PDF page (its running header), so pages deep in a thick book can be found. */
  pageHeads?: IdentifyPageText[];
  hasImages?: boolean;
  /** The PDF page of each attached picture, in order (the cover and back pages of a book that prints them as pictures). */
  imagePages?: number[];
}): string {
  const name = text(args.fileName, 160) || "a car document";
  const pageLines = (Array.isArray(args.pages) ? args.pages : [])
    .filter((page) => page && Number.isInteger(page.pdf_page) && page.pdf_page >= 1)
    .sort((a, b) => a.pdf_page - b.pdf_page)
    .map((page) => `--- PDF PAGE ${page.pdf_page} ---\n${String(page.text ?? "").slice(0, 4000)}`)
    .join("\n");
  const headLines = (Array.isArray(args.pageHeads) ? args.pageHeads : [])
    .filter((page) => page && Number.isInteger(page.pdf_page) && page.pdf_page >= 1)
    .sort((a, b) => a.pdf_page - b.pdf_page)
    .map((page) => `${page.pdf_page}: ${String(page.text ?? "").replace(/\s+/g, " ").slice(0, 100)}`)
    .join("\n");

  return [
    `You are looking at the first and last pages of a car document: "${name}", ${args.pageCount} pages in the PDF.`,
    "Tell Roam what this document is, so the upload form can be filled in for the owner to check.",
    "",
    "Return JSON only, in this exact shape:",
    '{"make":"<car maker>","model":"<model>","model_codes":["<code>"],"printed_date":"<YYYY-MM-DD or null>",',
    '"first_edition_date":"<YYYY-MM-DD or null>","model_year":<year or null>,"country":"<country the document is written for, or null>",',
    '"market":"JP"|"EU"|"US"|"GCC"|"AU"|"GEN"|"JM"|null,"engine_codes":["<engine code>"],"code_pages":{"<code>":<PDF page it is printed on>},"engine":"<engine in words, or null>",',
    '"doc_type":"schedule"|"owners_manual"|"navigation"|"not_a_manual",',
    '"title":"<short plain title>","page_offset":<whole number>,',
    '"pages":[{"pdf_page":<number>,"reason":"<why>"} or {"from":<pdf page>,"to":<pdf page>,"reason":"<why>"}],',
    '"fields":{"make":{"sure":true|false,"reason":"<one line>"},"model":{...},"printed_date":{...},"model_year":{...},',
    '"market":{...},"engine":{...},"doc_type":{...},"title":{...},"page_offset":{...},"pages":{...}}}',
    "",
    "Rules:",
    "- doc_type is \"schedule\" for a maintenance booklet, a maintenance sheet or an export manual's schedule",
    "  chapter: a document whose job is service intervals. It is \"owners_manual\" for the car maker's owner's",
    "  manual: the thick book whose specifications chapter gives fluids, tyres, battery and bulbs. It is",
    "  \"navigation\" for the navigation / multimedia book: its contents are the navigation, audio, phone, ETC and",
    "  hands-free chapters, it prints no car specifications (no 型式 / model code and engine table), and it may",
    "  name several models of the same car (Noah, Voxy, Esquire). Toyota's English title for it is \"Navigation",
    "  System Owner's Manual\": that is a navigation book, not the car's owner's manual.",
    "- doc_type is \"not_a_manual\" for a file that is NOT a car maker's owner's manual or maintenance schedule:",
    "  a sales brochure (カタログ, メーカー希望小売価格, グレード, 装備一覧, 試乗), an accessories or parts catalogue",
    "  (純正アクセサリー, 用品, 部品, 品番, 適合表, prices), a warranty or service booklet with no figures (保証書,",
    "  保証規定, 保証期間, 無償修理), a document that is not about a car at all. A scanned owner's manual (its pages",
    "  are pictures) IS a manual: read it from the pictures. Say why in fields.doc_type.reason, in one plain line. A brochure or catalogue that",
    "  prints a real car specifications chapter is NOT this: it is read as the car document it is.",
    "- model is the car the document names. A maker's booklet written for many of its cars (Honda's \"Maintenance Guide\",",
    "  Gasoline or Hybrid) names none: answer null, never the file's name, the fuel or the booklet's own code.",
    "- model_codes is every chassis or model code the document prints for the car it covers (for example M900A,",
    "  M910A, DBA-M900A). A book that covers 2WD and 4WD prints both. Answer [] when it prints none; never guess.",
    "- printed_date is the date PRINTED ON the document, not today's date and not the model year. A Japanese",
    "  sheet prints it in the header, for example 2021年6月1日. Answer null only when the document prints none.",
    "- model_year is the year of the car the document is for: on the cover, or the edition / publication line",
    "  (a Japanese book prints it on its back cover, for example 2018年11月1日 初版 then 2019年7月3日 3版: use the",
    "  newest edition, here 2019). Answer null when none is printed.",
    "- first_edition_date is the FIRST edition date the document prints (初版, \"first edition\", \"1st printing\"),",
    "  for example 2018年11月1日 初版 is 2018-11-01. A later edition (3版) is not it. Answer null when none is printed.",
    "- A Toyota book printed since about 2025 writes its edition on the back cover as one coded line instead, for",
    "  example \"Printed in Japan 01-2605\": the first number is the edition (01 = first edition) and the four digits",
    "  are the month it was printed (2605 = May 2026). Read it exactly like the older \"2022年1月13日 初版 /",
    "  2023年2月27日 4版\" lines: printed_date is that printing's date, and first_edition_date is the first edition —",
    "  the same date when the edition number is 01, and the 初版 line when the book prints one as well.",
    "- country is the country the document was written for, in plain words (Japan, Australia, United Kingdom),",
    "  from what it prints: its language, its dealers, its regulations. Answer null when nothing says.",
    "- market is the market the document was written for: JP Japan, EU Europe, US United States, GCC Gulf countries, AU Australia, GEN general export (the maker's general-countries edition), JM Jamaica. Unsure: null.",
    "- engine_codes is every engine code the document says it is written for (for example 8NR-FTS, 2ZR-FXE,",
    "  1KR-VET), from the page that names the engine or the specifications table. engine is that engine in",
    "  words (\"1.2 L turbo\", \"1.8 L hybrid\"). A book that covers several engines lists them all. Answer []",
    "  and null when the document names none; never guess from the model name.",
    "- code_pages gives, for every code in model_codes and engine_codes, the PDF page where you see it printed.",
    "  A code you cannot point to on a page is not the document's: leave it out of all three.",
    "- page_offset makes a PDF page into the page number printed on it: printed = PDF page - page_offset.",
    "  This book's front matter is usually unnumbered, so the offset is the number of unnumbered pages before",
    "  printed page 1. Answer 0 when the document prints no page numbers.",
    "- pages is the list of PDF pages worth reading, each with a short plain reason: the schedule table, the",
    "  specifications pages (capacities, tyres, battery, bulbs), and the page that names the engine. Skip feature",
    "  pages, controls, audio, troubleshooting and the index: they carry no numbers the owner needs.",
    "- When the page headers list is given, use it to find those pages anywhere in the book, not only in the first",
    "  pages. For an owner's manual give the WHOLE specifications chapter as one run (from its first to its last",
    "  page; in a Japanese book it is headed 仕様一覧 or 主要諸元) and the front page that names the model and",
    "  engine. Skip the care and maintenance chapter when the specifications chapter prints the same numbers",
    "  (oil, tyre pressure): the same value from two pages is a duplicate. Use PDF page numbers.",
    "- For every field, sure is true only when the document says it plainly; otherwise false and say what is",
    "  missing in one line. Never guess a value to fill the form.",
    "- title is make, model, model year and document type in plain words, never codes: \"Toyota Roomy 2021",
    "  owner's manual\", not \"OM-ROOMY-21\".",
    "- Answer with the JSON object only: no prose, no markdown, no code fence.",
    "",
    args.hasImages
      ? (pageLines
        ? `Some pages print their words as pictures, so they are attached as pictures${args.imagePages?.length ? ` (PDF pages ${args.imagePages.join(", ")}, in that order)` : ""}: read them too. The back cover often prints the edition dates. A contents page lists each chapter with its printed page number: use it to find the WHOLE specifications chapter (仕様一覧, メンテナンスデータ) and give it as one run of PDF pages (PDF page = printed page + page_offset). The document's own text, page by page, is below.`
        : "The document has no text layer; its first pages are attached as pictures.")
      : "The document's own text, page by page, is below.",
    pageLines,
    headLines ? `\n--- PAGE HEADERS (PDF page: first words on the page) ---\n${headLines}` : "",
  ].join("\n");
}

export type IdentifyReaderDeps = {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  guards?: () => Promise<void>;
  log?: (entry: ProviderCallEntry) => Promise<void>;
};

export type IdentifyRequest = {
  fileName: string;
  pageCount: number;
  pages: IdentifyPageText[];
  pageHeads?: IdentifyPageText[];
  /** Base64 page pictures, for a document with no text layer. */
  pageImages?: string[];
  /** The PDF page of each picture in pageImages. */
  imagePages?: number[];
  imagesMimeType?: string;
};

/**
 * One DeepSeek call that reads the document's opening pages and answers the form. Sends text when the document
 * has a text layer, pictures when it does not; the prompt and the rules are the same either way.
 */
export function callDeepSeekIdentify(apiKey: string | undefined, deps: IdentifyReaderDeps = {}) {
  const fetchImpl = deps.fetchImpl ?? localReaderFetch() ?? fetch;
  const timeoutMs = deps.timeoutMs ?? IDENTIFY_TIMEOUT_MS;

  return async (input: IdentifyRequest): Promise<unknown> => {
    const key = (apiKey ?? "").trim();
    if (!key) throw new Error("DEEPSEEK_API_KEY is not configured");

    const images = (input.pageImages ?? []).filter((image) => typeof image === "string" && image.length > 0);
    const prompt = buildIdentifyPrompt({
      fileName: input.fileName,
      pageCount: input.pageCount,
      // Text and pictures together: a typed book can still print its cover and back page as pictures.
      pages: input.pages,
      pageHeads: input.pageHeads,
      hasImages: images.length > 0,
      imagePages: input.imagePages,
    });

    const content: unknown = images.length
      ? [
        { type: "text", text: prompt },
        ...images.map((data) => ({
          type: "image_url",
          image_url: { url: `data:${input.imagesMimeType ?? "image/jpeg"};base64,${data}` },
        })),
      ]
      : prompt;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const answer = await trackedProviderCall<{
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      }>({
        for: "roam",
        provider: "deepseek",
        service: "vision",
        route: IDENTIFY_ROUTE,
        model: DEEPSEEK_VISION_MODEL,
        guards: deps.guards,
        log: deps.log,
        run: async () => {
          const res = await fetchImpl(`${DEEPSEEK_API_BASE}/chat/completions`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
            signal: controller.signal,
            body: JSON.stringify({
              model: DEEPSEEK_VISION_MODEL,
              messages: [{ role: "user", content }],
              response_format: { type: "json_object" },
              thinking: { type: "disabled" },
              temperature: 0,
              max_tokens: 2000,
              stream: false,
            }),
          });
          if (!res.ok) {
            const body = await res.text();
            throw new Error(`DeepSeek HTTP ${res.status}: ${body.slice(0, 300)}`);
          }
          return await res.json();
        },
        extractUsage: (r) => ({
          inputTokens: r?.usage?.prompt_tokens,
          outputTokens: r?.usage?.completion_tokens,
        }),
      });

      const answerText = answer.choices?.[0]?.message?.content ?? "";
      if (!answerText.trim()) throw new Error("The document reader answered with nothing.");
      // R5-02: the first complete object, with a sentence around it allowed — and "this file is more than one book"
      // when a second object follows (MoreThanOneBookError, which the route turns into the upload card's message).
      return readJsonAnswer(answerText);
    } finally {
      clearTimeout(timer);
    }
  };
}

// ---------------------------------------------------------------------------
// What a person chose in the catalogue, and which years the printed date covers
// ---------------------------------------------------------------------------

export type CatalogueFamily = {
  platform_id: string;
  /** The family's plain name, e.g. "Toyota Roomy 2016–2020". */
  name: string;
  make: string | null;
  model: string | null;
  /** The catalogue years of every version under the family. Null end means "still in production". */
  years: Array<{ from: number | null; to: number | null; fromMonth?: number | null; toMonth?: number | null }>;
  /** The platform row's own label, e.g. "Roomy / Tank / Thor / Justy · 2WD (M900)": tells two families apart. */
  label?: string | null;
  /** Every make + model of the catalogue cars under the family (one family can be sold by several makers). */
  cars?: Array<{
    make: string | null;
    model: string | null;
    /** vehicle_catalog.chassis_code ("NCP58G"): the model code a book prints on its cover or in its 型式 table. */
    chassis_code?: string | null;
    /** R8-02: the car's engine size in cc (a Fit book's specification page prints 排気量 1,496). */
    engine_displacement_cc?: number | null;
    /** The car's powertrain, as the catalogue derives it (ice / hev / phev …): tells a 1.5 petrol car from a 1.5 hybrid. */
    powertrain?: string | null;
    /** The car's fuel, as the catalogue derives it: `ice` alone does not tell a petrol car from a diesel one. */
    fuel?: string | null;
    /** `market`: the country of the version these months are for, when the catalogue has one. */
    years?: Array<{ from: number | null; to: number | null; fromMonth?: number | null; toMonth?: number | null; market?: string | null }>;
  }>;
};

/**
 * Flattened words, so "Toyota" and "TOYOTA " are the same, and "Roomy" finds "Roomy (Japan)". Full-width letters a
 * Japanese book prints (ＮＣＰ５８Ｇ, from its 型式 table) are read as the letters they are (NFKC), so a code the
 * book prints is the same code the catalogue stores.
 */
function flat(value: string | null | undefined): string {
  return String(value ?? "").normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** A model name without its market note: "Roomy (Japan)" is "roomy". */
function flatModel(value: string | null | undefined): string {
  return flat(String(value ?? "").replace(/\([^)]*\)/g, " "));
}

/**
 * Body words a book prints in its title that say which shape of the car it is, not another model: "Toyota Probox
 * Van & Wagon" is the Toyota Probox in the catalogue (BU-ENG-06). They are dropped from BOTH names before the
 * names are compared, so "Van", "Wagon", "Van & Wagon", "Hatchback" or "Sedan" never stop a match; a model word
 * ("Axio", "Fielder", "Touring") still does, so a Corolla book is never put on a Corolla Axio.
 */
const BODY_WORDS = new Set([
  "van", "wagon", "hatchback", "hatch", "sedan", "saloon", "coupe", "convertible", "cabriolet", "cabrio",
  "roadster", "pickup", "truck", "suv", "mpv", "minivan", "bus", "coach", "estate", "combi", "panel", "crossover",
  // Honda's own second body of a car (the Stepwgn Spada), kept in the catalogue as a version of that car, never as a model.
  "spada",
]);

/** Powertrain badges a title prints: e:HEV, e-HEV, HEV, PHEV, Hybrid, Plug-in Hybrid, e:FCEV, Fuel Cell, e-POWER, ハイブリッド. */
const POWERTRAIN_BADGE =
  /\bplug[\s\-]*in(?=\s*(?:hybrid|hev)\b)|\be\s*[:：\-]?\s*fcev\b|\bfcev\b|\bfuel\s*cell\b|プラグイン|燃料電池|\be\s*[\-‐－]?\s*power\b|e\s*[:：\-]?\s*hev\b|\bp?hev\b|\bhybrid\b|ハイブリッド/gi;

/**
 * Lexus prints the engine into the name: the RX450h, RX350 and RX200t books are all the catalogue's "RX". Only Lexus's own
 * letters, never letters and digits in general: Nissan's NV200 and NV350 are two cars.
 */
const LEXUS_GRADE = /\b(ct|es|gs|gx|hs|is|lc|lm|ls|lx|nx|rc|rx|rz|sc|ux)\s*\d{3}\s*(?:hl|[a-z])?(?=\s|$)/g;

/** A model name without its body words: "Probox Van & Wagon" → "probox". */
function modelCore(value: string | null | undefined): string {
  // R8-05d: a powertrain badge in the title ("Fit e:HEV", "Fit Hybrid") is the hybrid car of that model, not another
  // model; the petrol / hybrid kind (R8-02) then picks the hybrid car. The exact name is still tried first.
  return flatModel(String(value ?? "").replace(POWERTRAIN_BADGE, " ")).replace(LEXUS_GRADE, "$1").split(" ").filter((word) => word && !BODY_WORDS.has(word)).join(" ");
}

/** The same letters and digits, so a catalogue's "Townace" is the book's "Town Ace" (BU-ENG-30). */
function squash(value: string | null | undefined): string {
  return flat(value).replace(/ /g, "");
}

/**
 * True when two model names are one model: word for word, or different only by the spaces and hyphens between the
 * words ("Town Ace" / "Townace", "C-HR" / "CHR"). Two different words stay different — only the separators are
 * dropped, never a letter (BU-ENG-30).
 */
export function sameModelName(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = flatModel(a);
  const right = flatModel(b);
  if (!left || !right) return false;
  return left === right || squash(left) === squash(right);
}

/** The same test for the body-word-free cores ("Probox Van & Wagon" is "Probox"). */
function sameModelCore(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = modelCore(a);
  const right = modelCore(b);
  if (!left || !right) return false;
  return left === right || squash(left) === squash(right);
}

/**
 * The catalogue car a book's model name means, by the same three steps the family match uses (BU-ENG-06), first
 * hit wins: the exact name; the book's name without body words against the catalogue's own names ("Every Van" →
 * "Every"); both names without them ("Probox Van & Wagon" → "Probox"). The upload uses it too (BU-ENG-07), so a
 * book Roam matched is never refused at upload for its title's body words. A name is the same model whichever way its
 * words are spaced ("Town Ace" is the catalogue's "Townace", BU-ENG-30).
 */
export function carByModelName<T extends { model: string | null }>(cars: T[], bookModel: string | null | undefined): T | undefined {
  const exact = flatModel(bookModel);
  const core = modelCore(bookModel);
  if (!exact) return undefined;
  return cars.find((car) => sameModelName(car.model, bookModel)) ??
    (core ? cars.find((car) => sameModelName(car.model, core)) : undefined) ??
    (core ? cars.find((car) => sameModelCore(car.model, bookModel)) : undefined);
}

/**
 * The badge names a book's own model lists (BU-ENG-32): "Lite Ace / Town Ace" is written for both badges, and the
 * separators Toyota prints are `/`, `／`, `・` and `&`. A name with no separator is one badge. Spaces and hyphens are
 * not read here: `sameModelName` below already ignores them, so "Lite Ace" is the catalogue's "Liteace".
 */
export function badgeNames(model: string | null | undefined): string[] {
  // NFKC turns the full-width `／` into `/`; the katakana middle dot and `&` stay as they are.
  const text = String(model ?? "").normalize("NFKC").trim();
  if (!text) return [];
  return text
    .split(/[/&・･·]/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/**
 * A second name printed short: "Corolla Axio/Fielder" means the Corolla Fielder. The first name's leading words are put
 * before it, and only a name the catalogue has word for word is taken; anything else stays exactly as printed.
 */
export function badgeInFull(name: string, names: string[], models: Array<string | null | undefined>): string {
  const lead = (names[0] ?? "").split(" ").slice(0, -1);
  if (name === names[0]) return name;
  for (let words = lead.length; words > 0; words -= 1) {
    const full = [...lead.slice(0, words), name].join(" ");
    if (models.some((model) => sameModelName(model, full))) return full;
  }
  return name;
}

/**
 * The catalogue cars a book's own model name means, one per badge it prints and never a badge it does not name
 * (BU-ENG-32): the 2010 Town Ace book prints `ライ トエース／タウンエース`, so it is both the catalogue's Liteace S402M
 * and its Townace S402M. Each badge goes through the same rule as a one-badge book (`carByModelName`), so a name that
 * only differs by spacing still matches, and a single-badge book still finds exactly its own car — never its twin.
 */
export function carsByBookName<T extends { model: string | null }>(cars: T[], bookModel: string | null | undefined): T[] {
  const names = badgeNames(bookModel);
  const found: T[] = [];
  for (const name of names) {
    const left = cars.filter((car) => !found.includes(car));
    const hit = carByModelName(left, name) ?? carByModelName(left, badgeInFull(name, names, left.map((car) => car.model)));
    if (hit) found.push(hit);
  }
  return found;
}

/** Code-like words ("m900", "m910a"): letters and digits together. */
function codeWords(value: string | null | undefined): string[] {
  return flat(value).split(" ").filter((word) => /[a-z]/.test(word) && /\d/.test(word));
}

/** Two chassis codes are the same car when they are equal, or one only adds trailing letters (M900 / M900A). */
export function sameCode(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return long.startsWith(short) && /^[a-z]+$/.test(long.slice(short.length)) && /\d$/.test(short);
}

/** Every chassis code a family's cars carry, plus the codes its platform label names, flattened. */
function familyCodes(family: CatalogueFamily): string[] {
  const codes = new Set<string>();
  for (const car of family.cars ?? []) for (const word of codeWords(car.chassis_code)) codes.add(word);
  for (const word of codeWords(family.label)) codes.add(word);
  return [...codes];
}

type Span = { from: number | null; to: number | null; fromMonth?: number | null; toMonth?: number | null };

/** A year and month as one number of months, so Nov 2018 < Aug 2020. A missing month is Jan at a start, Dec at an end. */
function monthIndex(year: number, month: number | null | undefined, end: boolean): number {
  const m = month != null && month >= 1 && month <= 12 ? month : end ? 12 : 1;
  return year * 12 + (m - 1);
}

/** A book is often printed a little before its cars: up to this many months early still counts. */
const PRINTED_EARLY_MONTHS = 3;

/** A maker makes a new car's book up to this many months before the car is on sale. */
const FILE_BEFORE_SALE_MONTHS = 6;

function spanHolds(span: Span, at: number): boolean {
  if (span.from == null) return false;
  const start = monthIndex(span.from, span.fromMonth, false) - PRINTED_EARLY_MONTHS;
  const end = span.to == null ? Infinity : monthIndex(span.to, span.toMonth, true);
  return at >= start && at <= end;
}

/** The cars a document speaks for, by build month: from its first edition to the end of the catalogue version. */
export type BuiltRun = { from_year: number; from_month: number | null; to_year: number | null; to_month: number | null };

function covers(spans: Span[], year: number): boolean {
  return spans.some((y) => y.from != null && year >= y.from && year <= (y.to ?? 9999));
}

/** True when every family's years share at least one year (one generation, e.g. Roomy 2WD and 4WD). */
function shareAYear(spansByFamily: Span[][]): boolean {
  const known = spansByFamily.map((spans) => spans.filter((y) => y.from != null));
  if (known.some((spans) => !spans.length)) return false;
  const from = Math.max(...known.map((spans) => Math.min(...spans.map((y) => y.from as number))));
  const to = Math.min(...known.map((spans) => Math.max(...spans.map((y) => y.to ?? 9999))));
  return from <= to;
}

export type CatalogueMatch = {
  family: CatalogueFamily | null;
  families: CatalogueFamily[];
  /** Why nothing matched: the car is not in the catalogue, or the document fits several generations of it. */
  problem: "not_in_catalogue" | "several_generations" | null;
  /** The build months the document speaks for, from its first edition and the catalogue. Null when unknown. */
  run: BuiltRun | null;
  /**
   * When nothing settled (BU-ENG-06): the nearest families to the book's own name and codes, for the owner to pick
   * one in the upload row. Never a match by itself, and empty when a family did match.
   */
  close: CatalogueFamily[];
};

/**
 * The run of the versions kept: from the first edition (or the first version's start) to the last version's end.
 *
 * BU-ENG-13. Some catalogue rows give a year and a month; a csv_import row gives years only (the Succeed NCP58G
 * row: 2002 → 2014). A row with no month must never stretch the run past a row that has one in the same year: the
 * run ends at the latest known month of its last year (the 2014-08 Probox vans, never the Succeed row's December
 * 2014, which reached the 2014-09 2nd-gen Probox). Only when no row ending in that year gives a month does the run
 * keep no month (null), which the gate reads as December — as before. The same rule for the start: the earliest
 * known month of the first year, and never later than the book's own first edition proves.
 */
export function runOf(spans: Span[], builtFrom: { year: number; month: number | null } | null): BuiltRun | null {
  const known = spans.filter((y) => y.from != null);
  if (!known.length) return builtFrom ? { from_year: builtFrom.year, from_month: builtFrom.month, to_year: null, to_month: null } : null;

  // Start: the first year the kept versions start in, and the earliest month any version starting in it gives.
  const fromYear = Math.min(...known.map((y) => y.from as number));
  const fromMonths = known.filter((y) => y.from === fromYear && y.fromMonth != null).map((y) => y.fromMonth as number);
  const firstMonth = fromMonths.length ? Math.min(...fromMonths) : null;

  // End: the last year they end in, and the latest month any version ending in it gives. A still-in-production
  // version keeps the run open, as before.
  const open = known.some((y) => y.to == null);
  const toYear = open ? null : Math.max(...known.map((y) => y.to as number));
  const toMonths = toYear == null ? [] : known.filter((y) => y.to === toYear && y.toMonth != null).map((y) => y.toMonth as number);
  const lastMonth = toMonths.length ? Math.max(...toMonths) : null;

  // A book printed after its first car starts from the printing; a book printed a little before it starts from the
  // car. A row with no month must not narrow that below what the book's own first-edition date proves.
  let from_year = fromYear;
  let from_month = firstMonth;
  if (builtFrom) {
    const bookAt = monthIndex(builtFrom.year, builtFrom.month, false);
    const spanAt = monthIndex(fromYear, firstMonth, false);
    // A row with no month in the first year is the only thing that made the old start January: the book's own
    // first edition inside that gap proves more than the row does, so it keeps the start it always had.
    const yearOnlyAt = monthIndex(fromYear, null, false);
    const noMonthInYear = known.some((y) => y.from === fromYear && y.fromMonth == null);
    if (bookAt > spanAt || (noMonthInYear && bookAt > yearOnlyAt && bookAt < spanAt)) {
      from_year = builtFrom.year;
      from_month = builtFrom.month;
    }
  }
  return { from_year, from_month, to_year: toYear, to_month: lastMonth };
}

/**
 * The run a book's own edition line proves when no catalogue family matched (BU-ENG-29). `matchCatalogueFamily` can
 * only build a run from a family's versions, so a book whose car is not in the catalogue had none — and lost the month
 * of its first edition even when it printed one. This is that run: from the book's first edition (初版, or the newer
 * Toyota back cover's "Printed in Japan 01-2605" line, which the reader answers as 2026-05), else from the date the
 * book prints. Open-ended ("– now") and null when the book prints no date at all: never this year, never a guess.
 */
export function bookOwnRun(answer: { first_edition_date: string | null; printed_date: string | null }): BuiltRun | null {
  for (const date of [answer.first_edition_date, answer.printed_date]) {
    const match = String(date ?? "").trim().match(/^(\d{4})(?:-(\d{1,2}))?/);
    if (!match) continue;
    const year = Number(match[1]);
    if (!year) continue;
    const month = match[2] ? Number(match[2]) : null;
    return {
      from_year: year,
      from_month: month != null && month >= 1 && month <= 12 ? month : null,
      to_year: null,
      to_month: null,
    };
  }
  return null;
}

/**
 * R8-02: what a book that prints no model code and no date still gives, for the car matcher alone. A Honda book prints
 * none of the three things the matcher used to narrow by, so every Fit book stopped on "pick one"; these clues pick the
 * generation instead. None of them is ever the book's build start, its edition date or its run.
 */
export type BookClues = {
  /** The PDF file's own CreationDate ("2014-05"): the generation the book was made in. */
  fileMade?: { year: number; month: number | null } | null;
  /** Every 排気量 figure the book's specification pages print, in cc. */
  engineCc?: number[] | null;
  /** The book's own powertrain kind, as the browser proves it (ice / hev / phev / mhev / erev / bev / fcev). */
  powertrain?: string | null;
  /** The fuel the book's own fuel table names, in the catalogue's words (petrol / diesel / cng …). */
  fuel?: string | null;
  /** The date the book prints of itself (`printed_date`): a book that prints one never uses the clues below. */
  printedDate?: string | null;
};

/** How near a catalogue car's 排気量 may be to a figure the book prints: 1,317 and 1,339 are different engines. */
const ENGINE_CC_TOLERANCE = 10;

/** "2014-05" (the browser's `file_made`) as a year and month; null when it is not a real year and month. */
export function parseFileMade(value: unknown): { year: number; month: number | null } | null {
  const match = String(value ?? "").trim().match(/^(\d{4})(?:-(\d{1,2}))?/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = match[2] ? Number(match[2]) : null;
  if (year < 1980 || year > 2100) return null;
  if (month != null && (month < 1 || month > 12)) return null;
  return { year, month };
}

/**
 * The book's fuel in the catalogue's derived words, or null when the catalogue keeps none for it (LPG). An `ice` book
 * whose fuel table was not read is a petrol book: the browser answers `ice` without one only from the unleaded petrol
 * the book prints, and a diesel book always carries its own fuel word.
 */
function bookFuel(fuel: string | null | undefined, kind: Powertrain | null): string | null {
  const word = String(fuel ?? "").trim().toLowerCase();
  if (!word) return kind === "ice" ? "petrol" : null;
  if (/diesel/.test(word)) return "diesel";
  if (/petrol/.test(word)) return "petrol";
  if (/hydrogen/.test(word)) return "hydrogen";
  return /cng/.test(word) ? "cng" : null;
}

/**
 * Whether a catalogue car is the book's car by its engine: its 排気量 within 10 cc of a figure the book prints, and
 * its powertrain and fuel the book's own. A car whose powertrain is not known is never kept on a guess — a quiet book's
 * generation is picked by facts, not by hope.
 *
 * The powertrain is the catalogue's own derived column, compared family for family, exactly as the placement gate does
 * (`gateCovers`). The matcher used to read the free words of `engine_type` instead, so the two disagreed: a petrol car
 * typed "Turbo" was no petrol car (the CR-V RW1), and a fuel-cell book, whose kind it did not know, matched by date
 * alone and landed on a hybrid.
 */
function carFitsBookEngine(
  car: { engine_displacement_cc?: number | null; powertrain?: string | null; fuel?: string | null },
  engineCc: number[],
  kind: Powertrain | null,
  fuel: string | null,
): boolean {
  if (kind && toPowertrain(car.powertrain) !== kind) return false;
  if (fuel && String(car.fuel ?? "").trim().toLowerCase() !== fuel) return false;
  if (engineCc.length) {
    const cc = car.engine_displacement_cc == null ? null : Number(car.engine_displacement_cc);
    if (cc == null || !engineCc.some((wanted) => Math.abs(wanted - cc) <= ENGINE_CC_TOLERANCE)) return false;
  }
  return true;
}

/**
 * R8-05b: the book's `{ pdf page → cc }` map, as the browser sends it. Only a real page of this PDF and a real engine
 * size (49–20,000 cc) are kept, at most 60 pages, and a map with nothing in it is null (a book with no such pages —
 * every Toyota book — narrows nothing). The map is never a build start, an edition or a run: the car matcher never reads
 * it, and only placement uses it.
 */
export function parsePageEngineCc(value: unknown, pageCount: number): Record<string, number> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const page = Number(key);
    const cc = Number(raw);
    if (!Number.isInteger(page) || page < 1 || page > pageCount) continue;
    if (!Number.isFinite(cc) || cc < 49 || cc > 20000) continue;
    out[String(page)] = cc;
    if (Object.keys(out).length >= 60) break;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * R9-2: the book's own facts, as the browser read them (`readBookFacts` in
 * apps/admin/src/components/admin/maintenance-master/manuals/bookFacts.ts). Every fact is
 * `{ value, pdf_page, rule, sure }`. The server reads only the values it needs, and validates them the way it validated
 * the browser's own numbers before — a client that sends no facts (an older one) is read exactly as it was.
 */
function factValue(facts: unknown, name: string): unknown {
  if (!facts || typeof facts !== "object") return undefined;
  const one = (facts as Record<string, unknown>)[name];
  if (!one || typeof one !== "object") return undefined;
  return "value" in (one as Record<string, unknown>) ? (one as Record<string, unknown>).value : undefined;
}

/**
 * R9-2: what a book that prints no model code and no date gives, read from the book's facts instead of a second copy of
 * the same numbers on the body (R8-02's clues). Null when the client sent no facts.
 */
export function cluesFromBookFacts(facts: unknown): BookClues | null {
  if (!facts || typeof facts !== "object") return null;
  const made = factValue(facts, "file_made");
  const fileMade = typeof made === "string" ? parseFileMade(made) : null;
  const ccs = factValue(facts, "engine_cc");
  const engineCc = (Array.isArray(ccs) ? ccs : [])
    .map((cc) => Number(cc))
    .filter((cc) => Number.isFinite(cc) && cc >= 49 && cc <= 20000)
    .slice(0, 12);
  // The clue the matcher narrows by (R8-02); the proof is read too, for a book whose clue the browser could not give.
  const clue = String(factValue(facts, "powertrain_clue") ?? "").trim().toLowerCase();
  const proof = factValue(facts, "powertrain");
  const proofKind = proof && typeof proof === "object" ? String((proof as { kind?: unknown }).kind ?? "").trim().toLowerCase() : "";
  const powertrain = (clue || proofKind) || null;
  const table = factValue(facts, "fuel");
  const fuel = table && typeof table === "object" ? String((table as { fuel_type?: unknown }).fuel_type ?? "").trim() || null : null;
  return { fileMade, engineCc, powertrain, fuel };
}

/**
 * R9-2: the book's `{ pdf page → cc }` map from its facts (R8-05b), validated by `parsePageEngineCc`'s own rules — only a
 * real page of this PDF and a real engine size are kept.
 */
export function pageEngineCcFromBookFacts(facts: unknown, pageCount: number): Record<string, number> | null {
  if (!facts || typeof facts !== "object") return null;
  return parsePageEngineCc(factValue(facts, "page_engine_cc"), pageCount);
}

/**
 * R9-3: the specifications pages' own grade and size, read from the facts' `grades` fact (the same record
 * `pageEngineCcFromBookFacts` reads for the page → size map). Only a real page and a printed grade are kept; null
 * `cc` stays null (a grade page that prints no size). Empty when the client sent no facts.
 */
export function gradesFromBookFacts(facts: unknown): Array<{ pdf_page: number; grade: string; cc: number | null }> {
  if (!facts || typeof facts !== "object") return [];
  const raw = factValue(facts, "grades");
  if (!Array.isArray(raw)) return [];
  const out: Array<{ pdf_page: number; grade: string; cc: number | null }> = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const one = item as Record<string, unknown>;
    const page = Number(one.pdf_page);
    const grade = String(one.grade ?? "").trim();
    if (!Number.isInteger(page) || page < 1 || !grade) continue;
    const cc = one.cc == null ? null : Number(one.cc);
    out.push({
      pdf_page: page,
      grade: grade.slice(0, 40),
      cc: cc != null && Number.isFinite(cc) && cc >= 49 && cc <= 20000 ? cc : null,
    });
    if (out.length >= 60) break;
  }
  return out;
}

/** Whether the book's cars have an oil monitor, as `maintenance_manual.oil_monitor` keeps it. Anything else is unknown. */
function oilMonitorFromBookFacts(facts: unknown, pageCount: number): { value: string | null; page: number | null } {
  const value = String(factValue(facts, "oil_monitor") ?? "");
  if (value === "none") return { value, page: null };
  const page = Number((facts as { oil_monitor?: { pdf_page?: unknown } }).oil_monitor?.pdf_page);
  if (!["every_car", "some_cars"].includes(value) || !Number.isInteger(page) || page < 1 || page > pageCount) return { value: null, page: null };
  return { value, page };
}

/**
 * R9-2: the columns `upload-url` writes from the facts — the powertrain the book proves (else a quiet book's clue, R8-05h),
 * its 型式 codes and its `{ pdf page → cc }` map — with the same limits every other reader of those values applies.
 * Null when the client sent no facts.
 */
export type FactsColumns = {
  powertrain: string | null;
  modelCodes: string[] | null;
  engineCodes: string[] | null;
  pageEngineCc: Record<string, number> | null;
  /** `every_car` / `some_cars` / `none`, and the PDF page that proves it; null when the book does not say. */
  oilMonitor: { value: string | null; page: number | null };
};

export function columnsFromBookFacts(facts: unknown, pageCount: number): FactsColumns | null {
  if (!facts || typeof facts !== "object") return null;
  const codesOf = (name: string): string[] | null => {
    const raw = factValue(facts, name);
    if (!Array.isArray(raw)) return null;
    return [...new Set(raw.map((code) => String(code ?? "").trim().toUpperCase()).filter(Boolean))].slice(0, 40);
  };
  const modelCodes = codesOf("model_codes");
  const engineCodes = codesOf("engine_codes");
  const powertrainFact = factValue(facts, "powertrain");
  const proved = Boolean(
    powertrainFact && typeof powertrainFact === "object" && (powertrainFact as { proved?: unknown }).proved,
  );
  const proofKind = powertrainFact && typeof powertrainFact === "object"
    ? String((powertrainFact as { kind?: unknown }).kind ?? "").trim().toLowerCase()
    : "";
  const clue = String(factValue(facts, "powertrain_clue") ?? "").trim().toLowerCase();
  // R8-05h: the proof when the book gives one; else the clue, and only for a book that prints no 型式 code and no engine
  // code (every Honda book). A book that prints codes keeps the proof alone.
  const wanted = proved ? proofKind : (modelCodes?.length || engineCodes?.length) ? "" : (proofKind || clue);
  const powertrain = ["ice", "mhev", "hev", "phev", "erev", "bev", "fcev"].includes(wanted) ? wanted : null;
  return {
    powertrain,
    modelCodes,
    engineCodes,
    pageEngineCc: parsePageEngineCc(factValue(facts, "page_engine_cc"), pageCount),
    oilMonitor: oilMonitorFromBookFacts(facts, pageCount),
  };
}

/**
 * R9-2: the record saved in `maintenance_manual.identified` at upload — the versioned facts and the identify answer the
 * owner checked. Null when the client sent no facts (an older client), so the column keeps its old (empty) value.
 */
export function identifiedRecord(facts: unknown, answer: unknown): Record<string, unknown> | null {
  if (!facts || typeof facts !== "object") return null;
  return {
    v: 1,
    facts,
    identify_answer: answer && typeof answer === "object" ? answer : null,
  };
}

/** The plain words a file that is not a car manual is refused with, when no book gave its own reason. */
export const NOT_A_MANUAL_MESSAGE =
  "This file is not a car maker's owner's manual or maintenance schedule. It holds no maintenance values, so Roam does not add it to your library.";

/**
 * What the BOOK's OWN facts say it is, when they say it is not a book to read: a navigation / multimedia manual
 * (BU-ENG-23) or a file that is not a car manual at all (owner, 4 Dec). Read from the facts the browser sends on
 * `/upload-url` and `/scope-preview`, so the server never trusts a body that says `owners_manual` over the book itself.
 * Null for a real owner's manual, a maintenance schedule, an older client that sends no facts, and facts that carry
 * neither fact. The navigation fact is checked first: BU-ENG-23 keeps its own answer.
 */
export function bookKindFromBookFacts(
  facts: unknown,
): { kind: "navigation" | "not_a_manual"; reason: string | null } | null {
  if (!facts || typeof facts !== "object") return null;
  if (factValue(facts, "navigation") === true) return { kind: "navigation", reason: null };
  const notManual = factValue(facts, "not_a_manual");
  if (!notManual || typeof notManual !== "object") return null;
  const reason = String((notManual as { reason?: unknown }).reason ?? "").trim();
  return { kind: "not_a_manual", reason: reason || null };
}

/**
 * R8-05b: whether the book covers every engine of the cars it matched. A Honda Fit book for two engines prints
 * `仕様：13G` 排気量 1,317 and `仕様：15XL` 排気量 1,496, and the catalogue's GK3 is 1,317 while GK5 is 1,496: every
 * matched car's own size is one the book prints, so there is no engine to choose and the check screen never asks.
 * Two facts are required beyond that, and both fail closed:
 * - two or more matched cars: one car is never a "Choose one" question;
 * - every matched car's `engine_displacement_cc` known and within 10 cc of a printed figure: a car the catalogue gives
 *   no size is never counted as covered;
 * with no 排気量 figure printed by the book, nothing is covered (a book that prints no size never answers this).
 */
export function engineCoversEveryCars(families: CatalogueFamily[], engineCc: number[] | null | undefined): boolean {
  const wanted = (engineCc ?? []).map((cc) => Number(cc)).filter((cc) => Number.isFinite(cc) && cc > 0);
  if (!wanted.length) return false;
  const cars = families.flatMap((family) => family.cars ?? []);
  if (cars.length < 2) return false;
  return cars.every((car) => {
    const cc = car.engine_displacement_cc == null ? null : Number(car.engine_displacement_cc);
    return cc != null && Number.isFinite(cc) && wanted.some((printed) => Math.abs(printed - cc) <= ENGINE_CC_TOLERANCE);
  });
}

/** The month a family's cars last ended in; null while one of them runs on (a still-built car has no last end). */
function lastEndMonth(years: Span[]): number | null {
  const ends = years
    .filter((span) => span.from != null && span.to != null)
    .map((span) => monthIndex(span.to as number, span.toMonth, true));
  return ends.length ? Math.max(...ends) : null;
}

/**
 * Every catalogue family a document is for. Nothing is guessed, so a document is never put on the wrong car:
 * - the make and the model must both be the catalogue's, word for word ("Roomy (Japan)" is "Roomy"). A model that is
 *   only a body word is still a name (Aixam "Coupe", "Crossover"): the exact name is tried first, and only the two
 *   fallbacks use the body-word-free core. The body words a book prints in its title ("Van", "Wagon", "Van &
 *   Wagon", "Hatchback", "Sedan") are left out of both names, so a "Probox Van & Wagon" book finds the Probox; a
 *   model word ("Axio", "Fielder") is never ignored, so a Corolla manual is never a Corolla Axio or Fielder one
 *   (BU-ENG-06);
 * - the chassis codes the document prints settle the family when its name does not: a 2010 Probox Van & Wagon
 *   book prints NCP58G / NCP59G, which the catalogue keeps under "Succeed", so that book is for both families
 *   (BU-ENG-06). A code adds a family only when it is a car's own code, whole (ZRE21 is never ZRE210, NZE164 is
 *   never NZE164G), under the book's own maker; a code no family carries still means a car not in the catalogue;
 * - the document's model year must fall inside the years of that car in the family. A 2020 Corolla manual is
 *   never put on the 2000 Corolla;
 * - a book that prints **no** model code and **no** date of its own (every Honda book measured) is settled by the
 *   clues it does give — the date its file was made, its 排気量 figures and its petrol / hybrid kind (R8-02). Every
 *   other book keeps the answer it always had;
 * - families still left must be one generation (Roomy 2WD and 4WD); otherwise Roam can't tell which, and
 *   nothing is matched — but the families are returned as `close`, for the owner to pick one.
 */
export function matchCatalogueFamily(
  families: CatalogueFamily[],
  make: string | null,
  model: string | null,
  modelCodes: string[] = [],
  modelYear: number | null = null,
  /** The first-edition date: the cars it speaks for were built from then. Beats the model year when known. */
  builtFrom: { year: number; month: number | null } | null = null,
  /** R8-02: what a book that prints no code and no date still gives. Read only then; never a build start or a run. */
  clues: BookClues = {},
): CatalogueMatch {
  const none = (problem: CatalogueMatch["problem"]): CatalogueMatch => ({ family: null, families: [], problem, run: null, close: [] });
  const wantedMake = flat(make);
  // The exact name is what step 1 compares: a model that is only body words (live: Aixam "Coupe", "Crossover") is
  // still a name, and the body-word-free core is empty for it, so the guard must never be the core (BU-ENG-16).
  const exactModel = flatModel(model);
  if (!wantedMake || !exactModel) return none("not_in_catalogue");

  const carsOf = (family: CatalogueFamily) =>
    family.cars?.length
      ? family.cars
      : [{
        make: family.make,
        model: family.model,
        chassis_code: null,
        engine_displacement_cc: null,
        powertrain: null,
        fuel: null,
        years: family.years,
      }];

  // Make and model, word for word. The exact name wins; the body words are only left out when no car has the
  // exact name, because the catalogue keeps some body words as separate cars (Suzuki Every / Every Wagon, Mazda
  // Flair / Flair Wagon / Flair Crossover): a "Suzuki Every Wagon" book is never put on the Every van. The years kept
  // are those of the cars that matched, not the whole family's.
  // Only those cars speak for the book from here on: a family can hold another model under the same code (the GM6 is
  // the Grace and the City), and its engine, name and years are never the book's.
  type Car = ReturnType<typeof carsOf>[number];
  type Hit = { family: CatalogueFamily; cars: Car[]; years: Span[] };
  const byName = (same: (carModel: string | null | undefined) => boolean) => {
    const out: Hit[] = [];
    for (const family of families) {
      // Each catalogue car with its OWN years. The family-wide years also hold its sister cars (the 4WD family's
      // Tank runs to 2022), so they are used only for a family that lists no cars.
      const hits = carsOf(family).filter((car) => flat(car.make) === wantedMake && same(car.model));
      if (hits.length) out.push({ family, cars: hits, years: hits.flatMap((car) => car.years ?? family.years) });
    }
    return out;
  };
  // Then the book's name without its body words against the catalogue's own names ("Every Van" → the "Every"),
  // and only then both names without them ("Probox Van & Wagon" → "Probox"). Both need a core: a name made only of
  // body words has none, and an empty core must never match every other such name.
  const byBookName = (name: string | null) => {
    const core = modelCore(name);
    let found = byName((carModel) => sameModelName(carModel, name));
    if (!found.length && core) found = byName((carModel) => sameModelName(carModel, core));
    if (!found.length && core) found = byName((carModel) => sameModelCore(carModel, name));
    return found;
  };
  let rows = byBookName(model);
  // A booklet that names two cars ("Tank/Roomy") is for both: each name goes through the very same three steps, the rule
  // the upload already saves it by (`carsByBookName`). Only when the catalogue has no car under the whole name, so a
  // one-name book, and a name the catalogue keeps whole, read exactly as before.
  const names = badgeNames(model);
  let twoNames = false;
  if (!rows.length && names.length > 1) {
    const models = families.flatMap((family) => carsOf(family).filter((car) => flat(car.make) === wantedMake).map((car) => car.model));
    for (const name of names) {
      const own = byBookName(name);
      for (const hit of own.length ? own : byBookName(badgeInFull(name, names, models))) {
        const have = rows.find((row) => row.family.platform_id === hit.family.platform_id);
        if (have) {
          have.cars.push(...hit.cars);
          have.years.push(...hit.years);
        } else rows.push({ family: hit.family, cars: [...hit.cars], years: [...hit.years] });
      }
    }
    twoNames = rows.length > 0;
  }

  // The chassis codes the document prints settle the family too: a family whose car carries one of those codes is
  // the document's car even when its model name is Toyota's other name for it (Probox wagon / Succeed). The code
  // must be the car's own, whole, and the car must be the book's make; a different model's codes are not its own.
  const docCodes = modelCodes.flatMap((code) => codeWords(code));
  if (docCodes.length) {
    for (const family of families) {
      if (rows.some((row) => row.family.platform_id === family.platform_id)) continue;
      const hits = carsOf(family).filter(
        (car) => flat(car.make) === wantedMake && codeWords(car.chassis_code).some((code) => docCodes.includes(code)),
      );
      if (hits.length) rows.push({ family, cars: hits, years: hits.flatMap((car) => car.years ?? family.years) });
    }
  }
  if (!rows.length) return { ...none("not_in_catalogue"), close: closeFamilies(families, make, model, modelCodes) };

  // Chassis codes printed in the document: keep only the families that carry one. Families whose label carries no
  // code can't be told apart by code; families with a different code are dropped.
  if (docCodes.length) {
    const agree = rows.filter((row) => familyCodes(row.family).some((fc) => docCodes.some((dc) => sameCode(fc, dc))));
    rows = agree.length ? agree : rows.filter((row) => !familyCodes(row.family).length);
    if (!rows.length) return { ...none("not_in_catalogue"), close: closeFamilies(families, make, model, modelCodes) };
  }

  // R8-02: a book that prints no model code and no date of its own — every Honda book measured — leaves the
  // generations of its model indistinguishable, and nothing above narrowed them. Two clues the book does give settle
  // them, and only then:
  //   1. the date its FILE was made (the PDF's own CreationDate) picks the generation: the families whose car years
  //      hold it; when none does, the ones that ended last before it;
  //   2. the 排気量 figures its specification pages print (±10 cc) and whether it is the petrol or the hybrid car pick
  //      the cars left inside that generation: one generation left is the answer, none is "not in the catalogue",
  //      several still asks (as today).
  // `file_made` only picks the generation: it is never the build start, never the book's edition and never its run. A
  // book that prints a code or a date never comes here — it keeps the answer it always had, and the book outranks the
  // file: a year the book prints (model_year) is never overruled by the date the file was made.
  const quietBook = !twoNames && !docCodes.length && builtFrom == null && modelYear == null && !String(clues.printedDate ?? "").trim();
  const fileMadeAt = quietBook && clues.fileMade
    ? monthIndex(clues.fileMade.year, clues.fileMade.month ?? null, false)
    : null;
  if (fileMadeAt != null) {
    // R8-05a: a car added from a book carries no years, so no date picks it. Its family is tried only after the dated
    // generations have failed the engine test, never beside them: a new no-year car must never compete with a dated
    // generation, but its own book must still find it.
    const spansOf = (row: Hit): Span[] =>
      row.family.cars?.length ? row.cars.flatMap((car) => car.years ?? []) : row.family.years;
    const noYears = (row: Hit): boolean => {
      const spans = spansOf(row);
      return !spans.length || spans.every((span) => span.from == null);
    };
    const undated = rows.filter(noYears);
    const dated = rows.filter((row) => !noYears(row));
    const holding = dated.filter((row) => row.years.some((span) => spanHolds(span, fileMadeAt)));
    let primary: Hit[];
    if (holding.length) {
      primary = holding;
    } else {
      // Made after the last generation ended: the one that ended last before the file is the generation it is for.
      const ended = dated
        .map((row) => ({ row, end: lastEndMonth(row.years) }))
        .filter((entry) => entry.end != null && (entry.end as number) < fileMadeAt);
      if (ended.length) {
        const latest = Math.max(...ended.map((entry) => entry.end as number));
        primary = ended.filter((entry) => entry.end === latest).map((entry) => entry.row);
      } else {
        primary = dated.length ? dated : undated;
      }
    }
    const kind = toPowertrain(clues.powertrain);
    const fuel = bookFuel(clues.fuel, kind);
    const engineCc = (clues.engineCc ?? []).filter((cc) => Number.isFinite(cc) && cc > 0);
    if (kind || fuel || engineCc.length) {
      const engineFit = (list: Hit[]): Hit[] =>
        list
          .map((row) => {
            const cars = row.cars.filter((car) => carFitsBookEngine(car, engineCc, kind, fuel));
            return cars.length ? { family: row.family, cars, years: cars.flatMap((car) => car.years ?? row.family.years) } : null;
          })
          .filter((row): row is Hit => row != null);
      // A maker prints the book before the car is on sale (the Feb 2026 CR-V's file was made in Sep 2025). When no
      // generation on sale that month has the book's engine, the one that starts within the next six months is the
      // book's, before any that had already ended.
      const onSale = holding.length ? engineFit(primary) : [];
      const coming = onSale.length ? [] : engineFit(dated.filter((row) => row.years.some((span) => {
        const start = span.from == null ? null : monthIndex(span.from, span.fromMonth, false);
        return start != null && start > fileMadeAt && start <= fileMadeAt + FILE_BEFORE_SALE_MONTHS;
      })));
      const fitted = onSale.length ? onSale : coming.length ? coming : holding.length ? [] : engineFit(primary);
      // The no-year family is only the last resort: the dated generations gave no engine match.
      const undatedFit = primary === undated ? [] : engineFit(undated);
      rows = fitted.length ? fitted : undatedFit;
    } else {
      rows = primary;
    }
    if (!rows.length) return { ...none("not_in_catalogue"), close: closeFamilies(families, make, model, modelCodes) };
  } else if (builtFrom) {
    // When the cars were built: the first-edition month when the book prints it. Only the versions that hold it are
    // kept (Nov 2018 is the Nov 2016 – Aug 2020 Roomy, never the Sep 2020 one).
    const at = monthIndex(builtFrom.year, builtFrom.month, false);
    const kept = rows
      .map((row) => ({ ...row, years: row.years.filter((span) => spanHolds(span, at)) }))
      .filter((row) => row.years.length);
    // A named car is never "not in your catalogue" because of a date: the owner sees its versions and why none fits.
    rows = kept.length || !twoNames ? kept : rows;
    if (!rows.length) return { ...none("not_in_catalogue"), close: closeFamilies(families, make, model, modelCodes) };
  } else if (modelYear != null) {
    const kept = rows
      .map((row) => ({ ...row, years: row.years.filter((span) => covers([span], modelYear)) }))
      .filter((row) => row.years.length);
    rows = kept.length || !twoNames ? kept : rows;
    if (!rows.length) return { ...none("not_in_catalogue"), close: closeFamilies(families, make, model, modelCodes) };
  }

  // Two names are settled version by version (maintenance_manual_car_choice.ts), so several generations is no dead end.
  if (!twoNames && rows.length > 1 && !shareAYear(rows.map((row) => row.years))) {
    // The document's own name is the catalogue's, but more than one generation of it could be meant: the owner
    // picks one. These are the generations, not near misses.
    return { ...none("several_generations"), close: rows.map((row) => row.family) };
  }

  // A family is named by the book's own car, never by the other model that shares its code.
  const winners = rows.map((row) =>
    row.cars.some((car) => flat(car.model) === flat(row.family.model)) ? row.family : { ...row.family, make: row.cars[0].make, model: row.cars[0].model }
  )
    .sort((a, b) => String(a.label ?? a.name).localeCompare(String(b.label ?? b.name)));
  // R8-05h: a quiet book (no code, no date) that the file date settled keeps its cars' own months too. Without them a
  // GK Fit book ran 2013 – 2020 by years alone, so the Feb 2020 GR cars counted as inside it and took its figures. The
  // run is still the cars' own (Sep 2013 – Jan 2020), never the file date.
  const kept = builtFrom || modelYear != null || fileMadeAt != null ? rows.flatMap((row) => row.years) : [];
  return {
    family: winners.length === 1 ? winners[0] : null,
    families: winners,
    problem: null,
    run: kept.length || builtFrom ? runOf(kept, builtFrom) : null,
    close: [],
  };
}

/** One model code a Toyota note is for, and the build months the note speaks for (months as `monthIndex`; null = no limit). */
export type ListedCar = { code: string; from: number | null; until: number | null };

/**
 * The model codes Toyota's own list gives a maintenance note, found by the note's file name. The notes print no code,
 * so nothing on their pages says which cars they are for. Null for any other file, for a note newer than the saved
 * list, and when the day the note prints is not the one in its name (then it is some other file under that name).
 */
export function listedCarsOf(
  book: { fileName: string; make: string | null; docType: string | null; printedDate: string | null },
  list: Record<string, string> = TOYOTA_NOTE_LIST,
): ListedCar[] | null {
  if (flat(book.make) !== "toyota" || book.docType !== "schedule") return null;
  // A second download is saved as "… (1).pdf"; "crown(220)" is part of Toyota's own name.
  const key = /^maintenancelist_(\d{4}.*?)(?:\s+\(\d+\))?\.pdf$/i.exec(book.fileName.trim())?.[1]?.toLowerCase();
  const row = key && Object.hasOwn(list, key) ? list[key] : null;
  if (!key || !row) return null;
  const printed = /^(\d{4})-(\d{2})/.exec(String(book.printedDate ?? ""));
  if (printed && printed[1].slice(2) + printed[2] !== key.slice(0, 4)) return null;
  const month = (value: string) => (value ? monthIndex(Number(value.slice(0, 4)), Number(value.slice(4)), false) : null);
  return row.split(" ").map((item) => {
    const [code, months] = item.split(":");
    const [from, until] = months.split("-");
    return { code, from: month(from), until: month(until) };
  });
}

const firstMonth = (span: Span) => (span.from == null ? -Infinity : monthIndex(span.from, span.fromMonth, false));
const lastMonth = (span: Span) => (span.to == null ? Infinity : monthIndex(span.to, span.toMonth, true));

/** Whether a version was built in the months a note speaks for. One with no dates is not ruled out. */
export function builtInListedMonths(span: Span, listed: { from: number | null; until: number | null }): boolean {
  return lastMonth(span) >= (listed.from ?? -Infinity) && firstMonth(span) < (listed.until ?? Infinity);
}

/**
 * The families of a note whose cars the maker lists: the cars of the note's own name that carry a listed code and were
 * built in its months. The day the note was printed never decides (a car that ended before it is still on the list), and
 * a car that only shares the name is never taken, hidden or not. A version of another country is not the note's either: a
 * European C-HR dated "2016–2023" stretched an October 2020 note back over the cars the June note is for.
 */
export function matchListedCars(
  families: CatalogueFamily[],
  make: string | null,
  model: string | null,
  listed: ListedCar[],
  market: string | null = null,
): CatalogueMatch {
  const country = toMarket(market);
  const hitsBy = (same: typeof sameModelName) =>
    families.flatMap((family) => {
      const spans = (family.cars ?? [])
        .filter((car) => flat(car.make) === flat(make) && same(car.model, model))
        .flatMap((car) => {
          const own = listed.filter((one) => codeWords(car.chassis_code).some((code) => sameCode(code, flat(one.code))));
          return own.flatMap(({ from, until }) =>
            (car.years ?? [])
              .filter((span) => !country || !toMarket(span.market) || toMarket(span.market) === country)
              .filter((span) => builtInListedMonths(span, { from, until }))
              // The next note takes over in its own month, so this one's run ends the month before.
              .map((span): Span => until == null || lastMonth(span) < until
                ? span
                : { ...span, to: Math.floor((until - 1) / 12), toMonth: ((until - 1) % 12) + 1 })
          );
        });
      return spans.length ? [{ family, spans }] : [];
    });
  const exact = hitsBy(sameModelName);
  const hits = (exact.length ? exact : hitsBy(sameModelCore))
    .sort((a, b) => String(a.family.label ?? a.family.name).localeCompare(String(b.family.label ?? b.family.name)));
  if (!hits.length) {
    return { family: null, families: [], problem: "not_in_catalogue", run: null, close: closeFamilies(families, make, model, listed.map((one) => one.code)) };
  }
  return {
    family: hits.length === 1 ? hits[0].family : null,
    families: hits.map((hit) => ({ ...hit.family, make, model: hit.family.cars?.find((car) => sameModelName(car.model, model))?.model ?? hit.family.model })),
    problem: null,
    run: runOf(hits.flatMap((hit) => hit.spans), null),
    close: [],
  };
}

/**
 * The nearest families to a book Roam could not place (BU-ENG-06), offered as picks in the upload row: same maker,
 * and either the model's own name (a Probox book for "Probox Van & Wagon") or a printed chassis code the family's
 * cars carry (NCP58G under Succeed). Never a different maker, and never a match by itself: the owner picks one.
 */
function closeFamilies(
  families: CatalogueFamily[],
  make: string | null,
  model: string | null,
  modelCodes: string[],
): CatalogueFamily[] {
  const wantedMake = flat(make);
  if (!wantedMake) return [];
  // The exact name scores too: a model that is only a body word ("Coupe") has no core to compare (BU-ENG-16).
  const exactModel = flatModel(model);
  const wantedModel = modelCore(model);
  const wantedWords = new Set(wantedModel.split(" ").filter(Boolean));
  const docCodes = modelCodes.flatMap((code) => codeWords(code));
  const scored: Array<{ family: CatalogueFamily; score: number }> = [];
  for (const family of families) {
    const cars = family.cars?.length ? family.cars : [{ make: family.make, model: family.model, chassis_code: null, years: family.years }];
    const codes = familyCodes(family);
    let best = 0;
    for (const car of cars) {
      if (flat(car.make) !== wantedMake) continue;
      const carModel = modelCore(car.model);
      const carWords = new Set(carModel.split(" ").filter(Boolean));
      // Every word of the shorter model name is in the longer one ("probox" ⊂ "probox van wagon").
      const sharesWords = wantedWords.size > 0 && carWords.size > 0 &&
        ([...carWords].every((word) => wantedWords.has(word)) || [...wantedWords].every((word) => carWords.has(word)));
      const sharesCode = docCodes.some((code) => codes.includes(code));
      const score = (exactModel && sameModelName(car.model, model) ? 3 : 0) +
        (wantedModel && sameModelCore(car.model, model) ? 3 : 0) + (sharesWords ? 2 : 0) + (sharesCode ? 1 : 0);
      if (score > best) best = score;
    }
    if (best) scored.push({ family, score: best });
  }
  return scored
    .sort((a, b) => b.score - a.score || String(a.family.label ?? a.family.name).localeCompare(String(b.family.label ?? b.family.name)))
    .slice(0, 6)
    .map((row) => row.family);
}

/**
 * Which model years a dated document covers, from the catalogue's own version years. The printed year must fall
 * inside a version's range; the document then covers that version's whole range. A June 2021 sheet is the
 * 2020-on cars, never the 2016-2020 ones, and never "every year the model was made".
 */
export function chooseYears(
  printedDate: string | null,
  years: Array<{ from: number | null; to: number | null }>,
): { year_from: number | null; year_to: number | null; fromPrintedDate: boolean } {
  const printedYear = printedDate && /^\d{4}/.test(printedDate) ? Number(printedDate.slice(0, 4)) : null;
  const clean = years.filter((y) => y && (y.from != null || y.to != null));
  if (!clean.length) {
    return { year_from: printedYear, year_to: null, fromPrintedDate: printedYear != null };
  }

  if (printedYear != null) {
    const covering = clean.filter((y) => {
      const from = y.from ?? 0;
      const to = y.to ?? 9999;
      return printedYear >= from && printedYear <= to;
    });
    if (covering.length) {
      const from = Math.min(...covering.map((y) => y.from ?? printedYear));
      // An open end wins: a document for a car still in production speaks for every later year.
      const hasOpenEnd = covering.some((y) => y.to == null);
      const to = hasOpenEnd ? null : Math.max(...covering.map((y) => y.to as number));
      return { year_from: from, year_to: to, fromPrintedDate: false };
    }
  }

  const from = Math.min(...clean.map((y) => y.from ?? 0));
  const hasOpenEnd = clean.some((y) => y.to == null);
  const to = hasOpenEnd ? null : Math.max(...clean.map((y) => y.to as number));
  return { year_from: from || null, year_to: to, fromPrintedDate: false };
}

/** printed page = PDF page - offset. Every page a person sees comes through here. */
export function printedPage(pdfPage: number, pageOffset: number | null | undefined): number {
  return Number(pdfPage) - Number(pageOffset ?? 0);
}

/**
 * The printed page, or null when the PDF page has no number printed on it (a book's front matter). Never a
 * negative page: "page -1" is not a page anybody can turn to.
 */
export function printedPageOrNull(pdfPage: number, pageOffset: number | null | undefined): number | null {
  const printed = printedPage(pdfPage, pageOffset);
  return printed > 0 ? printed : null;
}

/**
 * The page offset counted from the book itself: most pages start (or end) with their printed number, so
 * PDF page − printed number is the same on hundreds of pages. Null when the book does not show it clearly
 * (fewer than 20 pages agree, or no one gap wins at least half the votes); then the reader's answer stands.
 */
export function offsetFromPageHeads(heads: IdentifyPageText[]): number | null {
  const votes = new Map<number, number>();
  let total = 0;
  for (const head of heads) {
    const words = String(head.text ?? "").trim().split(/\s+/);
    const candidates = new Set<number>();
    for (const word of [words[0], words[words.length - 1]]) {
      if (word && /^\d{1,4}$/.test(word)) candidates.add(Number(word));
    }
    for (const printed of candidates) {
      const gap = head.pdf_page - printed;
      if (gap < 0 || gap > 50) continue;
      votes.set(gap, (votes.get(gap) ?? 0) + 1);
      total += 1;
    }
  }
  let best: number | null = null;
  let bestVotes = 0;
  for (const [gap, n] of votes) {
    if (n > bestVotes) {
      best = gap;
      bestVotes = n;
    }
  }
  if (best == null || bestVotes < 20 || bestVotes * 2 < total) return null;
  return best;
}

/** The reader's answer with the counted offset in place, and every page's printed number redone from it. */
export function withCountedOffset(answer: IdentifyAnswer, heads: IdentifyPageText[]): IdentifyAnswer {
  const counted = offsetFromPageHeads(heads);
  if (counted == null || counted === answer.page_offset) return answer;
  return {
    ...answer,
    page_offset: counted,
    pages: answer.pages.map((page) => ({ ...page, printed_page: printedPageOrNull(page.pdf_page, counted) })),
    fields: { ...answer.fields, page_offset: { sure: true, reason: "Counted from the page numbers printed in the book." } },
  };
}
