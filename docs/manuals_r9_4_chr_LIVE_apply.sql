-- R9-4-03 (Claude review, 5 Dec 2026): the book health view skipped a car with no end year (a car still being built).
-- Found on the C-HR 2017 book: its 28 values sat on the 2023 ZYX20 and were not flagged. Only (b) changes; everything
-- else is 20261205043029_mm_r9_4_book_health.sql unchanged. CREATE OR REPLACE VIEW keeps the view's grants.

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
  -- R9-4-03: a car with no end year is still being built, so it runs to "now" (the same rule mm_book_run uses for the
  -- book's own cars). Before this, such a car was skipped: the C-HR 2017 book's 28 values on the 2023 ZYX20 were not
  -- flagged. A car with no START year is still never flagged (an unknown date never flags).
  AND NOT (
    (vc.production_start_year * 12 + COALESCE(vc.production_start_month, 1)) <= r.run_end
    AND (COALESCE(vc.production_end_year, 9999) * 12 + COALESCE(vc.production_end_month, 12)) >= r.run_start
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

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- Data fix: the C-HR 2017 owner's manual (4f3269da). It prints ZYX10 only. On 29 Nov (before the printed-codes rule) its
-- 28 values were approved on ZYX11 (2019–2023 facelift) and ZYX20 (2023 new generation) too.
--  * ZYX20: each value comes off with private.mm_wrong_car_remove_book, which puts back the car's own earlier figure from
--    its history line (coolant 6.5 L, fuel tank 45 L, oil 4.2 L, 215/60R17 230 kPa …) and keeps anything written since.
--  * ZYX11: only the link comes off. Its own four newer books print exactly the same figures, so the car's figures stay;
--    the helper would have put back the older "before" and wiped them.
-- Tried on live inside an undone transaction first (5 Dec): ZYX20 28 removed, 0 left; ZYX11 figures unchanged; the book
-- keeps its 28 values on ZYX10 and is no longer flagged.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_book uuid := '4f3269da-803c-41d7-9dd2-349101c6be27';
  v_z20 uuid;
  v_z11 uuid;
  r record;
  v_n integer := 0;
BEGIN
  SELECT id INTO STRICT v_z20 FROM public.vehicle_catalog WHERE chassis_code = 'ZYX20' AND status = 'active';
  SELECT id INTO STRICT v_z11 FROM public.vehicle_catalog WHERE chassis_code = 'ZYX11' AND status = 'active';

  FOR r IN SELECT s.id FROM public.maintenance_manual_spec_row s
           WHERE s.manual_id = v_book AND s.status = 'active' AND v_z20 = ANY (s.version_ids) LOOP
    PERFORM private.mm_wrong_car_remove_book(r.id, v_z20,
      'R9-4 C-HR: the 2017 book prints ZYX10 only; ZYX20 (2023 new generation) was approved on 29 Nov before the printed-codes rule',
      NULL);
    v_n := v_n + 1;
  END LOOP;
  RAISE NOTICE 'ZYX20: % values taken off', v_n;

  INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  SELECT NULL, 'manual_wrong_car_removed', 'maintenance_manual_spec_row', s.id::text,
         jsonb_build_object('car_id', v_z11, 'restored', NULL, 'printed', s.applies_to, 'figures_kept', true),
         jsonb_build_object('manual_id', s.manual_id, 'kind', s.kind, 'key', s.key, 'car_id', v_z11,
                            'cars_left', to_jsonb(array_remove(s.version_ids, v_z11)),
                            'reason', 'R9-4 C-HR: the 2017 book prints ZYX10 only; link to ZYX11 removed, the car keeps the same figures from its own books')
  FROM public.maintenance_manual_spec_row s
  WHERE s.manual_id = v_book AND s.status = 'active' AND v_z11 = ANY (s.version_ids);

  UPDATE public.maintenance_manual_spec_row s
  SET version_ids = array_remove(s.version_ids, v_z11), updated_at = now()
  WHERE s.manual_id = v_book AND s.status = 'active' AND v_z11 = ANY (s.version_ids);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'ZYX11: % links taken off, figures kept', v_n;
END $$;

-- The logbook line (SQL editor only; never in the committed migration file).
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261205051544', 'mm_r9_4_open_end_cars') ON CONFLICT (version) DO NOTHING;
