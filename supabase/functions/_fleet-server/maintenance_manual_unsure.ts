/**
 * 6 Dec 2026 — "unsure" values settle themselves with a second read.
 *
 * A value the first reader marked "uncertain" waits, because under the owner's rule a page that may have been read
 * wrong is a real reason to wait. This pass reads that page again with the OTHER reader, a couple of pages a minute:
 *   - the second reader prints the same figure -> `mm_unsure_confirm` marks the value likely and asks for its book to be
 *     decided again (the worker's own rule then puts it live through its usual tests);
 *   - it prints a different figure or nothing   -> the answer is saved (`mm_second_read_save`) and the value keeps
 *     waiting for a person, who sees both readings.
 * The try is counted BEFORE the page is read, so a run that dies still counts; after 3 tries a value is left alone.
 * Only the page's saved one-page copy is read; a page with no copy is skipped (the whole book is never opened).
 */
import { ProviderBlockedError } from "./api_usage_logger.ts";
import { manualPageReadCostUSD } from "./api_pricing.ts";
import {
  classify,
  type DecideDeps,
  manualOf,
  otherReader,
  pageReaderOf,
  secondReadMatch,
} from "./maintenance_manual_decide.ts";
import type { ManualReaderName } from "./maintenance_manual_settings.ts";
import { buildSpecsPagePrompt, parseSpecsPage } from "./maintenance_manual_specs_prompt.ts";

/** Pages read again per worker run: a few a minute, never a walk of the library. */
export const UNSURE_PAGES_PER_RUN = 2;
/** A page is only started with this much time left (one read plus the saves). */
export const UNSURE_MIN_PAGE_MS = 20_000;

export type UnsureDeps = Pick<
  DecideDeps,
  "supabase" | "model" | "readPage" | "pagePdf" | "checkGuardsFor" | "noteSecondReadSpend" | "pageAboveText"
>;

export type UnsureResult = {
  pagesRead: number;
  confirmed: number;
  disagreed: number;
  skipped: number;
  pagesLeft: number;
  stopped: string | null;
};

async function rpc<T>(deps: UnsureDeps, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await deps.supabase.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message ?? String(error)}`);
  return data as T;
}

export async function runUnsurePass(
  deps: UnsureDeps,
  opts: { defaultReader: ManualReaderName; deadline: number; pages?: number; now?: () => number },
): Promise<UnsureResult> {
  const now = opts.now ?? (() => Date.now());
  const result: UnsureResult = { pagesRead: 0, confirmed: 0, disagreed: 0, skipped: 0, pagesLeft: 0, stopped: null };

  const due = await rpc<Array<Record<string, unknown>>>(deps, "mm_unsure_pages", {
    p_limit: Math.max(1, Math.min(opts.pages ?? UNSURE_PAGES_PER_RUN, 10)),
  });
  const pages = (Array.isArray(due) ? due : []).map((row) => ({
    manualId: String(row.manual_id ?? ""),
    pageNo: Number(row.evidence_page ?? 0),
    specIds: Array.isArray(row.spec_ids) ? (row.spec_ids as unknown[]).map(String) : [],
    left: Number(row.pages_left ?? 0),
  })).filter((p) => p.manualId && p.pageNo >= 1 && p.specIds.length);
  result.pagesLeft = pages.length ? pages[0].left : 0;

  for (const page of pages) {
    if (opts.deadline - now() < UNSURE_MIN_PAGE_MS) {
      result.stopped = "time";
      break;
    }
    const pageReader = await pageReaderOf(deps.supabase, page.manualId, page.pageNo).catch(() => null);
    const reader = otherReader(pageReader, opts.defaultReader);
    try {
      await deps.checkGuardsFor(reader);
    } catch (err) {
      if (err instanceof ProviderBlockedError) {
        result.stopped = "budget";
        break;
      }
      throw err;
    }

    // Counted BEFORE the read: a run that dies here still counts, so one page can never block the line.
    await rpc(deps, "mm_unsure_try_add", { p_spec_ids: page.specIds, p_note: null });

    const manual = await manualOf(deps.supabase, page.manualId);
    if (!manual) {
      result.skipped += page.specIds.length;
      continue;
    }

    let parsed: ReturnType<typeof parseSpecsPage>;
    try {
      const pdf = await deps.pagePdf(manual, page.pageNo);
      const pageAbove = deps.pageAboveText ? await deps.pageAboveText(manual, page.pageNo).catch(() => "") : "";
      const raw = await deps.readPage(reader, {
        model: deps.model,
        prompt: buildSpecsPagePrompt({ pageNo: page.pageNo, manualTitle: manual.title, market: manual.market, pageAbove }),
        pdfBytes: pdf,
        pageNo: page.pageNo,
      });
      parsed = parseSpecsPage(raw);
      result.pagesRead += 1;
      if (deps.noteSecondReadSpend) {
        await deps.noteSecondReadSpend(reader, manualPageReadCostUSD(1))
          .catch((err) => console.error("[maintenance-manual-unsure] spend not noted", err));
      }
    } catch (err) {
      if (err instanceof ProviderBlockedError) {
        result.stopped = "budget";
        break;
      }
      // No saved copy, or the read failed: the try is already counted; the next run moves on after 3.
      console.error("[maintenance-manual-unsure] page not read", err);
      result.skipped += page.specIds.length;
      continue;
    }

    for (const specId of page.specIds) {
      try {
        // The value's own item (key, label, printed remark), worked out by the decide rule itself for this one row.
        const [row] = await classify(deps as DecideDeps, { specId });
        if (!row) {
          result.skipped += 1;
          continue;
        }
        const match = secondReadMatch(parsed.rows, row.kind, row.spec_key, row.value_text, row);
        if (match?.agrees) {
          const ok = await rpc<boolean>(deps, "mm_unsure_confirm", {
            p_spec_id: specId,
            p_reader: reader,
            p_value: match.value,
            p_unit: match.unit,
          });
          if (ok) result.confirmed += 1;
          else result.skipped += 1;
        } else {
          await rpc(deps, "mm_second_read_save", {
            p_spec_id: specId,
            p_reader: reader,
            p_value: match?.value ?? null,
            p_unit: match?.unit ?? null,
            p_agrees: false,
          });
          result.disagreed += 1;
        }
      } catch (err) {
        console.error("[maintenance-manual-unsure] value not saved", err);
        result.skipped += 1;
      }
    }
  }
  return result;
}
