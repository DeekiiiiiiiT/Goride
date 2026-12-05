/**
 * BU-ENG-74 (74-01) — a book that prints its manual gearbox gives its cars both gearboxes.
 *
 * Every page text below is the real text of the owner's books, read with pdf.js + apps/admin/public/pdfjs-cmaps. Before
 * this rule `gearboxesIn` read only one automatic kind, so every car the batch created was CVT or AT only and the books'
 * manual-gearbox figures waited ("no MANUAL GEARBOX version") until a hand paste set `CVT / MT` (BU-ENG-69).
 */
import { describe, expect, it } from "vitest";
import { bookSpecPages, manualGearboxProofPages } from "../identifyFile";
import type { IdentifyResult } from "../manualsApi";
import { readBookSpecs, specsWithBookPowertrain } from "./bookCar";

const page = (text: string, pdf_page: number) => ({ pdf_page, text });

/** c-hr_201910.pdf PDF p.440: the CVT row prints FF and 4WD figures. */
const CHR_CVT = page(
  "438 8-1. 仕様一覧 ※ 交換が必要な際はトヨタ販売店にご相談ください ラジエーター 指定銘柄 容量［L］ （参考値） エンジン インター クーラー トヨタ純正スーパーロングライフクーラント 凍結保証温度 濃度 30％ － 12 q C 濃度 50％ － 35 q C 6.5 1.9 オートマチックトランスミッション 指定銘柄 容量［L］ （参考値 ※ ） FF 車 4WD 車 トヨタ純正 CVT フルード FE 7.5 7.4 注意 ■ CVT フルードについて 指定銘柄以外のフルードを使用すると、振動・異音の発生や、故障などの原因 になるおそれがあります。",
  440,
);
/** c-hr_201910.pdf PDF p.441: one manual figure (2.4 L), no drive named; transfer and rear diff are 4WD-only. */
const CHR_MT = page(
  "439 8-1. 仕様一覧 8 車両情報 マニュアルトランスミッション オイルタイプ・推奨粘度 容量［L］ （参考値） 次のいずれかをご使用ください。 ･ \" トヨタ純正マニュアルトランスミッション ギヤオイル LV\" ･ API GL-4 SAE 75W の規格に適合する他 のオイル 2.4 注意 ■ マニュアルトランスミッションギヤオイル 使用されるギヤオイルの特性や使用環境により、 アイドリング音、 シフトレバー の操作感や燃費が影響を受けることがあります。最適な性能を実現するため、 \" トヨタ純正マニュアルトランスミッションギヤオイル LV\" のご使用をおすす めします。 トランスファー（4WD 車） オイルタイプ・推奨粘度 容量［L］ （参考値） トヨタ純正ディファレンシャルギヤオイル LT (API GL-5, SAE 75W-85) 0.45 リヤディファレンシャル（4WD 車） オイルタイプ・推奨粘度 容量［L］ （参考値） トヨタ純正ディファレンシャルギヤオイル LT (API GL-5, SAE 75W-85) 0.5",
  441,
);
/** c-hr_201910.pdf PDF p.443: the 型式 table. */
const CHR_SPEC = page(
  "441 8-1. 仕様一覧 8 車両情報 ※ 表に記載のないランプは LED を採用しています。 電球 W（ワット）数 車外 フロント方向指示灯／非常点滅灯 ( バルブタイプ ) 21 車両仕様 型式 エンジン 駆動方式 NGX10 8NR-FTS （1.2 L ガソリン） FF（前輪駆動） NGX50 4WD（4 輪駆動）",
  443,
);
/** c-hr_201910.pdf PDF p.157: the iMT switch — a manual car's switch, never the fluid table. */
const CHR_IMT = page(
  "155 4-2. 運転のしかた 4 運転 iMT は、クラッチペダルとシフトレバーの操作を検知し、シフト操作時 のエンジン回転数を適切に制御することで、スムーズは変速を支援しま す。（インテリジェントマニュアルトランスミッション）",
  157,
);
/** townacevan_201006.pdf PDF p.218: automatic T-IV, and the manual + transfer row with FR 1.1 L / 4WD 2.4 L. */
const TA_FLUIDS = page(
  "216 6-1. 仕様一覧 ラジエーター 銘柄 容量［L］ （参考値） トヨタ純正 スーパーロングライフクーラント 凍結保証温度 濃度50％ －35℃ リヤヒーター あり M/T 7.6 A/T 7.45 リヤヒーター なし M/T 6.7 A/T 6.55 オートマチックトランスミッション* 銘柄 容量［L］ （参考値） トヨタ純正 オートフルードタイプ T-Ⅳ 4.8 交換が必要な際はトヨタ販売店にご相談ください。 トランスファー（オートマチック車の4WD車） 銘柄 容量［L］ （参考値） トヨタ純正 ＭＧギヤオイルスペシャルⅡ （API GL-3 SAE 75W-90） 1.6 マニュアルトランスミッション＆トランスファー* 銘柄 駆動方式 容量［L］ （参考値） トヨタ純正 ＭＧギヤオイルスペシャルⅡ （API GL-3 SAE 75W-90） FR （後輪駆動） 1.1 4WD （4輪駆動） 2.4 * ：車両型式などで異なる装備やオプション装備",
  218,
);
/** townacevan_201006.pdf PDF p.222: the 型式 table. */
const TA_SPEC = page(
  "220 6-1. 仕様一覧 電球（バルブ） 電球 W （ワット）数 車外 ヘッドライト（バルブタイプ：H4） 60/55 車幅灯 5 車両仕様 車両型式 エンジン 車両形状 駆動方式 S402M 3SZ-VE バン FR （後輪駆動） S412M 4WD （4輪駆動） S402U トラック FR （後輪駆動） S412U 4WD （4輪駆動） * ：車両型式などで異なる装備やオプション装備",
  222,
);

