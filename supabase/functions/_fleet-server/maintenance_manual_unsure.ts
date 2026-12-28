/**
 * 6 Dec 2026 — "unsure" values settle themselves with a second read.
 *
 * A value the first reader found hard to read waits, because under the owner's rule a page that may have been read
 * wrong is a real reason to wait. (6 Dec A5: `mm_unsure_pages` picks only those — "uncertain" values Roam could not
 * place are not a reading doubt.) This pass reads that page again with the OTHER reader, a couple of pages a minute:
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
  decideValueText,
  type DecideDeps,
  manualOf,
  otherReader,
  pageReaderOf,
  secondReadMatch,
} from "./maintenance_manual_decide.ts";
import { bulbPosition } from "./bulb_position.ts";
import { specValueCore } from "./manual_placement.ts";
import { conditionRemark, specLabelFor } from "./maintenance_manual_item.ts";
import type { ManualReaderName } from "./maintenance_manual_settings.ts";
import {
  buildSpecsPagePrompt,
  parseSpecsPage,
  type ParsedSpecRow,
  specKeyFor,
} from "./maintenance_manual_specs_prompt.ts";

/** The oil grades printed in a text ("0W-8", "5W30"), upper-case and with the dash. */
function viscosities(text: string): string[] {
  return [...String(text ?? "").toUpperCase().matchAll(/\b(\d{1,2})\s*W\s*-?\s*(\d{1,2})\b/g)].map((m) => `${m[1]}W-${m[2]}`);
}

type MatchRow = { kind: string; spec_key: string; value_text: string; spec_label?: string | null; applies_note?: string | null; tyre_size?: string | null };

/**
 * 6 Dec: what the second reader said about ONE unsure value.
 *   agree     - it printed the same figure for this item (strict), or the same figure for the same item key on the page
 *               (its label / remark worded differently: "4WD, wide body" vs "Wide body 4WD"), or the same oil grade
 *               ("0W-8" vs "JASO GLV-1 0W-8").
 *   disagree  - it printed this very item (same label and remark) with a different figure, and no line of the page
 *               for this item key prints this figure.
 *   not_found - it printed nothing that is clearly this item: NOT a disagreement, nothing is saved.
 */
export function unsureMatch(
  rows: ParsedSpecRow[],
  row: MatchRow,
): { verdict: "agree" | "disagree" | "not_found"; value: string | null; unit: string | null } {
  const strict = secondReadMatch(rows, row.kind, row.spec_key, row.value_text, row);
  if (strict?.agrees) return { verdict: "agree", value: strict.value, unit: strict.unit };

  // The same item key on the page, each line compared under its OWN label and remark, so only the figure decides.
  const sameKey = rows.filter((r) => {
    if (r.kind !== row.kind) return false;
    const key = r.kind === "bulb" ? (bulbPosition(r.key, r.appliesTo) ?? r.key) : specKeyFor(r.kind, r.key, r.appliesTo).key;
    return key === row.spec_key;
  });
  for (const r of sameKey) {
    const loose = secondReadMatch([r], row.kind, row.spec_key, row.value_text, {
      spec_label: specLabelFor(r.kind, r.key, r.appliesTo, r.value),
      applies_note: conditionRemark(r.kind, r.appliesTo, r.value),
      tyre_size: row.tyre_size,
    });
    if (loose?.agrees) return { verdict: "agree", value: loose.value, unit: loose.unit };
    // An oil grade printed with or without its maker / standard words is the same grade when the grade itself matches.
    if (loose && /_grade$/.test(row.spec_key)) {
      const mine = viscosities(row.value_text);
      const theirs = viscosities(loose.value);
      if (mine.length && theirs.length && mine[0] === theirs[0]) return { verdict: "agree", value: loose.value, unit: loose.unit };
    }
  }

  if (strict && !strict.agrees) return { verdict: "disagree", value: strict.value, unit: strict.unit };
  return { verdict: "not_found", value: null, unit: null };
}

