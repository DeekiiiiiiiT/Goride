/**
 * R9-2 (docs/manuals-self-running-audit.md §4 "R9-2 — one record of what a book says, made where the pages are").
 *
 * One reader per named rule, each on real book TEXT: the owner's own Toyota fixtures (`bookFixtures.ts`) and the Honda
 * Fit facts the audit records for the 21 live Fit books (R8-02 … R8-05h — page numbers and text only, no PDF is in the
 * repo, which is public).
 *
 * The last block proves the absorption: every fact `readBookFacts` gives is the value the reader it names gives, over
 * every fixture at once, so the old readers still answer exactly as they did through the new record.
 */
import { describe, expect, it } from "vitest";
import {
  bookEngineCcs,
  bookPowertrainClue,
  bookPowertrainOf,
  bookSpecPages,
  coversEveryEngine,
  editionDate,
  firstEditionFromPages,
  gradeHeaderOf,
  navigationManual,
  notAManualBook,
  pageEngineCcMap,
  petrolCarParts,
  pdfFileMade,
  readBookFacts,
  uploadPowertrainOfFacts,
  BOOK_READERS,
  type BookFacts,
  type BookPage,
} from "./bookFacts";
import {
  ACCESSORIES_CATALOGUE_PAGES,
  CROWN_2018_INDEX_PAGE,
  CROWN_2018_SPEC_PAGE,
  CROWN_FCEV_PAGES,
  CROWN_PHEV_PAGES,
  HIACE_2012_SPEC_PAGE,
  HONDA_FIT_QUIET_PAGES,
  MARK_X_2013_SPEC_PAGE,
  NAVIGATION_BOOK_PAGES,
  NOAH_PETROL_2026_SPEC_PAGES,
  NOT_A_CAR_PAGES,
  OWNERS_MANUAL_IMAGE_COVER_PAGES,
  PIXIS_VAN_2011_MEMO_PAGE,
  PIXIS_VAN_2011_SPEC_PAGE,
  PIXIS_VAN_2021_MEMO_PAGE,
  PIXIS_VAN_2021_SPEC_PAGE,
  PIXIS_VAN_BEV_PAGES,
  PROBOX_2018_SPEC_PAGE,
  RAIZE_2021_BACK_PAGE,
  RAIZE_2021_SPEC_PAGES,
  RAIZE_2022_BACK_PAGE,
  RAIZE_2022_SPEC_PAGES,
  RAIZE_POWERTRAIN_PAGES,
  RAV4_2013_SPEC_PAGE,
  SALES_BROCHURE_PAGES,
  SCANNED_PAGES_WITHOUT_TEXT,
  SUCCEED_HYBRID_SPEC_PAGE,
  TOWN_ACE_2010_BACK_PAGE,
  TOWN_ACE_2010_SPEC_PAGE,
  TOWN_ACE_2012_SPEC_PAGE,
  TOWN_ACE_2018_BACK_PAGE,
  TOWN_ACE_2018_SPEC_PAGE,
  TOWN_ACE_2023_BACK_PAGE,
  TOWN_ACE_2023_MEMO_PAGE,
  TOWN_ACE_2023_SPEC_PAGE,
  WARRANTY_BOOKLET_PAGES,
} from "./bookFixtures";

const page = (pdf_page: number, text: string, extra: Partial<BookPage> = {}): BookPage => ({ pdf_page, text, ...extra });

/** One fixture page (text only, or a back page's printed lines only) as a fact page. */
type FixturePage = { pdf_page: number; text?: string; items?: BookPage["items"] };
const book = (...pages: FixturePage[]): BookPage[] => pages.map((one) => ({ text: "", ...one }));

/** The text run of a page's own top line, as pdf.js hands it back: "仕様：" and the grade are two runs. */
const gradeRun = (grade: string): { items: { str: string; x: number; y: number; width: number }[] } => ({
  items: [
    { str: "仕様：", x: 40, y: 720, width: 34 },
    { str: grade, x: 78, y: 720, width: 26 },
    { str: "主要諸元", x: 40, y: 700, width: 50 },
  ],
});

/** `仕様：13G … 排気量 1,317 cm 3 …`: a Fit specifications page's own text, as the audit records it (R8-05b). */
const fitSpec = (grade: string, cc?: number) =>
  [`仕様：${grade}`, "主要諸元", "全長 3,990 mm", cc == null ? "" : `排気量 ${cc.toLocaleString("en-US")} cm 3`, "最高出力 73 kW"]
    .filter(Boolean)
    .join(" ");

