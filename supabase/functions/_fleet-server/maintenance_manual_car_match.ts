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
import { scopeLimitOf } from "./maintenance_manual_car_choice.ts";
import { createManualJobDb } from "./maintenance_manual_job_db.ts";
import { placeRow, placingRemark, resolveDraftClashes, specKeyFor, tickNote, versionsInYears, type DraftRow, type PlaceBook, type SpecVersion } from "./maintenance_manual_specs_prompt.ts";
import { placeCondition } from "./spec_condition.ts";
import { bookDetailNarrow, flatWords } from "./manual_placement.ts";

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
    // Step 7 item 3: the car's own size, so an "except 1.5L" phrase is proved against it.
    engineDisplacementL: car.engine_displacement_l == null ? null : n(car.engine_displacement_l),
    // R8-05b: the car's own size in cc, so a value read from a page that names its engine (仕様：13G prints 1,317) goes
    // on that engine's car only.
    engine_displacement_cc: car.engine_displacement_cc == null ? null : n(car.engine_displacement_cc),
    // The car's own body ("Van", "Truck"): a page's body word goes on that shape only (BU-ENG-39).
    bodyType: t(car.body_type),
    trim: t(car.catalog_trim),
    transmission: t(car.transmission),
    // The car's own fuel columns: what a CNG / diesel / petrol / hybrid note narrows to (BU-ENG-21).
    fuelType: t(car.fuel_type),
    fuelCategory: t(car.fuel_category),
    market: t(car.market),
    // The car's powertrain family and its own 型式 code (BU-ENG-41): a book that proves a powertrain or prints 型式
    // codes fills only the cars those name.
    powertrain: t(car.powertrain),
    modelCode: t(car.chassis_code),
    platformId: t(car.platform_id),
    // Batch C: the words the book's own model-code table prints for this car ("bus", "short frame").
    bookDetails: Array.isArray(car.book_details) ? (car.book_details as unknown[]).map(String) : null,
  };
}

/** The book as the placement rule reads it: its confirmed engine (null = not answered), its market and its proof. */
export function placeBookOf(row: Record<string, unknown>): PlaceBook {
  return {
    engineCodes: Array.isArray(row.engine_codes) ? (row.engine_codes as unknown[]).map(String) : null,
    market: row.market == null ? null : String(row.market),
    // The market release (29 Nov): only proven cars of the book's own market are filled.
    marketGate: true,
    // BU-ENG-41: the powertrain the book proves from its own words, and the 型式 codes its table prints. Both are
    // null on every book uploaded before this, so no existing book's ticks change.
    powertrain: row.powertrain == null ? null : String(row.powertrain),
    modelCodes: Array.isArray(row.model_codes) ? (row.model_codes as unknown[]).map(String) : null,
    // R8-05b: the engine size each of the book's specifications pages is for, so a page's figures go on that engine's
    // car only. Null on every book uploaded before this (a Toyota book has no such page), so no older tick changes.
    pageEngineCc: row.page_engine_cc && typeof row.page_engine_cc === "object" && !Array.isArray(row.page_engine_cc)
      ? (row.page_engine_cc as Record<string, number>)
      : null,
    families: familiesOf(row),
  };
}

/** The families one book covers: its main family first, then the others it was linked to. */
export function familiesOf(row: Record<string, unknown>): string[] {
  const extra = Array.isArray(row.extra_platform_ids) ? (row.extra_platform_ids as unknown[]).map(String) : [];
  return [...new Set([String(row.platform_id ?? ""), ...extra].filter((id) => UUID.test(id)))];
}

/** The cars the book may fill: every version of its make + model (one scope, every badge it prints), inside its dates. */
export async function placeCarsOf(supabase: SupabaseClient, row: Record<string, unknown>): Promise<SpecVersion[]> {
  const all = await loadBookCars(supabase, row);
  const num = (v: unknown) => (v == null ? null : Number(v));
  return versionsInYears(all, num(row.year_from), num(row.year_to), num(row.month_from), num(row.month_to));
}

