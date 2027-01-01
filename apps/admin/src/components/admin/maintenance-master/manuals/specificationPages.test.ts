import { describe, expect, it } from "vitest";
import { nameAndSizeSpecBlock, specificationPages, uploadPowertrain } from "./identifyFile";
import { valueTablePages } from "./bookFacts";

// Text as pdf.js reads it (with the CJK cmaps) from the owner's Japanese C-HR books, 29 Nov (BU-ENG-02).
const petrolOil = {
  pdf_page: 462,
  text: "460 8-1. 仕様一覧 メンテナンスデータ（指定燃料・オイル量など） 燃料 指定燃料 容量［L］ 50 エンジンオイル 指定銘柄 推奨： トヨタ純正モーターオイル SN PLUS 0W-20 API SN PLUS/RC, ILSAC GF-5, SAE 0W-20 8NR-FTS 3.7 4.0",
};
const petrolTable = {
  pdf_page: 467,
  text: "465 8-1. 仕様一覧 8 車両情報 タイヤ・ホイール 標準タイヤ 215/60R17 96H 17×6 1/2J 230（2.3） 応急用タイヤ T145/90D16 106M 電球（バルブ） 車両仕様 型式 エンジン 駆動方式 NGX10 8NR-FTS （1.2 L ガソリン） FF（前輪駆動） NGX50 4WD（4 輪駆動）",
};
const hybridTable = {
  pdf_page: 492,
  text: "490 8-1. 仕様一覧 タイヤ・ホイール 標準タイヤ 215/60R17 96H 電球（バルブ） 車両仕様 型式 エンジン 電動機型式 駆動方式 ZYX11 2ZR-FXE （1.8 L ガソリン） 1NM FF（前輪駆動）",
};
const feature = { pdf_page: 134, text: "132 2-1. 運転にあたって ターボ車の運転について エンジンを止める前に アイドリングしてください" };
const tyres = { pdf_page: 300, text: "298 タイヤの空気圧 225/50R18 95V 18×7J 230（2.3）" };

describe("specificationPages: the page that prints the book's model code and engine", () => {
  it("picks the 車両仕様 型式 / エンジン page (petrol C-HR, p. 467); an oil page with only a code is not enough", () => {
    expect(specificationPages([feature, petrolOil, tyres, petrolTable]).map((p) => p.pdf_page)).toEqual([467]);
  });

  it("finds the hybrid book's table (ZYX11 2ZR-FXE, p. 492)", () => {
    expect(specificationPages([feature, tyres, hybridTable]).map((p) => p.pdf_page)).toEqual([492]);
  });

  it("keeps the whole page text, not a 100-character head", () => {
    const [page] = specificationPages([hybridTable]);
    expect(page.text).toContain("ZYX11 2ZR-FXE");
  });

  it("an English book: Specifications · Model code · Engine", () => {
    const en = { pdf_page: 610, text: "Vehicle specifications Model code Engine NHP10 1NZ-FXE Drive FWD" };
    expect(specificationPages([{ pdf_page: 12, text: "Introduction Reading this manual" }, en]).map((p) => p.pdf_page)).toEqual([610]);
  });

  it("no specifications page: nothing is added", () => {
    expect(specificationPages([feature, tyres])).toEqual([]);
  });

  it("oil grades and tyre sizes are not engine codes", () => {
    expect(specificationPages([{ pdf_page: 5, text: "SAE 0W-20 SN PLUS 215/60R17 T145/90D16" }])).toEqual([]);
  });
});

