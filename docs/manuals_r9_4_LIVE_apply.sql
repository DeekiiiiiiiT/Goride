-- R9-4 — the book checks itself against the live catalogue (docs/manuals-self-running-audit.md, "R9-4"),
-- 5 Dec 2026. Nothing here stores anything: the view is computed fresh on every read, so it is never stale after an
-- engine, market, car or re-check changes.
--
-- The goal (owner's words): after every upload round, Roam itself lists what went wrong with each book, so nobody has
-- to find problems by hand afterwards (Step 8 needed 8 fixes, each found only after an upload).
--
-- One read-only view, `private.mm_book_health`, one row per (book, problem kind, reason):
--   (a) no_car        — an ACTIVE / DRAFT value with no car at all (cardinality(version_ids) = 0), grouped by the
--                       reason Roam already keeps on the row (the plain sentence in draft_note, folded into a bucket).
--   (b) outside_run   — a value on a car built OUTSIDE the run of the book's MATCHED families' own cars, worked out
--                       fresh from vehicle_catalog (never the book's saved year_from/year_to), build months used where
--                       both sides have them.
--   (c) powertrain    — a value on a car whose powertrain none of the matched families' cars has (the same rule as
--                       powertrainOfCar in manualPlacement.ts — see private.mm_car_powertrain below).
--   (d) unknown_word  is NOT here: the placement word tables (PART_WORDS, FUEL_WORDS, BODY_KINDS, GEARBOX_WORDS) live
--                       only in TypeScript, so fleet-ops names those words itself (maintenance_manual_health.ts).
--
-- SPEED (hard rule; the 3 Dec bulk walk crashed production): the book page and the list flag each filter by manual id
-- and use indexes, never a whole-library scan. `mm_book_run` / `mm_book_powertrains` are called ONCE per book through a
-- LATERAL that depends on the book row, so a one-book read does one small aggregate over that book's own families.
--
-- Grants: service_role only. The private schema is not exposed through PostgREST, so fleet-ops reaches the view through
-- two tiny readers in public (`mm_book_health` for one book, `mm_book_health_problems` for the list flag).
--
-- Paste copy (with the logbook line): docs/manuals_r9_4_LIVE_apply.sql. Check file (rolled back):
-- supabase/tests/mm_r9_4_book_health_CHECK.sql.

-- ---------------------------------------------------------------------------
-- 1. The car's powertrain, the same rule as powertrainOfCar (manualPlacement.ts)
-- ---------------------------------------------------------------------------
-- Keep in sync with packages/vehicle-catalog-core/src/manualPlacement.ts `powertrainOfCar`. The order is the file's
-- own order: the catalogue's derived column first, then "mild", then hydrogen (fuel cell / hydrogen engine), then
-- electric, then the hybrid words (plug-in, range extender, else hybrid — including the book's `eCVT`), then the plain
-- fuels. `flatWords` is the regexp_replace below: lowercase, everything but a-z0-9 turned into a space.
--
-- Where it can differ from TypeScript, exactly: (1) the TS function also reads a caller-supplied `car.powertrain`; here
-- the stored column is that same value. (2) TS words are matched with `\b`; Postgres has no `\b` in an ARE, so `\y` is
-- used, which is the same boundary for these ASCII words. There is no `SET search_path` and no SECURITY DEFINER on this
-- one on purpose: it reads no table and no schema object, so it is pure — and a `SET` clause or a definer stops Postgres
-- inlining it, which re-plans it on every call (measured: 85 µs a call, the whole difference between 633 ms and 2 ms a
-- book). Nothing else differs; the Deno test (maintenance_manual_health.test.ts) and the check file pin the SAME
-- fixture answers on both sides.
CREATE OR REPLACE FUNCTION private.mm_car_powertrain(
  p_powertrain text,
  p_fuel_type text,
  p_fuel_category text,
  p_engine_type text,
  p_transmission text
)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $fn$
  WITH w AS (
    SELECT
      btrim(regexp_replace(lower(coalesce(p_fuel_type, '') || ' ' || coalesce(p_fuel_category, '')), '[^a-z0-9]+', ' ', 'g')) AS fuel,
      btrim(regexp_replace(lower(coalesce(p_engine_type, '')), '[^a-z0-9]+', ' ', 'g')) AS engine,
      btrim(regexp_replace(lower(coalesce(p_transmission, '')), '[^a-z0-9]+', ' ', 'g')) AS gearbox,
      btrim(regexp_replace(lower(coalesce(p_powertrain, '')), '[^a-z0-9]+', ' ', 'g')) AS own,
      btrim(regexp_replace(lower(coalesce(p_fuel_type, '') || ' ' || coalesce(p_fuel_category, '') || ' '
                                          || coalesce(p_engine_type, '')), '[^a-z0-9]+', ' ', 'g')) AS words
  )
  SELECT CASE
    WHEN w.own IN ('ice', 'mhev', 'hev', 'phev', 'erev', 'bev', 'fcev') THEN w.own
    WHEN w.own IN ('plugin hybrid', 'plug in hybrid') THEN 'phev'
    WHEN w.engine ~ '\ymild\y' THEN 'mhev'
    WHEN w.fuel ~ '\y(hydrogen|fuel cell)\y' THEN
      CASE
        WHEN w.words ~ '\yfuel cell\y' THEN 'fcev'
        WHEN w.engine ~ '\y(hydrogen engine|h2 ?ice|combustion)\y' THEN 'ice'
        ELSE NULL
      END
    WHEN w.fuel ~ '\yelectric\y' AND w.fuel !~ 'hybrid' THEN 'bev'
    WHEN w.words ~ '\y(hybrid|petrol electric|plugin|plug in|phev|phv|reev|erev)\y'
      OR w.words ~ '\yrange extender\y'
      OR w.gearbox ~ '\ye ?cvt\y' THEN
      CASE
        WHEN w.words ~ '\y(plugin|plug in|phev|phv)\y' THEN 'phev'
        WHEN w.words ~ '\y(reev|erev)\y' OR w.words ~ '\yrange extender\y' THEN 'erev'
        ELSE 'hev'
      END
    WHEN w.fuel ~ '\y(petrol|gasoline|cng|lng|diesel|lpg|e85|e100|flex|compressed natural gas)\y' THEN 'ice'
    ELSE NULL
  END
  FROM w;
$fn$;

COMMENT ON FUNCTION private.mm_car_powertrain(text, text, text, text, text) IS
  'R9-4: a car''s powertrain as powertrainOfCar reads it (manualPlacement.ts). Keep in sync with that file.';

/** "Nov 2018" / "now" / "an unknown year", from a build index of year * 12 + month (1..12). */
CREATE OR REPLACE FUNCTION private.mm_month_year(p_index integer)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $fn$
  SELECT CASE
    WHEN p_index IS NULL OR p_index <= 0 THEN 'an unknown year'
    WHEN p_index >= 120000 THEN 'now'
    ELSE (ARRAY['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'])[((p_index - 1) % 12) + 1]
         || ' ' || (((p_index - 1) / 12)::integer)::text
  END;
$fn$;

COMMENT ON FUNCTION private.mm_month_year(integer) IS
  'R9-4: a build month index (year * 12 + month) in plain words for the health list, never a code.';

/** The plain words for a powertrain code the catalogue derives. */
CREATE OR REPLACE FUNCTION private.mm_powertrain_words(p_powertrain text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $fn$
  SELECT CASE lower(btrim(coalesce(p_powertrain, '')))
    WHEN 'ice' THEN 'petrol'
    WHEN 'mhev' THEN 'mild hybrid'
    WHEN 'hev' THEN 'hybrid'
    WHEN 'phev' THEN 'plug-in hybrid'
    WHEN 'erev' THEN 'range-extender'
    WHEN 'bev' THEN 'electric'
    WHEN 'fcev' THEN 'fuel-cell'
    ELSE NULL
  END;
$fn$;

COMMENT ON FUNCTION private.mm_powertrain_words(text) IS
  'R9-4: ice -> petrol, hev -> hybrid, ... in the owner''s words, never the stored code.';

-- ---------------------------------------------------------------------------
-- 2. A book's own cars: the run they were built in, and the powertrains they have
-- ---------------------------------------------------------------------------
-- The book's MATCHED families are its platform_id and its extra_platform_ids (one book, many families), and a family's
-- cars are the catalogue rows of that family or of a child platform of it — the same relation `mm_manual_covers_car`
-- uses. Computed fresh every read; the book's saved year_from / year_to never takes part.
--
-- SPEED: the family list is one array (family ids + their child platforms), so the cars are found by ONE index scan on
-- idx_vehicle_catalog_platform. The first shape of this function wrote the family test as an OR of correlated subqueries,
-- which cannot use an index: 55 ms per book on a 6,000-car copy (300 books took 186 s). Never write it that way again.
--
-- PL/pgSQL with the definer and an empty search_path: it reads two row-level-security tables, so it must be server-only
-- (service_role is the only grantee), and PL/pgSQL keeps its plan for the session instead of planning it per book.
CREATE OR REPLACE FUNCTION private.mm_book_family_ids(p_manual_id uuid)
RETURNS uuid[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_ids uuid[];
BEGIN
  -- PL/pgSQL, not SQL, so Postgres 17 plans it once per session instead of on every call (the same reason
  -- mm_edition_date is PL/pgSQL). The query is one index lookup on maintenance_manual and one on vehicle_platform.
  SELECT COALESCE(array_agg(pid), ARRAY[]::uuid[]) INTO v_ids
  FROM (
    SELECT m.platform_id AS pid FROM public.maintenance_manual m WHERE m.id = p_manual_id
    UNION
    SELECT unnest(m.extra_platform_ids) FROM public.maintenance_manual m WHERE m.id = p_manual_id
  ) fam;
  RETURN v_ids || COALESCE(
    ARRAY(SELECT p.id FROM public.vehicle_platform p WHERE p.parent_id = ANY (v_ids)),
    ARRAY[]::uuid[]);
END;
$fn$;

COMMENT ON FUNCTION private.mm_book_family_ids(uuid) IS
  'R9-4: the book''s matched families and their child platforms, as one array for one index scan.';

CREATE OR REPLACE FUNCTION private.mm_book_run(p_manual_id uuid)
RETURNS TABLE (run_start integer, run_end integer, cars integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  -- PL/pgSQL, not SQL, so Postgres 17 plans it once per session instead of on every call (the same reason
  -- mm_edition_date is PL/pgSQL). The list flag asks this for every book on the page, so the plan is not re-made 563 times.
  RETURN QUERY
  SELECT
    min(COALESCE(c.production_start_year, 0) * 12 + COALESCE(c.production_start_month, 1))::integer AS run_start,
    max(COALESCE(c.production_end_year, 9999) * 12 + COALESCE(c.production_end_month, 12))::integer AS run_end,
    count(*)::integer AS cars
  FROM public.vehicle_catalog c
  WHERE c.platform_id = ANY (private.mm_book_family_ids(p_manual_id))
    AND c.status = 'active'
    AND c.merged_into_id IS NULL;
END;
$fn$;

COMMENT ON FUNCTION private.mm_book_run(uuid) IS
  'R9-4: the run (year*12+month) of the book''s matched families'' own live cars, fresh from the catalogue. One index scan per book.';

CREATE OR REPLACE FUNCTION private.mm_book_powertrains(p_manual_id uuid)
RETURNS text[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_pts text[];
BEGIN
  -- PL/pgSQL, not SQL, so the plan is kept for the session (see mm_book_run).
  SELECT array_agg(DISTINCT pt) FILTER (WHERE pt IS NOT NULL) INTO v_pts
  FROM (
    -- The catalogue's own derived column first (the whole point of powertrainOfCar's first branch), and the word rule
    -- only for a car that has none: most live cars carry the column, so the function is not called per row.
    SELECT COALESCE(NULLIF(btrim(c.powertrain), ''), private.mm_car_powertrain(c.powertrain, c.fuel_type, c.fuel_category, c.engine_type, c.transmission)) AS pt
    FROM public.vehicle_catalog c
    WHERE c.platform_id = ANY (private.mm_book_family_ids(p_manual_id))
      AND c.status = 'active'
      AND c.merged_into_id IS NULL
  ) x;
  RETURN v_pts;
END;
$fn$;

COMMENT ON FUNCTION private.mm_book_powertrains(uuid) IS
  'R9-4: the powertrains the book''s matched families'' own live cars have. One index scan per book.';

/** "Honda Fit · GR1 · Sep 2020 – now": one catalogue car in the owner's words (make, model, 型式, built). */
CREATE OR REPLACE FUNCTION private.mm_car_label(
  p_make text,
  p_model text,
  p_code text,
  p_start_year integer,
  p_start_month integer,
  p_end_year integer,
  p_end_month integer
)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $fn$
  SELECT concat_ws(' · ',
    nullif(btrim(concat_ws(' ', nullif(btrim(coalesce(p_make, '')), ''), nullif(btrim(coalesce(p_model, '')), ''))), ''),
    nullif(btrim(coalesce(p_code, '')), ''),
    CASE
      WHEN p_start_year IS NULL THEN NULL
      ELSE private.mm_month_year(p_start_year * 12 + COALESCE(p_start_month, 1))
           || ' – ' || private.mm_month_year(CASE WHEN p_end_year IS NULL THEN 120000
                                                  ELSE p_end_year * 12 + COALESCE(p_end_month, 12) END)
    END
  );
$fn$;

COMMENT ON FUNCTION private.mm_car_label(text, text, text, integer, integer, integer, integer) IS
  'R9-4: one catalogue car in plain words for the health list ("Honda Fit · GR1 · Sep 2020 – now").';

-- ---------------------------------------------------------------------------
-- 3. The reason a value has no car, in the words Roam already keeps
-- ---------------------------------------------------------------------------
-- Every sentence below is one `tickNote` writes into draft_note (manualPlacement.ts), so the grouping key is Roam's own
-- reason, never a code. A row written before that sentence existed (or by the reader) falls back to the plain last line.
CREATE OR REPLACE FUNCTION private.mm_no_car_reason(p_note text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $fn$
  SELECT CASE
    WHEN p_note LIKE 'The page says %' THEN 'Roam cannot tell which cars the page''s words name'
    WHEN p_note LIKE 'The manual gives this figure for %' THEN 'the book prints it for a kind of car this book has none of'
    WHEN p_note LIKE 'Roam does not know which engine this book is for%' THEN 'Roam does not know which engine this book is for'
    WHEN p_note LIKE 'The page prints two markets in one line%' THEN 'the page names two markets on one line'
    WHEN p_note LIKE 'The page names %' THEN 'the page names a market Roam has no code for'
    WHEN p_note LIKE 'No car this book covers is from the market%' THEN 'no car this book covers is sold in that market'
    WHEN p_note LIKE 'The cars this book could fill have no proven market%' THEN 'the cars have no proven market yet'
    WHEN p_note LIKE 'This book covers none of these cars%' THEN 'every one of those cars is another engine or another market'
    WHEN p_note LIKE 'The page prints one figure per gearbox%' THEN 'the page prints one figure for each gearbox and the car has both'
    WHEN p_note LIKE 'The page prints this figure again under another heading%' THEN 'the page prints the same figure under another heading'
    WHEN p_note LIKE 'The page is the % engine''s own section%' THEN 'the page is for an engine size no car this book has'
    WHEN p_note LIKE 'The page prints this as the total (dry) capacity%' THEN 'the page prints a total (dry) capacity, which Roam has no key for'
    WHEN p_note LIKE 'The page prints a second figure in brackets%' THEN 'the page prints a second figure in brackets, so which figure this row carries is not proved'
    WHEN p_note LIKE 'The page prints this for the front differential%' THEN 'the page prints it for the front differential, and Roam''s differential key is the rear one'
    WHEN p_note LIKE 'The cars this book covers have no manual gearbox%' THEN 'the cars this book covers have no manual gearbox'
    WHEN p_note LIKE 'This grade is already allowed on %' THEN 'the book prints this grade twice, and the other row keeps it'
    -- R9-4-01 (Claude review, live 5 Dec): the two most common sentences had no bucket, so ~400 values fell to the plain
    -- fallback line. Placed AFTER the manual-gearbox line, which keeps its own words.
    WHEN p_note LIKE 'This book prints % for this car and key as well%' THEN 'the book prints two different figures for the same car, so a person chooses'
    WHEN p_note LIKE 'This book prints another figure for this car and key as well%' THEN 'the book prints two different figures for the same car, so a person chooses'
    WHEN p_note LIKE 'The cars this book covers have no %' THEN 'the book prints it for a version (turbo, fuel, gearbox) none of this book''s cars is'
    ELSE 'Roam cannot place this figure on a car'
  END;
$fn$;

COMMENT ON FUNCTION private.mm_no_car_reason(text) IS
  'R9-4: the plain reason a value has no car, read from the sentence tickNote already wrote into draft_note.';

-- R9-4-02 (Claude review, live 5 Dec): a value with no car is not always a problem. When the book prints a figure for a
-- kind of car / version / engine size this book's cars do not have (4WD figure, no 4WD car), waiting is RIGHT: nothing
-- is wrong and nothing can be fixed. Counting those flagged 206 of 585 live books, so "Has problems" meant nothing.
-- They are kind 'right_to_wait': shown on the book page as information, never counted as problems, never on the list.
CREATE OR REPLACE FUNCTION private.mm_no_car_waits(p_reason text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $fn$
  SELECT p_reason IN (
    'the book prints it for a kind of car this book has none of',
    'the page is for an engine size no car this book has',
    'every one of those cars is another engine or another market',
    'the cars this book covers have no manual gearbox',
    'the book prints this grade twice, and the other row keeps it',
    'the book prints it for a version (turbo, fuel, gearbox) none of this book''s cars is'
  );
$fn$;

COMMENT ON FUNCTION private.mm_no_car_waits(text) IS
  'R9-4-02: true when a car-less value is right to wait (the book prints it for cars this book has none of): not a problem.';

-- ---------------------------------------------------------------------------
-- 4. The view: one row per book, problem kind and reason. Nothing is stored.
-- ---------------------------------------------------------------------------
-- A row is a "set aside" value (the newer edition decides for its cars, or the same lamp printed twice) and is never a
-- problem: the audit's own rule is "set aside is not waiting". Only ACTIVE and DRAFT values take part.
CREATE OR REPLACE VIEW private.mm_book_health AS
-- (a) a value with no car at all, grouped by the reason Roam already keeps
SELECT
  s.manual_id,
  CASE WHEN private.mm_no_car_waits(private.mm_no_car_reason(s.draft_note)) THEN 'right_to_wait' ELSE 'no_car' END::text AS kind,
  private.mm_no_car_reason(s.draft_note) AS reason,
  count(*)::integer AS problem_count,
  NULL::text[] AS cars
FROM public.maintenance_manual_spec_row s
WHERE s.status IN ('active', 'draft')
  AND COALESCE(cardinality(s.version_ids), 0) = 0
  AND COALESCE(s.set_aside_kind, '') NOT IN ('newer_edition', 'duplicate')
GROUP BY s.manual_id, private.mm_no_car_reason(s.draft_note)

UNION ALL
-- (b) a value on a car built outside the run of the book's matched families' own cars (fresh from the catalogue)
SELECT
  m.id AS manual_id,
  'outside_run'::text AS kind,
  'Values on a car built outside the years this book''s own cars were built ('
    || private.mm_month_year(r.run_start) || ' – ' || private.mm_month_year(r.run_end) || ')' AS reason,
  count(DISTINCT s.id)::integer AS problem_count,
  (array_agg(DISTINCT private.mm_car_label(vc.make, vc.model, vc.chassis_code,
      vc.production_start_year, vc.production_start_month, vc.production_end_year, vc.production_end_month)
    ORDER BY private.mm_car_label(vc.make, vc.model, vc.chassis_code,
      vc.production_start_year, vc.production_start_month, vc.production_end_year, vc.production_end_month)))[1:20] AS cars
FROM public.maintenance_manual m
CROSS JOIN LATERAL private.mm_book_run(m.id) r
JOIN public.maintenance_manual_spec_row s ON s.manual_id = m.id
JOIN public.vehicle_catalog vc ON vc.id = ANY (COALESCE(s.version_ids, ARRAY[]::uuid[]))
WHERE s.status IN ('active', 'draft')
  AND COALESCE(s.set_aside_kind, '') NOT IN ('newer_edition', 'duplicate')
  AND r.cars > 0
  AND vc.production_start_year IS NOT NULL
  AND vc.production_end_year IS NOT NULL
  -- The car's own build months against the book's cars' run: both sides are year * 12 + month, so a month is used
  -- wherever that side has one (Jan / Dec where it has only a year) — exactly the rule mm_manual_covers_car uses.
  AND NOT (
    (vc.production_start_year * 12 + COALESCE(vc.production_start_month, 1)) <= r.run_end
    AND (vc.production_end_year * 12 + COALESCE(vc.production_end_month, 12)) >= r.run_start
  )
GROUP BY m.id, r.run_start, r.run_end

UNION ALL
-- (c) a value on a car whose powertrain none of the book's matched families' cars has
SELECT
  m.id AS manual_id,
  'powertrain'::text AS kind,
  'Values on a ' || COALESCE(private.mm_powertrain_words(cp.pt), 'unknown kind of') || ' car, and no car of this book''s own families is one' AS reason,
  count(DISTINCT s.id)::integer AS problem_count,
  (array_agg(DISTINCT private.mm_car_label(vc.make, vc.model, vc.chassis_code,
      vc.production_start_year, vc.production_start_month, vc.production_end_year, vc.production_end_month)
    ORDER BY private.mm_car_label(vc.make, vc.model, vc.chassis_code,
      vc.production_start_year, vc.production_start_month, vc.production_end_year, vc.production_end_month)))[1:20] AS cars
FROM public.maintenance_manual m
-- OFFSET 0 is a fence on purpose: without it the planner folds this array into the join filter and calls the function
-- again for every value of the book (measured: 200 values would mean 200 × 1 ms). With it, the book's powertrains are
-- read ONCE. `mm_book_run` needs no fence: a set-returning function in FROM is already evaluated once per book.
CROSS JOIN LATERAL (SELECT private.mm_book_powertrains(m.id) AS pts OFFSET 0) fp
JOIN public.maintenance_manual_spec_row s ON s.manual_id = m.id
JOIN public.vehicle_catalog vc ON vc.id = ANY (COALESCE(s.version_ids, ARRAY[]::uuid[]))
CROSS JOIN LATERAL (SELECT COALESCE(NULLIF(btrim(vc.powertrain), ''), private.mm_car_powertrain(vc.powertrain, vc.fuel_type, vc.fuel_category, vc.engine_type, vc.transmission)) AS pt) cp
WHERE s.status IN ('active', 'draft')
  AND COALESCE(s.set_aside_kind, '') NOT IN ('newer_edition', 'duplicate')
  AND cardinality(COALESCE(fp.pts, ARRAY[]::text[])) > 0
  AND cp.pt IS NOT NULL
  AND NOT (cp.pt = ANY (COALESCE(fp.pts, ARRAY[]::text[])))
GROUP BY m.id, cp.pt;

COMMENT ON VIEW private.mm_book_health IS
  'R9-4: what is wrong with each manual, worked out fresh from the catalogue on every read. one row per book + problem kind (+ reason). Nothing is stored.';

REVOKE ALL ON private.mm_book_health FROM PUBLIC, anon, authenticated;
GRANT SELECT ON private.mm_book_health TO service_role;

-- ---------------------------------------------------------------------------
-- 5. The readers fleet-ops calls (the private schema is not in the API's schemas)
-- ---------------------------------------------------------------------------
-- One book: the health route's rows (the unknown-word half is added by fleet-ops, which owns those word tables).
CREATE OR REPLACE FUNCTION public.mm_book_health(p_manual_id uuid)
RETURNS TABLE (manual_id uuid, kind text, reason text, problem_count integer, cars text[])
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT h.manual_id, h.kind, h.reason, h.problem_count, h.cars
  FROM private.mm_book_health h
  WHERE h.manual_id = p_manual_id
  ORDER BY h.kind, h.reason;
$fn$;

COMMENT ON FUNCTION public.mm_book_health(uuid) IS
  'R9-4: one book''s problems from private.mm_book_health, for GET /maintenance-manuals/:id/health.';

-- The Manuals list's flag, for the books on the page: ONE aggregated query over the view, never a loop per book.
CREATE OR REPLACE FUNCTION public.mm_book_health_problems(p_manual_ids uuid[])
RETURNS TABLE (manual_id uuid, problems integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT h.manual_id, sum(h.problem_count)::integer AS problems
  FROM private.mm_book_health h
  WHERE h.manual_id = ANY (COALESCE(p_manual_ids, ARRAY[]::uuid[]))
    AND h.kind <> 'right_to_wait'
  GROUP BY h.manual_id;
$fn$;

COMMENT ON FUNCTION public.mm_book_health_problems(uuid[]) IS
  'R9-4: every book''s number of problems in ONE query, for the Manuals list''s "has problems" flag.';

REVOKE ALL ON FUNCTION public.mm_book_health(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_book_health_problems(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_book_health(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_book_health_problems(uuid[]) TO service_role;

REVOKE ALL ON FUNCTION private.mm_car_powertrain(text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_month_year(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_powertrain_words(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_book_family_ids(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_book_run(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_book_powertrains(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_car_label(text, text, text, integer, integer, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_no_car_reason(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_no_car_waits(text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION private.mm_car_powertrain(text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_month_year(integer) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_powertrain_words(text) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_book_family_ids(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_book_run(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_book_powertrains(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_car_label(text, text, text, integer, integer, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_no_car_reason(text) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_no_car_waits(text) TO service_role;

NOTIFY pgrst, 'reload schema';
-- ---------------------------------------------------------------------------
-- The logbook line (applied by hand in the SQL editor, which never records a version itself).
-- Never in the committed file under supabase/migrations/: supabase db start records the version itself, and the line
-- would make CI's replay fail with "duplicate key ... schema_migrations_pkey" (Parts SQL checks red, 25 Nov twice).
-- ---------------------------------------------------------------------------
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261205043029', 'mm_r9_4_book_health') ON CONFLICT (version) DO NOTHING;