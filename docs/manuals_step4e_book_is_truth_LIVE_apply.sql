-- Step 4e (C4c-12), 4 Dec 2026 - docs/manuals-self-running-audit.md, "Step 4e".
--
-- The owner's rule: THE MAKER'S BOOK IS THE ONLY SOURCE OF TRUTH. A value waits only because (1) the page may have
-- been read wrong, or (2) it is unclear which car it is for. Roam's own normal range never overrules the book.
--
-- What changes in the decision (public.mm_decide_classify, same R4d-05 shape and cheapness):
--   * "out_of_range", "no_range" and "no_number" are NO LONGER wait codes. The range is information only.
--   * A value another book prints for the same car, or one the catalogue already holds, approves even when it is
--     OUTSIDE the normal range (before, the range test came first and parked those values).
--   * A value that only this book prints (no second book, not in the catalogue) gets verdict `second_read`, inside or
--     outside the range alike. When the other reader agrees on the same page it approves (test "second_read"); when it
--     disagrees it waits ("second_read_disagrees"). Only a reader disagreement waits for a person.
--   * Every other gate is unchanged: unknown lamp, unknown condition, not sure, no car, the note, a bad tyre key, a
--     book that does not cover its cars, one book giving a car two figures, a newer edition, another book disagreeing.
--   * has_range / in_range are still worked out, as INFORMATION. The screens show "Outside Roam's normal range - the
--     maker's book prints it" through public.mm_spec_outside_range (one rule, used by the check screen and the car
--     page).
--
-- Second reads for values already stored (today only the worker does a few, so about 520 never get one):
--   * public.mm_second_read_book remembers, per book, how many of its values still wait for a second read. It is
--     written by private.mm_decide_apply_book (the one place a book is decided), so the walk, the worker and the new
--     "Do the second reads" button all keep it true.
--   * public.mm_decide_books_ready (the worker's list) now also answers with those books, so what a call cannot
--     reach is carried over to the next call instead of being forgotten.
--   * public.mm_decide_second_read_books is the button's cursor: only the books that still need a read.
--
-- `public.mm_decide_rule_change` gets one row, so every book is decided again under this rule (the walk passes over a
-- book only when it was decided after the latest row).
--
-- Nothing here writes a catalogue value: the ONE writer is still public.maintenance_manual_spec_approve.
-- ---------------------------------------------------------------------------
-- 1. The second-read list: which books still hold a value waiting for its second read
-- ---------------------------------------------------------------------------
-- Step 4e. Written by private.mm_decide_apply_book (the one place a book is decided), read by the worker
-- (public.mm_decide_books_ready) and by the "Do the second reads" button (public.mm_decide_second_read_books), so a
-- value that needs a read is never invisible again. Server only: no app reads this table directly.
CREATE TABLE IF NOT EXISTS public.mm_second_read_book (
  manual_id uuid PRIMARY KEY REFERENCES public.maintenance_manual (id) ON DELETE CASCADE,
  needed integer NOT NULL DEFAULT 0,
  decided_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mm_second_read_book_needed_check CHECK (needed >= 0)
);

COMMENT ON TABLE public.mm_second_read_book IS
  'Step 4e: one row per book that still holds values waiting for a second read (the decide rule''s `second_read` verdict), written by private.mm_decide_apply_book. The worker and the "Do the second reads" button walk it.';

ALTER TABLE public.mm_second_read_book ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mm_second_read_book FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.mm_second_read_book TO service_role;

-- ---------------------------------------------------------------------------
-- 2. The decision: approve now, need a second read, or wait (and why)
-- ---------------------------------------------------------------------------
-- Same shape and same cheapness as R4d-05 (claim_rows -> claim_cars -> claim_values -> claims, pairs, book_pairs,
-- differs): never one scan per value. Only the last step (decided / the returned verdict and test) changes.
CREATE OR REPLACE FUNCTION public.mm_decide_classify(p_manual_id uuid DEFAULT NULL::uuid, p_spec_id uuid DEFAULT NULL::uuid, p_after uuid DEFAULT NULL::uuid, p_limit integer DEFAULT NULL::integer)
 RETURNS TABLE(spec_row_id uuid, manual_id uuid, kind text, spec_key text, value_text text, evidence_page integer, verdict text, test text, code text, needs_second_read boolean, set_aside boolean)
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
           private.mm_spec_condition_for(s.kind, s.key, s.applies_to) AS cond_note,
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
           -- with a condition word (or a clutch figure, C4c-9) is worked out per car.
           ARRAY(SELECT CASE
                          WHEN (c.cond_note IS NULL OR left(c.cond_note, 1) = '?')
                               AND c.spec_key IS DISTINCT FROM 'clutch_fluid' THEN NULL
                          ELSE private.mm_condition_for_car(c.kind, c.key, c.applies_to,
                                 vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
                                 concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel))
                        END
                 FROM unnest(c.version_ids) v
                 JOIN public.vehicle_catalog vc ON vc.id = v
                 ORDER BY v) AS car_conds
    FROM checked c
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
           s.version_ids,
           s.value,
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
           r.spec_key,
           private.mm_spec_condition_for(r.kind, r.key, r.applies_to) AS note,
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
               ELSE private.mm_spec_condition_of(r.kind, r.key, r.applies_to, c.car)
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
  -- Claude R4d-05: every proved value meets the other values on its own cars in ONE hash join (kind, key, car), never
  -- one scan of every claim per value. Same three tests as before, same answers.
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
    WHERE p.proved
    GROUP BY p.id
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
  proved_cars AS (
    SELECT p.id, p.version_ids, p.kind, p.spec_key, p.manual_id, p.core, p.tyre_size, p.tyre_pressure, c AS car
    FROM proved p, unnest(p.version_ids) AS c
    WHERE p.proved
  ),
  newer AS (
    SELECT pc.id AS row_id,
           bool_or(ne.title IS NOT NULL) AS newer_edition,
           COALESCE(bool_and(ne.title IS NOT NULL), false) AS set_aside
    FROM proved_cars pc
    -- Claude R4d-05: a newer edition can only set a value aside for a car when a newer edition of the same market prints
    -- a DIFFERENT value for that car, key and condition. Only those cars ask the full edition question.
    CROSS JOIN LATERAL (
      SELECT CASE
               WHEN pc.kind NOT IN ('fluid', 'fuel', 'battery', 'tyre', 'bulb')
                    OR (pc.id, pc.car) IN (SELECT dv.row_id, dv.car FROM differs dv)
                 THEN public.mm_decide_newer_edition(pc.id, pc.car)
             END AS title) ne
    GROUP BY pc.id
  ),
  flags AS (
    SELECT p.*,
           COALESCE(n.newer_edition, false) AS newer_edition,
           COALESCE(n.set_aside, false) AS set_aside,
           f.*
    FROM proved p
    LEFT JOIN newer n ON n.row_id = p.id
    LEFT JOIN pairs pr ON pr.row_id = p.id
    LEFT JOIN LATERAL (
      SELECT
        COALESCE(pr.clash_same_book, false) AS clash_same_book,
        COALESCE(pr.clash_other_book, false) AS clash_other_book,
        COALESCE(pr.agrees_other_book, false) AS agrees_other_book,
        EXISTS (
          SELECT 1
          FROM unnest(p.version_ids) AS c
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
        WHEN f.clash_same_book THEN 'same_book'
        WHEN f.newer_edition THEN 'newer_edition'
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
         (d.code = 'newer_edition' AND d.set_aside) AS set_aside
  FROM decided d
  ORDER BY d.id;
$function$;

-- ---------------------------------------------------------------------------
-- 3. The plain sentence a person reads for one value
-- ---------------------------------------------------------------------------
-- The same answer as public.mm_decide_classify, asked about one row, plus the words a person reads. Step 4e: the
-- range sentences changed (a value outside the range now says why it is approved or what its second read is for).
CREATE OR REPLACE FUNCTION public.mm_decide_spec_row(p_spec_id uuid)
 RETURNS TABLE(verdict text, test text, code text, reason text, needs_second_read boolean, spec_key text, value_text text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE
  r public.maintenance_manual_spec_row%ROWTYPE;
  c record;
  v_book text;
  v_other_value text;
  v_range public.mm_spec_range%ROWTYPE;
  v_has_range boolean;
  v_lamp text;
  v_cond_note text;
  v_cond_name text;
BEGIN
  SELECT * INTO r FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'spec row % not found', p_spec_id;
  END IF;

  v_lamp := COALESCE(NULLIF(btrim(r.key), ''), 'this lamp');
  v_cond_note := private.mm_spec_condition_for(r.kind, r.key, r.applies_to);
  IF v_cond_note IS NOT NULL AND left(v_cond_note, 1) = '?' THEN
    -- C4c-8: the note can name more than one word ("?lsd+diff_lock": two option words, so Roam must not pick one).
    SELECT string_agg(sc.name, ' / ' ORDER BY t.ord) INTO v_cond_name
    FROM unnest(string_to_array(substr(v_cond_note, 2), '+')) WITH ORDINALITY AS t(code, ord)
    JOIN public.spec_condition sc ON sc.code = t.code;
  END IF;

  IF r.status <> 'draft' THEN
    verdict := 'wait';
    test := NULL;
    code := 'not_draft';
    reason := format('This value is already %s.', r.status);
    needs_second_read := false;
    spec_key := private.mm_spec_key_of(r.kind, r.key, r.applies_to);
    value_text := private.mm_spec_value_text(r.kind, r.value);
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT * INTO c FROM public.mm_decide_classify(NULL, p_spec_id, NULL, NULL);
  IF NOT FOUND THEN
    verdict := 'wait';
    test := NULL;
    code := 'not_found';
    reason := 'This value is no longer waiting.';
    needs_second_read := false;
    spec_key := private.mm_spec_key_of(r.kind, r.key, r.applies_to);
    value_text := private.mm_spec_value_text(r.kind, r.value);
    RETURN NEXT;
    RETURN;
  END IF;

  verdict := c.verdict;
  test := c.test;
  code := c.code;
  needs_second_read := c.needs_second_read;
  spec_key := c.spec_key;
  value_text := c.value_text;

  IF c.verdict = 'approve' THEN
    IF c.test = 'second_book' THEN
      SELECT mm2.title INTO v_book
      FROM public.maintenance_manual_spec_row o
      JOIN public.maintenance_manual mm2 ON mm2.id = o.manual_id
      WHERE o.manual_id <> r.manual_id
        AND o.status IN ('draft', 'active')
        AND o.kind = r.kind
        AND private.mm_spec_key_of(o.kind, o.key, o.applies_to) = c.spec_key
        AND o.version_ids && r.version_ids
        AND private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value))
            = private.mm_spec_value_core(c.value_text)
        AND NOT public.mm_decide_same_edition(o.manual_id, r.manual_id)
      ORDER BY mm2.title
      LIMIT 1;
      reason := format('second book %s', COALESCE(v_book, 'another book'));
    ELSIF c.test = 'catalogue' THEN
      reason := 'catalogue already holds it';
    ELSE
      -- Step 4e: the two readers read the same page the same way. The range has nothing to do with it.
      reason := 'second read';
    END IF;
    RETURN NEXT;
    RETURN;
  END IF;

  IF c.code = 'unknown_lamp' THEN
    -- G9-2: never guess a lamp. The value is kept and waits under the words the page printed.
    reason := format('Roam does not know the lamp ''%s''.', left(v_lamp, 160))
      || ' A bulb is filed under a fixed list of lamp positions, so this value waits for a person instead of being guessed onto a lamp.';
  ELSIF c.code = 'unknown_condition' THEN
    -- C4c-1: never guess a condition. The value is kept and waits under the words the page printed.
    reason := format('Roam does not know the condition ''%s'' for this figure.', COALESCE(v_cond_name, substr(COALESCE(v_cond_note, ''), 2)))
      || ' A condition is filed under a fixed list and only on the figures it can qualify, so this value waits for a person instead of being guessed.';
  ELSIF c.code = 'not_sure' THEN
    reason := 'This value was stored as unsure, so it waits for a person.';
  ELSIF c.code = 'no_car' THEN
    reason := 'No car is proved for this value.';
  ELSIF c.code = 'waits_note' THEN
    reason := format('The note on this value says a person must choose its cars: %s', left(COALESCE(r.draft_note, ''), 200));
  ELSIF c.code = 'bad_key' THEN
    reason := 'This tyre value has no valid position (front / rear / spare).';
  ELSIF c.code = 'not_covered' THEN
    reason := 'This book does not cover any of the cars ticked for this value.';
  ELSIF c.code = 'same_book' THEN
    SELECT mm2.title, private.mm_spec_value_text(o.kind, o.value) INTO v_book, v_other_value
    FROM public.maintenance_manual_spec_row o
    JOIN public.maintenance_manual mm2 ON mm2.id = o.manual_id
    WHERE o.manual_id = r.manual_id
      AND o.id <> r.id
      AND o.status IN ('draft', 'active')
      AND o.kind = r.kind
      AND private.mm_spec_key_of(o.kind, o.key, o.applies_to) = c.spec_key
      AND o.version_ids && r.version_ids
      AND private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value))
          <> private.mm_spec_value_core(c.value_text)
      -- C4c-5: a grade the page allows beside this one is the same value, not a second one.
      AND NOT (private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value)) = ANY (
        ARRAY(SELECT private.mm_spec_value_core(e)
              FROM jsonb_array_elements_text(
                CASE WHEN jsonb_typeof(r.value -> 'also') = 'array' THEN r.value -> 'also' ELSE '[]'::jsonb END) AS e)))
    ORDER BY o.id
    LIMIT 1;
    reason := format('This book also prints %s for %s, so one car would get two figures; this value is %s.',
                     COALESCE(NULLIF(v_other_value, ''), 'another value'), c.spec_key, COALESCE(NULLIF(c.value_text, ''), 'empty'));
  ELSIF c.code = 'newer_edition' THEN
    SELECT mm2.title, private.mm_spec_value_text(o.kind, o.value) INTO v_book, v_other_value
    FROM unnest(r.version_ids) AS car
    JOIN public.maintenance_manual_spec_row o
      ON o.status IN ('draft', 'active')
     AND o.kind = r.kind
     AND private.mm_spec_key_of(o.kind, o.key, o.applies_to) = c.spec_key
     AND o.manual_id <> r.manual_id
     AND car = ANY (o.version_ids)
     AND private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value))
         <> private.mm_spec_value_core(c.value_text)
    JOIN public.maintenance_manual mm2 ON mm2.id = o.manual_id AND mm2.status <> 'rejected'
    JOIN public.maintenance_manual m ON m.id = r.manual_id AND m.market = mm2.market
    WHERE public.mm_manual_covers_car(mm2.id, car) IS NULL
      AND (public.mm_edition_date(mm2.id), mm2.uploaded_at) > (public.mm_edition_date(m.id), m.uploaded_at)
      AND NOT public.mm_decide_same_edition(mm2.id, m.id)
      AND mm2.title = public.mm_decide_newer_edition(r.id, car)
    ORDER BY public.mm_edition_date(mm2.id) DESC, mm2.uploaded_at DESC
    LIMIT 1;
    reason := format(
      'The newer edition %s gives %s for this car, so it decides there; this value is set aside for that car and kept here, with both books named.',
      COALESCE(v_book, 'of this book'),
      COALESCE(NULLIF(v_other_value, ''), 'another value'));
  ELSIF c.code = 'cross_book' THEN
    SELECT mm2.title, private.mm_spec_value_text(o.kind, o.value) INTO v_book, v_other_value
    FROM public.maintenance_manual_spec_row o
    JOIN public.maintenance_manual mm2 ON mm2.id = o.manual_id
    WHERE o.manual_id <> r.manual_id
      AND o.status IN ('draft', 'active')
      AND o.kind = r.kind
      AND private.mm_spec_key_of(o.kind, o.key, o.applies_to) = c.spec_key
      AND o.version_ids && r.version_ids
      AND private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value))
          <> private.mm_spec_value_core(c.value_text)
    ORDER BY mm2.title
    LIMIT 1;
    reason := format('Another book disagrees: %s gives %s for %s, this book gives %s. Different markets never decide for each other, so it waits for a person.',
                     COALESCE(v_book, 'another book'),
                     COALESCE(NULLIF(v_other_value, ''), 'another value'),
                     c.spec_key,
                     COALESCE(NULLIF(c.value_text, ''), 'empty'));
  ELSIF c.code = 'needs_second_read' THEN
    SELECT * INTO v_range FROM public.mm_spec_range gd
    WHERE gd.key = CASE WHEN r.kind = 'tyre' THEN 'tyre_pressure_kpa' ELSE c.spec_key END;
    v_has_range := FOUND;
    -- Step 4e: "out_of_range", "no_range" and "no_number" are no longer answers of the rule, so the last wait with a
    -- reading doubt is this one, inside or outside the range alike.
    IF r.kind = 'bulb' THEN
      -- G9-4: a bulb is approved by a second book, by the car already holding it, or by a second read that agrees.
      reason := format(
        'No other book prints %s with the same bulb for this car and the car does not hold it yet, so the other reader must read the page again.',
        COALESCE(NULLIF(private.mm_bulb_position_for(r.key, r.applies_to), ''), v_lamp))
        || format(' This value is %s.', COALESCE(NULLIF(c.value_text, ''), 'empty'));
    ELSE
      reason := format(
        'No other book prints %s for this car and the catalogue does not hold it, so the other reader must read the page again.',
        COALESCE(NULLIF(c.value_text, ''), 'this value'));
      IF v_has_range AND private.mm_spec_number(r.kind, r.value) IS NOT NULL
         AND public.mm_spec_outside_range(r.kind, c.spec_key, private.mm_spec_number(r.kind, r.value)) THEN
        -- Information, never a reason to wait: the maker's book prints a figure Roam's range did not expect.
        reason := reason || format(' It is outside Roam''s normal range for %s (%s-%s %s), and the maker''s book still prints it.',
                                   c.spec_key, v_range.min_value, v_range.max_value, v_range.unit);
      END IF;
    END IF;
  ELSIF c.code = 'second_read_disagrees' THEN
    reason := format('The other reader read %s on the same page; this value is %s.',
                     COALESCE(NULLIF(r.second_read ->> 'value', ''), 'nothing'), c.value_text);
  ELSE
    reason := format('This value waits for a person (%s).', COALESCE(c.code, 'unknown'));
  END IF;

  RETURN NEXT;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 4. One book decided in one transaction, and the second-read list kept true
