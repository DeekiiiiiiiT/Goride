/**
 * BU-ENG-64 — the car a book creates takes the gearbox the book's **own fluid table** names.
 *
 * Every page text below is the real text of the owner's RAV4 books, read with pdf.js + apps/admin/public/pdfjs-cmaps
 * (the bulk upload's own reader). The 型式 table never prints a gearbox, so before this rule the created cars carried
 * `transmission` NULL and the petrol books' `Toyota Genuine CVT Fluid FE` rows waited with "no CVT version".
 */
import { describe, expect, it } from "vitest";
import type { IdentifyResult } from "../manualsApi";
import { gearboxProofPages } from "../identifyFile";
import { readBookSpecs, specsWithBookPowertrain } from "./bookCar";
import { quickAddPlan } from "./quickAddCar";
import type { RowBook } from "./rowStatus";

const page = (text: string, pdf_page: number) => ({ pdf_page, text });

/** 2019 petrol RAV4, PDF p.384 / printed p.382: the 型式 table (no gearbox column). */
const MXAA_SPEC = page(
  "382 8-1. 仕様一覧 ブレーキ ■ブレーキフルード 指定銘柄 トヨタ純正ブレーキフルード 2500H-A ■ブレーキペダル 項目 基準値 [mm] 遊び 1 ～ 6 踏み込んだときの床板とのすき間 142 ウォッシャータンク 容量 [L]（参考値） 寒冷地仕様車を除く 2.5 寒冷地仕様車 4.8 車両仕様 名称 型式 エンジン 駆動方式 MXAA52 FF（前輪駆動） M20A-FKS RAV4 （2.0L ガソリン） MXAA54 4WD（4 輪駆動）",
  384,
);
/** 2019 petrol RAV4, PDF p.381 / printed p.379: the maintenance-data table. */
const CVT_FLUID_PAGE = page(
  "379 8-1. 仕様一覧 ラジエーター 指定銘柄 容量 [L]（参考値） トヨタ純正スーパーロングライフクーラント 凍結保証温度 6.9 トランスミッション 指定銘柄 容量 [L]（参考値） トヨタ純正 CVT フルード FE 8.6 交換が必要な際はトヨタ販売店にご相談ください。",
  381,
);
/** 2020 plug-in RAV4, PDF p.474 / printed p.472: the maintenance-data table. */
const AUTO_FLUID_PAGE = page(
  "472 9-1. 仕様一覧 トランスミッション 指定銘柄 容量 [L]（参考値） トヨタ純正オートフルード WS 4.4 交換が必要な際はトヨタ販売店にご相談ください。 リヤディファレンシャル（リヤ電動モーター）",
  474,
);
/** 2026 plug-in RAV4, PDF p.622 / printed p.620: the traction battery and the e-Transaxle fluid. */
const E_TRANSAXLE_PAGE = page(
  "620 9-1. 仕様一覧 駆動用電池 指定銘柄 容量 [L]（参考値） トヨタ純正駆動用バッテリークーラント 凍結保証温度 2.8 トランスミッション 指定銘柄 容量 [L]（参考値） トヨタ純正 e- トランスアクスルフルード TE 3.45 交換が必要な際はトヨタ販売店にご相談ください。",
  622,
);
/** 2026 hybrid RAV4, PDF p.526 / printed p.524. */
const HEV_E_TRANSAXLE_PAGE = page(
  "524 8-1. 仕様一覧 ラジエーター 容量 [L]（参考値） エンジン パワーコントロールユニット 6.0 1.7 トランスミッション 指定銘柄 容量 [L]（参考値） トヨタ純正 e- トランスアクスルフルード TE 3.67 交換が必要な際はトヨタ販売店にご相談ください。",
  526,
);
/** 2026 plug-in RAV4, PDF p.624 / printed p.622: the 型式 table. */
const AXAP64_SPEC = page(
  "622 9-1. 仕様一覧 車両仕様 電動機型式 名称 型式 エンジン 駆動方式 フロント リヤ A25A-FXS RAV4 AXAP64 2VM 4NM 4WD（4 輪駆動） （2.5L ガソリン）",
  624,
);
/** A caution page that talks about the fluid but prints no table: never the gearbox proof. */
const CVT_CAUTION_PAGE = page(
  "380 8-1. 仕様一覧 注意 ■CVT フルードについて 上記で指定のトヨタ純正フルード以外をご使用の場合、変速不良、振動などの不具合 発生や破損に至るおそれがあります。",
  382,
);

const phev = { book_powertrain: { kind: "phev", evidence: "プラグインハイブリッド", pdf_page: 1 } } as unknown as IdentifyResult;
const hev = { book_powertrain: { kind: "hev", evidence: "ハイブリッド", pdf_page: 1 } } as unknown as IdentifyResult;

