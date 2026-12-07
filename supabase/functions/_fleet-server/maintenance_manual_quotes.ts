/**
 * Plan T (7 Dec 2026) — the book's own words, in English, for the person checking a value.
 *
 * Most books are Japanese, and the check page showed only Roam's English value beside a Japanese page picture. A new
 * read now keeps the words it read (`printed` / `printed_en`, maintenance_manual_specs_prompt.ts). This file holds:
 *
 *   - the one-off pass for values read BEFORE that change: one page read per page that still has waiting values with
 *     no words, a few pages a worker run, at most two tries a page (recorded before the read, so a page that cannot be
 *     answered is never paid for again and again);
 *   - the "Translate this page" read the owner asks for on the check page.
 *
 * Both are evidence for a person only. Nothing here places, decides, approves or changes a value.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { ProviderBlockedError } from "./api_usage_logger.ts";
import { manualPageReadCostUSD } from "./api_pricing.ts";
import type { DecideManual } from "./maintenance_manual_decide.ts";
import { printedTextOf } from "./maintenance_manual_specs_prompt.ts";

/** Pages one worker run may fetch words for. */
export const QUOTE_PAGES_PER_RUN = 3;
/** A page read is only started with this much of the pass's time left. */
export const QUOTE_MIN_PAGE_MS = 30_000;
/** The values one page read is asked about (a specifications spread prints a few dozen). */
export const QUOTE_MAX_ROWS_PER_PAGE = 80;
/** A page's English translation is kept to this many characters. */
export const MAX_PAGE_TRANSLATION = 12_000;

/** One waiting value whose printed words are still missing. */
export type QuoteRow = {
  id: string;
  kind: string;
  key: string;
  value: unknown;
  applies_to: string | null;
};

/** The value as a person would read it: "fuel_grade: Unleaded regular gasoline (2WD)". */
export function quoteLabel(row: QuoteRow): string {
  const v = (row.value ?? {}) as Record<string, unknown>;
  const parts = [v.value, v.size, v.bulb_ref, v.wattage_w ? `${v.wattage_w} W` : null, v.pressure_kpa ? `${v.pressure_kpa} kPa` : null]
    .map((x) => (x == null ? "" : String(x).trim()))
    .filter(Boolean);
  const unit = String(v.unit ?? "").trim();
  const main = parts.length ? parts.join(" ") + (unit ? ` ${unit}` : "") : JSON.stringify(row.value ?? {}).slice(0, 120);
  const remark = String(row.applies_to ?? "").trim();
  return `${row.kind} ${row.key}: ${main}${remark ? ` (${remark})` : ""}`.replace(/\s+/g, " ").slice(0, 200);
}

/** The prompt for one page: find the line each listed value was read from. */
export function buildQuotePrompt(args: { title: string; market: string; pageNo: number; rows: QuoteRow[] }): string {
  const title = String(args.title ?? "").trim().slice(0, 160) || "this car's owner's manual";
  return [
    `This is page ${args.pageNo} of ${title} (market ${args.market}).`,
    "Each value below was already read from this page. For each one, find the line of the page it was read from.",
    "",
    "Return JSON only, in this exact shape:",
    '{"rows":[{"id":"<the id given>","printed":"<that line exactly as the page prints it, in the page\'s own language>",',
    '"printed_en":"<those printed words in plain English, or null when the page is already English>"}]}',
    "",
    "Rules:",
    "- printed is copied from the page: the row's label and its figure, in the page's language and script. Never",
    "  translate it, never tidy it, never add words the page does not print.",
    "- printed_en is the same line in plain English, for a person who cannot read the page's language.",
    "- When you cannot find a value's line on this page, leave that id out. Never guess a line.",
    "- Answer with the JSON object only: no prose, no markdown, no code fence.",
    "",
    "The values:",
    ...args.rows.slice(0, QUOTE_MAX_ROWS_PER_PAGE).map((row) => `- id ${row.id}: ${quoteLabel(row)}`),
  ].join("\n");
}

/** The words the reader found, only for ids that were asked about. */
export function parseQuoteAnswer(raw: unknown, asked: Set<string>): Array<{ id: string; printed: string; printed_en: string | null }> {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const list = Array.isArray(obj.rows) ? obj.rows : Array.isArray(raw) ? (raw as unknown[]) : [];
  const out: Array<{ id: string; printed: string; printed_en: string | null }> = [];
  const seen = new Set<string>();
  for (const item of list) {
    const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const id = String(row.id ?? "").trim();
    if (!asked.has(id) || seen.has(id)) continue;
    const printed = printedTextOf(row.printed);
    if (!printed) continue;
    const english = printedTextOf(row.printed_en);
    seen.add(id);
    out.push({ id, printed, printed_en: english && english !== printed ? english : null });
  }
  return out;
}

/** The prompt for the owner's "Translate this page". */
export function buildTranslatePagePrompt(args: { title: string; pageNo: number }): string {
  const title = String(args.title ?? "").trim().slice(0, 160) || "a car's owner's manual";
  return [
    `This is page ${args.pageNo} of ${title}.`,
    "Translate everything printed on this page into plain English for a person checking the car's numbers.",
    "Keep the page's order. Keep tables as lines of `label: value`, one row per line, with every figure, unit and",
    "footnote mark exactly as printed. Put each heading on its own line. Leave out nothing that carries a number.",
    "",
    'Return JSON only, in this exact shape: {"text_en":"<the whole page in English>"}',
  ].join("\n");
}

