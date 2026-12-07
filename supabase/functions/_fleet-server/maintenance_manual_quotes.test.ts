/**
 * Plan T (7 Dec 2026): the book's own words, in English, for values read before the reader kept them.
 *
 * deno test --no-check supabase/functions/_fleet-server/maintenance_manual_quotes.test.ts
 */
import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { ProviderBlockedError } from "./api_usage_logger.ts";
import {
  buildQuotePrompt,
  buildTranslatePagePrompt,
  parseQuoteAnswer,
  parseTranslateAnswer,
  quoteLabel,
  runQuotePass,
} from "./maintenance_manual_quotes.ts";

const FUEL = { id: "a", kind: "fuel", key: "fuel_grade", value: { value: "Unleaded regular gasoline" }, applies_to: null };
const TANK = { id: "b", kind: "fuel", key: "fuel_tank_capacity", value: { value: 40, unit: "L" }, applies_to: "2WD" };

Deno.test("Plan T: a value is described the way a person reads it", () => {
  assertEquals(quoteLabel(FUEL), "fuel fuel_grade: Unleaded regular gasoline");
  assertEquals(quoteLabel(TANK), "fuel fuel_tank_capacity: 40 L (2WD)");
});

Deno.test("Plan T: the page prompt lists each value by id and asks for the printed line, never a translation", () => {
  const prompt = buildQuotePrompt({ title: "Honda Fit owner's manual", market: "JP", pageNo: 382, rows: [FUEL, TANK] });
  assertEquals(prompt.includes("- id a: fuel fuel_grade: Unleaded regular gasoline"), true);
  assertEquals(prompt.includes("- id b: fuel fuel_tank_capacity: 40 L (2WD)"), true);
  assertEquals(prompt.includes("Never"), true);
  assertEquals(prompt.includes("leave that id out"), true);
});

Deno.test("Plan T: only ids that were asked about are kept, each once, and an English copy of English is dropped", () => {
  const found = parseQuoteAnswer({
    rows: [
      { id: "a", printed: "無鉛レギュラーガソリン", printed_en: "Unleaded regular gasoline" },
      { id: "a", printed: "again", printed_en: "again" },
      { id: "zzz", printed: "not asked", printed_en: "not asked" },
      { id: "b", printed: "40L", printed_en: "40L" },
      { id: "c", printed: "", printed_en: "nothing printed" },
    ],
  }, new Set(["a", "b", "c"]));
  assertEquals(found, [
    { id: "a", printed: "無鉛レギュラーガソリン", printed_en: "Unleaded regular gasoline" },
    { id: "b", printed: "40L", printed_en: null },
  ]);
});

Deno.test("Plan T: a page translation is plain text, trimmed, and an empty answer is empty", () => {
  assertEquals(buildTranslatePagePrompt({ title: "Honda Fit owner's manual", pageNo: 382 }).includes('"text_en"'), true);
  assertEquals(parseTranslateAnswer({ text_en: "  Fuel: Unleaded regular  \r\nTank: 40 L \n" }), "Fuel: Unleaded regular\nTank: 40 L");
  assertEquals(parseTranslateAnswer({}), "");
});

/** A small stand-in for the database: the pages owed words, their rows, and every RPC the pass calls. */
function fakeDb(pages: Array<Record<string, unknown>>, rows: Array<Record<string, unknown>>) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const query = {
    select: () => query,
    eq: () => query,
    is: () => query,
    lt: () => query,
    limit: () => Promise.resolve({ data: rows, error: null }),
  };
  const supabase = {
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      if (name === "mm_quote_pages_next") return Promise.resolve({ data: pages, error: null });
      if (name === "mm_quote_save") return Promise.resolve({ data: (args.p_rows as unknown[]).length, error: null });
      return Promise.resolve({ data: 1, error: null });
    },
    from: () => query,
  } as unknown as SupabaseClient;
  return { supabase, calls };
}

const PAGE = { manual_id: "m1", page_no: 382, title: "Honda Fit owner's manual", market: "JP", file_key: "k", page_offset: 0 };

Deno.test("Plan T: a page read saves the words found, then uses one try for what the page did not answer", async () => {
  const { supabase, calls } = fakeDb([PAGE], [FUEL, TANK]);
  let spend = 0;
  const result = await runQuotePass({
    supabase,
    model: "m",
    readPage: () => Promise.resolve({ rows: [{ id: "a", printed: "無鉛レギュラーガソリン", printed_en: "Unleaded regular gasoline" }] }),
    pagePdf: () => Promise.resolve(new Uint8Array([1])),
    checkGuards: () => Promise.resolve(),
    noteSpend: (usd) => {
      spend += usd;
      return Promise.resolve();
    },
    now: () => new Date(),
  }, { budgetMs: 60_000 });
  assertEquals(result, { pages: 1, values: 1, failed: 0, stopped: null });
  assertEquals(calls.map((c) => c.name), ["mm_quote_pages_next", "mm_quote_save", "mm_quote_mark_tried"]);
  assertEquals(spend > 0, true);
});

Deno.test("Plan T: out of credit (HTTP 402) stops the pass and uses up no try", async () => {
  const { supabase, calls } = fakeDb([PAGE, { ...PAGE, page_no: 383 }], [FUEL]);
  const result = await runQuotePass({
    supabase,
    model: "m",
    readPage: () => Promise.reject(new Error("Gemini HTTP 402: prepaid credit used up")),
    pagePdf: () => Promise.resolve(new Uint8Array([1])),
    checkGuards: () => Promise.resolve(),
    now: () => new Date(),
  }, { budgetMs: 60_000 });
  assertEquals(result.stopped, "provider");
  assertEquals(result.pages, 0);
  assertEquals(calls.some((c) => c.name === "mm_quote_mark_tried"), false);
});

Deno.test("Plan T: a paused reader stops the pass before any read", async () => {
  const { supabase } = fakeDb([PAGE], [FUEL]);
  let reads = 0;
  const result = await runQuotePass({
    supabase,
    model: "m",
    readPage: () => {
      reads += 1;
      return Promise.resolve({});
    },
    pagePdf: () => Promise.resolve(new Uint8Array([1])),
    checkGuards: () => Promise.reject(new ProviderBlockedError("gemini", "killswitch", "paused")),
    now: () => new Date(),
  }, { budgetMs: 60_000 });
  assertEquals([result.stopped, reads], ["budget", 0]);
});

Deno.test("Plan T: a page that cannot be read uses one try and the pass goes on", async () => {
  const { supabase, calls } = fakeDb([PAGE], [FUEL]);
  const result = await runQuotePass({
    supabase,
    model: "m",
    readPage: () => Promise.reject(new Error("The page reader answered with nothing.")),
    pagePdf: () => Promise.resolve(new Uint8Array([1])),
    checkGuards: () => Promise.resolve(),
    now: () => new Date(),
  }, { budgetMs: 60_000 });
  assertEquals([result.failed, result.stopped], [1, null]);
  assertEquals(calls.filter((c) => c.name === "mm_quote_mark_tried").length, 1);
});

Deno.test("Plan T: no time left reads nothing", async () => {
  const { supabase } = fakeDb([PAGE], [FUEL]);
  const result = await runQuotePass({
    supabase,
    model: "m",
    readPage: () => Promise.resolve({}),
    pagePdf: () => Promise.resolve(new Uint8Array([1])),
    checkGuards: () => Promise.resolve(),
    now: () => new Date(),
  }, { budgetMs: 10_000 });
  assertEquals([result.pages, result.stopped], [0, "time"]);
});
