/**
 * Step 3 (docs/manuals-self-running-audit.md): the decide step, G1 + G7. Step 4e rewrote what "proved" means: the
 * maker's book is the only source of truth.
 *
 * Roam puts a waiting value live by itself only when the database says it is proved:
 *   (a) placed and proved, (b) no clash from this or another book and no newer edition,
 *   (c) a second book prints the same figure for the same car, or the catalogue already holds it, or the OTHER reader
 *       read the same value on the same page (G7). Inside or outside Roam's own normal range makes no difference: the
 *       range is information, never a reason to wait.
 *
 * The decision itself is one read-only SQL function (`mm_decide_classify` / `mm_decide_spec_row` /
 * `mm_decide_reasons`), so the dry run, the worker, "Run on everything waiting" and "Do the second reads" all ask the
 * same question. This module only does what SQL cannot: it calls the other reader for the rows that need a second read,
 * stores that answer on the row (so a page is never paid for twice), and writes an approval through the ONE existing
 * writer, `maintenance_manual_spec_approve`, with the test and the run stamped on it.
 *
 * The switch is `auto_approve` in maintenance_manual:settings (default off), read by the callers. A paused provider
 * stops the step; it never approves the value that needed the read.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { checkProviderGuards, ProviderBlockedError } from "./api_usage_logger.ts";
import { manualPageReadCostUSD } from "./api_pricing.ts";
import { bulbPosition } from "./bulb_position.ts";
import {
  bulbValuesAgree,
  conditionRemark,
  fluidValuesAgree,
  labelText,
  specLabelFor,
  specLabelKey,
  tyreSizeText,
} from "./maintenance_manual_item.ts";
import { proveCarsFromBook } from "./maintenance_manual_cars.ts";
import type { ManualReaderName } from "./maintenance_manual_settings.ts";
import {
  buildCheckRowsPrompt,
  CHECK_MAX_ROWS,
  type CheckRow,
  emptyAnswer,
  parseCheckRowsAnswer,
} from "./maintenance_manual_check_rows.ts";
import {
  specKeyFor,
  specValueCore,
  type ParsedSpecRow,
} from "./maintenance_manual_specs_prompt.ts";

/**
 * Pages read by the second reader for ONE book, when the caller does not say otherwise. Step 4e: the worker no longer
 * caps at all (it reads every page the book needs, inside its time budget, and carries the rest over); this number is
 * only what a single-book admin call asks for.
 */
export const DECIDE_MAX_SECOND_READS = 6;
/** The decide step inside a worker run stops here, so the run stays inside the edge function's time budget. */
export const DECIDE_BUDGET_MS = 20_000;
/** How many waiting rows one bulk call decides. */
export const DECIDE_BATCH_ROWS = 40;
/**
 * R3-06: how many books one "Run on everything waiting" call decides. The measured cost is ~175 ms of database work
 * per book after the classify fix, so 3 books is well under a second of database time a call; the walk takes 550/3
 * calls instead of 550/20, paced (see DECIDE_WALK_PAUSE_MS). Start at 3 and only raise it with a measured run.
 */
export const DECIDE_WALK_BOOKS = 3;
/** The screen waits this long between two walk calls, so the database is never handed back-to-back batches. */
export const DECIDE_WALK_PAUSE_MS = 4_000;
/** The dry run walks the waiting rows in batches and stops starting a new batch after this long. */
export const DRY_RUN_BUDGET_MS = 60_000;
/** Values the dry run classifies per database call (each call must finish well inside the 30 s statement limit). */
export const DRY_RUN_BATCH_ROWS = 40;
/**
 * Step 4e: how many books one "Do the second reads" call takes, and how many pages it may pay for in that call.
 */
export const SECOND_READ_BOOKS = 3;
export const SECOND_READ_PAGES_PER_CALL = 12;
/**
 * Step 6 item 1 (docs/manuals-self-running-audit.md §5): how many books the worker decides by itself in one run, and
 * the most values ONE book may decide in one call. Start at 3 a minute. The walk's own measured cost is ~175 ms of
 * database work per book (R3-06, 4 Dec), and each book is one small call behind the ONE decide lock the walk also
 * takes, so a worker run can never add more than ~0.5 s of database time and can never run beside the walk. Measure
 * the live cost (SET track_functions='all' + pg_stat_get_xact_function_total_time, §6 of the audit doc) before
 * raising either number.
 */
export const DECIDE_SELF_BOOKS = 3;
export const DECIDE_SELF_ROWS = 200;
/**
 * 4 Dec: how long one second-read page may take. The call's own budget (DECIDE_BUDGET_MS / the route's 25 s) is only
 * checked BEFORE a page starts, so the worst call is ~25 s + one read + apply: 25 + 90 + a few s stays under the edge
 * gateway's 150 s. Gemini measured 14–45 s+ on specs pages (4 of 6 cut off at the worker's 45 s).
 */
export const SECOND_READ_TIMEOUT_MS = 90_000;

export type DecideManual = {
  id: string;
  title: string;
  market: string;
  fileKey: string;
  pageOffset: number;
};

/** One row of public.mm_decide_classify. */
export type DecideRow = {
  spec_row_id: string;
  manual_id: string;
  kind: string;
  spec_key: string;
  value_text: string;
  evidence_page: number;
  verdict: "approve" | "wait" | "second_read" | "third_read";
  test: string | null;
  code: string | null;
  needs_second_read: boolean;
  /** Step D (D-3): this value is waiting for its THIRD read (the two readers did not agree). */
  needs_third_read?: boolean;
  /** Step D (D-2): the item's own label and printed remark, so a second / third read compares the same item only. */
  spec_label?: string | null;
  applies_note?: string | null;
  tyre_size?: string | null;
  /** Step 5c item 1: this value is decided already (an older edition, or the same lamp printed twice). */
  set_aside: boolean;
  /** Step 5c items 1-2: 'newer_edition' | 'duplicate' | null — the fixed type the screens count. */
  set_aside_kind: string | null;
  /** Step 5c item 3: the cars a newer edition decides for — evidence only, never written to a car. */
  newer_edition_car_ids: string[];
};

export type DecideDeps = {
  supabase: SupabaseClient;
  model: string;
  /** One page read with one named reader; returns the model's raw JSON. */
  readPage: (reader: ManualReaderName, input: {
    model: string;
    prompt: string;
    pdfBytes: Uint8Array;
    pageNo: number;
    /** Step D (D-3): the third read is the page's PICTURE. */
    picture?: boolean;
  }) => Promise<unknown>;
  /** The one-page PDF of a stored book (the callers cut it out of the R2 file; tests pass bytes). */
  pagePdf: (manual: DecideManual, pageNo: number) => Promise<Uint8Array>;
  /** Shared provider guards: kill switch, monthly / daily budget. */
  checkGuardsFor: (reader: ManualReaderName) => Promise<void>;
  /**
   * Step 6 items 3-4: one page read a second time adds its price here, so the health card can say what today's second
   * reads cost without summing provider rows. Best effort: omitted by a caller that does not track it.
   */
  noteSecondReadSpend?: (provider: ManualReaderName, usd: number) => Promise<void>;
  /** BU-ENG-58's page-above context, best effort. Omitted: the prompt carries no page above. */
  pageAboveText?: (manual: DecideManual, pageNo: number) => Promise<string>;
  maxSecondReads?: number;
  budgetMs?: number;
  now?: () => Date;
};

