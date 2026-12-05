/**
 * BU-ENG-74 run 1 (2 Dec) — the mistakes the first "Check every model" run showed (docs/manuals_book_cars_run1_results.md).
 * Each test fails without its fix. Page texts are the owner's books read with pdf.js (the same join as readPagesText);
 * book codes and editions are the live `maintenance_manual` rows; catalogue rows are the live cars.
 */
import { describe, expect, it } from "vitest";
import type { VehicleCatalogCreatePayload, VehicleCatalogRecord } from "../../../../../types/vehicleCatalog";
import { engineCodesIn } from "../identifyFile";
import { readBookSpecs, type BookSpecs } from "./bookCar";
import { bookCarList, bookRemovals, buildEnds, modelCarList, type ModelBook } from "./bookCarList";
import type { QuickAddCar, QuickAddPlan } from "./quickAddCar";

const page = (text: string, pdf_page: number) => ({ pdf_page, text });

/** coaster_201108.pdf PDF p.219: the LPG engine printed `1ＢＺーＦＰＥ` (katakana ー for the dash). */
const COASTER_2011 = page(
  "6.手入れ、メンテナンスデータ 217 ＸＺＢ51 （ロング） 型式 （ボディタイプ） ＸＺＢ40 （標準） ＸＺＢ50 （ロング） トヨタ コースター バス （幼児車 を除く） Ｎ04Ｃ－ＵＰ （4.0Ｌ ディーゼ ルターボ） ＦＲ （後輪駆動） デラックス ＧＸ ＧＸ ＥＸ ＢＺＢ50 （ロング） ＢＺＢ40 （標準） 1ＢＺーＦＰＥ （4.1Ｌ ＬＰＧ） ＬＸ エンジン 名称 車両形状 駆動方式 グレード ＬＸ ＬＸ ＸＺＢ50 （ロング） ＸＺＢ51 （ロング） Ｎ04Ｃ－ＶＦ （4.0Ｌ ディーゼ ルターボ） ＧＸ ＥＸ",
  219,
);

/** coaster_201501.pdf PDF p.235: the same table with N04C-VJ / VK. */
const COASTER_2015 = page(
  "Ｎ04Ｃ－ＶＫ （4.0Ｌ ディーゼ ルターボ） 6.手入れ、メンテナンスデータ 233 ＸＺＢ51 （ロング） 型式 （ボディタイプ） ＸＺＢ40 （標準） ＸＺＢ50 （ロング） トヨタ コースター バス （幼児車 を除く） バス （幼児車） バン Ｎ04Ｃ－ＶＪ （4.0Ｌ ディーゼ ルターボ） ＦＲ （後輪駆動） ＧＸ ＧＸ ＥＸ ＢＺＢ50 （ロング） ＢＺＢ40 （標準） 1ＢＺーＦＰＥ （4.1Ｌ ＬＰＧ） Ｎ04Ｃ－ＶＪ （4.0Ｌ ディーゼ ルターボ） ＬＸ クーラー付 幼児車 ＬＸ エンジン 名称 車両形状 駆動方式 グレード ＬＸ ＬＸ ＸＺＢ50 （ロング） ＸＺＢ51 （ロング） ＧＸ ＥＸ ＸＺＢ50 （ロング） ＸＺＢ56Ｖ （ロング） ＸＺＢ46Ｖ （標準） ＸＺＢ40 （標準）",
  235,
);

