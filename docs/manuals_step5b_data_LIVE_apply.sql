-- Step 5b — the ONE-TIME data passes (4 Dec 2026). Run this AFTER docs/manuals_step5b_LIVE_apply.sql.
--
-- Data only: no table, column or function is created here. One transaction; it stops with "Nothing changed" when it
-- looks already applied. Every changed row gets its before/after row in public.dominion_audit_log.
--
-- Pass 1 (docs/manuals-self-running-audit.md §5 Step 5b item 1), for the cars already in the library: an EMPTY
-- engine_type is filled from public.engine_family.fuel_type when the car's engine code names ONE family exactly (dashes
-- and case ignored) and that family prints a fuel. The rule is public.mm_car_engine_type_from_family (the same one the
-- decide pass and the car save run), so the data pass and the runtime can never disagree. An owner's or a book's own
-- value is never touched, the code alone never says diesel, and each filled car is stamped engine_type = the family's
-- fuel, engine_type_source = 'engine_family', with the family as evidence.
--
-- Pass 2 (§5 Step 5b item 2), for the lamps already approved twice: two rows of ONE lamp that read the same after Step
-- 5b (same position, same words, same figure) are one value. The older row keeps it; the later row is set aside with
-- set_aside_kind = 'duplicate'. Nothing is removed and no car's bulb changes — the same figure is on the car already.
--
-- Expect: cars_without_an_engine_type falls by the number Pass 1 filled; duplicate_lamp_rows_found is 0 after this.

BEGIN;

DO $step5b$
DECLARE
  v_typed integer := 0;
  v_dupes integer := 0;
  v_left integer := 0;
BEGIN
  -- -------------------------------------------------------------------------
  -- Pass 1: the fuel the engine families already hold
  -- -------------------------------------------------------------------------
  SELECT count(*) INTO v_left
  FROM public.vehicle_catalog vc
  WHERE COALESCE(vc.status, 'active') = 'active'
    AND vc.merged_into_id IS NULL
    AND NULLIF(btrim(COALESCE(vc.engine_type, '')), '') IS NULL;

  v_typed := public.mm_fill_engine_types_from_families(NULL, NULL);

  RAISE NOTICE 'Pass 1: % car(s) took the fuel their engine family proves (% car(s) had no engine type).', v_typed, v_left;

  -- -------------------------------------------------------------------------
  -- Pass 2: the duplicate lamp rows already approved twice
  -- -------------------------------------------------------------------------
  WITH approved AS (
    SELECT s.id,
           s.manual_id,
           s.created_at,
           private.mm_bulb_position_for(s.key, s.applies_to) AS lamp,
           private.mm_spec_condition_for(s.kind, s.key, s.applies_to, s.value) AS cond_note,
           private.mm_spec_value_core(private.mm_spec_value_text(s.kind, s.value)) AS core
    FROM public.maintenance_manual_spec_row s
    WHERE s.kind = 'bulb'
      AND s.status = 'active'
  ),
  dupes AS (
    -- Claude review (4 Dec): the OLDEST approved row stays (uuid order is random; Postgres 17 has no min(uuid)).
    SELECT b.id AS row_id, (array_agg(a.id ORDER BY a.created_at, a.id::text))[1] AS first_id
    FROM approved b
    JOIN approved a
      ON a.manual_id = b.manual_id
     AND (a.created_at, a.id::text) < (b.created_at, b.id::text)
     AND a.lamp = b.lamp
     AND a.cond_note IS NOT DISTINCT FROM b.cond_note
     AND a.core = b.core
    WHERE b.lamp IS NOT NULL
      AND b.core <> ''
      AND NOT EXISTS (
        SELECT 1 FROM public.maintenance_manual_spec_row x
        WHERE x.id = b.id AND x.set_aside_kind = 'duplicate'
      )
    GROUP BY b.id
  ),
  updated AS (
    UPDATE public.maintenance_manual_spec_row s
    SET set_aside_kind = 'duplicate',
        updated_at = now()
    FROM dupes d
    WHERE s.id = d.row_id
      AND s.set_aside_kind IS DISTINCT FROM 'duplicate'
    RETURNING s.id, d.first_id
  ),
  -- One before/after row for every lamp row this pass set aside.
  logged AS (
    INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    SELECT NULL,
           'manual_duplicate_lamp_set_aside',
           'maintenance_manual_spec_row',
           u.id::text,
           jsonb_build_object('set_aside_kind', NULL),
           jsonb_build_object('set_aside_kind', 'duplicate',
                              'same_value_as_spec_row_id', u.first_id,
                              'by', 'Step 5b data pass')
    FROM updated u
    RETURNING 1
  )
  SELECT count(*) INTO v_dupes FROM logged;

  RAISE NOTICE 'Pass 2: % duplicate lamp row(s) set aside, each naming the row that keeps the value.', v_dupes;

  -- -------------------------------------------------------------------------
  -- Already applied? Say so and stop, rather than run a pass that changes nothing.
  -- -------------------------------------------------------------------------
  IF v_typed = 0 AND v_dupes = 0 THEN
    RAISE EXCEPTION 'Nothing changed: every car whose engine family proves a fuel already has its engine type, and no lamp row is approved twice.';
  END IF;
END
$step5b$;

COMMIT;

-- Expect: cars_without_an_engine_type falls by the number Pass 1 filled; duplicate_lamp_rows_found is 0.
SELECT
  (SELECT count(*)
     FROM public.vehicle_catalog vc
    WHERE COALESCE(vc.status, 'active') = 'active'
      AND vc.merged_into_id IS NULL
      AND NULLIF(btrim(COALESCE(vc.engine_type, '')), '') IS NULL) AS cars_without_an_engine_type,
  (SELECT count(*)
     FROM public.vehicle_catalog vc
    WHERE vc.engine_type_source = 'engine_family') AS cars_engine_type_from_engine_family,
  (SELECT count(*)
     FROM public.maintenance_manual_spec_row s
    WHERE s.kind = 'bulb' AND s.status = 'active' AND s.set_aside_kind = 'duplicate') AS duplicate_lamp_rows;
