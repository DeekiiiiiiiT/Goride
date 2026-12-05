-- ============================================================================
-- R3-06 PASTE - docs/manuals-self-running-audit.md. Paste this WHOLE file into the GoRide SQL editor
-- (project csfllzzastacofsvcdsc) and run it as one transaction. It is the committed migration
-- supabase/migrations/20261203144523_mm_step3_light.sql, unchanged, plus the read-only checks and the logbook line.
-- Nothing in it deletes or overwrites a live value.
-- ============================================================================

begin;
-- R3-06 / step 3 made light (3 Dec 2026, 14:45 UTC) - docs/manuals-self-running-audit.md Â§0.
--
-- The first "Run on everything waiting" (run d59ceaba, 14:12-14:27 UTC) killed the production Postgres at 14:26:31
-- (no clean shutdown, automatic recovery 14:27:08). The worker was NOT running: the walk alone did it. Measured on live,
-- read-only, before this migration:
--
--   * one big book's mm_decide_classify: 1,635 ms, 14,448 shared buffers. The plan shows the `claims` CTE building
--     10,294 rows / 19,443 car pairs for a book that covers only 6 cars (209 value rows share a car with it). Cause:
--     in `WHERE sc.car = car`, the bare `car` resolves to the CTE's OWN column (`scope.car`), so the predicate is
--     `sc.car = sc.car` - always true. The car filter silently did nothing, so every value of the book's kind+key in
--     the whole library was carried and its `core` computed (private.mm_spec_value_core on 19,443 rows, ~800 ms).
--     The materialised `claims` CTE was then re-scanned once per proved row (27 scans x 19,443 rows) and
--     mm_spec_value_core / mm_decide_same_edition were re-called per candidate row.
--   * after fixing the alias and computing `core` once per row: 400 ms for the same book (claims 574 rows), and
--     ~173 ms per book on the 5-book measured run (865 ms for 461 rows), with the SAME answers (0 row differences).
--   * approve, per car: mm_manual_covers_car 208 calls / 49 ms; mm_newer_edition_value 208 calls / 96 ms (and 7,600
--     buffers a book - now the biggest remaining buffer consumer); mm_spec_history is one insert per written car.
--   * the walk itself: 20 books a call, each book's approvals were separate PostgREST transactions (1,358 in 15 min),
--     and up to 2 model second reads a call (20-40 s each) - that is the 55-80 s per call.
--   * the 74-22 partial index (mm_spec_row_active_kind_key) is ALREADY applied on live and logged as 20261203011615.
--     It is not the missing piece.
--
-- What this migration does:
--   1. ONE read-only decision, same answer, light: `claims` restricted to the book's own cars (alias `vc`), `core`
--      computed once per row, and the value/edition comparisons use it (no per-candidate function calls).
--   2. ONE decide at a time: public.mm_decide_apply_book / public.mm_decide_apply_books take a TRANSACTION advisory
--      lock (the same key for the worker and the walk). The second caller skips and says so. The lock is released when
--      the call's transaction ends, so a dropped connection never leaves it held.
--   3. The walk is one SQL call (public.mm_decide_apply_books): it decides a few books (default 3) in ONE transaction
--      and never does a second read. Fewer transactions, no per-row round trips, no model calls.
--   4. A book the walk decided counts as decided: public.mm_decide_book_run records it and mm_decide_books_ready
--      compares pages against it too, so the worker never redoes the ~550 books. A book the walk left needing a
--      second read is NOT recorded, so the worker picks it up and reads the page (the walk never reads).
--   5. The only writer is still public.maintenance_manual_spec_approve; mm_decide_classify stays read-only.