describe("R1-01 Coaster: 1ＢＺーＦＰＥ is the BZB cars' engine", () => {
  it("the 2015 book too", () => {
    const specs = readBookSpecs([COASTER_2015]);
    const bzb = (specs?.variants ?? []).filter((v) => /^BZB/.test(String(v.chassis_code ?? "")));
    expect(bzb.map((v) => [v.chassis_code, v.engine_code])).toEqual([["BZB50", "1BZ-FPE"], ["BZB40", "1BZ-FPE"]]);
  });
  it("the XZB rows after the BZB cell stay diesel in both books", () => {
    for (const book of [COASTER_2011, COASTER_2015]) {
      const xzb = (readBookSpecs([book])?.variants ?? []).filter((v) => /^XZB/.test(String(v.chassis_code ?? "")));
      expect(xzb.length).toBeGreaterThan(0);
      for (const v of xzb) expect([v.chassis_code, v.engine_code]).toEqual([v.chassis_code, expect.stringMatching(/^N04C-/)]);
    }
  });
  it("reads the katakana-dash code as 1BZ-FPE", () => {
    expect(engineCodesIn("1ＢＺーＦＰＥ （4.1Ｌ ＬＰＧ）")).toEqual(["1BZ-FPE"]);
  });
  it("never gives a BZB row the diesel N04C engine", () => {
    const specs = readBookSpecs([COASTER_2011]);
    expect(specs?.engine_codes).toContain("1BZ-FPE");
    const bzb = (specs?.variants ?? []).filter((v) => /^BZB/.test(String(v.chassis_code ?? "")));
    expect(bzb.length).toBeGreaterThan(0);
    for (const v of bzb) expect(v.engine_code).not.toMatch(/^N04C/);
  });
});

const payload = (over: Partial<VehicleCatalogCreatePayload>): VehicleCatalogCreatePayload =>
  ({ make: "Toyota", market: "JP", ...over }) as VehicleCatalogCreatePayload;
const quick = (id: string, p: VehicleCatalogCreatePayload): QuickAddCar => ({ id, label: id, payload: p, form: {} }) as QuickAddCar;
const plan = (cars: QuickAddCar[]): QuickAddPlan => ({ ok: true, cars, addable: cars, missingCars: [], missing: [] }) as unknown as QuickAddPlan;
const specs = (codes: string[]): BookSpecs =>
  ({ page: { pdf_page: 300, text: "" }, variants: codes.map((code) => ({ model_code: code })), gearboxes: [], model_codes: codes, engine_codes: [] }) as unknown as BookSpecs;
const car = (over: Record<string, unknown>): VehicleCatalogRecord =>
  ({ make: "Toyota", status: "active", merged_into_id: null, market: "JP", ...over }) as unknown as VehicleCatalogRecord;

describe("R1-02 / R1-03 a car Roam has under another run is never New", () => {
  it("Axio NRE161: Roam's 2WD from 2015-04, the 2015-03 book prints FF → no second NRE161", () => {
    const roam = car({ id: "54247845-d812-4dda-98f1-72d9cd0bcdd6", model: "Corolla Axio", chassis_code: "NRE161", engine_code: "2NR-FKE", drivetrain: "2WD", transmission: "CVT", production_start_year: 2015, production_start_month: 4 });
    const list = bookCarList({
      plan: plan([quick("v:NRE161", payload({ model: "Corolla Axio", chassis_code: "NRE161", engine_code: "2NR-FKE", drivetrain: "FF", transmission: "CVT", production_start_year: 2015, production_start_month: 3 }))]),
      specs: specs(["NRE161"]),
      catalog: [roam],
      edition: { year: 2015, month: 3 },
      market: "JP",
    });
    expect(list.lines.filter((l) => l.kind === "new")).toEqual([]);
  });
  it("Corolla Cross ZVG13: the 2026 book saved as 2021-09 never re-adds Roam's 2023-10 ZVG13", () => {
    const roam = car({ id: "7c63a405-8e30-4005-b4f0-e305e9ada459", model: "Corolla Cross", chassis_code: "ZVG13", engine_code: "2ZR-FXE", drivetrain: "FF", production_start_year: 2023, production_start_month: 10 });
    const list = bookCarList({
      plan: plan([quick("v:ZVG13", payload({ model: "Corolla Cross", chassis_code: "ZVG13", engine_code: "2ZR-FXE", drivetrain: "FF", production_start_year: 2021, production_start_month: 9 }))]),
      specs: specs(["ZVG13"]),
      catalog: [roam],
      edition: { year: 2021, month: 9 },
      market: "JP",
    });
    expect(list.lines).toEqual([]);
  });
  it("a 4WD car the book prints where Roam has only the FF one is still New", () => {
    const ff = car({ id: "a", model: "Corolla Cross", chassis_code: "ZVG16", engine_code: "2ZR-FXE", drivetrain: "FF", production_start_year: 2023 });
    const list = bookCarList({
      plan: plan([quick("v:ZVG16", payload({ model: "Corolla Cross", chassis_code: "ZVG16", engine_code: "2ZR-FXE", drivetrain: "4WD", production_start_year: 2021 }))]),
      specs: specs(["ZVG16"]),
      catalog: [ff],
      edition: { year: 2021, month: 9 },
      market: "JP",
    });
    expect(list.lines.map((l) => l.kind)).toEqual(["new"]);
  });
});

