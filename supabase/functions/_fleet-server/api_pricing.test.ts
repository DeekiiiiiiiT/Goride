import { assertAlmostEquals, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  DEEPSEEK_FILE_PARSE_PER_PAGE_USD,
  estimateCostUSD,
  geminiBilledUsage,
  GEMINI_PICTURE_USD,
  getPricingTable,
  manualPageReadCostUSD,
  GEMINI_GROUNDING_FREE_QUERIES_PER_MONTH,
  groundingCostUSD,
} from "./api_pricing.ts";

Deno.test("grounding: free while the month's 5,000 queries last", () => {
  assertEquals(groundingCostUSD(5, 0), 0);
  assertEquals(groundingCostUSD(5, GEMINI_GROUNDING_FREE_QUERIES_PER_MONTH - 5), 0);
});

Deno.test("grounding: only the queries past the free allowance are charged", () => {
  // 4,998 used → 2 free left → 3 of 5 billed at US$0.014
  assertEquals(groundingCostUSD(5, 4998), 0.042);
  assertEquals(groundingCostUSD(5, 10000), 0.07);
});

Deno.test("grounding: unknown month count charges every query", () => {
  assertEquals(groundingCostUSD(5, Number.POSITIVE_INFINITY), 0.07);
  assertEquals(groundingCostUSD(5, Number.NaN), 0.07);
});

Deno.test("grounding: zero or negative queries cost nothing", () => {
  assertEquals(groundingCostUSD(0, 0), 0);
  assertEquals(groundingCostUSD(-3, 9999), 0);
});

Deno.test("estimateCostUSD: a grounding line without a month count is charged in full", () => {
  assertEquals(estimateCostUSD("gemini", "gemini-3.8-flash", "grounding", { requests: 5 }), 0.07);
});

const MILLION = { inputTokens: 1_000_000, outputTokens: 1_000_000 };

Deno.test("gemini-3.8-flash: US$0.75 in / US$3.75 out until 31 Dec 2026, then US$1.50 / US$7.50", () => {
  const cost = (at: string) => estimateCostUSD("gemini", "gemini-3.8-flash", "vision", MILLION, new Date(at));
  assertAlmostEquals(cost("2026-12-31T23:59:59Z"), 4.5, 1e-9);
  assertAlmostEquals(cost("2027-01-01T00:00:00Z"), 9, 1e-9);
});

Deno.test("gemini: a model with no listed price is charged, never free", () => {
  const at = new Date("2027-02-01T00:00:00Z");
  assertAlmostEquals(estimateCostUSD("gemini", "gemini-9-new", "text", MILLION, at), 9, 1e-9);
  assertEquals(estimateCostUSD("gemini", "gemini-9-image", "image", { images: 2 }, at), 2 * GEMINI_PICTURE_USD);
});

Deno.test("gemini: thinking counts as output, from the REST answer and from the SDK answer", () => {
  const usageMetadata = { promptTokenCount: 1300, candidatesTokenCount: 80, thoughtsTokenCount: 500 };
  assertEquals(geminiBilledUsage({ usageMetadata }), { inputTokens: 1300, outputTokens: 580 });
  assertEquals(geminiBilledUsage({ response: { usageMetadata } }), { inputTokens: 1300, outputTokens: 580 });
  assertEquals(geminiBilledUsage(undefined), { inputTokens: undefined, outputTokens: undefined });
});

Deno.test("a manual page read by Gemini counts at Gemini's price, not DeepSeek's", () => {
  assertEquals(manualPageReadCostUSD(1), 0.0015);
  assertEquals(manualPageReadCostUSD(10, "gemini", new Date("2027-01-02T00:00:00Z")), 0.0795);
});

Deno.test("the price list shows the price in force on the day", () => {
  assertEquals(getPricingTable(new Date("2026-12-28T00:00:00Z")).gemini.text["gemini-3.8-flash"], { in: 0.00075, out: 0.00375 });
  assertEquals(getPricingTable(new Date("2027-01-02T00:00:00Z")).gemini.text["gemini-3.8-flash"], { in: 0.0015, out: 0.0075 });
});

Deno.test("deepseek: chat is priced at the peak per-1K rates", () => {
  // 1M input at $0.30 + 1M output at $1.20 (peak, cache miss).
  assertAlmostEquals(
    estimateCostUSD("deepseek", "deepseek-flash", "vision", { inputTokens: 1_000_000, outputTokens: 1_000_000 }),
    1.5,
    1e-9,
  );
  // One page read of ~2,000 in + 300 out costs well under a cent.
  assertAlmostEquals(
    estimateCostUSD("deepseek", "deepseek-flash", "vision", { inputTokens: 2_000, outputTokens: 300 }),
    0.00096,
    1e-9,
  );
});

Deno.test("deepseek: file parsing is billed by the page", () => {
  assertEquals(DEEPSEEK_FILE_PARSE_PER_PAGE_USD, 0.000225);
  assertAlmostEquals(
    estimateCostUSD("deepseek", "deepseek-flash", "file_parsing", { requests: 1 }),
    0.000225,
    1e-12,
  );
  assertAlmostEquals(
    estimateCostUSD("deepseek", "deepseek-flash", "file_parsing", { requests: 1000 }),
    0.225,
    1e-9,
  );
});

Deno.test("deepseek: an unknown model or provider is free, never NaN", () => {
  assertEquals(estimateCostUSD("deepseek", "no-such-model", "vision", { inputTokens: 5 }), 0);
  assertEquals(estimateCostUSD("deepseek", undefined, "vision", { inputTokens: 5 }), 0);
});