/** The measured 30T5A6013 pattern: 13G on p279–281 (its 排気量 on p280), 15X p282–283, RS p284–285 (R8-05b). */
const FIT_30T5A6013: BookPage[] = [
  page(279, fitSpec("13G"), gradeRun("13G")),
  page(280, fitSpec("13G", 1317), gradeRun("13G")),
  page(281, fitSpec("13G"), gradeRun("13G")),
  page(282, fitSpec("15X", 1496), gradeRun("15X")),
  page(283, fitSpec("15X"), gradeRun("15X")),
  page(284, fitSpec("RS", 1496), gradeRun("RS")),
  page(285, fitSpec("RS"), gradeRun("RS")),
];

/** The 250-page Fit book (30TF26102, R8-05e): its name and its 排気量 are printed on its own specifications page only. */
const FIT_30TF26102: BookPage[] = [
  page(241, "仕様 主要諸元 名称 フィット 排気量 1,339 cm3 全長 3,990 mm 燃料 無鉛レギュラーガソリン ハイブリッドシステム"),
];

/** A quiet petrol Fit (a GK book): no 型式 code, no engine code, and no hybrid word anywhere (R8-02). */
const FIT_GK_PETROL: BookPage[] = [
  page(280, "仕様：13G 主要諸元 排気量 1,317 cm 3 燃料 指定燃料 容量［L］ 無鉛レギュラーガソリン 42"),
];

describe("the facts are one plain record", () => {
  it("every fact is { value, pdf_page, rule, sure }, and every rule is a named reader", () => {
    const facts = readBookFacts([...FIT_30T5A6013, ...FIT_30TF26102], { CreationDate: "D:20140506181356Z" });
    for (const [key, value] of Object.entries(facts)) {
      if (key === "missing") continue;
      if (value == null) continue;
      const fact = value as { value: unknown; pdf_page: unknown; rule: unknown; sure: unknown };
      expect(Object.keys(fact).sort(), key).toEqual(["pdf_page", "rule", "sure", "value"]);
      expect(BOOK_READERS, `${key} names a reader that does not exist`).toContain(fact.rule);
      expect(typeof fact.sure, key).toBe("boolean");
      expect(fact.pdf_page === null || Number.isInteger(fact.pdf_page), key).toBe(true);
    }
  });

  it("the facts survive the wire and the jsonb column unchanged (no Map, no undefined, no class)", () => {
    const facts = readBookFacts([...FIT_30T5A6013, ...TOWN_ACE_2023_SPEC_PAGE_LIST()]);
    expect(JSON.parse(JSON.stringify(facts))).toEqual(facts);
  });

  it("missing names the facts the book gave no value for", () => {
    const quiet = readBookFacts(FIT_GK_PETROL);
    expect(quiet.missing).toContain("model_codes");
    expect(quiet.missing).toContain("engine_codes");
    expect(quiet.missing).toContain("edition");
    expect(quiet.missing).not.toContain("engine_cc");
    expect(quiet.missing).not.toContain("powertrain_clue");
    const full = readBookFacts(book(...NOAH_PETROL_2026_SPEC_PAGES, RAIZE_2022_BACK_PAGE));
    expect(full.missing).toContain("file_made");
    expect(full.missing).not.toContain("model_codes");
    expect(full.missing).not.toContain("specs_pages");
  });
});

/** The Town Ace 2023 book's two pages, so the table stays one place in this file. */
function TOWN_ACE_2023_SPEC_PAGE_LIST(): BookPage[] {
  return [TOWN_ACE_2023_SPEC_PAGE, TOWN_ACE_2023_MEMO_PAGE];
}

describe("toyota-katashiki-table: the model codes the book's own 型式 table prints", () => {
  it("the Town Ace 2023 table's four codes, on the table page", () => {
    const facts = readBookFacts(TOWN_ACE_2023_SPEC_PAGE_LIST());
    expect(facts.model_codes.value).toEqual(["S403M", "S413M", "S403U", "S413U"]);
    expect(facts.model_codes.pdf_page).toBe(326);
    expect(facts.model_codes.rule).toBe("toyota-katashiki-table");
    expect(facts.model_codes.sure).toBe(true);
  });

  it("the blank owner's memo page is never a 型式 code (its KBGR050001 is a picture's code)", () => {
    const facts = readBookFacts([TOWN_ACE_2023_MEMO_PAGE]);
    expect(facts.model_codes.value).toEqual([]);
    expect(facts.specs_pages.value).toEqual([]);
  });

  it("the 2026 Noah book's two codes, and its own name read off the same table", () => {
    const facts = readBookFacts(NOAH_PETROL_2026_SPEC_PAGES);
    expect(facts.model_codes.value).toEqual(["MZRA92W", "MZRA97W"]);
    expect(facts.engine_codes.value).toEqual(["M20A-FKS"]);
    expect(facts.model).toEqual({ value: { name: "ノア", badge: null }, pdf_page: 362, rule: "toyota-katashiki-name", sure: true });
    expect(facts.specs_pages.value).toEqual([362]);
  });

  it("a table with no 名称 column names no car, and a run of two cells is never a name", () => {
    expect(readBookFacts([TOWN_ACE_2023_SPEC_PAGE]).model).toBeNull();
    // The Crown FCEV's table prints 名称 somewhere and its header and name come back as one run (`駆動方式CROWN`): that
    // is not a name, so the fact stays missing rather than wrong.
    expect(readBookFacts(CROWN_FCEV_PAGES).model).toBeNull();
    expect(readBookFacts(CROWN_FCEV_PAGES).model_codes.value).toEqual(["KZSM30"]);
  });
});