-- ---------------------------------------------------------------------------
-- 1. The decision, light: the same answers, the book's own cars only
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mm_decide_classify(
  p_manual_id uuid DEFAULT NULL::uuid,
  p_spec_id uuid DEFAULT NULL::uuid,
  p_after uuid DEFAULT NULL::uuid,
  p_limit integer DEFAULT NULL::integer
)
RETURNS TABLE (
  spec_row_id uuid,
  manual_id uuid,
  kind text,
  spec_key text,
  value_text text,
  evidence_page integer,
  verdict text,
  test text,
  code text,
  needs_second_read boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  WITH rows AS (
    SELECT s.id,
           s.manual_id,
           s.kind,
           s.key,
           s.value,
           s.applies_to,
           s.evidence_page,
           s.version_ids,
           s.confidence,
           s.draft_note,
           s.second_read,
           public.mm_spec_key_for(s.key, s.applies_to) AS spec_key,
           private.mm_spec_value_text(s.kind, s.value) AS value_text,
           -- R3-06: computed ONCE here instead of once per candidate row in every flag below.
           private.mm_spec_value_core(private.mm_spec_value_text(s.kind, s.value)) AS core,
           private.mm_spec_number(s.kind, s.value) AS num,
           CASE WHEN s.kind = 'tyre' THEN COALESCE((s.value ->> 'is_optional')::boolean, false) ELSE false END AS grp
    FROM public.maintenance_manual_spec_row s
    WHERE s.status = 'draft'
      AND (p_spec_id IS NULL OR s.id = p_spec_id)
      AND (p_manual_id IS NULL OR s.manual_id = p_manual_id)
      AND (p_after IS NULL OR s.id > p_after)
    ORDER BY s.id
    LIMIT CASE WHEN p_limit IS NULL THEN NULL ELSE GREATEST(1, p_limit) END
  ),
  -- (a) proved: every single one of these must hold. The wait code says which one did not.
  checked AS (
    SELECT r.*,
           (r.kind <> 'bulb') AS ok_kind,
           (r.confidence = 'likely') AS ok_confidence,
           (cardinality(r.version_ids) > 0) AS ok_car,
           (COALESCE(r.draft_note, '') !~* 'no car is ticked|choose the cars|left out|cannot tell|hard to read|waiting') AS ok_note,
           (r.kind <> 'tyre' OR r.key IN ('front', 'rear', 'spare')) AS ok_key,
           EXISTS (
             SELECT 1 FROM unnest(r.version_ids) AS c
             WHERE public.mm_manual_covers_car(r.manual_id, c) IS NULL
           ) AS ok_covered
    FROM rows r
  ),
  proved AS (
    SELECT c.*,
           (c.ok_kind AND c.ok_confidence AND c.ok_car AND c.ok_note AND c.ok_key AND c.ok_covered) AS proved
    FROM checked c
  ),
  -- The (kind, key, car) triples being decided: the only rows another book could clash with.
  scope AS (
    SELECT DISTINCT p.kind, p.spec_key, car
    FROM proved p, unnest(p.version_ids) AS car
  ),
  -- Every draft or active value that claims one of those cars under the same kind and key, from ANY book.
  -- R3-06: the unnest is aliased `vc` and the predicate says `sc.car = vc`. Before, the bare `car` resolved to
  -- `scope.car` (the CTE's own column), the car test was always true, and this set was ~50x too big.
  claims AS (
    SELECT s.id,
           s.manual_id,
           s.kind,
           public.mm_spec_key_for(s.key, s.applies_to) AS spec_key,
           CASE WHEN s.kind = 'tyre' THEN COALESCE((s.value ->> 'is_optional')::boolean, false) ELSE false END AS grp,
           private.mm_spec_value_core(private.mm_spec_value_text(s.kind, s.value)) AS core,
           vc AS car
    FROM public.maintenance_manual_spec_row s
    JOIN unnest(s.version_ids) AS vc ON true
    WHERE s.status IN ('draft', 'active')
      AND s.kind IN ('fluid', 'fuel', 'battery', 'tyre')
      AND EXISTS (
        SELECT 1 FROM scope sc
        WHERE sc.car = vc
          AND sc.kind = s.kind
          AND sc.spec_key = public.mm_spec_key_for(s.key, s.applies_to)
      )
  ),
  -- (b) and (c) run only for a row that passed (a); the lateral is skipped for every other row, so a bulb or an
  -- unsure value costs nothing.
  flags AS (
    SELECT p.*, f.*
    FROM proved p
    LEFT JOIN LATERAL (
      SELECT
        (p.kind <> 'tyre' AND EXISTS (
          SELECT 1 FROM claims x
          WHERE x.id <> p.id
            AND x.manual_id = p.manual_id
            AND x.kind = p.kind
            AND x.spec_key = p.spec_key
            AND x.car = ANY (p.version_ids)
            AND x.core <> p.core
        )) AS clash_same_book,
        EXISTS (
          SELECT 1 FROM unnest(p.version_ids) AS c
          WHERE public.mm_newer_edition_value(p.id, c) IS NOT NULL
        ) AS newer_edition,
        EXISTS (
          SELECT 1 FROM claims x
          WHERE x.manual_id <> p.manual_id
            AND x.kind = p.kind
            AND x.spec_key = p.spec_key
            AND x.grp = p.grp
            AND x.car = ANY (p.version_ids)
            AND x.core <> p.core
        ) AS clash_other_book,
        EXISTS (
          SELECT 1 FROM claims x
          WHERE x.manual_id <> p.manual_id
            AND x.kind = p.kind
            AND x.spec_key = p.spec_key
            AND x.grp = p.grp
            AND x.car = ANY (p.version_ids)
            AND x.core = p.core
            -- R3-03: a copy of the same edition is the same book, not a second one.
            AND NOT public.mm_decide_same_edition(x.manual_id, p.manual_id)
        ) AS agrees_other_book,
        EXISTS (
          SELECT 1
          FROM unnest(p.version_ids) AS c
          WHERE CASE
            WHEN p.spec_key IN ('engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity') THEN
              private.mm_spec_value_core(COALESCE((
                SELECT CASE p.spec_key
                  WHEN 'engine_oil_capacity_l' THEN vc.engine_oil_capacity_l::text
                  WHEN 'coolant_capacity_l' THEN vc.coolant_capacity_l::text
                  ELSE vc.fuel_tank_capacity::text
                END
                FROM public.vehicle_catalog vc WHERE vc.id = c
              ), '')) = p.core
            WHEN p.kind = 'tyre' THEN
              EXISTS (
                SELECT 1 FROM public.vehicle_tyre t
                WHERE t.vehicle_catalog_id = c
                  AND t.position = p.key
                  AND private.mm_spec_value_core(concat_ws(' ', t.size, t.pressure_kpa::text)) = p.core
              )
            ELSE
              EXISTS (
                SELECT 1 FROM public.catalog_spec_value s
                WHERE s.scope = 'variant'
                  AND s.spec_key = p.spec_key
                  AND s.vehicle_catalog_id = c
                  AND private.mm_spec_value_core(s.value) = p.core
              )
          END
        ) AS agrees_catalogue,
        (g.key IS NOT NULL) AS has_range,
        (g.key IS NOT NULL AND p.num IS NOT NULL AND p.num BETWEEN g.min_value AND g.max_value) AS in_range,
        CASE
          WHEN p.second_read IS NULL THEN NULL
          WHEN COALESCE((p.second_read ->> 'agrees')::boolean, false) THEN true
          ELSE false
        END AS second_read_agrees
      FROM (SELECT 1) AS one
      LEFT JOIN public.mm_spec_range g
        ON g.key = CASE WHEN p.kind = 'tyre' THEN 'tyre_pressure_kpa' ELSE p.spec_key END
      WHERE p.proved
    ) f ON true
  ),
  decided AS (
    SELECT f.*,
      CASE
        WHEN NOT f.ok_kind THEN 'bulb'
        WHEN NOT f.ok_confidence THEN 'not_sure'
        WHEN NOT f.ok_car THEN 'no_car'
        WHEN NOT f.ok_note THEN 'waits_note'
        WHEN NOT f.ok_key THEN 'bad_key'
        WHEN NOT f.ok_covered THEN 'not_covered'
        WHEN f.clash_same_book THEN 'same_book'
        WHEN f.newer_edition THEN 'newer_edition'
        WHEN f.clash_other_book THEN 'cross_book'
        -- R3-04: a figure outside the normal range always waits, even when another book prints it.
        WHEN f.has_range AND f.num IS NOT NULL AND NOT f.in_range THEN 'out_of_range'
        WHEN f.agrees_other_book THEN NULL
        WHEN f.agrees_catalogue THEN NULL
        WHEN f.in_range AND f.second_read_agrees IS TRUE THEN NULL
        WHEN f.in_range AND f.second_read_agrees IS FALSE THEN 'second_read_disagrees'
        WHEN f.in_range THEN 'needs_second_read'
        WHEN NOT f.has_range THEN 'no_range'
        WHEN f.num IS NULL THEN 'no_number'
        ELSE 'out_of_range'
      END AS code
    FROM flags f
  )
  SELECT d.id,
         d.manual_id,
         d.kind,
         d.spec_key,
         d.value_text,
         d.evidence_page,
         CASE
           WHEN d.code IS NULL THEN 'approve'
           WHEN d.code = 'needs_second_read' THEN 'second_read'
           ELSE 'wait'
         END AS verdict,
         CASE
           WHEN d.code IS NULL AND d.agrees_other_book THEN 'second_book'
           WHEN d.code IS NULL AND d.agrees_catalogue THEN 'catalogue'
           WHEN d.code IS NULL AND d.in_range AND d.second_read_agrees IS TRUE THEN 'range_second_read'
           ELSE NULL
         END AS test,
         d.code,
         (d.code = 'needs_second_read') AS needs_second_read
  FROM decided d
  ORDER BY d.id;
$fn$;

COMMENT ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) IS
  'The decide step (G1/G7), read-only: per draft value, approve with the test that passed, wait with its reason, or second_read. One definition for the dry run, the worker and the bulk walk. R3-06: the claims set is the book''s own cars only and each value''s core is computed once.';

REVOKE ALL ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 2. The books the walk decided (so the worker never redoes them)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mm_decide_book_run (
  run_id uuid NOT NULL REFERENCES public.mm_decide_run (id) ON DELETE CASCADE,
  manual_id uuid NOT NULL REFERENCES public.maintenance_manual (id) ON DELETE CASCADE,
  decided_at timestamptz NOT NULL DEFAULT now(),
  approved integer NOT NULL DEFAULT 0,
  waited integer NOT NULL DEFAULT 0,
  second_reads_needed integer NOT NULL DEFAULT 0,
  PRIMARY KEY (run_id, manual_id)
);

COMMENT ON TABLE public.mm_decide_book_run IS
  'One row per book a decide run covered (the walk covers many books per run, so mm_decide_run.manual_id is NULL). mm_decide_books_ready compares a book''s pages against this too, so the worker never redoes a book the walk already decided.';

CREATE INDEX IF NOT EXISTS mm_decide_book_run_manual_idx
  ON public.mm_decide_book_run (manual_id, decided_at DESC);

ALTER TABLE public.mm_decide_book_run ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mm_decide_book_run FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.mm_decide_book_run TO service_role;

-- A book whose pages have all finished, which no COMPLETE decide run (per-book or walk) has covered since its last
-- page. The walk's coverage is mm_decide_book_run. A run that stopped early leaves the book here, so the next run
-- carries on.
CREATE OR REPLACE FUNCTION public.mm_decide_books_ready(p_limit integer DEFAULT 3)
RETURNS TABLE (manual_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  SELECT m.id
  FROM public.maintenance_manual m
  WHERE EXISTS (SELECT 1 FROM public.maintenance_manual_page_job j WHERE j.manual_id = m.id)
    AND NOT EXISTS (
      SELECT 1 FROM public.maintenance_manual_page_job j
      WHERE j.manual_id = m.id AND j.status IN ('queued', 'reading')
    )
    AND EXISTS (
      SELECT 1 FROM public.maintenance_manual_spec_row s
      WHERE s.manual_id = m.id AND s.status = 'draft'
    )
    AND COALESCE(
          (SELECT max(j.finished_at) FROM public.maintenance_manual_page_job j WHERE j.manual_id = m.id),
          '-infinity'::timestamptz
        ) > COALESCE(
          GREATEST(
            (SELECT max(d.finished_at) FROM public.mm_decide_run d
             WHERE d.manual_id = m.id AND d.mode = 'apply' AND d.stopped IS NULL),
            (SELECT max(b.decided_at) FROM public.mm_decide_book_run b WHERE b.manual_id = m.id)
          ),
          '-infinity'::timestamptz
        )
  ORDER BY COALESCE(
             (SELECT max(j.finished_at) FROM public.maintenance_manual_page_job j WHERE j.manual_id = m.id),
             '-infinity'::timestamptz
           ), m.id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 3), 20));
