import { assertEquals } from "jsr:@std/assert@1";
import { ProviderBlockedError } from "./ai_blocked.ts";
import { type FactKind, parseConditionAnswer, runConditionsPass, sameMeaning, type UnknownWords } from "./maintenance_manual_conditions.ts";
import { parseManualPage } from "./maintenance_manual_prompt.ts";
import { buildDraftRows } from "./maintenance_manual_draft.ts";
import { buildRulePrompt, parseRuleAnswer, toRule } from "./maintenance_manual_final_rules.ts";

const yn = [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }];
const facts: FactKind[] = [
  { key: "gearbox", name: "Gearbox", question: "Which gearbox?", answers: [{ value: "manual", label: "Manual" }, { value: "cvt", label: "CVT" }, { value: "geared", label: "Automatic" }] },
  { key: "engine", name: "Engine", question: "Engine code?", answers: [] },
  { key: "lsd", name: "LSD", question: "LSD?", answers: yn },
];
const word = (printed: string, page = 2): UnknownWords => ({ printed, job: "Gear oil", beside: null, manual_id: "m1", manual_title: "Book", market: "JP", file_key: "k", evidence_page: page });
const answer = (...words: unknown[]) => ({ words });

Deno.test("only listed facts and answers are used", () => {
  const words = ["a", "b", "c", "d", "e", "f"].map((w) => word(w));
  const got = parseConditionAnswer(answer(
    { id: "W1", about: "car", checks: [{ fact: "gearbox", is: ["CVT"] }] },
    { id: "W2", about: "car", checks: [{ fact: "gearbox", is: ["rocket"] }] },
    { id: "W3", about: "car", checks: [{ fact: "gearbox", is: ["manual", "cvt", "geared"] }] },
    { id: "W4", about: "words", checks: [{ fact: "gearbox", is: ["cvt"] }] },
    { id: "W5", about: "car", checks: [{ fact: "engine", starts: ["3NR-VE"] }] },
    { id: "W6", about: "car", checks: [{ fact: "snow", is: ["yes"] }] },
    { id: "W9", about: "car", checks: [{ fact: "lsd", is: ["yes"] }] },
  ), words, facts);
  assertEquals([...got.keys()], [0, 3, 4]);
  assertEquals(got.get(0)?.checks, [{ fact: "gearbox", is: ["cvt"] }]);
  assertEquals(got.get(3)?.checks, []);
  assertEquals(got.get(4)?.checks, [{ fact: "engine", starts: ["3nrve"] }]);
});

const snow = (key: string, is = "yes") => ({ id: "W1", about: "car", new_fact: { key, name: "Snow package", question: "Does it have the snow package?" }, checks: [{ fact: key, is: [is] }] });
Deno.test("two readers may name a new fact differently, but must mean the same", () => {
  const read = (row: unknown) => parseConditionAnswer(answer(row), [word("With snow package")], facts).get(0);
  assertEquals(sameMeaning(read(snow("snow_package")), read(snow("snow_kit"))), true);
  assertEquals(sameMeaning(read(snow("snow_package")), read(snow("snow_kit", "no"))), false);
  assertEquals(sameMeaning(read(snow("snow_package")), read({ id: "W1", about: "words", checks: [] })), false);
  assertEquals(sameMeaning(read(snow("snow_package")), undefined), false);
});

function fake(words: UnknownWords[], answers: Record<string, unknown>, fail?: string) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const supabase = {
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push([name, args]);
      return Promise.resolve({ data: name === "condition_phrases_unknown" ? words : "x", error: null });
    },
    from: () => ({ select: () => ({ order: () => Promise.resolve({ data: facts, error: null }) }) }),
  };
  return {
    calls,
    deps: { supabase: supabase as unknown as Parameters<typeof runConditionsPass>[0]["supabase"], model: "m", pagePdf: () => Promise.resolve(new Uint8Array()), checkGuardsFor: () => Promise.resolve(), now: () => new Date(0),
      readPage: (reader: string) => fail ? Promise.reject(new Error(fail)) : Promise.resolve(answers[reader]) },
  };
}
Deno.test("agreement explains the wording, disagreement leaves it for the owner", async () => {
  const same = fake([word("With snow package")], { gemini: answer(snow("snow_package")), deepseek: answer(snow("snow_kit")) });
  assertEquals(await runConditionsPass(same.deps, { budgetMs: 90_000 }), { asked: 1, explained: 1, left: 0, stopped: null });
  const saved = same.calls.find(([n]) => n === "condition_phrase_set")?.[1];
  assertEquals([saved?.p_source, (saved?.p_new_fact as { key: string }).key], ["book", "snow_package"]);

  const differ = fake([word("With snow package")], { gemini: answer(snow("snow_package")), deepseek: answer({ id: "W1", about: "words", checks: [] }) });
  assertEquals((await runConditionsPass(differ.deps, { budgetMs: 90_000 })).left, 1);
  assertEquals(differ.calls.map(([n]) => n), ["condition_phrases_unknown", "condition_phrase_tried"]);
});
Deno.test("a busy provider uses up no try, a broken page does", async () => {
  const busy = fake([word("x y")], {}, "Gemini HTTP 429: slow down");
  assertEquals((await runConditionsPass(busy.deps, { budgetMs: 90_000 })).stopped, "provider");
  assertEquals(busy.calls.slice(1), [["condition_phrase_tried", { p_printed: "x y", p_said: null, p_busy: true }]]);
  const broken = fake([word("x y")], {}, "no such page");
  await runConditionsPass(broken.deps, { budgetMs: 90_000 });
  assertEquals(broken.calls.at(-1)?.[0], "condition_phrase_tried");
});