function loadBookCars(supabase: SupabaseClient, row: Record<string, unknown>): Promise<SpecVersion[]> {
  return createManualJobDb(supabase).loadVersions(familiesOf(row), {
    make: row.make == null ? null : String(row.make),
    model: row.model == null ? null : String(row.model),
    models: Array.isArray(row.models) ? (row.models as unknown[]).map(String) : null,
    ...scopeLimitOf(row),
  });
}

/** 6 Dec: said on a waiting value when the book's make + model has cars but none was built inside the book's years. */
export const YEARS_MISS_NOTE = "No car this book covers was built inside the book's years - check the book's dates.";

/**
 * The cars a book's waiting values are PLACED on (`retickDrafts`), plus whether the book's years reached none of its
 * make + model's cars. 6 Dec: placement never falls back to "every car" — a 2026 Camry book is not pre-ticked onto
 * 2017–2023 Camrys. The upload preview and the new-car match keep `placeCarsOf` (the screens are unchanged).
 */
export async function placeCarsAndYears(
  supabase: SupabaseClient,
  row: Record<string, unknown>,
): Promise<{ versions: SpecVersion[]; yearsMiss: boolean }> {
  const all = await loadBookCars(supabase, row);
  const num = (v: unknown) => (v == null ? null : Number(v));
  const versions = versionsInYears(all, num(row.year_from), num(row.year_to), num(row.month_from), num(row.month_to), { strict: true });
  return { versions, yearsMiss: all.length > 0 && versions.length === 0 };
}

/** Notes on a waiting value that are not about which cars (kept when the value is placed again — review 7.5). */
export function keptNotes(note: string | null): string[] {
  const text = String(note ?? "");
  return [
    /The page was hard to read - check this value\./.exec(text)?.[0],
    /Read again: [^]*?Approve it to use the new figure\./.exec(text)?.[0],
  ].filter((s): s is string => Boolean(s));
}

/** Every car the words allow is another version's (the sheet, or a part they do not have): closed as "no car". */
export const ANOTHER_CARS_NOTE = "This figure is for another version of the car than the ones in Dominion, so no car is ticked.";

/** value id → the cars it is not for. */
export type WrongCars = Map<string, Set<string>>;

/** The book's values that are another car's (private.mm_spec_wrong_car): the database's one answer, never worked out here. */
export async function wrongCarsOf(supabase: SupabaseClient, manualId: string, carIds: string[]): Promise<WrongCars> {
  const out: WrongCars = new Map();
  if (!carIds.length) return out;
  const { data, error } = await supabase.rpc("mm_manual_wrong_cars", { p_manual_id: manualId, p_car_ids: carIds });
  if (error) throw error;
  for (const r of (data ?? []) as Array<{ spec_row_id: string; vehicle_catalog_id: string }>) {
    const set = out.get(r.spec_row_id) ?? new Set<string>();
    set.add(r.vehicle_catalog_id);
    out.set(r.spec_row_id, set);
  }
  return out;
}

/** One draft row as `retickDrafts` reads it, and the placement it gets. */
export type DraftTickInput = {
  id: string;
  kind: string;
  key: string;
  value: unknown;
  applies_to: string | null;
  /** R8-05b: the page the value was read from; the book's page_engine_cc for it names the engine the page is for. */
  evidence_page?: number | null;
  draft_note: string | null;
  version_ids: string[] | null;
  confidence: string | null;
};
export type DraftTick = { id: string; skip: boolean; version_ids: string[]; confidence: string; draft_note: string | null };

/**
 * The whole book's placement, in two passes and with no writes: the one rule per value, then one book, one value per
 * car and key (S4). `retickDrafts` writes what this returns; the S1-S5 measurement runs the same function over the
 * live rows, so what is measured is exactly what ships.
 */
