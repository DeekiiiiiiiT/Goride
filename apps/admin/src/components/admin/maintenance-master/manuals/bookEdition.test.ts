/**
 * BU-ENG-30 — the build start a Toyota back page proves, read from the page's own places.
 *
 * The two pages below are the owner's own books, and the runs are exactly the text runs pdf.js reports for them
 * (`bookFixtures.ts`, read with the repo's CJK cmaps). The 初版 line prints its template (`2020年`, `0月00日 初版`) and
 * overprints the month and day as separate runs, so the month is only read when the layout proves it: two loose 1–2
 * digit runs on that line. The 5th-edition line above it (`2023年 11月15日 5版`) is a reprint, never the first edition.
 */
import { describe, expect, it } from "vitest";
import { editionDate, firstEditionFromPages, vehicleSpecTable, withBookEdition } from "./identifyFile";
import type { IdentifyResult } from "./manualsApi";
import {
  RAIZE_2021_BACK_PAGE,
  RAIZE_2022_BACK_PAGE,
  RAIZE_2023_BACK_PAGE,
  RAIZE_2024_BACK_PAGE,
  RAIZE_2025_BACK_PAGE,
  RAIZE_2026_BACK_PAGE,
  TOWN_ACE_2018_BACK_PAGE,
  TOWN_ACE_2023_BACK_PAGE,
  TOWN_ACE_2023_MEMO_PAGE,
} from "./bookFixtures";

describe("the first edition a back page prints (BU-ENG-30)", () => {
  it("TOWN-ACE_OM_JP_MBZ226_5_2311.pdf p.356: 2020年 6月22日 初版 → June 2020", () => {
    expect(firstEditionFromPages([TOWN_ACE_2023_BACK_PAGE])).toEqual({ year: 2020, month: 6, pdf_page: 356 });
    // The 2023 5版 line is the fifth printing, not the first edition.
    expect(editionDate(firstEditionFromPages([TOWN_ACE_2023_BACK_PAGE])!)).toBe("2020-06");
  });

  it("townacevan_201805.pdf p.268: 2018年 5月 8日 初版 → May 2018", () => {
    expect(firstEditionFromPages([TOWN_ACE_2018_BACK_PAGE])).toEqual({ year: 2018, month: 5, pdf_page: 268 });
    expect(editionDate(firstEditionFromPages([TOWN_ACE_2018_BACK_PAGE])!)).toBe("2018-05");
  });

  it("never guesses a month: a 初版 line with no overprinted digits gives the year only", () => {
    // The same 2018 page without the two loose runs: the template alone prints `2018年00月00日 初版`.
    const bare = {
      pdf_page: 268,
      items: TOWN_ACE_2018_BACK_PAGE.items.filter((item) => !/^\d{1,2}$/.test(item.str)),
    };
    expect(firstEditionFromPages([bare])).toEqual({ year: 2018, month: null, pdf_page: 268 });
    expect(editionDate(firstEditionFromPages([bare])!)).toBe("2018");
  });

  it("a page that prints no edition line answers nothing", () => {
    expect(firstEditionFromPages([{ pdf_page: 3, items: [] }])).toBeNull();
  });
});

describe("only a real 型式 / 車両仕様 table is a specification page (BU-ENG-30)", () => {
  it("the Town Ace's front memo page prints 型式 and エンジン as blank form labels: it is not the table", () => {
    expect(vehicleSpecTable(TOWN_ACE_2023_MEMO_PAGE.text)).toBe(false);
  });
});

/**
 * BU-ENG-51 — when the book prints no 初版, its back cover's `Printed in Japan 01-YYMM` printing code is the edition
 * date (BU-ENG-29's own convention). The six Raize books are the live case: five print a 初版 line (B1192 2019-11,
 * B1206 2021-11, B1245 2022-11, B1253 2024-11) and the two newest print none at all — B1289 `01-2509`, B1269
 * `01-2610 K` — so without this they would carry no build start at all.
 */
