/**
 * Plan G2 (8 Dec 2026) — versions a book prints that Dominion's car catalogue lacks are added from the book.
 * docs/manuals-self-running-audit.md §0 "Plan G".
 *
 * Plan F closed 282 values as "no car in Dominion's catalogue". Most were right (a US edition, a book with no car in its
 * years), but ~200 named a version the catalogue simply did not have yet: the 2011–21 Pixis Van's turbo, the 2014
 * Dyna's gasoline engine, Honda Fit generations and manual-gearbox cars. Owner rule (5 Dec): Roam adds missing versions
 * from the book itself. For each Japanese book with such values this pass asks the same finder the book page's "Add"
 * button uses (missingVehiclesOf, counting the set-aside values), and for every version that one of those values names:
 * the values go back to waiting, the version is added from the book (addBookVehicle: same writer as the button), and
 * the final checker then places and settles the values. Every add is logged (action "add_car"); public.mm_final_car_undo
 * retires a run's versions again. "dry" only logs what it would add.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { FinalCheckMode } from "./maintenance_manual_settings.ts";

export const FINAL_CAR_BOOKS_PER_RUN = 1;

/** What the finder offers for one book (the fields this pass uses). */
export type CarProposal = {
  key: string;
  kind: string;
  spec_ids: string[];
  title: string;
  built: string;
  platform_id: string | null;
};

export type CarPassDeps = {
  supabase: SupabaseClient;
  mode: Exclude<FinalCheckMode, "off">;
  /** The finder, counting values set aside as "no car" (missingVehiclesOf with countNoCar). */
  missing: (book: Record<string, unknown>) => Promise<CarProposal[]>;
  /** The writer the book page's "Add" button uses (addBookVehicle). */
  add: (book: Record<string, unknown>, proposal: CarProposal) => Promise<{ carId: string; written: number; waiting: number; failures: string[] }>;
  now: () => Date;
};

export type CarPassResult = {
  mode: string;
  run: string | null;
  books: number;
  added: number;
  reopened: number;
  failed: number;
  stopped: null | "time";
};

async function rpc<T>(supabase: SupabaseClient, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message ?? String(error)}`);
  return data as T;
}

/** The proposals worth adding: a model family Roam can tell, and at least one set-aside value that names the version. */
export function proposalsForNoCar(proposals: CarProposal[], noCarIds: Set<string>): Array<CarProposal & { reopen: string[] }> {
  return proposals
    .filter((p) => !!p.platform_id)
    .map((p) => ({ ...p, reopen: p.spec_ids.filter((id) => noCarIds.has(id)) }))
    .filter((p) => p.reopen.length > 0);
}

export async function runFinalCarsPass(deps: CarPassDeps, opts: { books?: number; budgetMs: number; startedAt?: number }): Promise<CarPassResult> {
  const started = opts.startedAt ?? deps.now().getTime();
  const timeLeft = () => opts.budgetMs - (deps.now().getTime() - started);
  const dry = deps.mode === "dry";
  const result: CarPassResult = { mode: deps.mode, run: null, books: 0, added: 0, reopened: 0, failed: 0, stopped: null };

  const books = await rpc<Array<Record<string, unknown>>>(deps.supabase, "mm_final_car_books_next", {
    p_limit: Math.max(1, Math.min(opts.books ?? FINAL_CAR_BOOKS_PER_RUN, 5)),
    p_mode: deps.mode,
  });
  const list = Array.isArray(books) ? books : [];
  if (!list.length) return result;
  const run = crypto.randomUUID();
  result.run = run;
  const logs: Array<Record<string, unknown>> = [];
  const mode = dry ? "dry" : "on";

  for (const b of list) {
    if (timeLeft() < 10_000) {
      result.stopped = "time";
      break;
    }
    const manualId = String(b.manual_id ?? "");
    if (!manualId) continue;
    result.books += 1;
    try {
      const { data: book, error: bookError } = await deps.supabase.from("maintenance_manual").select("*").eq("id", manualId).maybeSingle();
      if (bookError) throw bookError;
      if (!book) continue;
      const { data: rows, error: rowError } = await deps.supabase
        .from("maintenance_manual_spec_row")
        .select("id")
        .eq("manual_id", manualId)
        .eq("status", "rejected")
        .eq("set_aside_kind", "no_car")
        .limit(1000);
      if (rowError) throw rowError;
      const noCar = new Set(((rows ?? []) as Array<{ id: string }>).map((r) => String(r.id)));
      const wanted = proposalsForNoCar(await deps.missing(book as Record<string, unknown>), noCar);

      if (!wanted.length) {
        logs.push({ run_id: run, mode, manual_id: manualId, spec_id: manualId, action: "looked", rule: "car_check", before: null, after: { no_car: noCar.size }, reason: "No version to add: the book's set-aside values name no version Roam can build from it." });
      }
      for (const p of wanted) {
        if (dry) {
          logs.push({ run_id: run, mode, manual_id: manualId, spec_id: manualId, action: "add_car", rule: "car_check", before: null, after: { key: p.key, kind: p.kind, title: p.title, built: p.built, platform_id: p.platform_id, values: p.reopen.length }, reason: `Would add ${p.title} (built ${p.built}) from the book.` });
          result.added += 1;
          continue;
        }
        try {
          const reopened = await rpc<number>(deps.supabase, "mm_final_reopen_no_car", { p_ids: p.reopen });
          result.reopened += Number(reopened ?? 0);
          const added = await deps.add(book as Record<string, unknown>, p);
          logs.push({ run_id: run, mode, manual_id: manualId, spec_id: manualId, action: "add_car", rule: "car_check", before: { reopened: p.reopen }, after: { vehicle_id: added.carId, key: p.key, kind: p.kind, title: p.title, built: p.built, waiting: added.waiting, written: added.written, failures: added.failures.slice(0, 5) }, reason: `Added ${p.title} (built ${p.built}) from the book.` });
          result.added += 1;
        } catch (err) {
          result.failed += 1;
          const text = err instanceof Error ? err.message : String(err);
          console.error("[maintenance-manual-final-cars] add failed", manualId, p.key, text);
          logs.push({ run_id: run, mode, manual_id: manualId, spec_id: manualId, action: "looked", rule: "car_check", before: null, after: { key: p.key, error: text.slice(0, 300) }, reason: "Adding the version failed." });
        }
      }
      if (!dry) await rpc(deps.supabase, "mm_final_car_book_done", { p_manual_id: manualId });
    } catch (err) {
      result.failed += 1;
      const text = err instanceof Error ? err.message : String(err);
      console.error("[maintenance-manual-final-cars] book failed", manualId, text);
      // Logged and marked, so one book that cannot be read never wakes the worker every minute.
      logs.push({ run_id: run, mode, manual_id: manualId, spec_id: manualId, action: "looked", rule: "car_check", before: null, after: { error: text.slice(0, 300) }, reason: "Looking for versions to add failed." });
      if (!dry) await rpc(deps.supabase, "mm_final_car_book_done", { p_manual_id: manualId }).catch(() => undefined);
    }
  }

  if (logs.length) {
    const { error } = await deps.supabase.from("mm_final_log").insert(logs);
    if (error) console.error("[maintenance-manual-final-cars] log not saved", error.message);
  }
  return result;
}