Deno.test("no reader is paid while the other may not read", async () => {
  const f = fake([word("x y")], {});
  let reads = 0;
  const got = await runConditionsPass({ ...f.deps, readPage: () => (reads++, Promise.resolve({})), checkGuardsFor: (r) => r === "deepseek" ? Promise.reject(new ProviderBlockedError("deepseek", "daily_limit" as never, "daily limit")) : Promise.resolve() }, { budgetMs: 90_000 });
  assertEquals([got.stopped, reads, f.calls.length], ["budget", 0, 2]);
});
Deno.test("the second reader down: every waiting wording is left alone, so the first is not paid each minute", async () => {
  const f = fake([word("x y"), word("z z", 3)], {});
  const read: string[] = [];
  const got = await runConditionsPass({ ...f.deps, readPage: (r) => (read.push(r), r === "gemini" ? Promise.resolve(answer()) : Promise.reject(new Error("DeepSeek HTTP 402: no credit"))) }, { budgetMs: 90_000 });
  assertEquals([got.stopped, read, f.calls.slice(1).map(([, a]) => [a.p_printed, a.p_busy])], ["provider", ["gemini", "deepseek"], [["x y", true], ["z z", true]]]);
});

Deno.test("a range keeps both ends from the page to the draft", () => {
  const page = parseManualPage({ rows: [
    { part: "Brake hose", normal_months: 60, normal_months_max: 84, guide: true, confidence: "high" },
    { part: "Brake hose", applies_to: "GD engine", normal_months: "60-84" },
    { part: "Engine oil", normal_km: 15000, normal_km_max: 15000, normal_months: 12, normal_months_max: 6 },
  ] });
  assertEquals(page.rows.map((r) => [r.normalMonths, r.normalMonthsMax ?? null, r.normalKmMax ?? null, r.isGuide ?? false]), [[60, 84, null, true], [60, 84, null, false], [12, null, null, false]]);
  const built = buildDraftRows({ manualId: "11111111-1111-4111-8111-111111111111", pageNo: 2, parsed: page.rows.slice(0, 1), categories: [] });
  assertEquals([built.rows[0].interval_months, built.rows[0].interval_months_max, built.rows[0].interval_is_guide], [60, 84, true]);
});
Deno.test("the final check sees the range and can correct it", () => {
  const rule = toRule({ id: "r", manual_id: "m", task_name: "Brake hose", interval_months: 60, interval_months_max: 84, interval_is_guide: true });
  const prompt = buildRulePrompt({ title: "B", market: "JP", pageNo: 2, rules: [rule], partName: () => "Brake hose", parts: [] });
  assertEquals(prompt.includes("normal 60 to 84 months as a guide"), true);
  const fix = (fields: Record<string, number>, r = rule) => parseRuleAnswer({ rules: [{ id: "R1", action: "fix", fields }] }, [r], []).map((a) => (a.action === "fix" ? a.fields : a.action));
  const plain = toRule({ id: "r", manual_id: "m", task_name: "Brake hose", interval_months: 60 });
  assertEquals(fix({ interval_months: 60, interval_months_max: 84 }, plain), [{ interval_months_max: 84 }]);
  assertEquals(fix({ interval_months: 60, interval_months_max: 84 }), ["approve"]);
  // A later end that is not later is no range.
  assertEquals(fix({ interval_months: 96, interval_months_max: 84 }), [{ interval_months: 96, interval_months_max: null }]);
});
