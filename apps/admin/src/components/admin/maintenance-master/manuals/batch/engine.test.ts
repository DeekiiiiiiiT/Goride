import { describe, expect, it } from "vitest";
import { pickBookEngine, type IdentifyResult } from "../manualsApi";
import { addFiles } from "./batchFiles";
import {
  applyIdentify,
  chooseEngine,
  engineAsks,
  engineChoices,
  EVERY_ENGINE_LABEL,
  newRow,
  rowEngineLabel,
  uploadEngineCodes,
} from "./rowStatus";

const twoHybrids = [
  { code: "HR12DE-EM57", type: "Hybrid", cars: 3, litres: 1.2, fuel: "Hybrid(petrol)" },
  { code: "HR16DE-EM57", type: "Hybrid", cars: 2, litres: 1.6, fuel: "Hybrid(petrol)" },
];

const manual = (over: Partial<IdentifyResult> = {}): IdentifyResult => ({
  make: "Nissan",
  model: "Note",
  title: "Nissan Note 2020 owner's manual",
  doc_type: "owners_manual",
  market: "JP",
  country: "Japan",
  printed_date: "2020-02-01",
  page_offset: 0,
  page_count: 396,
  pages: [{ pdf_page: 1, printed_page: 1, reason: "cover" }, { pdf_page: 2, printed_page: 2, reason: "contents" }],
  model_codes: [],
  engine_codes: [],
  engine: "ハイブリッド",
  engines: twoHybrids,
  match_problem: null,
  families: [{ platform_id: "note", name: "Note", label: "Note · 2WD (E13)", make: "Nissan", model: "Note", years: [{ from: 2020, to: 2024 }] }],
  year_from: 2020,
  year_to: null,
  month_from: 2,
  month_to: null,
  years_from_printed_date: false,
  fields: {},
  unsure: [],
  message: "ok",
  ...over,
});

const row = () => newRow({ name: "note_2020_om.pdf", size: 8 * 1024 * 1024, type: "application/pdf" });

describe("the engine question (finding 4, R5)", () => {
  it("a book that only says ハイブリッド, among two hybrids, asks: the panel lists them in car words", () => {
    const result = manual();
    expect(pickBookEngine(result)).toBeNull();

    const one = row();
    applyIdentify(one, result);
    expect(one.status).toBe("needs_you");
    expect(engineAsks(one)).toBe(true);
    expect(engineChoices(one)).toEqual(["1.2 hybrid · 3 cars", "1.6 hybrid · 2 cars"]);
    expect(EVERY_ENGINE_LABEL).toBe("It covers every engine");

    chooseEngine(one, "HR12DE-EM57");
    expect(one.status).toBe("ready");
    expect(engineAsks(one)).toBe(false);
  });

  it("It covers every engine answers the question too", () => {
    const one = row();
    applyIdentify(one, manual());
    expect(one.status).toBe("needs_you");
    chooseEngine(one, null);
    expect(one.status).toBe("ready");
  });

  it("a book with one offered engine is /Ready/ and never asks", () => {
    const one = row();
    applyIdentify(one, manual({ engine: null, engines: [twoHybrids[0]] }));
    expect(one.status).toBe("ready");
    expect(engineAsks(one)).toBe(false);
  });

  it("a book for one car only still asks nothing: the batch does not widen the engine list", () => {
    const one = row();
    applyIdentify(one, manual({ engine: "2.0 hybrid", engines: [{ code: "M20A-FXS", type: "Hybrid", cars: 1, litres: 2, fuel: "Hybrid(petrol)" }] }));
    expect(one.status).toBe("ready");
  });

  it("a row with no engine question keeps the batch upload count honest", () => {
    const rows = addFiles([
      { name: "note_2020_om.pdf", size: 1000, type: "application/pdf" },
      { name: "roomy_2019_om.pdf", size: 1000, type: "application/pdf" },
    ]).rows;
    applyIdentify(rows[0], manual());
    applyIdentify(rows[1], manual({ make: "Toyota", model: "Roomy", engine: "1.5", engines: [{ code: "1KR-FE", type: "Petrol", cars: 2, litres: 1.5, fuel: "Petrol" }] }));
    expect(rows.map((r) => r.status)).toEqual(["needs_you", "ready"]);
  });
});

describe("a settled engine always travels with the book (BU-ENG-22)", () => {
  // The live C-HR hybrid books: their own family has one engine (ZYX11 · 2ZR-FXE), but the placement scope holds
  // every C-HR engine, so a dropped answer made the book tick no car at all.
  const chrHybrid = (over: Partial<IdentifyResult> = {}) =>
    manual({
      make: "Toyota",
      model: "C-HR",
      engine: null,
      engine_codes: [],
      engines: [{ code: "2ZR-FXE", type: "Hybrid", cars: 1, litres: 1.8, fuel: "Hybrid(petrol)", models: ["ZYX11"] }],
      ...over,
    });

  it("a one-engine-family book is sent with its engine", () => {
    const one = row();
    applyIdentify(one, chrHybrid());
    expect(one.status).toBe("ready");
    expect(engineAsks(one)).toBe(false);
    expect(uploadEngineCodes(one)).toEqual(["2ZR-FXE"]);
  });

  it("a several-engine book with no answer keeps today's question and sends nothing", () => {
    const one = row();
    applyIdentify(one, manual());
    expect(one.status).toBe("needs_you");
    expect(engineAsks(one)).toBe(true);
    expect(uploadEngineCodes(one)).toBeUndefined();
  });

  it("a several-engine book the owner answers is sent with the chosen engine", () => {
    const one = row();
    applyIdentify(one, manual());
    chooseEngine(one, "HR16DE-EM57");
    expect(uploadEngineCodes(one)).toEqual(["HR16DE-EM57"]);
  });

  it("\"It covers every engine\" is sent as the whole line, not dropped", () => {
    const one = row();
    applyIdentify(one, manual());
    chooseEngine(one, null);
    expect(uploadEngineCodes(one)).toEqual([]);
  });
});

