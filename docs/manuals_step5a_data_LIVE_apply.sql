-- Step 5a — the ONE-TIME data passes (4 Dec 2026). Run this AFTER docs/manuals_step5a_LIVE_apply.sql.
--
-- Data only: no table, column or function is created here. One transaction; it stops with "Nothing changed" when it
-- looks already applied. Every changed car gets its before/after row in public.dominion_audit_log.
--
-- Pass 1 (docs/manuals-self-running-audit.md §5 Step 5a item 1), for the books already in the library: a car that has
-- no market takes the market of a book of that market ONLY when a book prints the car's own 型式 code (its
-- chassis_code) AND the car's engine code. Exactly the rule of public.mm_prove_car_markets (the runtime, and the edge
-- function's marketProofs, run the same rule). A car with a market, or an owner's answer, is never touched, and every
-- proved car is queued on maintenance_manual_car_match so its book's waiting values are placed again.
--
-- Pass 2 (§5 Step 5a item 6 / R5-03), for the figures already approved: an approved oil / coolant / fuel-tank figure
-- whose car has no catalog_spec_value row never got its "from the maker's book" stamp (the approve function could
-- only UPDATE a row that already existed). This inserts it — only when the car's own column still holds the figure the
-- book printed, so the stamp never says a book printed a number the car does not hold. The car page and
-- public.mm_car_outside_range then see the maker's figure.

BEGIN;

DO $step5a$
DECLARE
  v_book record;
  v_left integer := 0;
  v_proved integer := 0;
  v_n integer;
  v_stamped integer := 0;
