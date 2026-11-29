-- Paste into the Supabase SQL editor, all at once, with nothing highlighted. Part 1 = migration 20261128210350_mm_schedule_rules_follow_the_note; part 2 = one-off for the Roomy June 2021 maintenance list; last line = logbook.

-- Service schedules at catalogue level (owner, 28 Nov 2026: "build all six").
--
-- A rule from a maker's note is one row per model family. Before, it applied to every car of the family: the 2020
-- Roomy turbo was given "Engine oil (Except turbo), every 15,000 km". Now a rule from a note only applies to a car
-- that the note covers and that its own printed remark names:
--   the note's make and model (never a badge twin),
--   built inside the note's dates (to the month when the note has months),
--   the remark kept in the rule's name: turbo / except turbo, 2WD / 4WD, CVT / except CVT, an engine code.
-- Roam's default rules (no note) are unchanged. The fleet's schedule lookup uses the same picker, so it follows too.
-- Also: each car's service items with their source (maker's note or Roam default), and counts for Dominion.

CREATE OR REPLACE FUNCTION public.maintenance_rule_fits_car(p_task_name text, p_manual_id uuid, p_catalog_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
-- Definer: the schedule resolvers run as the signed-in user, who cannot read manuals; this answers yes/no only.
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  m public.maintenance_manual%ROWTYPE;
  c public.vehicle_catalog%ROWTYPE;
  v_remark text;
  v_codes text[];
BEGIN
  IF p_manual_id IS NULL OR p_catalog_id IS NULL THEN
    RETURN true;
  END IF;
  SELECT * INTO m FROM public.maintenance_manual WHERE id = p_manual_id;
  SELECT * INTO c FROM public.vehicle_catalog WHERE id = p_catalog_id;
  IF m.id IS NULL OR c.id IS NULL THEN
    RETURN true;
  END IF;

  -- The note's own vehicle.
  IF m.make IS NOT NULL AND NOT (lower(btrim(c.make)) = lower(btrim(m.make)) AND lower(btrim(c.model)) = lower(btrim(m.model))) THEN
    RETURN false;
  END IF;

  -- Built inside the note's dates.
  IF m.year_from IS NOT NULL AND NOT (
    (COALESCE(c.production_start_year, 0) * 12 + COALESCE(c.production_start_month, 1))
      <= (COALESCE(m.year_to, 9999) * 12 + COALESCE(m.month_to, 12))
    AND (COALESCE(c.production_end_year, 9999) * 12 + COALESCE(c.production_end_month, 12))
      >= (m.year_from * 12 + COALESCE(m.month_from, 1))
  ) THEN
    RETURN false;
  END IF;

  -- The remark the note printed, kept in brackets in the rule's name ("Engine oil (Except turbo)").
  v_remark := lower(COALESCE(substring(p_task_name FROM '\(([^)]*)\)\s*$'), ''));
  IF v_remark = '' THEN
    RETURN true;
  END IF;

  IF v_remark ~ 'except turbo|non[- ]?turbo|without turbo' THEN
    IF COALESCE(c.engine_type, '') ~* 'turbo' THEN RETURN false; END IF;
  ELSIF v_remark ~ '\mturbo\M' THEN
    IF COALESCE(c.engine_type, '') !~* 'turbo' THEN RETURN false; END IF;
  END IF;

  IF v_remark ~ '\m(4wd|awd)\M|four[- ]wheel' THEN
    IF COALESCE(c.drivetrain, '') !~* '4wd|awd|four' THEN RETURN false; END IF;
  ELSIF v_remark ~ '\m(2wd|fwd|ff)\M|front[- ]wheel' THEN
    IF COALESCE(c.drivetrain, '') !~* '2wd|fwd|front' THEN RETURN false; END IF;
  END IF;

  IF v_remark ~ 'except cvt|non[- ]?cvt' THEN
    IF COALESCE(c.transmission, '') ~* 'cvt' THEN RETURN false; END IF;
  ELSIF v_remark ~ '\mcvt\M' THEN
    -- A car whose gearbox is not on file is not ruled out.
    IF c.transmission IS NOT NULL AND c.transmission !~* 'cvt' THEN RETURN false; END IF;
  END IF;

  -- An engine code the note printed ("1KR-VET").
  SELECT array_agg(regexp_replace(x[1], '[^a-z0-9]', '', 'g'))
    INTO v_codes
  FROM regexp_matches(v_remark, '\m([0-9][a-z]{1,3}-[a-z]{2,4})\M', 'g') AS x;
  IF v_codes IS NOT NULL AND NOT (lower(regexp_replace(COALESCE(c.engine_code, ''), '[^A-Za-z0-9]', '', 'g')) = ANY (v_codes)) THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.maintenance_rule_fits_car(text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.maintenance_rule_fits_car(text, uuid, uuid) TO authenticated, service_role;

-- The two pickers use it (one place each; the rest of each body stays as it is).
DO $do$
DECLARE
  v_def text;
BEGIN
  v_def := pg_get_functiondef('public.mm_pick_part_rule(uuid, uuid, uuid, uuid, uuid, text, integer, text[])'::regprocedure);
  IF position('maintenance_rule_fits_car' IN v_def) = 0 THEN
    IF position('public.maintenance_manual_fits_car(t.manual_id, p_catalog_id)' IN v_def) = 0 THEN
      RAISE EXCEPTION 'mm_pick_part_rule: manual check not found';
    END IF;
    EXECUTE replace(v_def, 'public.maintenance_manual_fits_car(t.manual_id, p_catalog_id)',
      'public.maintenance_rule_fits_car(t.task_name, t.manual_id, p_catalog_id)');
  END IF;

  v_def := pg_get_functiondef('public.schedule_for_variant(uuid, integer)'::regprocedure);
  IF position('maintenance_rule_fits_car' IN v_def) = 0 THEN
    IF position('public.maintenance_manual_fits_car(t.manual_id, cat.id)' IN v_def) = 0 THEN
      RAISE EXCEPTION 'schedule_for_variant: manual check not found';
    END IF;
    EXECUTE replace(v_def, 'public.maintenance_manual_fits_car(t.manual_id, cat.id)',
      'public.maintenance_rule_fits_car(t.task_name, t.manual_id, cat.id)');
  END IF;
END;
$do$;

-- A shared rule only goes to a family that has a car it fits.
DO $do$
DECLARE
  v_def text;
  v_old text := 'CONTINUE WHEN NOT public.maintenance_rule_fits_family(v_rule.task_name, v_family);';
BEGIN
  v_def := pg_get_functiondef('public.maintenance_manual_share_rules(uuid)'::regprocedure);
  IF position('maintenance_rule_fits_car(v_rule.task_name' IN v_def) = 0 THEN
    IF position(v_old IN v_def) = 0 THEN
      RAISE EXCEPTION 'maintenance_manual_share_rules: family check not found';
    END IF;
    EXECUTE replace(v_def, v_old, v_old || E'\n      CONTINUE WHEN NOT EXISTS (\n'
      || E'        SELECT 1 FROM public.vehicle_catalog vc JOIN public.vehicle_platform vp ON vp.id = vc.platform_id\n'
      || E'        WHERE COALESCE(vp.parent_id, vp.id) = v_family\n'
      || E'          AND public.maintenance_rule_fits_car(v_rule.task_name, v_rule.manual_id, vc.id));');
  END IF;
END;
$do$;

-- Each service item of one car: the rule it gets and where it comes from (a maker's note, or Roam's default).
CREATE OR REPLACE FUNCTION public.catalog_schedule_sources(p_catalog_id uuid)
RETURNS TABLE (
  component_id uuid,
  part_name text,
  rule_name text,
  interval_km integer,
  interval_months integer,
  source text,
  manual_id uuid,
  manual_title text,
  printed_page integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH car AS (
    SELECT vc.id, vc.platform_id, COALESCE(p.parent_id, p.id) AS family_id, vc.engine_family_id,
           lower(btrim(COALESCE(vc.vehicle_class, 'car'))) AS vehicle_class
    FROM public.vehicle_catalog vc
    LEFT JOIN public.vehicle_platform p ON p.id = vc.platform_id
    WHERE vc.id = p_catalog_id
  ), parts AS (
    SELECT DISTINCT t.component_id
    FROM public.maintenance_task_templates t
    WHERE t.component_id IS NOT NULL AND t.status = 'active' AND t.archived_at IS NULL
  ), picked AS (
    SELECT pt.component_id,
           public.mm_pick_part_rule(pt.component_id, car.id, car.platform_id, car.family_id, car.engine_family_id,
                                    car.vehicle_class, NULL, ARRAY['active']) AS r
    FROM parts pt CROSS JOIN car
  )
  SELECT
    pk.component_id,
    sc.name,
    (pk.r).task_name,
    (pk.r).interval_km,
    (pk.r).interval_months,
    CASE WHEN (pk.r).manual_id IS NOT NULL THEN 'maker_note' ELSE 'roam_default' END,
    (pk.r).manual_id,
    m.title,
    CASE WHEN (pk.r).evidence_page IS NULL THEN NULL ELSE (pk.r).evidence_page - COALESCE(m.page_offset, 0) END
  FROM picked pk
  LEFT JOIN public.maintenance_service_categories sc ON sc.id = pk.component_id
  LEFT JOIN public.maintenance_manual m ON m.id = (pk.r).manual_id
  WHERE (pk.r).id IS NOT NULL
  ORDER BY (CASE WHEN (pk.r).manual_id IS NOT NULL THEN 0 ELSE 1 END), sc.name;
$$;

REVOKE ALL ON FUNCTION public.catalog_schedule_sources(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalog_schedule_sources(uuid) TO service_role;

-- How many active note rules each car gets (the model page and the library count use this).
CREATE OR REPLACE FUNCTION public.catalog_note_rule_counts(p_ids uuid[])
RETURNS TABLE (vehicle_catalog_id uuid, note_rules integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT vc.id, count(t.id)::integer
  FROM public.vehicle_catalog vc
  LEFT JOIN public.vehicle_platform p ON p.id = vc.platform_id
  LEFT JOIN public.maintenance_task_templates t
    ON t.manual_id IS NOT NULL AND t.status = 'active' AND t.archived_at IS NULL AND t.template_scope = 'platform'
   AND t.platform_id IN (vc.platform_id, COALESCE(p.parent_id, p.id))
   AND public.maintenance_rule_fits_car(t.task_name, t.manual_id, vc.id)
  WHERE vc.id = ANY (p_ids)
  GROUP BY vc.id;
$$;

REVOKE ALL ON FUNCTION public.catalog_note_rule_counts(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalog_note_rule_counts(uuid[]) TO service_role;

-- Catalogue at a glance, now with service schedules too.
DROP FUNCTION IF EXISTS public.catalog_verification_summary();
CREATE FUNCTION public.catalog_verification_summary()
RETURNS TABLE (models_total integer, models_verified integer, versions_total integer, versions_verified integer, versions_with_note integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH proven AS (
    SELECT DISTINCT v AS id
    FROM public.maintenance_manual_spec_row s
    JOIN public.maintenance_manual m ON m.id = s.manual_id AND m.status <> 'rejected'
    CROSS JOIN LATERAL unnest(s.version_ids) AS v
    WHERE s.status = 'active'
    UNION
    SELECT id FROM public.vehicle_catalog WHERE added_from_manual_id IS NOT NULL
  ), noted AS (
    -- Cars of a note's own model that get at least one of its approved rules.
    SELECT DISTINCT vc.id
    FROM public.maintenance_task_templates t
    JOIN public.maintenance_manual m ON m.id = t.manual_id AND m.status <> 'rejected'
    JOIN public.vehicle_catalog vc ON lower(btrim(vc.make)) = lower(btrim(m.make)) AND lower(btrim(vc.model)) = lower(btrim(m.model))
    JOIN public.vehicle_platform p ON p.id = vc.platform_id
    WHERE t.status = 'active' AND t.archived_at IS NULL AND t.template_scope = 'platform'
      AND t.platform_id IN (vc.platform_id, COALESCE(p.parent_id, p.id))
      AND public.maintenance_rule_fits_car(t.task_name, t.manual_id, vc.id)
  ), cars AS (
    SELECT vc.id, lower(btrim(vc.make)) || '|' || lower(btrim(vc.model)) AS model_key,
           (p.id IS NOT NULL) AS ok, (n.id IS NOT NULL) AS has_note
    FROM public.vehicle_catalog vc
    LEFT JOIN proven p ON p.id = vc.id
    LEFT JOIN noted n ON n.id = vc.id
    WHERE vc.make IS NOT NULL AND vc.model IS NOT NULL
  )
  SELECT
    count(DISTINCT model_key)::integer,
    count(DISTINCT model_key) FILTER (WHERE ok)::integer,
    count(*)::integer,
    count(*) FILTER (WHERE ok)::integer,
    count(*) FILTER (WHERE has_note)::integer
  FROM cars;
$$;

REVOKE ALL ON FUNCTION public.catalog_verification_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalog_verification_summary() TO service_role;

-- One-off for the Toyota Roomy maintenance list (Japan, June 2021), uploaded before these rules existed:
--   its dates: the June 2021 list is for the Roomy built from September 2020 (the catalogue's 2020 Roomy versions
--   start September 2020), not the whole of 2020;
--   it covers the 4WD family too (the 2020-on 4WD Roomy), and its approved rules are shared there;
--   the 8 "needs checking" copies made for cars built 2016–2020 are retired: this note does not cover those years.
DO $fix$
DECLARE
  v_note uuid;
  v_4wd uuid := 'be7dbe11-b289-4623-9e78-b591bade15b1';
  v_retired integer;
  v_shared integer;
BEGIN
  SELECT id INTO v_note FROM public.maintenance_manual
  WHERE title ILIKE '%roomy%maintenance list%june 2021%' AND status <> 'rejected';
  IF v_note IS NULL THEN
    RAISE NOTICE 'Roomy June 2021 maintenance list not found: nothing to do.';
    RETURN;
  END IF;

  UPDATE public.maintenance_manual
  SET month_from = 9, updated_at = now()
  WHERE id = v_note AND year_from = 2020 AND month_from IS NULL;

  UPDATE public.maintenance_manual
  SET extra_platform_ids = ARRAY(SELECT DISTINCT unnest(extra_platform_ids || v_4wd)), updated_at = now()
  WHERE id = v_note AND NOT (v_4wd = ANY (extra_platform_ids)) AND platform_id <> v_4wd;

  UPDATE public.maintenance_task_templates
  SET archived_at = now(), updated_at = now(),
      draft_note = NULLIF(btrim(concat_ws(' ', draft_note,
        'Retired 28 Nov 2026: this June 2021 note does not cover cars built 2016–2020.')), '')
  WHERE manual_id = v_note AND archived_at IS NULL AND status = 'needs_checking'
    AND year_from = 2016 AND year_to = 2020;
  GET DIAGNOSTICS v_retired = ROW_COUNT;

  v_shared := public.maintenance_manual_share_rules(v_note);
  RAISE NOTICE 'June 2021 list: from September 2020, 4WD family covered, % rules shared, % old copies retired.', v_shared, v_retired;
END;
$fix$;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261128210350', 'mm_schedule_rules_follow_the_note') ON CONFLICT (version) DO NOTHING;
