import { assertEquals } from "jsr:@std/assert@1";
import { PDFDocument, PDFName, PDFString } from "npm:@cantoo/pdf-lib@2.11.1";
import { buildManualPagePrompt } from "./maintenance_manual_prompt.ts";
import { pageHasInterval, readPageText, replacementSentences, withoutFontFiles } from "./maintenance_manual_text.ts";

/** Honda MLA-G001 page 24, as the app's own reader gets it: an upright table heading, then the request in words. */
const HONDA_PAGE_24 = "自 家 用\n1\nか\n月\n6\nか\n月\n日\n常\n点\n検\n12\nか\n月\nご\nと\n24\nか\n月\nご\nと\nブレーキホース交換についてのお願い\n" +
  "ブレーキホースは、保安上重要なゴム部品です。長期間使用するにつ\nれ、疲労や劣化が避けられません。特に内部からの劣化は判定困難な\nため、長期間使用したものは5年から7年を目安に交換してください。";
const SENTENCE = "特に内部からの劣化は判定困難なため、長期間使用したものは5年から7年を目安に交換してください。";

Deno.test("Honda page 24: the brake hose sentence is found whole, without the table's upright headings", () => {
  assertEquals(replacementSentences(HONDA_PAGE_24), [SENTENCE]);
  assertEquals(pageHasInterval(HONDA_PAGE_24), true);
});

Deno.test("a sentence counts only when it says both replace and how long or how far", () => {
  assertEquals(replacementSentences("タイミングベルトは10万kmごとに交換してください。"), ["タイミングベルトは10万kmごとに交換してください。"]);
  assertEquals(replacementSentences("Replace the cabin filter every\n2 years or 30,000 km."), ["Replace the cabin filter every 2 years or 30,000 km."]);
  // Full-width figures, and the other ways a month is written.
  assertEquals(replacementSentences("ワイパーゴムは６ヶ月ごとに取り替えてください。").length, 1);
  assertEquals(replacementSentences("電球を交換してください。"), []);
  assertEquals(replacementSentences("2024年に交換方法を改訂しました。"), []);
  assertEquals(replacementSentences("12か月ごとに点検してください。"), []);
  assertEquals(replacementSentences(""), []);
  assertEquals(replacementSentences(null), []);
});

Deno.test("a page of distances is worth a second read; a page of warning lamps or a printing date is not", () => {
  assertEquals(pageHasInterval("スパークプラグ\n100,000kmごと"), true);
  // A bullet with no full stop is no sentence, but the page still prints an interval.
  assertEquals(pageHasInterval("・ブレーキホース 5年ごとに交換"), true);
  assertEquals(pageHasInterval("警告灯の種類 表示\nABS（アンチロックブレーキシステム）警告灯"), false);
  assertEquals(pageHasInterval("2024年12月 発行"), false);
  assertEquals(pageHasInterval("Contents\nForeword"), false);
});

Deno.test("the reader is handed the sentences, and is told a sentence outside a table counts", () => {
  const args = { pageNo: 24, manualTitle: "Honda", market: "JP" };
  const plain = buildManualPagePrompt(args);
  assertEquals(plain.includes("A sentence or a note outside the tables"), true);
  assertEquals(plain.includes("These sentences are printed"), false);
  assertEquals(buildManualPagePrompt({ ...args, sentences: [SENTENCE] }).includes(`"${SENTENCE}"`), true);
});

/** A page set the way Toyota's manuals are: a Japanese font named by Adobe's character numbers, with no note of which characters they are. */
async function japanesePage(codes: number[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([420, 595]);
  const c = doc.context;
  const info = { Type: "FontDescriptor", FontName: "Made-Up", Flags: 4, FontBBox: [0, 0, 1000, 1000], ItalicAngle: 0, Ascent: 800, Descent: -200, CapHeight: 700, StemV: 80 };
  const child = c.obj({ Type: "Font", Subtype: "CIDFontType0", BaseFont: "Made-Up", FontDescriptor: c.register(c.obj(info)), DW: 1000 });
  child.set(PDFName.of("CIDSystemInfo"), c.obj({ Registry: PDFString.of("Adobe"), Ordering: PDFString.of("Japan1"), Supplement: 6 }));
  const font = c.register(c.obj({ Type: "Font", Subtype: "Type0", BaseFont: "Made-Up", Encoding: "Identity-H", DescendantFonts: [c.register(child)] }));
  page.node.setFontDictionary(PDFName.of("F1"), font);
  const hex = codes.map((code) => code.toString(16).padStart(4, "0")).join("");
  page.node.set(PDFName.of("Contents"), c.register(c.stream(`BT /F1 12 Tf 50 500 Td <${hex}> Tj ET`)));
  return await doc.save();
}

Deno.test("a Japanese page whose font does not name its characters is read, not taken for a blank page", async () => {
  assertEquals(await readPageText(await japanesePage([843, 845, 847])), "あいう");
});

Deno.test("only a composite font's file is left out of the text, and the page itself is not changed", async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([420, 595]);
  const c = doc.context;
  const info = (file: string) => {
    const made = c.obj({ Type: "FontDescriptor", FontName: "Made-Up", Flags: 4, FontBBox: [0, 0, 1000, 1000], ItalicAngle: 0, Ascent: 800, Descent: -200, CapHeight: 700, StemV: 80 });
    made.set(PDFName.of(file), c.register(c.stream("not a font")));
    return c.register(made);
  };
  const map = "/CIDInit /ProcSet findresource begin 12 dict begin begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange " +
    "3 beginbfchar <0001> <30AA> <0002> <FE11> <0003> <FE13> endbfchar endcmap end end";
  const child = c.obj({ Type: "Font", Subtype: "CIDFontType2", BaseFont: "Made-Up", FontDescriptor: info("FontFile2"), DW: 1000 });
  child.set(PDFName.of("CIDSystemInfo"), c.obj({ Registry: PDFString.of("Adobe"), Ordering: PDFString.of("Identity"), Supplement: 0 }));
  const composite = c.obj({ Type: "Font", Subtype: "Type0", BaseFont: "Made-Up", Encoding: "Identity-H", DescendantFonts: [c.register(child)], ToUnicode: c.register(c.stream(map)) });
  const simple = c.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Made-Up", FontDescriptor: info("FontFile") });
  page.node.setFontDictionary(PDFName.of("F1"), c.register(composite));
  page.node.setFontDictionary(PDFName.of("F2"), c.register(simple));
  page.node.set(PDFName.of("Contents"), c.register(c.stream("BT /F1 12 Tf 50 500 Td <000100020003> Tj ET")));
  const bytes = await doc.save({ useObjectStreams: false });
  const before = bytes.slice();
  const files = (pdf: Uint8Array) => new TextDecoder("latin1").decode(pdf).match(/\/FontFile\d?/g);
  assertEquals(files(bytes)?.sort(), ["/FontFile", "/FontFile2"]);

  const light = withoutFontFiles(bytes);
  assertEquals(light.length, bytes.length, "nothing in the file moves");
  assertEquals(files(light), ["/FontFile"], "a simple font may need its file to say which character is which");
  // Marks in their upright form are the same marks.
  assertEquals(await readPageText(bytes), "オ、：");
  assertEquals(bytes, before, "the page that is saved and sent to the reader keeps its fonts");
});

Deno.test("the same page's text is worked out once", async () => {
  const page = await japanesePage([843]);
  const first = readPageText(page);
  assertEquals(readPageText(page) === first, true);
  assertEquals(await first, "あ");
});
