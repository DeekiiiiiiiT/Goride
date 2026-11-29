/**
 * A car picks up its books (owner, 29 Nov 2026): the other direction of "a book finds its cars".
 *
 * A catalogue car that is added, or whose model / market / engine / drive / gearbox / trim / dates change, is queued
 * by a database trigger (maintenance_manual_car_match). The every-minute manual worker then matches it to every book
 * that covers it (mm_books_for_car, the same gate approving uses):
 *
 *   - approved values the one placement rule puts on the car are written to it (the owner already checked the
 *     reading; History keeps the old value). A newer edition that covers the car wins: that value is skipped;
 *   - waiting values are placed again, so the car is ticked on the book's check screen;
 *   - values set aside only because no fitting car existed (set_aside_kind no_car / newer_edition) that the rule now
 *     puts on the car come back to the book's check list with the car ticked, for the owner to approve.
 *
 * Values set aside for any other reason (nothing printed, a person's own reason) never come back.
 *
 * This file also holds the book helpers both directions share (placement book, cars of a book, re-ticking).
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { createManualJobDb } from "./maintenance_manual_job_db.ts";
import { placeRow, tickNote, versionsInYears, type PlaceBook, type SpecVersion } from "./maintenance_manual_specs_prompt.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The set-aside types that come back when a fitting car is added. */
export const COMES_BACK = ["no_car", "newer_edition"] as const;
export const SET_ASIDE_KINDS = ["no_car", "newer_edition", "not_printed", "other"] as const;
export type SetAsideKind = (typeof SET_ASIDE_KINDS)[number];

export function toSetAsideKind(value: unknown): SetAsideKind {
  const v = String(value ?? "").trim();
  return (SET_ASIDE_KINDS as readonly string[]).includes(v) ? (v as SetAsideKind) : "other";
}

export function toSpecVersion(car: Record<string, unknown>): SpecVersion {
  const n = (v: unknown) => (v == null ? null : Number(v));
  const t = (v: unknown) => (v == null ? null : String(v));
  return {
    id: String(car.id),
    label: [car.model, car.drivetrain, car.engine_type, car.engine_code].filter(Boolean).join(" "),
    yearFrom: n(car.production_start_year),
    yearTo: n(car.production_end_year),
    monthFrom: n(car.production_start_month),
    monthTo: n(car.production_end_month),
    drivetrain: t(car.drivetrain),
    engineType: t(car.engine_type),
    engineCode: t(car.engine_code),
    trim: t(car.catalog_trim),
    transmission: t(car.transmission),
    // The car's own fuel columns: what a CNG / diesel / petrol / hybrid note narrows to (BU-ENG-21).
    fuelType: t(car.fuel_type),
    fuelCategory: t(car.fuel_category),
    market: t(car.market),
  };
}

/** The book as the placement rule reads it: its confirmed engine (null = not answered) and its market. */
export function placeBookOf(row: Record<string, unknown>): PlaceBook {
  return {
    engineCodes: Array.isArray(row.engine_codes) ? (row.engine_codes as unknown[]).map(String) : null,
    market: row.market == null ? null : String(row.market),
    // The market release (29 Nov): only proven cars of the book's own market are filled.
    marketGate: true,
  };
}

/** The families one book covers: its main family first, then the others it was linked to. */
export function familiesOf(row: Record<string, unknown>): string[] {
  const extra = Array.isArray(row.extra_platform_ids) ? (row.extra_platform_ids as unknown[]).map(String) : [];
  return [...new Set([String(row.platform_id ?? ""), ...extra].filter((id) => UUID.test(id)))];
}

/** The cars the book may fill: every version of its make + model (one scope), inside the book's dates. */
export async function placeCarsOf(supabase: SupabaseClient, row: Record<string, unknown>): Promise<SpecVersion[]> {
  const all = await createManualJobDb(supabase).loadVersions(familiesOf(row), {
    make: row.make == null ? null : String(row.make),
    model: row.model == null ? null : String(row.model),
  });
  const num = (v: unknown) => (v == null ? null : Number(v));
  return versionsInYears(all, num(row.year_from), num(row.year_to), num(row.month_from), num(row.month_to));
}