describe("honda-shiyou-page: the Fit's own name and engine size (R8-05e, R8-02)", () => {
  it("the 250-page book's page: 名称 フィット and 排気量 1,339", () => {
    const facts = readBookFacts(FIT_30TF26102);
    expect(facts.model?.value.name).toBe("フィット");
    expect(facts.model?.rule).toBe("honda-shiyou-page");
    expect(facts.model?.pdf_page).toBe(241);
    expect(facts.engine_cc.value).toEqual([1339]);
    expect(facts.engine_cc.pdf_page).toBe(241);
    // A Honda book prints no 型式 table and no engine code: those facts stay missing, never guessed.
    expect(facts.model_codes.value).toEqual([]);
    expect(facts.engine_codes.value).toEqual([]);
  });

  it("a name with its powertrain badge kept apart (e:HEV / Hybrid — R8-05d)", () => {
    const ehev = readBookFacts([page(1, "Honda Fit e:HEV 取扱説明書"), page(2, "名称 フィット 排気量 1,339 cm3")]);
    expect(ehev.model?.value.name).toBe("フィット");
    const named = readBookFacts([page(1, "Honda Fit e:HEV 取扱説明書")]);
    expect(named.model?.value).toEqual({ name: "Fit", badge: "e:HEV" });
    expect(named.model?.rule).toBe("cover-name");
    const hybrid = readBookFacts([page(1, "Honda Corolla Hybrid owner's manual")]);
    expect(hybrid.model?.value).toEqual({ name: "Corolla", badge: "Hybrid" });
  });
});

describe("honda-grade-header: each specifications page's own grade and engine size (R8-05b)", () => {
  it("the 30T5A6013 pattern: 13G pages 1,317, 15X / RS pages 1,496", () => {
    const facts = readBookFacts(FIT_30T5A6013);
    expect(facts.page_engine_cc.value).toEqual({ 279: 1317, 280: 1317, 281: 1317, 282: 1496, 283: 1496, 284: 1496, 285: 1496 });
    expect(facts.grades.value).toEqual([
      { pdf_page: 279, grade: "13G", cc: 1317 },
      { pdf_page: 280, grade: "13G", cc: 1317 },
      { pdf_page: 281, grade: "13G", cc: 1317 },
      { pdf_page: 282, grade: "15X", cc: 1496 },
      { pdf_page: 283, grade: "15X", cc: 1496 },
      { pdf_page: 284, grade: "RS", cc: 1496 },
      { pdf_page: 285, grade: "RS", cc: 1496 },
    ]);
    expect(facts.grades.rule).toBe("honda-grade-header");
  });

  it("`Hybrid RS` is not `Hybrid`, and a contents line is not a page's own header", () => {
    const facts = readBookFacts([
      page(400, fitSpec("Hybrid", 1496), gradeRun("Hybrid")),
      page(401, fitSpec("Hybrid RS"), gradeRun("Hybrid RS")),
      page(402, "仕様：13G ............................ 278", gradeRun("13G ............................ 278")),
    ]);
    expect(facts.page_engine_cc.value).toEqual({ 400: 1496 });
    expect(facts.grades.value.map((grade) => grade.grade)).toEqual(["Hybrid", "Hybrid RS"]);
    expect(gradeHeaderOf(gradeRun("13G ............................ 278").items)).toBeNull();
  });

  it("a Toyota book heads no page 仕様：<grade>, so its map is empty and placement is as it was", () => {
    const facts = readBookFacts([...NOAH_PETROL_2026_SPEC_PAGES, TOWN_ACE_2023_SPEC_PAGE]);
    expect(facts.page_engine_cc.value).toEqual({});
    expect(facts.grades.value).toEqual([]);
  });
});

