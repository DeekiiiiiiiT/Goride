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