-- ---------------------------------------------------------------------------
-- Every approval goes through the ONE writer (public.maintenance_manual_spec_approve) — same refusals, same history,
-- same undo. Step 4e adds the second-read list update at the end (and the "second read" reason).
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
  v_cut boolean := false;
BEGIN
  FOR v_row IN
    SELECT c.spec_row_id, c.verdict, c.test, c.code, c.set_aside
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
      -- G8-3: a newer edition decides for EVERY car this value claims, so the value is set aside there. It is kept
      -- (still a draft, still visible) and the screen shows its reason with both books named.
      IF v_row.code = 'newer_edition' AND COALESCE(v_row.set_aside, false) THEN
        UPDATE public.maintenance_manual_spec_row s
        SET set_aside_kind = 'newer_edition',
            updated_at = now()
        WHERE s.id = v_row.spec_row_id
          AND s.status = 'draft'
          AND s.set_aside_kind IS DISTINCT FROM 'newer_edition';
      END IF;
      v_waited := v_waited + 1;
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
  END IF;

  approved := v_approved;
  waited := v_waited;
  second_reads_needed := v_needed;
  truncated := v_cut OR (v_seen >= v_limit);
  RETURN NEXT;
END;
$fn$;

REVOKE ALL ON FUNCTION private.mm_decide_apply_book(uuid, uuid, integer, uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. The worker's list: a book whose second reads were not all reached is carried over, never forgotten
-- ---------------------------------------------------------------------------
-- Step 4e. Before, a book whose values still waited for a second read was left out of mm_decide_book_run (so the walk
-- would decide it again) — but the worker only asks mm_decide_books_ready, and that book never came back. It does now:
-- the books on the second-read list come FIRST, so what a call cannot reach is read by the next call.
CREATE OR REPLACE FUNCTION public.mm_decide_books_ready(p_limit integer DEFAULT 3)
RETURNS TABLE (manual_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  WITH ready AS (
    -- Claude R4e-01: a book still waiting for second reads comes AFTER a book that has just been read, and the one
    -- decided longest ago comes first. Before, these came first and in the same order every call, so a few books whose
    -- reads keep failing (or a spent reader budget) would hand the worker the same books every minute and a new upload
    -- would never be decided.
    SELECT 1 AS priority,
           q.manual_id,
           q.decided_at AS last_page
    FROM public.mm_second_read_book q
    WHERE q.needed > 0
      AND EXISTS (
        SELECT 1 FROM public.maintenance_manual_spec_row s
        WHERE s.manual_id = q.manual_id AND s.status = 'draft'
      )
    UNION ALL
    SELECT 0 AS priority,
           m.id AS manual_id,
           COALESCE(
             (SELECT max(j.finished_at) FROM public.maintenance_manual_page_job j WHERE j.manual_id = m.id),
             '-infinity'::timestamptz
           ) AS last_page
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
  )
  SELECT r.manual_id
  FROM ready r
  ORDER BY r.priority, r.last_page, r.manual_id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 3), 20));
