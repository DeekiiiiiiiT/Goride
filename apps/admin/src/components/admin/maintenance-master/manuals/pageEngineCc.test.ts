/**
 * R8-05b (docs/manuals-self-running-audit.md §4 "R8-05 planned"): the engine size each specifications page is for.
 *
 * A Honda Fit book prints no 型式 table, so the only thing that says which engine a page's figures are for is the page's
 * own header: `仕様：13G` (排気量 1,317), `仕様：15X` / `仕様：RS` (排気量 1,496). The facts below are the measured page
 * pattern of the owner's 30T5A6013 (p279–281 13G, p282–283 15X, p284–285 RS) and its sibling books — page numbers and
 * text only, no PDF is in the repo.
 */
import { describe, expect, it } from "vitest";
import { buildUploadStart, gradeHeaderOf, pageEngineCcMap } from "./identifyFile";
import type { IdentifyResult } from "./manualsApi";
import type { PdfTextItem } from "./pdfTools";

/** One page as the map builder reads it: its PDF page, its grade header, and the text the browser already holds. */
const page = (pdf_page: number, grade: string | null, text = "") => ({ pdf_page, grade, text });

/** `仕様：13G … 排気量 1,317 cm 3 …`: what a specifications page of 30T5A6013 prints, trimmed. */
const specText = (grade: string, cc?: number) =>
  [`仕様：${grade}`, "主要諸元", "全長 3,990 mm", cc == null ? "" : `排気量 ${cc.toLocaleString("en-US")} cm 3`, "最高出力 73 kW"]
    .filter(Boolean)
    .join(" ");

/** The measured 30T5A6013 pattern: 13G on p279–281 (its 排気量 on p280), 15X on p282–283, RS on p284–285. */
const T5A6013 = [
  page(279, "13G", specText("13G")),
  page(280, "13G", specText("13G", 1317)),
  page(281, "13G", specText("13G")),
  page(282, "15X", specText("15X", 1496)),
  page(283, "15X", specText("15X")),
  page(284, "RS", specText("RS", 1496)),
  page(285, "RS", specText("RS")),
];

/** The text run of a page's own top line, as pdf.js hands it back: "仕様：" and the grade are two runs. */
const headerRun = (grade: string): PdfTextItem[] => [
  { str: "仕様：", x: 40, y: 720, width: 34 },
  { str: grade, x: 78, y: 720, width: 26 },
  { str: "主要諸元", x: 40, y: 700, width: 50 },
];

describe("the specifications page → engine size map (R8-05b)", () => {
  it("the 30T5A6013 pattern: every page of a grade gets that grade's 排気量", () => {
    expect(pageEngineCcMap(T5A6013)).toEqual({
      279: 1317,
      280: 1317,
      281: 1317,
      282: 1496,
      283: 1496,
      284: 1496,
      285: 1496,
    });
  });

  it("the header is the whole line: a page headed 仕様：Hybrid RS is not the 仕様：Hybrid page", () => {
    const pages = [
      page(400, "Hybrid", specText("Hybrid", 1496)),
      page(401, "Hybrid RS", specText("Hybrid RS")),
    ];
    // If "Hybrid" were read as the grade of both pages, the Hybrid RS page would take the Hybrid page's 1,496.
    expect(pageEngineCcMap(pages)).toEqual({ 400: 1496 });
    expect(gradeHeaderOf(headerRun("Hybrid RS"))).toBe("Hybrid RS");
    expect(gradeHeaderOf(headerRun("Hybrid"))).toBe("Hybrid");
  });

  it("a grade whose pages print two different sizes gets nothing; a grade with one keeps it", () => {
    const pages = [
      page(500, "15X", specText("15X", 1496)),
      page(501, "15X", specText("15X", 1497)),
      page(502, "13G", specText("13G", 1317)),
    ];
    expect(pageEngineCcMap(pages)).toEqual({ 502: 1317 });
  });

  it("a Toyota book prints no 仕様：<grade> header, so its map is empty and nothing narrows", () => {
    // The real C-HR petrol page: 車両仕様, 型式, エンジン — and no 仕様： line anywhere.
    const toyota = page(467, null, "465 8-1. 仕様一覧 8 車両情報 車両仕様 型式 エンジン 駆動方式 NGX10 8NR-FTS （1.2 L ガソリン） FF（前輪駆動）");
    expect(pageEngineCcMap([toyota])).toEqual({});
    // A page whose header cannot be read (no items) answers nothing, never a guessed grade.
    // R8-05 review: a contents line names a grade and its start page, never this page own grade.
    expect(gradeHeaderOf([{ str: "仕様：13G ............................ 278", x: 40, y: 720, width: 300 }])).toBeNull();
    expect(gradeHeaderOf([{ str: "仕様：13G   278", x: 40, y: 720, width: 120 }])).toBeNull();
    expect(gradeHeaderOf([{ str: "仕様：1.3L", x: 40, y: 720, width: 60 }])).toBe("1.3L");
    expect(gradeHeaderOf([])).toBeNull();
    expect(gradeHeaderOf([{ str: "仕様：", x: 40, y: 720, width: 34 }])).toBeNull();
  });
});

const answer = (over: Partial<IdentifyResult> = {}): IdentifyResult => ({
  make: "Honda",
  model: "Fit",
  title: "Honda Fit owner's manual",
  doc_type: "owners_manual",
  market: "JP",
  country: "Japan",
  printed_date: null,
  page_offset: 0,
  page_count: 295,
  pages: [{ pdf_page: 280, printed_page: 278, reason: "specifications" }],
  families: [{ platform_id: "gk3", name: "GK3 — Honda Fit", label: "GK3", make: "Honda", model: "Fit", years: [{ from: 2013, to: 2020 }] }],
  year_from: null,
  year_to: null,
  years_from_printed_date: false,
  fields: {},
  unsure: [],
  message: "Roam read this as a Honda Fit.",
  ...over,
});

describe("the upload start keeps the page → engine map (R8-05b)", () => {
  const start = (found: IdentifyResult) =>
    buildUploadStart({
      found,
      targets: found.families,
      presetPlatformId: "gk3",
      market: "JP",
      docType: "owners_manual",
      title: "Honda Fit owner's manual",
      sha256: "a".repeat(64),
      pageCount: 295,
      fileBytes: 1024,
      pdfPages: [280],
      offset: 0,
      country: "Japan",
    });

  it("the identify answer's map travels with the upload, so it is saved on the book", () => {
    expect(start(answer({ page_engine_cc: { 280: 1317, 284: 1496 } })).page_engine_cc).toEqual({ 280: 1317, 284: 1496 });
  });

  it("a book with no such pages sends no map (a Toyota book is unchanged)", () => {
    expect(start(answer({ page_engine_cc: {} })).page_engine_cc).toBeUndefined();
    expect(start(answer()).page_engine_cc).toBeUndefined();
  });
});