BEGIN
  -- -------------------------------------------------------------------------
  -- Pass 1: the market a book already in the library proves
  -- -------------------------------------------------------------------------
  SELECT count(*) INTO v_left
  FROM public.vehicle_catalog vc
  WHERE COALESCE(vc.status, 'active') = 'active'
    AND vc.merged_into_id IS NULL
    AND vc.market IS NULL;

  FOR v_book IN
    SELECT m.id
    FROM public.maintenance_manual m
    WHERE upper(btrim(COALESCE(m.market, ''))) IN ('JP', 'EU', 'US', 'GCC', 'AU', 'GEN', 'JM')
      AND NULLIF(btrim(COALESCE(m.make, '')), '') IS NOT NULL
      AND NULLIF(btrim(COALESCE(m.title, '')), '') IS NOT NULL
      AND m.status <> 'rejected'
      -- A book proves a code and an engine from its cover or from the 型式 rows its own pages printed.
      AND (COALESCE(cardinality(m.model_codes), 0) > 0 OR jsonb_typeof(m.type_codes) = 'array')
      AND (COALESCE(cardinality(m.engine_codes), 0) > 0 OR jsonb_typeof(m.type_codes) = 'array')
    ORDER BY m.id
  LOOP
    v_n := public.mm_prove_car_markets(v_book.id, NULL);
    v_proved := v_proved + v_n;
  END LOOP;

  RAISE NOTICE 'Pass 1: % car(s) took the market their book proves (% car(s) had none).', v_proved, v_left;

  -- -------------------------------------------------------------------------
  -- Pass 2: the stamp the figures already approved never got
  -- -------------------------------------------------------------------------
  WITH candidates AS (
    SELECT s.id AS spec_row_id,
           s.manual_id,
           s.evidence_page,
           s.verified_by,
           s.verified_at,
           car AS car_id,
           private.mm_spec_key_of(s.kind, s.key, s.applies_to) AS spec_key,
           btrim(COALESCE(s.value ->> 'value', '')) AS value_text
    FROM public.maintenance_manual_spec_row s
    CROSS JOIN LATERAL unnest(s.version_ids) AS car
    WHERE s.status = 'active'
      AND s.kind IN ('fluid', 'fuel')
      AND s.evidence_page IS NOT NULL
      -- A plain figure only: an option figure (a condition word) is its own row, never the car's column.
      AND private.mm_spec_condition_for(s.kind, s.key, s.applies_to) IS NULL
  ),
  shown AS (
    SELECT c.spec_row_id, c.manual_id, c.evidence_page, c.verified_by, c.verified_at, c.car_id, c.spec_key,
           c.value_text,
           CASE c.spec_key
             WHEN 'engine_oil_capacity_l' THEN vc.engine_oil_capacity_l
             WHEN 'coolant_capacity_l' THEN vc.coolant_capacity_l
             ELSE vc.fuel_tank_capacity
           END AS column_value
    FROM candidates c
    JOIN public.vehicle_catalog vc ON vc.id = c.car_id
    WHERE c.spec_key IN ('engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity')
      AND c.value_text ~ '^[0-9]+(\.[0-9]+)?$'
      AND COALESCE(vc.status, 'active') = 'active'
      AND vc.merged_into_id IS NULL
      -- The car must not carry the stamp already (a second run finds nothing).
      AND NOT EXISTS (
        SELECT 1
        FROM public.catalog_spec_value v
        WHERE v.scope = 'variant'
          AND v.spec_key = c.spec_key
          AND v.vehicle_catalog_id = c.car_id
      )
  ),
  -- One row per car and key: the newest approved figure first, never two books' figures for one stamp.
  wanted AS (
    SELECT DISTINCT ON (s.car_id, s.spec_key)
           s.spec_row_id, s.manual_id, s.evidence_page, s.verified_by, s.verified_at, s.car_id, s.spec_key,
           s.value_text, s.column_value
    FROM shown s
    -- Only where the catalogue column still holds the figure the book printed: the stamp names its source.
    WHERE s.column_value = s.value_text::numeric
    ORDER BY s.car_id, s.spec_key, s.verified_at DESC NULLS LAST, s.spec_row_id
  ),
  added AS (
    INSERT INTO public.catalog_spec_value (
      spec_key, scope, vehicle_catalog_id, value, evidence_url, verified_by, verified_at,
      trust, trust_route, source_note
    )
    SELECT w.spec_key,
           'variant',
           w.car_id,
           w.value_text,
           'r2:private/' || m.file_key,
           w.verified_by,
           COALESCE(w.verified_at, now()),
           'confirmed',
           'maker_document',
           format('Read from %s (%s), printed page %s. The maker''s-book stamp was added by the Step 5a data pass.',
                  left(m.title, 200), COALESCE(m.market, 'market unknown'),
                  w.evidence_page - COALESCE(m.page_offset, 0))
    FROM wanted w
    JOIN public.maintenance_manual m ON m.id = w.manual_id
    ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant' DO NOTHING
    RETURNING vehicle_catalog_id, spec_key, value, source_note
  ),
  -- One before/after row for every car whose stamp this pass wrote.
  logged AS (
    INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    SELECT NULL,
           'spec_stamp_backfill',
           'catalog_spec_value',
           a.vehicle_catalog_id::text,
           jsonb_build_object('spec_key', a.spec_key, 'value', NULL, 'stamp', NULL),
           jsonb_build_object('spec_key', a.spec_key, 'value', a.value, 'trust_route', 'maker_document',
                              'source_note', a.source_note, 'by', 'Step 5a data pass')
    FROM added a
    RETURNING 1
  )
  SELECT count(*) INTO v_stamped FROM logged;

  RAISE NOTICE 'Pass 2: % approved figure(s) got their maker''s-book stamp.', v_stamped;

  -- -------------------------------------------------------------------------
  -- Already applied? Say so and stop, rather than run a pass that changes nothing.
  -- -------------------------------------------------------------------------
  IF v_proved = 0 AND v_stamped = 0 THEN
    RAISE EXCEPTION 'Nothing changed: every car a book proves already has its market, and every approved figure already carries the maker''s-book stamp.';
  END IF;
END
$step5a$;

COMMIT;

-- Expect: cars_market_from_a_book rises by the number of cars a book proves; cars_still_without_a_market falls by the
-- same; stamped_values rises by the number of approved figures that had no stamp.
SELECT
  (SELECT count(*)
     FROM public.vehicle_catalog vc
    WHERE COALESCE(vc.status, 'active') = 'active'
      AND vc.merged_into_id IS NULL
      AND vc.market IS NULL) AS cars_still_without_a_market,
  (SELECT count(*)
     FROM public.vehicle_catalog vc
    WHERE vc.market_source = 'manual'
      AND vc.market_evidence LIKE '型式 %') AS cars_market_from_a_book,
  (SELECT count(*)
     FROM public.catalog_spec_value v
    WHERE v.trust_route = 'maker_document') AS stamped_values;
