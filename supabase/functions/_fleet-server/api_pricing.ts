/**
 * api_pricing.ts
 *
 * Local pricing table for outbound third-party APIs. Kept here as the single
 * source of truth used by `api_usage_logger.ts` for cost estimation. All
 * prices in USD. Update manually when providers change rates.
 *
 * Rationale:
 *   Real provider billing is pulled asynchronously by `billing/sync`
 *   (scaffold). For the live command center we need a fast local estimate
 *   attached to every call, so the Overview / Usage / Call Log tabs render
 *   immediately without a third-party round trip.
 */

export type Provider = "openai" | "gemini" | "deepseek" | "google_maps" | "supabase" | "uber";

export interface UsageInput {
  inputTokens?: number;
  outputTokens?: number;
  images?: number;
  requests?: number;
}

// ---------------------------------------------------------------------------
// OpenAI — $/1K tokens for chat models, $/image for DALL-E.
// Rates reflect 2026-05 public pricing; keep in sync if OpenAI publishes new.
// ---------------------------------------------------------------------------
const OPENAI_CHAT: Record<string, { in: number; out: number }> = {
  "gpt-4o":           { in: 0.0025, out: 0.01 },
  "gpt-4o-mini":      { in: 0.00015, out: 0.0006 },
  "gpt-4-turbo":      { in: 0.01,   out: 0.03 },
  "gpt-3.5-turbo":    { in: 0.0005, out: 0.0015 },
};

const OPENAI_IMAGE_PER_IMG: Record<string, number> = {
  "dall-e-3": 0.04,
  "dall-e-2": 0.02,
};

// ---------------------------------------------------------------------------
// Google Gemini — $/1K tokens for text and photo reads, $/image for pictures it draws.
// Source: https://ai.google.dev/gemini-api/docs/pricing (checked 28 Dec 2026). Listed per 1M tokens there.
//
// A model may have several prices, oldest first; `from` is the UTC moment each one starts. Google gives the
// 1 Jan 2027 change no time zone, so it starts here at 00:00 UTC: early at worst, never late.
// ---------------------------------------------------------------------------
type DatedRate = { from: string; in: number; out: number };

const GEMINI_TEXT: Record<string, DatedRate[]> = {
  "gemini-3.8-flash": [
    { from: "2026-09-01T00:00:00Z", in: 0.00075, out: 0.00375 },
    { from: "2027-01-01T00:00:00Z", in: 0.0015, out: 0.0075 },
  ],
  "gemini-3.5-flash-lite": [
    { from: "2026-09-01T00:00:00Z", in: 0.0003, out: 0.0025 },
  ],
};

/** A Gemini model with no price above is charged as this one: a new model must never look free to the budget guard. */
const GEMINI_UNLISTED_MODEL = "gemini-3.8-flash";

function geminiTextRate(model: string | undefined, at: Date): { in: number; out: number } {
  const rates = (model ? GEMINI_TEXT[model] : undefined) ?? GEMINI_TEXT[GEMINI_UNLISTED_MODEL];
  let now = rates[0];
  for (const rate of rates) if (at.getTime() >= Date.parse(rate.from)) now = rate;
  return { in: now.in, out: now.out };
}

/** One drawn picture: US$0.0336 at the default 1K size, and a little for what it reads and thinks first. Keep in sync with PICTURE_COST in the two Dominion picture pages. */
export const GEMINI_PICTURE_USD = 0.04;

const GEMINI_IMAGE_PER_IMG: Record<string, number> = {
  "gemini-nano-banana-3": GEMINI_PICTURE_USD,
  "gemini-3.1-flash-image": 0.067,
};

/** Token counts as Gemini reports them: the REST answer itself, or the SDK's `{ response }` around it. */
type GeminiUsageAnswer = {
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
};

/** Billed token usage of one Gemini answer. Thinking tokens are billed as output, so they are counted as output. */
export function geminiBilledUsage(
  answer: GeminiUsageAnswer | { response?: GeminiUsageAnswer } | null | undefined,
): { inputTokens?: number; outputTokens?: number } {
  const outer = answer as (GeminiUsageAnswer & { response?: GeminiUsageAnswer }) | null | undefined;
  const usage = outer?.usageMetadata ?? outer?.response?.usageMetadata;
  const out = (usage?.candidatesTokenCount || 0) + (usage?.thoughtsTokenCount || 0);
  return { inputTokens: usage?.promptTokenCount, outputTokens: out || undefined };
}