describe("printed-engine-codes: the codes its own specifications pages print", () => {
  it("the 型式 table's own cells, and the engine rows of a book with no table", () => {
    expect(readBookFacts([PROBOX_2018_SPEC_PAGE]).engine_codes.value).toEqual(["1NR-FE", "1NZ-FE"]);
    expect(readBookFacts([HIACE_2012_SPEC_PAGE]).engine_codes.value).toEqual(["1TR-FE", "2TR-FE", "1KD-FTV"]);
    // The Pixis Van prints `KF型（ターボ車以外）` / `KF型（ターボ車）` and no 型式 code at all (BU-ENG-35).
    const pixis = readBookFacts([PIXIS_VAN_2011_SPEC_PAGE, PIXIS_VAN_2011_MEMO_PAGE]);
    expect(pixis.model_codes.value).toEqual([]);
    expect(pixis.engine_codes.value).toEqual(["KF"]);
    expect(pixis.engine_codes.rule).toBe("printed-engine-codes");
  });

  it("a feature page's passing engine code is never a fact (only specifications pages are read)", () => {
    const facts = readBookFacts([
      page(10, "この車には 2ZR-FXE エンジンもあります。ハイブリッドシステムの説明。"),
      ...FIT_30T5A6013,
    ]);
    expect(facts.engine_codes.value).toEqual([]);
  });
});

describe("engine-displacement and engine-size-by-family: the sizes a book prints", () => {
  it("the Town Ace memo's 総排気量 1496cc, and the Raize's one figure per engine family", () => {
    const townAce = readBookFacts(TOWN_ACE_2023_SPEC_PAGE_LIST());
    expect(townAce.engine_cc.value).toEqual([1496]);
    expect(townAce.engine_cc.pdf_page).toBe(3);
    const raize = readBookFacts(book(...RAIZE_2022_SPEC_PAGES, RAIZE_2022_BACK_PAGE));
    // `996cc（1KR 型エンジン）` / `1196cc（WA 型エンジン）` on the owner's memo (BU-ENG-48).
    expect(raize.engine_sizes.value).toEqual({ "1KR": 996, WA: 1196 });
    expect(raize.engine_sizes.rule).toBe("engine-size-by-family");
    expect(raize.engine_cc.value).toEqual([996]);
  });

  it("the Pixis Van's 658 cc, printed on the owner's memo rather than on its service page", () => {
    expect(readBookFacts([PIXIS_VAN_2021_SPEC_PAGE, PIXIS_VAN_2021_MEMO_PAGE]).engine_cc.value).toEqual([658]);
  });
});

describe("edition-first-printing / edition-printed-code: the edition line (BU-ENG-30/51)", () => {
  it("the Town Ace 2023 back page's 初版 line, read from the printed runs", () => {
    const facts = readBookFacts(book(TOWN_ACE_2023_SPEC_PAGE, TOWN_ACE_2023_BACK_PAGE));
    expect(facts.edition.value).toEqual({ year: 2020, month: 6 });
    expect(facts.edition.rule).toBe("edition-first-printing");
    expect(facts.edition.pdf_page).toBe(TOWN_ACE_2023_BACK_PAGE.pdf_page);
    expect(editionDate({ year: 2020, month: 6, pdf_page: 1 })).toBe("2020-06");
  });

  it("a book with no 初版 line prints its edition as `Printed in Japan 01-YYMM` (BU-ENG-51)", () => {
    const facts = readBookFacts([
      page(400, "Printed in Japan 01-2509 B1289", { items: [{ str: "Printed in Japan 01-2509 B1289", x: 40, y: 700, width: 200 }] }),
    ]);
    expect(facts.edition.rule).toBe("edition-printed-code");
    expect(facts.edition.value).toEqual({ year: 2025, month: 9 });
    expect(facts.edition.pdf_page).toBe(400);
  });

  it("a book that prints neither gives no edition at all — never this year", () => {
    expect(readBookFacts([PIXIS_VAN_2011_SPEC_PAGE]).edition.value).toBeNull();
    expect(readBookFacts([PIXIS_VAN_2011_SPEC_PAGE]).edition.sure).toBe(false);
  });
});

