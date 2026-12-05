/**
 * BU-ENG-18 — a printed engine code is never dropped (29 Nov 2026).
 *
 * The 2010 Probox Van & Wagon book prints 1NZ-FE, 2NZ-FE and 1NZ-FNE in its 車両仕様 table (PDF p. 333). The reader
 * answered `engine_codes: ["1NZ-FE", "2NZ-FE"]`, so after BU-ENG-17 a re-read kept only those two and the CNG van
 * (NCP52V, 1NZ-FNE) lost its book. The page text is already in hand: `specificationPages()` picks it, and every code
 * it prints that is also an engine (or a model code) of the book's offered cars is added to the answer. No other page
 * is read (a feature page names other engines), and a code no offered car has is never added.
 */
import { describe, expect, it } from "vitest";
import { addPrintedCodes, engineCodesIn } from "./identifyFile";
import { pickBookEngine, type IdentifyResult } from "./manualsApi";

/** The real 車両仕様 page of probox_201006.pdf (PDF p. 333 / printed p. 331), as pdf.js reads it with the CJK cmaps. */
const PROBOX_SPEC = {
  pdf_page: 333,
  text: "1ＮＺ－ＦＥ （1.5Ｌガソリン） 331 メンテナンスデータ メ ン テ ナ ン ス エンジン 名称 プロボックス ワ ゴ ン バ ン 型式 ＮＣＰ58Ｇ ＮＣＰ59Ｇ ＮＣＰ50Ｖ ＦＦ （前輪駆動） ＦＦ （前輪駆動） 4ＷＤ （4輪駆動） 4ＷＤ （4輪駆動） Ｆ Ｆ ＤＸ ＧＬ 1ＮＺ－ＦＥ （1.5Ｌガソリン） 2ＮＺ－ＦＥ （1.3Ｌガソリン） 駆動方式 グレード ＮＣＰ55Ｖ ＤＸ ＧＬ ＮＣＰ51Ｖ ＮＣＰ52Ｖ ＤＸ ＧＬ 1ＮＺ－ＦＥ （1.5Ｌガソリン） 1ＮＺ－ＦＮＥ （1.5Ｌ ＣＮＧ） ■車両仕様",
};

/** The 2010 Probox's printed 型式 page names six cars; the catalogue offers their three engines (BU-ENG-11). */
const PROBOX_ENGINES = [
  { code: "1NZ-FE", type: "Petrol", cars: 4, litres: 1.5, fuel: "Petrol", models: ["NCP51V", "NCP55V", "NCP58G", "NCP59G"] },
  { code: "2NZ-FE", type: "Petrol", cars: 1, litres: 1.3, fuel: "Petrol", models: ["NCP50V"] },
  { code: "1NZ-FNE", type: "Petrol", cars: 1, litres: 1.5, fuel: "CNG", models: ["NCP52V"] },
];

/** c-hr_hybrid_202008.pdf p. 492 — the hybrid book's own table: 型式 ZYX11, 2ZR-FXE. Real text, trimmed. */
const HYBRID_SPEC = {
  pdf_page: 492,
  text: "490 8-1. 仕様一覧 タイヤ・ホイール 標準タイヤ 215/60R17 96H 車両仕様 型式 エンジン 電動機型式 駆動方式 ZYX11 2ZR-FXE （1.8 L ガソリン） 1NM FF（前輪駆動）",
};

/** A feature page: it names the turbo engine and its model code, but it is not a specifications page. */
const TURBO_FEATURE = {
  pdf_page: 134,
  text: "132 2-1. 運転にあたって ターボ車の運転について NGX10 8NR-FTS エンジンを止める前に アイドリングしてください",
};

/** The four engines the C-HR family list can offer (live catalogue, 29 Nov 2026). */
const CHR_ENGINES = [
  { code: "M20A-FXS", type: "Hybrid (2.0L)", cars: 1, litres: 2, fuel: "Hybrid(petrol)", models: ["MAXH10"] },
  { code: "8NR-FTS", type: "Turbo", cars: 3, litres: 1.2, fuel: "Petrol", models: ["NGX10", "NGX50"] },
  { code: "3ZR-FAE", type: "Petrol", cars: 1, litres: 2, fuel: "Petrol", models: ["ZGX10"] },
  { code: "2ZR-FXE", type: "Hybrid", cars: 3, litres: 1.8, fuel: "Hybrid(petrol)", models: ["ZYX10", "ZYX11", "ZYX20"] },
];

/** An identify answer, with only the fields this rule touches. */
const answer = (over: Partial<IdentifyResult> = {}): IdentifyResult => ({
  make: "Toyota",
  model: "Probox Van & Wagon",
  title: "Toyota Probox Van & Wagon 2010 owner's manual",
  doc_type: "owners_manual",
  market: "JP",
  printed_date: "2010-06-01",
  page_offset: 0,
  page_count: 380,
  pages: [],
  model_codes: ["NCP50V", "NCP51V", "NCP52V", "NCP55V", "NCP58G", "NCP59G"],
  engine_codes: ["1NZ-FE", "2NZ-FE"],
  engine: null,
  engines: PROBOX_ENGINES,
  match_problem: null,
  families: [],
  year_from: 2010,
  year_to: 2014,
  month_from: 6,
  month_to: 8,
  years_from_printed_date: true,
  fields: {},
  unsure: [],
  message: "",
  ...over,
});

