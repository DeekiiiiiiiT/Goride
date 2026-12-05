/**
 * BU-ENG-23 — a navigation / multimedia book is not an owner's manual.
 *
 * Every page below is the real text layer of the owner's own PDFs, cut with pdf.js and the repo's CJK cmaps
 * (see bookFixtures.ts). The rule reads the book's own 目次 and headings, never its file name.
 */
import { describe, expect, it } from "vitest";
import { addPrintedCodes, coversEveryEngine, navigationManual, specificationPages } from "./identifyFile";
import { NAVIGATION_BOOK_PAGES, OWNERS_MANUAL_IMAGE_COVER_PAGES, SERVICE_SCHEDULE_PAGES } from "./bookFixtures";
import type { IdentifyResult } from "./manualsApi";

describe("navigationManual — the book's own text says what it is", () => {
  it("catches the Voxy 2014 navigation book: its 目次 is navigation, audio, ETC and hands-free", () => {
    expect(navigationManual(NAVIGATION_BOOK_PAGES)).toBe(true);
  });

  it("the navigation book prints ノア / ヴォクシー / エスクァイア in its 目次, so a file name never decides", () => {
    // pdf.js puts a space where the page breaks a glyph run, so the names are compared without spaces.
    const front = NAVIGATION_BOOK_PAGES.filter((p) => p.pdf_page === 3).map((p) => p.text).join(" ").replace(/\s+/g, "");
    expect(front).toContain("ノア");
    expect(front).toContain("ヴォクシー");
    expect(front).toContain("エスクァイア");
    // No car specifications and no chassis code anywhere: exactly what makes it a navigation book.
    expect(NAVIGATION_BOOK_PAGES.some((p) => /車両仕様|主要諸元|仕様一覧/.test(p.text))).toBe(false);
    expect(NAVIGATION_BOOK_PAGES.some((p) => /\b[A-Z]{2,4}[0-9]{2,3}[A-Z]{1,2}\b/.test(p.text))).toBe(false);
  });

  it("does not catch the real Voxy owner's manual, whose cover is a picture and whose name is printed nowhere", () => {
    expect(navigationManual(OWNERS_MANUAL_IMAGE_COVER_PAGES)).toBe(false);
    // The 目次 alone mentions the navigation book in passing ("read the navigation book too"), and is still not one.
    const contents = OWNERS_MANUAL_IMAGE_COVER_PAGES.filter((p) => p.pdf_page >= 3 && p.pdf_page <= 6);
    expect(navigationManual(contents)).toBe(false);
  });

  it("does not catch a maintenance list (点検整備方式)", () => {
    expect(navigationManual(SERVICE_SCHEDULE_PAGES)).toBe(false);
  });

  it("an empty page list is not a navigation book (a scan is read as before)", () => {
    expect(navigationManual([])).toBe(false);
  });
});

describe("an owner's manual with a picture cover is still named and matched from its 型式 page", () => {
  it("finds the 車両仕様 table (PDF p.372) and adds the codes it prints", () => {
    const specs = specificationPages(OWNERS_MANUAL_IMAGE_COVER_PAGES);
    expect(specs.map((p) => p.pdf_page)).toEqual([372]);
    expect(specs[0].text).toContain("型式");
    expect(specs[0].text).toContain("3ZR-FAE");

    // The reader answers the make and model from the cover picture; the codes come from the page it is sent in full.
    const answer = {
      make: "Toyota",
      model: "Voxy",
      title: "Toyota Voxy",
      doc_type: "owners_manual",
      market: "JP",
      printed_date: null,
      page_offset: 2,
      page_count: 392,
      pages: [],
      model_codes: [],
      engine_codes: [],
      engines: [{ code: "3ZR-FAE", type: null, cars: 2, models: ["ZRR70W", "ZRR75W"] }],
      families: [],
      year_from: 2010,
      year_to: 2013,
      years_from_printed_date: false,
      fields: {},
      unsure: [],
      message: "",
    } as unknown as IdentifyResult;
    const filled = addPrintedCodes(answer, OWNERS_MANUAL_IMAGE_COVER_PAGES);
    expect(filled.engine_codes).toEqual(["3ZR-FAE"]);
    // Only codes an offered car has are added (the catalogue's ZRR70W / ZRR75W Voxy cars).
    expect(filled.model_codes?.sort()).toEqual(["ZRR70W", "ZRR75W"]);
    // It prints 型式 and an engine code, so it is never "every engine".
    expect(coversEveryEngine(OWNERS_MANUAL_IMAGE_COVER_PAGES)).toBe(false);
  });
});

/**
 * BU-ENG-68 — three navigation / multimedia books on the owner's disk were still read as owner's manuals: the 2010 Voxy
 * navigation book prints `AC100V` (its power outlet), the 2017 one `DR015JB` (a drive recorder), and the Coaster's
 * DVD-player book names its DVD / CD player instead of navigation. The Aqua's `取扱説明書 抜粋版` (no 型式 table, but its
 * own maintenance data) stays an owner's manual. Words below are the books' own (pdf.js + cmaps).
 */
describe("BU-ENG-68 — navigation and DVD books with a label or part number", () => {
  it("the 2010 Voxy navigation book's AC100V outlet is not a model code", () => {
    expect(navigationManual([
      { pdf_page: 1, text: "1 C ONTENTS 目次 お使いになる前の注意事項 2 表示について 3 車載機の操作 5 GPS ボイスナビゲーション 33 オーディオ＆ビジュアル 161 音声操作システム 259 情報 283 バックガイドモニター 291 ETCシステム 319 ハンズフリー" },
      { pdf_page: 16, text: "AC100V コンセント 消費電力の合計が 100W 以下の電気製品をお使いください。" },
    ])).toBe(true);
  });

  it("the 2017 Voxy navigation book's DR015JB drive recorder is not a model code", () => {
    expect(navigationManual([
      { pdf_page: 2, text: "本書は、ナビゲーションシステムの取り扱いを説明しています。車両本体の取扱書とあわせてお読みください。 オーディオ Bluetooth 地図" },
      { pdf_page: 248, text: "ドライブレコーダー DR015JB を接続しているとき" },
    ])).toBe(true);
  });

  it("the Coaster's DVD-player book is a multimedia book", () => {
    expect(navigationManual([
      { pdf_page: 3, text: "ＤＶＤ／ＣＤプレーヤーを安全にお使いいただくために 12 リモコンの取り扱いについて 18 ＤＶＤを見るには 26 ＣＤを聴くには 33" },
    ])).toBe(true);
  });

  it("the Aqua's abridged owner's manual prints its maintenance data, so it is never a navigation book", () => {
    expect(navigationManual([
      { pdf_page: 3, text: "はじめに 本書（取扱説明書 抜粋版）の見方 オーディオ ナビゲーション Bluetooth ハンズフリー" },
      { pdf_page: 89, text: "AC100V アクセサリーコンセント" },
      { pdf_page: 176, text: "■ メンテナンスデータ（抜粋） ● 燃料 指定燃料 容量［L］ 36" },
    ])).toBe(false);
  });
});