/** The page's English, or "" when the reader answered nothing usable. */
export function parseTranslateAnswer(raw: unknown): string {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const text = typeof raw === "string" ? raw : String(obj.text_en ?? obj.text ?? obj.english ?? "");
  return text.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").trim().slice(0, MAX_PAGE_TRANSLATION);
}

// ---------------------------------------------------------------------------
// The one-off pass (worker)
// ---------------------------------------------------------------------------

export type QuotePassDeps = {
  supabase: SupabaseClient;
  model: string;
  /** One page read by Gemini (it reads the page picture as well as its text). */
  readPage: (input: { model: string; prompt: string; pdfBytes: Uint8Array; pageNo: number; picture?: boolean }) => Promise<unknown>;
  /** The one-page PDF (the saved copy first, else cut from the book once per run). */
  pagePdf: (manual: DecideManual, pageNo: number) => Promise<Uint8Array>;
  /** The shared provider guards: kill switch, monthly / daily budget. */
  checkGuards: () => Promise<void>;
  /** What one page read cost, added to today's figure (best effort). */
  noteSpend?: (usd: number) => Promise<void>;
  now: () => Date;
};

export type QuotePassResult = {
  pages: number;
  values: number;
  failed: number;
  stopped: string | null;
};

async function rpc<T>(supabase: SupabaseClient, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message ?? String(error)}`);
  return data as T;
}

/** A few pages a run: their waiting values get the words the page prints for them. Never throws for a page problem. */
export async function runQuotePass(
  deps: QuotePassDeps,
  opts: { pages?: number; budgetMs: number; startedAt?: number },
): Promise<QuotePassResult> {
  const started = opts.startedAt ?? deps.now().getTime();
  const timeLeft = () => opts.budgetMs - (deps.now().getTime() - started);
  const result: QuotePassResult = { pages: 0, values: 0, failed: 0, stopped: null };

  const pages = await rpc<Array<Record<string, unknown>>>(deps.supabase, "mm_quote_pages_next", {
    p_limit: Math.max(1, Math.min(Math.floor(opts.pages ?? QUOTE_PAGES_PER_RUN), 20)),
  });

  for (const page of Array.isArray(pages) ? pages : []) {
    if (timeLeft() < QUOTE_MIN_PAGE_MS) {
      result.stopped = "time";
      break;
    }
    try {
      await deps.checkGuards();
    } catch (err) {
      if (err instanceof ProviderBlockedError) {
        result.stopped = "budget";
        break;
      }
      throw err;
    }

    const manual: DecideManual = {
      id: String(page.manual_id ?? ""),
      title: String(page.title ?? ""),
      market: String(page.market ?? ""),
      fileKey: String(page.file_key ?? ""),
      pageOffset: Number(page.page_offset ?? 0) || 0,
    };
    const pageNo = Number(page.page_no);
    if (!manual.id || !Number.isInteger(pageNo) || pageNo < 1) continue;

    try {
      const { data, error } = await deps.supabase
        .from("maintenance_manual_spec_row")
        .select("id, kind, key, value, applies_to")
        .eq("manual_id", manual.id)
        .eq("evidence_page", pageNo)
        .eq("status", "draft")
        .is("printed_text", null)
        .lt("printed_tries", 2)
        .limit(QUOTE_MAX_ROWS_PER_PAGE);
      if (error) throw error;
      const rows = ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
        id: String(r.id),
        kind: String(r.kind ?? ""),
        key: String(r.key ?? ""),
        value: r.value,
        applies_to: r.applies_to == null ? null : String(r.applies_to),
      }));
      if (!rows.length) continue;

      let raw: unknown;
      try {
        const pdfBytes = await deps.pagePdf(manual, pageNo);
        raw = await deps.readPage({
          model: deps.model,
          prompt: buildQuotePrompt({ title: manual.title, market: manual.market, pageNo, rows }),
          pdfBytes,
          pageNo,
          picture: true,
        });
      } catch (err) {
        const text = err instanceof Error ? err.message : String(err);
        // Out of credit (HTTP 402), rate-limited (429) or paused: nothing was answered, so no try is used up and the
        // pass stops; the next run asks again.
        if (err instanceof ProviderBlockedError || /HTTP (402|429)/.test(text)) {
          result.stopped = err instanceof ProviderBlockedError ? "budget" : "provider";
          console.error("[maintenance-manual-quotes] reader unavailable", text);
          break;
        }
        // Any other failure counts as a try: a page that cannot be read is asked at most twice.
        await rpc<number>(deps.supabase, "mm_quote_mark_tried", { p_manual_id: manual.id, p_page_no: pageNo });
        throw err;
      }
      if (deps.noteSpend) {
        await deps.noteSpend(manualPageReadCostUSD(1)).catch((err) =>
          console.error("[maintenance-manual-quotes] spend not saved", err));
      }
      const found = parseQuoteAnswer(raw, new Set(rows.map((r) => r.id)));
      const saved = found.length
        ? await rpc<number>(deps.supabase, "mm_quote_save", { p_manual_id: manual.id, p_rows: found })
        : 0;
      // The values the page gave no line for: one try used, so they are asked at most twice.
      await rpc<number>(deps.supabase, "mm_quote_mark_tried", { p_manual_id: manual.id, p_page_no: pageNo });
      result.pages += 1;
      result.values += Number(saved ?? 0);
    } catch (err) {
      console.error("[maintenance-manual-quotes] page failed", manual.id, pageNo, err instanceof Error ? err.message : String(err));
      result.failed += 1;
    }
  }
  return result;
}