describe("a printed engine code on the specifications page is never dropped (BU-ENG-18)", () => {
  it("the 2010 Probox: the reader missed 1NZ-FNE, and the page's three printed codes settle all three engines", () => {
    const filled = addPrintedCodes(answer(), [PROBOX_SPEC]);
    expect(filled.engine_codes).toEqual(["1NZ-FE", "2NZ-FE", "1NZ-FNE"]);
    // What the check screen does next: all three offered engines answer, so the CNG van (NCP52V) is not dropped.
    expect(pickBookEngine(filled)).toEqual(["1NZ-FE", "2NZ-FE", "1NZ-FNE"]);
  });

  it("a missed model code is added too, and no printed code has to wait for it (BU-ENG-34)", () => {
    // The reader also missed NCP52V, the only car with 1NZ-FNE. Since BU-ENG-34 the book's printed codes are the
    // answer whether or not an offered car carries one, so all three settle the row even before the code is added.
    const partial = answer({
      model_codes: ["NCP50V", "NCP51V", "NCP55V", "NCP58G", "NCP59G"],
      engine_codes: ["1NZ-FE", "2NZ-FE"],
    });
    expect(pickBookEngine({ ...partial, engine_codes: ["1NZ-FE", "2NZ-FE", "1NZ-FNE"] })).toEqual(["1NZ-FE", "2NZ-FE", "1NZ-FNE"]);
    const filled = addPrintedCodes(partial, [PROBOX_SPEC]);
    expect(filled.model_codes).toContain("NCP52V");
    expect(filled.engine_codes).toEqual(["1NZ-FE", "2NZ-FE", "1NZ-FNE"]);
    expect(pickBookEngine(filled)).toEqual(["1NZ-FE", "2NZ-FE", "1NZ-FNE"]);
  });

  it("the C-HR hybrid: only its own ZYX11 / 2ZR-FXE, never NGX10 / 8NR-FTS from a feature page that mentions ターボ", () => {
    // The feature page really does name both; only the specifications page may add a code.
    expect(engineCodesIn(TURBO_FEATURE.text)).toContain("8NR-FTS");
    const filled = addPrintedCodes(answer({ model_codes: [], engine_codes: [], engines: CHR_ENGINES }), [
      TURBO_FEATURE,
      HYBRID_SPEC,
    ]);
    expect(filled.model_codes).toEqual(["ZYX11"]);
    expect(filled.engine_codes).toEqual(["2ZR-FXE"]);
    expect(pickBookEngine(filled)).toEqual(["2ZR-FXE"]);
  });

  it("a printed code no offered car has is not added", () => {
    const offered = [
      { code: "1NZ-FE", type: "Petrol", cars: 2, litres: 1.5, fuel: "Petrol", models: ["NCP51V", "NCP55V"] },
      { code: "2NZ-FE", type: "Petrol", cars: 1, litres: 1.3, fuel: "Petrol", models: ["NCP50V"] },
    ];
    const onlyCng = { pdf_page: 1, text: "車両仕様 型式 エンジン NCP52V 1NZ-FNE（1.5 L CNG）" };
    const filled = addPrintedCodes(answer({ engine_codes: [], model_codes: [], engines: offered }), [onlyCng]);
    expect(filled.engine_codes).toEqual([]);
    expect(filled.model_codes).toEqual([]);
  });

  it("full-width and odd-spaced codes are the same code (NFKC, like the server's flat())", () => {
    expect(engineCodesIn("１ＮＺ－ＦＮＥ 2NZ - FE 1NZ-FNE")).toEqual(["1NZ-FNE", "2NZ-FE", "1NZ-FNE"]);
    const fullWidth = { pdf_page: 1, text: "車両仕様 型式 エンジン ＮＣＰ５２Ｖ １ＮＺ－ＦＮＥ（1.5Ｌ ＣＮＧ）" };
    const oddSpacing = { pdf_page: 1, text: "車両仕様 型式 エンジン 1NZ - FNE （1.5 L CNG）" };
    const filled = addPrintedCodes(answer({ engine_codes: [], model_codes: [] }), [fullWidth]);
    expect(filled.model_codes).toEqual(["NCP52V"]);
    expect(filled.engine_codes).toEqual(["1NZ-FNE"]);
    expect(addPrintedCodes(answer({ engine_codes: [] }), [oddSpacing]).engine_codes).toEqual(["1NZ-FNE"]);
  });

  it("a full-width model code the reader returns still names its cars", () => {
    const line = [
      { code: "1NZ-FE", type: "Petrol", cars: 2, litres: 1.5, fuel: "Petrol", models: ["NCP50V", "NCP51V"] },
      { code: "2NZ-FE", type: "Petrol", cars: 1, litres: 1.3, fuel: "Petrol", models: ["NCP50V"] },
    ];
    expect(
      pickBookEngine({ engine: null, model_codes: ["ＮＣＰ５０Ｖ", "ＮＣＰ５１Ｖ"], engine_codes: [], engines: line }),
    ).toEqual(["1NZ-FE", "2NZ-FE"]);
  });
});
