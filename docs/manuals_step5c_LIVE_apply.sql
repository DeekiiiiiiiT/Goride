-- Step 5c (docs/manuals-self-running-audit.md §5 "Step 5c: older editions", items 1-5), 4 Dec 2026.
--
-- The owner's rule: THE NEWEST EDITION OF THE SAME MARKET THAT COVERS A CAR WINS; AN OLDER BOOK STAYS AS EVIDENCE.
-- Measured on live (4 Dec, rolled back; count at 15:40: 2,862 wait, 1,277 of them "a newer edition covers the car"):
-- 1,142 values were ALREADY set aside, but the count and the screens still called them "waiting", and ~217 values a
-- newer edition covers for SOME of their cars were held back whole, even for the cars no newer book covers.
--
--   * item 1 — SET ASIDE IS NOT WAITING. A draft whose set_aside_kind is 'newer_edition' or 'duplicate' is counted on
--     its own line ("set aside: an older edition — N", "set aside: same lamp printed twice — N"), not in "wait": the
--     Count again line (maintenance_manual_decide.ts reads the new set_aside / newer_edition_car_ids answers), the run
--     summaries (mm_decide_run.set_aside), the "waiting for you" card (a book whose only drafts are set aside is
--     checked, not waiting) and the book screens. It stays visible, with both books named.
--   * item 2 — THE MARK FOLLOWS THE FACTS. Every decide writes set_aside_kind when a newer edition decides for every car
--     and CLEARS it when it no longer does (the newer value was rejected, undone or now agrees). Approving a value
--     clears its mark. One data pass clears the 27 approved values that still carry a stale mark
--     (docs/manuals_step5c_data_LIVE_apply.sql).
--   * item 3 — SOME CARS ONLY. A value a newer edition decides for on SOME of its cars is decided for the OTHER cars on
--     its own tests (second book, catalogue, second read), and the approve writes only those. The covered cars stay on
--     the row in the new `newer_edition_car_ids uuid[]` ("a newer edition decides for these cars"), never written; the
--     car-match worker skips them instead of retrying and stalling.
--   * item 4 — WHEN THE NEWER BOOK CHANGES, THE OLDER BOOK IS DECIDED AGAIN. Approving, rejecting or undoing a value
--     marks the other books of the same market that hold a value for the same car and key as "to decide"
--     (public.mm_decide_book_todo), so a set-aside value comes back by itself if the newer figure goes away.
--   * item 5 — the Count again batch stays 200 values (maintenance_manual_decide.ts) and must stay under 20 s on live:
--     the newer-edition question is asked exactly as often as before (only for the cars a newer book disagrees on), so
--     this migration adds no per-value question to the count. One mm_decide_rule_change row makes the walk decide every
--     book again. Check file: supabase/tests/mm_step5c_CHECK.sql (rolled back).
--
-- Nothing here reads the ledger. Everything that writes is a per-row helper with `SET search_path = ''`; every write of
-- a car value is still public.maintenance_manual_spec_approve (the ONE approve writer), and mm_decide_undo still puts
-- back everything a run did.
--
-- Paste copy (with the logbook line): docs/manuals_step5c_LIVE_apply.sql. Data pass (the 27 stale marks):
-- docs/manuals_step5c_data_LIVE_apply.sql.

-- ---------------------------------------------------------------------------
-- 1. The two new facts: the cars a newer edition decides for, and a book marked "to decide"
-- ---------------------------------------------------------------------------
-- Step 5c item 3: the cars of one value that a newer edition of the same market decides instead. They are kept on the
-- row as evidence and are never written: the value's own figure stays on the row, the newer book decides for those cars.
ALTER TABLE public.maintenance_manual_spec_row
  ADD COLUMN IF NOT EXISTS newer_edition_car_ids uuid[];

COMMENT ON COLUMN public.maintenance_manual_spec_row.newer_edition_car_ids IS
  'Step 5c item 3: the cars of this value that a newer edition of the same market decides for (public.mm_decide_newer_edition). They are evidence only: the approve writes the other cars, and the car-match worker skips these. NULL = none.';

-- Step 5c item 1: a run says how many values it set aside, so its summary can keep them out of "wait".
ALTER TABLE public.mm_decide_run
  ADD COLUMN IF NOT EXISTS set_aside integer NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.mm_decide_run.set_aside IS
  'Step 5c item 1: how many values this run set aside (an older edition, or the same lamp printed twice). They are not counted in waited: nothing about them waits for a person.';

-- Step 5c item 4: a book the walk must decide again, because a value of another book of the same market changed on a
-- car and key it holds too. The walk passes over a decided book only when no row here is newer than its last decide.
CREATE TABLE IF NOT EXISTS public.mm_decide_book_todo (
  manual_id uuid PRIMARY KEY REFERENCES public.maintenance_manual (id) ON DELETE CASCADE,
  wanted_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL
);

COMMENT ON TABLE public.mm_decide_book_todo IS
  'Step 5c item 4: a book "to decide" for the walk, written when a value of another book of the same market is approved, rejected or undone on a car and key this book holds. The walk deletes the row once it has decided the book.';

ALTER TABLE public.mm_decide_book_todo ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mm_decide_book_todo FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.mm_decide_book_todo TO service_role;