const gearboxes = (pages: Array<{ pdf_page: number; text: string }>) =>
  Object.fromEntries((readBookSpecs(pages)?.variants ?? []).map((v) => [v.chassis_code, v.transmission]));

describe("BU-ENG-74 74-01: the book's manual gearbox", () => {
  it("Town Ace 2010: the manual row names FR and 4WD, so every printed van and truck is AT / MT", () => {
    const specs = readBookSpecs([TA_SPEC, TA_FLUIDS]);
    expect(specs?.gearboxes?.map((g) => [g.kind, g.word, g.pdf_page])).toEqual([
      ["automatic", "Automatic", 218],
      ["manual", "MT", 218],
    ]);
    expect(gearboxes([TA_SPEC, TA_FLUIDS])).toEqual({
      S402M: "AT / MT",
      S412M: "AT / MT",
      S402U: "AT / MT",
      S412U: "AT / MT",
    });
  });

  it("C-HR 2019: one engine, FF and 4WD, and the manual row names no drive — no car is guessed to be the manual one", () => {
    expect(gearboxes([CHR_SPEC, CHR_CVT, CHR_MT])).toEqual({ NGX10: "CVT", NGX50: "CVT" });
  });

  it("a book with one drive and one engine: the manual row is that car's (C-HR table cut to its FF row)", () => {
    const ffOnly = page(CHR_SPEC.text.replace(" NGX50 4WD（4 輪駆動）", ""), 443);
    expect(gearboxes([ffOnly, CHR_CVT, CHR_MT])).toEqual({ NGX10: "CVT / MT" });
  });

  it("the iMT switch page is not the fluid table", () => {
    expect(manualGearboxProofPages([CHR_IMT])).toEqual([]);
    expect(gearboxes([CHR_SPEC, CHR_CVT, CHR_IMT])).toEqual({ NGX10: "CVT", NGX50: "CVT" });
  });

  it("the book's own page list hands the manual page over too (C-HR: CVT p.440, manual p.441)", () => {
    const chosen = bookSpecPages([CHR_IMT, CHR_CVT, CHR_MT, CHR_SPEC]).map((p) => p.pdf_page);
    expect(chosen).toEqual(expect.arrayContaining([440, 441, 443]));
    expect(chosen).not.toContain(157);
  });

  it("a hybrid car never takes a manual gearbox", () => {
    const hybridSpec = page(
      "車両仕様 型式 エンジン 電動機型式 駆動方式 AXVH70 A25A-FXS （2.5 L ガソリン） 3NM FF（前輪駆動）",
      480,
    );
    const hybridFluids = page(
      "仕様一覧 ハイブリッドトランスミッション 指定銘柄 容量［L］ トヨタ純正オートフルード WS 3.8 マニュアルトランスミッション ギヤオイル LV 2.4",
      478,
    );
    const hev = { book_powertrain: { kind: "hev", evidence: "ハイブリッド", pdf_page: 1 } } as unknown as IdentifyResult;
    const specs = specsWithBookPowertrain(readBookSpecs([hybridSpec, hybridFluids]), hev);
    expect(specs?.variants.map((v) => [v.chassis_code, v.powertrain, v.transmission])).toEqual([["AXVH70", "hev", "eCVT"]]);
  });
});
