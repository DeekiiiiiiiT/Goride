-- Two gaps in reading a maintenance note (owner, 28 Nov 2026), both found on the Roomy June 2021 list, page 5.
--
-- 1. A line that prints only the harder-driving figure (「100」 for the turbo CVT) means: no scheduled change under
--    normal driving, change every 100,000 km under harder driving. The rule keeps no normal interval; the car's
--    schedule now says so (it also shows the harder-driving figures).
-- 2. A line naming two parts ("Transmission oil and transfer oil") is one rule per part. Plain transmission oil on a
--    page that prints automatic transmission oil separately is for manual-gearbox cars: a rule's remark
--    "manual transmission" now only fits a car whose gearbox is manual.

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

  IF m.make IS NOT NULL AND NOT (lower(btrim(c.make)) = lower(btrim(m.make)) AND lower(btrim(c.model)) = lower(btrim(m.model))) THEN
    RETURN false;
  END IF;

  IF m.year_from IS NOT NULL AND NOT (
    (COALESCE(c.production_start_year, 0) * 12 + COALESCE(c.production_start_month, 1))
      <= (COALESCE(m.year_to, 9999) * 12 + COALESCE(m.month_to, 12))
    AND (COALESCE(c.production_end_year, 9999) * 12 + COALESCE(c.production_end_month, 12))
      >= (m.year_from * 12 + COALESCE(m.month_from, 1))
  ) THEN
    RETURN false;
  END IF;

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
    IF c.transmission IS NOT NULL AND c.transmission !~* 'cvt' THEN RETURN false; END IF;
  END IF;

  -- Manual-gearbox oil only on a car whose gearbox is manual (a car whose gearbox is not on file is not ruled out).
  IF v_remark ~ 'manual transmission|manual gearbox' THEN
    IF c.transmission IS NOT NULL AND c.transmission !~* 'manual|\mm/?t\M' THEN RETURN false; END IF;
  END IF;

  SELECT array_agg(regexp_replace(x[1], '[^a-z0-9]', '', 'g'))
    INTO v_codes
  FROM regexp_matches(v_remark, '\m([0-9][a-z]{1,3}-[a-z]{2,4})\M', 'g') AS x;
  IF v_codes IS NOT NULL AND NOT (lower(regexp_replace(COALESCE(c.engine_code, ''), '[^A-Za-z0-9]', '', 'g')) = ANY (v_codes)) THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$$;

-- The car's schedule also shows the harder-driving figures (a severe-only rule has no normal one).
DROP FUNCTION IF EXISTS public.catalog_schedule_sources(uuid);
CREATE FUNCTION public.catalog_schedule_sources(p_catalog_id uuid)
RETURNS TABLE (
  component_id uuid,
  part_name text,
  rule_name text,
  interval_km integer,
  interval_months integer,
  severe_interval_km integer,
  severe_interval_months integer,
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
    (pk.r).severe_interval_km,
    (pk.r).severe_interval_months,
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

-- 3. Two approved rules for one part in one family only clash when some car gets both. The overlap guard used to
--    treat "Engine oil (Turbo)" and "Engine oil (Except turbo)" as a clash and turned the second one back to
--    "needs checking", so a note's turbo and non-turbo lines could never both be in use.
CREATE OR REPLACE FUNCTION public.maintenance_rules_share_a_car(
  p_task_a text, p_manual_a uuid, p_task_b text, p_manual_b uuid, p_platform_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_manual_a IS NULL OR p_manual_b IS NULL OR p_platform_id IS NULL THEN true
    ELSE EXISTS (
      SELECT 1
      FROM public.vehicle_catalog vc
      JOIN public.vehicle_platform p ON p.id = vc.platform_id
      WHERE (p.id = p_platform_id OR p.parent_id = p_platform_id)
        AND public.maintenance_rule_fits_car(p_task_a, p_manual_a, vc.id)
        AND public.maintenance_rule_fits_car(p_task_b, p_manual_b, vc.id)
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.maintenance_rules_share_a_car(text, uuid, text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.maintenance_rules_share_a_car(text, uuid, text, uuid, uuid) TO authenticated, service_role;

DO $do$
DECLARE
  v_def text;
  v_fn text;
  v_old text := 'AND public.mm_classes_overlap(t.applicable_vehicle_classes, NEW.applicable_vehicle_classes)';
  v_new text := 'AND public.mm_classes_overlap(t.applicable_vehicle_classes, NEW.applicable_vehicle_classes)'
    || E'\n    AND public.maintenance_rules_share_a_car(t.task_name, t.manual_id, NEW.task_name, NEW.manual_id, COALESCE(NEW.platform_id, t.platform_id))';
BEGIN
  FOREACH v_fn IN ARRAY ARRAY['public.trg_mtt_overlap_guard_before()', 'public.trg_mtt_overlap_guard_after()'] LOOP
    v_def := pg_get_functiondef(v_fn::regprocedure);
    IF position('maintenance_rules_share_a_car' IN v_def) = 0 THEN
      IF position(v_old IN v_def) = 0 THEN
        RAISE EXCEPTION '%: overlap check not found', v_fn;
      END IF;
      EXECUTE replace(v_def, v_old, v_new);
    END IF;
  END LOOP;
END;
$do$;