$fn$;



-- The "Do the second reads" button's cursor: only the books that really still need a read, in id order after a cursor,
-- with how many books are left. Read-only; the route does the reading and the writing stays with the one writer.
CREATE OR REPLACE FUNCTION public.mm_decide_second_read_books(p_after uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 3)
RETURNS TABLE (manual_id uuid, needed integer, books_left bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  WITH queued AS (
    SELECT q.manual_id, q.needed
    FROM public.mm_second_read_book q
    WHERE q.needed > 0
      AND (p_after IS NULL OR q.manual_id > p_after)
      AND EXISTS (
        SELECT 1 FROM public.maintenance_manual_spec_row s
        WHERE s.manual_id = q.manual_id AND s.status = 'draft'
      )
  )
  SELECT q.manual_id, q.needed, count(*) OVER () AS books_left
  FROM queued q
  ORDER BY q.manual_id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 3), 50));
$fn$;

COMMENT ON FUNCTION public.mm_decide_second_read_books(uuid, integer) IS
  'Step 4e: the books that still hold values waiting for a second read, after a cursor — what the "Do the second reads" button walks, a few books a call.';

-- ---------------------------------------------------------------------------
-- 6. The normal range is INFORMATION: "Outside Roam's normal range - the maker's book prints it"
-- ---------------------------------------------------------------------------
-- Step 4e. One rule, used by the check screen (a book's values) and the car page (a car's approved values), so the two
-- screens can never disagree about what "outside the range" means. It never decides anything: the lookups below only
-- answer a question about a figure the maker's book already prints.
CREATE OR REPLACE FUNCTION public.mm_spec_outside_range(p_kind text, p_spec_key text, p_number numeric)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
BEGIN
  -- PL/pgSQL, not SQL: it is called once per value on a screen or on a paste's read (R4b-02), and a function with SET
  -- search_path cannot be folded into its caller, so a plan per call would be paid for every row.
  RETURN COALESCE((
    SELECT p_number IS NOT NULL AND p_number NOT BETWEEN g.min_value AND g.max_value
    FROM public.mm_spec_range g
    WHERE g.key = CASE WHEN p_kind = 'tyre' THEN 'tyre_pressure_kpa' ELSE p_spec_key END
  ), false);