describe("R1-04 a fill stays on the book's own model", () => {
  it("an Axio book's NZE141 fills the Axio car, not the Corolla NZE141 row", () => {
    const corolla = car({ id: "d64b4a23-c0ac-41c0-ae69-7e08b7b1ffd6", model: "Corolla", chassis_code: "NZE141", engine_code: "1NZ-FE", drivetrain: "FWD", transmission: "4AT", market: null, production_start_year: 2006, production_end_year: 2013 });
    const axio = car({ id: "1981e5c4-3b9e-4e60-adeb-0d4af42618b4", model: "Corolla Axio", chassis_code: "NZE141", engine_code: "1NZ-FE", drivetrain: "2WD", transmission: "CVT", production_start_year: 2008, production_start_month: 10, production_end_year: 2012, production_end_month: 4 });
    const list = bookCarList({
      plan: plan([quick("v:NZE141", payload({ model: "Corolla Axio", chassis_code: "NZE141", engine_code: "1NZ-FE", drivetrain: "FF", transmission: "CVT" }))]),
      specs: specs(["NZE141"]),
      catalog: [corolla, axio],
      edition: { year: 2010, month: 5 },
      market: "JP",
    });
    const ids = list.lines.map((l) => ("carId" in l ? l.carId : ""));
    expect(ids).toEqual([axio.id]);
  });
});