/** Notes on a waiting value that are not about which cars (kept when the value is placed again — review 7.5). */
export function keptNotes(note: string | null): string[] {
  const text = String(note ?? "");
  return [
    /The page was hard to read - check this value\./.exec(text)?.[0],
    /Read again: [^]*?Approve it to use the new figure\./.exec(text)?.[0],
  ].filter((s): s is string => Boolean(s));
}

/**
 * Places every waiting value of a book again by the one rule (fail-closed). Used when the book's engine is answered,
 * a family is linked or a car is added. A value Roam can no longer prove loses its cars and says why.
 */
export async function retickDrafts(supabase: SupabaseClient, row: Record<string, unknown>): Promise<number> {
  const versions = await placeCarsOf(supabase, row);
  const book = placeBookOf(row);
  const { data: drafts, error: draftError } = await supabase
    .from("maintenance_manual_spec_row")
    .select("id, kind, key, value, applies_to, draft_note, version_ids, confidence")
    .eq("manual_id", String(row.id))
    .eq("status", "draft");
  if (draftError) throw draftError;
  let changed = 0;
  type Draft = { id: string; kind: string; key: string; value: unknown; applies_to: string | null; draft_note: string | null; version_ids: string[] | null; confidence: string | null };
  for (const d of (drafts ?? []) as Draft[]) {
    // Cars the owner chose by hand are theirs: never re-placed (code review 29 Nov).
    if (d.confidence === "confirmed") continue;
    const tick = placeRow({ kind: d.kind, key: d.key, appliesTo: d.applies_to, value: d.value }, versions, book);
    const why = tickNote(tick, d.applies_to);
    const notes = [...(why ? [why] : []), ...keptNotes(d.draft_note)];
    const hardToRead = /hard to read/.test(String(d.draft_note ?? ""));
    const next = {
      version_ids: tick.ids,
      confidence: tick.resolved && !hardToRead ? "likely" : "uncertain",
      draft_note: notes.length ? notes.join(" ") : null,
    };
    const same = JSON.stringify([...(d.version_ids ?? [])].sort()) === JSON.stringify([...next.version_ids].sort()) &&
      d.confidence === next.confidence && (d.draft_note ?? null) === next.draft_note;
    if (same) continue;
    const { error: tickError } = await supabase
      .from("maintenance_manual_spec_row")
      .update({ ...next, updated_at: new Date().toISOString() })
      .eq("id", d.id)
      .eq("status", "draft");
    if (tickError) throw tickError;
    changed += 1;
  }
  return changed;
}

// ---------------------------------------------------------------------------------------------------------------

export type MatchSpec = {
  id: string;
  kind: string;
  key: string;
  value: unknown;
  applies_to: string | null;
  status: string;
  version_ids: string[] | null;
  set_aside_kind: string | null;
  draft_note: string | null;
  reject_reason: string | null;
};

export type CarMatchPlan = {
  /** Approved values the rule puts on the car that are not on it yet: written to it. */
  write: MatchSpec[];
  /** Set-aside values that come back with the car ticked. */
  reopen: Array<{ spec: MatchSpec; resolved: boolean }>;
  /** The book has waiting values: they are placed again. */
  retick: boolean;
};

/** What one book does for one car (pure: the placement rule only). */
export function planCarMatch(specs: MatchSpec[], versions: SpecVersion[], book: PlaceBook, carId: string): CarMatchPlan {
  const plan: CarMatchPlan = { write: [], reopen: [], retick: false };
  for (const s of specs) {
    if (s.status === "draft") {
      plan.retick = true;
      continue;
    }
    const comesBack = s.status === "rejected" && (COMES_BACK as readonly string[]).includes(String(s.set_aside_kind ?? ""));
    if (s.status !== "active" && !comesBack) continue;
    if (s.status === "active" && (s.version_ids ?? []).includes(carId)) continue;
    const tick = placeRow({ kind: s.kind, key: s.key, appliesTo: s.applies_to, value: s.value }, versions, book);
    if (!tick.ids.includes(carId)) continue;
    if (s.status === "active") plan.write.push(s);
    else plan.reopen.push({ spec: s, resolved: tick.resolved });
  }
  return plan;
}