/**
 * Batch C4 (T/M): the first reader sometimes cuts the book's gearbox word off - "T/M" or "T車" for the page's A/T車 /
 * M/T車. The rule never guesses a gearbox from that. The page is read again, and the line of the SAME item with the SAME
 * figure whose words name the gearbox in full gives this value its words. Keep in step with private.mm_cut_gearbox
 * (SQL, migration 20261206180248).
 */
export const CUT_GEARBOX = /(?:^|[^A-Za-zＡ-Ｚａ-ｚ/／])T\s*[/／]\s*M(?![A-Za-z])|(?:^|[^AMＡＭ/／])T車/i;
const FULL_GEARBOX = /\b(?:A\s*\/\s*T|M\s*\/\s*T|AT|MT|CVT|automatic|manual)\b|[AMＡＭ]\s*[/／]\s*T\s*車|オートマ|マニュアル/i;

/** The second reader's words for this value when they name its gearbox in full and only one line fits; else null. */
export function fullGearboxWords(
  rows: ParsedSpecRow[],
  row: { kind: string; spec_key: string; value_text: string },
): string | null {
  const core = specValueCore(row.kind, row.spec_key, { value: row.value_text });
  if (!core) return null;
  const words = new Set<string>();
  for (const r of rows) {
    if (r.kind !== row.kind) continue;
    const key = r.kind === "bulb" ? (bulbPosition(r.key, r.appliesTo) ?? r.key) : specKeyFor(r.kind, r.key, r.appliesTo).key;
    if (key !== row.spec_key) continue;
    if (specValueCore(r.kind, row.spec_key, { value: decideValueText(r.kind, r.value) }) !== core) continue;
    const w = String(r.appliesTo ?? "").trim();
    if (!w || CUT_GEARBOX.test(w) || !FULL_GEARBOX.test(w)) continue;
    words.add(w);
  }
  return words.size === 1 ? [...words][0] : null;
}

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
  /** The second reader printed nothing that is clearly this item (nothing saved; not a disagreement). */
  notFound: number;
  /** Batch C4 (T/M): values whose cut-off gearbox word the second reader printed in full. */
  wordsFixed: number;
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
  const result: UnsureResult = { pagesRead: 0, confirmed: 0, disagreed: 0, notFound: 0, wordsFixed: 0, skipped: 0, pagesLeft: 0, stopped: null };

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
        await deps.noteSecondReadSpend(reader, manualPageReadCostUSD(1, reader))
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
        // Batch C4 (T/M): the database takes these words only when this value's own words are cut off.
        const words = fullGearboxWords(parsed.rows, row);
        if (words) {
          const fixed = await rpc<boolean>(deps, "mm_spec_words_fix", { p_spec_id: specId, p_reader: reader, p_applies_to: words });
          if (fixed) {
            result.wordsFixed += 1;
            continue;
          }
        }
        const match = unsureMatch(parsed.rows, row);
        if (match.verdict === "agree") {
          const ok = await rpc<boolean>(deps, "mm_unsure_confirm", {
            p_spec_id: specId,
            p_reader: reader,
            p_value: match.value,
            p_unit: match.unit,
          });
          if (ok) result.confirmed += 1;
          else result.skipped += 1;
        } else if (match.verdict === "not_found") {
          // Not a disagreement: nothing is saved. The try is counted; after 3 the value is left for a person as it was.
          const lines = parsed.rows.filter((r) => r.kind === row.kind).map((r) => `${r.key}|${r.appliesTo ?? ""}`).slice(0, 12);
          console.log("[maintenance-manual-unsure] not found " + JSON.stringify({ specId, key: row.spec_key, value: row.value_text, label: row.spec_label, note: row.applies_note, lines }));
          result.notFound += 1;
        } else {
          await rpc(deps, "mm_second_read_save", {
            p_spec_id: specId,
            p_reader: reader,
            p_value: match.value,
            p_unit: match.unit,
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