describe("R1-05 / R1-06 a build ends only on the next book of the same line", () => {
  const empty = { lines: [], noTable: false, bookCodes: [], summary: "", buttonLabel: "" };
  const book = (label: string, year: number, month: number, codes: string[]): ModelBook => ({
    label,
    edition: { year, month },
    printed: codes.map((code) => ({ code, engine: null })),
    page: 300,
    list: { ...empty, bookCodes: codes },
  });
  const open = (id: string, code: string, y: number, m: number) => car({ id, model: "Corolla", chassis_code: code, production_start_year: y, production_start_month: m });

  it("Corolla: the petrol ZRE212 is not ended by the later hybrid book", () => {
    const books = [
      book("Sep 2019 book", 2019, 9, ["ZRE212", "NRE210"]),
      book("Sep 2019 book", 2019, 9, ["ZWE211", "ZWE214"]),
      book("Jul 2021 book", 2021, 7, ["ZRE212", "NRE210"]),
      book("Nov 2021 book", 2021, 11, ["ZWE211", "ZWE214"]),
      book("Oct 2022 book", 2022, 10, ["MZEA17"]),
      book("Oct 2022 book", 2022, 10, ["ZWE219", "ZWE215"]),
      book("Apr 2025 book", 2025, 4, ["MZEA17"]),
      book("May 2025 book", 2025, 5, ["ZWE219", "ZWE215"]),
    ];
    const ends = buildEnds(books, [open("z", "ZRE212", 2019, 9), open("m", "MZEA17", 2022, 10), open("h", "ZWE211", 2019, 9)]);
    expect(ends).toEqual([]);
  });

  it("74-17: Land Cruiser 250 — the petrol-only 2026 book never ends the diesel; the Hiace KDH diesel ends at the GDH diesel", () => {
    const lc = (id: string, code: string, engine: string, fuel: string) =>
      car({ id, model: "Land Cruiser 250", chassis_code: code, engine_code: engine, fuel_category: fuel, production_start_year: 2025, production_start_month: 4 });
    const lcBooks = [
      book("Apr 2025 book", 2025, 4, ["TRJ250W", "GDJ250W"]),
      book("Sep 2025 book", 2025, 9, ["TRJ250W", "GDJ250W"]),
      book("Apr 2026 book", 2026, 4, ["TRJ250W"]),
    ];
    expect(buildEnds(lcBooks, [lc("t", "TRJ250W", "2TR-FE", "Gas"), lc("g", "GDJ250W", "1GD-FTV", "Diesel")])).toEqual([]);
    const hi = (id: string, code: string, engine: string, y: number) =>
      car({ id, model: "Hiace", chassis_code: code, engine_code: engine, fuel_category: "Diesel", production_start_year: y });
    const hiBooks = [book("Jun 2016 book", 2016, 6, ["TRH200V", "KDH201V"]), book("Nov 2017 book", 2017, 11, ["TRH200V", "GDH201V"])];
    const ends = buildEnds(hiBooks, [hi("k", "KDH201V", "1KD-FTV", 2004), hi("g", "GDH201V", "1GD-FTV", 2017)]);
    expect(ends.map((e) => ("carId" in e ? e.carId : ""))).toEqual(["k"]);
  });

  it("Crown: AZSH35 ends before the Aug 2026 Crossover book; the Sedan's AZSH32 does not end", () => {
    const books = [
      book("Jul 2022 book", 2022, 7, ["AZSH35", "TZSH35"]),
      book("Dec 2024 book", 2024, 12, ["AZSH32"]),
      book("Apr 2025 book", 2025, 4, ["AZSH35", "TZSH35"]),
      book("Jun 2025 book", 2025, 6, ["AZSH32"]),
      book("Aug 2026 book", 2026, 8, ["AZSH34", "TZSH35"]),
    ];
    const azsh35 = open("35", "AZSH35", 2022, 7);
    const azsh32 = open("32", "AZSH32", 2024, 12);
    const azsh34 = open("34", "AZSH34", 2026, 8);
    const ends = buildEnds(books, [azsh35, azsh32, azsh34]);
    expect(ends.map((e) => ("carId" in e ? e.carId : ""))).toEqual(["35"]);
    const end = ends[0];
    if (end.kind !== "ends") throw new Error("not an end");
    expect(end.facts[0].set).toEqual({ production_end_year: 2026, production_end_month: 7 });
    expect(end.detail).toBe("AZSH35 · printed up to the Apr 2025 book, not in the Aug 2026 book");
  });
});