-- The one writer of the mark. Given the value that changed, it names every OTHER book of the same market that holds a
-- value for the same car and key. Cheap on purpose: the car overlap uses mm_spec_row_version_ids_gin, and only the
-- books that really hold one of those cars are touched.
CREATE OR REPLACE FUNCTION public.mm_decide_books_todo_add(
  p_manual_id uuid,
  p_kind text,
  p_key text,
  p_applies_to text,
  p_car_ids uuid[],
  p_reason text DEFAULT 'a value of another book of the same market changed'::text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_key text;
  v_market text;
  v_n integer := 0;
BEGIN
  IF p_manual_id IS NULL OR p_car_ids IS NULL OR cardinality(p_car_ids) = 0 THEN
    RETURN 0;
  END IF;

  SELECT NULLIF(upper(btrim(COALESCE(m.market, ''))), '') INTO v_market
  FROM public.maintenance_manual m
  WHERE m.id = p_manual_id;
  IF v_market IS NULL THEN
    RETURN 0;
  END IF;

  v_key := private.mm_spec_key_of(p_kind, p_key, p_applies_to);

  INSERT INTO public.mm_decide_book_todo (manual_id, wanted_at, reason)
  SELECT o.manual_id,
         now(),
         left(COALESCE(NULLIF(btrim(COALESCE(p_reason, '')), ''), 'a value of another book of the same market changed'), 200)
  FROM public.maintenance_manual_spec_row o
  JOIN public.maintenance_manual mo ON mo.id = o.manual_id
  WHERE o.manual_id <> p_manual_id
    AND mo.status <> 'rejected'
    AND NULLIF(upper(btrim(COALESCE(mo.market, ''))), '') = v_market
    AND o.status IN ('draft', 'active')
    AND o.kind = p_kind
    AND o.version_ids && p_car_ids
    AND private.mm_spec_key_of(o.kind, o.key, o.applies_to) = v_key
  GROUP BY o.manual_id
  ON CONFLICT (manual_id) DO UPDATE
  SET wanted_at = EXCLUDED.wanted_at,
      reason = EXCLUDED.reason;

  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$fn$;

COMMENT ON FUNCTION public.mm_decide_books_todo_add(uuid, text, text, text, uuid[], text) IS
  'Step 5c item 4: marks every other book of the same market that holds a value for one of these cars and this key as "to decide" for the walk. Returns how many books it marked.';

REVOKE ALL ON FUNCTION public.mm_decide_books_todo_add(uuid, text, text, text, uuid[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_books_todo_add(uuid, text, text, text, uuid[], text) TO service_role;

-- ---------------------------------------------------------------------------
-- 2. The decide rule: a newer edition takes only the cars it decides for (item 3), and the mark is a fact (item 2)
-- ---------------------------------------------------------------------------
-- The 4e/5b walk, unchanged in every branch and in the same order, with these Step 5c changes:
--   * the cars a newer edition of the same market decides for are collected ONCE per value (`newer.covered_cars`), by the
--     same question as before (public.mm_decide_newer_edition, asked only for the cars a newer book disagrees on), so the
--     count pays nothing more;
--   * a value covered for EVERY car is set aside exactly as in 5b (code newer_edition, set_aside true);
--   * a value covered for SOME cars is decided only on its OTHER cars: the book-against-book tests and the catalogue test
--     never see a covered car, so the value can be approved for the cars the newer book does not cover;
--   * the answer carries the new facts: `set_aside_kind` ('newer_edition' | 'duplicate' | NULL) and
--     `newer_edition_car_ids` (the covered cars, evidence only).
-- The answer carries two new facts, so the function's shape changes and it is dropped and re-created (Postgres cannot
-- change a return type in place). Nothing depends on it but PL/pgSQL callers, which look it up when they run.
DROP FUNCTION IF EXISTS public.mm_decide_classify(uuid, uuid, uuid, integer);

CREATE OR REPLACE FUNCTION public.mm_decide_classify(p_manual_id uuid DEFAULT NULL::uuid, p_spec_id uuid DEFAULT NULL::uuid, p_after uuid DEFAULT NULL::uuid, p_limit integer DEFAULT NULL::integer)
 RETURNS TABLE(spec_row_id uuid, manual_id uuid, kind text, spec_key text, value_text text, evidence_page integer, verdict text, test text, code text, needs_second_read boolean, set_aside boolean, set_aside_kind text, newer_edition_car_ids uuid[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
           private.mm_spec_key_of(s.kind, s.key, s.applies_to) AS spec_key,
           private.mm_spec_value_text(s.kind, s.value) AS value_text,
           private.mm_spec_value_core(private.mm_spec_value_text(s.kind, s.value)) AS core,
           -- C4c-5: the grades the page allows beside the one it recommends ("Also allowed: 5W-30", L2). A row whose
           -- grade is one of them is the same value printed once more, never a second value for the car.
           ARRAY(
             SELECT private.mm_spec_value_core(e)
             FROM jsonb_array_elements_text(
               CASE WHEN jsonb_typeof(s.value -> 'also') = 'array' THEN s.value -> 'also' ELSE '[]'::jsonb END) AS e
           ) AS also_cores,
           private.mm_spec_number(s.kind, s.value) AS num,
           -- Step 5b item 2: the lamp this row is filed under, and the words it prints beside the figure (its own note,
           -- and a bulb's printed grade note and lamp name).
           private.mm_bulb_position_for(s.key, s.applies_to) AS lamp_position,
           private.mm_spec_condition_for(s.kind, s.key, s.applies_to, s.value) AS cond_note,
           -- G8-1: a tyre is compared by the SIZE at its position and then by the pressure.
           CASE WHEN s.kind = 'tyre'
                THEN upper(regexp_replace(COALESCE(s.value ->> 'size', ''), '\s+', '', 'g'))
           END AS tyre_size,
           CASE WHEN s.kind = 'tyre'
                THEN NULLIF(regexp_replace(COALESCE(s.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
           END AS tyre_pressure
    FROM public.maintenance_manual_spec_row s
    WHERE s.status = 'draft'
      AND (p_spec_id IS NULL OR s.id = p_spec_id)
      AND (p_manual_id IS NULL OR s.manual_id = p_manual_id)
      AND (p_after IS NULL OR s.id > p_after)
    ORDER BY s.id
    LIMIT CASE WHEN p_limit IS NULL THEN NULL ELSE GREATEST(1, p_limit) END
  ),
  checked AS (
    SELECT r.*,
           -- G9-4: a bulb is no longer refused for being a bulb. It needs a position code to be placed; without one
           -- the value waits with `unknown_lamp`, and the sentence names the printed lamp.
           (r.kind <> 'bulb' OR private.mm_bulb_position_for(r.key, r.applies_to) IS NOT NULL) AS ok_position,
           -- C4c-1: a condition word Roam knows but cannot use on this figure's key waits, and the sentence names it.
           (r.cond_note IS NULL OR left(r.cond_note, 1) <> '?') AS ok_condition,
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
           (c.ok_position AND c.ok_condition AND c.ok_confidence AND c.ok_car AND c.ok_note AND c.ok_key AND c.ok_covered) AS proved,
           -- C4c-8: what each of the value's own cars stores it under, read ONCE per value and car (R4b-02). The
           -- comparisons below then read this answer instead of calling the per-car helper for every row of every book.
           ARRAY(SELECT v FROM unnest(c.version_ids) v ORDER BY v) AS car_ids,
           -- Claude R4d-03: a value that prints no condition word (4 in 5) is every car's plain figure; only a value
           -- with a condition word (or a clutch figure, C4c-9) is worked out per car. Step 5b: the value's own printed
           -- note is read too, so a bulb's "12V (gasoline/LPG)" narrows the cars.
           ARRAY(SELECT CASE
                         WHEN (c.cond_note IS NULL OR left(c.cond_note, 1) = '?')
                              AND c.spec_key IS DISTINCT FROM 'clutch_fluid' THEN NULL
                         ELSE private.mm_condition_for_car(c.kind, c.key, c.applies_to,
                                vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
                                concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel), c.value)
                       END
                FROM unnest(c.version_ids) v
                JOIN public.vehicle_catalog vc ON vc.id = v
                ORDER BY v) AS car_conds
    FROM checked c
  ),
  -- Step 5c item 3: every proved value + car, the shape the newer-edition question is asked in.
  proved_cars AS MATERIALIZED (
    SELECT p.id, p.version_ids, p.kind, p.spec_key, p.manual_id, p.core, p.tyre_size, p.tyre_pressure, c AS car
    FROM proved p, unnest(p.version_ids) AS c
    WHERE p.proved
  ),
  scope AS (
    SELECT DISTINCT p.kind, p.spec_key, car
    FROM proved p, unnest(p.version_ids) AS car
  ),
  -- Claude R4d-05: the other values on the same cars, read in three steps so each costly helper runs once per value
  -- (never once per value, car and scope row), and the per-car condition only for the cars and keys this run is about.
  claim_rows AS MATERIALIZED (
    SELECT s.id,
           s.manual_id,
           s.kind,
           s.key,
           s.applies_to,
           s.value,
           s.version_ids,
           private.mm_spec_key_of(s.kind, s.key, s.applies_to) AS spec_key
    FROM public.maintenance_manual_spec_row s
    WHERE s.status IN ('draft', 'active')
      AND s.kind IN ('fluid', 'fuel', 'battery', 'tyre', 'bulb')
      -- R4b-02: only values for the cars this run is about (GIN mm_spec_row_version_ids_gin), never the whole library.
      AND s.version_ids && (SELECT array_agg(DISTINCT sc.car) FROM scope sc)
  ),
  claim_cars AS MATERIALIZED (
    SELECT r.id, vc AS car
    FROM claim_rows r
    JOIN unnest(r.version_ids) AS vc ON true
    WHERE EXISTS (
      SELECT 1 FROM scope sc
      WHERE sc.car = vc
        AND sc.kind = r.kind
        AND sc.spec_key = r.spec_key
    )
  ),
  -- The printed condition words and the value, read once per value that is on one of this run's cars and keys.
  claim_values AS MATERIALIZED (
    SELECT r.id,
           r.manual_id,
           r.kind,
           r.key,
           r.applies_to,
           r.value,
           r.spec_key,
           private.mm_spec_condition_for(r.kind, r.key, r.applies_to, r.value) AS note,
           private.mm_spec_value_core(private.mm_spec_value_text(r.kind, r.value)) AS core,
           -- C4c-5: the grades the page allows beside the one it recommends ("Also allowed: 5W-30", L2). A row whose
           -- grade is one of them is the same value printed once more, never a second value for the car.
           ARRAY(
             SELECT private.mm_spec_value_core(e)
             FROM jsonb_array_elements_text(
               CASE WHEN jsonb_typeof(r.value -> 'also') = 'array' THEN r.value -> 'also' ELSE '[]'::jsonb END) AS e
           ) AS also_cores,
           CASE WHEN r.kind = 'tyre'
                THEN upper(regexp_replace(COALESCE(r.value ->> 'size', ''), '\s+', '', 'g'))
           END AS tyre_size,
           CASE WHEN r.kind = 'tyre'
                THEN NULLIF(regexp_replace(COALESCE(r.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
           END AS tyre_pressure
    FROM claim_rows r
    WHERE r.id IN (SELECT cc.id FROM claim_cars cc)
  ),
  claims AS MATERIALIZED (
    SELECT r.id, r.manual_id, r.kind, r.spec_key, r.core, r.also_cores, r.tyre_size, r.tyre_pressure,
           -- C4c-2 / C4c-8: the condition is per car — the narrowing words filter the car, and the option word is
           -- the condition its figure is stored under. `~` means the figure is not that car's at all, so it never
           -- claims the car (and never clashes with the car's own figure). A value that prints no condition word (or
           -- only one Roam cannot use) is the car's plain figure, except a clutch figure (C4c-9) — R4d-03.
           cc.cond AS cond,
           c.car
    FROM claim_cars c
    JOIN claim_values r ON r.id = c.id
    CROSS JOIN LATERAL (
      SELECT CASE
               WHEN (r.note IS NULL OR left(r.note, 1) = '?') AND r.spec_key IS DISTINCT FROM 'clutch_fluid' THEN NULL
               ELSE private.mm_spec_condition_of(r.kind, r.key, r.applies_to, c.car, r.value)
             END AS cond) cc
    WHERE cc.cond IS DISTINCT FROM '~'
  ),
  -- Claude R4d-05: the book-against-book answers, worked out once per pair of books (never once per value and car).
  book_pairs AS MATERIALIZED (
    SELECT b.this_book,
           b.other_book,
           -- G8-3: the other book is an OLDER edition of the same market.
           public.mm_decide_older_same_market(b.other_book, b.this_book) AS x_older,
           -- R3-03: the other book is a copy of the same edition.
           public.mm_decide_same_edition(b.other_book, b.this_book) AS same_edition,
           -- What mm_decide_newer_edition asks of the other book before anything else: same market, not rejected,
           -- a later edition (and not a copy, below). A book that fails this can never set a value aside.
           COALESCE(mo.market = mt.market
                    AND mo.status <> 'rejected'
                    AND (public.mm_edition_date(mo.id), mo.uploaded_at) > (public.mm_edition_date(mt.id), mt.uploaded_at),
                    false) AS x_newer
    FROM (
      SELECT DISTINCT p.manual_id AS this_book, x.manual_id AS other_book
      FROM proved p
      CROSS JOIN LATERAL unnest(p.car_ids, p.car_conds) AS u(car, cond)
      JOIN claims x
        ON x.kind = p.kind
       AND x.spec_key = p.spec_key
       AND x.car = u.car
       AND x.cond IS NOT DISTINCT FROM u.cond
      WHERE p.proved
        AND x.manual_id <> p.manual_id
    ) b
    LEFT JOIN public.maintenance_manual mo ON mo.id = b.other_book
    LEFT JOIN public.maintenance_manual mt ON mt.id = b.this_book
  ),
  -- G8-3: for each proved value + car, does a NEWER edition of the same market print a different value?
  -- Claude R4d-05: the proved values' cars where a NEWER edition of the same market prints a different value (same key
  -- and condition): exactly the books mm_decide_newer_edition looks for first.
  differs AS MATERIALIZED (
    SELECT DISTINCT p.id AS row_id, u.car
    FROM proved p
    CROSS JOIN LATERAL unnest(p.car_ids, p.car_conds) AS u(car, cond)
    JOIN claims x
      ON x.kind = p.kind
     AND x.spec_key = p.spec_key
     AND x.car = u.car
     AND x.cond IS NOT DISTINCT FROM u.cond
    JOIN book_pairs bp ON bp.this_book = p.manual_id AND bp.other_book = x.manual_id
    WHERE p.proved
      AND x.manual_id <> p.manual_id
      AND bp.x_newer
      AND NOT bp.same_edition
      AND CASE
        WHEN p.kind = 'tyre' THEN
          x.tyre_size IS NOT DISTINCT FROM p.tyre_size
          AND x.tyre_pressure IS DISTINCT FROM p.tyre_pressure
        ELSE x.core <> p.core
      END
  ),
  -- Step 5c item 3: exactly the cars a newer edition decides for (the same question as 5b, asked exactly as often).
  newer AS MATERIALIZED (
    SELECT pc.id AS row_id,
           COALESCE(array_agg(pc.car ORDER BY pc.car) FILTER (WHERE ne.title IS NOT NULL), ARRAY[]::uuid[]) AS covered_cars
    FROM proved_cars pc
    -- Claude R4d-05: a newer edition can only decide for a car when a newer edition of the same market prints a
    -- DIFFERENT value for that car, key and condition. Only those cars ask the full edition question.
    CROSS JOIN LATERAL (
      SELECT CASE
               WHEN pc.kind NOT IN ('fluid', 'fuel', 'battery', 'tyre', 'bulb')
                    OR (pc.id, pc.car) IN (SELECT dv.row_id, dv.car FROM differs dv)
                 THEN public.mm_decide_newer_edition(pc.id, pc.car)
             END AS title) ne
    GROUP BY pc.id
  ),
  -- Step 5c item 3: the cars this value is still decided on, and whether a newer edition decides for all of them.
  cars_scope AS MATERIALIZED (
    SELECT p.id,
           p.version_ids,
           COALESCE(n.covered_cars, ARRAY[]::uuid[]) AS covered_cars,
           COALESCE((
             SELECT array_agg(c ORDER BY c)
             FROM unnest(p.version_ids) AS c
             WHERE NOT (c = ANY (COALESCE(n.covered_cars, ARRAY[]::uuid[])))
           ), ARRAY[]::uuid[]) AS open_cars,
           COALESCE(cardinality(COALESCE(n.covered_cars, ARRAY[]::uuid[])) > 0
             AND COALESCE(n.covered_cars, ARRAY[]::uuid[]) @> p.version_ids, false) AS newer_all
    FROM proved p
    LEFT JOIN newer n ON n.row_id = p.id
  ),
  -- Claude R4d-05: every proved value meets the other values on its own cars in ONE hash join (kind, key, car), never
  -- one scan of every claim per value. Same three tests as before, same answers — but Step 5c item 3 leaves out the cars
  -- a newer edition decides for: another book's figure for a covered car is not a reason to hold this value back.
  pairs AS MATERIALIZED (
    SELECT p.id AS row_id,
           bool_or(
             p.kind <> 'tyre'
             AND x.id <> p.id
             AND x.manual_id = p.manual_id
             AND x.core <> p.core
             -- C4c-5: a grade the page allows beside this one is the same value, not a second one.
             AND NOT (x.core = ANY (p.also_cores) OR p.core = ANY (x.also_cores))
           ) AS clash_same_book,
           -- G8-1: a tyre clashes only at the SAME size with a DIFFERENT pressure; another size never clashes.
           -- G8-3: an OLDER edition of the same market never decides for this book, so it is not a clash.
           bool_or(
             x.manual_id <> p.manual_id
             AND CASE
               WHEN p.kind = 'tyre' THEN
                 x.tyre_size IS NOT DISTINCT FROM p.tyre_size
                 AND x.tyre_pressure IS DISTINCT FROM p.tyre_pressure
               ELSE x.core <> p.core
             END
             AND NOT COALESCE(bp.x_older, false)
           ) AS clash_other_book,
           bool_or(
             x.manual_id <> p.manual_id
             AND CASE
               WHEN p.kind = 'tyre' THEN
                 x.tyre_size IS NOT DISTINCT FROM p.tyre_size
                 AND x.tyre_pressure IS NOT DISTINCT FROM p.tyre_pressure
               ELSE x.core = p.core
             END
             -- R3-03: a copy of the same edition is the same book, not a second one.
             AND NOT COALESCE(bp.same_edition, false)
           ) AS agrees_other_book
    FROM proved p
    -- C4c-2: one book's "with rear heater" figure never meets its plain one: the car's own condition must match.
    CROSS JOIN LATERAL unnest(p.car_ids, p.car_conds) AS u(car, cond)
    JOIN claims x
      ON x.kind = p.kind
     AND x.spec_key = p.spec_key
     AND x.car = u.car
     AND x.cond IS NOT DISTINCT FROM u.cond
    LEFT JOIN book_pairs bp ON bp.this_book = p.manual_id AND bp.other_book = x.manual_id
    LEFT JOIN cars_scope cs ON cs.id = p.id
    WHERE p.proved
      AND NOT (u.car = ANY (cs.covered_cars))
    GROUP BY p.id
  ),
  -- Step 5b item 2: two rows of ONE lamp that read the same after the reading (same position, same condition words, same
  -- figure) are one value, not two. The later row is the duplicate and names the earlier one — which may already have been
  -- approved, so the earlier row is read from the table, not only from this batch.
  lamp_rows AS MATERIALIZED (
    SELECT s.id,
           s.manual_id,
           s.status,
           s.created_at,
           private.mm_bulb_position_for(s.key, s.applies_to) AS lamp_position,
           private.mm_spec_condition_for(s.kind, s.key, s.applies_to, s.value) AS cond_note,
           private.mm_spec_value_core(private.mm_spec_value_text(s.kind, s.value)) AS core
    FROM public.maintenance_manual_spec_row s
    WHERE s.kind = 'bulb'
      AND s.status IN ('draft', 'active')
      AND s.manual_id IN (SELECT b.manual_id FROM rows b WHERE b.kind = 'bulb')
  ),
  lamp_dupes AS MATERIALIZED (
    -- Claude review (4 Dec): the row that stays is the APPROVED one, then the oldest (uuid order is random, and
    -- Postgres 17 has no min(uuid)).
    SELECT b.id AS row_id,
           (array_agg(a.id ORDER BY (a.status <> 'active'), a.created_at, a.id::text))[1] AS first_id
    FROM rows b
    JOIN lamp_rows me ON me.id = b.id
    JOIN lamp_rows a
      ON a.manual_id = b.manual_id
     AND a.id <> b.id
     AND ((a.status = 'active' AND me.status <> 'active')
          OR (a.status = me.status AND (a.created_at, a.id::text) < (me.created_at, me.id::text)))
     AND a.lamp_position = b.lamp_position
     AND a.cond_note IS NOT DISTINCT FROM b.cond_note
     AND a.core = b.core
    WHERE b.kind = 'bulb'
      AND b.lamp_position IS NOT NULL
      AND b.core <> ''
    GROUP BY b.id
  ),
  flags AS (
    SELECT p.*,
           cs.covered_cars,
           cs.open_cars,
           cs.newer_all,
           ld.first_id AS duplicate_of,
           f.*
    FROM proved p
    JOIN cars_scope cs ON cs.id = p.id
    LEFT JOIN pairs pr ON pr.row_id = p.id
    LEFT JOIN lamp_dupes ld ON ld.row_id = p.id
    LEFT JOIN LATERAL (
      SELECT
        COALESCE(pr.clash_same_book, false) AS clash_same_book,
        COALESCE(pr.clash_other_book, false) AS clash_other_book,
        COALESCE(pr.agrees_other_book, false) AS agrees_other_book,
        EXISTS (
          SELECT 1
          -- Step 5c item 3: only the cars this value is still decided on (a covered car is the newer book's).
          FROM unnest(cs.open_cars) AS c
          -- Claude R4d-03: the per-car answer was already worked out once for this value (car_conds).
          CROSS JOIN LATERAL (SELECT p.car_conds[array_position(p.car_ids, c)] AS cond) cc
          WHERE CASE
            -- C4c-2: an option figure is checked against the car's option row, never against its base value.
            WHEN cc.cond IS NOT NULL THEN
              EXISTS (
                SELECT 1 FROM public.catalog_spec_value_option o
                WHERE o.spec_key = p.spec_key
                  AND o.vehicle_catalog_id = c
                  AND o.condition_code = cc.cond
                  AND private.mm_spec_value_core(o.value) = p.core
              )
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
                  AND t.condition_code IS NULL
                  AND upper(regexp_replace(t.size, '\s+', '', 'g')) IS NOT DISTINCT FROM p.tyre_size
                  AND t.pressure_kpa IS NOT DISTINCT FROM p.tyre_pressure
              )
            -- G9-4: the car already holds this very bulb under the position code (one row per car and lamp).
            WHEN p.kind = 'bulb' THEN
              EXISTS (
                SELECT 1 FROM public.vehicle_bulb vb
                WHERE vb.vehicle_catalog_id = c
                  AND vb.position = p.spec_key
                  AND private.mm_spec_value_core(private.mm_bulb_value_text(vb.bulb_ref, vb.wattage_w)) = p.core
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
        -- Step 4e: has_range / in_range are INFORMATION ONLY. Nothing in the decision below waits on them any more:
        -- outside the range an agreeing second book, the catalogue or an agreeing second read approves the value, and
        -- the screens explain it ("Outside Roam's normal range - the maker's book prints it", public.mm_spec_outside_range).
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
        -- G9-4: a bulb with no position code waits here, and says which lamp it could not place.
        WHEN NOT f.ok_position THEN 'unknown_lamp'
        -- C4c-1: a condition word Roam knows but cannot use on this figure's key.
        WHEN NOT f.ok_condition THEN 'unknown_condition'
        WHEN NOT f.ok_confidence THEN 'not_sure'
        WHEN NOT f.ok_car THEN 'no_car'
        WHEN NOT f.ok_note THEN 'waits_note'
        WHEN NOT f.ok_key THEN 'bad_key'
        WHEN NOT f.ok_covered THEN 'not_covered'
        -- Step 5b item 2: this is the same lamp, the same figure and the same words as an earlier row of this book.
        WHEN f.duplicate_of IS NOT NULL THEN 'duplicate_row'
        WHEN f.clash_same_book THEN 'same_book'
        -- Step 5c item 3: a newer edition decides for EVERY car this value claims (a value covered for some cars only
        -- is decided on the other cars by the tests below instead).
        WHEN f.newer_all THEN 'newer_edition'
        WHEN f.clash_other_book THEN 'cross_book'
        -- Step 4e: the maker's book is the truth. A value another book prints for this car, or one the catalogue
        -- already holds, approves whatever the normal range says. The range never comes before these two tests (that
        -- was R3-04's order, and it parked correct figures the books print), and it is never a reason to wait.
        WHEN f.agrees_other_book THEN NULL
        WHEN f.agrees_catalogue THEN NULL
        -- Step 4e: a value that only this book prints is approved by a second reader that agrees on the same page
        -- (inside or outside the range alike); a reader that disagrees is the only thing that waits for a person.
        WHEN f.second_read_agrees IS TRUE THEN NULL
        WHEN f.second_read_agrees IS FALSE THEN 'second_read_disagrees'
        -- Step 4e: `needs_second_read` is now the LAST answer, not the answer for values inside the range: any value
        -- that no second book and no catalogue entry backs waits for its second read, whether the range knows it or not.
        ELSE 'needs_second_read'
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
           -- Step 4e: two readers agreed on the same page. The name no longer says "range": the range has nothing to
           -- do with it, and a value the range does not know is approved the same way.
           WHEN d.code IS NULL AND d.second_read_agrees IS TRUE THEN 'second_read'
           ELSE NULL
         END AS test,
         d.code,
         (d.code = 'needs_second_read') AS needs_second_read,
         -- G8-3: a newer edition decides for every car this value claims. Step 5b item 2: a duplicate lamp is set aside
         -- too, naming the row that keeps the value.
         COALESCE((d.code = 'newer_edition' AND d.newer_all) OR d.code = 'duplicate_row', false) AS set_aside,
         -- Step 5c items 1-2: the fixed type the screens count and show (NULL = not set aside).
         CASE
           WHEN d.code = 'newer_edition' AND d.newer_all THEN 'newer_edition'
           WHEN d.code = 'duplicate_row' THEN 'duplicate'
           ELSE NULL
         END AS set_aside_kind,
         -- Step 5c item 3: the cars a newer edition decides for — evidence on the row, never written to a car.
         CASE WHEN cardinality(d.covered_cars) > 0 THEN d.covered_cars ELSE NULL END AS newer_edition_car_ids
  FROM decided d
  ORDER BY d.id;
$function$;

COMMENT ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) IS
  'The decide rule (Step 3, 4a-5c): one answer per waiting value. Step 5c decides a value a newer edition covers for SOME cars only on its other cars, and returns the set-aside type and the covered cars.';

REVOKE ALL ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. One book decided in one transaction: the marks follow the facts, and only the open cars are written (items 1-3)
-- ---------------------------------------------------------------------------
-- A book is "waiting for you" only while it holds a value that waits for a PERSON. A value set aside as an older
-- edition or a duplicate is decided: it stays in the book as evidence, and the book can be checked. (item 1)
CREATE OR REPLACE FUNCTION private.mm_book_status_refresh(p_manual_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_waiting integer;
  v_decided integer;
BEGIN
  SELECT count(*) FILTER (WHERE s.status = 'draft'
                            AND COALESCE(s.set_aside_kind, '') NOT IN ('newer_edition', 'duplicate')),
         count(*) FILTER (WHERE s.status = 'active'
                            OR (s.status = 'draft'
                                AND COALESCE(s.set_aside_kind, '') IN ('newer_edition', 'duplicate')))
    INTO v_waiting, v_decided
  FROM public.maintenance_manual_spec_row s
  WHERE s.manual_id = p_manual_id;

  -- Step 6 item 2: a mark that no longer holds puts the book back in front of a person.
  IF v_waiting > 0 THEN
    UPDATE public.maintenance_manual
    SET status = 'waiting_check',
        updated_at = now()
    WHERE id = p_manual_id
      AND status = 'checked';
    RETURN;
  END IF;

  -- Nothing waits for a person: the book is checked when something was decided (a value live or set aside) and no rule
  -- or page is still open. Same rule as finishIfDone in maintenance_manual_routes.ts.
  IF v_decided > 0
     AND NOT EXISTS (
       SELECT 1 FROM public.maintenance_task_templates t
       WHERE t.manual_id = p_manual_id AND t.archived_at IS NULL AND t.status IN ('draft', 'needs_checking'))
     AND NOT EXISTS (
       SELECT 1 FROM public.maintenance_manual_page_job j
       WHERE j.manual_id = p_manual_id AND j.status IN ('queued', 'reading'))
  THEN
    UPDATE public.maintenance_manual
    SET status = 'checked',
        checked_at = COALESCE(checked_at, now()),
        updated_at = now()
    WHERE id = p_manual_id
      AND status = 'waiting_check';
  END IF;
END;
$fn$;

COMMENT ON FUNCTION private.mm_book_status_refresh(uuid) IS
  'Step 5c item 1: a book waits for a person only while it holds a value that is not set aside. Called by the one place a book is decided.';

REVOKE ALL ON FUNCTION private.mm_book_status_refresh(uuid) FROM PUBLIC, anon, authenticated;

-- The private worker (the return type changes: the run also counts what it set aside).
DROP FUNCTION IF EXISTS private.mm_decide_apply_book(uuid, uuid, integer, uuid);

CREATE OR REPLACE FUNCTION private.mm_decide_apply_book(
  p_run_id uuid,
  p_manual_id uuid,
  p_max_rows integer DEFAULT 500,
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS TABLE (approved integer, waited integer, second_reads_needed integer, truncated boolean, set_aside integer)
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
  v_set_aside integer := 0;
  v_seen integer := 0;
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_max_rows, 500), 5000));
  v_cut boolean := false;
BEGIN
  FOR v_row IN
    SELECT c.spec_row_id, c.verdict, c.test, c.code, c.set_aside, c.set_aside_kind, c.newer_edition_car_ids
    FROM public.mm_decide_classify(p_manual_id, NULL, NULL, v_limit) c
    ORDER BY c.spec_row_id
  LOOP
    -- R3-11: stop at 20 s into the statement (limit 30 s) after at least one value; the caller carries on with this
    -- book next time. Values already approved are no longer drafts, so the book always moves forward.
    IF v_seen > 0 AND clock_timestamp() - now() > interval '20 seconds' THEN
      v_cut := true;
      EXIT;
    END IF;
    v_seen := v_seen + 1;

    -- Step 5c item 3: the cars a newer edition decides for are kept on the row as evidence, never written. Written
    -- only when it changes, so a book of 500 waiting values costs no more than before.
    UPDATE public.maintenance_manual_spec_row s
    SET newer_edition_car_ids = v_row.newer_edition_car_ids,
        updated_at = now()
    WHERE s.id = v_row.spec_row_id
      AND s.status = 'draft'
      AND s.newer_edition_car_ids IS DISTINCT FROM v_row.newer_edition_car_ids;

    -- Step 5c item 2: the mark follows the facts. When nothing sets this value aside any more (the newer value was
    -- rejected, undone, or now agrees) the mark is cleared — whatever the verdict below is. Only a draft is touched,
    -- and only when a mark is really there, so a book of 500 waiting values costs no more than before.
    IF v_row.set_aside_kind IS NULL THEN
      UPDATE public.maintenance_manual_spec_row s
      SET set_aside_kind = NULL,
          updated_at = now()
      WHERE s.id = v_row.spec_row_id
        AND s.status = 'draft'
        AND s.set_aside_kind IN ('newer_edition', 'duplicate');
    END IF;

    IF v_row.verdict = 'approve' THEN
      SELECT s.version_ids INTO v_ids
      FROM public.maintenance_manual_spec_row s WHERE s.id = v_row.spec_row_id;

      -- Step 5c item 3: only the cars this value is still decided on are offered to the one writer.
      IF COALESCE(cardinality(v_row.newer_edition_car_ids), 0) > 0 THEN
        SELECT array_agg(c ORDER BY c) INTO v_ids
        FROM unnest(v_ids) AS c
        WHERE NOT (c = ANY (v_row.newer_edition_car_ids));
      END IF;

      IF v_ids IS NULL OR cardinality(v_ids) = 0 THEN
        v_waited := v_waited + 1;
        CONTINUE;
      END IF;

      IF v_row.test = 'second_book' THEN
        SELECT o.title INTO v_title
        FROM public.mm_decide_other_book(ARRAY[v_row.spec_row_id]) o
        LIMIT 1;
        v_reason := 'second book ' || COALESCE(v_title, 'another book');
      ELSIF v_row.test = 'catalogue' THEN
        v_reason := 'catalogue already holds it';
      ELSE
        -- Step 4e: the other reader read the same page the same way. (Was "range + second read": the range no
        -- longer takes part.)
        v_reason := 'second read';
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
      -- Step 5c item 1: a value set aside is decided, not waiting: it is counted on its own line by the screens and
      -- never in "wait". G8-3 (an older edition) and 5b item 2 (the same lamp printed twice) are the two kinds.
      IF COALESCE(v_row.set_aside, false) THEN
        v_set_aside := v_set_aside + 1;
      ELSE
        v_waited := v_waited + 1;
      END IF;

      -- G8-3: a newer edition decides for EVERY car this value claims, so the value is set aside there. It is kept
      -- (still a draft, still visible) and the screen shows its reason with both books named.
      IF v_row.set_aside_kind = 'newer_edition' THEN
        UPDATE public.maintenance_manual_spec_row s
        SET set_aside_kind = 'newer_edition',
            updated_at = now()
        WHERE s.id = v_row.spec_row_id
          AND s.status = 'draft'
          AND s.set_aside_kind IS DISTINCT FROM 'newer_edition';
      ELSIF v_row.set_aside_kind = 'duplicate' THEN
        UPDATE public.maintenance_manual_spec_row s
        SET set_aside_kind = 'duplicate',
            updated_at = now()
        WHERE s.id = v_row.spec_row_id
          AND s.status = 'draft'
          AND s.set_aside_kind IS DISTINCT FROM 'duplicate';
      END IF;
    END IF;
  END LOOP;

  -- Step 4e: this is the one place a book is decided, so it is also the one place that remembers which books still hold
  -- a value waiting for its second read. The walk, the worker and the "Do the second reads" button all read that list,
  -- so about 500 stored values stop being invisible. A truncated book is left as it is: this call did not see all of it.
  IF NOT (v_cut OR v_seen >= v_limit) THEN
    IF v_needed > 0 THEN
      INSERT INTO public.mm_second_read_book (manual_id, needed, decided_at, updated_at)
      VALUES (p_manual_id, v_needed, now(), now())
      ON CONFLICT (manual_id) DO UPDATE
      SET needed = EXCLUDED.needed,
          decided_at = EXCLUDED.decided_at,
          updated_at = EXCLUDED.updated_at;
    ELSE
      DELETE FROM public.mm_second_read_book q WHERE q.manual_id = p_manual_id;
    END IF;

    -- Step 5c item 1: set-aside values are not waiting, so a book whose only drafts are set aside is checked, and a
    -- book whose mark was just cleared comes back in front of a person.
    PERFORM private.mm_book_status_refresh(p_manual_id);
  END IF;

  approved := v_approved;
  waited := v_waited;
  second_reads_needed := v_needed;
  truncated := v_cut OR (v_seen >= v_limit);
  set_aside := v_set_aside;
  RETURN NEXT;
END;
$fn$;

REVOKE ALL ON FUNCTION private.mm_decide_apply_book(uuid, uuid, integer, uuid) FROM PUBLIC, anon, authenticated;

-- The worker's per-book apply, behind the ONE decide lock. `skipped` is true when another decide is running. The
-- return type gains the set-aside count (item 1), so the wrapper is dropped and re-created.
DROP FUNCTION IF EXISTS public.mm_decide_apply_book(uuid, uuid, integer);

CREATE OR REPLACE FUNCTION public.mm_decide_apply_book(
  p_run_id uuid,
  p_manual_id uuid,
  p_max_rows integer DEFAULT 500
)
RETURNS TABLE (skipped boolean, approved integer, waited integer, second_reads_needed integer, truncated boolean, set_aside integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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
    set_aside := 0;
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
  set_aside := COALESCE(v_counts.set_aside, 0);
  RETURN NEXT;
END;
$fn$;

COMMENT ON FUNCTION public.mm_decide_apply_book(uuid, uuid, integer) IS
  'Decide one finished book and write what it proved, in one transaction, behind the one decide lock. The only writer is still maintenance_manual_spec_approve. Step 5c: the answer says how many values were set aside.';

REVOKE ALL ON FUNCTION public.mm_decide_apply_book(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_apply_book(uuid, uuid, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 4. The run record counts what it set aside (item 1), and the walk decides a marked book again (item 4)
-- ---------------------------------------------------------------------------
-- The run summary reads these counts, so a value set aside is never shown as "waiting for a person". A run that already
-- exists keeps its numbers; the new column starts at 0.
DROP FUNCTION IF EXISTS public.mm_decide_run_finish(uuid, integer, integer, integer, integer, text);

CREATE OR REPLACE FUNCTION public.mm_decide_run_finish(
  p_run_id uuid,
  p_approved integer DEFAULT 0,
  p_waited integer DEFAULT 0,
  p_second_reads integer DEFAULT 0,
  p_second_reads_needed integer DEFAULT 0,
  p_stopped text DEFAULT NULL::text,
  p_set_aside integer DEFAULT 0
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  UPDATE public.mm_decide_run
  SET finished_at = now(),
      approved = GREATEST(0, COALESCE(p_approved, 0)),
      waited = GREATEST(0, COALESCE(p_waited, 0)),
      second_reads = GREATEST(0, COALESCE(p_second_reads, 0)),
      second_reads_needed = GREATEST(0, COALESCE(p_second_reads_needed, 0)),
      set_aside = GREATEST(0, COALESCE(p_set_aside, 0)),
      stopped = NULLIF(btrim(COALESCE(p_stopped, '')), '')
  WHERE id = p_run_id
    AND finished_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'that decide run was not found or is already finished';
  END IF;
END;
$fn$;

REVOKE ALL ON FUNCTION public.mm_decide_run_finish(uuid, integer, integer, integer, integer, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_run_finish(uuid, integer, integer, integer, integer, text, integer) TO service_role;

-- "Run on everything waiting" is ONE run across many calls (one undo for the whole walk): each call adds its counts,
-- and the last call (nothing left) finishes it. A run that is already finished or undone takes nothing more.
DROP FUNCTION IF EXISTS public.mm_decide_run_add(uuid, integer, integer, integer, integer, text, boolean);

CREATE OR REPLACE FUNCTION public.mm_decide_run_add(
  p_run_id uuid,
  p_approved integer DEFAULT 0,
  p_waited integer DEFAULT 0,
  p_second_reads integer DEFAULT 0,
  p_second_reads_needed integer DEFAULT 0,
  p_stopped text DEFAULT NULL::text,
  p_finish boolean DEFAULT false,
  p_set_aside integer DEFAULT 0
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  UPDATE public.mm_decide_run
  SET approved = approved + GREATEST(0, COALESCE(p_approved, 0)),
      waited = waited + GREATEST(0, COALESCE(p_waited, 0)),
      second_reads = second_reads + GREATEST(0, COALESCE(p_second_reads, 0)),
      second_reads_needed = second_reads_needed + GREATEST(0, COALESCE(p_second_reads_needed, 0)),
      set_aside = set_aside + GREATEST(0, COALESCE(p_set_aside, 0)),
      stopped = COALESCE(NULLIF(btrim(COALESCE(p_stopped, '')), ''), stopped),
      finished_at = CASE WHEN COALESCE(p_finish, false) THEN now() ELSE finished_at END
  WHERE id = p_run_id
    AND finished_at IS NULL
    AND undone_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'that decide run was not found, is finished or was undone';
  END IF;
END;
$fn$;

REVOKE ALL ON FUNCTION public.mm_decide_run_add(uuid, integer, integer, integer, integer, text, boolean, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_run_add(uuid, integer, integer, integer, integer, text, boolean, integer) TO service_role;

-- The walk, unchanged in every other way: one run, one lock, a few books a call, the 10 s / 20 s budgets. Step 5c adds
-- the "to decide" list (item 4) and the set-aside count (item 1); its return type changes, so it is dropped first.
DROP FUNCTION IF EXISTS public.mm_decide_apply_books(uuid, uuid, integer, integer, uuid);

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
  done boolean,
  set_aside integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
#variable_conflict use_column
DECLARE
  b record;
  v_counts record;
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_book_limit, 3), 20));
  v_done integer := 0;
  v_approved integer := 0;
  v_waited integer := 0;
  v_needed integer := 0;
  v_set_aside integer := 0;
  v_last uuid := p_after;
  v_left integer := 0;
  v_finish boolean;
  v_run uuid := p_run_id;
  v_prev uuid := p_after;
  v_worked integer := 0;
  v_cut boolean := false;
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
    set_aside := 0;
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

  -- R3-11: a call keeps well inside the 30 s statement limit. Each approval writes ~0.26 s (car checks, history,
  -- catalogue), so three big books could pass 30 s. A call starts no new book after 10 s; inside a book
  -- private.mm_decide_apply_book stops at 20 s and says so (truncated), and the next call carries on with THAT book
  -- (its approved values are no longer drafts, so it always moves forward).
  -- A book already decided since its pages were last read (mm_decide_book_run) is passed over, so pressing Run again
  -- does not redo the books an earlier walk finished.
  FOR b IN
    SELECT d.manual_id, d.books_left
    FROM public.mm_draft_books(p_after, 50) d
    ORDER BY d.manual_id
  LOOP
    v_left := b.books_left::integer;
    EXIT WHEN v_worked >= v_limit;
    EXIT WHEN v_worked > 0 AND clock_timestamp() - now() > interval '10 seconds';

    IF EXISTS (
      SELECT 1
      FROM public.mm_decide_book_run br
      WHERE br.manual_id = b.manual_id
        AND br.decided_at >= COALESCE(
          (SELECT max(j.finished_at) FROM public.maintenance_manual_page_job j WHERE j.manual_id = b.manual_id),
          '-infinity'::timestamptz)
        -- R3-12: and decided under TODAY's rule. When the rule changes (bulbs joined, step 4b), every book counts as
        -- not decided again, so the walk decides it under the new rule.
        AND br.decided_at >= COALESCE((SELECT max(rc.changed_at) FROM public.mm_decide_rule_change rc), '-infinity'::timestamptz)
        -- Step 5c item 4: and nothing asked for it to be decided again since (a value of another book of the same
        -- market changed on a car and key this book holds). The wanted_at is newer than the last decide, so this book
        -- is not passed over.
        AND NOT EXISTS (
          SELECT 1 FROM public.mm_decide_book_todo t
          WHERE t.manual_id = b.manual_id AND t.wanted_at > br.decided_at)
    ) THEN
      v_done := v_done + 1;
      v_prev := b.manual_id;
      v_last := b.manual_id;
      CONTINUE;
    END IF;

    v_worked := v_worked + 1;

    SELECT * INTO v_counts
    FROM private.mm_decide_apply_book(v_run, b.manual_id, p_row_limit, p_actor);

    v_approved := v_approved + COALESCE(v_counts.approved, 0);
    v_waited := v_waited + COALESCE(v_counts.waited, 0);
    v_needed := v_needed + COALESCE(v_counts.second_reads_needed, 0);
    v_set_aside := v_set_aside + COALESCE(v_counts.set_aside, 0);

    -- Only when this call moved the book forward (approved something), so a book can never repeat for ever.
    IF COALESCE(v_counts.truncated, false) AND COALESCE(v_counts.approved, 0) > 0 THEN
      -- Stopped inside this book: the next call starts just before it. The zero uuid sorts before every book.
      v_cut := true;
      v_last := COALESCE(v_prev, '00000000-0000-0000-0000-000000000000'::uuid);
      EXIT;
    END IF;

    v_done := v_done + 1;
    v_prev := b.manual_id;
    v_last := b.manual_id;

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
      -- Step 5c item 4: the book has been decided again, so it is no longer "to decide".
      DELETE FROM public.mm_decide_book_todo t WHERE t.manual_id = b.manual_id;
    END IF;
  END LOOP;

  books_left := GREATEST(0, v_left - v_done);
  done := (books_left = 0 AND NOT v_cut);
  v_finish := done;

  -- The one run adds this call's counts (R3-01): the whole walk stays ONE undo. mm_decide_run_add raises if the run
  -- was undone or finished meanwhile; the caller then starts a new run next time. Step 5c: the set-aside count rides
  -- with it, so the run summary never calls a set-aside value "waiting".
  PERFORM public.mm_decide_run_add(v_run, v_approved, v_waited, 0, v_needed, NULL, v_finish, v_set_aside);

  skipped := false;
  run_id := v_run;
  -- The screen stops when a call reports no book: a call that stopped inside a book still counts it as worked on.
  books_done := GREATEST(v_done, CASE WHEN v_cut THEN 1 ELSE 0 END);
  next_after := v_last;
  approved := v_approved;
  waited := v_waited;
  second_reads_needed := v_needed;
  set_aside := v_set_aside;
  RETURN NEXT;
END;
$fn$;

COMMENT ON FUNCTION public.mm_decide_apply_books(uuid, uuid, integer, integer, uuid) IS
  'The "Run on everything waiting" walk: a few books a call, one transaction, behind the one decide lock, no second read. Opens the one run on its first call, decides again every book marked "to decide" (Step 5c item 4), records each finished book in mm_decide_book_run and adds the counts to that run.';

REVOKE ALL ON FUNCTION public.mm_decide_apply_books(uuid, uuid, integer, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_apply_books(uuid, uuid, integer, integer, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 5. The ONE approve writer: it writes only the open cars, keeps the newer book's cars as evidence, and clears the
--    set-aside mark (items 2-4)
-- ---------------------------------------------------------------------------
-- Unchanged in every other way (same refusals, same history, same undo, the same single writer of a maker value).
-- Step 5c adds three things:
--   * a car a newer edition decides for is refused (whether or not that newer figure is approved yet) and remembered
--     on the row in newer_edition_car_ids (item 3) — evidence, never written;
--   * approving clears set_aside_kind, so a live value is never shown as set aside (item 2, the 27 stale marks);
--   * the other books of the same market that hold a value for a car this approve wrote are marked "to decide", so a
--     value they set aside comes back by itself when this figure is rejected or undone (item 4).
CREATE OR REPLACE FUNCTION public.maintenance_manual_spec_approve(p_spec_id uuid, p_version_ids uuid[] DEFAULT NULL::uuid[], p_actor uuid DEFAULT NULL::uuid, p_rule_reason text DEFAULT NULL::text, p_rule_run uuid DEFAULT NULL::uuid)
 RETURNS TABLE(written_version_id uuid, target_table text, old_value text, new_value text, changed boolean, refused_reason text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_watts text;
  r public.maintenance_manual_spec_row%ROWTYPE;
  m public.maintenance_manual%ROWTYPE;
  v_ids uuid[];
  v_id uuid;
  v_printed integer;
  v_text text;
  v_old text;
  v_target text;
  v_note text;
  v_before jsonb;
  v_after jsonb;
  v_reason text;
  v_newer text;
  v_key text;
  v_new_value text;
  v_written uuid[] := ARRAY[]::uuid[];
  v_covered uuid[] := ARRAY[]::uuid[];
  v_other_id uuid;
  v_other_value text;
  v_also text;
  v_spec_old text;
  v_pos text;
  v_printed_lamp text;
  v_cond_note text;
  v_cond_code text;
  v_car_cond text;
  v_is_option boolean;
  v_this_cond text;
  v_car_words text;
BEGIN
  SELECT * INTO r FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'spec row % not found', p_spec_id;
  END IF;

  SELECT * INTO m FROM public.maintenance_manual mm WHERE mm.id = r.manual_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'manual % not found', r.manual_id;
  END IF;

  IF r.status <> 'draft' THEN
    RAISE EXCEPTION 'this value is already %', r.status
      USING HINT = 'Only a draft can be approved.';
  END IF;

  v_ids := COALESCE(NULLIF(p_version_ids, ARRAY[]::uuid[]), r.version_ids);
  IF v_ids IS NULL OR cardinality(v_ids) = 0 THEN
    RAISE EXCEPTION 'choose at least one version for this value'
      USING HINT = 'A value is written to catalogue versions, never to the whole model.';
  END IF;

  -- Which figure this coolant line is: the engine's, the power control unit's, the intercooler's or the fuel-cell
  -- stack's (BU-ENG-41). Each keeps its own key, so none is ever written over the car's main coolant. G9: a bulb's key
  -- is its position code. C4c-4: a front differential, a total fill, a clutch or a power-steering fluid has its own key.
  v_key := private.mm_spec_key_of(r.kind, r.key, r.applies_to);
  v_new_value := private.mm_spec_value_text(r.kind, r.value);
  -- G9-4: the lamp position this row is filed under (NULL when Roam does not know the printed lamp).
  v_pos := private.mm_bulb_position_for(r.key, r.applies_to);
  -- The words the page printed, kept beside the code as evidence: the reader's own field when it set one (G9-3), the
  -- row's key otherwise.
  v_printed_lamp := COALESCE(NULLIF(btrim(COALESCE(r.value ->> 'printed_name', '')), ''), r.key);
  -- C4c-1 / C4c-8: the words the page printed for this figure. The condition a CAR stores it under is read per car
  -- below (private.mm_condition_for_car): the narrowing words say which cars the figure is for, and the option word is
  -- the condition. A "without / except X" remark is the car's base figure. A bulb's key is a lamp position, so a bulb
  -- never carries an option.
  v_cond_note := private.mm_spec_condition_for(r.kind, r.key, r.applies_to);
  IF v_cond_note IS NOT NULL AND left(v_cond_note, 1) <> '?' AND r.kind <> 'bulb' THEN
    v_cond_code := v_cond_note;
  END IF;

  -- L2 (CR-04): the other grades the maker allows. `value` stays one grade; the rest is kept in the note, in the order
  -- the page printed them, without repeating the main grade. NULL when the page printed none.
  IF jsonb_typeof(r.value -> 'also') = 'array' THEN
    SELECT string_agg(btrim(e), ', ' ORDER BY ord)
      INTO v_also
    FROM jsonb_array_elements_text(r.value -> 'also') WITH ORDINALITY AS t(e, ord)
    WHERE btrim(e) <> ''
      AND lower(btrim(e)) <> lower(btrim(v_new_value));
    IF v_also IS NOT NULL THEN
      v_also := 'Also allowed: ' || v_also;
    END IF;
  END IF;

  v_printed := r.evidence_page - COALESCE(m.page_offset, 0);
  v_note := format(
    'Read from %s (%s), printed page %s.',
    m.title,
    COALESCE(m.market, 'market unknown'),
    v_printed
  );
  -- G9-4: the printed lamp name stays with the car's row, under the position code.
  IF r.kind = 'bulb' THEN
    v_note := v_note || format(' Printed as "%s".', v_printed_lamp);
  END IF;
  -- C4c-7: the printed condition stays with the car's row, under the option.
  IF v_cond_code IS NOT NULL THEN
    v_note := v_note || format(' Printed as "%s".', btrim(COALESCE(r.applies_to, '')));
  END IF;

  FOREACH v_id IN ARRAY v_ids LOOP
    -- --- CR-06: a refused car is skipped and reported; it never loses the value for the other cars ------
    v_reason := public.mm_manual_covers_car(m.id, v_id);
    IF v_reason IS NOT NULL THEN
      written_version_id := v_id;
      target_table := NULL;
      old_value := NULL;
      new_value := NULL;
      changed := false;
      refused_reason := v_reason;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- G9-2/G9-4: Roam never guesses a lamp, so a bulb it cannot place is refused for every car the same way.
    IF r.kind = 'bulb' AND v_pos IS NULL THEN
      written_version_id := v_id;
      target_table := NULL;
      old_value := NULL;
      new_value := NULL;
      changed := false;
      refused_reason := format('Roam does not know the lamp "%s", so it cannot be filed under a lamp position', left(v_printed_lamp, 160));
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- C4c-3 / C4c-8 / C4c-9: what the printed words mean for THIS car. '~' = the car's own row names the opposite
    -- kind, so the figure is another car's: it is skipped and listed (CR-06), never written on the wrong car.
    v_car_cond := private.mm_spec_condition_of(r.kind, r.key, r.applies_to, v_id);
    IF v_car_cond = '~' THEN
      SELECT NULLIF(btrim(concat_ws(' ', vc.drivetrain, vc.transmission)), '') INTO v_car_words
      FROM public.vehicle_catalog vc WHERE vc.id = v_id;
      written_version_id := v_id;
      target_table := NULL;
      old_value := NULL;
      new_value := NULL;
      changed := false;
      refused_reason := format(
        'the catalogue records this car as %s, so the %s figure is another car''s figure',
        COALESCE(v_car_words, 'a different drive or gearbox'), COALESCE(v_cond_code, r.key));
      RETURN NEXT;
      CONTINUE;
    END IF;
    v_is_option := (v_car_cond IS NOT NULL);
    v_this_cond := v_car_cond;

    -- Step 5c item 3: a car the decide proved a newer edition decides for is never written here, even while that newer
    -- figure is not approved yet. Those cars are already on the row as evidence (newer_edition_car_ids), so this is a
    -- cheap refusal, and it means one writer can never write them, whoever asked.
    IF COALESCE(r.newer_edition_car_ids, ARRAY[]::uuid[]) @> ARRAY[v_id] THEN
      v_covered := v_covered || v_id;
      written_version_id := v_id;
      target_table := NULL;
      old_value := NULL;
      new_value := NULL;
      changed := false;
      refused_reason := 'a newer edition of the same market decides for that car, so this figure is not written there';
      RETURN NEXT;
      CONTINUE;
    END IF;

    v_newer := public.mm_newer_edition_value(r.id, v_id);
    IF v_newer IS NOT NULL THEN
      -- Step 5c item 3: this car belongs to the newer edition. It is evidence on the row, never written.
      v_covered := v_covered || v_id;
      written_version_id := v_id;
      target_table := NULL;
      old_value := NULL;
      new_value := NULL;
      changed := false;
      refused_reason := format('a newer edition already gives this figure for that car: %s', v_newer);
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- S4 (a): one book, one value per car and key and condition ---------------------------------------
    IF r.kind <> 'tyre' THEN
      v_other_id := NULL;
      v_other_value := NULL;
      SELECT a.id, private.mm_spec_value_text(a.kind, a.value)
        INTO v_other_id, v_other_value
      FROM public.maintenance_manual_spec_row a
      WHERE a.manual_id = r.manual_id
        AND a.status = 'active'
        AND a.kind = r.kind
        AND a.id <> r.id
        AND private.mm_spec_key_of(a.kind, a.key, a.applies_to) = v_key
        AND v_id = ANY (a.version_ids)
        -- C4c-2: the same condition only. A book's "with rear heater" figure and its plain one are two figures, not
        -- two values for one car.
        AND private.mm_spec_condition_of(a.kind, a.key, a.applies_to, v_id) IS NOT DISTINCT FROM v_this_cond
        AND private.mm_spec_value_core(private.mm_spec_value_text(a.kind, a.value))
            <> private.mm_spec_value_core(v_new_value)
      LIMIT 1;
      IF v_other_id IS NOT NULL THEN
        written_version_id := v_id;
        target_table := NULL;
        old_value := NULL;
        new_value := NULL;
        changed := false;
        refused_reason := format(
          'this book already gives this car %s for %s; this value is %s',
          COALESCE(NULLIF(v_other_value, ''), 'an empty value'),
          v_key,
          COALESCE(NULLIF(v_new_value, ''), 'an empty value')
        );
        RETURN NEXT;
        CONTINUE;
      END IF;
    END IF;

    v_old := NULL;
    v_target := NULL;
    v_before := NULL;
    v_after := NULL;
    v_spec_old := NULL;
    refused_reason := NULL;

    -- --- a plain catalogue column: oil capacity, coolant capacity, fuel tank -------------------------
    -- C4c-2: an option figure never overwrites the car's own column; it is written to its option row below.
    IF NOT v_is_option
       AND r.kind IN ('fluid', 'fuel')
       AND v_key IN ('engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity') THEN      v_target := 'vehicle_catalog';
      v_text := btrim(COALESCE(r.value ->> 'value', ''));
      IF v_text = '' THEN
        RAISE EXCEPTION 'the value for % is empty', r.key;
      END IF;

      EXECUTE format('SELECT %I::text FROM public.vehicle_catalog WHERE id = $1', r.key)
        INTO v_old USING v_id;
      EXECUTE format('UPDATE public.vehicle_catalog SET %I = $1::numeric WHERE id = $2', r.key)
        USING v_text, v_id;

      SELECT s.value INTO v_spec_old
      FROM public.catalog_spec_value s
      WHERE s.scope = 'variant' AND s.spec_key = r.key AND s.vehicle_catalog_id = v_id;

      v_before := jsonb_build_object('column', r.key, 'value', v_old, 'spec_value', v_spec_old);
      v_after := jsonb_build_object(
        'column', r.key, 'value', v_text, 'spec_key', r.key,
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := v_text;
      changed := v_old IS DISTINCT FROM v_text;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text, v_before, v_after);

      -- Step 5a item 6 / R5-03: the catalogue column and the catalog_spec_value stamp are written together, so a car
      -- that had no row for this key gets one now. Before, only an EXISTING row was updated, so 272 oil / 243 coolant /
      -- 338 fuel-tank cars carried an approved maker figure with no "from the maker's book" stamp — and the car page's
      -- range flag (public.mm_car_outside_range) never saw it.
      INSERT INTO public.catalog_spec_value (
        spec_key, scope, vehicle_catalog_id, value, evidence_url, verified_by, verified_at,
        trust, trust_route, source_note
      ) VALUES (
        r.key, 'variant', v_id, v_text, 'r2:private/' || m.file_key, p_actor, now(),
        'confirmed', 'maker_document', concat_ws(' ', v_note, v_also)
      )
      ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant' DO UPDATE
      SET value = EXCLUDED.value,
          evidence_url = EXCLUDED.evidence_url,
          verified_by = EXCLUDED.verified_by,
          verified_at = EXCLUDED.verified_at,
          trust = EXCLUDED.trust,
          trust_route = EXCLUDED.trust_route,
          source_note = EXCLUDED.source_note;
      v_written := v_written || v_id;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- tyres: one row per position and size and condition (a full-load pressure is its own row) ------
    IF r.kind = 'tyre' THEN
      v_target := 'vehicle_tyre';
      v_text := btrim(COALESCE(r.value ->> 'size', ''));
      IF v_text = '' OR r.key NOT IN ('front', 'rear', 'spare') THEN
        RAISE EXCEPTION 'a tyre value needs a position (front/rear/spare) and a size';
      END IF;

      SELECT concat_ws(' ', t.size, t.pressure_kpa || ' kPa')
        INTO v_old
      FROM public.vehicle_tyre t
      WHERE t.vehicle_catalog_id = v_id
        AND t.position = r.key
        AND t.condition_code IS NOT DISTINCT FROM v_this_cond
      ORDER BY (t.is_optional = COALESCE((r.value ->> 'is_optional')::boolean, false)) DESC, t.size
      LIMIT 1;

      IF v_this_cond IS NULL THEN
        INSERT INTO public.vehicle_tyre (
          vehicle_catalog_id, position, size, load_speed_index, wheel_size, pressure_kpa, is_optional,
          source_note, evidence_url, manual_id, evidence_page
        ) VALUES (
          v_id,
          r.key,
          v_text,
          NULLIF(btrim(COALESCE(r.value ->> 'load_speed_index', '')), ''),
          NULLIF(btrim(COALESCE(r.value ->> 'wheel_size', '')), ''),
          NULLIF(btrim(COALESCE(r.value ->> 'pressure_kpa', '')), '')::integer,
          COALESCE((r.value ->> 'is_optional')::boolean, false),
          v_note,
          'r2:private/' || m.file_key,
          m.id,
          r.evidence_page
        )
        ON CONFLICT (vehicle_catalog_id, position, size) WHERE condition_code IS NULL DO UPDATE
        SET load_speed_index = EXCLUDED.load_speed_index,
            wheel_size = EXCLUDED.wheel_size,
            pressure_kpa = EXCLUDED.pressure_kpa,
            is_optional = EXCLUDED.is_optional,
            source_note = EXCLUDED.source_note,
            evidence_url = EXCLUDED.evidence_url,
            manual_id = EXCLUDED.manual_id,
            evidence_page = EXCLUDED.evidence_page,
            updated_at = now();
      ELSE
        INSERT INTO public.vehicle_tyre (
          vehicle_catalog_id, position, size, load_speed_index, wheel_size, pressure_kpa, is_optional,
          condition_code, source_note, evidence_url, manual_id, evidence_page
        ) VALUES (
          v_id,
          r.key,
          v_text,
          NULLIF(btrim(COALESCE(r.value ->> 'load_speed_index', '')), ''),
          NULLIF(btrim(COALESCE(r.value ->> 'wheel_size', '')), ''),
          NULLIF(btrim(COALESCE(r.value ->> 'pressure_kpa', '')), '')::integer,
          COALESCE((r.value ->> 'is_optional')::boolean, false),
          v_this_cond,
          v_note,
          'r2:private/' || m.file_key,
          m.id,
          r.evidence_page
        )
        ON CONFLICT (vehicle_catalog_id, position, size, condition_code) WHERE condition_code IS NOT NULL DO UPDATE
        SET load_speed_index = EXCLUDED.load_speed_index,
            wheel_size = EXCLUDED.wheel_size,
            pressure_kpa = EXCLUDED.pressure_kpa,
            is_optional = EXCLUDED.is_optional,
            source_note = EXCLUDED.source_note,
            evidence_url = EXCLUDED.evidence_url,
            manual_id = EXCLUDED.manual_id,
            evidence_page = EXCLUDED.evidence_page,
            updated_at = now();
      END IF;

      v_after := jsonb_build_object(
        'position', r.key, 'size', v_text,
        'condition', v_this_cond,
        'pressure_kpa', r.value ->> 'pressure_kpa',
        'is_optional', COALESCE((r.value ->> 'is_optional')::boolean, false),
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := concat_ws(' ', v_text, COALESCE(r.value ->> 'pressure_kpa', '') || ' kPa');
      changed := true;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
        jsonb_build_object('position', r.key, 'value', v_old, 'condition', v_this_cond), v_after);
      v_written := v_written || v_id;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- bulbs: one row per lamp position (G9-4: the position is the list's code) ---------------------
    IF r.kind = 'bulb' THEN
      v_target := 'vehicle_bulb';
      v_text := btrim(COALESCE(r.value ->> 'bulb_ref', ''));
      -- 74-32: the word Unknown is not a bulb; a lamp table that prints only watts is stored as its watts (BU-ENG-57).
      IF v_text ~* '^[[:space:]]*unknown[[:space:]]*$' THEN
        v_text := '';
      END IF;
      v_watts := btrim(regexp_replace(COALESCE(r.value ->> 'wattage_w', r.value ->> 'watts', ''), '[[:space:]]*W$', '', 'i'));
      IF v_text = '' AND v_watts = '' AND NOT COALESCE((r.value ->> 'is_led')::boolean, false) THEN
        RAISE EXCEPTION 'a bulb value needs the bulb or the wattage the page prints';
      END IF;

      SELECT NULLIF(concat_ws(' ', NULLIF(b.bulb_ref, ''), b.wattage_w || ' W'), '') INTO v_old
      FROM public.vehicle_bulb b
      WHERE b.vehicle_catalog_id = v_id AND b.position = v_pos;

      INSERT INTO public.vehicle_bulb (
        vehicle_catalog_id, position, bulb_ref, wattage_w, is_led, grade_note, source_note,
        evidence_url, manual_id, evidence_page
      ) VALUES (
        v_id,
        v_pos,
        v_text,
        NULLIF(v_watts, ''),
        COALESCE((r.value ->> 'is_led')::boolean, false),
        NULLIF(btrim(COALESCE(r.value ->> 'grade_note', '')), ''),
        v_note,
        'r2:private/' || m.file_key,
        m.id,
        r.evidence_page
      )
      ON CONFLICT (vehicle_catalog_id, position) DO UPDATE
      SET bulb_ref = EXCLUDED.bulb_ref,
          wattage_w = EXCLUDED.wattage_w,
          is_led = EXCLUDED.is_led,
          grade_note = EXCLUDED.grade_note,
          source_note = EXCLUDED.source_note,
          evidence_url = EXCLUDED.evidence_url,
          manual_id = EXCLUDED.manual_id,
          evidence_page = EXCLUDED.evidence_page,
          updated_at = now();

      v_after := jsonb_build_object(
        'position', v_pos, 'bulb_ref', v_text,
        'wattage_w', NULLIF(v_watts, ''),
        'printed_name', v_printed_lamp,
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := NULLIF(concat_ws(' ', NULLIF(v_text, ''), NULLIF(v_watts, '') || ' W'), '');
      changed := v_old IS DISTINCT FROM new_value;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
        jsonb_build_object('position', v_pos, 'value', v_old, 'printed_name', v_printed_lamp), v_after);
      v_written := v_written || v_id;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- C4c-2: an option figure is its own row, under its own condition -------------------------------
    IF v_is_option THEN
      v_target := 'catalog_spec_value_option';
      v_text := btrim(COALESCE(r.value ->> 'value', ''));
      IF v_text = '' THEN
        RAISE EXCEPTION 'the value for % is empty', v_key;
      END IF;

      SELECT s.value INTO v_old
      FROM public.catalog_spec_value_option s
      WHERE s.spec_key = v_key AND s.vehicle_catalog_id = v_id AND s.condition_code = v_this_cond;

      INSERT INTO public.catalog_spec_value_option (
        spec_key, vehicle_catalog_id, condition_code, value, evidence_url, verified_by, verified_at,
        trust, trust_route, source_note
      ) VALUES (
        v_key, v_id, v_this_cond, v_text, 'r2:private/' || m.file_key, p_actor, now(),
        'confirmed', 'maker_document',
        v_note || COALESCE(' ' || NULLIF(btrim(COALESCE(r.value ->> 'note', '')), ''), '') || COALESCE(' ' || v_also, '')
      )
      ON CONFLICT (spec_key, vehicle_catalog_id, condition_code) DO UPDATE
      SET value = EXCLUDED.value,
          evidence_url = EXCLUDED.evidence_url,
          verified_by = EXCLUDED.verified_by,
          verified_at = EXCLUDED.verified_at,
          trust = EXCLUDED.trust,
          trust_route = EXCLUDED.trust_route,
          source_note = EXCLUDED.source_note;

      v_after := jsonb_build_object(
        'spec_key', v_key, 'condition', v_this_cond, 'value', v_text,
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := v_text;
      changed := v_old IS DISTINCT FROM v_text;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
        jsonb_build_object('spec_key', v_key, 'condition', v_this_cond, 'value', v_old), v_after);
      v_written := v_written || v_id;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- everything else is a named spec value on the version ---------------------------------------
    v_target := 'catalog_spec_value';
    v_text := btrim(COALESCE(r.value ->> 'value', ''));
    IF v_text = '' THEN
      RAISE EXCEPTION 'the value for % is empty', v_key;
    END IF;

    SELECT s.value INTO v_old
    FROM public.catalog_spec_value s
    WHERE s.scope = 'variant' AND s.spec_key = v_key AND s.vehicle_catalog_id = v_id;

    INSERT INTO public.catalog_spec_value (
      spec_key, scope, vehicle_catalog_id, value, evidence_url, verified_by, verified_at,
      trust, trust_route, source_note
    ) VALUES (
      v_key, 'variant', v_id, v_text, 'r2:private/' || m.file_key, p_actor, now(),
      'confirmed', 'maker_document',
      v_note || COALESCE(' ' || NULLIF(btrim(COALESCE(r.value ->> 'note', '')), ''), '') || COALESCE(' ' || v_also, '')
    )
    ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant' DO UPDATE
    SET value = EXCLUDED.value,
        evidence_url = EXCLUDED.evidence_url,
        verified_by = EXCLUDED.verified_by,
        verified_at = EXCLUDED.verified_at,
        trust = EXCLUDED.trust,
        trust_route = EXCLUDED.trust_route,
        source_note = EXCLUDED.source_note;

    v_after := jsonb_build_object(
      'spec_key', v_key, 'value', v_text,
      'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
      'printed_page', v_printed, 'spec_row_id', r.id
    );
    written_version_id := v_id;
    target_table := v_target;
    old_value := v_old;
    new_value := v_text;
    changed := v_old IS DISTINCT FROM v_text;
    PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
      jsonb_build_object('spec_key', v_key, 'value', v_old), v_after);
    v_written := v_written || v_id;
    RETURN NEXT;
  END LOOP;

  IF cardinality(v_written) > 0 THEN
    UPDATE public.maintenance_manual_spec_row
    SET status = 'active',
        confidence = 'confirmed',
        version_ids = v_written,
        verified_by = p_actor,
        verified_at = now(),
        approved_by_rule = p_rule_reason IS NOT NULL,
        approval_reason = p_rule_reason,
        approval_run_id = p_rule_run,
        -- Step 5c item 2: a live value is never set aside. The mark is cleared, and the car page / count stop saying
        -- "an older edition" about a value that is on the car.
        set_aside_kind = NULL,
        -- Step 5c item 3: the cars the newer edition decides for stay on the row as evidence (they are not in
        -- version_ids any more, so nothing ever writes them). NULL when this value has no such car.
        newer_edition_car_ids = (
          SELECT NULLIF(array_agg(DISTINCT c ORDER BY c), ARRAY[]::uuid[])
          FROM unnest(COALESCE(r.newer_edition_car_ids, ARRAY[]::uuid[]) || v_covered) AS c
          WHERE NOT (c = ANY (v_written))
        ),
        updated_at = now()
    WHERE id = p_spec_id;

    -- Step 5c item 4: the other books of the same market that hold a value for a car this approve just wrote are
    -- decided again, so a set-aside value comes back by itself if this figure is rejected or undone.
    PERFORM public.mm_decide_books_todo_add(
      m.id, r.kind, r.key, r.applies_to, v_written,
      format('approved in %s', COALESCE(NULLIF(btrim(m.title), ''), 'another book')));
  END IF;
END;
$function$;

COMMENT ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid, text, uuid) IS
  'The ONE writer of a maker value: writes only the cars the newer edition does not decide for, keeps those cars in newer_edition_car_ids, clears the set-aside mark, and marks the other books of the same market "to decide" (Step 5c).';

REVOKE ALL ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid, text, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 6. Rejecting and undoing a value also tell the other books (item 4)
-- ---------------------------------------------------------------------------
-- Same refusals, same words, same 9.4 rule (a rejected value points at no car). Step 5c adds: the cars it was on are
-- remembered before they are cleared, the newer-edition evidence is dropped (the value is not on any car), and the
-- other books of the same market that hold a value for those cars are marked "to decide".
CREATE OR REPLACE FUNCTION public.maintenance_manual_spec_reject(p_spec_id uuid, p_reason text, p_actor uuid DEFAULT NULL::uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_reason text := btrim(COALESCE(p_reason, ''));
  v_cars uuid[];
  v_kind text;
  v_key text;
  v_applies text;
  v_manual uuid;
  v_title text;
BEGIN
  SELECT s.version_ids, s.kind, s.key, s.applies_to, s.manual_id
    INTO v_cars, v_kind, v_key, v_applies, v_manual
  FROM public.maintenance_manual_spec_row s
  WHERE s.id = p_spec_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'spec row % not found', p_spec_id;
  END IF;

  IF length(v_reason) < 10 THEN
    RAISE EXCEPTION 'A reason of at least 10 characters is required to reject a value.';
  END IF;

  UPDATE public.maintenance_manual_spec_row
  SET status = 'rejected',
      reject_reason = v_reason,
      -- A value left out is on no car (review 9.4).
      version_ids = ARRAY[]::uuid[],
      -- Step 5c item 3: the newer-edition evidence belongs to the cars, and the value now points at none.
      newer_edition_car_ids = NULL,
      verified_by = p_actor,
      verified_at = now(),
      updated_at = now()
  WHERE id = p_spec_id
    AND status = 'draft';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'this value is no longer a draft, so it cannot be rejected';
  END IF;

  -- Step 5c item 4: the older books holding a value for one of these cars can be decided again.
  SELECT NULLIF(btrim(m.title), '') INTO v_title
  FROM public.maintenance_manual m
  WHERE m.id = v_manual;
  PERFORM public.mm_decide_books_todo_add(
    v_manual, v_kind, v_key, v_applies, COALESCE(v_cars, ARRAY[]::uuid[]),
    format('rejected in %s', COALESCE(v_title, 'another book')));

  -- Step 5c item 1: the value is decided (left out), so the book may be checked now.
  PERFORM private.mm_book_status_refresh(v_manual);
END;
$function$;

COMMENT ON FUNCTION public.maintenance_manual_spec_reject(uuid, text, uuid) IS
  'Reject one value with a reason; it points at no car (9.4). Step 5c: drops the newer-edition evidence and marks the other books of the same market "to decide".';

REVOKE ALL ON FUNCTION public.maintenance_manual_spec_reject(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_spec_reject(uuid, text, uuid) TO service_role;

-- The undo, unchanged in what it restores: every value of the run goes back to a draft, every catalogue row the run
-- wrote is put back, and the run is stamped undone. Step 5c adds: the cars the newer edition kept as evidence go back
-- into version_ids (the value is waiting again, for all its cars), the set-aside mark is cleared (the decide works the
-- facts out again), and the other books of the same market are marked "to decide".
CREATE OR REPLACE FUNCTION public.mm_decide_undo(p_run_id uuid, p_actor uuid DEFAULT NULL::uuid)
 RETURNS TABLE(rows_returned integer, values_restored integer, values_kept integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r record;
  h record;
  v_rows integer := 0;
  v_vals integer := 0;
  v_kept integer := 0;
  v_now text;
  v_n integer;
  v_before text;
  v_after_value text;
  v_car uuid;
  v_pos text;
  v_size text;
  v_pressure integer;
  v_ref text;
  v_watts text;
  v_parts text[];
  v_cond text;
BEGIN
  PERFORM 1 FROM public.mm_decide_run d
  WHERE d.id = p_run_id AND d.mode = 'apply' AND d.undone_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'that run was not found or has already been undone';
  END IF;

  FOR r IN
    SELECT s.id, s.manual_id, s.kind, s.key, s.applies_to, s.version_ids, s.newer_edition_car_ids
    FROM public.maintenance_manual_spec_row s
    WHERE s.approval_run_id = p_run_id
      AND s.approved_by_rule
      AND s.status = 'active'
    ORDER BY s.id
  LOOP
    FOR h IN
      SELECT a.table_name, a.before, a.after
      FROM public.dominion_audit_log a
      WHERE a.action = 'spec_approve'
        AND a.after ->> 'spec_row_id' = r.id::text
        AND a.after ->> 'manual_id' = r.manual_id::text
      ORDER BY a.id DESC
    LOOP
      v_before := h.before ->> 'value';
      v_car := NULLIF(h.after ->> 'vehicle_catalog_id', '')::uuid;
      v_pos := h.after ->> 'position';
      v_cond := NULLIF(h.after ->> 'condition', '');

      IF h.table_name = 'vehicle_catalog' THEN
        -- A catalogue column (oil / coolant / fuel tank). NULL means the car had nothing there.
        IF (h.before ->> 'column') IS NOT NULL AND v_car IS NOT NULL THEN
          EXECUTE format('SELECT %I::text FROM public.vehicle_catalog WHERE id = $1', h.before ->> 'column')
            INTO v_now USING v_car;
        END IF;
        IF (h.before ->> 'column') IS NOT NULL AND v_car IS NOT NULL
           AND v_now::numeric IS DISTINCT FROM NULLIF(h.after ->> 'value', '')::numeric THEN
          v_kept := v_kept + 1;
        ELSIF (h.before ->> 'column') IS NOT NULL AND v_car IS NOT NULL THEN
          IF v_before IS NULL THEN
            EXECUTE format('UPDATE public.vehicle_catalog SET %I = NULL WHERE id = $1', h.before ->> 'column')
              USING v_car;
          ELSE
            EXECUTE format('UPDATE public.vehicle_catalog SET %I = $1::numeric WHERE id = $2', h.before ->> 'column')
              USING v_before, v_car;
          END IF;
          v_vals := v_vals + 1;
        END IF;
        -- The named spec the same write also corrected (an older import), restored to what it held before.
        IF (h.before ->> 'spec_value') IS NOT NULL AND v_car IS NOT NULL THEN
          UPDATE public.catalog_spec_value s
          SET value = h.before ->> 'spec_value'
          WHERE s.scope = 'variant'
            AND s.spec_key = h.before ->> 'column'
            AND s.vehicle_catalog_id = v_car
            AND s.value = h.after ->> 'value';
          GET DIAGNOSTICS v_n = ROW_COUNT;
          IF v_n > 0 THEN v_vals := v_vals + 1; ELSE v_kept := v_kept + 1; END IF;
        -- Claude review R5c-01: since Step 5a (R5-03) the approve also CREATES the maker stamp when the car had none
        -- (before.spec_value is NULL). Taking the value back removes that stamp too — only when the column really went
        -- back (a figure written since stays, with its stamp).
        ELSIF (h.before ->> 'column') IS NOT NULL AND v_car IS NOT NULL THEN
          EXECUTE format('SELECT %I::text FROM public.vehicle_catalog WHERE id = $1', h.before ->> 'column')
            INTO v_now USING v_car;
          IF v_now::numeric IS DISTINCT FROM NULLIF(h.after ->> 'value', '')::numeric THEN
            DELETE FROM public.catalog_spec_value s
            WHERE s.scope = 'variant'
              AND s.spec_key = h.before ->> 'column'
              AND s.vehicle_catalog_id = v_car
              AND s.trust_route = 'maker_document'
              AND s.value = h.after ->> 'value';
          END IF;
        END IF;

      ELSIF h.table_name = 'catalog_spec_value' THEN
        IF v_car IS NOT NULL AND (h.before ->> 'spec_key') IS NOT NULL THEN
          IF v_before IS NULL THEN
            -- The approval created the row: taking the value back means removing it.
            DELETE FROM public.catalog_spec_value s
            WHERE s.scope = 'variant'
              AND s.spec_key = h.before ->> 'spec_key'
              AND s.vehicle_catalog_id = v_car
              AND s.value = h.after ->> 'value';
          ELSE
            UPDATE public.catalog_spec_value s
            SET value = v_before
            WHERE s.scope = 'variant'
              AND s.spec_key = h.before ->> 'spec_key'
              AND s.vehicle_catalog_id = v_car
              AND s.value = h.after ->> 'value';
          END IF;
          GET DIAGNOSTICS v_n = ROW_COUNT;
          IF v_n > 0 THEN v_vals := v_vals + 1; ELSE v_kept := v_kept + 1; END IF;
        END IF;

      ELSIF h.table_name = 'catalog_spec_value_option' THEN
        -- C4c-2: the option figure goes back exactly like a base one, under its own condition.
        IF v_car IS NOT NULL AND (h.before ->> 'spec_key') IS NOT NULL AND (h.before ->> 'condition') IS NOT NULL THEN
          IF v_before IS NULL THEN
            DELETE FROM public.catalog_spec_value_option s
            WHERE s.spec_key = h.before ->> 'spec_key'
              AND s.vehicle_catalog_id = v_car
              AND s.condition_code = h.before ->> 'condition'
              AND s.value = h.after ->> 'value';
          ELSE
            UPDATE public.catalog_spec_value_option s
            SET value = v_before
            WHERE s.spec_key = h.before ->> 'spec_key'
              AND s.vehicle_catalog_id = v_car
              AND s.condition_code = h.before ->> 'condition'
              AND s.value = h.after ->> 'value';
          END IF;
          GET DIAGNOSTICS v_n = ROW_COUNT;
          IF v_n > 0 THEN v_vals := v_vals + 1; ELSE v_kept := v_kept + 1; END IF;
        END IF;

      ELSIF h.table_name = 'vehicle_tyre' THEN
        v_size := h.after ->> 'size';
        IF v_car IS NOT NULL AND v_pos IS NOT NULL AND v_size IS NOT NULL THEN
          -- The row this approval wrote (that exact size, and its condition, at that position) comes out; then the
          -- old size and pressure the history recorded go back.
          DELETE FROM public.vehicle_tyre t
          WHERE t.vehicle_catalog_id = v_car AND t.position = v_pos AND t.size = v_size
            AND t.condition_code IS NOT DISTINCT FROM v_cond
            AND t.manual_id IS NOT DISTINCT FROM NULLIF(h.after ->> 'manual_id', '')::uuid
            AND t.evidence_page IS NOT DISTINCT FROM NULLIF(h.after ->> 'pdf_page', '')::integer;
          GET DIAGNOSTICS v_n = ROW_COUNT;

          IF v_n = 0 THEN
            v_kept := v_kept + 1;
          ELSIF v_before IS NOT NULL THEN
            v_parts := regexp_match(v_before, '^(.*?)\s+(\d+)\s+kPa$');
            IF v_parts IS NULL THEN
              v_size := btrim(v_before);
              v_pressure := NULL;
            ELSE
              v_size := btrim(v_parts[1]);
              v_pressure := v_parts[2]::integer;
            END IF;
            IF v_size <> '' THEN
              IF v_cond IS NULL THEN
                INSERT INTO public.vehicle_tyre (vehicle_catalog_id, position, size, pressure_kpa)
                VALUES (v_car, v_pos, v_size, v_pressure)
                ON CONFLICT (vehicle_catalog_id, position, size) WHERE condition_code IS NULL DO UPDATE
                SET pressure_kpa = EXCLUDED.pressure_kpa;
              ELSE
                INSERT INTO public.vehicle_tyre (vehicle_catalog_id, position, size, pressure_kpa, condition_code)
                VALUES (v_car, v_pos, v_size, v_pressure, v_cond)
                ON CONFLICT (vehicle_catalog_id, position, size, condition_code) WHERE condition_code IS NOT NULL DO UPDATE
                SET pressure_kpa = EXCLUDED.pressure_kpa;
              END IF;
            END IF;
          END IF;
          IF v_n > 0 THEN v_vals := v_vals + 1; END IF;
        END IF;

      ELSIF h.table_name = 'vehicle_bulb' THEN
        IF v_car IS NOT NULL AND v_pos IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.vehicle_bulb b
          WHERE b.vehicle_catalog_id = v_car AND b.position = v_pos
            AND b.manual_id IS NOT DISTINCT FROM NULLIF(h.after ->> 'manual_id', '')::uuid
            AND COALESCE(b.bulb_ref, '') = COALESCE(h.after ->> 'bulb_ref', '')
        ) THEN
          v_kept := v_kept + 1;
        ELSIF v_car IS NOT NULL AND v_pos IS NOT NULL THEN
          IF v_before IS NULL THEN
            DELETE FROM public.vehicle_bulb b
            WHERE b.vehicle_catalog_id = v_car AND b.position = v_pos;
          ELSE
            v_ref := v_before;
            v_watts := NULL;
            IF v_before ~ '\s+\d+(\.\d+)?\s+W$' THEN
              v_watts := (regexp_match(v_before, '(\d+(?:\.\d+)?)\s+W$'))[1];
              v_ref := btrim(regexp_replace(v_before, '\s*\d+(?:\.\d+)?\s+W$', ''));
            END IF;
            UPDATE public.vehicle_bulb b
            SET bulb_ref = COALESCE(v_ref, ''),
                wattage_w = v_watts
            WHERE b.vehicle_catalog_id = v_car AND b.position = v_pos;
          END IF;
          v_vals := v_vals + 1;
        END IF;
      END IF;
    END LOOP;

    UPDATE public.maintenance_manual_spec_row s
    SET status = 'draft',
        confidence = 'likely',
        verified_by = NULL,
        verified_at = NULL,
        approved_by_rule = false,
        approval_reason = NULL,
        approval_run_id = NULL,
        -- Step 5c item 3: the cars the newer edition decided for are back on the value, so it waits for all its cars
        -- again and the decide works the facts out afresh.
        version_ids = (
          SELECT COALESCE(array_agg(DISTINCT c ORDER BY c), ARRAY[]::uuid[])
          FROM unnest(COALESCE(s.version_ids, ARRAY[]::uuid[]) || COALESCE(s.newer_edition_car_ids, ARRAY[]::uuid[])) AS c
        ),
        -- Step 5c item 2: the value is a draft again, so no set-aside mark is carried over; the decide sets it if it
        -- is still true.
        set_aside_kind = NULL,
        newer_edition_car_ids = NULL,
        updated_at = now()
    WHERE s.id = r.id;

    -- Step 5c item 4: the other books of the same market holding a value for these cars are decided again.
    PERFORM public.mm_decide_books_todo_add(
      r.manual_id, r.kind, r.key, r.applies_to,
      COALESCE(r.version_ids, ARRAY[]::uuid[]) || COALESCE(r.newer_edition_car_ids, ARRAY[]::uuid[]),
      'an approval was undone in another book of the same market');
    -- Step 5c item 1: the book has a waiting value again.
    PERFORM private.mm_book_status_refresh(r.manual_id);

    v_rows := v_rows + 1;
  END LOOP;

  UPDATE public.mm_decide_run d
  SET undone_at = now(),
      finished_at = COALESCE(d.finished_at, now())
  WHERE d.id = p_run_id;

  rows_returned := v_rows;
  values_restored := v_vals;
  values_kept := v_kept;
  RETURN NEXT;
END;
$function$;

COMMENT ON FUNCTION public.mm_decide_undo(uuid, uuid) IS
  'Undo everything a decide run did: put every value of the run back to a draft and every catalogue row back. Step 5c also gives the newer-edition cars back to the value and marks the other books of the same market "to decide".';

REVOKE ALL ON FUNCTION public.mm_decide_undo(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_undo(uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. Every book is decided again under this rule (item 5)
-- ---------------------------------------------------------------------------
-- Without this row the walk would pass over the books already decided, and no set-aside value would ever be counted on
-- its own line (nor come back when a newer figure goes away).
INSERT INTO public.mm_decide_rule_change (note)
VALUES ('Step 5c: older editions are set aside with their own marker and their own count, only their open cars are decided, and approving/rejecting/undoing tells the other books to decide again');

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- The logbook line. It goes ONLY in this paste copy, never in the migration file: the CLI records each version
-- itself, and a duplicate key breaks CI's replay.
-- ---------------------------------------------------------------------------
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261204155837', 'mm_step5c_older_editions') ON CONFLICT (version) DO NOTHING;