function plain(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) return String((err as { message: unknown }).message);
  return String(err);
}

/**
 * One approved value onto one more car, in ONE database step (code review 29 Nov, BU-ENG-16).
 *
 * `maintenance_manual_car_match_extend` writes the value the way approving does — the same covers-car check, the same
 * newer-edition rule, the same history — then adds the car to version_ids and keeps status 'active', the original
 * verified_by / verified_at and confidence. The worker never touches the row itself, so a failure leaves it exactly
 * as it was: no row stuck in 'draft', no car list that lost its other cars.
 *
 * Returns the database's message, or null when the car now has the value (or already had it).
 */
export async function extendValueToCar(supabase: SupabaseClient, specId: string, carId: string): Promise<string | null> {
  const { error } = await supabase.rpc("maintenance_manual_car_match_extend", { p_spec_id: specId, p_car_id: carId });
  return error ? plain(error) : null;
}

/**
 * Approved values onto one more car: one database step each, never a draft → approve dance. A newer edition that
 * covers the car is not a failure; the older figure is simply not used.
 */
export async function writeApprovedValues(
  supabase: SupabaseClient,
  values: MatchSpec[],
  carId: string,
): Promise<{ written: number; failures: string[] }> {
  const out = { written: 0, failures: [] as string[] };
  for (const s of values) {
    const error = await extendValueToCar(supabase, s.id, carId);
    if (error) {
      if (!/newer edition/i.test(error)) out.failures.push(`${s.key}: ${error}`);
      continue;
    }
    out.written += 1;
  }
  return out;
}

export type CarMatchResult = { car_id: string; books: number; written: number; reopened: number; reticked: number; failures: string[] };

/** Matches one car to every book that covers it. Idempotent: running it twice changes nothing more. */
export async function matchCarToBooks(supabase: SupabaseClient, carId: string): Promise<CarMatchResult> {
  const result: CarMatchResult = { car_id: carId, books: 0, written: 0, reopened: 0, reticked: 0, failures: [] };
  const { data: car, error: carError } = await supabase.from("vehicle_catalog").select("id, make, model, engine_code, market").eq("id", carId).maybeSingle();
  if (carError) throw carError;
  if (!car) return result;
  const carName = [car.make, car.model, car.engine_code, car.market].filter(Boolean).join(" ");

  const { data: books, error: booksError } = await supabase.rpc("mm_books_for_car", { p_car_id: carId });
  if (booksError) throw booksError;
  for (const b of (books ?? []) as Array<{ manual_id: string }>) {
    const { data: row, error: rowError } = await supabase.from("maintenance_manual").select("*").eq("id", b.manual_id).maybeSingle();
    if (rowError) throw rowError;
    if (!row) continue;
    result.books += 1;
    const { data: specs, error: specError } = await supabase
      .from("maintenance_manual_spec_row")
      .select("id, kind, key, value, applies_to, status, version_ids, set_aside_kind, draft_note, reject_reason")
      .eq("manual_id", b.manual_id);
    if (specError) throw specError;
    const versions = await placeCarsOf(supabase, row as Record<string, unknown>);
    if (!versions.some((v) => v.id === carId)) continue;
    const plan = planCarMatch((specs ?? []) as MatchSpec[], versions, placeBookOf(row as Record<string, unknown>), carId);

    // 1. Approved values go on the car in ONE database step each (code review 29 Nov). The function writes the value
    //    the way approving does (the same covers-car check, the same newer-edition rule, the same history), adds the
    //    car to version_ids and keeps status 'active', the original verified_by / verified_at and confidence. Nothing
    //    is half-done: if it fails the row is exactly as it was, so the next try starts clean (BU-ENG-16).
    const wrote = await writeApprovedValues(supabase, plan.write, carId);
    result.written += wrote.written;
    result.failures.push(...wrote.failures);

    // 2. Set-aside values that now fit the car come back to the check list, with the car ticked.
    let reopened = 0;
    for (const { spec: s, resolved } of plan.reopen) {
      if (s.set_aside_kind === "newer_edition") {
        const { data: newer, error: newerError } = await supabase.rpc("mm_newer_edition_value", { p_spec_id: s.id, p_car_id: carId });
        if (newerError) {
          result.failures.push(plain(newerError));
          continue;
        }
        if (newer) continue;
      }
      const note = `Set aside before (${String(s.reject_reason ?? "no reason recorded").replace(/\.$/, "")}). Back because ${carName} was added to the catalogue.`;
      const hardToRead = /hard to read/.test(String(s.draft_note ?? ""));
      const { error: reopenError } = await supabase
        .from("maintenance_manual_spec_row")
        .update({
          status: "draft",
          reject_reason: null,
          set_aside_kind: null,
          version_ids: [carId],
          confidence: resolved && !hardToRead ? "likely" : "uncertain",
          draft_note: [note, ...keptNotes(s.draft_note)].join(" "),
          updated_at: new Date().toISOString(),
        })
        .eq("id", s.id)
        .eq("status", "rejected");
      if (reopenError) result.failures.push(plain(reopenError));
      else reopened += 1;
    }
    result.reopened += reopened;
    // A checked book with a value back on its list is waiting for the owner again.
    if (reopened) {
      await supabase
        .from("maintenance_manual")
        .update({ status: "waiting_check", updated_at: new Date().toISOString() })
        .eq("id", b.manual_id)
        .eq("status", "checked");
    }

    // 3. Waiting values are placed again, so the car is ticked on the check screen.
    if (plan.retick) result.reticked += await retickDrafts(supabase, row as Record<string, unknown>);
  }
  return result;
}

