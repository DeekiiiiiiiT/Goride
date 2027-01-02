/**
 * Maintenance manual worker (rebuild step 3) — cron / service-role only.
 *
 *   POST /functions/v1/maintenance-manual-worker/run
 *
 * Reads the pages of an owner's manual that are queued, one model call per page, a few pages per run and always
 * inside a time budget, so a 300-page manual never has to finish inside one request. The reader is the
 * `manual_reader` setting (`maintenance_manual:settings`): DeepSeek by default, with Gemini reading a page in the
 * same attempt when DeepSeek fails. The database job private.invoke_maintenance_manual_worker (every minute) is
 * the normal caller; a service-role caller may also press it.
 *
 * Door: `authorizeCronOrServiceRole` (the same check the other cron jobs use). `verify_jwt = false` is set in
 * supabase/config.toml because the cron header is not a JWT; that shared helper is the lock.
 */
import { createClient } from "npm:@supabase/supabase-js@2";
import { authorizeCronOrServiceRole } from "../_shared/authorizeCronOrServiceRole.ts";
import { loadMeasuredPages, manualFiles, saveMeasuredPages } from "../_fleet-server/maintenance_manual_storage.ts";
import { checkProviderGuards } from "../_fleet-server/api_usage_logger.ts";
import { createManualJobDb } from "../_fleet-server/maintenance_manual_job_db.ts";
import {
  callDeepSeekManualPageReader,
  callGeminiManualPageReader,
  createManualPageReader,
  MANUAL_READ_MODEL,
  pageAnswerIsEmpty,
} from "../_fleet-server/maintenance_manual_reader.ts";
import { loadManualSettings } from "../_fleet-server/maintenance_manual_settings.ts";
import {
  decideReadyBooks,
  decideSelfBooks,
  DECIDE_BUDGET_MS,
  manualProviderGuards,
  type DecideDeps,
  type DecideManual,
} from "../_fleet-server/maintenance_manual_decide.ts";
import {
  cachedPagePdf,
  cutPageFromBook,
  manualBookRunOf,
  runMaintenanceManualWorker,
  type ManualBookRun,
} from "../_fleet-server/maintenance_manual_worker.ts";
import { runCarMatchQueue, retickDrafts } from "../_fleet-server/maintenance_manual_car_match.ts";
import { QUOTE_PAGES_PER_RUN, runQuotePass, type QuotePassResult } from "../_fleet-server/maintenance_manual_quotes.ts";
import { FINAL_BOOKS_PER_RUN, runFinalPass, type FinalPassResult } from "../_fleet-server/maintenance_manual_final.ts";
import { type ConditionResult, runConditionsPass } from "../_fleet-server/maintenance_manual_conditions.ts";
import { FINAL_RULE_BOOKS_PER_RUN, runFinalRulesPass, type RulePassResult } from "../_fleet-server/maintenance_manual_final_rules.ts";
import { FINAL_CAR_BOOKS_PER_RUN, runFinalCarsPass, type CarPassResult } from "../_fleet-server/maintenance_manual_final_cars.ts";
import { addBookVehicle, missingVehiclesOf, type MissingProposal } from "../_fleet-server/maintenance_manual_routes.ts";
import { readPageText } from "../_fleet-server/maintenance_manual_text.ts";
import { runUnsurePass, type UnsureResult } from "../_fleet-server/maintenance_manual_unsure.ts";
import { type ReplaceResult, runReplacePass } from "../_fleet-server/maintenance_manual_replace.ts";
import { computingTimeLow } from "../_shared/computingTime.ts";
import { withErrorReports } from "../_shared/reportServerError.ts";
import {
  type MeasuredPage,
  PageNotSavedError,
  runVersionPagePass,
  VERSION_BOOKS_PER_RUN,
  type VersionPassResult,
} from "../_fleet-server/maintenance_manual_versions.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