describe("file-made: the date the PDF itself was made (R8-02)", () => {
  it("reads the file's own CreationDate, as YYYY-MM, with no page", () => {
    const facts = readBookFacts(FIT_30TF26102, { CreationDate: "D:20260716084516+09'00'" });
    expect(facts.file_made.value).toBe("2026-07");
    expect(facts.file_made.pdf_page).toBeNull();
    expect(facts.file_made.rule).toBe("file-made");
    expect(pdfFileMade({ CreationDate: "D:20140506181356Z" })).toBe("2014-05");
  });

  it("no metadata, or a date that is not a real year and month, gives nothing", () => {
    expect(readBookFacts(FIT_30TF26102).file_made.value).toBeNull();
    expect(readBookFacts(FIT_30TF26102, { CreationDate: "D:18990101" }).file_made.value).toBeNull();
  });
});

describe("powertrain-proof: the powertrain the book's own words prove (BU-ENG-41)", () => {
  it("the Crown FCEV is a fuel-cell car, the Crown PHEV a plug-in, the Pixis BEV a battery car", () => {
    const fcev = readBookFacts(CROWN_FCEV_PAGES).powertrain;
    expect(fcev.value?.kind).toBe("fcev");
    expect(fcev.value?.proved).toBe(true);
    expect(fcev.rule).toBe("powertrain-proof");
    expect(fcev.sure).toBe(true);
    expect(readBookFacts(CROWN_PHEV_PAGES).powertrain.value?.kind).toBe("phev");
    expect(readBookFacts(PIXIS_VAN_BEV_PAGES).powertrain.value?.kind).toBe("bev");
  });

  it("a book for petrol AND hybrid cars proves no single powertrain, and says so", () => {
    const pages = [...RAIZE_2021_SPEC_PAGES, ...(RAIZE_POWERTRAIN_PAGES["2021"] ?? [])];
    const facts = readBookFacts(pages);
    const parts = petrolCarParts(pages);
    expect(facts.proves_both_fuels.value).toBe(parts.provesBoth);
    expect(facts.petrol_engines.value).toEqual(parts.engines);
    expect(facts.proves_both_fuels.rule).toBe("petrol-car-parts");
    // Its own note that both kinds of car are written for proves no single powertrain (BU-ENG-41).
    const both = readBookFacts([
      page(3, "ガソリン車特有の語句はガソリン車特有の語句の後ろに書かれています。ハイブリッド車特有の語句…"),
      page(20, "車両仕様 型式 エンジン 駆動方式 NGX10 8NR-FTS（1.2 L ガソリン） FF（前輪駆動）"),
    ]);
    expect(both.powertrain.value).toBeNull();
  });

  it("fuel-table: the fuel table's own words, never a whole-book word search", () => {
    const fcev = readBookFacts(CROWN_FCEV_PAGES);
    expect(fcev.fuel.value).toEqual({ fuel_type: "Hydrogen", fuel_category: "Hydrogen", engine_type: "Hydrogen Engine" });
    expect(fcev.fuel.rule).toBe("fuel-table");
    // Every petrol book warns against 軽油 somewhere; only the fuel table's own cell counts.
    const petrol = readBookFacts([page(5, "軽油を使用しないでください。指定燃料 容量［L］ 無鉛レギュラーガソリン 42")]);
    expect(petrol.fuel.value?.fuel_type).toBe("Petrol");
  });
});

describe("powertrain-clue: the petrol / hybrid clue a quiet book gives (R8-02, R8-05h)", () => {
  it("a Fit Hybrid book's own hybrid words give hev, at the page that prints them", () => {
    const hybrid = readBookFacts([page(20, "IMA システム 高電圧バッテリー ハイブリッドシステム")]);
    expect(hybrid.powertrain_clue.value).toBe("hev");
    expect(hybrid.powertrain_clue.pdf_page).toBe(20);
    expect(hybrid.powertrain_clue.rule).toBe("powertrain-clue");
    // A quiet book's saved powertrain is that clue, labelled as not proved.
    expect(hybrid.powertrain).toEqual({
      value: { kind: "hev", fuel_type: "Hybrid(petrol)", fuel_category: "Hybrid", engine_type: "Hybrid", evidence: "", proved: false },
      pdf_page: 20,
      rule: "powertrain-clue",
      sure: false,
    });
  });

  it("a petrol Fit gives ice, and a book with neither word gives nothing", () => {
    expect(readBookFacts(FIT_GK_PETROL).powertrain_clue.value).toBe("ice");
    expect(readBookFacts([page(1, "取扱説明書")]).powertrain_clue.value).toBeNull();
    expect(bookPowertrainClue(FIT_GK_PETROL)).toBe("ice");
  });

  it("uploadPowertrainOfFacts: the proof wins, a quiet book saves its clue, a book that prints codes saves none", () => {
    const hybrid = readBookFacts([page(90, "IMA システム ハイブリッドシステム")]);
    expect(uploadPowertrainOfFacts(hybrid)).toBe("hev");
    const fcev = readBookFacts(CROWN_FCEV_PAGES);
    expect(uploadPowertrainOfFacts(fcev)).toBe("fcev");
    // A book that prints a 型式 code or an engine code keeps the proof alone (R8-05h).
    const coded = readBookFacts([TOWN_ACE_2023_SPEC_PAGE, page(90, "ハイブリッドシステム")]);
    expect(coded.powertrain.value).toBeNull();
    expect(uploadPowertrainOfFacts(coded)).toBeNull();
    expect(uploadPowertrainOfFacts(null)).toBeNull();
  });
});

