import { assert, assertEquals } from "jsr:@std/assert@1";
import { buildCheckRowsPrompt, emptyAnswer, parseCheckRowsAnswer } from "./maintenance_manual_check_rows.ts";
import { checkAnswerMatch } from "./maintenance_manual_decide.ts";

Deno.test("check rows (7 Dec): the checker is given the row's own words, never Roam's figure", () => {
  const prompt = buildCheckRowsPrompt({
    pageNo: 412,
    manualTitle: "Toyota HiAce 2020",
    rows: [
      { n: 1, kind: "tyre", specKey: "front", words: "Long van, except Just Low, Deluxe (3/6, 2/5, 3/6/9 passengers), full load", tyreSize: "195/80R15 107/105L" },
      { n: 2, kind: "fluid", specKey: "coolant_capacity_l", words: "Gasoline engine" },
      { n: 3, kind: "bulb", specKey: "side_marker", words: "LED headlamp" },
    ],
  });
  assert(prompt.includes('1. Tyre pressure — front tyre, size 195/80R15 107/105L — printed as: "Long van, except Just Low'));
  assert(prompt.includes('2. Coolant capacity (the amount) — printed as: "Gasoline engine"'));
  assert(prompt.includes("3. Light bulb — side marker"));
  // The figures Roam stored (375 kPa, 8.9 L) are never sent.
  assert(!prompt.includes("375"));
  assert(!prompt.includes("8.9"));
});

Deno.test("check rows: answers come back by number; fenced JSON, bare figures and null all parse", () => {
  const answers = parseCheckRowsAnswer('```json\n{"answers":[{"n":1,"value":{"size":"195/80R15","pressure_kpa":350}},{"n":2,"value":"8.9"},{"n":3,"value":null}]}\n```');
  assertEquals(answers.get(1), { size: "195/80R15", pressure_kpa: 350 });
  assertEquals(answers.get(2), { value: "8.9" });
  assertEquals(answers.get(3), null);
  assertEquals(answers.get(4), undefined);
  assertEquals(parseCheckRowsAnswer("not json").size, 0);
  assert(emptyAnswer({ value: "", unit: null }));
  assert(!emptyAnswer({ value: "8.9" }));
});

Deno.test("check rows: an answer is compared with Roam's figure; a missing answer is 'not found'", () => {
  const coolant = { kind: "fluid", spec_key: "coolant_capacity_l", value_text: "8.9", unit: "L" } as never;
  const asked = { n: 1, kind: "fluid", specKey: "coolant_capacity_l", words: "Gasoline engine" };
  assertEquals(checkAnswerMatch(coolant, asked, { value: "8.9", unit: "L" })?.agrees, true);
  assertEquals(checkAnswerMatch(coolant, asked, { value: "9.2", unit: "L" })?.agrees, false);
  assertEquals(checkAnswerMatch(coolant, asked, null), null);
  assertEquals(checkAnswerMatch(coolant, asked, undefined), null);

  // A tyre answer that leaves out the size is the asked row's size.
  const tyre = { kind: "tyre", spec_key: "front", value_text: "195/80R15 107/105L 350 kPa", unit: null } as never;
  const tyreAsked = { n: 1, kind: "tyre", specKey: "front", words: "full load", tyreSize: "195/80R15 107/105L" };
  assertEquals(checkAnswerMatch(tyre, tyreAsked, { pressure_kpa: 350 })?.agrees, true);
  assertEquals(checkAnswerMatch(tyre, tyreAsked, { pressure_kpa: 300 })?.agrees, false);
});

Deno.test("check rows (7 Dec round 2): a fluid's name is asked as a name, never its amount", () => {
  const prompt = buildCheckRowsPrompt({
    pageNo: 1,
    manualTitle: "Honda Fit",
    rows: [{ n: 1, kind: "fluid", specKey: "transmission_fluid", words: "CVT" }],
  });
  assert(prompt.includes("1. Transmission fluid (its name, type or grade — not the amount)"));
});

Deno.test("check rows (7 Dec round 2): a size with no aspect ratio and a volts + watts bulb are the same figure", () => {
  const tyre = { kind: "tyre", spec_key: "front", value_text: "165R13 220" } as never;
  const asked = { n: 1, kind: "tyre", specKey: "front", words: null };
  assertEquals(checkAnswerMatch(tyre, asked, { size: "165R13", pressure_kpa: 220 })?.agrees, true);
  assertEquals(checkAnswerMatch(tyre, asked, { size: "165R13", pressure_kpa: 240 })?.agrees, false);
  assertEquals(checkAnswerMatch(tyre, asked, { size: "175R13", pressure_kpa: 220 })?.agrees, false);

  const bulb = (value_text: string) => ({ kind: "bulb", spec_key: "x", value_text }) as never;
  const b = { n: 1, kind: "bulb", specKey: "x", words: null };
  assertEquals(checkAnswerMatch(bulb("5"), b, { bulb_ref: "12V-5W", watts: "5" })?.agrees, true);
  assertEquals(checkAnswerMatch(bulb("12V-8W 8"), b, { bulb_ref: "12V", watts: "8" })?.agrees, true);
  assertEquals(checkAnswerMatch(bulb("21"), b, { bulb_ref: "12V-21W(橙色)" })?.agrees, true);
  assertEquals(checkAnswerMatch(bulb("12V-60/55W 60/55"), b, { bulb_ref: "12V", watts: "55/60" })?.agrees, true);
  // Different watts, or a real bulb number against none, still differ.
  assertEquals(checkAnswerMatch(bulb("5"), b, { bulb_ref: "12V-35W" })?.agrees, false);
  assertEquals(checkAnswerMatch(bulb("H4 60/55"), b, { bulb_ref: "12V", watts: "60/55" })?.agrees, false);
});

Deno.test("check rows (review 7 Dec): a tyre answer with no pressure of its own is 'not found', never an agreement", () => {
  const tyre = { kind: "tyre", spec_key: "front", value_text: "185/75R15 325" } as never;
  const asked = { n: 1, kind: "tyre", specKey: "front", words: "full load", tyreSize: "185/75R15" };
  assertEquals(checkAnswerMatch(tyre, asked, { size: "185/75R15" }), null);
  assertEquals(checkAnswerMatch(tyre, asked, { value: "325" }), null);
  assertEquals(checkAnswerMatch(tyre, asked, { size: "185/75R15", pressure_kpa: 325 })?.agrees, true);
});

Deno.test("check rows (review 7 Dec): watts in brackets are kept; a colour in brackets is dropped", () => {
  const bulb = (value_text: string) => ({ kind: "bulb", spec_key: "x", value_text }) as never;
  const b = { n: 1, kind: "bulb", specKey: "x", words: null };
  assertEquals(checkAnswerMatch(bulb("H4 60/55"), b, { bulb_ref: "H4(60/55W)" })?.agrees, true);
  assertEquals(checkAnswerMatch(bulb("21"), b, { bulb_ref: "12V-21W(橙色)" })?.agrees, true);
});