// ---------------------------------------------------------------------------
// DeepSeek — $/1K tokens for chat (the manual reader uses `deepseek-flash`), $/page for file parsing.
// Source: https://api-docs.deepseek.com/quick_start/pricing (checked 27 Nov 2026). Listed per 1M tokens
// there; converted to the per-1K form the estimator uses.
//
// Peak rates are on purpose: off-peak is half, so charging the peak price means the budget guard can
// never undercount a month's spend. Cache-hit input is cheaper ($0.006/1M peak) but the reply does not
// always say which tokens were cache hits, so the cache-miss rate covers every input token.
// ---------------------------------------------------------------------------
const DEEPSEEK_TEXT: Record<string, { in: number; out: number }> = {
  // peak: in $0.30 / 1M (cache miss), out $1.20 / 1M; off-peak: $0.15 / $0.60
  "deepseek-flash":               { in: 0.0003, out: 0.0012 },
  "deepseek-v4-flash":            { in: 0.0003, out: 0.0012 },
  "deepseek-v4-flash-vision-exp": { in: 0.0003, out: 0.0012 },
  "deepseek-v4-pro":              { in: 0.00132, out: 0.00396 },
};

/** File parsing / OCR: $0.225 per 1,000 pages, billed once per page when parsing succeeds. */
export const DEEPSEEK_FILE_PARSE_PER_PAGE_USD = 0.000225;

// ---------------------------------------------------------------------------
// Google Maps Platform — $/1K requests.
// Ref: https://developers.google.com/maps/billing-and-pricing
// ---------------------------------------------------------------------------
const GOOGLE_MAPS_PER_1K: Record<string, number> = {
  geocoding:          5,
  reverse_geocoding:  5,
  places_text:        32,
  places_autocomplete: 2.83,
  place_details:      17,
  static_maps:        2,
  maps_js_load:       7,
  directions:         5,
};

// ---------------------------------------------------------------------------
// Estimator
// ---------------------------------------------------------------------------
// Google Search grounding (Gemini 3+): billed per search query the model runs, after a free monthly allowance that
// every Gemini 3+ grounding call in Roam shares. Source: ai.google.dev/gemini-api/docs/pricing (checked 20 Nov 2026).
export const GEMINI_GROUNDING_PER_QUERY_USD = 0.014;
export const GEMINI_GROUNDING_FREE_QUERIES_PER_MONTH = 5000;

/** Cost of `queries` grounding queries when `usedThisMonth` were already run this calendar month (UTC). */
export function groundingCostUSD(queries: number, usedThisMonth: number): number {
  const q = Math.max(0, Math.floor(queries || 0));
  if (q === 0) return 0;
  const used = Number.isFinite(usedThisMonth) ? Math.max(0, Math.floor(usedThisMonth)) : Number.POSITIVE_INFINITY;
  const freeLeft = Math.max(0, GEMINI_GROUNDING_FREE_QUERIES_PER_MONTH - (Number.isFinite(used) ? used : GEMINI_GROUNDING_FREE_QUERIES_PER_MONTH));
  const billable = Math.max(0, q - freeLeft);
  return Math.round(billable * GEMINI_GROUNDING_PER_QUERY_USD * 1e6) / 1e6;
}