describe("oil-monitor-chapter: do the book's cars have an oil monitor?", () => {
  const read = (...pages: Array<[number, string]>) => {
    const fact = readBookFacts(pages.map(([n, text]) => page(n, text))).oil_monitor;
    return [fact.value, fact.pdf_page];
  };
  it("a chapter of its own: every car, proved by the page the chapter starts on", () => {
    expect(read(
      [27, "メンテナンスの前に 395 オイルモニターシステム 398 エンジンルーム 404"],
      [395, "オイルモニターシステム 398"], [400, "オイルモニター システム"], [401, "オイルモニターシステム情報"], [402, "オイルモニターシステム"],
    )).toEqual(["every_car", 400]);
  });
  it("a chapter marked ✤ (equipment of some versions) or 装着車: some cars only", () => {
    expect(read([25, "オイルモニターシステム ✤ 299"], [301, "オイルモニターシステム"])[0]).toBe("some_cars");
    expect(read([301, "オイルモニター システム装着車 1年ごと"])[0]).toBe("some_cars");
    // ✤ on the display line alone is about the screen, not the monitor.
    expect(read([103, "オイルモニターシステム表示 標識認識機能表示✤"])[0]).toBe("every_car");
  });
  it("never named: none when the book has an engine oil page, unknown when it has not", () => {
    expect(read([300, "エンジンオイルの点検"])).toEqual(["none", null]);
    expect(read([300, "Check the engine oil"])).toEqual([null, null]);
    expect(readBookFacts([]).oil_monitor.value).toBeNull();
  });
});

describe("covers-every-engine and navigation-book: the two whole-book tests", () => {
  it("the C-HR multimedia book's own note, and no code anywhere, means every engine (BU-ENG-05)", () => {
    const facts = readBookFacts([
      page(3, "ガソリン車特有の語句はガソリン車特有の語句の後ろに書かれています。ハイブリッド車特有の語句は…"),
      page(244, "エンジンスイッチ パワースイッチ の使い方"),
    ]);
    expect(facts.covers_every_engine.value).toBe(true);
    expect(facts.covers_every_engine.rule).toBe("covers-every-engine");
    expect(readBookFacts(TOWN_ACE_2023_SPEC_PAGE_LIST()).covers_every_engine.value).toBe(false);
  });

  it("the Voxy navigation book is caught; the Voxy owner's manual is not (BU-ENG-23)", () => {
    expect(readBookFacts(NAVIGATION_BOOK_PAGES).navigation.value).toBe(true);
    expect(readBookFacts(NAVIGATION_BOOK_PAGES).navigation.rule).toBe("navigation-book");
    expect(readBookFacts(OWNERS_MANUAL_IMAGE_COVER_PAGES).navigation.value).toBe(false);
    expect(navigationManual(NAVIGATION_BOOK_PAGES)).toBe(true);
  });
});

describe("maker-word, country and language", () => {
  it("a maker word on the cover is the book's maker; an inner page's mention is only a clue", () => {
    const cover = readBookFacts([page(1, "Honda Fit 取扱説明書"), page(2, "HONDA のクルマ")]);
    expect(cover.make?.value).toBe("Honda");
    expect(cover.make?.pdf_page).toBe(1);
    expect(cover.make?.sure).toBe(true);
    const inner = readBookFacts([page(1, "取扱説明書"), page(9, "トヨタ自動車株式会社")]);
    expect(inner.make?.value).toBe("Toyota");
    expect(inner.make?.sure).toBe(false);
  });

  it("language is read from the pages, and the country only when the book says it", () => {
    expect(readBookFacts(FIT_30TF26102).language.value).toBe("ja");
    expect(readBookFacts([page(1, "Owner's manual")]).language.value).toBe("en");
    const made = readBookFacts([page(400, "Printed in Japan 01-2605 ノア")]);
    expect(made.country.value).toBe("Japan");
    expect(made.country.sure).toBe(true);
    expect(readBookFacts(FIT_30TF26102).country.value).toBeNull();
  });
});