describe("2 Dec owner rule: the book is the truth — a car no book prints is removed", () => {
  const empty = { lines: [], noTable: false, bookCodes: [], summary: "", buttonLabel: "" };
  const axioBook = (y: number, m: number, codes: string[]): ModelBook => ({
    label: `${y} book`,
    edition: { year: y, month: m },
    printed: codes.map((code) => ({ code, engine: null })),
    page: 291,
    list: { ...empty, bookCodes: codes },
    model: "Corolla Axio",
    market: "JP",
  });
  // The live Axio books: May 2010 to Mar 2015.
  const books = [axioBook(2010, 5, ["NZE141", "NZE144", "ZRE142", "ZRE144"]), axioBook(2015, 3, ["NRE160", "NZE161", "NZE164", "NKE165", "NRE161"])];
  const axio = (id: string, over: Record<string, unknown>) => car({ id, model: "Corolla Axio", market: "JP", market_source: "manual", ...over });

  it("the live Axio cars: nothing goes — the 2006–2008 NZE141 is older than the first book", () => {
    const cars = [
      axio("first", { chassis_code: "NZE141", engine_code: "1NZ-FE", production_start_year: 2006, production_start_month: 10, production_end_year: 2008, production_end_month: 9 }),
      axio("nze144", { chassis_code: "NZE144", engine_code: "1NZ-FE", drivetrain: "4WD", production_start_year: 2010, production_start_month: 5 }),
      axio("nre161", { chassis_code: "NRE161", engine_code: "2NR-FKE", production_start_year: 2015, production_start_month: 4 }),
    ];
    expect(bookRemovals(books, cars, ["Corolla Axio"])).toEqual([]);
  });

  it("a car of the model inside the books' years with a 型式 no book prints is removed", () => {
    const junk = axio("junk", { chassis_code: "ZRE149", engine_code: "2ZR-FE", production_start_year: 2012 });
    const lines = bookRemovals(books, [junk], ["Corolla Axio"]);
    expect(lines.map((l) => l.kind === "remove" && [l.carId, l.intoId])).toEqual([["junk", null]]);
    expect(lines[0].detail).toContain("no book from May 2010 to Mar 2015 prints it");
  });

  it("74-14: a car whose 型式 a book already has saved is never removed, even when this read missed its row", () => {
    // Crown run (2 Dec): the read found 5 codes; the 2018 book's saved AZSH21 (131 values on it) was offered for removal.
    const crown18 = { ...axioBook(2018, 6, ["ARS220"]), model: "Crown", savedCodes: ["ARS220", "AZSH20", "AZSH21", "GWS224"] };
    const azsh21 = car({ id: "azsh21", model: "Crown", market: "JP", market_source: "manual", chassis_code: "AZSH21", production_start_year: 2018, production_start_month: 6 });
    const junk = car({ id: "junk", model: "Crown", market: "JP", market_source: "manual", chassis_code: "ZZZ999", production_start_year: 2018, production_start_month: 6 });
    expect(bookRemovals([crown18], [azsh21, junk], ["Crown"]).map((l) => l.kind === "remove" && l.carId)).toEqual(["junk"]);
  });

  it("74-25: a 型式 another book of the make has saved (Hiace TRH200V on the Regius Ace books) is never listed", () => {
    const trh200v = axio("trh", { chassis_code: "TRH214W", engine_code: "2TR-FE", production_start_year: 2012 });
    const junk = axio("junk", { chassis_code: "ZRE149", engine_code: "2ZR-FE", production_start_year: 2012 });
    expect(bookRemovals(books, [trh200v, junk], ["Corolla Axio"], ["TRH214"]).map((l) => l.kind === "remove" && l.carId)).toEqual(["junk"]);
    expect(bookRemovals(books, [trh200v, junk], ["Corolla Axio"], null).map((l) => l.kind === "remove" && l.carId)).toEqual(["trh", "junk"]);
  });

  it("a car with no build years and no 型式 is removed; a printed 型式 with another engine is never removed", () => {
    const blankCar = axio("blank", { chassis_code: null, engine_code: null, production_start_year: null });
    const wrongEngine = axio("wrong", { chassis_code: "ZRE142", engine_code: "2ZR-FE", production_start_year: 2010 });
    const engineBooks = [{ ...books[0], printed: [{ code: "ZRE142", engine: "2ZR-FAE" }] }];
    const lines = bookRemovals(engineBooks, [blankCar, wrongEngine], ["Corolla Axio"]);
    expect(lines.map((l) => l.kind === "remove" && l.carId)).toEqual(["blank"]);
  });

  it("never another model, another market, a car built after the last book, a blank or a guessed market", () => {
    const corolla = car({ id: "c", model: "Corolla", market: "JP", market_source: "manual", chassis_code: "ZZE999", production_start_year: 2012 });
    const uk = axio("uk", { market: "GB", chassis_code: "ZZE998", production_start_year: 2012 });
    const later = axio("later", { chassis_code: "ZZE997", production_start_year: 2020 });
    const blankMarket = axio("bm", { market: null, market_source: null, chassis_code: "ZZE996", production_start_year: 2012 });
    // Run 2: the C-HR MAXH10 (a European car) is JP only by a guess from its code.
    const guessed = axio("guess", { market_source: "jp_type_code", chassis_code: "MAXH10", production_start_year: 2019, production_start_month: 10 });
    expect(bookRemovals(books, [corolla, uk, later, blankMarket, guessed], ["Corolla Axio"])).toEqual([]);
  });

  it("run 2: the live Coaster cars the reader paired with another engine all stay", () => {
    const coaster = (code: string, engine: string) => ({ code, engine });
    const coasterBooks: ModelBook[] = [
      { ...axioBook(2011, 8, []), model: "Coaster", printed: [coaster("XZB40", "N04C-VF"), coaster("XZB50", "N04C-UP"), coaster("XZB51", "N04C-UP"), coaster("XZB46V", "N04C-UP"), coaster("XZB56V", "N04C-UP")] },
      { ...axioBook(2016, 12, []), model: "Coaster", printed: [coaster("XZB70", "N04C-VJ"), coaster("XZB80", "N04C-WA")] },
    ];
    const c = (id: string, code: string, engine: string, y: number) =>
      car({ id, model: "Coaster", market: "JP", market_source: "manual", chassis_code: code, engine_code: engine, production_start_year: y });
    const cars = [c("06b33c7d", "XZB40", "N04C-UP", 2011), c("c1309f0a", "XZB50", "N04C-VF", 2011), c("262986a4", "XZB70", "N04C-WB", 2019), c("49a644ee", "XZB80", "N04C-WB", 2019)];
    expect(bookRemovals(coasterBooks, cars, ["Coaster"])).toEqual([]);
    // A 型式 the table reading missed but the book's own 型式 list names (XZB40 in the stacked 2015 table) stays too.
    const missed = coasterBooks.map((b) => ({ ...b, printed: b.printed.filter((p) => p.code !== "XZB40"), list: { ...b.list, bookCodes: ["XZB40"] } }));
    expect(bookRemovals(missed, cars, ["Coaster"])).toEqual([]);
  });

  it("run 2: a car whose end month is unknown is outside a book printed later that year (Camry ACV40 \"2006 – 2011\")", () => {
    const camryBooks = [{ ...axioBook(2011, 9, ["AVV50"]), model: "Camry" }];
    const acv40 = car({ id: "0f519002", model: "Camry", market: "JP", market_source: "manual", chassis_code: "ACV40", production_start_year: 2006, production_end_year: 2011 });
    expect(bookRemovals(camryBooks, [acv40], ["Camry"])).toEqual([]);
  });

  it("books with no market or no 型式 table remove nothing", () => {
    const junk = axio("junk", { chassis_code: "ZRE149", production_start_year: 2012 });
    expect(bookRemovals(books.map((b) => ({ ...b, market: null })), [junk], ["Corolla Axio"])).toEqual([]);
    expect(bookRemovals(books.map((b) => ({ ...b, printed: [] })), [junk], ["Corolla Axio"])).toEqual([]);
  });

  it("the model list puts the removals in, counts them and names them on the button", () => {
    const junk = axio("junk", { chassis_code: "ZRE149", engine_code: "2ZR-FE", production_start_year: 2012 });
    const list = modelCarList(books, [junk]);
    expect(list.lines.map((l) => l.kind)).toEqual(["remove"]);
    expect(list.buttonLabel).toBe("Add these cars (1 removed)");
    expect(list.summary).toContain("1 car Roam has is printed in no book and goes.");
  });
});