export function planDraftTicks(args: { drafts: DraftTickInput[]; versions: SpecVersion[]; book: PlaceBook; yearsMiss?: boolean; wrongCars?: WrongCars }): DraftTick[] {
  const { drafts, versions, book, yearsMiss, wrongCars } = args;
  const bookRows = drafts.map((d) => ({ kind: d.kind, key: d.key, appliesTo: d.applies_to, value: d.value }));

  // Pass 1: the one placement rule, per value.
  const placed = drafts.map((d) => {
    // Cars the owner chose by hand are theirs: never re-placed, but they still count as the book's own value (S4).
    const draft: DraftRow = d.confidence === "confirmed"
      ? { kind: d.kind, key: specKeyFor(d.kind, d.key, d.applies_to).key, appliesTo: d.applies_to, value: d.value, confidence: "confirmed", version_ids: [...(d.version_ids ?? [])], draft_note: d.draft_note }
      : (() => {
        // BU-ENG-52 / 56: the book's own other rows decide whether a no-remark row is proved to be every car.
        // C4c-1 / C4c-3: the condition words the page printed decide which cars take the figure as an option, and
        // which cars are another car's (a 4WD figure never lands on an FF car).
        // R8-05b: the row's own page (and the book's page_engine_cc) keep a page's figure on the engine it is for.
        const row = { kind: d.kind, key: d.key, appliesTo: d.applies_to, value: d.value, evidencePage: d.evidence_page ?? null };
        const tick = placeRow(row, versions, book, bookRows, placeCondition(d.kind, d.key, placingRemark(d.kind, d.key, d.applies_to, d.value), versions));
        // 6 Dec: no car of the book's make + model was built inside its years: say that, not a car-word reason.
        // Another car's figure is off this car BEFORE the two are compared, so two versions' figures never clash.
        const ids = tick.ids.filter((id) => !wrongCars?.get(d.id)?.has(id));
        const why = yearsMiss && !tick.ids.length
          ? YEARS_MISS_NOTE
          : tick.ids.length && !ids.length
          ? ANOTHER_CARS_NOTE
          : tickNote(tick, d.applies_to);
        const notes = [...(why ? [why] : []), ...keptNotes(d.draft_note)];
        const hardToRead = /hard to read/.test(String(d.draft_note ?? ""));
        return {
          kind: d.kind,
          key: specKeyFor(d.kind, d.key, d.applies_to).key,
          appliesTo: d.applies_to,
          value: d.value,
          confidence: tick.resolved && !hardToRead ? "likely" : "uncertain",
          version_ids: ids,
          draft_note: notes.length ? notes.join(" ") : null,
        } satisfies DraftRow;
      })();
    return { d, draft };
  });

  // Pass 2: S3 / S4 over the whole book. The owner's own ticks are counted but never changed.
  const frozen = new Set(placed.filter((p) => p.d.confidence === "confirmed").map((p) => p.draft));
  resolveDraftClashes(placed.map((p) => p.draft), frozen, versions);

  return placed.map(({ d, draft }) => ({
    id: d.id,
    skip: d.confidence === "confirmed",
    version_ids: draft.version_ids,
    confidence: draft.confidence,
    draft_note: draft.draft_note,
  }));
}

/**
 * Places every waiting value of a book again by the one rule (fail-closed). Used when the book's engine is answered,
 * a family is linked or a car is added. A value Roam can no longer prove loses its cars and says why.
 *
 * BU-ENG-78 (docs/manuals-self-running-audit.md S4): the whole book is placed first and then checked as a whole, so no
 * car keeps two different values for one key. This runs before every approve (see the approve-specs route), which is
 * what makes "one book, one value per car and key" true at the moment a value is written.
 */