describe("R8-05e: a Honda specifications page names the car and its engine size", () => {
  // Facts of the 250-page Fit book (30TF26102) PDF p.241: no 型式 table, no engine code, フィット printed only here.
  const honda = "資料 240 仕様 ■ 仕様 ■ 調節 ■ 確認 ■ 燃料 名称 フィット 排気量 1,339 cm 3 車体形状 4 ドアステーションワゴン 乗車定員 5 名";
  it("is picked, so the reader sees the car's name", () => {
    const pages = [
      { pdf_page: 1, text: "クイックガイド ビジュアル目次 ECON スイッチ (P109)" },
      { pdf_page: 240, text: "239 資料 この章には、仕様に関する情報が記載されています。 仕様 ........ 240" },
      { pdf_page: 241, text: honda },
    ];
    expect(specificationPages(pages).map((p) => p.pdf_page)).toEqual([241]);
  });
  it("needs both the name and the size: a page that only mentions a switch name is not one", () => {
    expect(nameAndSizeSpecBlock("スイッチの名称を表しています。")).toBe(false);
    expect(nameAndSizeSpecBlock("排気量 1,339 cm3")).toBe(false);
    expect(nameAndSizeSpecBlock(honda)).toBe(true);
  });
});

describe("R8-05h: the powertrain saved on the book at upload", () => {
  it("a quiet (Honda) book saves the clue it was matched by", () => {
    expect(uploadPowertrain({ book_powertrain: null, powertrain_clue: "ice", model_codes: [], engine_codes: [] })).toBe("ice");
    expect(uploadPowertrain({ powertrain_clue: "hev" })).toBe("hev");
  });
  it("the book's own proof wins, and a book that prints codes never saves a clue", () => {
    expect(uploadPowertrain({ book_powertrain: { kind: "phev" }, powertrain_clue: "hev" })).toBe("phev");
    expect(uploadPowertrain({ powertrain_clue: "hev", model_codes: ["MXPA10"] })).toBeNull();
    expect(uploadPowertrain({ powertrain_clue: "ice", engine_codes: ["8NR-FTS"] })).toBeNull();
    expect(uploadPowertrain({})).toBeNull();
  });
});

describe("valueTablePages: a page that prints a table of values is always read (1 Jan 2027)", () => {
  const picked = (...texts: string[]) => valueTablePages(texts.map((text, i) => ({ pdf_page: i + 1, text }))).map((p) => p.pdf_page);
  it("the RAV4's tyre table, which the reader left out between two pages it picked", () => {
    expect(picked("397 8 8-1. 仕様一覧 車両情報 サイズ・空気圧 タイヤサイズ ホイールサイズ タイヤが冷えているときの空気圧 kPa（kg/cm 2 ） 前輪 後輪 235/55R19 101V 19×7 1/2J 230（2.3）")).toEqual([1]);
  });
  it("bulbs, brake fluid and washer amounts in the same chapter", () => {
    expect(picked(
      "434 8-1. 仕様一覧 電球（バルブ） 電球 W（ワット）数 車外 ヘッドランプ（バルブタイプ：H4） 60 / 55",
      "483 8 8-1. 仕様一覧 ブレーキフルード 指定銘柄 トヨタ純正ブレーキフルード 2500H-A",
      "345 8 8-1. 仕様一覧 ウォッシャータンク 容量 [L]（参考値） 2.3",
    )).toEqual([1, 2, 3]);
  });
  it("an older book: letters printed apart, and no chapter heading on the table's second page", () => {
    expect(picked("348 ブレーキフルード 5.3 2.6 3.8 指 定 銘 柄 容量 [L] (参考値) 項 目 冷却水 ガソリンエンジン用")).toEqual([1]);
  });
  it("pages that only mention a size, repeat the values or list page numbers are left alone", () => {
    expect(picked(
      "394 7-2. 緊急時の対処法 応急用タイヤに交換する 165/80R17 空気圧 420 kPa",
      "262 7-2. 簡単な点検・部品交換 タイヤ空気圧の数値 タイヤサイズ 空気圧 kPa 前輪 後輪 185/60R15",
      "436 ガソリンスタンドでの情報 燃料の容量（参考値） 42L エンジンオイル容量 3.4L 指定銘柄 容量[L]",
      "410 五十音順さくいん 仕様 タイヤサイズ 容量 [L] 3.4",
      "375 8-1. 仕様一覧 メンテナンスデータ（指定燃料、オイル量など）......................376",
      "387 8-1. 仕様一覧 エンジンオイル推奨粘度 下記図に基づき、外気温に適した粘度のもの",
    )).toEqual([]);
  });
});