export type DecideCounts = {
  approved: number;
  /** Values that wait for a person — Step 5c: a set-aside value is never counted here. */
  waited: number;
  secondReads: number;
  secondReadsNeeded: number;
  /** Step 5c item 1: values decided already (an older edition, or the same lamp printed twice). */
  setAside: number;
  stopped: string | null;
};

const ZERO: DecideCounts = { approved: 0, waited: 0, secondReads: 0, secondReadsNeeded: 0, setAside: 0, stopped: null };

function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/* ----------------------------------------------------------------------------------------------------------------
 * Comparing a value the same way the database does (private.mm_spec_value_text + private.mm_spec_value_core)
 * -------------------------------------------------------------------------------------------------------------- */

/** What the database compares: a tyre is size + printed pressure, a bulb is its bulb number, everything else its
 * printed value. Keep in step with private.mm_spec_value_text. */
export function decideValueText(kind: string, value: unknown): string {
  const v = (value ?? {}) as Record<string, unknown>;
  const str = (x: unknown) => (x == null ? "" : String(x).trim());
  if (kind === "tyre") return [str(v.size), str(v.pressure_kpa)].filter(Boolean).join(" ");
  // R4e-04: a bulb is its bulb number AND its watts, the way private.mm_bulb_value_text writes it ("H16 19"). This
  // used to be the bulb number alone, so no bulb with watts could ever agree with the database's text.
  if (kind === "bulb") {
    const watts = str(v.wattage_w ?? v.watts).replace(/\s*[wW]$/, "").trim();
    return [str(v.bulb_ref), watts].filter(Boolean).join(" ");
  }
  return str(v.value);
}

/**
 * R4e-04: a tyre agrees when the size and the printed pressure agree. The load / speed letters ("91H", "106/104L LT")
 * are not part of the size: one reader puts them in the size, the other in their own field, so they are left out.
 * Returns null when no tyre size can be found in the text.
 */
export function tyreCompareKey(text: string): { size: string; pressure: string | null } | null {
  const t = String(text ?? "").toUpperCase().replace(/\s+/g, " ").trim();
  // 7 Dec: a van / truck size often has no aspect ratio ("165R13", "195R14C"); that is a size too.
  const m = t.match(/\b(T?\d{3})\s*\/\s*(\d{2})\s*(ZR|R|D)?\s*(\d{2}(?:\.\d)?)\b/) ??
    t.match(/\b(\d{3})()\s*(R|D)\s*(\d{2})(?=C?\b)/);
  if (!m) return null;
  const size = m[2] ? `${m[1]}/${m[2]}${m[3] ?? "R"}${m[4]}` : `${m[1]}${m[3]}${m[4]}`;
  const rest = t.slice((m.index ?? 0) + m[0].length);
  // The pressure is the last plain 3-digit number (kPa) after the size; a load index like "91" or "106/104" is not.
  const pressures = [...rest.matchAll(/(?:^|\s)(\d{3})(?=\s|$)/g)].map((x) => x[1]);
  return { size, pressure: pressures.length ? pressures[pressures.length - 1] : null };
}

function tyresAgree(a: string, b: string): boolean {
  const x = tyreCompareKey(a);
  const y = tyreCompareKey(b);
  if (!x || !y || x.size !== y.size) return false;
  // A pressure printed by only one of the two reads does not make them disagree; two different pressures do.
  return x.pressure == null || y.pressure == null || x.pressure === y.pressure;
}

/**
 * Two printed values agree, compared the one way their kind is compared: a tyre by size + pressure, a bulb by reference +
 * watts, a fluid by core or type word + product code, everything else by its core. Shared by the page read and the
 * row check (7 Dec), so "agrees" means one thing.
 */
export function valuesAgree(kind: string, specKey: string, mine: string, theirs: string, mineCore?: string): boolean {
  const wanted = mineCore ?? decideCore(kind, specKey, mine);
  if (kind === "tyre") return tyresAgree(mine, theirs);
  if (kind === "bulb") return bulbValuesAgree(mine, theirs);
  if (kind === "fluid") return decideCore(kind, specKey, theirs) === wanted || fluidValuesAgree(mine, theirs, specKey);
  return decideCore(kind, specKey, theirs) === wanted;
}

/** The value's core, compared by the shared rule (S3): a grade is its grade, a number its number. */
export function decideCore(kind: string, key: string, valueText: string): string {
  return specValueCore(kind, key, { value: valueText });
}

/* ----------------------------------------------------------------------------------------------------------------
 * Step 5b item 1: the fuel an engine family already proves
 * -------------------------------------------------------------------------------------------------------------- */