describe("a book that prints no 初版: the back cover's Printed in Japan 01-YYMM is the edition (BU-ENG-51)", () => {
  it("B1289 `Printed in Japan 01-2509` → September 2025", () => {
    expect(firstEditionFromPages([RAIZE_2025_BACK_PAGE])).toEqual({ year: 2025, month: 9, pdf_page: 652 });
    expect(editionDate(firstEditionFromPages([RAIZE_2025_BACK_PAGE])!)).toBe("2025-09");
  });

  it("B1269 `Printed in Japan 01-2610 K` → October 2026 (the trailing letter is not part of the code)", () => {
    expect(firstEditionFromPages([RAIZE_2026_BACK_PAGE])).toEqual({ year: 2026, month: 10, pdf_page: 636 });
  });

  it("a 初版 line always wins over the printing code", () => {
    // B1192 prints both: the 初版 `2019年00月00日` + `11` `5` (2019-11) and the printing code `KB-2021年00月00日` (2021-02).
    expect(firstEditionFromPages([RAIZE_2021_BACK_PAGE])).toEqual({ year: 2019, month: 11, pdf_page: 540 });
    expect(firstEditionFromPages([RAIZE_2022_BACK_PAGE])).toEqual({ year: 2021, month: 11, pdf_page: 652 });
    expect(firstEditionFromPages([RAIZE_2023_BACK_PAGE])).toEqual({ year: 2022, month: 11, pdf_page: 652 });
    expect(firstEditionFromPages([RAIZE_2024_BACK_PAGE])).toEqual({ year: 2024, month: 11, pdf_page: 652 });
  });

  it("a printing code with an impossible month answers nothing, and a page with neither line still does", () => {
    const badMonth = {
      pdf_page: 652,
      items: [{ str: "Printed in Japan 01-2513", x: 300, y: 20, width: 80 }],
    };
    expect(firstEditionFromPages([badMonth])).toBeNull();
    expect(firstEditionFromPages([{ pdf_page: 3, items: [] }])).toBeNull();
    expect(firstEditionFromPages([TOWN_ACE_2018_BACK_PAGE])).toEqual({ year: 2018, month: 5, pdf_page: 268 });
  });
});

/** The read answer for the Town Ace, with the reader misreading the 5th edition's printing date as the book's date. */
const answer = (over: Partial<IdentifyResult> = {}): IdentifyResult => ({
  make: "Toyota",
  model: "Town Ace",
  title: "Toyota Town Ace 2023 owner's manual",
  doc_type: "owners_manual",
  market: "JP",
  printed_date: "2023-11-15",
  page_offset: 4,
  page_count: 356,
  pages: [],
  model_codes: [],
  engine_codes: [],
  engine: null,
  engines: [],
  model_year: null,
  match_problem: "not_in_catalogue",
  families: [],
  close_families: [],
  year_from: 2023,
  year_to: null,
  month_from: 11,
  month_to: null,
  years_from_printed_date: true,
  fields: {},
  unsure: [],
  message: "",
  ...over,
});

describe("the book's own 初版 line beats the reader's printing date (BU-ENG-30)", () => {
  const edition = { year: 2020, month: 6, pdf_page: 356 };

  it("a not-in-catalogue book's late reprint run becomes the first edition, June 2020", () => {
    const got = withBookEdition(answer(), edition);
    expect([got.year_from, got.month_from, got.year_to]).toEqual([2020, 6, null]);
    expect(got.first_edition_date).toBe("2020-06");
  });

  it("a book that matched a catalogue family keeps that family's run; only its first edition is recorded", () => {
    const matched = answer({
      year_from: 2018,
      month_from: 5,
      year_to: 2020,
      month_to: 8,
      families: [{ platform_id: "townace", name: "Toyota Townace", label: null, make: "Toyota", model: "Townace", years: [{ from: 2018, to: 2020 }] }],
    });
    const got = withBookEdition(matched, edition);
    expect([got.year_from, got.month_from, got.year_to, got.month_to]).toEqual([2018, 5, 2020, 8]);
    expect(got.first_edition_date).toBe("2020-06");
  });

  it("a book that prints no edition line keeps the answer as it was", () => {
    expect(withBookEdition(answer(), null)).toEqual(answer());
  });
});
