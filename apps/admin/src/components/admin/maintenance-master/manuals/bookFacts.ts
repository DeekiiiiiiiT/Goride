/**
 * R9-2 — one record of what a book says, made where the pages are (docs/manuals-self-running-audit.md, §4 R9-2).
 *
 * A maker's book is read in several places today and those places disagree: the page picker, the engine-size map, the
 * edition line, the powertrain proof, the Add-car form's 型式 table. This module is the one reader. `readBookFacts`
 * runs it once over the pages the browser holds and answers every fact the rest of the chain needs — each one carrying
 * the PDF page it was read on, the named reader that read it, and whether the book proves it or only points at it.
 *
 * Every reader here was moved out of `identifyFile.ts` or `batch/bookCar.ts` unchanged (R9-2): the behaviour is the
 * same, the place it lives is one. The old function names still answer, from the files they were in, as thin wrappers.
 *
 * Pure: no PDF, no network, no browser. The facts are plain JSON — they travel to the server on /identify and
 * /upload-url and are saved in `maintenance_manual.identified`.
 */
import type { PdfTextItem } from "./pdfTools";

// ---------------------------------------------------------------------------------------------------------------
// The book readers, moved here from identifyFile.ts (R9-2). Every line below is the reader as it was.
// ---------------------------------------------------------------------------------------------------------------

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
  // R1-01: `1ＢＺーＦＰＥ` (katakana `ー` for the dash) is the same code as 1BZ-FPE.
  const t = String(text ?? "").normalize("NFKC").replace(/([A-Z0-9])\s*[ー‐‑–—−]\s*(?=[A-Z])/g, "$1-");
  return (t.match(ENGINE_CODE) ?? []).map((code) =>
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

/**
 * A car's specifications page: the 型式 (model code) row, or an English "model code" header. The space is allowed
 * because pdf.js can hand the two characters back as two runs (`型 式`).
 */
const SPECIFICATIONS_PAGE = /型\s*式|model\s*code/i;

/**
 * The column words only a real 型式 / 車両仕様 table prints: its drive column, its body column, its chapter title, or
 * the English book's own words. Not `車両型式`: that also appears in the running footnote every page prints
 * (`＊：車両型式などで異なる装備…`), which would make any page look like the table. The memo page near the front of a
 * book prints 型式 and エンジン as blank form labels ("型式：" / "エンジン型式") and an illustration code beside its
 * picture; it must never be read as the specification table (BU-ENG-30).
 */
const SPEC_TABLE_COLUMN =
  /駆動方式|車両仕様|車両形式|主要諸元|仕様一覧|\bdrive\b|\bdrivetrain\b|\bvehicle specifications?\b/i;

/**
 * Whether a page prints the car's own specification table (BU-ENG-30): its 型式 / model-code row with its engine
 * column, plus at least one real column word (drive, body or the chapter's own title). This is the one test both the
 * page picker and the form's parser use, so a page that only mentions the words — the front memo page's blank
 * `型式：`/`エンジン型式` form, with an illustration code like KBGR050001 under it — is never a specification page and
 * its picture codes are never offered as model codes.
 */
export function vehicleSpecTable(text: string): boolean {
  const t = String(text ?? "").normalize("NFKC");
  if (!SPECIFICATIONS_PAGE.test(t)) return false;
  // A car with an engine prints its エンジン column; a car with none (a battery or fuel-cell car) prints its
  // 電動機型式 column instead (BU-ENG-41: `型式 電動機型式 駆動方式 S781M 1CG 2WD 車（後輪駆動）`).
  if (!/エ\s*ン\s*ジ\s*ン|電動機型式|\bengine\b|\bmotor\b/i.test(t)) return false;
  return SPEC_TABLE_COLUMN.test(t);
}

/** Whether the page's own table prints an エンジン column (the car has an engine, BU-ENG-41). */
export function engineColumnIn(text: string): boolean {
  return /エ\s*ン\s*ジ\s*ン|\bengine\b/i.test(String(text ?? "").normalize("NFKC"));
}

/** Whether the page's own table prints a 電動機型式 (electric motor) column (BU-ENG-41). */
export function motorColumnIn(text: string): boolean {
  // 74-21: the 2022 Sienta HEV book (p.472) heads its motor column `駆動機型式` (`1NM` / `1MM`), not `電動機型式`.
  return /電動機型式|駆動機型式|モーター型式|\bmotor\b/i.test(String(text ?? "").normalize("NFKC"));
}

/**
 * A part only a hybrid car prints. It ends the petrol car's part of a page that splits its figures between
 * `ガソリン車` and `ハイブリッド車` (BU-ENG-48): the radiator page prints the petrol car's two engine rows
 * (`WA-VE エンジン 4.2`, `1KR-VET エンジン 4.7`) and then the hybrid's parts (`ガソリンエンジン 4.1`,
 * `パワーコントロールユニット 2.1`).
 */
const HYBRID_ONLY_PART = /パワーコントロールユニット|ハイブリッドトランスミッション|ハイブリッドバッテリー|駆動用バッテリー/;

/**
 * One engine as a page of the book writes it inside a car kind's own part: `WA-VE エンジン 4.2`, `1KR-VET エンジン`.
 * `… エンジン搭載車` is not a row: it lists the cars an oil or a fluid is for (`WA-VE、WA-VEX エンジン搭載車`), and
 * reading it as the petrol car's engines would make the hybrid's own engine (WA-VEX) petrol (BU-ENG-48).
 */
const ENGINE_ROW_IN_PART = /(?<![A-Za-z0-9-])([A-Z0-9]{1,7}\s*-\s*[A-Z]{2,4})\s*エンジン(?!\s*搭載車)/g;

/** The engines a page names in its `ガソリン車` (petrol car) part, before the first hybrid-only part. */
function petrolEnginesOnPage(text: string): string[] {
  const t = String(text ?? "").normalize("NFKC");
  if (!/ガソリン車/.test(t)) return [];
  const parts = t.split(HYBRID_ONLY_PART);
  // No hybrid-only part on the page: every engine row on it is the petrol car's (the jump-start pages).
  const petrolPart = parts[0] ?? t;
  const out: string[] = [];
  for (const match of petrolPart.matchAll(ENGINE_ROW_IN_PART)) {
    const code = match[1].replace(/\s+/g, "").toUpperCase();
    if (code) out.push(code);
  }
  return out;
}

export type PetrolCarParts = {
  /** The book prints both a `ガソリン車` part and a `ハイブリッド車` part: it is one book for two kinds of car. */
  provesBoth: boolean;
  /** The engines its own petrol-car parts name (`WA-VE`, `1KR-VET`) — never the hybrid's. */
  engines: string[];
  /** The pages the petrol car's engines are printed on (the radiator table, the jump-start pages). */
  pdf_pages: number[];
};

/**
 * The engines a book names inside its own `ガソリン車` (petrol car) parts, and whether it proves both kinds of car
 * (BU-ENG-48). The Raize book is the case this exists for: its 型式 table calls all three engines `ガソリン` and has no
 * motor column, and only its petrol-car parts (`ガソリン車`) name the petrol cars' engines — the radiator table's
 * `WA-VE エンジン` / `1KR-VET エンジン` and the jump-start pages' own engine rows.
 */
export function petrolCarParts(pages: Array<{ pdf_page: number; text: string }>): PetrolCarParts {
  const engines = new Set<string>();
  const pdfPages: number[] = [];
  let provesBoth = false;
  for (const page of pages) {
    const t = String(page.text ?? "").normalize("NFKC");
    if (/ガソリン車/.test(t) && /ハイブリッド車/.test(t)) provesBoth = true;
    const found = petrolEnginesOnPage(t);
    if (!found.length) continue;
    pdfPages.push(page.pdf_page);
    for (const code of found) engines.add(code);
  }
  return { provesBoth, engines: [...engines], pdf_pages: pdfPages };
}

/** The pages that prove which engine is the petrol one: a `ガソリン車` part that names engines with figures. */
export function petrolCarSplitPages(pages: Array<{ pdf_page: number; text: string }>): Array<{ pdf_page: number; text: string }> {
  return pages.filter((page) => petrolEnginesOnPage(page.text).length > 0);
}

/**
 * BU-ENG-64: the page whose own maintenance-data table names the gearbox beside its fluid (`トランスミッション … トヨタ
 * 純正 CVT フルード FE` / `オートフルード WS` / `e- トランスアクスルフルード TE`). The 型式 table prints no gearbox,
 * so without this page the car the book creates carries none and the book's gearbox-fluid rows wait. The page must
 * print the part name and a capacity: a caution page about the fluid is not the table.
 */
export function gearboxProofPages(pages: Array<{ pdf_page: number; text: string }>): Array<{ pdf_page: number; text: string }> {
  return pages.filter((page) => {
    const text = String(page.text ?? "").normalize("NFKC");
    return (
      /トランスミッション|トランスアクスル|transmission/i.test(text) &&
      /容量|capacity/i.test(text) &&
      /CVT\s*フルード|CVT\s*Fluid|ハイブリッドトランスミッション|ハイブリッドトランスアクスル|e-?\s*トランスアクスル|e-?\s*Transaxle|オートフルード|オートマチックフルード|\bATF\b|Automatic transmission fluid/i.test(text)
    );
  });
}

/**
 * BU-ENG-74 (74-01): the book's manual-gearbox row in its maintenance-data table — `マニュアルトランスミッション …
 * ギヤオイル` (C-HR 2019 p.441, Town Ace 2010 p.218, Corolla Axio / Fielder, Succeed). `iMT（インテリジェントマニュアル
 * トランスミッション）` is a switch's name, not the table; a page that prints no gear oil is an index or a caution page.
 */
export const MANUAL_GEARBOX_ROW = /(?<!インテリジェント)マニュアル\s*トランスミッション|manual transmission|manual transaxle/i;
export const MANUAL_GEAR_OIL = /ギヤ\s*ー?\s*オイル|gear oil|GL-4/i;

export function manualGearboxProofPages(pages: Array<{ pdf_page: number; text: string }>): Array<{ pdf_page: number; text: string }> {
  return pages.filter((page) => {
    const text = String(page.text ?? "").normalize("NFKC");
    return MANUAL_GEARBOX_ROW.test(text) && MANUAL_GEAR_OIL.test(text);
  });
}

/**
 * R8-02: every distinct 排気量 (displacement) figure a book's specifications pages print, in cc. A Honda Fit's
 * specification pages print `排気量 1,317 cm 3` for the 1.3 car and `排気量 1,496 cm 3` for the 1.5 one, one figure
 * per page; the matcher compares each with a catalogue car's `engine_displacement_cc` (±10 cc). NFKC keeps the comma
 * a Japanese table prints ("1,496"), so the thousands commas are read away first: 1,496 is 1496, never 496.
 */
export function displacementCcsIn(text: string): number[] {
  const t = String(text ?? "").normalize("NFKC").replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
  const out: number[] = [];
  for (const match of t.matchAll(/排気量[^0-9]{0,120}(\d{2,5})/g)) {
    const cc = Number(match[1]);
    if (Number.isFinite(cc) && cc > 0) out.push(cc);
  }
  return out;
}

/**
 * R8-02: the distinct cc figures the book's own specifications pages print — what the identify call sends as
 * `engine_cc`. Only a specifications page prints 排気量 (measured on the Honda Fit books: 3 pages of a 295-page book,
 * 1 page of the 459-page one), and a Honda book prints no 型式 / 車両仕様 heading, so `specificationPages` picks none
 * of its pages; the pages that print the word are read instead, whichever way the picker went.
 */
export function bookEngineCcs(pages: Array<{ pdf_page: number; text: string }>): number[] {
  const out = new Set<number>();
  for (const page of pages) for (const cc of displacementCcsIn(page.text)) out.add(cc);
  return [...out].sort((a, b) => a - b);
}

/**
 * R8-05b: the grade a specifications page's own header names — the whole `仕様：<grade>` line, never its first word.
 * A Honda Fit book heads each specifications page `仕様：13G`, `仕様：15X`, `仕様：RS`, `仕様：She's`, `仕様：Hybrid RS`;
 * "Hybrid RS" is one grade, so reading only "Hybrid" would put that page's figures on another grade's car. Read from
 * the page's own text runs, so the line is the printed line and nothing else on the page joins it.
 */
export function gradeHeaderOf(items: PdfTextItem[]): string | null {
  for (const line of textLines(items)) {
    const words = line.map((item) => item.str).join(" ").normalize("NFKC").replace(/\s+/g, " ").trim();
    const match = words.match(/^仕\s*様\s*[:：]\s*(.+)$/);
    if (!match) continue;
    const grade = match[1].trim();
    // R8-05 review: a contents line ("仕様：13G ........ 278", "仕様：13G 278") names a grade and the page it starts on,
    // not this page's own grade. A real header never ends in a page number or carries dot leaders.
    if (/\.{3,}|…|\s\d{1,4}$/.test(grade)) continue;
    if (grade) return grade;
  }
  return null;
}

/**
 * R8-05b: `{ pdf page → cc }` for a book whose specifications pages name their grade. A grade's figure is the 排気量
 * printed on the pages that head themselves with that grade; every page of that grade gets it. One grade is one engine:
 * a grade whose pages print two different sizes, or none at all, gets nothing (Roam never guesses which engine it is).
 * A book with no `仕様：<grade>` page (every Toyota book) gives an empty map, and placement is exactly as it was.
 */
export function pageEngineCcMap(pages: Array<{ pdf_page: number; text: string; grade?: string | null }>): Record<string, number> {
  const byGrade = new Map<string, Set<number>>();
  for (const page of pages) {
    const grade = String(page.grade ?? "").trim();
    if (!grade) continue;
    const set = byGrade.get(grade) ?? new Set<number>();
    for (const cc of displacementCcsIn(page.text)) set.add(cc);
    byGrade.set(grade, set);
  }
  const out: Record<string, number> = {};
  for (const page of pages) {
    const grade = String(page.grade ?? "").trim();
    if (!grade) continue;
    const ccs = byGrade.get(grade);
    if (!ccs || ccs.size !== 1) continue;
    out[String(page.pdf_page)] = [...ccs][0];
  }
  return out;
}

/**
 * The book's specifications pages, as the bulk upload hands them to `readBookSpecs` (BU-ENG-20/36/48): the pages
 * `specificationPages` picks, the page that proves which engine is the petrol one, and — for a book whose table prints
 * no 総排気量 — the book's own memo page that prints it.
 */
export function bookSpecPages(pages: Array<{ pdf_page: number; text: string }>): Array<{ pdf_page: number; text: string }> {
  const specs = specificationPages(pages);
  const chosen = [...specs];
  const have = new Set(specs.map((page) => page.pdf_page));
  for (const page of petrolCarSplitPages(pages)) {
    if (have.has(page.pdf_page)) continue;
    have.add(page.pdf_page);
    chosen.push(page);
  }
  // BU-ENG-64: the page that proves the book's gearbox (its own fluid table), so the car it creates carries it.
  // BU-ENG-74: and the page that prints its manual gearbox, when that is another page (C-HR 2019: CVT p.440, MT p.441).
  for (const page of [...gearboxProofPages(pages).slice(0, 1), ...manualGearboxProofPages(pages).slice(0, 1)]) {
    if (have.has(page.pdf_page)) continue;
    have.add(page.pdf_page);
    chosen.push(page);
  }
  // BU-ENG-36: an engine-only page prints the engine rows but not the displacement; the book's memo does.
  const missingCc = specs.length > 0 && specs.every((page) => displacementCcIn(page.text) == null);
  const displacementPage = missingCc
    ? pages.find((page) => displacementCcIn(page.text) != null && !have.has(page.pdf_page))
    : undefined;
  if (displacementPage) chosen.push(displacementPage);
  return chosen;
}

/**
 * One engine row as a book that prints no 型式 table writes it: `KF型（ターボ車以外）`, `KF型（ターボ車）` (BU-ENG-35).
 * The code is the engine family the book prints, and the bracketed words are its own variant words.
 */
const ENGINE_ROW = /[A-Z][A-Z0-9]{0,4}\s*型\s*[（(][^）)]{0,40}[）)]/g;

