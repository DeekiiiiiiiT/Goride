/**
 * Toyota's own maintenance list for the C-HR, June 2020 (maintenancelist_2006_c-hr_passenger.pdf, 6 pages).
 *
 * The owner's upload, 31 Dec 2026: Roam called it a fuel-cell car, so it matched none of the C-HRs ("Cars this book can
 * fill: none"), and asked which one engine it is for. The list prints 「電気自動車」「燃料電池自動車」は点検不要 ("not needed
 * on an electric car or a fuel-cell car") beside most checks: words about cars that are NOT meant. And it is written for
 * the petrol turbo and the hybrid: "8NR原動機搭載車", "過給器付 / 上記以外", and an inverter's own coolant.
 *
 * The text is the real text the browser reads from the PDF (pdf.js), trimmed.
 */
import { describe, expect, it } from "vitest";
import { bookPowertrainClue, bookPowertrainOf, coversEveryEngine, readBookFacts } from "./bookFacts";
import { everyEngineAnswer } from "./identifyFile";
import { pickBookEngine, type IdentifyResult } from "./manualsApi";
import { applyIdentify, engineAsks, newRow } from "./batch/rowStatus";

const HEAD = "C-HR （自家用乗用車） 2020年6月1日 点検整備方式";
const NOTES = {
  pdf_page: 1,
  text: `${HEAD} 新車時無料点検 クラッチ 液量 ◯ 「電気自動車」 「燃料電池自動 車」 は点検不要 トランスミッ ショ ン及び トランスファ 油漏れ ◯ 「レベルゲージが無い方式の 自動変速機」 は、 油漏れ点検 にて油量点検を代用 電気自動車、 燃料電池自動車 の トランスアクスルを含む`,
};
const NOTES_CUT = {
  pdf_page: 3,
  text: `${HEAD} 点火プラグの状態 ◆ ◆ 「ﾃﾞｨｰｾﾞﾙ車」 「電気自動車」 「燃料電池自動車」 は点検 不要 点火時期 ● ● 「電気自動車」 「燃料電池自 動車」 は点検不要 ﾌﾞﾛｰﾊﾞｲ･ｶﾞｽ還元装置 ● 「燃料電池自動車」 は点検不要`,
};
const MAKER_ITEMS = {
  pdf_page: 5,
  text: "点検整備方式 -5 C-HR （自家用乗用車） 2020年6月1日 点検整備方式 （点検整備時期） メーカー指定項目 制動装置 ﾊﾞｷｭｰﾑﾎﾟﾝﾌﾟ 機能 20万 ｋ mごと点検 8NR原動機搭載車 原動機 過給装置 油漏れ及び油量 ○ 初回は３年目に点検 制御装置 インバータ 水量 ○ ○ 初回は３年目に点検 点火プラグ交換 （イリジウムプラグ） *1 100 *2 200 *1 過給器付 *2 上記以外 冷却水交換(Ｌ Ｌ Ｃ注入車） 4 〔7〕 ＊ 4 〔15〕 ＊はｲﾝﾊﾞｰﾀ",
};
const LIST = [NOTES, NOTES_CUT, MAKER_ITEMS];

/** The Tank/Roomy list of the same month prints none of these notes. */
const TANK = [{
  pdf_page: 1,
  text: "タンク・ルーミー （自家用乗用車） 2020年6月1日 点検整備方式 バッテリ 液量 ● 密封式及び動力用主電池は 点検不要",
}];

const answer = (over: Partial<IdentifyResult>) =>
  ({
    make: "Toyota", model: "C-HR", doc_type: "schedule", market: "JP", model_codes: [], engine_codes: [], engine: null,
    pages: [{ pdf_page: 5, printed_page: 5, reason: "schedule" }], families: [], fields: {},
    engines: [{ code: "8NR-FTS", type: "Turbo", cars: 4 }, { code: "2ZR-FXE", type: "Hybrid", cars: 4 }],
    ...over,
  }) as unknown as IdentifyResult;

