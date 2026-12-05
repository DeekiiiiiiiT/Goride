-- Step 5c — the ONE-TIME data pass (4 Dec 2026). Run this AFTER docs/manuals_step5c_LIVE_apply.sql.
--
-- Data only: no table, column or function is created here. One transaction; it stops with "Nothing changed" when it
-- looks already applied. Every cleared mark gets its before/after row in public.dominion_audit_log.
--
-- Pass 1 (docs/manuals-self-running-audit.md §5 "Step 5c", item 2): 27 APPROVED values still carry
-- set_aside_kind = 'newer_edition' although no newer edition of the same market disagrees any more. On a live value the
-- mark has no meaning — approving a value clears it — so the 27 stale marks are cleared here. Nothing a car holds is
-- touched: the value, its car links and its evidence stay exactly as they are.
--
-- Pass 2 (item 2/3): on an approved value that really is covered for SOME of its cars, the evidence
-- (newer_edition_car_ids) is kept only for the cars a newer edition still decides for; the rest is cleared, so the
-- book screen never names a car the newer edition does not decide. The column is new, so this pass changes nothing on
-- the first run; it is here so a re-run after a repair is safe.
--
-- Pass 3 (Claude review R5c-01): an Undo before this fix left the "from the maker's book" record an approve had
-- CREATED for an oil / coolant / fuel-tank figure (measured 4 Dec: 25 cars whose catalogue column is empty again but
-- whose maker record still holds the undone figure). Those records are removed, each logged with its before row.
--
-- Expect: approved_values_still_set_aside is 0 after this; set_aside_values below counts what is still set aside
-- (a DRAFT, so it is not waiting for you).

BEGIN;

DO $step5c$
DECLARE
  v_cleared integer := 0;
  v_checked integer := 0;
  v_trimmed integer := 0;
  r record;
  v_covered uuid[];
  v_stamps integer := 0;