$fn$;

COMMENT ON FUNCTION public.mm_decide_books_ready(integer) IS
  'Finished books the decide step has not COMPLETELY walked since their last page (per-book run or walk book record) - what the worker decides next.';

REVOKE ALL ON FUNCTION public.mm_decide_books_ready(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_books_ready(integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Apply the rule for one book, in ONE transaction
-- ---------------------------------------------------------------------------
-- Every approval goes through the ONE writer (public.maintenance_manual_spec_approve) - same refusals, same history,
-- same undo. This function only asks the read-only decision and writes what it proved.
CREATE OR REPLACE FUNCTION private.mm_decide_apply_book(
  p_run_id uuid,
  p_manual_id uuid,
  p_max_rows integer DEFAULT 500,
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS TABLE (approved integer, waited integer, second_reads_needed integer, truncated boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_row record;
  v_approval record;
  v_ids uuid[];
  v_title text;
  v_reason text;
  v_ok boolean;
  v_approved integer := 0;
  v_waited integer := 0;
  v_needed integer := 0;
  v_seen integer := 0;
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_max_rows, 500), 5000));
BEGIN
  FOR v_row IN
    SELECT c.spec_row_id, c.verdict, c.test, c.code
    FROM public.mm_decide_classify(p_manual_id, NULL, NULL, v_limit) c
    ORDER BY c.spec_row_id
  LOOP
    v_seen := v_seen + 1;

    IF v_row.verdict = 'approve' THEN
      SELECT s.version_ids INTO v_ids
      FROM public.maintenance_manual_spec_row s WHERE s.id = v_row.spec_row_id;

      IF v_row.test = 'second_book' THEN
        SELECT o.title INTO v_title
        FROM public.mm_decide_other_book(ARRAY[v_row.spec_row_id]) o
        LIMIT 1;
        v_reason := 'second book ' || COALESCE(v_title, 'another book');
      ELSIF v_row.test = 'catalogue' THEN
        v_reason := 'catalogue already holds it';
      ELSE
        v_reason := 'range + second read';
      END IF;

      v_ok := false;
      FOR v_approval IN
        SELECT * FROM public.maintenance_manual_spec_approve(
          v_row.spec_row_id, v_ids, p_actor, v_reason, p_run_id
        )
      LOOP
        IF v_approval.refused_reason IS NULL THEN v_ok := true; END IF;
      END LOOP;

      IF v_ok THEN v_approved := v_approved + 1; ELSE v_waited := v_waited + 1; END IF;

    ELSIF v_row.verdict = 'second_read' THEN
      v_needed := v_needed + 1;
    ELSE
      v_waited := v_waited + 1;
    END IF;
  END LOOP;

  approved := v_approved;
  waited := v_waited;
  second_reads_needed := v_needed;
  truncated := (v_seen >= v_limit);
  RETURN NEXT;
END;
$fn$;

REVOKE ALL ON FUNCTION private.mm_decide_apply_book(uuid, uuid, integer, uuid) FROM PUBLIC, anon, authenticated;

-- The worker's per-book apply, behind the ONE decide lock. `skipped` is true when another decide is running.
CREATE OR REPLACE FUNCTION public.mm_decide_apply_book(
  p_run_id uuid,
  p_manual_id uuid,
  p_max_rows integer DEFAULT 500
)
RETURNS TABLE (skipped boolean, approved integer, waited integer, second_reads_needed integer, truncated boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_counts record;
BEGIN
  -- R3-06: ONE decide at a time. Transaction-scoped, so it is released when this call ends (a dropped connection
  -- never leaves it held). The walk takes the same key in public.mm_decide_apply_books.
  IF NOT pg_try_advisory_xact_lock(hashtextextended('maintenance_manual:decide', 0)) THEN
    skipped := true;
    approved := 0;
    waited := 0;
    second_reads_needed := 0;
    truncated := false;
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT * INTO v_counts
  FROM private.mm_decide_apply_book(p_run_id, p_manual_id, p_max_rows, NULL);

  skipped := false;
  approved := COALESCE(v_counts.approved, 0);
  waited := COALESCE(v_counts.waited, 0);
  second_reads_needed := COALESCE(v_counts.second_reads_needed, 0);
  truncated := COALESCE(v_counts.truncated, false);
  RETURN NEXT;
END;
$fn$;

COMMENT ON FUNCTION public.mm_decide_apply_book(uuid, uuid, integer) IS
  'Decide one finished book and write what it proved, in one transaction, behind the one decide lock. The only writer is still maintenance_manual_spec_approve.';

REVOKE ALL ON FUNCTION public.mm_decide_apply_book(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_apply_book(uuid, uuid, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 4. The walk: a few books per call, one transaction, no second read
-- ---------------------------------------------------------------------------
-- Called by POST /maintenance-manuals/decide/run. It walks the books that hold waiting values in id order (the same
-- cursor "Re-check every book's cars" uses), decides up to p_book_limit of them, records each book it finished, and
-- adds the counts to the ONE run (finishing it when nothing is left). It never reads a page: a value that needs a
-- second read stays waiting and its book is NOT recorded, so the worker (which does read) picks it up next.
CREATE OR REPLACE FUNCTION public.mm_decide_apply_books(
  p_run_id uuid,
  p_after uuid DEFAULT NULL::uuid,
  p_book_limit integer DEFAULT 3,
  p_row_limit integer DEFAULT 500,
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS TABLE (
  skipped boolean,
  run_id uuid,
  books_done integer,
  books_left integer,
  next_after uuid,
  approved integer,
  waited integer,
  second_reads_needed integer,
  done boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  b record;
  v_counts record;
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_book_limit, 3), 20));
  v_done integer := 0;
  v_approved integer := 0;
  v_waited integer := 0;
  v_needed integer := 0;
  v_last uuid := p_after;
  v_left integer := 0;
  v_finish boolean;
  v_run uuid := p_run_id;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtextextended('maintenance_manual:decide', 0)) THEN
    skipped := true;
    run_id := NULL;
    books_done := 0;
    books_left := 0;
    next_after := p_after;
    approved := 0;
    waited := 0;
    second_reads_needed := 0;
    done := false;
    RETURN NEXT;
    RETURN;
  END IF;

  -- The walk owns its run: on the first call none is passed and it opens ONE for the whole walk (so the undo button
  -- undoes all of it). A call that skipped above never opens one.
  IF v_run IS NULL THEN
    INSERT INTO public.mm_decide_run (mode, source, manual_id, created_by)
    VALUES ('apply', 'bulk', NULL, p_actor)
    RETURNING id INTO v_run;
  END IF;

  FOR b IN
    SELECT d.manual_id, d.books_left
    FROM public.mm_draft_books(p_after, v_limit) d
    ORDER BY d.manual_id
  LOOP
    v_left := b.books_left::integer;
    v_last := b.manual_id;
    v_done := v_done + 1;

    SELECT * INTO v_counts
    FROM private.mm_decide_apply_book(v_run, b.manual_id, p_row_limit, p_actor);

    v_approved := v_approved + COALESCE(v_counts.approved, 0);
    v_waited := v_waited + COALESCE(v_counts.waited, 0);
    v_needed := v_needed + COALESCE(v_counts.second_reads_needed, 0);

    -- A book is "decided" only when nothing in it still waits for a second read: then the worker never redoes it.
    -- A book with a value needing a read is left unrecorded so the worker reads that page.
    IF NOT COALESCE(v_counts.truncated, false) AND COALESCE(v_counts.second_reads_needed, 0) = 0 THEN
      INSERT INTO public.mm_decide_book_run (run_id, manual_id, approved, waited, second_reads_needed)
      VALUES (v_run, b.manual_id, COALESCE(v_counts.approved, 0), COALESCE(v_counts.waited, 0), 0)
      ON CONFLICT (run_id, manual_id) DO UPDATE
      SET decided_at = now(),
          approved = EXCLUDED.approved,
          waited = EXCLUDED.waited,
          second_reads_needed = EXCLUDED.second_reads_needed;
    END IF;
  END LOOP;

  books_left := GREATEST(0, v_left - v_done);
  done := (books_left = 0);
  v_finish := done;

  -- The one run adds this call's counts (R3-01): the whole walk stays ONE undo. mm_decide_run_add raises if the run
  -- was undone or finished meanwhile; the caller then starts a new run next time.
  PERFORM public.mm_decide_run_add(v_run, v_approved, v_waited, 0, v_needed, NULL, v_finish);

  skipped := false;
  run_id := v_run;
  books_done := v_done;
  next_after := v_last;
  approved := v_approved;
  waited := v_waited;
  second_reads_needed := v_needed;
  RETURN NEXT;
END;
$fn$;

COMMENT ON FUNCTION public.mm_decide_apply_books(uuid, uuid, integer, integer, uuid) IS
  'The "Run on everything waiting" walk: a few books a call, one transaction, behind the one decide lock, no second read. Opens the one run on its first call, records each finished book in mm_decide_book_run and adds the counts to that run.';

REVOKE ALL ON FUNCTION public.mm_decide_apply_books(uuid, uuid, integer, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_apply_books(uuid, uuid, integer, integer, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';

-- ----------------------------------------------------------------------------
-- Read-only checks: every line must be true / present.
-- ----------------------------------------------------------------------------
select
  pg_get_functiondef('public.mm_decide_classify(uuid,uuid,uuid,integer)'::regprocedure) like '%sc.car = vc%' as claims_car_filtered,
  pg_get_functiondef('public.mm_decide_classify(uuid,uuid,uuid,integer)'::regprocedure) like '%sc.car = car%' as old_ambiguous_filter_gone,
  to_regclass('public.mm_decide_book_run') is not null as book_run_table,
  (select count(*) from pg_proc where proname in ('mm_decide_apply_book','mm_decide_apply_books','mm_decide_books_ready')) as decide_functions,
  has_function_privilege('service_role', 'public.mm_decide_apply_books(uuid,uuid,integer,integer,uuid)', 'EXECUTE') as walk_service_role,
  has_function_privilege('service_role', 'public.mm_decide_apply_book(uuid,uuid,integer)', 'EXECUTE') as book_service_role,
  has_function_privilege('service_role', 'public.mm_decide_classify(uuid,uuid,uuid,integer)', 'EXECUTE') as classify_service_role;

-- The worker's apply and the walk share ONE lock key.
select
  pg_get_functiondef('public.mm_decide_apply_book(uuid,uuid,integer)'::regprocedure) like '%pg_try_advisory_xact_lock(hashtextextended(''maintenance_manual:decide'', 0))%' as book_lock,
  pg_get_functiondef('public.mm_decide_apply_books(uuid,uuid,integer,integer,uuid)'::regprocedure) like '%pg_try_advisory_xact_lock(hashtextextended(''maintenance_manual:decide'', 0))%' as walk_lock;

-- Logbook: record the version (the committed migration must NOT contain this line).
insert into supabase_migrations.schema_migrations (version, name) values ('20261203144523', 'mm_step3_light') on conflict (version) do nothing;

commit;