describe("BU-ENG-64: the book's own fluid table names the gearbox", () => {
  it("2019 petrol RAV4 (p.381): both printed cars take CVT", () => {
    const specs = readBookSpecs([MXAA_SPEC, CVT_FLUID_PAGE]);
    expect(specs?.gearboxes).toEqual([{ kind: "cvt", word: "CVT", pdf_page: 381 }]);
    expect(specs?.variants.map((variant) => [variant.chassis_code, variant.transmission])).toEqual([
      ["MXAA52", "CVT"],
      ["MXAA54", "CVT"],
    ]);
  });

  it("the car the one click creates carries the gearbox (the payload itself)", () => {
    const book = { make: "Toyota", model: "RAV4", market: "JP", year_from: 2019, month_from: 4, year_to: null } as unknown as RowBook;
    const plan = quickAddPlan({ book, result: null, specs: readBookSpecs([MXAA_SPEC, CVT_FLUID_PAGE]), catalog: [] });
    expect(plan.ok).toBe(true);
    expect(plan.cars.map((car) => [car.payload.chassis_code, car.payload.transmission])).toEqual([
      ["MXAA52", "CVT"],
      ["MXAA54", "CVT"],
    ]);
  });

  it("a 型式 table alone still proves no gearbox (nothing is guessed)", () => {
    const specs = readBookSpecs([MXAA_SPEC]);
    expect(specs?.gearboxes).toEqual([]);
    expect(specs?.variants.map((variant) => variant.transmission)).toEqual([null, null]);
  });

  it("2020 plug-in RAV4 (p.474, オートフルード): the electric-drive car takes the catalogue's eCVT", () => {
    const specs = specsWithBookPowertrain(readBookSpecs([RAV4_PHV_SPEC, AUTO_FLUID_PAGE]), phev);
    expect(specs?.gearboxes).toEqual([{ kind: "automatic", word: "Automatic", pdf_page: 474 }]);
    expect(specs?.variants.map((variant) => [variant.chassis_code, variant.powertrain, variant.transmission])).toEqual([
      ["AXAP54", "phev", "eCVT"],
    ]);
  });

  it("2026 plug-in RAV4 (p.622, e-トランスアクスル): AXAP64 takes eCVT", () => {
    const specs = specsWithBookPowertrain(readBookSpecs([AXAP64_SPEC, E_TRANSAXLE_PAGE]), phev);
    expect(specs?.gearboxes).toEqual([{ kind: "hybrid", word: "eCVT", pdf_page: 622 }]);
    expect(specs?.variants.map((variant) => [variant.chassis_code, variant.transmission])).toEqual([["AXAP64", "eCVT"]]);
  });

  it("2026 hybrid RAV4 (p.526) also takes eCVT", () => {
    const specs = specsWithBookPowertrain(readBookSpecs([AXAP64_SPEC, HEV_E_TRANSAXLE_PAGE]), hev);
    expect(specs?.gearboxes?.[0]?.word).toBe("eCVT");
    expect(specs?.variants[0]?.transmission).toBe("eCVT");
  });

  it("a petrol car never takes the hybrid transaxle's eCVT, and a book printing both says which car is which", () => {
    const mixed = page(
      "606 8-1. 仕様一覧 トランスミッション 指定銘柄 容量 [L]（参考値） トヨタ純正 CVT フルード FE 6.0 ハイブリッドトランスミッション 指定銘柄 容量 [L]（参考値） トヨタ純正オートフルード WS 3.78",
      610,
    );
    const spec = page(
      "608 車両仕様 型式 エンジン 駆動方式 A201A WA-VE（ガソリン） FF（前輪駆動） A202A WA-VEX（ガソリン） FF（前輪駆動）",
      612,
    );
    const specs = readBookSpecs([spec, mixed]);
    expect(specs?.gearboxes?.map((g) => [g.kind, g.word])).toEqual([["cvt", "CVT"], ["hybrid", "eCVT"], ["automatic", "Automatic"]]);
  });

  it("the gearbox page is the one the upload reads, and a caution page is not", () => {
    expect(gearboxProofPages([MXAA_SPEC, CVT_CAUTION_PAGE, CVT_FLUID_PAGE]).map((p) => p.pdf_page)).toEqual([381]);
  });
});

/** 2020 plug-in RAV4, PDF p.476 / printed p.474: the 型式 table (the real one the batch read). */
const RAV4_PHV_SPEC = page(
  "474 9-1. 仕様一覧 車両仕様 名称 型式 エンジン 電動機型式 駆動方式 フロント リヤ RAV4 PHV AXAP54 A25A-FXS （2.5L ガソリン） 5NM 4NM 4WD（4 輪駆動）",
  476,
);