describe("R9-2 absorbed the old readers: the same book gives the same answer", () => {
  /** Every fixture book this test knows, so one loop checks the whole absorption. */
  const books: Array<[string, BookPage[]]> = [
    ["Noah 2026", NOAH_PETROL_2026_SPEC_PAGES],
    ["Town Ace 2023", book(TOWN_ACE_2023_SPEC_PAGE, TOWN_ACE_2023_MEMO_PAGE, TOWN_ACE_2023_BACK_PAGE)],
    ["Town Ace 2018", book(TOWN_ACE_2018_SPEC_PAGE, TOWN_ACE_2018_BACK_PAGE)],
    ["Town Ace 2010", book(TOWN_ACE_2010_SPEC_PAGE, TOWN_ACE_2010_BACK_PAGE)],
    ["Town Ace 2012", [TOWN_ACE_2012_SPEC_PAGE]],
    ["Probox 2018", [PROBOX_2018_SPEC_PAGE]],
    ["HiAce 2012", [HIACE_2012_SPEC_PAGE]],
    ["Pixis Van 2011", [PIXIS_VAN_2011_SPEC_PAGE, PIXIS_VAN_2011_MEMO_PAGE]],
    ["Pixis Van 2021", [PIXIS_VAN_2021_SPEC_PAGE, PIXIS_VAN_2021_MEMO_PAGE]],
    ["Crown FCEV", CROWN_FCEV_PAGES],
    ["Crown PHEV", CROWN_PHEV_PAGES],
    ["Pixis BEV", PIXIS_VAN_BEV_PAGES],
    ["Crown 2018", [CROWN_2018_SPEC_PAGE, CROWN_2018_INDEX_PAGE]],
    ["Succeed hybrid", [SUCCEED_HYBRID_SPEC_PAGE]],
    ["Raize 2021", book(...RAIZE_2021_SPEC_PAGES, RAIZE_2021_BACK_PAGE)],
    ["Raize 2022", book(...RAIZE_2022_SPEC_PAGES, RAIZE_2022_BACK_PAGE, ...(RAIZE_POWERTRAIN_PAGES["2022"] ?? []))],
    ["RAV4 2013", [RAV4_2013_SPEC_PAGE]],
    ["Mark X 2013", [MARK_X_2013_SPEC_PAGE]],
    ["Voxy navigation", NAVIGATION_BOOK_PAGES],
    ["Voxy owner's manual", OWNERS_MANUAL_IMAGE_COVER_PAGES],
    ["Honda Fit quiet book", HONDA_FIT_QUIET_PAGES],
    ["Sales brochure", SALES_BROCHURE_PAGES],
    ["Accessories catalogue", ACCESSORIES_CATALOGUE_PAGES],
    ["Warranty booklet", WARRANTY_BOOKLET_PAGES],
    ["Scan without text", SCANNED_PAGES_WITHOUT_TEXT],
    ["Not about a car", NOT_A_CAR_PAGES],
    ["Fit 30T5A6013", FIT_30T5A6013],
    ["Fit 30TF26102", FIT_30TF26102],
    ["Fit GK petrol", FIT_GK_PETROL],
  ];

  it("every named reader in BOOK_READER reads at least one fact (no name is left behind)", () => {
    const used = new Set<string>();
    const books: BookPage[][] = [
      NOAH_PETROL_2026_SPEC_PAGES,
      book(TOWN_ACE_2023_SPEC_PAGE, TOWN_ACE_2023_MEMO_PAGE, TOWN_ACE_2023_BACK_PAGE),
      book(...RAIZE_2022_SPEC_PAGES, RAIZE_2022_BACK_PAGE),
      CROWN_FCEV_PAGES,
      FIT_30TF26102,
      FIT_30T5A6013,
      [page(90, "IMA システム ハイブリッドシステム")],
      book(page(400, "Printed in Japan 01-2509", { items: [{ str: "Printed in Japan 01-2509", x: 40, y: 700, width: 200 }] })),
      [page(1, "Honda Fit e:HEV 取扱説明書"), page(2, "指定燃料 容量［L］ 無鉛レギュラーガソリン 42 ガソリン車特有")],
      NAVIGATION_BOOK_PAGES,
      SALES_BROCHURE_PAGES,
    ];
    for (const pages of books) {
      const facts = readBookFacts(pages, { CreationDate: "D:20140506181356Z" });
      for (const [key, value] of Object.entries(facts)) {
        if (key === "missing" || value == null) continue;
        used.add((value as { rule: string }).rule);
      }
    }
    expect([...used].sort()).toEqual([...BOOK_READERS].sort());
  });

  it("each fact equals the reader it names, over every fixture book", () => {
    for (const [label, pages] of books) {
      const facts = readBookFacts(pages);
      expect(facts.engine_cc.value, `${label}: engine_cc`).toEqual(bookEngineCcs(pages));
      expect(facts.powertrain.value?.proved ? facts.powertrain.value.kind : null, `${label}: powertrain proof`)
        .toEqual(bookPowertrainOf(pages)?.kind ?? null);
      expect(facts.powertrain_clue.value, `${label}: powertrain clue`).toEqual(bookPowertrainClue(pages));
      expect(facts.navigation.value, `${label}: navigation`).toEqual(navigationManual(pages));
      expect(facts.not_a_manual.value, `${label}: not a car manual`).toEqual(
        navigationManual(pages) ? null : notAManualBook(pages),
      );
      expect(facts.covers_every_engine.value, `${label}: covers every engine`).toEqual(coversEveryEngine(pages));
      const parts = petrolCarParts(pages);
      expect(facts.proves_both_fuels.value, `${label}: proves both fuels`).toEqual(parts.provesBoth);
      expect(facts.petrol_engines.value, `${label}: petrol engines`).toEqual(parts.engines);
      expect(facts.specs_pages.value, `${label}: specs pages`).toEqual(bookSpecPages(pages).map((one) => one.pdf_page));
      const graded = pages
        .filter((one) => one.items)
        .map((one) => ({ pdf_page: one.pdf_page, text: one.text, grade: gradeHeaderOf(one.items ?? []) }));
      if (graded.length) expect(facts.page_engine_cc.value, `${label}: page engine map`).toEqual(pageEngineCcMap(graded));
      const withRuns = pages
        .filter((one) => one.items)
        .map((one) => ({ pdf_page: one.pdf_page, items: one.items ?? [] }));
      if (withRuns.length) {
        const edition = firstEditionFromPages(withRuns);
        expect(facts.edition.value, `${label}: edition`).toEqual(edition ? { year: edition.year, month: edition.month } : null);
        expect(facts.edition.pdf_page, `${label}: edition page`).toEqual(edition?.pdf_page ?? null);
      }
    }
  });

  it("no fact is ever a guess: a book of one page and nothing else answers with missing, not values", () => {
    const facts: BookFacts = readBookFacts([page(1, "")]);
    expect(facts.missing).toContain("model_codes");
    expect(facts.missing).toContain("engine_codes");
    expect(facts.missing).toContain("specs_pages");
    expect(facts.navigation.value).toBe(false);
    // A page with no text at all is a scan: never refused from text, the reader reads its pictures (Claude review, 5 Dec).
    expect(facts.not_a_manual.value).toBeNull();
  });
});