/** The worker's turn: a few queued cars inside a time budget. A car that keeps failing stops after 5 tries. */
export async function runCarMatchQueue(
  supabase: SupabaseClient,
  opts: {
    limit?: number;
    budgetMs?: number;
    now?: () => number;
    /** The match itself (so the queue's retry rule can be tested without a database; defaults to the real one). */
    match?: (carId: string) => Promise<CarMatchResult>;
  } = {},
): Promise<{ cars: number; written: number; reopened: number; reticked: number; failed: number; retrying: number }> {
  const now = opts.now ?? (() => Date.now());
  const match = opts.match ?? ((carId: string) => matchCarToBooks(supabase, carId));
  const started = now();
  const out = { cars: 0, written: 0, reopened: 0, reticked: 0, failed: 0, retrying: 0 };
  const { data: queued, error } = await supabase
    .from("maintenance_manual_car_match")
    .select("vehicle_catalog_id, queued_at, attempts")
    .lt("attempts", 5)
    .order("queued_at", { ascending: true })
    .limit(opts.limit ?? 20);
  if (error) throw error;
  for (const q of (queued ?? []) as Array<{ vehicle_catalog_id: string; queued_at: string; attempts: number }>) {
    if (now() - started > (opts.budgetMs ?? 30_000)) break;
    const carId = String(q.vehicle_catalog_id);
    try {
      const r = await match(carId);
      out.cars += 1;
      out.written += r.written;
      out.reopened += r.reopened;
      out.reticked += r.reticked;
      if (r.failures.length) {
        // A real failure keeps the car queued, saying why, so the next minute tries again; after 5 tries the read
        // above leaves it alone and the manuals library lists it as a car that could not be matched (BU-ENG-16).
        // The queued_at filter leaves a car that changed again during the run on its own fresh try.
        out.retrying += 1;
        console.error("[car-match]", carId, r.failures.join(" | "));
        await supabase
          .from("maintenance_manual_car_match")
          .update({ attempts: q.attempts + 1, last_error: r.failures.join(" | ").slice(0, 500) })
          .eq("vehicle_catalog_id", carId)
          .eq("queued_at", q.queued_at);
        continue;
      }
      // Done unless the car changed again while it was being matched (then the newer queue row stays).
      await supabase.from("maintenance_manual_car_match").delete().eq("vehicle_catalog_id", carId).eq("queued_at", q.queued_at);
    } catch (err) {
      out.failed += 1;
      await supabase
        .from("maintenance_manual_car_match")
        .update({ attempts: q.attempts + 1, last_error: plain(err).slice(0, 500) })
        .eq("vehicle_catalog_id", carId)
        .eq("queued_at", q.queued_at);
    }
  }
  return out;
}