/**
 * A book's specifications block that prints the engine rows but no 型式 table at all (BU-ENG-35). The owner's Pixis
 * Van book prints no model code anywhere; its page 254 gives the engine only as `KF型（ターボ車以外）` and
 * `KF型（ターボ車）` with `総排気量 658cc`. Two distinct engine rows and a displacement figure are the proof. The
 * blank owner's memo page near the front prints the same labels with nothing filled in (`エンジン型式　KF-`,
 * `総排気量　658cc`) and has no rows, so it is never read as a specifications page (BU-ENG-30's rule).
 */
export function engineOnlySpecBlock(text: string): boolean {
  const t = String(text ?? "").normalize("NFKC");
  if (new Set(t.match(ENGINE_ROW) ?? []).size < 2) return false;
  // BU-ENG-36: the real service-data page (`pixisvan_201112.pdf` PDF p.254) prints its two engine rows and the
  // `サービス データ` title, but **not** the displacement. The 658 cc is printed on the owner's memo page (PDF p.3),
  // which prints no engine row at all. So two distinct engine rows are the proof; the page's own service-data words
  // (or a displacement, when the page prints one) say it is the book's service page, and the blank memo still never
  // matches.
  return /排気量|サービス\s*データ|エンジン型式/.test(t);
}

/**
 * `総排気量 658cc` → 658: the displacement a book prints for its engine rows (BU-ENG-35). The book may print it on
 * the service-data page or on the owner's memo (the Pixis Van prints it only on the memo, PDF p.3 — BU-ENG-36).
 */
export function displacementCcIn(text: string): number | null {
  // The owner's memo is a printed form: pdf.js gives its labels (`エンジン型式 車体色 トランスミッション …`) before
  // the filled-in `658`, so the figure may sit a line or two of labels after the word. A table that prints
  // `総排気量 658cc` puts it right there.
  const match = String(text ?? "").normalize("NFKC").match(/排気量[^0-9]{0,120}(\d{2,5})/);
  const cc = match ? Number(match[1]) : null;
  return cc != null && Number.isFinite(cc) && cc > 0 ? cc : null;
}

/** The page's own printed number, when it is close to the PDF page (a JP book prints 337 on PDF page 339). */
export function printedPageOf(text: string, pdfPage: number): number | null {
  const head = String(text ?? "").normalize("NFKC").match(/^(\d{1,4})\b/);
  if (!head) return null;
  const printed = Number(head[1]);
  return Math.abs(printed - pdfPage) <= 20 ? printed : null;
}

/**
 * The first edition a Toyota back page prints (BU-ENG-30), read from the page's own places. The 初版 line looks like
 * `2020年 6月22日 初版` on paper, but its text layer prints a template (`2020年`, `0月00日 初版`) and overprints the
 * month and day as separate runs placed over that template. So the year is read from the line's own words, and the
 * month **only** when the page's layout proves it: exactly two loose 1–2 digit runs on the 初版 line, left to right the
 * month and the day. Anything else gives a year-only start — never a guessed month, never this year.
 */
export type BookEdition = { year: number; month: number | null; pdf_page: number };

export function firstEditionFromPages(pages: Array<{ pdf_page: number; items: PdfTextItem[] }>): BookEdition | null {
  for (const page of pages) {
    for (const line of textLines(page.items)) {
      const words = line.map((item) => item.str).join(" ");
      if (!/初版/.test(words)) continue;
      const yearMatch = words.match(/(\d{4})年/);
      if (!yearMatch) continue;
      const year = Number(yearMatch[1]);
      if (year < 1980 || year > 2100) continue;
      const loose = line.filter((item) => /^\d{1,2}$/.test(item.str.trim())).sort((a, b) => a.x - b.x);
      if (loose.length === 2) {
        const month = Number(loose[0].str);
        const day = Number(loose[1].str);
        if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return { year, month, pdf_page: page.pdf_page };
      }
      return { year, month: null, pdf_page: page.pdf_page };
    }
  }
  // BU-ENG-51: a book that prints no 初版 line still prints the edition on its back cover as the newer Toyota printing
  // code `Printed in Japan 01-YYMM` (B1289 `01-2509`, B1269 `01-2610 K`), which is BU-ENG-29's own convention for the
  // edition date: the last two digits are the year and the two after them the month. A page that prints neither line
  // answers nothing — never this year, never a guess.
  for (const page of pages) {
    for (const line of textLines(page.items)) {
      const words = line.map((item) => item.str).join(" ");
      const printed = words.match(/Printed in Japan\s*0?1\s*[-ー－]\s*(\d{2})(\d{2})/i);
      if (!printed) continue;
      const year = 2000 + Number(printed[1]);
      const month = Number(printed[2]);
      if (month < 1 || month > 12) continue;
      return { year, month, pdf_page: page.pdf_page };
    }
  }
  return null;
}

/** "2020-06" when the book proves the month, "2020" when it only proves the year. The shape `firstEditionRun` reads. */
export function editionDate(edition: BookEdition): string {
  return edition.month != null ? `${edition.year}-${String(edition.month).padStart(2, "0")}` : String(edition.year);
}

/**
 * R8-02: the date the FILE was made, from the PDF's own CreationDate metadata (`D:20140506181356Z`,
 * `D:20260716084516+09'00'`), as "YYYY-MM". It is never printed in the book: a Honda book prints no model code and no
 * date at all, so this is the only date it gives. The matcher uses it only to pick which generation of the car the
 * book is for — never as the build start, never as the book's edition, never as its run. Null when the file carries
 * no date, or one that is not a real year and month.
 */