describe("Nissan's books (1 Jan 2027): what the real text of the Note, March, Cube, Serena and Kicks books says", () => {
  const page = (pdf_page: number, text: string) => ({ pdf_page, text });

  it("an e-POWER car is a hybrid, though its front pages compare it with an electric car", () => {
    const note = [
      page(2, "■ 外観フロント .2 P.2 ■ ⽇産 e-POWER の特徴 .12 ■ ⽇ 産 e - P O W E R と 上 ⼿ に 付 き 合 う た め に .19"),
      page(14, "エンジンが始動し⾃動的に充電を⾏うため、電気⾃動⾞のような外部からの充電は必要ありません。 e-POWER システムを始動できない場合は"),
    ];
    expect(bookPowertrainOf(note)?.kind).toBe("hev");
    expect(bookPowertrainClue(note)).toBe("hev");
  });

  it("a real electric car stays electric, and a passing e-POWER proves nothing", () => {
    expect(bookPowertrainOf([page(2, "電気自動車の特徴 EV システム"), page(300, "e-POWER システム")])?.kind).toBe("bev");
    expect(bookPowertrainOf([page(2, "目次"), page(5, "e-POWER 車は別冊をお読みください")])).toBeNull();
  });

  it("a petrol car with a motor-assisted 4WD is petrol; a motor assist of its own is still a hybrid", () => {
    const fuel = page(208, "使用燃料 無鉛レギュラーガソリン");
    for (const words of ["4WD (モーターアシスト方式) ・ ・ 123", "“ 4WD ( モーターアシスト 方 式 ) ★ ” (P.5-18)", "4WD（モーターアシスト方式）"]) {
      expect(bookPowertrainClue([page(3, words), fuel]), words).toBe("ice");
    }
    expect(bookPowertrainClue([page(3, "モーターアシストが作動しているとき"), fuel])).toBe("hev");
  });
});
