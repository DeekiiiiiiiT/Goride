/**
 * The page's own text, read out of the PDF before any model is called.
 *
 * Why this exists: the Roomy page prints two brackets that mean different things — 〔 first time 〕 and
 * 「 severe 」「 — and in the manual's own font they are drawn as the same corner shape. A reader looking at a
 * picture of the table cannot tell them apart (DeepSeek read the coolant's 〔160〕 as a severe interval twice,
 * with the same picture). The PDF's text layer does carry the real characters, so we hand DeepSeek the
 * characters the page actually contains and let it do the reading, the translation and the row building.
 *
 * A scanned page has no text layer; `readPageText` then answers "" and the reader falls back to sending the page
 * PDF itself (`rich_layout_recognition`), exactly as it did before.
 *
 * pdf.js (through `unpdf`, which is built for serverless runtimes) extracts in content-stream order, which for a
 * maintenance table is the order the page was drawn: the part rows come out one printed line at a time. Re-sorting
 * by y would interleave two tables printed side by side, which is worse, so the stream order is kept.
 */
import { Buffer } from "node:buffer";
import { getDocumentProxy } from "npm:unpdf@0.12.1";
import { ADOBE_JAPAN1_UCS2_BASE64 } from "./japanese_cmap.generated.ts";

/** Below this, a page is a picture (a scan) rather than a typed table: the PDF is sent instead. */
export const MANUAL_TEXT_MIN_CHARS = 200;
/** A page's text is a table, not a book chapter; a bigger answer is a broken extraction. */
export const MANUAL_TEXT_MAX_CHARS = 20_000;

/** Two text runs belong to the same printed line when their baselines are this close (PDF points). */
const LINE_TOLERANCE = 2;

type TextItem = { str?: string; transform?: number[] };

/**
 * Join pdf.js text runs into printed lines, keeping the order the page was drawn in.
 *
 * Exported so a test can hand it the runs of a real page (the Roomy coolant line, whose brackets matter) without
 * shipping a PDF; `readPageText` is the thin wrapper that gets those runs out of a page.
 */
export function groupTextItems(items: TextItem[], tolerance = LINE_TOLERANCE): string[] {
  const lines: string[] = [];
  let line = "";
  let lineY: number | null = null;

  for (const item of items) {
    const text = item.str ?? "";
    if (!text) continue;
    const y = item.transform?.[5];
    if (typeof y === "number") {
      if (lineY !== null && Math.abs(y - lineY) > tolerance) {
        lines.push(line);
        line = "";
      }
      lineY = y;
    }
    line += text;
  }
  if (line) lines.push(line);

  return lines
    .map((l) => l.replace(/[ \t\u3000]+$/g, ""))
    .filter((l) => l.trim().length > 0);
}

/**
 * Hands pdf.js the one lettering table Japanese manuals need. Without it, a page set in such a font answers with no text
 * at all, exactly like a blank page: 536 pages of figures in 373 manuals were passed over that way (found 1 Jan 2027).
 * A font that asks for any other table is read as before, without it.
 */
class JapaneseCMapReader {
  fetch({ name }: { name: string }): Promise<{ cMapData: Uint8Array; compressionType: number; isCompressed: boolean }> {
    if (name !== "Adobe-Japan1-UCS2") return Promise.reject(new Error(`No character table ${name}.`));
    // 1 is pdf.js's own number for its packed format.
    return Promise.resolve({ cMapData: Uint8Array.from(atob(ADOBE_JAPAN1_UCS2_BASE64), (c) => c.charCodeAt(0)), compressionType: 1, isCompressed: true });
  }
}

/**
 * A copy of the page in which its composite fonts (the usual kind for Japanese) do not name their font file. Only drawing
 * needs those files; the characters come from the font's own tables. pdf.js rebuilds every font file it finds, which was
 * most of the computing time of a page (100 to 270 ms of the 2 seconds an edge worker has).
 *
 * A simple font keeps its file: it may say nowhere else which character a code stands for, and characters would be lost.
 * One letter of the name is changed, so nothing in the file moves. A page whose objects are packed keeps all its fonts and
 * is read the slow way.
 */
export function withoutFontFiles(pdfBytes: Uint8Array): Uint8Array {
  const copy = new Uint8Array(pdfBytes);
  const bytes = Buffer.from(copy.buffer);
  for (let at = bytes.indexOf(COMPOSITE); at >= 0; at = bytes.indexOf(COMPOSITE, at + COMPOSITE.length)) {
    const font = bytes.toString("latin1", bytes.lastIndexOf(" obj", at), bytes.indexOf("endobj", at));
    const described = /\/FontDescriptor\s+(\d+\s+\d+)\s+R/.exec(font)?.[1];
    const start = described ? bytes.indexOf(`\n${described} obj`) : -1;
    if (start < 0) continue;
    const file = bytes.indexOf(FONT_FILE, start);
    if (file >= 0 && file < bytes.indexOf("endobj", start)) copy[file + 1] = 0x58; // "X"
  }
  return copy;
}
const COMPOSITE = "/CIDFontType";
const FONT_FILE = "/FontFile";

/** Marks in the form used in upright text, and the same marks as printed everywhere else. */
const UPRIGHT = "︐︑︒︓︔︕︖︗︘︙︰︱︲︳︵︶︷︸︹︺︻︼︽︾︿﹀﹁﹂﹃﹄﹇﹈";
const LEVEL = "，、。：；！？〖〗…‥—–＿（）｛｝〔〕【】《》〈〉「」『』［］";
function levelMarks(text: string): string {
  return text.replace(/[\uFE10-\uFE19\uFE30-\uFE48]/g, (mark) => LEVEL[UPRIGHT.indexOf(mark)] ?? mark);
}