export function pdfFileMade(info: Record<string, unknown> | null | undefined): string | null {
  const raw = String(info?.CreationDate ?? "").trim().replace(/^D:/i, "").trim();
  const match = raw.match(/^(\d{4})-?(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 1980 || year > 2100 || month < 1 || month > 12) return null;
  return `${year}-${String(month).padStart(2, "0")}`;
}


/** A page's text runs grouped into printed lines (same baseline, 2 points' tolerance), each line left to right. */
function textLines(items: PdfTextItem[]): PdfTextItem[][] {
  const lines: Array<{ y: number; items: PdfTextItem[] }> = [];
  for (const item of items) {
    const line = lines.find((l) => Math.abs(l.y - item.y) <= 2);
    if (line) line.items.push(item);
    else lines.push({ y: item.y, items: [item] });
  }
  return lines
    .sort((a, b) => b.y - a.y)
    .map((line) => [...line.items].sort((a, b) => a.x - b.x));
}


/** A maker's maintenance list (点検整備方式): the checks and replacements of one car line, engine by engine. */
const MAINTENANCE_LIST = /点\s*検\s*整\s*備\s*方\s*式/;

/**
 * A maintenance list's own words that some of its cars have another engine: a check only for "cars fitted with the 8NR
 * engine" (8NR原動機搭載車), or one figure for the turbo and one for the rest (過給器付 … 上記以外). Never the bare 過給装置:
 * that is a part's name.
 */
const LIST_SPLITS_ENGINES = /[0-9][A-Z0-9]{1,4}\s*原\s*動\s*機\s*搭\s*載\s*車|過\s*給\s*器\s*付.{0,12}上\s*記\s*以\s*外/;

/** Whether this page is a maintenance list's and says itself that its figures differ by engine. */
export function listSplitsEngines(text: string): boolean {
  const plain = String(text ?? "").normalize("NFKC");
  return MAINTENANCE_LIST.test(plain) && LIST_SPLITS_ENGINES.test(plain);
}

/**
 * The page's text (NFKC) without a maintenance list's notes on the cars a check is NOT for: 「電気自動車」「燃料電池自動車」
 * は点検不要, and 電気自動車、燃料電池自動車のトランスアクスルを含む. Toyota prints them beside most checks of a petrol or
 * hybrid car's list (the C-HR's, June 2020: 32 times each), so they never prove what the car is. The words can be cut by
 * a line end anywhere. Only on a maintenance list's page: every other page is read as it is printed.
 */
function withoutLeftOutCars(text: string): string {
  if (!MAINTENANCE_LIST.test(text)) return text;
  const electric = "電\\s*気\\s*自\\s*動\\s*車";
  const fuelCell = "燃\\s*料\\s*電\\s*池\\s*(?:自\\s*動\\s*)?車";
  return text
    .replace(new RegExp(`「\\s*(?:${electric}|${fuelCell})\\s*」`, "g"), " ")
    .replace(new RegExp(`${electric}\\s*[、,・]\\s*${fuelCell}`, "g"), " ");
}

/**
 * Whether the book is written for every engine of its car rather than one (BU-ENG-05): a book that says, in its own
 * words, that its petrol and hybrid wording are both meant (Toyota's ガソリン車／ハイブリッド車 note) and that prints
 * no specifications page (型式) and no engine code anywhere is not a one-engine book. Its engine is then "every
 * engine it names", answered — the owner is only asked when the book truly does not say.
 *
 * A car's owner's manual always prints 型式 (the eight C-HR books print it on three pages) and its engine code, so
 * those books never take this path: their own codes settle the engine first. A book that never prints them, like the
 * C-HR multimedia book (c-hr_mm_202007.pdf, 244 pages, no 型式, no engine code), is the case this rule is for.
 * A maker's maintenance list is the other one: it prints no code either, and says itself when a figure is for some of
 * its engines only (`LIST_SPLITS_ENGINES`).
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
    if (listSplitsEngines(text)) both = true;
  }
  return both;
}

/**
 * The powertrain a book proves from its own words (BU-ENG-41), with the catalogue's own words so the catalogue's
 * trigger (`vehicle_catalog_derive_powertrain`) derives it: a battery car is `Electric`, a fuel-cell car is
 * `Hydrogen` + `Fuel Cell`, a plug-in hybrid is `Hybrid(petrol)` + `Plug-in Hybrid`, a hybrid `Hybrid(petrol)` +
 * `Hybrid`, a mild hybrid `Petrol` + `Mild Hybrid`, a range extender `Petrol/Electric` + `Range Extender`.
 *
 * Read in this order, most specific word first:
 *  1. the contents chapter: `プラグインハイブリッドシステム` / `PHV`, `FC システム` / `燃料電池車`,
 *     `マイルドハイブリッド` / `S-エネチャージ`, `レンジエクステンダー`, `ハイブリッドシステム`, `電気自動車` / `EV
 *     システム` — read on the book's front pages (its 目次), so a petrol book that mentions hybrids in passing deep
 *     inside stays petrol;
 *  2. the specification table's own columns: an `エンジン` column with a `電動機型式` one is a hybrid's table; a
 *     `電動機型式` column with **no** engine column is a car with no engine (a battery car — or a fuel-cell car, when the
 *     book prints hydrogen);
 *  3. the fuel table: `圧縮水素ガス` (a hydrogen engine), `軽油`, `CNG`, `LPG`, `エタノール` / `E85`, `無鉛ガソリン`.
 * Nothing guessed: a book that proves none of these returns null, and the page's own row words decide as before.
 */
export type BookPowertrainKind = "ice" | "mhev" | "hev" | "phev" | "erev" | "bev" | "fcev";

export type BookPowertrain = {
  kind: BookPowertrainKind;
  /** vehicle_catalog.fuel_type, in the catalogue's own words. */
  fuel_type: string;
  /** vehicle_catalog.fuel_category, in the catalogue's own words. */
  fuel_category: string;
  /** vehicle_catalog.engine_type's powertrain word ("" when the fuel word alone settles it). */
  engine_type: string;
  /** The book's own words the proof came from. */
  evidence: string;
  pdf_page: number;
};

/** The catalogue's words for one powertrain (the trigger's seven families). */
export function powertrainWords(kind: BookPowertrainKind): { fuel_type: string; fuel_category: string; engine_type: string } {
  if (kind === "phev") return { fuel_type: "Hybrid(petrol)", fuel_category: "Hybrid", engine_type: "Plug-in Hybrid" };
  if (kind === "hev") return { fuel_type: "Hybrid(petrol)", fuel_category: "Hybrid", engine_type: "Hybrid" };
  if (kind === "mhev") return { fuel_type: "Petrol", fuel_category: "Gas", engine_type: "Mild Hybrid" };
  if (kind === "erev") return { fuel_type: "Petrol/Electric", fuel_category: "Hybrid", engine_type: "Range Extender" };
  if (kind === "bev") return { fuel_type: "Electric", fuel_category: "Electric", engine_type: "Electric" };
  if (kind === "fcev") return { fuel_type: "Hydrogen", fuel_category: "Hydrogen", engine_type: "Fuel Cell" };
  return { fuel_type: "Petrol", fuel_category: "Gas", engine_type: "" };
}

/**
 * The fuel table's own words, most specific first. Read ONLY inside the book's fuel table (`fuelTableCells`), never on
 * the whole book: every petrol book warns against 軽油 / 灯油 / 高濃度バイオ混合ガソリン and its 12 V battery page names
 * 水素 gas, so a whole-book search made every petrol car a diesel (Claude's BU-ENG-41 check, 1 Dec).
 * `バイオ混合ガソリン（レギュラー）` (E10 / ETBE22) is ordinary petrol, not a flex-fuel car: only E85 / E100 / FFV is flex.
 * A hydrogen fuel with no fuel-cell word anywhere is a hydrogen ENGINE, named so the catalogue's trigger derives it.
 */
const FUEL_TABLE: Array<{ re: RegExp; fuel_type: string; fuel_category: string; engine_type: string; word: string }> = [
  { re: /圧縮水素ガス|水素/, fuel_type: "Hydrogen", fuel_category: "Hydrogen", engine_type: "Hydrogen Engine", word: "圧縮水素ガス" },
  { re: /軽油/, fuel_type: "Diesel", fuel_category: "Diesel", engine_type: "", word: "軽油" },
  { re: /圧縮天然ガス|CNG/, fuel_type: "CNG", fuel_category: "CNG", engine_type: "", word: "CNG" },
  { re: /LPG|液化石油ガス/, fuel_type: "LPG", fuel_category: "LPG", engine_type: "", word: "LPG" },
  { re: /\bE85\b|\bE100\b|\bFFV\b|フレックス燃料/, fuel_type: "Petrol/E85", fuel_category: "Gas", engine_type: "", word: "E85" },
  { re: /無鉛ガソリン|レギュラーガソリン|プレミアムガソリン|ガソリン/, fuel_type: "Petrol", fuel_category: "Gas", engine_type: "", word: "無鉛ガソリン" },
];

/**
 * The cells of the book's own fuel table: the words right after its header `指定燃料 容量[L]` (Toyota prints
 * `指定燃料 容量［L］（参考値） 圧縮水素ガス 142.2L` / `… 無鉛レギュラーガソリン ・ バイオ混合ガソリン（レギュラー） 42`),
 * and the hydrogen station page's `燃料の種類 圧縮水素ガス`. Never the contents line `指定燃料・オイル量など`.
 */
function fuelTableCells(text: string): string[] {
  const flat = text.replace(/\s+/g, " ");
  const out: string[] = [];
  for (const m of flat.matchAll(/指定燃料\s*容量|燃料の種類/g)) {
    out.push(flat.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 90));
  }
  return out;
}

/**
 * The first page of the book's body — the page its chapter 1 opens on (BU-ENG-54). Everything before it is front
 * matter: the cover, the 総目次 / 目次, 本書の見方, the イラスト目次 and the pages of notes. The 2610 Raize book prints
 * `ガソリン車／ハイブリッド車の表現の違いについて` on PDF p.16, so a fixed "pages 1–15" window missed the one note that
 * proves the book covers both kinds of car. The chapter opener is found from the book's own layout: the last page
 * printing 目次 / TABLE OF CONTENTS, then the first later page whose text opens `1 … 1-1.` (the chapter's own number
 * and first section). A book whose layout does not print that answers null, and the caller keeps the old 15-page
 * window — never a guess.
 */
export function firstChapterPageOf(pages: Array<{ pdf_page: number; text: string }>): number | null {
  const ordered = pages
    .filter((page) => String(page.text ?? "").trim())
    .map((page) => ({ pdf_page: page.pdf_page, text: String(page.text).normalize("NFKC") }))
    .sort((a, b) => a.pdf_page - b.pdf_page);
  const contents = ordered.filter((page) => page.pdf_page <= 40 && /総目次|目次|TABLE OF CONTENTS/i.test(page.text));
  if (!contents.length) return null;
  const lastContents = Math.max(...contents.map((page) => page.pdf_page));
  const chapter = ordered.find(
    (page) => page.pdf_page > lastContents && /(?:^|\s)1\s+\S.{0,40}?\s+1-1\./.test(page.text),
  );
  return chapter?.pdf_page ?? null;
}

/**
 * Whether the book's contents chapter names BOTH kinds of car (BU-ENG-54): the 2610 Raize's own 目次 prints
 * `エンジンスイッチ（ガソリン車） … パワースイッチ（ハイブリッド車）`, so the contents themselves prove the book is written for
 * the petrol car and the hybrid alike — the same proof Toyota's `ガソリン車／ハイブリッド車の表現の違いについて` note
 * gives. Read only on the contents run (from the first page printing 目次 / 総目次 to the last), never on a body page.
 */
export function contentsNameBothFuels(pages: Array<{ pdf_page: number; text: string }>): boolean {
  const ordered = pages
    .filter((page) => String(page.text ?? "").trim())
    .map((page) => ({ pdf_page: page.pdf_page, text: String(page.text).normalize("NFKC") }))
    .sort((a, b) => a.pdf_page - b.pdf_page);
  const contents = ordered.filter((page) => page.pdf_page <= 40 && /総目次|目次|TABLE OF CONTENTS/i.test(page.text));
  if (!contents.length) return false;
  const first = contents[0].pdf_page;
  const last = contents[contents.length - 1].pdf_page;
  const text = ordered.filter((page) => page.pdf_page >= first && page.pdf_page <= last).map((page) => page.text).join(" ");
  // The parentheses matter: they are the contents' own label for a kind of car (`（ガソリン車）`), not a sentence about
  // one. NFKC turns the full-width brackets into ASCII, so both spellings are read.
  return /[（(]ガソリン車[）)]/.test(text) && /[（(]ハイブリッド車[）)]/.test(text);
}

/**
 * The car's own name on the book's specifications page: `名称 アコード プラグイン ハイブリッド 排気量 1,993` (Honda prints
 * no model code, but always this row). It names the one car the book is for, so it is the strongest proof of its kind.
 */
const CAR_NAME_ROW = /仕様.*?名称\s+(\S.{0,40}?)\s+(?:排気量|車体形状)/;

/** The plug-in hybrid named in the car's own name; the words can be split by the text layer. */
const PLUG_IN_NAME = /プラグイン\s*ハイブリッド|\bPHE?V\b/;

/** The book's own chapter on the system it drives with, never a passing "e-POWER"; the text layer splits the letters. */
const E_POWER_SYSTEM = /e\s*-\s*P\s*O\s*W\s*E\s*R\s*(?:の特徴|とは|と上手に|システム)/i;