describe("the book's model codes settle the engine (29 Nov, C-HR batch)", () => {
  // The Japanese C-HR 2019–2023 books print "MAXH10 · NGX10": one book for the 2.0 hybrid and the 1.2 turbo.
  const chrEngines = [
    { code: "8NR-FTS", type: "Turbo", cars: 1, litres: 1.2, fuel: "Petrol", models: ["NGX10"] },
    { code: "M20A-FXS", type: "Hybrid (2.0L)", cars: 1, litres: 2, fuel: "Hybrid(petrol)", models: ["MAXH10"] },
  ];
  const chr = (over: Partial<IdentifyResult> = {}) =>
    manual({ make: "Toyota", model: "C-HR", engine: null, model_codes: ["MAXH10", "NGX10"], engines: chrEngines, ...over });

  it("two model codes = both engines, and the row is /Ready/ without asking", () => {
    expect(pickBookEngine(chr())).toEqual(["8NR-FTS", "M20A-FXS"]);
    const one = row();
    applyIdentify(one, chr());
    expect(one.status).toBe("ready");
    expect(engineAsks(one)).toBe(false);
  });

  it("the book's words (\"2.0 hybrid\") never drop a model code it names", () => {
    expect(pickBookEngine(chr({ engine: "2.0 hybrid" }))).toEqual(["8NR-FTS", "M20A-FXS"]);
  });

  it("one model code = that car's engine only", () => {
    expect(pickBookEngine(chr({ model_codes: ["NGX10"] }))).toEqual(["8NR-FTS"]);
  });

  it("a full model code (6AA-MAXH10-AHXEX) is read by its parts", () => {
    expect(pickBookEngine(chr({ model_codes: ["6AA-MAXH10-AHXEX"] }))).toEqual(["M20A-FXS"]);
  });

  it("a code none of the offered cars has: the model codes do not decide, the old steps do", () => {
    expect(pickBookEngine(chr({ model_codes: ["MAXH10", "ZZZ99"] }))).toBeNull();
    expect(pickBookEngine(chr({ model_codes: ["MAXH10", "ZZZ99"], engine: "2.0 hybrid" }))).toEqual(["M20A-FXS"]);
  });

  it("an older server (no models on the engines) keeps the old behaviour", () => {
    const old = chrEngines.map(({ models: _models, ...rest }) => rest);
    expect(pickBookEngine(chr({ engines: old }))).toBeNull();
  });
});

describe("a book for more than one engine says every one on the row (BU-ENG-08)", () => {
  // The owner's 2010 Probox Van & Wagon book: both engines ticked, the chip said only "1.5 petrol".
  const proboxEngines = [
    { code: "1NZ-FE", type: "Petrol", cars: 2, litres: 1.5, fuel: "Petrol", models: ["NCP50V", "NCP51V"] },
    { code: "2NZ-FE", type: "Petrol", cars: 1, litres: 1.3, fuel: "Petrol", models: ["NCP58G"] },
  ];
  const probox = (over: Partial<IdentifyResult> = {}) =>
    manual({ make: "Toyota", model: "Probox", engine: null, model_codes: ["NCP50V", "NCP58G"], engines: proboxEngines, ...over });

  it("one engine reads exactly as before", () => {
    const one = row();
    applyIdentify(one, manual({ engine: null, engines: [twoHybrids[0]] }));
    expect(rowEngineLabel(one)).toBe("1.2 hybrid");
  });

  it("two engines read as both, in car words, joined plainly, no codes", () => {
    expect(pickBookEngine(probox())).toEqual(["1NZ-FE", "2NZ-FE"]);
    const one = row();
    applyIdentify(one, probox());
    expect(one.status).toBe("ready");
    expect(rowEngineLabel(one)).toBe("1.5 petrol + 1.3 petrol");
  });

  it("two engines that read the same in words are shown once", () => {
    const sameWords = [
      { code: "HR12DE", type: "Petrol", cars: 1, litres: 1.5, fuel: "Petrol", models: ["AAA"] },
      { code: "HR15DE", type: "Petrol", cars: 1, litres: 1.5, fuel: "Petrol", models: ["BBB"] },
    ];
    const one = row();
    applyIdentify(one, manual({ engine: null, model_codes: ["AAA", "BBB"], engines: sameWords }));
    expect(rowEngineLabel(one)).toBe("1.5 petrol");
  });

  it("every engine and no answer keep their old words", () => {
    const one = row();
    applyIdentify(one, probox());
    chooseEngine(one, null);
    expect(rowEngineLabel(one)).toBe("Every engine");

    const unread = row();
    expect(rowEngineLabel(unread)).toBe("");
  });

  it("a chosen code the book's engines do not carry keeps the code", () => {
    const one = row();
    applyIdentify(one, probox());
    chooseEngine(one, "ZZZ99");
    expect(rowEngineLabel(one)).toBe("ZZZ99");
    one.engineChoice = ["1NZ-FE", "ZZZ99"];
    expect(rowEngineLabel(one)).toBe("1.5 petrol + ZZZ99");
  });
});
