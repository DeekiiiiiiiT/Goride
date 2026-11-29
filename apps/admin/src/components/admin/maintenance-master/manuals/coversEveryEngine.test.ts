/**
 * A book that says it is written for petrol and hybrid cars alike (BU-ENG-05).
 *
 * The case: the owner's "Toyota C-HR 2020 owner's manual" (c-hr_mm_202007.pdf, 244 pages) is Toyota's multimedia book
 * — radio, TV, Bluetooth, T-Connect — not the car's own manual. It prints no 型式 (model code) row and no engine code
 * anywhere; the only thing it says about engines is Toyota's note that hybrid words come after petrol words. Roam
 * matched four C-HR families (MAXH10 · NGX10 · ZGX10 · ZYX11), was offered four engines, had no code and no engine
 * words, and asked the owner "The book does not say which engine. Choose one."
 *
 * The page text below is the real text the browser reads from those PDFs (pdf.js, apps/admin/public/pdfjs-cmaps),
 * trimmed. The other seven books print 型式 and their engine code, so they never reach this rule.
 */
import { describe, expect, it } from "vitest";
import { coversEveryEngine } from "./identifyFile";
import { pickBookEngine, type IdentifyResult } from "./manualsApi";
import { applyIdentify, engineAsks, newRow } from "./batch/rowStatus";

/** c-hr_mm_202007.pdf — the multimedia book. Real pages, trimmed. */
const MM_PAGES = [
  {
    pdf_page: 3,
    text: "1 6 5 4 3 2 クイックガイド ･ 基本操作 本機の操作 ･ 各機能を使用する前に知っておきたいこと ･ Bluetooth や Wi-Fi ® を本機で使用するには オーディオ＆ ビジュアル ･ ラジオを聴くには ･ 音楽や映像を楽しむには 周辺監視 ･ 車両周囲の状況を確認するには ハンズフリー ･ 携帯電話をハンズフリーで使用するには T-Connect ･ T-Connect を利用するには さくいん ･ 五十音で検索 ･ アルファベットで検索",
  },
  {
    pdf_page: 6,
    text: "4 ● 本書は、車両本体の取扱書およ び、「ナビゲーション取扱書 ※ 」 とあわせてお読みください。 ● トヨタ販売店で取り付けられた 装備（販売店装着オプション） の取り扱いについては、その商 品に付属の取扱説明書をお読み ください。 ● 本書の内容は、仕様変更やソフ トウェアの更新などによりお車 と一致しない場合があります。 あらかじめご了承ください。 ※ エントリーナビキット装着車／ T- Connect ナビキット装着車 ナビゲーションは、あくまで走行 の参考として地図と音声で案内す るものですが、精度により、まれ に不適切な案内をすることがあり ます。",
  },
  {
    pdf_page: 8,
    text: "6 ハイブリッド車特有の語句はガソ リン車特有の語句の後ろに書かれ ています。 例：エンジンスイッチ ※1 ＜パ ワースイッチ＞ ※2 を ON にしま す。 ※1 ガソリン車 ※2 ハイブリッド車 本書の見方 本書で使用している記号につい て説明します。 本文の記号について 記号 意味 警告： お守りいただかないと、 お客様自身と周囲の人々 が死亡、または重大な傷 害につながるおそれがあ ることを説明していま す。 ガソリン車／ハイブリッド車の 表現の違いについて",
  },
  {
    pdf_page: 83,
    text: "● 本機は、B-CAS カードを使用せずに地 上デジタル放送を視聴できる新 RMP 方式 ※ を採用しており、B-CAS カー ドを付属していません。 ※ 新 RMP 方式とは、地上デジタル放送 のコンテンツ権利保護専用方式です。",
  },
  {
    pdf_page: 126,
    text: "Oracle Java ME エンドユーザー 使用許諾契約書（END USER LICENSE AGREEMENT） BEFORE USING THIS IN-CAR BLU-RAY PRODUCT, PLEASE READ ALL OF THE FOLLOWING TERMS AND CONDITIONS OF THIS END USER LICESE AGREEMENT (“Agreement”).",
  },
];

/** c-hr_hybrid_202008.pdf p. 492 — a hybrid car's own manual: 型式 ZYX11, 2ZR-FXE. Real text, trimmed. */
const HYBRID_SPEC = [
  {
    pdf_page: 492,
    text: "490 8-1. 仕様一覧 ※ 表に記載のないランプは LED を採用しています。 タイヤ・ホイール ★ ：グレード、オプションなどにより、装備の有無があります。 タイヤサイズ ホイール サイズ タイヤが冷えて いるときの空気圧 kPa（kg/cm 2 ） 前輪 後輪 標準タイヤ 215/60R17 96H 17×6 1/2J 230（2.3） 225/50R18 95V 18×7J 225/45R19 92W 19×7 1/2J 応急用タイヤ ★ T145/90D16 106M 16×4T 420（4.2） 車両仕様 型式 エンジン 電動機型式 駆動方式 ZYX11 2ZR-FXE （1.8 L ガソリン） 1NM FF（前輪駆動）",
  },
];

/** c-hr_202008.pdf p. 467 — a petrol car's own manual: 型式 NGX10 · NGX50, 8NR-FTS. Real text, trimmed. */
const PETROL_SPEC = [
  {
    pdf_page: 467,
    text: "465 8-1. 仕様一覧 8 車両情報 タイヤ・ホイール タイヤサイズ 標準タイヤ 215/60R17 96H 17×6 1/2J 230（2.3） 応急用タイヤ ★ T145/90D16 106M 16×4T 420（4.2） 車両仕様 型式 エンジン 駆動方式 NGX10 8NR-FTS （1.2 L ガソリン） FF（前輪駆動） NGX50 4WD（4 輪駆動）",
  },
];