export function bookPowertrainOf(pages: Array<{ pdf_page: number; text: string }>): BookPowertrain | null {
  const all = pages
    .filter((page) => String(page.text ?? "").trim())
    .map((page) => ({ pdf_page: page.pdf_page, text: withoutLeftOutCars(String(page.text).normalize("NFKC")) }));
  if (!all.length) return null;
  const front = all.filter((page) => page.pdf_page <= 15);
  // BU-ENG-54: the front matter runs to the first chapter page, not to a fixed page 15. The 2610 book prints its
  // petrol-and-hybrid note on p.16; the window still stops before the body, so a petrol book's passing mention of a
  // hybrid deep inside stays petrol.
  const firstChapter = firstChapterPageOf(all);
  const frontMatter = firstChapter == null ? front : all.filter((page) => page.pdf_page < firstChapter);
  const find = (re: Pick<RegExp, "test">, from = all) => from.find((page) => re.test(page.text));
  const make = (kind: BookPowertrainKind, page: { pdf_page: number }, evidence: string): BookPowertrain => ({
    kind,
    ...powertrainWords(kind),
    evidence,
    pdf_page: page.pdf_page,
  });

  // 0. The car's own name on the specifications page. The Accord Plug-in Hybrid book says it nowhere else, so its
  // hybrid-system words alone put it on the ordinary Accord Hybrid.
  const named = find({ test: (text: string) => PLUG_IN_NAME.test(CAR_NAME_ROW.exec(text)?.[1] ?? "") });
  if (named) return make("phev", named, "名称 … プラグインハイブリッド");

  // 1. The book's contents chapter (its own name for the system it describes).
  const plugin = find(/プラグインハイブリッド|ＰＨＶ|\bPHV\b/, front) ?? find(/プラグインハイブリッドシステム/);
  if (plugin) return make("phev", plugin, "プラグインハイブリッドシステム");
  const fuelCell = find(/FC\s*システム|燃料電池車|燃料電池/, front) ?? find(/FC\s*スタック|燃料電池車/);
  if (fuelCell) return make("fcev", fuelCell, "FC システム / 燃料電池");
  const mild = find(/マイルドハイブリッド|Ｓ－?エネチャージ|S-?エネチャージ/, front);
  if (mild) return make("mhev", mild, "マイルドハイブリッド");
  const range = find(/レンジエクステンダー|\bREEV\b/, front) ?? find(/レンジエクステンダー/);
  if (range) return make("erev", range, "レンジエクステンダー");
  // A book written for the petrol AND the hybrid car (Toyota's `ハイブリッド車特有の語句はガソリン車特有の語句の後ろに
  // 書かれています` / `ガソリン車／ハイブリッド車`) proves no single powertrain: gating it would turn its own petrol cars
  // away. Claude's BU-ENG-41 check, 1 Dec; BU-ENG-54 reads the note up to the first chapter page and lets the contents
  // chapter prove the same when it labels rows `（ガソリン車）` and `（ハイブリッド車）`.
  if (contentsNameBothFuels(all) || find(BOTH_FUELS, frontMatter)) return null;
  const hybrid = find(/ハイブリッドシステム|ハイブリッド車/, front);
  if (hybrid) return make("hev", hybrid, "ハイブリッドシステム");
  // 1 Jan 2027: Nissan's e-POWER (Note, Serena, Kicks, X-Trail) is a petrol engine charging the motor's battery. Its
  // front pages say "電気自動車のような外部からの充電は必要ありません", which read as an electric car.
  const ePower = find(E_POWER_SYSTEM, frontMatter);
  if (ePower) return make("hev", ePower, "e-POWER システム");
  const electric = find(/電気自動車|ＥＶシステム|EV\s*システム/, front);
  if (electric) return make("bev", electric, "電気自動車 / EV システム");

  // 2. The specification table's own columns: a motor and no engine is a car with no engine.
  const tables = all.filter((page) => vehicleSpecTable(page.text));
  const noEngine = tables.find((page) => motorColumnIn(page.text) && !engineColumnIn(page.text));
  if (noEngine) {
    const hydrogen = /\b(圧縮水素ガス|水素|燃料電池)\b/.test(noEngine.text + all.map((p) => p.text).join(" "));
    return hydrogen
      ? make("fcev", noEngine, "電動機型式, no エンジン — and 水素 / 燃料電池")
      : make("bev", noEngine, "電動機型式, no エンジン");
  }
  // A table with an engine cell and a motor cell proves a hybrid row, but not that the book has no petrol row (a
  // Succeed-style table can print both), so it proves no single powertrain: the contents chapter above is the proof.

  // 74-18: the maintenance pages' own instructions to the hybrid system (`エンジンの暖機後にハイブリッドシステムを停止し`,
  // `ハイブリッドシステムが作動している状態`) prove a hybrid when no page names a petrol car (`ガソリン車`). The model
  // check reads a stored book from its stored pages only (the Noah HEV book's p.554–558, no front matter), and its fuel
  // table's `無鉛ガソリン` alone made the ZWR92W / ZWR96W petrol. A petrol-only book never tells you to stop its hybrid system.
  const runsHybrid = find(/ハイブリッドシステムを停止|ハイブリッドシステムが作動|ハイブリッドシステムを起動/);
  if (runsHybrid && !find(/ガソリン車/)) return make("hev", runsHybrid, "ハイブリッドシステムを停止 / が作動");

  // 3. The fuel table's own cells (never the whole book — see FUEL_TABLE).
  for (const page of all) {
    const cells = fuelTableCells(page.text);
    if (!cells.length) continue;
    for (const fuel of FUEL_TABLE) {
      if (!cells.some((cell) => fuel.re.test(cell))) continue;
      return {
        kind: "ice",
        fuel_type: fuel.fuel_type,
        fuel_category: fuel.fuel_category,
        engine_type: fuel.engine_type,
        evidence: fuel.word,
        pdf_page: page.pdf_page,
      };
    }
  }
  return null;
}

/**
 * R8-02: the powertrain clue the car matcher may use, and only for a book that prints no model code and no date. A
 * Honda Fit book gives neither, and the catalogue sells a 1,341 cc petrol car and a 1,339 cc hybrid one in the same
 * generation, so the matcher has to know which of the two the book is written for. Read from the book's own words,
 * never guessed, and never stored: the book's own `bookPowertrainOf` answer still decides its placement.
 *
 * 1. What `bookPowertrainOf` proves — `hev` / `phev` / `mhev` / `erev` are hybrids, `ice` is petrol.
 * 2. Else a word only a hybrid car's book prints about itself: ハイブリッド車特有 (the note on its own hybrid car),
 *    ハイブリッドシステム, 回生ブレーキ, 高電圧バッテリー, Honda's `IMA` system (the 2012 Fit Hybrid book, 30TF26102,
 *    never prints ハイブリッド at all — measured), モーターアシスト. A petrol book measured prints none of them; the
 *    bare word モーター does not count (a petrol book's wiper, starter and window motors are モーター too), and nor does
 *    Nissan's `4WD（モーターアシスト方式）`: a petrol Note, March or Cube whose rear wheels a small motor helps (1 Jan 2027).
 * 3. Else petrol: the book's own fuel table prints an unleaded petrol (無鉛レギュラーガソリン), and step 2 found no
 *    hybrid word anywhere.
 *
 * Anything else answers null, and the matcher then never narrows by kind. A battery or fuel-cell book answers null.
 */
/**
 * R8-05h: the powertrain saved on the book at upload. The proof (`book_powertrain`) when the book gives one; else,
 * only for a quiet book that prints no 型式 code and no engine code (every Honda book), the clue the matcher already
 * used to pick its generation. Without it a petrol GK Fit book filled the GP5 hybrid of the same years: the placement
 * gate reads the book's powertrain and had none. A book that prints codes keeps the proof alone, as before.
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

export function bookPowertrainClue(
  pages: Array<{ pdf_page: number; text: string }>,
  proved: BookPowertrain | null = bookPowertrainOf(pages),
): "hev" | "phev" | "mhev" | "erev" | "ice" | null {
  if (proved) {
    if (proved.kind === "ice") return "ice";
    if (proved.kind === "bev" || proved.kind === "fcev") return null;
    return proved.kind;
  }
  const all = pages
    .map((page) => String(page.text ?? "").normalize("NFKC"))
    .join("\n");
  if (!all.trim()) return null;
  // 74-18's own proof (エンジンの暖機後にハイブリッドシステムを停止し…) is a hybrid's instructions, not a note about
  // both kinds of car, so it counts here too.
  if (/ハイブリッド車特有|ハイブリッドシステム|回生ブレーキ|高電圧バッテリー|\bIMA\b|モーターアシスト(?!\s*方\s*式)/.test(all)) return "hev";
  if (/無鉛レギュラーガソリン|無鉛プレミアムガソリン|レギュラーガソリン|プレミアムガソリン/.test(all)) return "ice";
  return null;
}

/**
 * R8-05e: a Honda specifications page (`■ 仕様`): it prints the car's name and its engine size, `名称 フィット` and
 * `排気量 1,339 cm3`, and no 型式 table or engine code. The 250-page Fit book (30TF26102) prints フィット on that page
 * only, so without it the reader never saw the car's name and the Add vehicle form had no model.
 */
export function nameAndSizeSpecBlock(text: string): boolean {
  const t = String(text ?? "").normalize("NFKC");
  return /名称\s*[^\s0-9]/.test(t) && /排気量\s*[0-9]/.test(t);
}

/**
 * The specifications pages that name the car's model code and engine (BU-ENG-02, 29 Nov): a Japanese Toyota book
 * prints `車両仕様 · 型式 · エンジン · NGX10 8NR-FTS` deep in 仕様一覧 (p. 467 of 512), past the 100-character head
 * the reader gets for every other page, so the reader never saw the book's own codes and Roam asked for the engine.
 * Pages are scored by those headings and by printed engine codes; the best `max` pages with a model-code table or
 * an engine code win, best first. Pages already sent in full are left out by the caller.
 *
 * Only a page that prints the table's own columns counts as the table (`vehicleSpecTable`, BU-ENG-30): a book's
 * front memo page prints the blank `型式：` / `エンジン型式` labels and an illustration's reference code
 * (`KBGR050001`), which is not a car's model code and must never become one. A book with no 型式 table at all still
 * has a specifications page — its engine rows (`engineOnlySpecBlock`, BU-ENG-35) — and that page is read too.
 */