/** An engine code as both sides compare it: lower case, letters and digits only ("1NZ-FE" and "1nz fe" are one). */
export function compactEngineCode(code: string | null | undefined): string {
  return String(code ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Step 5b item 1 (docs/manuals-self-running-audit.md §5): the fuel to fill an EMPTY `engine_type` with, from the engine
 * family the car's engine code names. One family must match the car's code EXACTLY (dashes and case ignored) and that
 * family must print a fuel: two families on one code, or none, answer null. The code alone is never read as a fuel
 * ("1KD" says nothing about diesel) — only what Dominion already holds for that engine.
 *
 * Keep in step with public.mm_car_engine_type_from_family in
 * supabase/migrations/*_mm_step5b_condition_words.sql.
 */
export function engineTypeFromFamily(
  carEngineCode: string | null | undefined,
  families: readonly { code?: string | null; fuelType?: string | null }[],
): string | null {
  const mine = compactEngineCode(carEngineCode);
  if (!mine) return null;
  const matches = families.filter((f) => compactEngineCode(f.code) === mine);
  if (matches.length !== 1) return null;
  const fuel = String(matches[0].fuelType ?? "").trim();
  return fuel === "" ? null : fuel.slice(0, 60);
}

/**
 * Step 5b item 1, for the whole library of cars: every car with no `engine_type` whose engine code is exactly one
 * engine family's takes that family's fuel, through the one writer (`mm_car_engine_type_set`), stamped
 * `engine_family` and logged. Best effort, like the book's own proofs above: a failure never stops the decision.
 */
export async function fillEngineTypesFromFamilies(
  supabase: SupabaseClient,
  actor: string | null = null,
): Promise<number> {
  const data = await rpc<number>(supabase, "mm_fill_engine_types_from_families", { p_actor: actor });
  return num(data);
}

/** Which reader did NOT read the page: the other one, so the two answers are independent. */
export function otherReader(reader: string | null | undefined, fallback: ManualReaderName): ManualReaderName {
  const r = String(reader ?? "").trim().toLowerCase();
  if (r === "gemini") return "deepseek";
  if (r === "deepseek") return "gemini";
  return fallback === "gemini" ? "deepseek" : "gemini";
}

/**
 * The shared provider guards for one of the two manual readers. `checkProviderGuards` is typed for the pricing table's
 * providers; the reader names are the keys the guards already use at run time, so this is the one cast.
 */
export function manualProviderGuards(reader: ManualReaderName): Promise<void> {
  return checkProviderGuards(reader as unknown as Parameters<typeof checkProviderGuards>[0]);
}

/**
 * What the other reader answered for THIS item on this page. Step D (D-2) makes the comparison like with like:
 *   - the same resolved key;
 *   - the same label and the same printed remark, read with the Step C helpers (`mm_spec_label_for` /
 *     `mm_condition_remark`), never the raw text;
 *   - for a tyre, the SAME size. A row for another size in the same table (205/60R15 next to 195/65R15) is not "the
 *     other answer"; the base battery row is not the row for the version with the door-mirror turn signal.
 *
 * The value is compared after the one normaliser its kind has: a bulb by reference + watts ("55/60" = "60/55"), a
 * fluid by type word + product code (D-4), a tyre by size + pressure, everything else by its core.
 *
 * Null means the other reader printed no row for this item at all ("not found", D-2) — never a disagreement.
 */
export function secondReadMatch(
  rows: ParsedSpecRow[],
  kind: string,
  specKey: string,
  valueText: string,
  identity: { spec_label?: string | null; applies_note?: string | null; tyre_size?: string | null } = {},
): { value: string; unit: string | null; agrees: boolean } | null {
  const wantedCore = decideCore(kind, specKey, valueText);
  // The row's own size, as a size only: the stored size may have been printed with its load index ("195/65R15 91H").
  const wantedSize = (tyreSizeText(valueText) ?? tyreSizeText(identity.tyre_size) ?? "").toUpperCase();
  // 7 Dec 2026: the same words in another order or spelling are the same row ("Long van, Super GL, light load" =
  // "Super GL long van (light load)"). Compared by the clash check's own word key; different words stay different.
  const sameText = (a: string | null | undefined, b: string | null | undefined) =>
    labelText(a) === labelText(b) || (specLabelKey(a) != null && specLabelKey(a) === specLabelKey(b));
  let different: { value: string; unit: string | null; agrees: boolean } | null = null;

  for (const row of rows) {
    if (row.kind !== kind) continue;
    // R4e-04: the database keys a bulb by its position code ("rear_turn_signal"), not by the printed lamp name, so the
    // other reader's lamp name is mapped the same way before it is compared.
    const key = row.kind === "bulb"
      ? (bulbPosition(row.key, row.appliesTo) ?? row.key)
      : specKeyFor(row.kind, row.key, row.appliesTo).key;
    if (key !== specKey) continue;

    const text = decideValueText(row.kind, row.value);

    // D-2 tyres: another size's row is a different item, not a different answer.
    if (kind === "tyre") {
      const size = tyreSizeText(text);
      if (!size || !wantedSize || size !== wantedSize) continue;
    }

    // D-2 (Step C): the same item's label and printed remark. "with door mirror turn signal" is not the base row.
    if (!sameText(specLabelFor(row.kind, row.key, row.appliesTo, row.value), identity.spec_label)) continue;
    if (!sameText(conditionRemark(row.kind, row.appliesTo, row.value), identity.applies_note)) continue;

    const unit = row.kind === "tyre" ? "kPa" : String((row.value as Record<string, unknown>)?.unit ?? "").trim() || null;
    const same = valuesAgree(kind, specKey, valueText, text, wantedCore);
    if (same) return { value: text, unit, agrees: true };
    if (!different) different = { value: text, unit, agrees: false };
  }
  return different;
}

/**
 * 7 Dec 2026: what the checker printed for ONE asked row (its answer comes back under the row's number), compared the
 * one way its kind is compared. Null = the checker says the page does not print that row ("not found", never a
 * disagreement). A tyre answer with no size of its own is the asked size (the table row was named by it).
 */
export function checkAnswerMatch(
  row: Pick<DecideRow, "kind" | "spec_key" | "value_text">,
  asked: Pick<CheckRow, "tyreSize">,
  answer: Record<string, unknown> | null | undefined,
): { value: string; unit: string | null; agrees: boolean } | null {
  if (emptyAnswer(answer)) return null;
  const value = { ...(answer as Record<string, unknown>) };
  // 7 Dec review: a tyre row is checked by its pressure. The size was handed to the checker, so an answer without a
  // pressure of its own proves nothing ("not found", never an agreement).
  if (row.kind === "tyre" && !/\d/.test(String(value.pressure_kpa ?? ""))) return null;
  if (row.kind === "tyre" && !String(value.size ?? "").trim() && asked.tyreSize) value.size = asked.tyreSize;
  const text = decideValueText(row.kind, value);
  if (!text) return null;
  const unit = row.kind === "tyre" ? "kPa" : String(value.unit ?? "").trim() || null;
  return { value: text, unit, agrees: valuesAgree(row.kind, row.spec_key, row.value_text, text) };
}

/* ----------------------------------------------------------------------------------------------------------------
 * Database
 * -------------------------------------------------------------------------------------------------------------- */

async function rpc<T>(supabase: SupabaseClient, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message ?? String(error)}`);
  return data as T;
}

/* ----------------------------------------------------------------------------------------------------------------
 * The second read (G7)
 * -------------------------------------------------------------------------------------------------------------- */

type PageGroup = { manualId: string; pageNo: number; rows: DecideRow[]; read: "second" | "third" };

/**
 * Step D (D-3): a page is read once for the second answers and once for the third ones, because they are two different
 * reads (a third read is DeepSeek on the picture). Rows of one page normally need the same read; a page that holds both
 * is read twice on purpose.
 */
function groupByPage(rows: DecideRow[]): PageGroup[] {
  const groups = new Map<string, PageGroup>();
  for (const row of rows) {
    const read = row.verdict === "third_read" ? "third" : "second";
    const id = `${row.manual_id}\u0000${row.evidence_page}\u0000${read}`;
    const group = groups.get(id);
    if (group) group.rows.push(row);
    else groups.set(id, { manualId: row.manual_id, pageNo: Number(row.evidence_page), rows: [row], read });
  }
  // 7 Dec review: the checker is asked about at most CHECK_MAX_ROWS rows at once, so a bigger page is asked in parts;
  // a row past the cut would otherwise be saved as "not found" without ever being asked.
  return [...groups.values()].flatMap((group) => {
    if (group.rows.length <= CHECK_MAX_ROWS) return [group];
    const parts: PageGroup[] = [];
    for (let i = 0; i < group.rows.length; i += CHECK_MAX_ROWS) {
      parts.push({ ...group, rows: group.rows.slice(i, i + CHECK_MAX_ROWS) });
    }
    return parts;
  });
}

/**
 * Reads each page with the reader that did NOT make those rows and saves its answer on every row of the page. Step D
 * (D-3): a row whose two readers did not agree is read a THIRD time — DeepSeek on the page's picture — and that answer
 * is saved on its own field. It does NOT approve: the next apply (public.mm_decide_apply_book, one transaction) asks
 * the decision again and writes what the agreeing reads proved, so one lock covers one book's writes.
 *
 * Returns how many pages were actually read (a page that failed is not counted and stays waiting for the next call).
 */
async function runSecondReads(
  deps: DecideDeps,
  pending: DecideRow[],
  opts: { runId: string | null; defaultReader: ManualReaderName; counts: DecideCounts; deadline: number; maxSecondReads: number },
): Promise<number> {
  if (!pending.length) return 0;
  const groups = groupByPage(pending);
  let reads = 0;

  for (const group of groups) {
    if (reads >= opts.maxSecondReads) {
      opts.counts.stopped = opts.counts.stopped ?? "second_read_cap";
      break;
    }
    if (Date.now() > opts.deadline) {
      opts.counts.stopped = opts.counts.stopped ?? "time";
      break;
    }
    // A page whose job records no reader (read before the reader was recorded) is checked by the reader that is NOT
    // the one configured now. Step D (D-3): a third read is always DeepSeek on the picture.
    const pageReader = await pageReaderOf(deps.supabase, group.manualId, group.pageNo).catch(() => null);
    const reader = group.read === "third" ? "deepseek" : otherReader(pageReader, opts.defaultReader);

    // 7 Dec 2026: the checker is asked about THIS page's rows by their own words, numbered; it never sees Roam's figure.
    const checkRows: CheckRow[] = group.rows.map((row, i) => ({
      n: i + 1,
      kind: row.kind,
      specKey: row.spec_key,
      words: row.applies_note?.trim() || row.spec_label?.trim() || null,
      tyreSize: row.kind === "tyre" ? (tyreSizeText(row.value_text) ?? row.tyre_size ?? null) : null,
    }));
    let answers: Map<number, Record<string, unknown> | null>;
    try {
      await deps.checkGuardsFor(reader);
    } catch (err) {
      if (err instanceof ProviderBlockedError) {
        opts.counts.stopped = "budget";
        return reads;
      }
      throw err;
    }

    const manual = await manualOf(deps.supabase, group.manualId);
    if (!manual) continue;
    try {
      const pagePdf = await deps.pagePdf(manual, group.pageNo);
      const prompt = buildCheckRowsPrompt({ pageNo: group.pageNo, manualTitle: manual.title, rows: checkRows });
      const raw = await deps.readPage(reader, {
        model: deps.model,
        prompt,
        pdfBytes: pagePdf,
        pageNo: group.pageNo,
        // Step D (D-3): the third read is DeepSeek on the page's PICTURE, never only its text layer.
        ...(group.read === "third" ? { picture: true } : {}),
      });
      answers = parseCheckRowsAnswer(raw);
      reads += 1;
      // Step 6 items 3-4: one page paid for a second time is added to today's figure for that reader, so the health
      // card never has to sum provider rows. Best effort: a failure here never loses the read.
      if (deps.noteSecondReadSpend) {
        await deps.noteSecondReadSpend(reader, manualPageReadCostUSD(1, reader))
          .catch((err) => console.error("[maintenance-manual-decide] second-read spend not saved", err));
      }
    } catch (err) {
      if (err instanceof ProviderBlockedError) {
        opts.counts.stopped = "budget";
        return reads;
      }
      console.error("[maintenance-manual-decide] second read failed", err);
      continue;
    }

    for (const [i, row] of group.rows.entries()) {
      const match = checkAnswerMatch(row, checkRows[i], answers.get(i + 1));
      const save = {
        p_spec_id: row.spec_row_id,
        p_reader: reader,
        p_value: match?.value ?? null,
        p_unit: match?.unit ?? null,
        p_agrees: match?.agrees === true,
      };
      // Step D (D-3): the third answer is kept on its own field, so the screen can show all three answers. A read that
      // printed no row is saved as "not found" (value NULL), never as a disagreement.
      const rpcName = group.read === "third" ? "mm_third_read_save" : "mm_second_read_save";
      await rpc(deps.supabase, rpcName, save).catch((err) =>
        console.error(`[maintenance-manual-decide] ${group.read} read not saved`, err));
      opts.counts.secondReads += 1;
    }
  }
  return reads;
}

/* ----------------------------------------------------------------------------------------------------------------
 * Queries the runner needs
 * -------------------------------------------------------------------------------------------------------------- */

export async function manualOf(supabase: SupabaseClient, manualId: string): Promise<DecideManual | null> {
  const { data, error } = await supabase
    .from("maintenance_manual")
    .select("id, title, market, file_key, page_offset")
    .eq("id", manualId)
    .maybeSingle();
  if (error) throw new Error(error.message ?? String(error));
  if (!data) return null;
  const row = data as Record<string, unknown>;
  return {
    id: String(row.id),
    title: String(row.title ?? ""),
    market: String(row.market ?? ""),
    fileKey: String(row.file_key ?? ""),
    pageOffset: num(row.page_offset),
  };
}

export async function pageReaderOf(supabase: SupabaseClient, manualId: string, pageNo: number): Promise<string | null> {
  const { data, error } = await supabase
    .from("maintenance_manual_page_job")
    .select("reader")
    .eq("manual_id", manualId)
    .eq("page_no", pageNo)
    .maybeSingle();
  if (error) throw new Error(error.message ?? String(error));
  return data && (data as Record<string, unknown>).reader != null ? String((data as Record<string, unknown>).reader) : null;
}

/** The book's waiting rows, decided in one database call. */
export async function classify(
  deps: DecideDeps,
  opts: { manualId?: string | null; specId?: string | null; after?: string | null; limit?: number | null } = {},
): Promise<DecideRow[]> {
  const data = await rpc<Array<Record<string, unknown>>>(deps.supabase, "mm_decide_classify", {
    p_manual_id: opts.manualId ?? null,
    p_spec_id: opts.specId ?? null,
    p_after: opts.after ?? null,
    p_limit: opts.limit ?? null,
  });
  return (Array.isArray(data) ? data : []).map((row) => ({
    spec_row_id: String(row.spec_row_id),
    manual_id: String(row.manual_id),
    kind: String(row.kind ?? ""),
    spec_key: String(row.spec_key ?? ""),
    value_text: String(row.value_text ?? ""),
    evidence_page: num(row.evidence_page),
    verdict: String(row.verdict ?? "wait") as DecideRow["verdict"],
    test: row.test == null ? null : String(row.test),
    code: row.code == null ? null : String(row.code),
    needs_second_read: row.needs_second_read === true,
    // Step D (D-3): this value still owes its third read (the two readers did not agree).
    needs_third_read: row.needs_third_read === true,
    // Step D (D-2): the item's own label and printed remark, so a read is compared with the SAME item only.
    spec_label: row.spec_label == null ? null : String(row.spec_label),
    applies_note: row.applies_note == null ? null : String(row.applies_note),
    tyre_size: row.tyre_size == null ? null : String(row.tyre_size),
    set_aside: row.set_aside === true,
    set_aside_kind: row.set_aside_kind == null ? null : String(row.set_aside_kind),
    newer_edition_car_ids: Array.isArray(row.newer_edition_car_ids)
      ? (row.newer_edition_car_ids as unknown[]).map(String)
      : [],
  }));
}

/** Starts a decide run (the run id is stamped on every approval so it can be undone). */
export async function startRun(
  deps: DecideDeps,
  opts: { source: "worker" | "bulk" | "manual"; manualId?: string | null; actor?: string | null },
): Promise<string> {
  const data = await rpc<string>(deps.supabase, "mm_decide_run_start", {
    p_mode: "apply",
    p_source: opts.source,
    p_manual_id: opts.manualId ?? null,
    p_created_by: opts.actor ?? null,
  });
  return String(data);
}

export async function finishRun(
  deps: DecideDeps,
  runId: string,
  counts: DecideCounts,
): Promise<void> {
  await rpc(deps.supabase, "mm_decide_run_finish", {
    p_run_id: runId,
    p_approved: counts.approved,
    p_waited: counts.waited,
    p_second_reads: counts.secondReads,
    p_second_reads_needed: counts.secondReadsNeeded,
    p_stopped: counts.stopped,
    // Step 5c item 1: the run says what it set aside, so its summary never calls such a value "waiting".
    p_set_aside: counts.setAside,
  });
}

/* ----------------------------------------------------------------------------------------------------------------
 * The runners
 * -------------------------------------------------------------------------------------------------------------- */

/**
 * Applies the rule for ONE book in one database transaction (public.mm_decide_apply_book): it classifies again, writes
 * every proved value through the one writer, and takes the one decide lock for the whole book. `skipped` is true when
 * another decide (the walk, or another worker) holds the lock; nothing was written then.
 */
export async function applyBook(
  deps: DecideDeps,
  runId: string,
  manualId: string,
  maxRows = 500,
): Promise<{ skipped: boolean; approved: number; waited: number; secondReadsNeeded: number; setAside: number; truncated: boolean }> {
  const data = await rpc<Array<Record<string, unknown>>>(deps.supabase, "mm_decide_apply_book", {
    p_run_id: runId,
    p_manual_id: manualId,
    p_max_rows: maxRows,
  });
  const row = (Array.isArray(data) ? data[0] : data) ?? {};
  return {
    skipped: row.skipped === true,
    approved: num(row.approved),
    waited: num(row.waited),
    secondReadsNeeded: num(row.second_reads_needed),
    // Step 5c item 1: the values this book decided already (an older edition, or the same lamp printed twice).
    setAside: num(row.set_aside),
    // Step 6 item 1: this call stopped inside the book (its row cap or the 20 s cut), so the book is NOT recorded as
    // decided and the next call carries on with it.
    truncated: row.truncated === true,
  };
}

export type WalkBatch = {
  skipped: boolean;
  run_id: string | null;
  books_done: number;
  books_left: number;
  next_after: string | null;
  approved: number;
  waited: number;
  second_reads_needed: number;
  /** Step 5c item 1: values this call decided already (an older edition, or the same lamp printed twice). */
  set_aside: number;
  done: boolean;
};

/**
 * One "Run on everything waiting" call: a FEW books (DECIDE_WALK_BOOKS), one transaction, no model call, behind the one
 * decide lock. The SQL call opens the walk's ONE run on its first call, so a request that skips opens nothing. The
 * screen repeats it with `run_id` + `next_after` until `done`, pausing between calls.
 */
export async function applyWalkBatch(
  deps: DecideDeps,
  opts: { runId?: string | null; after?: string | null; bookLimit?: number; actor?: string | null; rowLimit?: number },
): Promise<WalkBatch> {
  const data = await rpc<Array<Record<string, unknown>>>(deps.supabase, "mm_decide_apply_books", {
    p_run_id: opts.runId ?? null,
    p_after: opts.after ?? null,
    p_book_limit: opts.bookLimit ?? DECIDE_WALK_BOOKS,
    p_row_limit: opts.rowLimit ?? 500,
    p_actor: opts.actor ?? null,
  });
  const row = (Array.isArray(data) ? data[0] : data) ?? {};
  return {
    skipped: row.skipped === true,
    run_id: row.run_id == null ? null : String(row.run_id),
    books_done: num(row.books_done),
    books_left: num(row.books_left),
    next_after: row.next_after == null ? null : String(row.next_after),
    approved: num(row.approved),
    waited: num(row.waited),
    second_reads_needed: num(row.second_reads_needed),
    set_aside: num(row.set_aside),
    done: row.done === true,
  };
}

/**
 * One book: the pages that need a second read are read first (the worker is the runner that may spend a model call),
 * then the WHOLE book is applied in one database transaction behind the one decide lock. The run is opened and closed
 * here unless the caller already has one (the walk); the walk never reads and calls public.mm_decide_apply_books itself.
 */
export async function decideManual(
  deps: DecideDeps,
  opts: {
    manualId: string;
    source: "worker" | "bulk" | "manual";
    defaultReader: ManualReaderName;
    actor?: string | null;
    maxSecondReads?: number;
    deadline?: number;
    /** An open run the caller owns (not the walk: the walk is one SQL call with its own run). */
    runId?: string | null;
  },
): Promise<DecideCounts & { runId: string | null }> {
  // Step 5a: the book proves its cars' markets and engine types, and adds the builds its own 型式 rows print — BEFORE
  // the book is classified, so a car it proves is already there when its waiting values are placed. Best effort: a
  // problem here never stops the decision, and the next minute's run tries again.
  await proveCarsFromBook(deps.supabase, opts.manualId, opts.actor ?? null).catch((err) =>
    console.error("[maintenance-manual-decide] step 5a pass failed", err));

  // Step 5b item 1 (docs/manuals-self-running-audit.md §5): an empty engine_type is filled from the engine family the
  // car's engine code names, so a "Diesel vehicles" figure has a car field to narrow on. It runs before the book is
  // classified for the same reason. Best effort: a problem here never stops the decision.
  await fillEngineTypesFromFamilies(deps.supabase, opts.actor ?? null).catch((err) =>
    console.error("[maintenance-manual-decide] step 5b engine family pass failed", err));

  const rows = await classify(deps, { manualId: opts.manualId, limit: 2000 });
  if (!rows.length && !opts.runId) return { ...ZERO, runId: null };

  const runId = opts.runId ?? await startRun(deps, {
    source: opts.source,
    manualId: opts.manualId,
    actor: opts.actor ?? null,
  });

  const counts: DecideCounts = { ...ZERO };
  const pending = rows.filter((row) => row.verdict === "second_read" || row.verdict === "third_read");
  const maxSecondReads = opts.maxSecondReads ?? deps.maxSecondReads ?? DECIDE_MAX_SECOND_READS;
  const deadline = opts.deadline ?? Date.now() + (deps.budgetMs ?? DECIDE_BUDGET_MS);

  if (pending.length && maxSecondReads > 0) {
    await runSecondReads(deps, pending, {
      runId,
      defaultReader: opts.defaultReader,
      counts,
      deadline,
      maxSecondReads,
    });
  }

  const applied = await applyBook(deps, runId, opts.manualId);
  if (applied.skipped) {
    counts.stopped = counts.stopped ?? "locked";
    counts.secondReadsNeeded = Math.max(counts.secondReadsNeeded, pending.length - counts.secondReads);
  } else {
    // The apply classified the book as it is NOW (after any second read), so its counts are the book's counts.
    counts.approved = applied.approved;
    counts.waited = applied.waited;
    counts.secondReadsNeeded = applied.secondReadsNeeded;
    counts.setAside = applied.setAside;
    // Step 6 item 1: a book this call saw whole is recorded as decided (the same row the walk writes), so the worker's
    // self-decide never decides it again a minute later. A book the call stopped inside is not recorded.
    if (!applied.truncated) {
      await markBookDecided(deps, runId, opts.manualId, counts).catch((err) =>
        console.error("[maintenance-manual-decide] book not recorded as decided", err));
      // 7 Dec: a second read that found nothing or another figure owes a THIRD read, which only the next pass can ask
      // (the apply classifies after the save). The mark above took the book off the queue, so values waited for the
      // picture read for ever (17 books found 7 Dec). Put it back once more — only when this pass read something, so a
      // book whose reads keep failing never spins; the third read is the last read, so this ends.
      if (applied.secondReadsNeeded > 0 && counts.secondReads > 0 && !counts.stopped) {
        await requeueBook(deps, opts.manualId).catch((err) =>
          console.error("[maintenance-manual-decide] book not queued for its third read", err));
      }
    }
  }
  if (opts.runId) {
    // Step 6 item 2: the caller owns this run (the worker's one run a day), so this book's counts are added to it and
    // it is never closed here.
    await addToRun(deps, opts.runId, counts, false).catch((err) =>
      console.error("[maintenance-manual-decide] day run not updated", err));
  } else {
    await finishRun(deps, runId, counts).catch((err) =>
      console.error("[maintenance-manual-decide] run not finished", err));
  }
  return { ...counts, runId };
}

/**
 * Step 6 item 2: today's ONE worker decide run. The first call of the day opens it ("Roam, 4 Dec"); every later call
 * finds it, so the run list and its Undo stay one row a day. A run the owner undid is never reused: the database makes
 * a fresh one for the rest of the day.
 */
export async function runToday(deps: DecideDeps, actor?: string | null): Promise<string> {
  const data = await rpc<string>(deps.supabase, "mm_decide_run_today", { p_created_by: actor ?? null });
  return String(data);
}

/** Records one book as decided (the walk's own row) and clears its "to decide" mark. */
async function markBookDecided(
  deps: DecideDeps,
  runId: string,
  manualId: string,
  counts: DecideCounts,
): Promise<void> {
  await rpc(deps.supabase, "mm_decide_book_mark", {
    p_run_id: runId,
    p_manual_id: manualId,
    p_approved: counts.approved,
    p_waited: counts.waited,
    p_second_reads_needed: counts.secondReadsNeeded,
  });
}

/** 7 Dec: puts a book back on the decide queue (its third reads are still owed). */
async function requeueBook(deps: DecideDeps, manualId: string): Promise<void> {
  const { error } = await deps.supabase
    .from("mm_decide_book_todo")
    .upsert({ manual_id: manualId, wanted_at: new Date().toISOString(), reason: "third read owed" }, { onConflict: "manual_id" });
  if (error) throw new Error(`mm_decide_book_todo: ${error.message ?? String(error)}`);
}

/** Adds one call's counts to an open run; `finish` closes it (the walk's last call). */
export async function addToRun(
  deps: DecideDeps,
  runId: string,
  counts: DecideCounts,
  finish: boolean,
): Promise<void> {
  await rpc(deps.supabase, "mm_decide_run_add", {
    p_run_id: runId,
    p_approved: counts.approved,
    p_waited: counts.waited,
    p_second_reads: counts.secondReads,
    p_second_reads_needed: counts.secondReadsNeeded,
    p_stopped: counts.stopped,
    p_finish: finish,
    p_set_aside: counts.setAside,
  });
}

/** Books whose pages have finished and that no complete decide run has covered: the worker's next decision. */
export async function readyBooks(deps: DecideDeps, limit: number): Promise<string[]> {
  const data = await rpc<Array<Record<string, unknown>>>(deps.supabase, "mm_decide_books_ready", { p_limit: limit });
  return (Array.isArray(data) ? data : []).map((row) => String(row.manual_id)).filter(Boolean);
}

/**
 * The worker's decide step: up to `maxBooks` finished books, inside the run's time budget. A book that still needs a
 * second read stops the walk for this run (the cap was reached) but never blocks the next run.
 *
 * Step 6 item 2: the whole step joins TODAY's one run, so its approvals sit in the same "Roam, 4 Dec" row as the
 * worker's self-decided books and one Undo covers the day. `runId` lets a caller pass the run it already holds.
 */
export async function decideReadyBooks(
  deps: DecideDeps,
  opts: { defaultReader: ManualReaderName; maxBooks?: number; maxSecondReads?: number; deadline?: number; runId?: string | null; actor?: string | null },
): Promise<DecideCounts & { runId: string | null }> {
  const total: DecideCounts = { ...ZERO };
  const deadline = opts.deadline ?? Date.now() + (deps.budgetMs ?? DECIDE_BUDGET_MS);
  const books = await readyBooks(deps, opts.maxBooks ?? 2);
  if (!books.length) return { ...total, runId: opts.runId ?? null };
  const runId = opts.runId ?? await runToday(deps, opts.actor ?? null);
  for (const manualId of books) {
    if (Date.now() > deadline) {
      total.stopped = total.stopped ?? "time";
      break;
    }
    try {
      const counts = await decideManual(deps, {
        manualId,
        source: "worker",
        defaultReader: opts.defaultReader,
        maxSecondReads: opts.maxSecondReads,
        deadline,
        // Step 6 item 2: one run a day for the worker (the run is made above, only when a book really needs deciding).
        runId,
      });
      total.approved += counts.approved;
      total.waited += counts.waited;
      total.secondReads += counts.secondReads;
      total.secondReadsNeeded += counts.secondReadsNeeded;
      total.setAside += counts.setAside;
      total.stopped = counts.stopped ?? total.stopped;
    } catch (err) {
      console.error("[maintenance-manual-decide] a book could not be decided", err);
    }
  }
  return { ...total, runId };
}

/* ----------------------------------------------------------------------------------------------------------------
 * Step 6 item 1: the worker decides a few books by itself, with the walk's own per-book decide
 * -------------------------------------------------------------------------------------------------------------- */

export type SelfDecideRow = {
  manualId: string;
  /** "marked" = another book asked for it (Step 5c item 4); "older_rule" = decided before the current decide rule. */
  why: string;
  /** When it became due (the mark, or the rule change), so the health card can age it. */
  dueAt: string | null;
};

/**
 * The books the worker must decide by itself (public.mm_decide_books_self): a book another book's change asked for
 * first, then books decided under an older rule, the one decided longest ago first. A book whose pages still wait for
 * a second read is left to the decide step, which may spend a model call on it.
 */
export async function booksToDecideSelf(deps: DecideDeps, limit: number): Promise<SelfDecideRow[]> {
  const data = await rpc<Array<Record<string, unknown>>>(deps.supabase, "mm_decide_books_self", { p_limit: limit });
  return (Array.isArray(data) ? data : []).map((row) => ({
    manualId: String(row.manual_id),
    why: String(row.why ?? ""),
    dueAt: row.due_at == null ? null : String(row.due_at),
  })).filter((row) => row.manualId);
}

/**
 * Step 6 item 1: the worker's own decide. A FEW books a run (DECIDE_SELF_BOOKS, start at 3), each ONE small call
 * (DECIDE_SELF_ROWS values at most) through the walk's own per-book decide, so it takes the same ONE decide lock as
 * "Run on everything waiting" and the two can never write at once. It never reads a page (that is the decide step's
 * work) and never closes the day's run. `stopped` says why it stopped: "locked" (the walk was deciding), "time".
 */
export async function decideSelfBooks(
  deps: DecideDeps,
  opts: { maxBooks?: number; maxRows?: number; deadline?: number; actor?: string | null } = {},
): Promise<DecideCounts & { booksDone: number; booksLeft: number; runId: string | null }> {
  const total: DecideCounts = { ...ZERO };
  const deadline = opts.deadline ?? Date.now() + (deps.budgetMs ?? DECIDE_BUDGET_MS);
  const limit = Math.max(1, Math.min(opts.maxBooks ?? DECIDE_SELF_BOOKS, 10));
  const rows = await booksToDecideSelf(deps, limit + 1);
  let done = 0;
  let runId: string | null = null;
  for (const row of rows) {
    if (done >= limit) break;
    if (Date.now() > deadline) {
      total.stopped = total.stopped ?? "time";
      break;
    }
    try {
      // Asked fresh for each book: if the owner undid the day's run a moment ago, this book's approvals go into the
      // new run instead of a run that can no longer be undone.
      runId = await runToday(deps, opts.actor ?? null);
      const applied = await applyBook(deps, runId, row.manualId, opts.maxRows ?? DECIDE_SELF_ROWS);
      if (applied.skipped) {
        total.stopped = "locked";
        break;
      }
      done += 1;
      total.approved += applied.approved;
      total.waited += applied.waited;
      total.secondReadsNeeded += applied.secondReadsNeeded;
      total.setAside += applied.setAside;
      await addToRun(deps, runId, {
        approved: applied.approved,
        waited: applied.waited,
        secondReads: 0,
        secondReadsNeeded: applied.secondReadsNeeded,
        setAside: applied.setAside,
        stopped: null,
      }, false).catch((err) => console.error("[maintenance-manual-decide] self-decide run not updated", err));
      // A book this call stopped inside is NOT recorded: the next run carries on with it.
      if (!applied.truncated) {
        await rpc(deps.supabase, "mm_decide_book_done", {
          p_run_id: runId,
          p_manual_id: row.manualId,
          p_approved: applied.approved,
          p_waited: applied.waited,
        }).catch((err) => console.error("[maintenance-manual-decide] self-decided book not recorded", err));
      }
    } catch (err) {
      console.error("[maintenance-manual-decide] a book could not be decided by itself", err);
    }
  }
  return { ...total, booksDone: done, booksLeft: Math.max(0, rows.length - done), runId };
}

/** How many waiting rows are after a cursor: what the walk button says is left. */
export async function draftRowsLeft(supabase: SupabaseClient, after: string | null): Promise<number> {
  let query = supabase
    .from("maintenance_manual_spec_row")
    .select("id", { count: "exact", head: true })
    .eq("status", "draft");
  if (after) query = query.gt("id", after);
  const { count, error } = await query;
  if (error) throw new Error(error.message ?? String(error));
  return num(count);
}

/* ----------------------------------------------------------------------------------------------------------------
 * Step 4e: "Do the second reads" — the values already stored that still wait for a second reader
 * -------------------------------------------------------------------------------------------------------------- */

export type SecondReadBatch = {
  /** Another decide held the one lock: nothing was written, the screen waits and asks again. */
  skipped: boolean;
  run_id: string | null;
  books_done: number;
  books_left: number;
  next_after: string | null;
  approved: number;
  waited: number;
  second_reads: number;
  pages_read: number;
  second_reads_needed: number;
  /** Step 5c item 1: values this call decided already (an older edition, or the same lamp printed twice). */
  set_aside: number;
  /** "budget" (the shared guards stopped it), "time" (this call's budget), "locked", or null. */
  stopped: string | null;
  done: boolean;
};

/**
 * One "Do the second reads" call. It walks the books that still hold a value with verdict `second_read`
 * (public.mm_decide_second_read_books, kept true by the one place a book is decided), reads up to
 * SECOND_READ_PAGES_PER_CALL of their pages with the other reader, and applies each book through
 * public.mm_decide_apply_book — so every approval still goes through public.maintenance_manual_spec_approve, the ONE
 * writer. The whole press is ONE run (the first call opens it, the last finishes it), so its Undo button undoes all of
 * it. The shared provider guards decide when to stop: a spent budget finishes the run and says so.
 */
export async function decideSecondReadBatch(
  deps: DecideDeps,
  opts: {
    runId?: string | null;
    after?: string | null;
    bookLimit?: number;
    maxPages?: number;
    defaultReader: ManualReaderName;
    actor?: string | null;
    deadline?: number;
  },
): Promise<SecondReadBatch> {
  const bookLimit = Math.max(1, Math.min(opts.bookLimit ?? SECOND_READ_BOOKS, 20));
  const maxPages = Math.max(0, opts.maxPages ?? deps.maxSecondReads ?? SECOND_READ_PAGES_PER_CALL);
  const deadline = opts.deadline ?? Date.now() + (deps.budgetMs ?? DECIDE_BUDGET_MS);
  const batch: SecondReadBatch = {
    skipped: false,
    run_id: opts.runId ?? null,
    books_done: 0,
    books_left: 0,
    next_after: opts.after ?? null,
    approved: 0,
    waited: 0,
    second_reads: 0,
    pages_read: 0,
    second_reads_needed: 0,
    set_aside: 0,
    stopped: null,
    done: false,
  };

  const data = await rpc<Array<Record<string, unknown>>>(deps.supabase, "mm_decide_second_read_books", {
    p_after: opts.after ?? null,
    p_limit: bookLimit,
  });
  const books = (Array.isArray(data) ? data : []).map((row) => ({
    manualId: String(row.manual_id),
    needed: num(row.needed),
    left: num(row.books_left),
  })).filter((row) => row.manualId);

  if (!books.length) {
    // Nothing left: the press is over. A run that was opened is finished here (its counts are already on it).
    if (batch.run_id) await addToRun(deps, batch.run_id, { ...ZERO }, true).catch(() => undefined);
    batch.done = true;
    return batch;
  }

  const runId = batch.run_id ?? await startRun(deps, { source: "bulk", manualId: null, actor: opts.actor ?? null });
  batch.run_id = runId;
  let pagesLeft = maxPages;
  // R4e-02: a book was left part-read in this call, so the press is not over even if no book was finished.
  let comeBack = false;

  for (const book of books) {
    if (batch.stopped === "budget") break;
    if (Date.now() > deadline) {
      batch.stopped = "time";
      break;
    }
    // Claude R4e-02: a book whose pages were not all read in this call (the call's page cap or its time ran out) is
    // NOT passed: the cursor stays before it, so the next call reads the rest of it. Before, the cursor moved on and
    // the rest of the book's second reads were skipped for the whole press.
    let unfinished = false;
    try {
      const rows = await classify(deps, { manualId: book.manualId, limit: 2000 });
      const pending = rows.filter((row) => row.verdict === "second_read" || row.verdict === "third_read");
      if (pending.length && pagesLeft <= 0 && batch.pages_read > 0) {
        unfinished = true;
      } else if (pending.length) {
        const readCounts: DecideCounts = { ...ZERO };
        const pages = await runSecondReads(deps, pending, {
          runId,
          defaultReader: opts.defaultReader,
          counts: readCounts,
          deadline,
          maxSecondReads: pagesLeft,
        });
        batch.pages_read += pages;
        pagesLeft = Math.max(0, pagesLeft - pages);
        if (readCounts.stopped === "budget") batch.stopped = "budget";
        // Stopped by the page cap or the clock after reading at least one page: come back to this book. A book whose
        // pages all failed (0 read) is passed, so a page that never reads cannot hold the press forever.
        if ((readCounts.stopped === "second_read_cap" || readCounts.stopped === "time") && pages > 0) unfinished = true;
      }
    } catch (err) {
      console.error("[maintenance-manual-decide] a book's second read failed", err);
    }

    // The decision is applied through the one writer, for this book, whether or not a page was read: what is proved
    // now (including the read that just agreed) goes live.
    const applied = await applyBook(deps, runId, book.manualId);
    if (applied.skipped) {
      batch.skipped = true;
      batch.stopped = "locked";
      break;
    }
    batch.approved += applied.approved;
    batch.waited += applied.waited;
    batch.second_reads_needed += applied.secondReadsNeeded;
    batch.set_aside += applied.setAside;
    if (unfinished) {
      // R4e-02: the cursor stays before this book; the next call starts with it again.
      comeBack = true;
      batch.books_left = Math.max(1, book.left - batch.books_done);
      break;
    }
    batch.books_done += 1;
    batch.next_after = book.manualId;
    batch.books_left = Math.max(0, book.left - batch.books_done);
  }

  const stoppedByBudget = batch.stopped === "budget";
  // A spent budget ends the press (the screen must not call again into the same wall); a per-call time budget does
  // not: the screen calls back and the walk carries on where it stopped.
  // R4e-02: a book left part-read keeps the press going (unless the budget is spent: the next press carries on from it).
  const done = !batch.skipped && (stoppedByBudget || (!comeBack && (batch.books_left === 0 || batch.books_done === 0)));
  batch.done = done;
  if (!batch.skipped) {
    await addToRun(deps, runId, {
      approved: batch.approved,
      waited: batch.waited,
      secondReads: batch.pages_read,
      secondReadsNeeded: batch.second_reads_needed,
      setAside: batch.set_aside,
      stopped: batch.stopped,
    }, done).catch((err) => console.error("[maintenance-manual-decide] second-read run not updated", err));
  }
  return batch;
}

/* ----------------------------------------------------------------------------------------------------------------
 * The dry run: no writes, no second reads, only the same decision counted
 * -------------------------------------------------------------------------------------------------------------- */

export type DryRunCounts = {
  rows: number;
  approved: number;
  secondBook: number;
  catalogue: number;
  /** Step 4e: approved because the other reader read the same page the same way (was "range + second read"). */
  secondReadApproved: number;
  needsSecondRead: number;
  /** Step D (D-3): values whose two readers did not agree, so the page must be read a third time. */
  needsThirdRead: number;
  /** Pages a second read would have to read (a page answers every value on it): what the estimate is for. */
  pagesNeedingRead: number;
  /** Step 4e: about what those pages cost, from the guards' per-page price (an estimate, never a bill). */
  estimatedCostUsd: number;
  /** Values that wait for a person. Step 5c item 1: a set-aside value is NEVER counted here. */
  waiting: number;
  /** Step 5c item 1: values decided already, counted on their own line — an older edition (the newest edition of the
   * same market decides for every car) plus the same lamp printed twice. */
  setAside: number;
  setAsideOlderEdition: number;
  setAsideDuplicate: number;
  byCode: Record<string, number>;
  /** How long the slowest batch of this call took (a batch must stay under 20 s on live; 300 rows took 14 s on 4 Dec). */
  maxBatchMs: number;
  /** False when the walk stopped at its time budget; `after` is where to carry on. */
  complete: boolean;
  after: string | null;
  rowsLeft: number;
  /**
   * 7 Dec: for ONE book (manualId given), the values Roam's rule would approve itself. The check page's "Approve all
   * Roam is sure of" button counts only these. Before, it counted every value placed on a car, even ones the rule
   * holds because the readings disagree or the book prints two figures (Honda Fit 2020: 11 "sure", all 11 held).
   */
  sureIds?: string[];
};

export async function dryRun(
  deps: DecideDeps,
  opts: { manualId?: string | null; after?: string | null; batch?: number; maxBatches?: number } = {},
): Promise<DryRunCounts> {
  // R5-09: 200 rows a batch, not 600. The newer-edition check costs about 20 ms per value + car it has to ask, so a
  // 600-row batch reached 25.8–27 s on live (limit 20 s). Smaller batches give the same counts, just in more calls.
  // Claude go-live (5 Dec): Step D's second / third-read check made a value cost about 0.2 s on live (each value
  // re-reads the printed words of every other value on its cars), so 200 rows took about 42 s and the database stopped
  // the call at 30 s ("canceling statement due to statement timeout"). 40 rows take about 9 s.
  const batch = Math.max(1, Math.min(opts.batch ?? DRY_RUN_BATCH_ROWS, 2000));
  const maxBatches = Math.max(1, opts.maxBatches ?? 40);
  const counts: DryRunCounts = {
    rows: 0,
    approved: 0,
    secondBook: 0,
    catalogue: 0,
    secondReadApproved: 0,
    needsSecondRead: 0,
    needsThirdRead: 0,
    pagesNeedingRead: 0,
    estimatedCostUsd: 0,
    waiting: 0,
    setAside: 0,
    setAsideOlderEdition: 0,
    setAsideDuplicate: 0,
    byCode: {},
    maxBatchMs: 0,
    complete: false,
    after: null,
    rowsLeft: 0,
    ...(opts.manualId ? { sureIds: [] as string[] } : {}),
  };
  const started = Date.now();
  let after: string | null = opts.after ?? null;
  // Step 4e: the pages that need a read, counted once each (a page read answers every value on it).
  const pages = new Set<string>();

  for (let i = 0; i < maxBatches; i += 1) {
    const batchStarted = Date.now();
    const rows = await classify(deps, { manualId: opts.manualId ?? null, after, limit: batch });
    counts.maxBatchMs = Math.max(counts.maxBatchMs, Date.now() - batchStarted);
    for (const row of rows) {
      counts.rows += 1;
      if (row.verdict === "approve") {
        counts.approved += 1;
        if (opts.manualId) counts.sureIds?.push(row.spec_row_id);
        if (row.test === "second_book") counts.secondBook += 1;
        else if (row.test === "catalogue") counts.catalogue += 1;
        else counts.secondReadApproved += 1;
      } else if (row.verdict === "second_read" || row.verdict === "third_read") {
        // Step D (D-3): a value the two readers did not agree on counts as one more read of its page, whichever read it
        // is waiting for (the page is read again by the same paced path).
        if (row.verdict === "third_read") counts.needsThirdRead += 1;
        else counts.needsSecondRead += 1;
        pages.add(`${row.manual_id}\u0000${row.evidence_page}`);
      } else if (row.set_aside || row.code === "newer_edition" || row.code === "duplicate_row") {
        // Step 5c item 1: a value set aside is decided, not waiting. It is counted on its own line, with both books
        // named by the screen, and the count never adds it to "wait".
        counts.setAside += 1;
        if (row.code === "duplicate_row" || row.set_aside_kind === "duplicate") counts.setAsideDuplicate += 1;
        else counts.setAsideOlderEdition += 1;
      } else {
        counts.waiting += 1;
        const code = row.code ?? "unknown";
        counts.byCode[code] = (counts.byCode[code] ?? 0) + 1;
      }
    }
    const last = rows.length ? rows[rows.length - 1].spec_row_id : after;
    after = last ?? after;
    if (rows.length < batch) {
      counts.complete = true;
      break;
    }
    if (Date.now() - started > DRY_RUN_BUDGET_MS) break;
  }

  counts.pagesNeedingRead = pages.size;
  counts.estimatedCostUsd = manualPageReadCostUSD(pages.size, "gemini");
  counts.after = after;
  if (!counts.complete) {
    counts.rowsLeft = await draftRowsLeft(deps.supabase, after).catch(() => 0);
  }
  return counts;
}