/** A page's bytes are asked for their text by the worker and again by the reader: the second time costs nothing. */
const textOf = new WeakMap<Uint8Array, Promise<string>>();

/**
 * The first page's text, one printed line per line. Answers "" for a page with no text layer and for anything
 * that cannot be parsed (a damaged PDF, a password) — the caller then reads the page as a picture instead of
 * failing the page here.
 */
export function readPageText(pdfBytes: Uint8Array): Promise<string> {
  if (!pdfBytes || !pdfBytes.length) return Promise.resolve("");
  let text = textOf.get(pdfBytes);
  if (!text) {
    text = extractPageText(pdfBytes);
    textOf.set(pdfBytes, text);
  }
  return text;
}

async function extractPageText(pdfBytes: Uint8Array): Promise<string> {
  let doc: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;
  try {
    doc = await getDocumentProxy(withoutFontFiles(pdfBytes), { verbosity: 0, useWorkerFetch: false, CMapReaderFactory: JapaneseCMapReader });
    if (!doc.numPages) return "";
    const page = await doc.getPage(1);
    const content = await page.getTextContent();
    const lines = groupTextItems((content.items ?? []) as TextItem[]);
    return levelMarks(lines.join("\n")).slice(0, MANUAL_TEXT_MAX_CHARS);
  } catch {
    return "";
  } finally {
    // Free the worker's memory and the pdf.js document; a failure here must not fail the read.
    try {
      await doc?.destroy();
    } catch {
      // ignore
    }
  }
}

/**
 * Is this a typed page worth reading as text? A real table page prints hundreds of characters and some digits.
 * Anything shorter is a scan, a cover page, or a failed extraction — the PDF is sent instead.
 */
export function isTypedPageText(text: string | null | undefined): boolean {
  const value = String(text ?? "");
  return value.length >= MANUAL_TEXT_MIN_CHARS && /\d/.test(value);
}

/**
 * Step D (D-1): does this page print a tyre / capacity / bulb table? A typed page with one is read by DeepSeek from the
 * PICTURE (the one-page PDF) with this text added as help, because the characters alone lose which number sits in
 * which row. These are the words those tables print, in the three languages the books use; an ordinary maintenance
 * interval sheet (which also names oil and coolant) must NOT match, so the words are the table's own headings.
 */
const SPEC_TABLE_WORDS =
  /タイヤ|空気圧|タイヤサイズ|バルブ|電球|ワット|容量|規定量|サービスデータ|バッテリー|\btires?\b|\btyres?\b|wheel|pressure|\bbulbs?\b|\blamps?\b|wattage|capacity|capacities|battery|specifications/i;

export function pageHasSpecTable(text: string | null | undefined): boolean {
  const value = String(text ?? "");
  if (!value.trim()) return false;
  // A table needs its words AND figures: a page that only mentions a tyre in prose is read as text as before.
  return SPEC_TABLE_WORDS.test(value) && /\d/.test(value);
}

/** A length of time or a distance: 5年, 24か月, 40,000km, 4万キロ, "10,000 km", "2 years". A calendar year (2024年) is neither. */
const TIME_OR_DISTANCE =
  /(?<![\d.])\d{1,2}\s*年|\d{1,3}\s*[かカヶケヵ]\s*月|\d[\d,.]*\s*(?:千|万)?\s*(?:km|キロ)|\b\d[\d,.]*\s*(?:kilomet(?:er|re)s?|miles?|months?|years?)\b/i;
const REPLACE_WORDS = /交換|取り?替え|\breplac|\brenew/i;
/** A table's one-word cells and upright headings ("6", "か", "月") end a sentence; they are never part of one. */
const MIN_SENTENCE_LINE = 4;
const MAX_SENTENCE = 160;

/**
 * The sentences on a page that say when to replace something: 「長期間使用したものは5年から7年を目安に交換してください。」.
 *
 * An interval outside a table is easily passed over: Honda's 2024 and 2025 booklets print that same sentence on the same
 * page, and it was read in two of them and reported as "nothing here" in the other two (1 Jan 2027). Finding these
 * sentences in the page's own characters costs nothing, so the reader can be handed them, and a page that prints one is
 * never taken for a page with nothing on it.
 */
export function replacementSentences(text: string | null | undefined): string[] {
  const found: string[] = [];
  let joined = "";
  for (const raw of `${String(text ?? "").normalize("NFKC")}\n`.split("\n")) {
    const line = raw.trim();
    // Words wrap between lines with a space, Japanese without one.
    joined = line.length < MIN_SENTENCE_LINE && !/[。.]$/.test(line)
      ? ""
      : joined + (/[a-z,]$/i.test(joined) && /^[a-z\d]/i.test(line) ? " " : "") + line;
    const ends = [...joined.matchAll(/。|\.(?=\s|$)/g)];
    let from = 0;
    for (const end of ends) {
      const sentence = joined.slice(from, end.index + 1).trim().slice(-MAX_SENTENCE);
      from = end.index + 1;
      if (TIME_OR_DISTANCE.test(sentence) && REPLACE_WORDS.test(sentence) && !found.includes(sentence)) found.push(sentence);
    }
    joined = joined.slice(from);
  }
  return found;
}

/**
 * Does a maintenance sheet's page print a distance, or a length of time beside a word for replacing (a bullet or a
 * heading may have no full stop, so the whole page counts, not its sentences)? Then an empty read may be a miss.
 */
export function pageHasInterval(text: string | null | undefined): boolean {
  const value = String(text ?? "").normalize("NFKC");
  return /\d\s*(?:千|万)?\s*(?:km|キロ)/i.test(value) || (TIME_OR_DISTANCE.test(value) && REPLACE_WORDS.test(value));
}
