-- Paste into the Supabase SQL editor, all at once, with nothing highlighted. Part 1 = migration 20261128200001_mm_manual_own_dates_only; part 2 = one-off untick of cars outside a book's dates; last line = logbook.

-- A manual fills only the cars built inside its own dates (owner, 28 Nov 2026).
--
-- The 2019 Roomy book covers cars built Nov 2018 – Aug 2020. Its check screen also offered the Sep 2020 facelift,
-- and a value could be approved onto it. Now a value is only approved onto a car whose build period overlaps the
-- book's run (a book with no dates kept is not limited).

DO $do$
DECLARE
  v_def text;
  v_old text;
  v_new text;
BEGIN
  v_def := pg_get_functiondef('public.maintenance_manual_spec_approve(uuid, uuid[], uuid)'::regprocedure);
  v_old := 'AND (m.make IS NULL OR (lower(btrim(vc.make)) = lower(btrim(m.make)) AND lower(btrim(vc.model)) = lower(btrim(m.model))))';
  v_new := v_old || E'\n        AND (m.year_from IS NULL OR (\n'
        || E'          (COALESCE(vc.production_start_year, 0) * 12 + COALESCE(vc.production_start_month, 1))\n'
        || E'            <= (COALESCE(m.year_to, 9999) * 12 + COALESCE(m.month_to, 12))\n'
        || E'          AND (COALESCE(vc.production_end_year, 9999) * 12 + COALESCE(vc.production_end_month, 12))\n'
        || E'            >= (m.year_from * 12 + COALESCE(m.month_from, 1))))';
  IF position('m.year_from IS NULL OR' IN v_def) = 0 THEN
    IF position(v_old IN v_def) = 0 THEN
      RAISE EXCEPTION 'maintenance_manual_spec_approve: model check not found';
    END IF;
    EXECUTE replace(v_def, v_old, v_new);
  END IF;
END;
$do$;

-- One-off: untick every car a manual value was ticked on that was built outside the manual's own dates (the 2019
-- Roomy book's engine figures were also ticked on the Sep 2020 facelift; those cars' values came from the 2021
-- book and stay as they are).
UPDATE public.maintenance_manual_spec_row s
SET version_ids = ARRAY(
      SELECT v FROM unnest(s.version_ids) AS v
      JOIN public.vehicle_catalog vc ON vc.id = v
      JOIN public.maintenance_manual m ON m.id = s.manual_id
      WHERE m.year_from IS NULL OR (
        (COALESCE(vc.production_start_year, 0) * 12 + COALESCE(vc.production_start_month, 1)) <= (COALESCE(m.year_to, 9999) * 12 + COALESCE(m.month_to, 12))
        AND (COALESCE(vc.production_end_year, 9999) * 12 + COALESCE(vc.production_end_month, 12)) >= (m.year_from * 12 + COALESCE(m.month_from, 1)))),
    updated_at = now()
WHERE EXISTS (
  SELECT 1 FROM unnest(s.version_ids) AS v JOIN public.vehicle_catalog vc ON vc.id = v JOIN public.maintenance_manual m ON m.id = s.manual_id
  WHERE m.year_from IS NOT NULL AND NOT (
    (COALESCE(vc.production_start_year, 0) * 12 + COALESCE(vc.production_start_month, 1)) <= (COALESCE(m.year_to, 9999) * 12 + COALESCE(m.month_to, 12))
    AND (COALESCE(vc.production_end_year, 9999) * 12 + COALESCE(vc.production_end_month, 12)) >= (m.year_from * 12 + COALESCE(m.month_from, 1))));

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261128200001', 'mm_manual_own_dates_only') ON CONFLICT (version) DO NOTHING;