BEGIN
  -- -------------------------------------------------------------------------
  -- Pass 1: an approved value is never set aside (the stale marks)
  -- -------------------------------------------------------------------------
  WITH cleared AS (
    UPDATE public.maintenance_manual_spec_row s
    SET set_aside_kind = NULL,
        updated_at = now()
    WHERE s.status = 'active'
      AND s.set_aside_kind = 'newer_edition'
    RETURNING s.id
  ), logged AS (
    INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    SELECT NULL,
           'manual_old_edition_mark_cleared',
           'maintenance_manual_spec_row',
           c.id::text,
           jsonb_build_object('set_aside_kind', 'newer_edition'),
           jsonb_build_object('set_aside_kind', NULL, 'by', 'Step 5c data pass')
    FROM cleared c
    RETURNING 1
  )
  SELECT count(*) INTO v_cleared FROM logged;

  RAISE NOTICE 'Pass 1: % approved value(s) had a stale "an older edition" mark; their mark is cleared.', v_cleared;

  -- -------------------------------------------------------------------------
  -- Pass 2: the evidence names only the cars a newer edition really decides for
  -- -------------------------------------------------------------------------
  FOR r IN
    SELECT s.id, s.newer_edition_car_ids
    FROM public.maintenance_manual_spec_row s
    WHERE s.status = 'active'
      AND COALESCE(cardinality(s.newer_edition_car_ids), 0) > 0
  LOOP
    v_checked := v_checked + 1;
    SELECT array_agg(c ORDER BY c) INTO v_covered
    FROM unnest(r.newer_edition_car_ids) AS c
    WHERE public.mm_decide_newer_edition(r.id, c) IS NOT NULL;

    IF v_covered IS DISTINCT FROM r.newer_edition_car_ids THEN
      UPDATE public.maintenance_manual_spec_row s
      SET newer_edition_car_ids = v_covered,
          updated_at = now()
      WHERE s.id = r.id;

      INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
      VALUES (NULL,
              'manual_old_edition_evidence_trimmed',
              'maintenance_manual_spec_row',
              r.id::text,
              jsonb_build_object('newer_edition_car_ids', r.newer_edition_car_ids),
              jsonb_build_object('newer_edition_car_ids', v_covered, 'by', 'Step 5c data pass'));
      v_trimmed := v_trimmed + 1;
    END IF;
  END LOOP;

  RAISE NOTICE 'Pass 2: % approved value(s) with newer-edition evidence checked; % trimmed to the cars really covered.', v_checked, v_trimmed;

  -- -------------------------------------------------------------------------
  -- Pass 3: maker records an earlier Undo left behind (R5c-01)
  -- -------------------------------------------------------------------------
  WITH written AS (
    SELECT DISTINCT (a.after ->> 'vehicle_catalog_id')::uuid AS car, a.before ->> 'column' AS col, a.after ->> 'value' AS val
    FROM public.dominion_audit_log a
    WHERE a.action = 'spec_approve'
      AND a.table_name = 'vehicle_catalog'
      AND a.before ? 'spec_value'
      AND a.before ->> 'spec_value' IS NULL
      AND a.before ->> 'column' IN ('engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity')
  ), stray AS (
    SELECT s.id, s.spec_key, s.vehicle_catalog_id, s.value
    FROM written w
    JOIN public.catalog_spec_value s
      ON s.scope = 'variant' AND s.spec_key = w.col AND s.vehicle_catalog_id = w.car
     AND s.value = w.val AND s.trust_route = 'maker_document'
    JOIN public.vehicle_catalog vc ON vc.id = w.car
    WHERE (CASE w.col
             WHEN 'engine_oil_capacity_l' THEN vc.engine_oil_capacity_l
             WHEN 'coolant_capacity_l' THEN vc.coolant_capacity_l
             ELSE vc.fuel_tank_capacity
           END)::numeric IS DISTINCT FROM NULLIF(w.val, '')::numeric
  ), removed AS (
    DELETE FROM public.catalog_spec_value s
    USING stray x
    WHERE s.id = x.id
    RETURNING s.id, s.spec_key, s.vehicle_catalog_id, s.value
  ), logged AS (
    INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    SELECT NULL,
           'manual_undo_stray_stamp_removed',
           'catalog_spec_value',
           rm.id::text,
           jsonb_build_object('spec_key', rm.spec_key, 'vehicle_catalog_id', rm.vehicle_catalog_id, 'value', rm.value),
           jsonb_build_object('value', NULL, 'by', 'Step 5c data pass (R5c-01)')
    FROM removed rm
    RETURNING 1
  )
  SELECT count(*) INTO v_stamps FROM logged;

  RAISE NOTICE 'Pass 3: % maker record(s) an earlier Undo left behind are removed.', v_stamps;

  IF v_cleared = 0 AND v_trimmed = 0 AND v_stamps = 0 THEN
    RAISE EXCEPTION 'Nothing changed: no approved value carries a stale "an older edition" mark, no evidence names a car no newer edition decides for, and no Undo left a maker record behind.';
  END IF;
END
$step5c$;

COMMIT;

-- Expect after this:
--   approved_values_still_set_aside = 0
--   set_aside_values               = the values a newer edition (or a duplicate lamp) decided, kept as evidence; they
--                                    are DRAFT, so they are not waiting for you, and the count line shows them apart.
SELECT
  (SELECT count(*)
     FROM public.maintenance_manual_spec_row s
    WHERE s.status = 'active' AND s.set_aside_kind = 'newer_edition') AS approved_values_still_set_aside,
  (SELECT count(*)
     FROM public.maintenance_manual_spec_row s
    WHERE s.status = 'draft' AND s.set_aside_kind IN ('newer_edition', 'duplicate')) AS set_aside_values,
  (SELECT count(*)
     FROM public.maintenance_manual_spec_row s
    WHERE s.status = 'active' AND COALESCE(cardinality(s.newer_edition_car_ids), 0) > 0) AS approved_values_with_newer_edition_cars;
