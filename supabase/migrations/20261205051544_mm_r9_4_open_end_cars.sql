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