export function specificationPages(
  pages: Array<{ pdf_page: number; text: string }>,
  max = 2,
): Array<{ pdf_page: number; text: string }> {
  const scored = pages.map((page) => {
    const t = String(page.text ?? "").normalize("NFKC");
    const codes = new Set(engineCodesIn(t)).size;
    const table = vehicleSpecTable(t) || engineOnlySpecBlock(t) || nameAndSizeSpecBlock(t);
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
 * 1 Jan 2027: every page that prints a table of the car's values (tyres, bulbs, fluid amounts and brands). The reader
 * picks the pages from each page's first words alone, so a chapter whose pages all start `8-1. 仕様一覧` was picked with
 * holes: about 150 pages in 54 of 676 books were never read (2021 RAV4: 396 and 400 read, the tyre table on 399 not).
 * The page's own words decide here, so a table can no longer be skipped. Free: the text is already read.
 *
 * Two proofs: the table's own column titles (older books print no chapter heading on a table's second page), or the
 * chapter's heading at the top with values under it. The jacking and bulb-changing pages print a tyre size or a wattage
 * in passing and carry neither; the index and the contents pages are left out.
 */
export function valueTablePages<T extends { pdf_page: number; text: string }>(pages: T[]): T[] {
  return pages.filter((page) => {
    const t = String(page.text ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
    const head = t.slice(0, 140);
    // Older books print their headings with a gap between the letters (指 定 銘 柄), so Japanese words are matched closed up.
    const closed = t.replace(/ /g, "");
    const closedHead = closed.slice(0, 120);
    if (/索引|さくいん|^\d*[あかさたなはまやらわ]行/.test(closedHead)) return false;
    // The care chapter and the petrol station page print the same figures a second time: two readings of one value.
    if (/お手入れのしかた|簡単な点検|ガソリンスタンドでの情報/.test(closedHead)) return false;
    if (/\.{8,}/.test(closed) && !/kPa/.test(closed)) return false;
    const liquids = /フルード|クーラント|オイル|冷却水|燃料/.test(closed);
    const columns =
      (/タイヤサイズ/.test(closed) && /kPa/.test(closed) && /前輪/.test(closed) && /\d{3}\/\d{2}[A-Z]{0,2}R\d{2}|\d{3}R\d{2}/.test(closed) && !/応急用タイヤ(?:に|を)交換/.test(closed)) ||
      (/指定銘柄/.test(closed) && /容量\[L\]|容量\(L\)/.test(closed)) ||
      (/電球W\(ワット\)数|電球\(バルブ\).{0,40}W\(ワット\)数/.test(closed) && /ヘッドランプ|ヘッドライト|後退灯|方向指示灯/.test(closed));
    if (columns) return true;
    if (!/仕様一覧|メンテナンスデータ|サービスデータ|主要諸元|車両の?仕様/.test(closedHead) && !/(?:^|\s)仕様(?:\s|$|:)|\bspecifications?\b/i.test(head)) return false;
    const tyres = /\d{3}\/\d{2}[A-Z]{0,2}R\d{2}|\d{3}R\d{2}/.test(closed) && /kPa|空気圧|psi\b/.test(closed);
    const bulbs = /電球|バルブ|\bbulbs?\b/i.test(t) && /W\(?(?:ワット)?\)?数|\dW(?![a-z])/.test(closed) && !/同じW数の電球/.test(closed);
    const amounts = (/容量|規定量|使用量|交換量/.test(closed) || /\bcapacity\b/i.test(t)) && /\d\.\d/.test(t) && /\[L\]|\(L\)|\d\s*L\b|ℓ|リットル/.test(t);
    const brands = /指定銘柄/.test(closed) && liquids;
    return tyres || bulbs || amounts || brands;
  });
}

/**
 * The chapters a navigation / multimedia book is made of, in its own words. Toyota's navigation book (ナビゲーション
 * 取扱書) lists its chapters as ナビゲーション · オーディオ＆ビジュアル · 音声操作 · 情報 · 周辺監視 · ETC · ハンズフリー;
 * an owner's manual lists 運転する前に · 運転するときに · お手入れのしかた · 車両の仕様 instead (BU-ENG-23).
 */
const NAVIGATION_TOPICS = [
  /ナビゲーション/, /\bGPS\b/i, /オーディオ/, /ビジュアル/, /音声操作/, /ハンズフリー/, /\bG-?BOOK\b/i,
  /バックガイドモニター/, /\bETC\b/i, /地図/, /マルチメディア/, /Bluetooth/i, /ブルートゥース/i,
  // BU-ENG-68: the Coaster's DVD-player book (`coaster_dvd_201108.pdf`) names its player, discs and CDs instead.
  /\bDVD\b/i, /\bCD\b/, /プレーヤー/,
];

/**
 * A code-shaped token that is not a car's model code (BU-ENG-68): a voltage label (`AC100V`, the Voxy navigation
 * book's power outlet; the same label BU-ENG-42 met) or a part number whose digits start with 0 (`DR015JB`, the drive
 * recorder the 2017 Voxy navigation book describes). No car's model code has digits starting with 0.
 */
function notAModelCode(token: string): boolean {
  if (/^(?:AC|DC)\d{2,3}V$/.test(token)) return true;
  const digits = token.match(/[0-9]+/)?.[0] ?? "";
  return digits.startsWith("0");
}

/** A car's own vehicle-specifications chapter: its 型式 table (車両仕様 / 主要諸元 / 仕様一覧), or the English book's. */
const CAR_SPECS_CHAPTER = /車両仕様|主要諸元|仕様一覧|\bvehicle specifications?\b|\bmodel code\b/i;

/**
 * The chassis / model code an owner's manual prints on its specifications page: ZRR70G, NCP160V, GUN125, M900A.
 * A navigation book prints none, so one of these anywhere is proof the book is about a car, not a screen.
 */
const CHASSIS_CODE = /\b[A-Z]{2,4}[0-9]{2,3}[A-Z]{1,2}\b/g;

/**
 * Whether the book is the car maker's navigation / multimedia manual, worked out from the book's own text and never
 * from its file name (BU-ENG-23). It is one when **all** of these hold, so a real owner's manual is never swallowed:
 *
 * - the book's opening pages (its 目次) name at least three navigation topics — navigation, audio, voice control,
 *   hands-free, ETC, map, multimedia, Bluetooth. A navigation book names almost all of them; an owner's manual may
 *   mention one or two in passing (the Voxy book's 目次 says "read the navigation book too");
 * - it prints no car specifications chapter (車両仕様 / 主要諸元 / 仕様一覧, or an English model-code table). Every
 *   owner's manual has one: that is the page its 型式 code and engine are on;
 * - it prints no chassis code and no engine code anywhere. A navigation book has neither; an owner's manual has
 *   both on its specifications page.
 *
 * Checked on the real page text: the eight navigation books (5 Voxy, 3 Hilux, 3 Vitz, 1 Coaster) are all caught, and
 * the owners' manuals of the same cars (Voxy 2010, Voxy 2016, Noah 2012, C-HR petrol and hybrid, Hilux) are not.
 */
export function navigationManual(pages: Array<{ pdf_page: number; text: string }>): boolean {
  const front = pages
    .filter((page) => page.pdf_page <= 15)
    .map((page) => String(page.text ?? "").normalize("NFKC"))
    .join("\n");
  if (!front) return false;
  const topics = NAVIGATION_TOPICS.filter((topic) => topic.test(front)).length;
  if (topics < 3) return false;
  const every = pages.map((page) => String(page.text ?? "").normalize("NFKC"));
  if (every.some((text) => CAR_SPECS_CHAPTER.test(text))) return false;
  if (every.some((text) => engineCodesIn(text).length > 0)) return false;
  // BU-ENG-68: a book that prints the car's own maintenance figures is an owner's manual, however short: the Aqua's
  // `取扱説明書 抜粋版` (AQUA-HEV_UG_JP_*) has no 型式 table but prints `メンテナンスデータ（指定燃料・オイル量など）`,
  // the tyre pressures and the 36 L tank.
  if (every.some((text) => /メンテナンスデータ|指定燃料|オイル量|maintenance data/i.test(text))) return false;
  return !every.some((text) => (text.match(CHASSIS_CODE) ?? []).some((token) => !notAModelCode(token)));
}

// ---------------------------------------------------------------------------------------------------------------
// A file that is not a car maker's manual at all (owner, 4 Dec: "the app should recognise at upload when a file is
// not a car manual and refuse it"). A sibling of the navigation book (BU-ENG-23), never a replacement for it: a
// navigation book is still recognised by its own reader first, and this reader then says nothing about it.
// ---------------------------------------------------------------------------------------------------------------

/**
 * What a file that is not a car manual looks like, in the owner's own words. The kinds are the four things the owner
 * met on their own disk plus the one that is not readable at all:
 * - `no_text`: every page is a picture (a scan), so no figure can be read from it;
 * - `not_a_car`: it names no car maker and prints nothing a car's specifications page prints;
 * - `catalogue`: an accessories / parts catalogue (純正アクセサリー, 用品, 品番, a price list);
 * - `warranty`: a warranty or service booklet with no figures (保証書, 保証規定, 保証期間, 無償修理);
 * - `brochure`: a sales brochure (カタログ, メーカー希望小売価格, グレード, 装備一覧, 試乗).
 */
export type NotAManualKind = "no_text" | "not_a_car" | "catalogue" | "warranty" | "brochure";

/** What the reader decided: the kind, and the plain line the row and the server refusal both say. */
export type BookFactsNotAManual = { kind: NotAManualKind; reason: string };

/**
 * The plain reason for each kind, in the owner's words. One place: the row in Add car documents shows it, and it
 * travels with the book's facts so `upload-url` refuses the same file with the same sentence.
 */
export const NOT_A_MANUAL_REASONS: Record<NotAManualKind, string> = {
  no_text:
    "This file has no readable text: every page is a picture or a scan, so Roam cannot read a single figure from it. It is not a car maker's owner's manual or maintenance schedule, so Roam will not read it or add it to your library.",
  not_a_car:
    "This file is not about a car: it names no car maker and prints no car specifications, so it holds no maintenance values. It is not a car maker's owner's manual or maintenance schedule, so Roam will not read it or add it to your library.",
  catalogue:
    "This looks like an accessories or parts catalogue, not a car maker's owner's manual: it prints parts, part numbers and prices, and no car specifications. It holds no maintenance values, so Roam will not read it or add it to your library.",
  warranty:
    "This looks like a warranty or service booklet with no figures, not a car maker's owner's manual: it prints no car specifications. It holds no maintenance values, so Roam will not read it or add it to your library.",
  brochure:
    "This looks like a sales brochure, not a car maker's owner's manual: it prints prices, grades and equipment, and no car specifications. It holds no maintenance values, so Roam will not read it or add it to your library.",
};

/**
 * The car a specifications page is about, in its own words: the one thing that proves a file is a car document even
 * when it prints no maker's name in Latin letters. Deliberately broad — a word caught here only means "ask the AI as
 * before", never "refuse": the expensive mistake is refusing a real book, not missing a brochure.
 */
const CAR_WORDS =
  /車両|自動車|クルマ|エンジン|タイヤ|ブレーキ|ハンドル|シートベルト|トランスミッション|オイル|冷却水|\bcar\b|\bvehicle\b|\bengine\b|\btyre\b|\btire\b|\bbrake\b|\bwheel\b|\bgearbox\b|\btransmission\b/i;

/**
 * The words a car's own specifications pages print. A real owner's manual always has one of these (仕様一覧,
 * メンテナンスデータ, 指定燃料, 空気圧, 電球, オイル量); a brochure or a warranty booklet that prints one too is left
 * to the AI exactly as today. Plain `型式` is NOT here: a warranty card prints it for the car's registration.
 */
const SPEC_PAGE_WORDS =
  /仕様|諸元|排気量|空気圧|タイヤサイズ|電球|バルブ|油脂類|サービスデータ|指定燃料|メンテナンスデータ|燃料タンク|冷却水|オイル量|ホイールサイズ|\bspecifications?\b|\bcapacit(?:y|ies)\b|\btyre pressure\b|\btire pressure\b|\bbulbs?\b|\bengine oil\b|\bcoolant\b|\bwheel size\b|\bmaintenance data\b/i;

/** The other makers' own words (the catalogue holds them; a newcomer's book is never refused for its name). */
const OTHER_MAKER_WORDS =
  /\b(?:BMW|Mercedes|Audi|Volkswagen|VW|Ford|Opel|Peugeot|Citro[eë]n|Renault|Volvo|Hyundai|Kia|Fiat|Jeep|Chevrolet|Dodge|Tesla|BYD|Chery|Geely|Haval|Great Wall|Land Rover|Jaguar|Porsche|[ŠS]koda|Seat|Dacia|MAN|Isuzu|Hino|Mini|Rover)\b/i;

/** The words an accessories / parts catalogue prints about itself. */
const CATALOGUE_WORDS: RegExp[] = [
  /純正アクセサリー/,
  /アクセサリー/,
  /用品/,
  /パーツ/,
  /部品/,
  /適合表|適合車種/,
  /品番|部品番号/,
  /\baccessor(?:y|ies)\b/i,
  /\bparts? (?:catalogue|catalog|list|number)\b/i,
  /\bpart number\b/i,
];

/** The words a warranty or service booklet prints about itself (with no figures anywhere). */
const WARRANTY_WORDS: RegExp[] = [
  /保証書/,
  /保証規定/,
  /保証期間/,
  /新車保証/,
  /無償修理/,
  /延長保証/,
  /点検整備記録/,
  /\bwarranty\b/i,
  /\bguarantee\b/i,
];

/** The words a sales brochure prints about itself (with no specifications pages anywhere). */
const BROCHURE_WORDS: RegExp[] = [
  /カタログ/,
  /希望小売価格/,
  /価格表/,
  /グレード/,
  /装備一覧/,
  /販売店/,
  /試乗/,
  /見積/,
  /\bbrochure\b/i,
  /\bprice list\b/i,
  /\bequipment list\b/i,
];

/** How many of a kind's own words a book prints (each word counted once). */
function kindHits(words: RegExp[], text: string): number {
  return words.filter((word) => word.test(text)).length;
}

/**
 * Whether the file is not a car maker's manual at all, read from the text the browser already holds — no AI call and
 * no cost. Worked out in the owner's order, cheapest first:
 *
 * 1. nothing readable on any page (a scan, every page a picture) → NOT refused here (Claude review, 5 Dec): a scanned
 *    owner's manual is still a real manual, and the reader reads it from its page pictures exactly as before. Only
 *    the reader, which sees those pictures, may call it not a manual;
 * 2. a page that prints a car's specifications is a car document, so nothing else here may refuse it: every real
 *    owner's manual and every maintenance schedule prints one;
 * 3. no car maker's word and no car word anywhere → `not_a_car`;
 * 4. a catalogue / warranty / brochure that prints its own words at least twice and no specifications page → that kind.
 *
 * BU-ENG-23's navigation reader runs first (`readBookFacts`), so a navigation book is never called this. Checked on the
 * owner's real books: every Toyota fixture and every Honda Fit book in `bookFixtures.ts` and the 131 Honda books of the
 * dry run stay exactly what they were, and the brochure / catalogue / warranty fixtures are not refused by anything
 * else.
 */
export function notAManualBook(
  pages: Array<{ pdf_page: number; text: string }>,
): BookFactsNotAManual | null {
  const texts = (pages ?? []).map((page) => String(page?.text ?? "").normalize("NFKC"));
  const joined = texts.join("\n").trim();
  if (!joined) return null;
  // A car document that prints a specifications page is never refused here: the AI reads it exactly as it did before.
  if (texts.some((text) => SPEC_PAGE_WORDS.test(text))) return null;
  const maker = MAKER_WORDS.some((one) => one.re.test(joined)) || OTHER_MAKER_WORDS.test(joined);
  if (!maker && !CAR_WORDS.test(joined)) return { kind: "not_a_car", reason: NOT_A_MANUAL_REASONS.not_a_car };
  // The catalogue first, then the warranty booklet, then the sales brochure: the more specific kind wins.
  if (kindHits(CATALOGUE_WORDS, joined) >= 2) return { kind: "catalogue", reason: NOT_A_MANUAL_REASONS.catalogue };
  if (kindHits(WARRANTY_WORDS, joined) >= 2) return { kind: "warranty", reason: NOT_A_MANUAL_REASONS.warranty };
  if (kindHits(BROCHURE_WORDS, joined) >= 2) return { kind: "brochure", reason: NOT_A_MANUAL_REASONS.brochure };
  return null;
}

/**
 * Which kind an AI answer's own reason names, for the rare book the browser's readers could not decide (a brochure
 * that prints a specifications page, a foreign-language warranty booklet). The words are the AI's, in Japanese or
 * English; an answer that names none of them is kept as `not_a_car` (the safe plain line for "no car maker and no car
 * specifications").
 */
export function notAManualKindOf(reason: string | null | undefined): NotAManualKind {
  const text = String(reason ?? "").normalize("NFKC");
  if (!text.trim()) return "not_a_car";
  if (/アクセサリー|用品|部品|パーツ|カタログ|accessor|parts? (?:catalogue|catalog)|\bpart number\b/i.test(text)) {
    return "catalogue";
  }
  if (/保証|warranty|guarantee/i.test(text)) return "warranty";
  if (/ブローシュア|brochure|価格|販売|営業|sales|price|グレード|装備/i.test(text)) return "brochure";
  if (/読み取れ|文字|スキャン|scan|no text|picture|画像/i.test(text)) return "no_text";
  return "not_a_car";
}

// ---------------------------------------------------------------------------------------------------------------
// The 型式-table readers, moved here from batch/bookCar.ts (R9-2): the model codes, the engine cells and the size a
// page prints for an engine family are the book's facts, not the Add-car form's.
// ---------------------------------------------------------------------------------------------------------------

/** The 型式 / model-code header a specifications page prints (the English book prints `model code`). */
const SPEC_HEADER = /型\s*式|model\s*code/i;

/** Bulb / fluid / tyre words that look like a model code but are not one. */
const CHASSIS_NOISE = new Set([
  "HIR2",
  "D1S",
  "D2R",
  "D4S",
  "H11",
  "H16",
  "HB3",
  "HB4",
  "W21W",
  "T145",
  "T135",
  "T125",
  "SN",
  "SM",
  "SL",
  "ILSAC",
  "SAE",
]);

/** Collapse a page's text the way the 型式-table readers read it: NFKC, the dashes inside codes, one space. */
export function collapse(text: string): string {
  return dashInCodes(String(text ?? "").normalize("NFKC"))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * R1-01 (2 Dec): the Coaster 2011 / 2015 books print the LPG engine as `1ＢＺーＦＰＥ` — the katakana long-vowel mark
 * `ー` (which NFKC keeps) where a dash belongs. Unread, the BZB rows took the diesel N04C cell above them. Between a
 * letter or digit and a capital letter, `ー` and the other dash look-alikes are the code's dash.
 */
export function dashInCodes(text: string): string {
  return text.replace(/([A-Z0-9])\s*[ー‐‑–—−]\s*(?=[A-Z])/g, "$1-");
}

/**
 * A token that is only the front half of an engine code the page prints (`M20A-FKS` → `M20A`) is not a model code
 * (BU-ENG-29). The engine code's front is the token at the start of a line or after a space: a full model code's middle
 * part (`DBA-M900A-GBME` → `M900A`) is never cut, because the hyphen before it says the code carries on.
 */
const ENGINE_FRONT = /(^|[^A-Z0-9-])([A-Z][A-Z0-9]{3,9})\s*-\s*[A-Z]{2,4}(?![A-Z0-9])/g;

/** The engine codes' front halves on one page: `M20A` for `M20A-FKS`, never a whole code. */
function engineFronts(text: string): Set<string> {
  const out = new Set<string>();
  for (const match of text.matchAll(new RegExp(ENGINE_FRONT.source, "g"))) out.add(match[2]);
  return out;
}

/**
 * Toyota's illustration reference codes: `KB` + two to four letters + five or six digits (KBGR050001, KBGRI50001,
 * KBTA320102, KBGR810102). They are printed beside a picture, never in the 型式 / 車両仕様 table, and no car has one
 * as a model code (BU-ENG-30).
 */
const PICTURE_CODE = /^KB[A-Z]{2,4}\d{5,6}$/;

/**
 * A token that is only a voltage: `AC100V`, `DC12V`, `100V`, `12V`. The 100 V accessory power outlet is labelled
 * `AC100V` on the page that describes it, and a Crown book's index prints the entry `AC100V ... 473` under its own
 * `車両型式` / `車両仕様` entries — so that page was read as a specifications page and the outlet's label was saved as
 * a 型式 code on the three 2018–2020 Crown books (BU-ENG-42). A car's code always has letters before its digits (a
 * `V` suffix alone, `NHP160V`, is not a voltage), so this only ever matches a label.
 */
const VOLTAGE_LABEL = /^(?:AC|DC)?\d{2,3}V$/;

/**
 * The chassis / model codes a page prints: `NHP160V`, `NCP58G`, `ZYX11`, `M900A`. Read through NFKC (a JP table
 * prints `ＮＣＰ58Ｇ`). A token needs a digit and either two digits or a final letter, which keeps `HIR2`, `H4`,
 * `FF`, `4WD`, `1LM`, `LED` and `0W-20` out; a token that is only an engine code's front (`M20A` in `M20A-FKS`)
 * is never a model code; an illustration's reference code (`KBGR050001`) is never one either (BU-ENG-30); and a
 * voltage label (`AC100V`) is never one (BU-ENG-42).
 */
export function chassisCodesIn(text: string): string[] {
  const upper = collapse(text).toUpperCase();
  const engineFront = engineFronts(upper);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const token of upper.split(/[^A-Z0-9]+/)) {
    if (!token || token.length < 4 || token.length > 10) continue;
    if (!/^[A-Z]/.test(token)) continue;
    const digits = (token.match(/[0-9]/g) ?? []).length;
    if (!digits) continue;
    if (!(digits >= 2 || /[A-Z]$/.test(token))) continue;
    if (CHASSIS_NOISE.has(token)) continue;
    if (PICTURE_CODE.test(token)) continue;
    if (VOLTAGE_LABEL.test(token)) continue;
    if (engineFront.has(token)) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    out.push(token);
  }
  return out;
}

/**
 * The part of a specifications page that holds the 型式 / model-code table: from the table's own header to the end of
 * the page. A code printed above the header belongs to a picture or a note, not to the table (BU-ENG-30).
 */
export function specTableRegion(text: string): string {
  const header = SPEC_HEADER.exec(text);
  return header ? text.slice(header.index) : text;
}

/** The engine codes' own cells a 型式 table prints (`KF-VE`, `KF-VET`) — families like KF carry no digit (BU-ENG-36). */
export function engineCellsIn(region: string, modelCodes: string[]): string[] {
  const out = new Set<string>();
  for (const match of region.matchAll(/(?<![A-Z0-9-])([A-Z][A-Z0-9]{1,4})\s*-\s*([A-Z]{2,4})(?![A-Z0-9])/g)) {
    const family = match[1].toUpperCase();
    if (modelCodes.includes(family)) continue;
    out.add(`${family}-${match[2].toUpperCase()}`);
  }
  return [...out];
}

/** The family part of a printed engine code: `KF-VE` / `KF-VET` → `KF`, `M20A-FKS` → `M20A` (BU-ENG-36). */
export function engineFamily(code: string): string {
  return String(code ?? "").toUpperCase().split("-")[0];
}

/**
 * The size the book prints for an engine FAMILY, as its owner's memo gives it: `総排気量 996cc（1KR 型エンジン）` /
 * `1196cc（WA 型エンジン）` (BU-ENG-48). A book that prints one figure for the whole table (`総排気量 658cc`) gives none
 * here — that figure stays the table's own (BU-ENG-36/37).
 */
/** One specifications page as the Add-car form reads it (the pages the form is handed). */
export type BookSpecPage = { pdf_page: number; text: string };

function engineSizesIn(pages: BookSpecPage[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const page of pages) {
    const text = String(page.text ?? "").normalize("NFKC");
    for (const match of text.matchAll(/(\d{3,4})\s*cc\s*[（(]\s*([A-Z0-9]{1,5})\s*型\s*エンジン/g)) {
      const cc = Number(match[1]);
      const family = match[2].toUpperCase();
      if (cc > 0 && out[family] == null) out[family] = cc;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// R9-2: the facts. One record of what a book says, read once, where the pages are.
// ---------------------------------------------------------------------------------------------------------------

/**
 * One thing a book says: its value, the PDF page it was read on, the named reader that read it, and whether the book
 * proves it. `sure: true` means a page prints it (or the book's own proof gives it); `false` means it is only a clue —
 * the powertrain a quiet book was matched by, a maker named on an inner page, a `country` the book does not state. Every
 * fact is plain JSON: it travels to the server on `/identify` and `/upload-url` and is saved in
 * `maintenance_manual.identified`.
 */
export type BookFact<T> = {
  value: T;
  /** The PDF page the value was read on; null when the book gave it without a page (the file's own date). */
  pdf_page: number | null;
  /** The named reader that read it — one of `BOOK_READER`'s names. */
  rule: string;
  /** True: the book proves it. False: a clue only, used where a clue is enough (the matcher, never placement). */
  sure: boolean;
};

/** The named readers inside `readBookFacts`. A fact's `rule` is always one of these, and every one of them is used. */
export const BOOK_READER = {
  specsPages: "specification-pages",
  katashiki: "toyota-katashiki-table",
  katashikiName: "toyota-katashiki-name",
  hondaSpec: "honda-shiyou-page",
  hondaGrade: "honda-grade-header",
  printedEngines: "printed-engine-codes",
  displacement: "engine-displacement",
  engineSize: "engine-size-by-family",
  editionFirst: "edition-first-printing",
  editionCode: "edition-printed-code",
  fileMade: "file-made",
  powertrainProof: "powertrain-proof",
  powertrainClue: "powertrain-clue",
  fuelTable: "fuel-table",
  petrolParts: "petrol-car-parts",
  coversEvery: "covers-every-engine",
  navigation: "navigation-book",
  notAManual: "not-a-manual",
  makerWord: "maker-word",
  coverName: "cover-name",
  countryLanguage: "country-language",
  oilMonitor: "oil-monitor-chapter",
} as const;

/** Every named reader, for the tests and for a screen that lists what a book gave. */
export const BOOK_READERS: string[] = Object.values(BOOK_READER);

/** Which of the book's cars have an oil monitor: all of them, only some versions, or none. */
export type BookOilMonitor = "every_car" | "some_cars" | "none";

/** One page of the book as the browser holds it: its text, and its own printed lines when a reader needs them. */
export type BookPage = {
  pdf_page: number;
  text: string;
  /** The page's text runs, read only for the pages a reader needs the printed line of (a grade header, an edition). */
  items?: PdfTextItem[];
  /** The `仕様：<grade>` header, when the caller already read it. */
  grade?: string | null;
};

/** The PDF's own metadata (`getMetadata().info`), for the date the file was made. */
export type BookMetadata = Record<string, unknown> | null | undefined;

/** The powertrain a book gives, labelled: `proved` true is the book's own proof, false is a clue it was matched by. */
export type BookFactsPowertrain = {
  kind: BookPowertrainKind;
  fuel_type: string;
  fuel_category: string;
  engine_type: string;
  evidence: string;
  proved: boolean;
};

/** One specifications page's own grade and the engine size that grade's pages print. */
export type BookFactsGrade = { pdf_page: number; grade: string; cc: number | null };

/** One car's name, with the powertrain badge kept apart ("Fit" + "e:HEV", "Corolla" + "Hybrid"). */
export type BookFactsName = { name: string; badge: string | null };

/**
 * What one book says (R9-2). Read once from the pages the browser holds; the identify call, the Add-car form and the
 * upload all read these facts instead of the pages. `missing` names the facts the book gave no value for.
 */
export type BookFacts = {
  /** The maker, when a page prints it. */
  make: BookFact<string> | null;
  /** The car's name, with the powertrain badge kept apart. */
  model: BookFact<BookFactsName> | null;
  /** The 型式 / chassis codes its own table prints (`MZRA92W`, `GK3` in words). */
  model_codes: BookFact<string[]>;
  /** The engine codes its own specifications pages print (`8NR-FTS`, `KF-VE`). */
  engine_codes: BookFact<string[]>;
  /** Every 排気量 figure the book prints, in cc. */
  engine_cc: BookFact<number[]>;
  /** The size the book prints for an engine family (`996cc（1KR 型エンジン）` → { "1KR": 996 }). */
  engine_sizes: BookFact<Record<string, number>>;
  /** Each specifications page's own grade and the size its grade prints (`仕様：13G` → 1317). */
  grades: BookFact<BookFactsGrade[]>;
  /** `{ pdf page → cc }` for a book whose specifications pages name their grade; empty for a book that does not. */
  page_engine_cc: BookFact<Record<string, number>>;
  /** The powertrain the book gives, labelled proof or clue. */
  powertrain: BookFact<BookFactsPowertrain | null>;
  /** The petrol / hybrid clue the car matcher uses (ice / hev / phev / mhev / erev); null when the book gives none. */
  powertrain_clue: BookFact<"ice" | "hev" | "phev" | "mhev" | "erev" | null>;
  /** The book prints both a `ガソリン車` and a `ハイブリッド車` part: it is one book for both kinds of car. */
  proves_both_fuels: BookFact<boolean>;
  /** The engines its own petrol-car parts name (`WA-VE`, `1KR-VET`) — never the hybrid's. */
  petrol_engines: BookFact<string[]>;
  /** The fuel the book's own fuel table names, in the catalogue's own words. */
  fuel: BookFact<{ fuel_type: string; fuel_category: string; engine_type: string } | null>;
  /** The first edition the book prints. */
  edition: BookFact<{ year: number; month: number | null } | null>;
  /** The date the PDF file itself was made, as "YYYY-MM" (never printed in the book). */
  file_made: BookFact<string | null>;
  /** The PDF pages the book's own specifications are read from. */
  specs_pages: BookFact<number[]>;
  /** The maker's navigation / multimedia manual: not an owner's manual, holds no maintenance values. */
  navigation: BookFact<boolean>;
  /**
   * The file is not a car maker's manual at all (a scan, a sales brochure, an accessories or parts catalogue, a
   * warranty booklet, or a document that is not about a car). Null when it is a car document. Never set together with
   * `navigation`: the navigation reader runs first and this one then says nothing.
   */
  not_a_manual: BookFact<BookFactsNotAManual | null>;
  /** The book says its petrol and hybrid wording are both meant and prints no codes: it covers every engine it names. */
  covers_every_engine: BookFact<boolean>;
  /** Whether the book's cars tell the driver when the oil is due (Honda's オイルモニターシステム). Null: the book does not say. */
  oil_monitor: BookFact<BookOilMonitor | null>;
  /** The country the book is written for, when it says so. */
  country: BookFact<string | null>;
  /** The book's own language: Japanese or English. */
  language: BookFact<"ja" | "en" | null>;
  /** The facts the book gave no value for (their own names). */
  missing: string[];
};

/** The maker words a book prints for itself, most specific first. */
const MAKER_WORDS: Array<{ re: RegExp; make: string }> = [
  { re: /トヨタ|ＴＯＹＯＴＡ|TOYOTA/i, make: "Toyota" },
  { re: /ホンダ|ＨＯＮＤＡ|HONDA/i, make: "Honda" },
  { re: /レクサス|ＬＥＸＵＳ|LEXUS/i, make: "Lexus" },
  { re: /日産|ニッサン|ＮＩＳＳＡＮ|NISSAN/i, make: "Nissan" },
  { re: /スズキ|ＳＵＺＵＫＩ|SUZUKI/i, make: "Suzuki" },
  { re: /ダイハツ|ＤＡＩＨＡＴＳＵ|DAIHATSU/i, make: "Daihatsu" },
  { re: /マツダ|ＭＡＺＤＡ|MAZDA/i, make: "Mazda" },
  { re: /スバル|ＳＵＢＡＲＵ|SUBARU/i, make: "Subaru" },
  { re: /三菱|ＭＩＴＳＵＢＩＳＨＩ|MITSUBISHI/i, make: "Mitsubishi" },
];

/** The words a Japanese specifications table prints as its own column headers, never a car's name. */
const TABLE_HEADERS = new Set([
  "名称",
  "型式",
  "車両型式",
  "車両形式",
  "エンジン",
  "エンジン型式",
  "駆動方式",
  "電動機型式",
  "駆動機型式",
  "全長",
  "全幅",
  "全高",
  "ホイールベース",
  "車両重量",
  "排気量",
  "総排気量",
  "燃料",
  "燃料タンク容量",
  "タイヤ",
  "タイヤサイズ",
  "ホイールサイズ",
  "項目",
  "サービスデータ",
]);

/** A powertrain badge a name carries ("Fit e:HEV" is the hybrid Fit, not another model). */
const NAME_BADGE = /\b(?:e[:\-]?HEV|HEV|PHEV|PHV|MHEV|Hybrid|ハイブリッド)\b/i;

/** The type the fact helpers take: one value, its page, its reader and how sure it is. */
function factOf<T>(value: T, pdf_page: number | null, rule: string, sure = true): BookFact<T> {
  return { value, pdf_page, rule, sure };
}

/** The page the first non-empty value of a list was read on, or null. */
function firstPageOf(pages: Array<{ pdf_page: number }>): number | null {
  return pages.length ? pages[0].pdf_page : null;
}

/** The maker a book prints for itself, read near the front (and on its back page) so a passing mention never counts. */
function makerOf(pages: BookPage[]): BookFact<string> | null {
  const front = pages.filter((page) => page.pdf_page <= 15);
  const back = pages.filter((page) => page.pdf_page >= (pages[pages.length - 1]?.pdf_page ?? 0) - 3);
  for (const page of [...front, ...back]) {
    const text = String(page.text ?? "").normalize("NFKC");
    for (const maker of MAKER_WORDS) {
      if (!maker.re.test(text)) continue;
      // A word on the cover (the first two pages) is the book's own maker; a name on an inner page may be a sentence.
      return factOf(maker.make, page.pdf_page, BOOK_READER.makerWord, page.pdf_page <= 2);
    }
  }
  return null;
}

/**
 * The car's own name, with its powertrain badge kept apart. Two shapes a book prints:
 * - `名称 フィット` — a Honda specifications page names the car beside its own label (the 250-page Fit book prints its
 *   name on that page only, R8-05e);
 * - `名称 型式 エンジン 駆動方式 ノア MZRA92W …` — a Toyota table prints `名称` as a column header and the name right
 *   before its first 型式 code (the 2026 Noah book).
 */
function nameOf(pages: BookPage[]): BookFact<BookFactsName> | null {
  for (const page of pages) {
    const text = String(page.text ?? "").normalize("NFKC");
    if (nameAndSizeSpecBlock(text)) {
      const match = text.match(/(?<!エンジン)名称\s*[:：]?\s*([^\s0-9]{1,24})/);
      const name = match?.[1]?.trim();
      if (name && !TABLE_HEADERS.has(name)) {
        return factOf(splitBadge(name, page.pdf_page), page.pdf_page, BOOK_READER.hondaSpec, true);
      }
    }
    if (!vehicleSpecTable(text) || !/名称/.test(collapse(text))) continue;
    const collapsed = collapse(text);
    const table = specTableRegion(collapsed);
    const codes = chassisCodesIn(table);
    const firstCode = codes[0];
    if (!firstCode) continue;
    const before = table.slice(0, table.indexOf(firstCode));
    const tokens = before.replace(/[0-9]+/g, " ").split(/\s+/).filter(Boolean);
    // The header row ends on the last column word; the cell right after it is the car's name. A run that carries a
    // column word of its own (`駆動方式CROWN`, one text run of two cells) is not a name.
    let headerEnd = -1;
    for (let i = 0; i < tokens.length; i += 1) if (TABLE_HEADERS.has(tokens[i])) headerEnd = i;
    if (headerEnd < 0) continue;
    const name = tokens[headerEnd + 1];
    if (!name || !/^[^\s0-9]{1,24}$/.test(name)) continue;
    if ([...TABLE_HEADERS].some((header) => name.includes(header))) continue;
    return factOf(splitBadge(name, page.pdf_page), page.pdf_page, BOOK_READER.katashikiName, true);
  }
  return null;
}

/** A name with its powertrain badge taken out ("Fit e:HEV" → { name: "Fit", badge: "e:HEV" }). */
function splitBadge(name: string, pdfPage: number | null): BookFactsName {
  const match = String(name ?? "").normalize("NFKC").match(NAME_BADGE);
  if (!match) return { name: String(name ?? "").trim(), badge: null };
  const stripped = String(name)
    .normalize("NFKC")
    .replace(NAME_BADGE, " ")
    .replace(/\s+/g, " ")
    .trim();
  return { name: stripped || String(name ?? "").trim(), badge: match[0] };
}

/** The words a cover prints after a maker's name that are not the car's name. */
const NAME_STOP_WORDS = new Set([
  "取扱説明書",
  "オーナーズマニュアル",
  "取扱書",
  "整備解説書",
  "マニュアル",
  "manual",
  "owner's",
  "owners",
  "instructions",
]);

/** One token of a car's name: a Latin word ("Fit", "e:HEV", "C-HR"), a katakana word or a kanji word. */
const MODEL_WORD = /^(?:[A-Za-z][A-Za-z0-9:._-]*|[ァ-ヶー]{2,}|[一-鿿]{2,})$/;

/**
 * The car's name a cover prints right after the maker's own word: `Honda Fit e:HEV 取扱説明書` is the Fit, and its
 * `e:HEV` badge is the hybrid one (R8-05d). Read only on the cover (PDF page 1) and only when no specifications page
 * prints a name of its own, so a body page's sentence is never read as a car's name.
 */
function coverNameOf(pages: BookPage[]): BookFact<BookFactsName> | null {
  const cover = pages.find((page) => page.pdf_page === 1) ?? pages[0];
  if (!cover) return null;
  const text = String(cover.text ?? "").normalize("NFKC");
  const hits = MAKER_WORDS.map((maker) => ({ maker, at: text.search(maker.re) })).filter((hit) => hit.at >= 0);
  if (!hits.length) return null;
  hits.sort((a, b) => a.at - b.at);
  const hit = hits[0];
  const word = text.slice(hit.at).match(hit.maker.re)?.[0] ?? "";
  const after = text.slice(hit.at + word.length);
  const words: string[] = [];
  for (const token of after.split(/\s+/).filter(Boolean)) {
    if (NAME_STOP_WORDS.has(token.toLowerCase()) || NAME_STOP_WORDS.has(token)) break;
    if (!MODEL_WORD.test(token)) break;
    words.push(token);
    if (words.length >= 2) break;
  }
  if (!words.length) return null;
  return factOf(splitBadge(words.join(" "), cover.pdf_page), cover.pdf_page, BOOK_READER.coverName, true);
}

/** The book's own language: Japanese when it prints kana or kanji, English when it prints words only. */
function languageOf(pages: BookPage[]): "ja" | "en" | null {
  const text = pages.map((page) => String(page.text ?? "")).join(" ");
  if (!text.trim()) return null;
  if (/[぀-ヿ]/.test(text)) return "ja";
  if (/[一-鿿]/.test(text)) return "ja";
  if (/[A-Za-z]{3,}/.test(text)) return "en";
  return null;
}

/** The country, only when the book itself says it ("Printed in Japan", `日本国内向け`, `発行所`). */
function countryOf(pages: BookPage[]): BookFact<string | null> {
  for (const page of pages) {
    const text = String(page.text ?? "").normalize("NFKC");
    if (/Printed in Japan/i.test(text)) return factOf("Japan", page.pdf_page, BOOK_READER.countryLanguage, true);
    if (/日本国内向け|日本国内専用|発行所/.test(text)) return factOf("Japan", page.pdf_page, BOOK_READER.countryLanguage, false);
  }
  return factOf(null, null, BOOK_READER.countryLanguage, false);
}

/** The edition, and which of the two readers a book prints its edition with. */
function editionOf(pages: BookPage[]): { edition: BookEdition; rule: string } | null {
  const withItems = pages
    .filter((page) => Array.isArray(page.items) && page.items.length)
    .map((page) => ({ pdf_page: page.pdf_page, items: page.items as PdfTextItem[] }));
  const edition = firstEditionFromPages(withItems);
  if (!edition) return null;
  const byFirstPrinting = withItems.some((page) =>
    textLines(page.items ?? []).some((line) => /初版/.test(line.map((item) => item.str).join(" "))),
  );
  return { edition, rule: byFirstPrinting ? BOOK_READER.editionFirst : BOOK_READER.editionCode };
}

/** The first page whose text holds a word, for a fact's `pdf_page`. */
function pageWith(pages: BookPage[], re: RegExp): number | null {
  const found = pages.find((page) => re.test(String(page.text ?? "").normalize("NFKC")));
  return found ? found.pdf_page : null;
}

/**
 * Does the car have an oil monitor? The book gives it a chapter of its own, and marks that chapter's name (✤, or
 * 装着車 / 装備車) when only some versions have one. "None" is said only by a book that prints its engine oil in Japanese
 * and never names the system; any other silence stays unknown. The page is where the chapter starts: the first of the
 * longest run of pages that name it.
 */
function oilMonitorOf(pages: BookPage[]): { value: BookOilMonitor | null; pdf_page: number | null } {
  const texts = pages.map((page) => ({
    pdf_page: page.pdf_page,
    text: String(page.text ?? "").normalize("NFKC").replace(/\s+/g, ""),
  }));
  const named = texts.filter((page) => /オイルモニター?システム/.test(page.text));
  if (!named.length) {
    return { value: texts.some((page) => page.text.includes("エンジンオイル")) ? "none" : null, pdf_page: null };
  }
  let best = { from: named[0].pdf_page, length: 0 };
  let run = { from: named[0].pdf_page, length: 0 };
  for (const { pdf_page } of [...named].sort((a, b) => a.pdf_page - b.pdf_page)) {
    run = pdf_page === run.from + run.length ? { ...run, length: run.length + 1 } : { from: pdf_page, length: 1 };
    if (run.length > best.length) best = run;
  }
  const someOnly = named.some((page) => /オイルモニター?システム(?:[✤★*※]|非?装[着備]車)/.test(page.text));
  return { value: someOnly ? "some_cars" : "every_car", pdf_page: best.from };
}

/** The pages a book prints its own 型式 / specifications table on (the pages `readBookSpecs` reads). */
function tablePagesOf(pages: BookPage[]): BookPage[] {
  return pages.filter((page) => {
    const text = String(page.text ?? "");
    return vehicleSpecTable(text) || engineOnlySpecBlock(text);
  });
}

/**
 * The engine-family codes an engine-only page's own rows print (`KF型（ターボ車以外）` / `KF型（ターボ車）` → `KF`,
 * BU-ENG-35). A book with no 型式 table names its engine this way and no other.
 */
function engineRowCodes(text: string): string[] {
  const out = new Set<string>();
  for (const match of String(text ?? "").normalize("NFKC").matchAll(ENGINE_ROW)) {
    const code = match[0].match(/^[A-Z][A-Z0-9]{0,4}/)?.[0];
    if (code) out.add(code);
  }
  return [...out];
}

/** The 型式 table's region on one page, collapsed the way its readers read it. */
function tableRegionOf(page: BookPage): { collapsed: string; region: string; modelCodes: string[] } {
  const collapsed = collapse(String(page.text ?? ""));
  const table = vehicleSpecTable(collapsed);
  const region = table ? specTableRegion(collapsed) : collapsed;
  return { collapsed, region, modelCodes: table ? chassisCodesIn(region) : [] };
}

/**
 * Read what one book says from the pages the browser holds (R9-2). Pure: no PDF, no network, no browser. Every value
 * comes from a named reader, so the fact that counts says which rule gave it, and `missing` names what the book did not
 * give. A navigation book is recognised here too, before any reader call.
 */
export function readBookFacts(pages: BookPage[], metadata: BookMetadata = null): BookFacts {
  const all: BookPage[] = (pages ?? [])
    // A page with no text still counts when its own printed lines were read for it (a back cover's edition line).
    .filter((page) => page && (String(page.text ?? "").trim() || (Array.isArray(page.items) && page.items.length)))
    .map((page) => ({
      pdf_page: Number(page.pdf_page),
      text: String(page.text ?? ""),
      items: page.items,
      grade: page.grade ?? null,
    }));

  // The 型式 / model codes its own table prints, page by page.
  const model_code_pages: Array<{ pdf_page: number; codes: string[] }> = [];
  const engine_code_pages: Array<{ pdf_page: number; codes: string[] }> = [];
  for (const page of tablePagesOf(all)) {
    const { collapsed, region, modelCodes } = tableRegionOf(page);
    model_code_pages.push({ pdf_page: page.pdf_page, codes: modelCodes });
    const table = vehicleSpecTable(collapsed);
    const printed = [
      ...new Set([
        ...engineCodesIn(collapsed).map((code) => code.toUpperCase()),
        ...(table ? engineCellsIn(region, modelCodes) : engineRowCodes(collapsed)),
      ]),
    ];
    engine_code_pages.push({ pdf_page: page.pdf_page, codes: printed });
  }
  const modelCodes = [...new Set(model_code_pages.flatMap((page) => page.codes))];
  const engineCodes = [...new Set(engine_code_pages.flatMap((page) => page.codes))];
  const modelCodesPage = model_code_pages.find((page) => page.codes.length)?.pdf_page ?? null;
  const engineCodesPage = engine_code_pages.find((page) => page.codes.length)?.pdf_page ?? null;

  // The 排気量 figures, and the size a page prints for an engine family.
  const engineCc = bookEngineCcs(all);
  // The page the first figure was printed on, read the same way `bookEngineCcs` reads it (NFKC, thousands commas away).
  const engineCcPage = all.find((page) => displacementCcsIn(page.text).length)?.pdf_page ?? null;
  const engineSizes = engineSizesIn(all);

  // The grade a specifications page heads itself with, and the size that grade's pages print.
  const gradeByPage = new Map<number, string | null>();
  for (const page of all) {
    const own = String(page.grade ?? "").trim();
    gradeByPage.set(page.pdf_page, own || (Array.isArray(page.items) ? gradeHeaderOf(page.items) : null));
  }
  const pageEngineCc = pageEngineCcMap(
    all.map((page) => ({ pdf_page: page.pdf_page, text: page.text, grade: gradeByPage.get(page.pdf_page) ?? null })),
  );
  const grades: BookFactsGrade[] = [...gradeByPage.entries()]
    .filter(([, grade]) => Boolean(grade))
    .map(([pdfPage, grade]) => ({ pdf_page: pdfPage, grade: String(grade), cc: pageEngineCc[String(pdfPage)] ?? null }))
    .sort((a, b) => a.pdf_page - b.pdf_page);

  // The powertrain: the book's own proof, else the clue the matcher may use, labelled so neither is ever mistaken.
  const proof = bookPowertrainOf(all);
  const clue = bookPowertrainClue(all, proof);
  const quietBook = !modelCodes.length && !engineCodes.length;
  const powertrain: BookFact<BookFactsPowertrain | null> = proof
    ? factOf({ ...proof, proved: true }, proof.pdf_page, BOOK_READER.powertrainProof, true)
    : clue && quietBook
      ? factOf(
        { kind: clue, ...powertrainWords(clue), evidence: "", proved: false },
        pageWith(all, POWERTRAIN_CLUE_WORDS),
        BOOK_READER.powertrainClue,
        false,
      )
      : factOf(null, null, BOOK_READER.powertrainProof, false);

  // The fuel the book's own fuel table names (never a whole-book word search: every petrol book warns against 軽油).
  let fuel: BookFacts["fuel"] = factOf(null, null, BOOK_READER.fuelTable, false);
  for (const page of all) {
    const cells = fuelTableCells(String(page.text ?? "").normalize("NFKC"));
    if (!cells.length) continue;
    const found = FUEL_TABLE.find((one) => cells.some((cell) => one.re.test(cell)));
    if (!found) continue;
    fuel = factOf(
      { fuel_type: found.fuel_type, fuel_category: found.fuel_category, engine_type: found.engine_type },
      page.pdf_page,
      BOOK_READER.fuelTable,
      true,
    );
    break;
  }

  const parts = petrolCarParts(all);
  const edition = editionOf(all);
  const specsPages = bookSpecPages(all).map((page) => page.pdf_page);
  const fileMade = pdfFileMade(metadata);
  const language = languageOf(all);
  const country = countryOf(all);
  const make = makerOf(all);
  const model = nameOf(all) ?? coverNameOf(all);
  // A navigation book keeps its own reader (BU-ENG-23): it is never also called "not a car manual", so the two kinds
  // can never disagree about the same file.
  const navigation = navigationManual(all);
  const notManual = navigation ? null : notAManualBook(all);
  const oilMonitor = oilMonitorOf(all);

  const facts: BookFacts = {
    make,
    model,
    model_codes: factOf(modelCodes, modelCodesPage, BOOK_READER.katashiki, true),
    engine_codes: factOf(engineCodes, engineCodesPage, BOOK_READER.printedEngines, true),
    engine_cc: factOf(engineCc, engineCcPage, BOOK_READER.displacement, true),
    engine_sizes: factOf(engineSizes, pageWith(all, /cc\s*[（(]\s*[A-Z0-9]+\s*型\s*エンジン/), BOOK_READER.engineSize, true),
    grades: factOf(grades, firstPageOf(grades), BOOK_READER.hondaGrade, true),
    page_engine_cc: factOf(pageEngineCc, firstPageOf(grades), BOOK_READER.hondaGrade, true),
    powertrain,
    powertrain_clue: factOf(clue, pageWith(all, POWERTRAIN_CLUE_WORDS), BOOK_READER.powertrainClue, Boolean(proof)),
    proves_both_fuels: factOf(parts.provesBoth, firstPageOf(parts.pdf_pages.map((pdf_page) => ({ pdf_page }))), BOOK_READER.petrolParts, true),
    petrol_engines: factOf(parts.engines, firstPageOf(parts.pdf_pages.map((pdf_page) => ({ pdf_page }))), BOOK_READER.petrolParts, true),
    fuel,
    edition: edition
      ? factOf({ year: edition.edition.year, month: edition.edition.month }, edition.edition.pdf_page, edition.rule, true)
      : factOf(null, null, BOOK_READER.editionFirst, false),
    file_made: factOf(fileMade, null, BOOK_READER.fileMade, Boolean(fileMade)),
    specs_pages: factOf(specsPages, firstPageOf(specsPages.map((pdf_page) => ({ pdf_page }))), BOOK_READER.specsPages, specsPages.length > 0),
    navigation: factOf(navigation, null, BOOK_READER.navigation, true),
    not_a_manual: factOf(notManual, null, BOOK_READER.notAManual, notManual != null),
    covers_every_engine: factOf(coversEveryEngine(all), null, BOOK_READER.coversEvery, true),
    oil_monitor: factOf(oilMonitor.value, oilMonitor.pdf_page, BOOK_READER.oilMonitor, oilMonitor.value != null),
    country,
    language: factOf(language, null, BOOK_READER.countryLanguage, Boolean(language)),
    missing: [],
  };
  facts.missing = missingFacts(facts);
  return facts;
}

/** The words the powertrain clue is read from (R8-02's clue list, and the petrol words it falls back to). */
const POWERTRAIN_CLUE_WORDS = /ハイブリッド車特有|ハイブリッドシステム|回生ブレーキ|高電圧バッテリー|\bIMA\b|モーターアシスト|無鉛レギュラーガソリン|無鉛プレミアムガソリン|レギュラーガソリン|プレミアムガソリン/;

/** The facts a book gave no value for, by their own names. */
function missingFacts(facts: BookFacts): string[] {
  const missing: string[] = [];
  if (!facts.make) missing.push("make");
  if (!facts.model) missing.push("model");
  if (!facts.model_codes.value.length) missing.push("model_codes");
  if (!facts.engine_codes.value.length) missing.push("engine_codes");
  if (!facts.engine_cc.value.length) missing.push("engine_cc");
  if (!Object.keys(facts.engine_sizes.value).length) missing.push("engine_sizes");
  if (!facts.grades.value.length) missing.push("grades");
  if (!Object.keys(facts.page_engine_cc.value).length) missing.push("page_engine_cc");
  if (!facts.powertrain.value) missing.push("powertrain");
  if (!facts.fuel.value) missing.push("fuel");
  if (!facts.edition.value) missing.push("edition");
  if (!facts.file_made.value) missing.push("file_made");
  if (!facts.specs_pages.value.length) missing.push("specs_pages");
  if (!facts.oil_monitor.value) missing.push("oil_monitor");
  if (!facts.country.value) missing.push("country");
  if (!facts.language.value) missing.push("language");
  return missing;
}

/**
 * R9-2: the powertrain saved on the book at upload, from its facts. The proof when the book gives one; else — only for
 * a quiet book that prints no 型式 code and no engine code (every Honda book) — the clue it was matched by.
 */
export function uploadPowertrainOfFacts(facts: BookFacts | null | undefined): string | null {
  const powertrain = facts?.powertrain.value ?? null;
  if (!powertrain) return null;
  if (powertrain.proved) return powertrain.kind;
  if ((facts?.model_codes.value ?? []).length || (facts?.engine_codes.value ?? []).length) return null;
  return powertrain.kind;
}

/** The printed engine and model codes a book's specifications pages give, for the read answer's own merge. */
export function printedCodesOf(facts: BookFacts | null | undefined): { engines: string[]; models: string[] } {
  return { engines: facts?.engine_codes.value ?? [], models: facts?.model_codes.value ?? [] };
}