Deno.serve(withErrorReports("maintenance-manual-worker", async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const auth = await authorizeCronOrServiceRole(req);
  if (!auth.ok) return json({ error: auth.error }, auth.status);

  const op = new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";
  if (op !== "run") return json({ error: "Unknown operation" }, 404);

  const url = (Deno.env.get("SUPABASE_URL") ?? "").trim();
  const key = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "").trim();
  if (!url || !key) return json({ error: "server_misconfigured" }, 500);

  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  // No R2 keys means the file cannot be read; the worker then waits instead of burning a page's attempts.
  let store: ReturnType<typeof manualFiles> | null = null;
  try {
    store = manualFiles();
  } catch (err) {
    console.error("[maintenance-manual-worker] R2 not configured", err);
  }

  // Which reader reads the pages is a setting, read fresh each run; the default is DeepSeek.
  const settings = await loadManualSettings();

  // The two readers, one call each, so the decide step can ask the reader that did NOT make a row for its second read.
  const gemini = callGeminiManualPageReader(Deno.env.get("GEMINI_API_KEY"));
  const deepseek = callDeepSeekManualPageReader(Deno.env.get("DEEPSEEK_API_KEY"));

  try {
    const startedAt = Date.now();
    const result = await runMaintenanceManualWorker({
      now: () => new Date(),
      jobDb: createManualJobDb(supabase),
      store,
      readPage: createManualPageReader({
        choice: settings.manual_reader,
        gemini,
        deepseek,
        answeredNothing: pageAnswerIsEmpty,
      }),
      // Step 6 item 4: the one second read of an empty page is made by the reader that did NOT read it first.
      readPageAs: (reader) => async (input) => ({
        raw: reader === "gemini" ? await gemini(input) : await deepseek(input),
        reader,
      }),
      readerChoice: settings.manual_reader,
      checkGuardsForReader: (reader) => manualProviderGuards(reader),
      noteSecondReadSpend: async (reader, usd) => {
        const { error } = await supabase.rpc("mm_second_read_spend_add", {
          p_provider: reader,
          p_usd: usd,
          p_pages: 1,
        });
        if (error) throw error;
      },
      // BU-ENG-58: the page above's text goes with each owner's-manual page, as context for a heading it continues.
      pageText: readPageText,
      // Pause the run for the provider that actually reads the pages (a Gemini budget pause must not stop a
      // DeepSeek run, and the other way round). Each page re-checks its own provider anyway.
      checkGuards: () => checkProviderGuards(settings.manual_reader),
      model: MANUAL_READ_MODEL,
      computingTimeLow,
    });

    console.log(
      "[maintenance-manual-worker] " +
        JSON.stringify({
          reader: settings.manual_reader,
          skipped: result.skipped,
          pagesRead: result.pagesRead,
          pagesFailed: result.pagesFailed,
          rowsWritten: result.rowsWritten,
          stopped: result.stopped,
        }),
    );

    // Reading pages and the jobs below each use most of a worker's computing time. Together they ran past it, and the
    // killed run held up the reader for three minutes (2 Jan 2027: 21 of 22 reading runs). The next minute's run does them.
    if (result.spent) return json({ success: true, reader: settings.manual_reader, ...result });

    // A car added or changed in the catalogue picks up the books that cover it. Its own try: a car problem never
    // hides the pages' result, and a page problem never stops the cars.
    let cars: Awaited<ReturnType<typeof runCarMatchQueue>> | { error: string } | null = null;
    try {
      cars = await runCarMatchQueue(supabase, { limit: 20, budgetMs: 30_000 });
      // `retrying` cars stay queued for the next minute (a failed write is never dropped, BU-ENG-16).
      if (cars.cars || cars.failed || cars.retrying) console.log("[maintenance-manual-worker] cars " + JSON.stringify(cars));
    } catch (err) {
      console.error("[maintenance-manual-worker] car match failed", err);
      cars = { error: err instanceof Error ? err.message : String(err) };
    }

    // 6 Dec Batch A (A4): place a couple of listed books' WAITING values again with today's rules (draft rows only,
    // no page read, no model call). Its own try and its own 15 s, so it never starves the readers or the decide step.
    let replace: ReplaceResult | { error: string } | null = null;
    if (settings.auto_approve && !computingTimeLow()) {
      try {
        replace = await runReplacePass(
          { supabase, retick: (book) => retickDrafts(supabase, book) },
          { deadline: Math.min(Date.now() + 15_000, startedAt + 115_000) },
        );
        if (replace.books || replace.failed) console.log("[maintenance-manual-worker] replace " + JSON.stringify(replace));
      } catch (err) {
        console.error("[maintenance-manual-worker] replace failed", err);
        replace = { error: err instanceof Error ? err.message : String(err) };
      }
    }

    // (5 Dec live check: a book with no text layer reads the first pages of its specs section; see #34.)
    // Step E (E-1): one book's version page, read once. This is what lets Step D's car adder add a 4WD / manual /
    // turbo version: on live only one book holds version rows, so nothing is added until each book's 型式 page is read.
    // One book a minute, inside the same 150 s call, behind the same guards and the same spend note. Its own try: a
    // version page problem never hides the pages' result, and the next minute's run picks the walk up again.
    let versions: VersionPassResult | { error: string } | null = null;
    try {
      // 6 Dec fix: saved one-page copies only. The whole book is never downloaded or opened here (a 533-page book ran
      // this worker out of memory every minute); a page with no copy is skipped by the pass.
      const versionPage = async (manual: DecideManual, pageNo: number): Promise<Uint8Array> => {
        if (!store) throw new Error("file storage is off");
        const copy = await cachedPagePdf(store, manual.id, pageNo);
        if (copy) return copy;
        throw new PageNotSavedError(pageNo);
      };
      const measuredIn = store;
      const left = startedAt + 115_000 - Date.now();
      // Claude review R-E2: the pass can add cars, so it follows the same switch as the decide step (Roam's rule).
      versions = !settings.auto_approve
        ? { books: [], books_left: 0, stopped: "switch off" }
        : left < 25_000 || computingTimeLow()
        ? { books: [], books_left: 0, stopped: "time" }
        : await runVersionPagePass(
          {
            supabase,
            model: MANUAL_READ_MODEL,
            readPage: (reader, input) => (reader === "gemini" ? gemini(input) : deepseek(input)),
            pagePdf: versionPage,
            pageText: readPageText,
            ...(measuredIn
              ? {
                loadMeasured: (id: string) => loadMeasuredPages(measuredIn, id),
                saveMeasured: (id: string, pages: Map<number, MeasuredPage>) => saveMeasuredPages(measuredIn, id, pages),
              }
              : {}),
            computingTimeLow,
            checkGuardsFor: (reader) => manualProviderGuards(reader),
            noteSpend: async (provider, usd) => {
              const { error } = await supabase.rpc("mm_second_read_spend_add", {
                p_provider: provider,
                p_usd: usd,
                p_pages: 1,
              });
              if (error) throw error;
            },
            retick: (book) => retickDrafts(supabase, book),
            now: () => new Date(),
          },
          {
            books: VERSION_BOOKS_PER_RUN,
            budgetMs: Math.min(45_000, left),
            startedAt: Date.now(),
            reader: settings.manual_reader,
          },
        );
      if (versions.books.length) console.log("[maintenance-manual-worker] versions " + JSON.stringify(versions));
      // The hunt used this run's computing time. What it found is kept, and the next run does the rest and the jobs below.
      if (versions.spent) return json({ success: true, reader: settings.manual_reader, ...result, cars, replace, versions });
    } catch (err) {
      console.error("[maintenance-manual-worker] version page pass failed", err);
      versions = { error: err instanceof Error ? err.message : String(err) };
    }

    // Plan T (7 Dec): a few pages a run, the waiting values read before the reader kept the printed words get them now
    // (with their English). Evidence for the owner only, so it runs whether the switch is on or off. Gemini reads the
    // page picture; its own guards and spend note. Saved one-page copies only (6 Dec: the whole book is never opened
    // here); a page with no copy uses one of its two tries, and the screen then points at "Translate this page".
    // Its own try: a problem here never hides the pages' result.
    let quotes: QuotePassResult | { error: string } | null = null;
    try {
      const left = startedAt + 115_000 - Date.now();
      const quoteStore = store;
      if (left >= 35_000 && quoteStore && !computingTimeLow()) {
        quotes = await runQuotePass(
          {
            supabase,
            model: MANUAL_READ_MODEL,
            readPage: (input) => gemini(input),
            pagePdf: async (manual, pageNo) => {
              const copy = await cachedPagePdf(quoteStore, manual.id, pageNo);
              if (copy) return copy;
              throw new PageNotSavedError(pageNo);
            },
            checkGuards: () => manualProviderGuards("gemini"),
            noteSpend: async (usd) => {
              const { error } = await supabase.rpc("mm_second_read_spend_add", { p_provider: "gemini", p_usd: usd, p_pages: 1 });
              if (error) throw error;
            },
            now: () => new Date(),
          },
          { pages: QUOTE_PAGES_PER_RUN, budgetMs: Math.min(40_000, left), startedAt: Date.now() },
        );
        if (quotes.pages || quotes.failed) console.log("[maintenance-manual-worker] quotes " + JSON.stringify(quotes));
      }
    } catch (err) {
      console.error("[maintenance-manual-worker] quote pass failed", err);
      quotes = { error: err instanceof Error ? err.message : String(err) };
    }

    // Step 3 (G1 + G7): the decide step. Only when the owner has turned the switch ON. It runs in the same invocation
    // that finished a book's last page, so a book that has just been read is decided at once. Its own try: a decide
    // problem never hides the pages' result, and the next minute's run picks the book up again.
    let decide: Awaited<ReturnType<typeof decideReadyBooks>> | { error: string } | null = null;
    if (settings.auto_approve && !computingTimeLow()) {
      // R9-1: the decide step's own page reads follow the worker's rule — the saved one-page copy first, and the book
      // downloaded and opened ONCE (its one cutter) only for a page that has no copy yet. R5-04: these helpers are
      // imported, so a second read can never fail on a reference that only production reaches.
      const decideBooks = new Map<string, ManualBookRun>();
      const decidePage = async (manual: DecideManual, pageNo: number): Promise<Uint8Array> => {
        if (!store) throw new Error("file storage is off");
        const copy = await cachedPagePdf(store, manual.id, pageNo);
        if (copy) return copy;
        return await cutPageFromBook({
          store,
          run: manualBookRunOf(decideBooks, manual.id),
          fileKey: manual.fileKey,
          pageNo,
        });
      };
      try {
        const deps: DecideDeps = {
          supabase,
          model: MANUAL_READ_MODEL,
          readPage: (reader, input) => (reader === "gemini" ? gemini(input) : deepseek(input)),
          pagePdf: decidePage,
          pageAboveText: async (manual, pageNo) => readPageText(await decidePage(manual, pageNo)),
          checkGuardsFor: (reader) => manualProviderGuards(reader),
          // Step 6 items 3-4: what a page paid for a second time costs, kept per day so the health card never sums
          // provider rows.
          noteSecondReadSpend: async (provider, usd) => {
            const { error } = await supabase.rpc("mm_second_read_spend_add", {
              p_provider: provider,
              p_usd: usd,
              p_pages: 1,
            });
            if (error) throw error;
          },
          // Step 4e: a new book's second reads are no longer capped at a few pages. The worker reads EVERY value of the
          // book that needs a second read, inside the same time budget and the same provider guards; whatever it cannot
          // reach this call stays on public.mm_second_read_book and is carried over to the next call.
          maxSecondReads: Number.MAX_SAFE_INTEGER,
          budgetMs: DECIDE_BUDGET_MS,
        };
        decide = await decideReadyBooks(deps, {
          defaultReader: settings.manual_reader,
          maxBooks: 2,
          // The whole edge call has 150 s; the decides never start work that could pass 135 s from the run's start.
          deadline: Math.min(Date.now() + DECIDE_BUDGET_MS, startedAt + 115_000),
        });
        console.log("[maintenance-manual-worker] decide " + JSON.stringify(decide));
      } catch (err) {
        console.error("[maintenance-manual-worker] decide step failed", err);
        decide = { error: err instanceof Error ? err.message : String(err) };
      }
    }

    // Step 6 item 1: the worker decides a few books BY ITSELF, so nobody has to press "Run on everything waiting".
    // The books another book's change asked for come first, then the books decided under an older rule. It is the
    // walk's own per-book decide, so it takes the same ONE decide lock: the two can never write at the same time.
    // Bounded on purpose: DECIDE_SELF_BOOKS books (3), DECIDE_SELF_ROWS values a book, one book a call.
    let selfDecide: Awaited<ReturnType<typeof decideSelfBooks>> | { error: string } | null = null;
    if (settings.auto_approve && !computingTimeLow()) {
      try {
        selfDecide = await decideSelfBooks(
          {
            supabase,
            model: MANUAL_READ_MODEL,
            readPage: (reader, input) => (reader === "gemini" ? gemini(input) : deepseek(input)),
            pagePdf: async () => {
              throw new Error("the self-decide never reads a page");
            },
            checkGuardsFor: (reader) => manualProviderGuards(reader),
            budgetMs: DECIDE_BUDGET_MS,
          },
          { deadline: Math.min(Date.now() + 10_000, startedAt + 135_000) },
        );
        console.log("[maintenance-manual-worker] self decide " + JSON.stringify(selfDecide));
      } catch (err) {
        console.error("[maintenance-manual-worker] self decide failed", err);
        selfDecide = { error: err instanceof Error ? err.message : String(err) };
      }
    }

    // Plan F (8 Dec): the final checker settles every waiting value from the book's own printed words, so nothing waits
    // for the owner. "dry" (the default) only writes what it would do to mm_final_log. Same switch as the decide steps;
    // saved one-page copies only for its judge read. Its own try: a problem here never hides the rest of the run.
    let final: FinalPassResult | { error: string } | null = null;
    if (settings.auto_approve && !computingTimeLow() && settings.final_check !== "off") {
      try {
        const left = startedAt + 130_000 - Date.now();
        const finalStore = store;
        if (left >= 15_000) {
          final = await runFinalPass(
            {
              supabase,
              model: MANUAL_READ_MODEL,
              mode: settings.final_check,
              readPage: (input) => gemini(input),
              pagePdf: async (manual, pageNo) => {
                const copy = finalStore ? await cachedPagePdf(finalStore, manual.id, pageNo) : null;
                if (copy) return copy;
                throw new PageNotSavedError(pageNo);
              },
              checkGuards: () => manualProviderGuards("gemini"),
              noteSpend: async (usd) => {
                const { error } = await supabase.rpc("mm_second_read_spend_add", { p_provider: "gemini", p_usd: usd, p_pages: 1 });
                if (error) throw error;
              },
              now: () => new Date(),
            },
            { books: FINAL_BOOKS_PER_RUN, budgetMs: Math.min(45_000, left), startedAt: Date.now() },
          );
          if (final.books) console.log("[maintenance-manual-worker] final " + JSON.stringify(final));
        }
      } catch (err) {
        console.error("[maintenance-manual-worker] final pass failed", err);
        final = { error: err instanceof Error ? err.message : String(err) };
      }
    }

    // Plan G (8 Dec 2026): the final checker's passes over a book's service-schedule rules (G1) and the versions its
    // set-aside values name that Dominion's catalogue lacks (G2). Same switch as Plan F; each has its own off/dry/on.
    // Own tries: a problem here never hides the rest of the run.
    let finalRules: RulePassResult | { error: string } | null = null;
    if (settings.auto_approve && !computingTimeLow() && settings.final_rules !== "off" && store) {
      try {
        const left = startedAt + 130_000 - Date.now();
        if (left >= 35_000) {
          const ruleBooks = new Map<string, ManualBookRun>();
          const ruleStore = store;
          finalRules = await runFinalRulesPass(
            {
              supabase,
              model: MANUAL_READ_MODEL,
              mode: settings.final_rules,
              readPage: (input) => gemini(input),
              // A rule's page may never have been copied (rules were read before page copies): cut it from the book once.
              pagePdf: async (manual, pageNo) => {
                const copy = await cachedPagePdf(ruleStore, manual.id, pageNo);
                if (copy) return copy;
                return await cutPageFromBook({ store: ruleStore, run: manualBookRunOf(ruleBooks, manual.id), fileKey: manual.fileKey, pageNo });
              },
              checkGuards: () => manualProviderGuards("gemini"),
              noteSpend: async (usd) => {
                const { error } = await supabase.rpc("mm_second_read_spend_add", { p_provider: "gemini", p_usd: usd, p_pages: 1 });
                if (error) throw error;
              },
              now: () => new Date(),
            },
            { books: FINAL_RULE_BOOKS_PER_RUN, budgetMs: Math.min(45_000, left), startedAt: Date.now() },
          );
          if (finalRules.books) console.log("[maintenance-manual-worker] final rules " + JSON.stringify(finalRules));
        }
      } catch (err) {
        console.error("[maintenance-manual-worker] final rules pass failed", err);
        finalRules = { error: err instanceof Error ? err.message : String(err) };
      }
    }
    // Wording on a service line that nobody has explained yet: two readers say what it means, and only agreement counts.
    // Until then the line reaches no car. Its own try, like the passes around it.
    let conditions: ConditionResult | { error: string } | null = null;
    if (settings.auto_approve && !computingTimeLow() && store) {
      try {
        const wordStore = store;
        const wordBooks = new Map<string, ManualBookRun>();
        conditions = await runConditionsPass(
          {
            supabase,
            model: MANUAL_READ_MODEL,
            readPage: (reader, input) => (reader === "gemini" ? gemini(input) : deepseek(input)),
            pagePdf: async (manual, pageNo) =>
              (await cachedPagePdf(wordStore, manual.id, pageNo)) ??
                (await cutPageFromBook({ store: wordStore, run: manualBookRunOf(wordBooks, manual.id), fileKey: manual.fileKey, pageNo })),
            checkGuardsFor: (reader) => manualProviderGuards(reader),
            noteSpend: async (reader, usd) => {
              const { error } = await supabase.rpc("mm_second_read_spend_add", { p_provider: reader, p_usd: usd, p_pages: 1 });
              if (error) throw error;
            },
            now: () => new Date(),
          },
          { budgetMs: startedAt + 130_000 - Date.now() },
        );
        if (conditions.asked || conditions.stopped) console.log("[maintenance-manual-worker] conditions " + JSON.stringify(conditions));
      } catch (err) {
        console.error("[maintenance-manual-worker] conditions pass failed", err);
        conditions = { error: err instanceof Error ? err.message : String(err) };
      }
    }
    let finalCars: CarPassResult | { error: string } | null = null;
    if (settings.auto_approve && !computingTimeLow() && settings.final_cars !== "off") {
      try {
        const left = startedAt + 130_000 - Date.now();
        if (left >= 20_000) {
          finalCars = await runFinalCarsPass(
            {
              supabase,
              mode: settings.final_cars,
              missing: (book) => missingVehiclesOf(supabase, book, { countNoCar: true }),
              add: (book, proposal) => addBookVehicle(supabase, book, proposal as MissingProposal, null),
              now: () => new Date(),
            },
            { books: FINAL_CAR_BOOKS_PER_RUN, budgetMs: Math.min(30_000, left), startedAt: Date.now() },
          );
          if (finalCars.books) console.log("[maintenance-manual-worker] final cars " + JSON.stringify(finalCars));
        }
      } catch (err) {
        console.error("[maintenance-manual-worker] final cars pass failed", err);
        finalCars = { error: err instanceof Error ? err.message : String(err) };
      }
    }

    // 6 Dec: values the first reader marked "unsure" are read again by the other reader, a couple of pages a minute.
    // Same figure -> no longer unsure, and the book is decided again by the rule above (next minute). Different or
    // nothing -> both answers are kept and the value waits for a person. Saved page copies only; the try is counted
    // before the read. Follows Roam's rule switch like the decide steps.
    let unsure: UnsureResult | { error: string } | null = null;
    if (settings.auto_approve && !computingTimeLow() && store) {
      try {
        unsure = await runUnsurePass(
          {
            supabase,
            model: MANUAL_READ_MODEL,
            readPage: (reader, input) => (reader === "gemini" ? gemini(input) : deepseek(input)),
            pagePdf: async (manual, pageNo) => {
              const copy = await cachedPagePdf(store, manual.id, pageNo);
              if (copy) return copy;
              throw new PageNotSavedError(pageNo);
            },
            checkGuardsFor: (reader) => manualProviderGuards(reader),
            noteSecondReadSpend: async (provider, usd) => {
              const { error } = await supabase.rpc("mm_second_read_spend_add", {
                p_provider: provider,
                p_usd: usd,
                p_pages: 1,
              });
              if (error) throw error;
            },
          },
          { defaultReader: settings.manual_reader, deadline: startedAt + 135_000 },
        );
        if (unsure.pagesRead || unsure.skipped) console.log("[maintenance-manual-worker] unsure " + JSON.stringify(unsure));
      } catch (err) {
        console.error("[maintenance-manual-worker] unsure pass failed", err);
        unsure = { error: err instanceof Error ? err.message : String(err) };
      }
    }

    return json({ success: true, reader: settings.manual_reader, ...result, cars, replace, versions, quotes, decide, selfDecide, final, finalRules, conditions, finalCars, unsure });
  } catch (err) {
    console.error("[maintenance-manual-worker] run failed", err);
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
}));