/** The four C-HR engines and families the identify answer offered for this book (live catalogue, 29 Nov). */
const chrEngines = [
  { code: "M20A-FXS", type: "Hybrid (2.0L)", cars: 1, litres: 2, fuel: "Hybrid(petrol)", models: ["MAXH10"] },
  { code: "8NR-FTS", type: "Turbo", cars: 3, litres: 1.2, fuel: "Petrol", models: ["NGX10", "NGX50"] },
  { code: "3ZR-FAE", type: "Petrol", cars: 1, litres: 2, fuel: "Petrol", models: ["ZGX10"] },
  { code: "2ZR-FXE", type: "Hybrid", cars: 3, litres: 1.8, fuel: "Hybrid(petrol)", models: ["ZYX10", "ZYX11", "ZYX20"] },
];

const chrFamilies: IdentifyResult["families"] = [
  { platform_id: "maxh10", name: "MAXH10 — Toyota C-HR", label: "MAXH10", make: "Toyota", model: "C-HR", years: [{ from: 2019, to: 2023 }] },
  { platform_id: "ngx10", name: "NGX10 — Toyota C-HR", label: "NGX10", make: "Toyota", model: "C-HR", years: [{ from: 2016, to: 2023 }] },
  { platform_id: "zgx10", name: "ZGX10 — Toyota C-HR", label: "ZGX10", make: "Toyota", model: "C-HR", years: [{ from: 2016, to: 2022 }] },
  { platform_id: "zyx11", name: "ZYX11 — Toyota C-HR", label: "ZYX11", make: "Toyota", model: "C-HR", years: [{ from: 2019, to: 2023 }] },
];

/** The read answer the screen got on 29 Nov: Toyota C-HR, Japan, October 2019 on, four families, no engine. */
const multimediaAnswer = (over: Partial<IdentifyResult> = {}): IdentifyResult => ({
  make: "Toyota",
  model: "C-HR",
  title: "Toyota C-HR 2020 owner's manual",
  doc_type: "owners_manual",
  market: "JP",
  country: "Japan",
  printed_date: null,
  page_offset: 0,
  page_count: 244,
  pages: [
    { pdf_page: 1, printed_page: null, reason: "cover" },
    { pdf_page: 6, printed_page: 4, reason: "how to read this book" },
  ],
  model_codes: [],
  engine_codes: [],
  engine: null,
  engines: chrEngines,
  match_problem: null,
  families: chrFamilies,
  year_from: 2019,
  year_to: 2023,
  month_from: 10,
  month_to: 9,
  first_edition_date: "2019-10-01",
  years_from_printed_date: false,
  fields: {},
  unsure: [],
  message: "Roam read this as MAXH10 and NGX10 and ZGX10 and ZYX11.",
  ...over,
});

const row = () => newRow({ name: "c-hr_mm_202007.pdf", size: 5_400_000, type: "application/pdf" });

describe("a book that covers every engine it names (BU-ENG-05)", () => {
  it("the multimedia book: no 型式, no engine code, and it says petrol and hybrid alike — every engine", () => {
    expect(coversEveryEngine(MM_PAGES)).toBe(true);
  });

  it("hyphenated words are not engine codes: B-CAS, IN-CAR, BLU-RAY do not make the book engine-specific", () => {
    const junk = MM_PAGES.filter((page) => [83, 126].includes(page.pdf_page));
    expect(junk.map((page) => page.text).join(" ")).toContain("IN-CAR");
    expect(coversEveryEngine(junk)).toBe(false); // no both-fuel note in these two pages, so nothing says "every"
    expect(coversEveryEngine([...junk, MM_PAGES[2]])).toBe(true); // with page 8's note it is still "every"
  });

  it("a hybrid car's own manual prints 型式 and 2ZR-FXE, so it is never 'every engine'", () => {
    expect(coversEveryEngine(HYBRID_SPEC)).toBe(false);
  });

  it("a petrol car's own manual prints 型式 and 8NR-FTS, so it is never 'every engine'", () => {
    expect(coversEveryEngine(PETROL_SPEC)).toBe(false);
  });

  it("pickBookEngine answers every engine ([]) instead of asking", () => {
    expect(pickBookEngine(multimediaAnswer({ engine_covers_every: true }))).toEqual([]);
  });

  it("the row is Ready, not 'Needs you': the owner is not asked", () => {
    const one = row();
    applyIdentify(one, multimediaAnswer({ engine_covers_every: true }));
    expect(one.engineChoice).toEqual([]);
    expect(engineAsks(one)).toBe(false);
    expect(one.status).toBe("ready");
    expect(one.reason).toBe("");
  });

  it("without the book's words (a scan, or a one-engine book) the question stays a question", () => {
    const one = row();
    applyIdentify(one, multimediaAnswer());
    expect(one.engineChoice).toBeNull();
    expect(engineAsks(one)).toBe(true);
    expect(one.status).toBe("needs_you");
    expect(one.reason).toBe("The book does not say which engine. Choose one.");
  });

  it("a car's own manual is unchanged: its printed codes settle the engine before this rule", () => {
    const hybrid = row();
    applyIdentify(hybrid, multimediaAnswer({ engine: null, engine_codes: ["2ZR-FXE"], model_codes: ["ZYX11"] }));
    expect(hybrid.engineChoice).toEqual(["2ZR-FXE"]);
    expect(engineAsks(hybrid)).toBe(false);
  });
});