export function estimateCostUSD(
  provider: Provider,
  model: string | undefined,
  service: string | undefined,
  usage: UsageInput,
  at: Date = new Date(),
): number {
  try {
    if (provider === "openai") {
      if (service === "image" && model && OPENAI_IMAGE_PER_IMG[model]) {
        return OPENAI_IMAGE_PER_IMG[model] * (usage.images || 1);
      }
      const rate = model ? OPENAI_CHAT[model] : undefined;
      if (!rate) return 0;
      const inTok = usage.inputTokens || 0;
      const outTok = usage.outputTokens || 0;
      return (inTok / 1000) * rate.in + (outTok / 1000) * rate.out;
    }
    if (provider === "gemini") {
      if (service === "image" && model && GEMINI_IMAGE_PER_IMG[model]) {
        return GEMINI_IMAGE_PER_IMG[model] * (usage.images || 1);
      }
      if (service === "grounding") {
        // Without a month count, charge every query (the cap errs on the safe side).
        return (usage.requests || 0) * GEMINI_GROUNDING_PER_QUERY_USD;
      }
      if (service === "image") return GEMINI_PICTURE_USD * (usage.images || 1);
      const rate = geminiTextRate(model, at);
      const inTok = usage.inputTokens || 0;
      const outTok = usage.outputTokens || 0;
      return (inTok / 1000) * rate.in + (outTok / 1000) * rate.out;
    }
    if (provider === "deepseek") {
      // Uploading and parsing a document is billed by the page, not by tokens.
      if (service === "file_parsing") {
        return (usage.requests || 0) * DEEPSEEK_FILE_PARSE_PER_PAGE_USD;
      }
      const rate = model ? DEEPSEEK_TEXT[model] : undefined;
      if (!rate) return 0;
      const inTok = usage.inputTokens || 0;
      const outTok = usage.outputTokens || 0;
      return (inTok / 1000) * rate.in + (outTok / 1000) * rate.out;
    }
    if (provider === "google_maps") {
      const rate = service ? GOOGLE_MAPS_PER_1K[service] : undefined;
      if (!rate) return 0;
      const reqs = usage.requests || 1;
      return (reqs / 1000) * rate;
    }
    // Supabase + Uber: infra / integrations — we track usage counts only.
    return 0;
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------------------
// The owner's-manual reader: what one page read costs (step 4e's estimate)
// ---------------------------------------------------------------------------
// A page is sent as its own text layer (or as its one-page picture when it has no text layer) plus the prompt, and the
// reader answers a few thousand characters of JSON rows: about 9,000 input and 1,500 output tokens. At the reader's
// published rate that is about $0.0011 a page; a scanned page sends the page picture, which is a little more, so the
// estimate is rounded up. This is an ESTIMATE for the dry run ("about $X to read N pages"), never a bill: the guards
// count the real spend from the usage log, and a real page read is logged like any other provider call.
export const MANUAL_PAGE_READ_ESTIMATE_USD = 0.0015;

// Gemini costs more a page than DeepSeek. Real pages average about 1,755 input and 225 answer tokens (Nov–Dec 2026);
// the rest is room for low thinking, which was not measured then.
const GEMINI_MANUAL_PAGE: UsageInput = { inputTokens: 1_800, outputTokens: 700 };

/** The estimated cost of reading `pages` manual pages with that reader. */
export function manualPageReadCostUSD(pages: number, reader: "deepseek" | "gemini" = "deepseek", at: Date = new Date()): number {
  const n = Math.max(0, Math.floor(Number.isFinite(pages) ? pages : 0));
  const perPage = reader === "gemini"
    ? estimateCostUSD("gemini", GEMINI_UNLISTED_MODEL, "vision", GEMINI_MANUAL_PAGE, at)
    : MANUAL_PAGE_READ_ESTIMATE_USD;
  return Math.round(n * perPage * 1e4) / 1e4;
}

export function getPricingTable(at: Date = new Date()) {
  return {
    openai:     { chat: OPENAI_CHAT, image: OPENAI_IMAGE_PER_IMG },
    gemini:     {
      text: Object.fromEntries(Object.keys(GEMINI_TEXT).map((model) => [model, geminiTextRate(model, at)])),
      image: GEMINI_IMAGE_PER_IMG,
      grounding: { perQueryUSD: GEMINI_GROUNDING_PER_QUERY_USD, freeQueriesPerMonth: GEMINI_GROUNDING_FREE_QUERIES_PER_MONTH },
    },
    deepseek:   { text: DEEPSEEK_TEXT, fileParsingPerPageUSD: DEEPSEEK_FILE_PARSE_PER_PAGE_USD },
    google_maps: GOOGLE_MAPS_PER_1K,
  };
}