END;
$function$;

COMMENT ON FUNCTION public.mm_spec_outside_range(text, text, numeric) IS
  'Step 4e: is this printed figure outside the key''s normal range? INFORMATION ONLY — the rule never waits on it, and the screens say "Outside Roam''s normal range - the maker''s book prints it".';

-- A book's spec rows, one answer each: the check screen shows the sentence on an approved value outside the range.
CREATE OR REPLACE FUNCTION public.mm_spec_outside_range_rows(p_spec_ids uuid[])
RETURNS TABLE (spec_row_id uuid, outside_range boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  SELECT s.id,
         public.mm_spec_outside_range(
           s.kind,
           CASE WHEN s.kind = 'tyre' THEN 'tyre_pressure_kpa' ELSE private.mm_spec_key_of(s.kind, s.key, s.applies_to) END,
           private.mm_spec_number(s.kind, s.value))
  FROM public.maintenance_manual_spec_row s
  WHERE s.id = ANY (COALESCE(p_spec_ids, ARRAY[]::uuid[]));
$fn$;

COMMENT ON FUNCTION public.mm_spec_outside_range_rows(uuid[]) IS
  'Step 4e: outside_range for each of these spec rows (one call per book), the flag the check screen shows.';

-- A car's approved maker values (base and option figures), one answer each: the car page shows the same sentence.
CREATE OR REPLACE FUNCTION public.mm_car_outside_range(p_car_id uuid)
RETURNS TABLE (spec_key text, condition_code text, outside_range boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  WITH shown AS (
    SELECT s.spec_key, NULL::text AS condition_code, s.value
    FROM public.catalog_spec_value s
    WHERE s.vehicle_catalog_id = p_car_id
      AND s.trust_route = 'maker_document'
    UNION ALL
    SELECT o.spec_key, o.condition_code, o.value
    FROM public.catalog_spec_value_option o
    WHERE o.vehicle_catalog_id = p_car_id
      AND o.trust_route = 'maker_document'
  )
  SELECT v.spec_key,
         v.condition_code,
         public.mm_spec_outside_range('fluid', v.spec_key,
           private.mm_spec_number('fluid', jsonb_build_object('value', v.value)))
  FROM shown v;
$fn$;

COMMENT ON FUNCTION public.mm_car_outside_range(uuid) IS
  'Step 4e: outside_range for each maker value the car page shows (base and option figures), so the car page can say "Outside Roam''s normal range - the maker''s book prints it".';

-- ---------------------------------------------------------------------------
-- 7. Permissions: server only, the same roles as the rest of the decide step
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) TO service_role;

REVOKE ALL ON FUNCTION public.mm_decide_spec_row(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_spec_row(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.mm_decide_books_ready(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_books_ready(integer) TO service_role;

REVOKE ALL ON FUNCTION public.mm_decide_second_read_books(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_second_read_books(uuid, integer) TO service_role;

REVOKE ALL ON FUNCTION public.mm_spec_outside_range(text, text, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_spec_outside_range(text, text, numeric) TO service_role;

REVOKE ALL ON FUNCTION public.mm_spec_outside_range_rows(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_spec_outside_range_rows(uuid[]) TO service_role;

REVOKE ALL ON FUNCTION public.mm_car_outside_range(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_car_outside_range(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 8. R3-12: the rule changed, so every book is decided again (the walk passes over a book only when it was decided
-- after the latest row here). Without this row the ~500 stored second reads would never be looked at.
-- ---------------------------------------------------------------------------
INSERT INTO public.mm_decide_rule_change (note)
VALUES ('Step 4e: the maker''s book is the truth - the normal range never overrules it, and a value only one book prints is approved by a second read that agrees');

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- The measured batch: the dry run ("See what Roam would approve") counts 600 waiting values a call, and one call must
-- stay under 20 s (the server login's own limit is 30 s). This prints what one 600-row call costs on live, and how many
-- calls the library needs. Read-only: it decides nothing and writes nothing.
-- ---------------------------------------------------------------------------
DO $t$
DECLARE
  t0 timestamptz := clock_timestamp();
  n integer;
  ms integer;
  v_drafts integer;
BEGIN
  SELECT count(*) INTO v_drafts FROM public.maintenance_manual_spec_row s WHERE s.status = 'draft';
  SELECT count(*) INTO n FROM public.mm_decide_classify(NULL, NULL, NULL, 600);
  ms := round(extract(milliseconds FROM clock_timestamp() - t0));
  PERFORM set_config('mm.r4e_batch_ms', ms::text, true);
  PERFORM set_config('mm.r4e_batch_rows', n::text, true);
  PERFORM set_config('mm.r4e_drafts', v_drafts::text, true);
  PERFORM set_config('mm.r4e_batches', (ceil(v_drafts::numeric / 600))::text, true);
END
$t$;

SELECT 'Step 4e applied' AS result,
       current_setting('mm.r4e_batch_rows', true) AS first_batch_rows,
       current_setting('mm.r4e_batch_ms', true) AS batch_ms,
       current_setting('mm.r4e_drafts', true) AS waiting_values,
       current_setting('mm.r4e_batches', true) AS dry_run_calls_needed;

-- ---------------------------------------------------------------------------
-- The logbook line: the SQL editor never records a paste, so the paste file carries it. Never in the committed file.
-- ---------------------------------------------------------------------------
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261204003546', 'mm_step4e_book_is_truth') ON CONFLICT (version) DO NOTHING;