export async function retickDrafts(supabase: SupabaseClient, row: Record<string, unknown>): Promise<number> {
  const { versions, yearsMiss } = await placeCarsAndYears(supabase, row);
  const book = placeBookOf(row);
  const { data: drafts, error: draftError } = await supabase
    .from("maintenance_manual_spec_row")
    .select("id, kind, key, value, applies_to, evidence_page, draft_note, version_ids, confidence")
    .eq("manual_id", String(row.id))
    .eq("status", "draft");
  if (draftError) throw draftError;
  const all = (drafts ?? []) as DraftTickInput[];
  const wrongCars = all.length ? await wrongCarsOf(supabase, String(row.id), versions.map((v) => v.id)) : undefined;
  const ticks = planDraftTicks({ drafts: all, versions, book, yearsMiss, wrongCars });

  let changed = 0;
  for (const tick of ticks) {
    if (tick.skip) continue;
    const d = all.find((x) => x.id === tick.id)!;
    const next = { version_ids: tick.version_ids, confidence: tick.confidence, draft_note: tick.draft_note };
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
  /** R8-05b: the page the value was read from (the book's page_engine_cc names that page's engine size). */
  evidence_page?: number | null;
  status: string;
  version_ids: string[] | null;
  set_aside_kind: string | null;
  /** Step 5c item 3: the cars a newer edition decides for. Never written, never retried. */
  newer_edition_car_ids?: string[] | null;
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
  /**
   * Batch C2: approved values ON this car whose own printed words name a frame / body phrase the book's model-code table
   * prints for OTHER cars, not this one ("super long frame" on a short-frame car). They come off this car.
   */
  remove: MatchSpec[];
};

/** What one book does for one car (pure: the placement rule only). */
export function planCarMatch(specs: MatchSpec[], versions: SpecVersion[], book: PlaceBook, carId: string, wrongCars?: WrongCars): CarMatchPlan {
  const plan: CarMatchPlan = { write: [], reopen: [], retick: false, remove: [] };
  const bookRows = specs.map((s) => ({ kind: s.kind, key: s.key, appliesTo: s.applies_to, value: s.value }));
  for (const s of specs) {
    if (s.status === "draft") {
      plan.retick = true;
      continue;
    }
    // Step 5c item 3: a car a newer edition decides for is never written and never offered: the value keeps the
    // newer edition's cars as evidence, and the worker moves on instead of asking the database for a refusal it knows.
    if ((s.newer_edition_car_ids ?? []).includes(carId)) continue;
    const anotherCars = wrongCars?.get(s.id)?.has(carId) ?? false;
    // An approved value already on the car is the decide's to take off (with what the car had before), not this pass's.
    if (anotherCars && !(s.status === "active" && (s.version_ids ?? []).includes(carId))) continue;
    const comesBack = s.status === "rejected" && (COMES_BACK as readonly string[]).includes(String(s.set_aside_kind ?? ""));
    if (s.status !== "active" && !comesBack) continue;
    if (s.status === "active" && (s.version_ids ?? []).includes(carId)) {
      if (bookWordsExclude(s.applies_to, versions, carId)) plan.remove.push(s);
      continue;
    }
    // R5-07 (live 4 Dec, Dyna 2014): the condition words ("with rear heater") are placed by the same rule the decide
    // step uses. Without it an approved option figure never reached a car added after it was approved (14.2 / 15.2 L
    // coolant stayed on 8 of 25 N04C cars).
    const tick = placeRow(
      { kind: s.kind, key: s.key, appliesTo: s.applies_to, value: s.value, evidencePage: s.evidence_page ?? null },
      versions,
      book,
      bookRows,
      placeCondition(s.kind, s.key, placingRemark(s.kind, s.key, s.applies_to, s.value), versions),
    );
    if (!tick.ids.includes(carId)) continue;
    if (s.status === "active") plan.write.push(s);
    else plan.reopen.push({ spec: s, resolved: tick.resolved });
  }
  return plan;
}

/**
 * Batch C2: the value's printed words name a phrase the book's own model-code table printed for some cars of this book
 * ("super long frame"), and this car is not one of them. Only the book's words decide; a car with no words from the
 * book is never taken off.
 */
export function bookWordsExclude(appliesTo: string | null, versions: SpecVersion[], carId: string): boolean {
  const car = versions.find((v) => v.id === carId);
  if (!car || !(car.bookDetails ?? []).length || !appliesTo) return false;
  const narrowed = bookDetailNarrow(flatWords(appliesTo), versions);
  if (!narrowed.matched.length) return false;
  return !narrowed.cars.some((v) => v.id === carId);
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
 * covers the car is not a failure, and neither is a car the value's own printed words exclude (Step 7 item 5): the
 * figure is simply not that car's, so there is nothing to retry.
 */
export async function writeApprovedValues(
  supabase: SupabaseClient,
  values: MatchSpec[],
  carId: string,
): Promise<{ written: number; failures: string[] }> {
  const out = { written: 0, failures: [] as string[] };
  for (const s of values) {
    // Step 5c item 3: the newer edition decides for this car, so there is nothing to write and nothing to retry.
    if ((s.newer_edition_car_ids ?? []).includes(carId)) continue;
    const error = await extendValueToCar(supabase, s.id, carId);
    if (error) {
      // Step 7 item 5: "the words on this value exclude that car" is the database saying the figure is another car's.
      // That is an answer, not a failure: the car must not stay queued (attempts < 5 wake the worker every minute).
      if (!/newer edition|exclude that car/i.test(error)) out.failures.push(`${s.key}: ${error}`);
      continue;
    }
    out.written += 1;
  }
  return out;
}

export type CarMatchResult = { car_id: string; books: number; written: number; reopened: number; reticked: number; removed: number; failures: string[] };

/**
 * BU-ENG-63: a retired car's work is the kept car's. Follow `merged_into_id` to the row that is still active, so a
 * queue row or a value link left on the retired copy never places a book on a car no book should be on. A chain is
 * followed to its end (a merge of a merge), and a missing / broken chain stops at the last car that exists.
 */
export async function resolveMergedCarId(supabase: SupabaseClient, carId: string): Promise<string> {
  let id = String(carId);
  const seen = new Set<string>();
  for (let hop = 0; hop < 8; hop += 1) {
    if (seen.has(id)) return id;
    seen.add(id);
    const { data, error } = await supabase
      .from("vehicle_catalog")
      .select("id, merged_into_id, status")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    if (!data) return id;
    const next = (data as { merged_into_id?: string | null }).merged_into_id;
    if (next == null || String(next) === id) return id;
    id = String(next);
  }
  return id;
}

/**
 * BU-ENG-63: point every value link that still names a car merged into this one at the kept car. Only
 * `version_ids` changes; the value, its status, its proof and its approved fields are never touched. Idempotent.
 */
export async function repointMergedValueLinks(supabase: SupabaseClient, carId: string): Promise<number> {
  const { data: retired, error: retiredError } = await supabase
    .from("vehicle_catalog")
    .select("id")
    .eq("merged_into_id", carId);
  if (retiredError) throw retiredError;
  const oldIds = ((retired ?? []) as Array<{ id: string }>).map((row) => String(row.id)).filter((id) => id !== carId);
  if (!oldIds.length) return 0;
  const { data: rows, error: rowError } = await supabase
    .from("maintenance_manual_spec_row")
    .select("id, version_ids")
    .overlaps("version_ids", oldIds);
  if (rowError) throw rowError;
  let changed = 0;
  for (const row of (rows ?? []) as Array<{ id: string; version_ids: string[] | null }>) {
    const old = (row.version_ids ?? []).map(String);
    const next = [...new Set(old.map((id) => (oldIds.includes(id) ? carId : id)))];
    if (next.length === old.length && next.every((id, i) => id === old[i])) continue;
    const { error } = await supabase
      .from("maintenance_manual_spec_row")
      .update({ version_ids: next, updated_at: new Date().toISOString() })
      .eq("id", row.id);
    if (error) throw error;
    changed += 1;
  }
  return changed;
}

/** Matches one car to every book that covers it. Idempotent: running it twice changes nothing more. */
export async function matchCarToBooks(supabase: SupabaseClient, carId: string): Promise<CarMatchResult> {
  // BU-ENG-63: a retired id is the kept car's work, never the retired copy's.
  carId = await resolveMergedCarId(supabase, carId);
  const result: CarMatchResult = { car_id: carId, books: 0, written: 0, reopened: 0, reticked: 0, removed: 0, failures: [] };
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
      .select("id, kind, key, value, applies_to, evidence_page, status, version_ids, set_aside_kind, newer_edition_car_ids, draft_note, reject_reason")
      .eq("manual_id", b.manual_id);
    if (specError) throw specError;
    const versions = await placeCarsOf(supabase, row as Record<string, unknown>);
    if (!versions.some((v) => v.id === carId)) continue;
    const wrongCars = await wrongCarsOf(supabase, String(b.manual_id), [carId]);
    const plan = planCarMatch((specs ?? []) as MatchSpec[], versions, placeBookOf(row as Record<string, unknown>), carId, wrongCars);

    // 1. Approved values go on the car in ONE database step each (code review 29 Nov). The function writes the value
    //    the way approving does (the same covers-car check, the same newer-edition rule, the same history), adds the
    //    car to version_ids and keeps status 'active', the original verified_by / verified_at and confidence. Nothing
    //    is half-done: if it fails the row is exactly as it was, so the next try starts clean (BU-ENG-16).
    const wrote = await writeApprovedValues(supabase, plan.write, carId);
    result.written += wrote.written;
    result.failures.push(...wrote.failures);

    // 1b. Batch C2: approved values whose own words name another frame / body of this book come off this car. The
    //     database checks the book's words again itself and keeps the history (undoable); it never guesses.
    for (const s of plan.remove) {
      const { data: off, error: offError } = await supabase.rpc("mm_book_words_wrong_car_remove", { p_spec_id: s.id, p_car_id: carId });
      if (offError) {
        result.failures.push(`${s.key}: ${plain(offError)}`);
        continue;
      }
      const one = (Array.isArray(off) ? off[0] : off) as { removed?: boolean } | null;
      if (one?.removed) result.removed += 1;
    }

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
  // BU-ENG-63: any value link still naming a retired copy of this car now names this car.
  try {
    await repointMergedValueLinks(supabase, carId);
  } catch (err) {
    result.failures.push(`merged value links: ${plain(err)}`);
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
    .select(
      // BU-ENG-63: the queued car's own merge state travels with the row, so a retired car is never matched.
      "vehicle_catalog_id, queued_at, attempts, vehicle_catalog!maintenance_manual_car_match_vehicle_catalog_id_fkey(id, merged_into_id, status)",
    )
    .lt("attempts", 5)
    .order("queued_at", { ascending: true })
    .limit(opts.limit ?? 20);
  if (error) throw error;
  type QueuedRow = {
    vehicle_catalog_id: string;
    queued_at: string;
    attempts: number;
    vehicle_catalog?: { id?: string; merged_into_id?: string | null; status?: string | null } | null;
  };
  for (const q of (queued ?? []) as QueuedRow[]) {
    if (now() - started > (opts.budgetMs ?? 30_000)) break;
    const queuedId = String(q.vehicle_catalog_id);
    // BU-ENG-63: a queue row left on a car that was merged goes to the car it was merged into. The retired row is
    // dropped and the kept car queued; the next minute matches it (or an existing newer row for it stays).
    const mergedInto = q.vehicle_catalog?.merged_into_id == null ? null : String(q.vehicle_catalog.merged_into_id);
    if (mergedInto && mergedInto !== queuedId) {
      const keptId = await resolveMergedCarId(supabase, mergedInto);
      if (keptId !== queuedId) {
        await supabase
          .from("maintenance_manual_car_match")
          .delete()
          .eq("vehicle_catalog_id", queuedId)
          .eq("queued_at", q.queued_at);
        await supabase.from("maintenance_manual_car_match").upsert(
          { vehicle_catalog_id: keptId, queued_at: new Date().toISOString(), attempts: 0, last_error: null },
          { onConflict: "vehicle_catalog_id", ignoreDuplicates: true },
        );
        continue;
      }
    }
    const carId = queuedId;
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
