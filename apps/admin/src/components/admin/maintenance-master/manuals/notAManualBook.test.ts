/**
 * Owner, 4 Dec: "the app should recognise at upload when a file is not a car manual and refuse it". The owner drops a
 * folder of PDFs and walks away; a file that is not a car maker's owner's manual or maintenance schedule must never be
 * read (AI cost), saved or put on a car, and the row must say why in plain words.
 *
 * `notAManualBook` is the free half of that rule: it reads the text the browser already holds, before any AI call.
 * One fixture per kind, and the controls that can fail — a real Toyota owner's manual, a Honda Fit (quiet) book, a real
 * maintenance schedule and a navigation book all keep their own kind.
 */
import { describe, expect, it } from "vitest";
import {
  BOOK_READER,
  NOT_A_MANUAL_REASONS,
  notAManualBook,
  notAManualKindOf,
  readBookFacts,
} from "./bookFacts";
import {
  ACCESSORIES_CATALOGUE_PAGES,
  HONDA_FIT_QUIET_PAGES,
  NAVIGATION_BOOK_PAGES,
  NOAH_PETROL_2026_SPEC_PAGES,
  NOT_A_CAR_PAGES,
  OWNERS_MANUAL_IMAGE_COVER_PAGES,
  SALES_BROCHURE_PAGES,
  SCANNED_PAGES_WITHOUT_TEXT,
  SERVICE_SCHEDULE_PAGES,
  WARRANTY_BOOKLET_PAGES,
} from "./bookFixtures";

describe("notAManualBook — one fixture per kind, each with its plain reason", () => {
  it("a sales brochure (カタログ, グレード, 装備一覧, 希望小売価格) with no specifications page", () => {
    const kind = notAManualBook(SALES_BROCHURE_PAGES);
    expect(kind?.kind).toBe("brochure");
    expect(kind?.reason).toBe(NOT_A_MANUAL_REASONS.brochure);
    expect(kind?.reason).toContain("sales brochure");
    const facts = readBookFacts(SALES_BROCHURE_PAGES);
    expect(facts.not_a_manual.value?.kind).toBe("brochure");
    expect(facts.not_a_manual.rule).toBe(BOOK_READER.notAManual);
  });

  it("an accessories / parts catalogue (純正アクセサリー, 用品, 品番, 適合表) with no specifications page", () => {
    const kind = notAManualBook(ACCESSORIES_CATALOGUE_PAGES);
    expect(kind?.kind).toBe("catalogue");
    expect(kind?.reason).toBe(NOT_A_MANUAL_REASONS.catalogue);
    expect(kind?.reason).toContain("accessories or parts catalogue");
    expect(readBookFacts(ACCESSORIES_CATALOGUE_PAGES).not_a_manual.value?.kind).toBe("catalogue");
  });

  it("a warranty booklet with no figures (保証書, 保証規定, 保証期間, 無償修理)", () => {
    const kind = notAManualBook(WARRANTY_BOOKLET_PAGES);
    expect(kind?.kind).toBe("warranty");
    expect(kind?.reason).toBe(NOT_A_MANUAL_REASONS.warranty);
    expect(kind?.reason).toContain("warranty or service booklet");
    expect(readBookFacts(WARRANTY_BOOKLET_PAGES).not_a_manual.value?.kind).toBe("warranty");
  });

  it("a scan (no readable text on any page) is never refused from text: the reader reads its pictures", () => {
    expect(notAManualBook(SCANNED_PAGES_WITHOUT_TEXT)).toBeNull();
    expect(readBookFacts(SCANNED_PAGES_WITHOUT_TEXT).not_a_manual.value).toBeNull();
  });

  it("a document that is not about a car: no car maker's word and no car specifications word", () => {
    const kind = notAManualBook(NOT_A_CAR_PAGES);
    expect(kind?.kind).toBe("not_a_car");
    expect(kind?.reason).toBe(NOT_A_MANUAL_REASONS.not_a_car);
    expect(kind?.reason).toContain("not about a car");
    expect(readBookFacts(NOT_A_CAR_PAGES).not_a_manual.value?.kind).toBe("not_a_car");
  });
});

describe("notAManualBook — controls that CAN fail: a real car document is never refused", () => {
  it("a real Toyota owner's manual (the Voxy book, with its 車両仕様 table) keeps its own kind", () => {
    expect(notAManualBook(OWNERS_MANUAL_IMAGE_COVER_PAGES)).toBeNull();
    const facts = readBookFacts(OWNERS_MANUAL_IMAGE_COVER_PAGES);
    expect(facts.not_a_manual.value).toBeNull();
    expect(facts.navigation.value).toBe(false);
    // A real book: its own specifications page is found, which is what makes the reader leave it alone.
    expect(facts.specs_pages.value.length).toBeGreaterThan(0);
  });

  it("a Honda Fit book (the quiet book of Step 8) keeps its own kind", () => {
    expect(notAManualBook(HONDA_FIT_QUIET_PAGES)).toBeNull();
    expect(readBookFacts(HONDA_FIT_QUIET_PAGES).not_a_manual.value).toBeNull();
  });

  it("a real maintenance schedule keeps its own kind", () => {
    expect(notAManualBook(SERVICE_SCHEDULE_PAGES)).toBeNull();
    expect(readBookFacts(SERVICE_SCHEDULE_PAGES).not_a_manual.value).toBeNull();
    expect(readBookFacts(SERVICE_SCHEDULE_PAGES).navigation.value).toBe(false);
  });

  it("a navigation book keeps its own kind and is never also called not a car manual (BU-ENG-23)", () => {
    expect(notAManualBook(NAVIGATION_BOOK_PAGES)).toBeNull();
    const facts = readBookFacts(NAVIGATION_BOOK_PAGES);
    expect(facts.navigation.value).toBe(true);
    expect(facts.not_a_manual.value).toBeNull();
  });

  it("a car book's specifications page saves it even when its front pages read like a brochure", () => {
    const pages = [
      { pdf_page: 1, text: "カタログ グレード 装備一覧 希望小売価格" },
      ...NOAH_PETROL_2026_SPEC_PAGES,
    ];
    expect(notAManualBook(pages)).toBeNull();
  });
});

describe("notAManualKindOf — the reader's own answer names the same kinds", () => {
  it("a Japanese or English reason picks its kind", () => {
    expect(notAManualKindOf("純正アクセサリーの用品カタログ")).toBe("catalogue");
    expect(notAManualKindOf("an accessories catalogue")).toBe("catalogue");
    expect(notAManualKindOf("保証書と保証規定だけ")).toBe("warranty");
    expect(notAManualKindOf("a warranty booklet")).toBe("warranty");
    expect(notAManualKindOf("a sales brochure with prices")).toBe("brochure");
    // カタログ is printed by both kinds of paper, so an answer that only says カタログ is kept as the more specific catalogue.
    expect(notAManualKindOf("カタログと価格表")).toBe("catalogue");
    expect(notAManualKindOf("グレードと装備の紹介、販売店で配布")).toBe("brochure");
    expect(notAManualKindOf("every page is a picture, no readable text")).toBe("no_text");
  });

  it("an answer that names none of them is kept as not about a car, never as a guess at a real book", () => {
    expect(notAManualKindOf("")).toBe("not_a_car");
    expect(notAManualKindOf("this is not a car manual")).toBe("not_a_car");
  });
});