describe("a maintenance list's notes about cars it leaves out", () => {
  it("proves no kind of car: not a fuel-cell car, and not an electric car either", () => {
    expect(bookPowertrainOf(LIST)).toBeNull();
    expect(bookPowertrainClue(LIST)).toBeNull();
    expect(readBookFacts(LIST).powertrain.value).toBeNull();
  });

  it.each([
    ["both words, quoted", "「電気自動車」「燃料電池自動車」は点検不要"],
    ["the fuel-cell word alone", "● 「燃料電池自動車」 は点検不要"],
    ["the electric word alone", "● 「電気自動車」 は点検不要"],
    ["cut in the middle by a line end", "「電気自動車」 「燃料電池自 動車」 は点検不要"],
    ["no quotes", "電気自動車、 燃料電池自動車 の トランスアクスルを含む"],
    ["half-width quotes", "｢電気自動車｣ ｢燃料電池自動車｣ は点検不要"],
  ])("%s", (_name, text) => {
    expect(bookPowertrainOf([{ pdf_page: 1, text: `点検整備方式 ${text}` }])).toBeNull();
  });

  it("a real fuel-cell or electric car's book is still proved by its own words", () => {
    expect(bookPowertrainOf([{ pdf_page: 3, text: "目次 FC システム 燃料電池車の特徴" }])?.kind).toBe("fcev");
    expect(bookPowertrainOf([{ pdf_page: 3, text: "目次 電気自動車の特徴 EV システム" }])?.kind).toBe("bev");
    expect(bookPowertrainOf([NOTES, { pdf_page: 4, text: "目次 燃料電池車について FC システム" }])?.kind).toBe("fcev");
  });
});

describe("a maintenance list written for more than one engine", () => {
  it("says so itself: a check for one engine only, or a figure for the turbo and another for the rest", () => {
    expect(coversEveryEngine(LIST)).toBe(true);
    expect(coversEveryEngine([{ pdf_page: 5, text: "点検整備方式 20万km ごと点検 8NR 原動機搭載車" }])).toBe(true);
    expect(coversEveryEngine([{ pdf_page: 5, text: "点検整備方式 *1 100 *2 200 *1 過給器付 *2 上記以外" }])).toBe(true);
  });

  it("is not guessed from a list that never says it, nor from another kind of book", () => {
    expect(coversEveryEngine([NOTES, NOTES_CUT])).toBe(false);
    expect(coversEveryEngine(TANK)).toBe(false);
    expect(coversEveryEngine([{ pdf_page: 5, text: "取扱説明書 8NR原動機搭載車" }])).toBe(false);
    expect(coversEveryEngine([{ pdf_page: 5, text: "点検整備方式 過給装置 油漏れ" }])).toBe(false);
  });

  it("a book that prints its own engine code still answers with that code", () => {
    expect(coversEveryEngine([MAKER_ITEMS, { pdf_page: 6, text: "型式 NGX50 エンジン 8NR-FTS" }])).toBe(false);
  });

  it("the list's own engine word never narrows it, and another book keeps the code on its picture page", () => {
    const list = everyEngineAnswer(answer({ engine_codes: ["8NR"] }), LIST);
    expect(list.engine_codes).toEqual([]);
    expect(pickBookEngine(list)).toEqual([]);
    const other = everyEngineAnswer(answer({ engine_codes: ["2ZR-FXE"] }), [{ text: "ガソリン車特有の語句" }]);
    expect(pickBookEngine(other)).toEqual(["2ZR-FXE"]);
  });

  it("the window asks nothing about the engine", () => {
    const row = newRow({ id: "chr", fileName: "maintenancelist_2006_c-hr_passenger.pdf" } as never);
    applyIdentify(row, answer({ engine_covers_every: true }));
    expect(pickBookEngine(answer({ engine_covers_every: true }))).toEqual([]);
    expect(engineAsks(row)).toBe(false);
    expect(row.reason ?? "").not.toContain("engine");
  });
});
