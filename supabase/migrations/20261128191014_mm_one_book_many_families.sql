-- One book, one check (owner, 28 Nov 2026).
--
-- A printed manual often covers several model families of one car (the Roomy book covers the 2WD M900 family and
-- the 4WD M910 family). Before, each family got its own copy of the book, each copy was read in full, and the owner
-- checked the same book twice, setting aside the other family's figures both times.
--
-- Now a book is stored once: platform_id is its main family and extra_platform_ids the other families it covers.
-- The reader ticks versions across all of them by the page's own labels ("4WD", "1KR-VET"), a value can be
-- approved onto any car of those families, and an approved schedule rule is shared with each covered family whose
-- cars it fits.

ALTER TABLE public.maintenance_manual
  ADD COLUMN IF NOT EXISTS extra_platform_ids uuid[] NOT NULL DEFAULT '{}'::uuid[];

COMMENT ON COLUMN public.maintenance_manual.extra_platform_ids IS
  'The other model families this one book covers (main family = platform_id). Read and checked once for all of them.';

-- Whether a rule's printed remark (kept in its name, e.g. "Transfer oil (4WD)") fits a family's cars.
-- A rule that names no drivetrain or turbo fits every family.
CREATE OR REPLACE FUNCTION public.maintenance_rule_fits_family(p_task_name text, p_platform_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH cars AS (
    SELECT vc.drivetrain, vc.engine_type
    FROM public.vehicle_catalog vc
    JOIN public.vehicle_platform p ON p.id = vc.platform_id
    WHERE COALESCE(p.parent_id, p.id) = p_platform_id
  )
  SELECT CASE
    WHEN p_task_name ~* '\m(4wd|awd)\M|four[- ]wheel'
      THEN EXISTS (SELECT 1 FROM cars WHERE drivetrain ~* '4wd|awd|four')
    WHEN p_task_name ~* '\m(2wd|fwd)\M|front[- ]wheel'
      THEN EXISTS (SELECT 1 FROM cars WHERE drivetrain ~* '2wd|fwd|front')
    WHEN p_task_name ~* 'except turbo|non[- ]turbo|without turbo'
      THEN EXISTS (SELECT 1 FROM cars WHERE COALESCE(engine_type, '') !~* 'turbo')
    WHEN p_task_name ~* 'turbo'
      THEN EXISTS (SELECT 1 FROM cars WHERE COALESCE(engine_type, '') ~* 'turbo')
    ELSE true
  END;
$$;

-- Share a book's approved schedule rules with the other families it covers. A rule goes to each covered family
-- whose cars it fits and that has no rule with that code yet. A rule that does not fit the main family itself
-- (a 4WD rule drafted on the 2WD family) is retired there once a fitting family has it.
CREATE OR REPLACE FUNCTION public.maintenance_manual_share_rules(p_manual_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_manual public.maintenance_manual%ROWTYPE;
  v_rule public.maintenance_task_templates%ROWTYPE;
  v_family uuid;
  v_added integer := 0;
  v_rows integer;
  v_placed boolean;
BEGIN
  SELECT * INTO v_manual FROM public.maintenance_manual WHERE id = p_manual_id;
  IF NOT FOUND OR cardinality(v_manual.extra_platform_ids) = 0 THEN
    RETURN 0;
  END IF;

  FOR v_rule IN
    SELECT * FROM public.maintenance_task_templates t
    WHERE t.manual_id = p_manual_id
      AND t.platform_id = v_manual.platform_id
      AND t.status = 'active'
      AND t.archived_at IS NULL
  LOOP
    v_placed := false;
    FOREACH v_family IN ARRAY v_manual.extra_platform_ids LOOP
      CONTINUE WHEN NOT public.maintenance_rule_fits_family(v_rule.task_name, v_family);
      IF EXISTS (
        SELECT 1 FROM public.maintenance_task_templates e
        WHERE e.platform_id = v_family AND e.task_code = v_rule.task_code AND e.archived_at IS NULL
      ) THEN
        v_placed := true;
        CONTINUE;
      END IF;
      INSERT INTO public.maintenance_task_templates (
        task_name, description, interval_km, interval_months, priority, sort_order, frequency_kind, frequency_label,
        template_scope, task_code, interval_km_max, icon_key, due_kind, applicable_vehicle_classes, component_id,
        platform_id, engine_family_id, is_mandatory, status, confidence, source_type, evidence_url, verified_by,
        verified_at, created_by, updated_by, year_from, year_to, severe_interval_km, severe_interval_km_max,
        severe_interval_months, manual_id, evidence_page, market, severe_same_as_normal, first_interval_km,
        first_interval_months, draft_note
      ) VALUES (
        v_rule.task_name, v_rule.description, v_rule.interval_km, v_rule.interval_months, v_rule.priority,
        v_rule.sort_order, v_rule.frequency_kind, v_rule.frequency_label, 'platform', v_rule.task_code,
        v_rule.interval_km_max, v_rule.icon_key, v_rule.due_kind, v_rule.applicable_vehicle_classes,
        v_rule.component_id, v_family, v_rule.engine_family_id, v_rule.is_mandatory, 'active', v_rule.confidence,
        v_rule.source_type, v_rule.evidence_url, v_rule.verified_by, v_rule.verified_at, v_rule.created_by,
        v_rule.updated_by, v_rule.year_from, v_rule.year_to, v_rule.severe_interval_km, v_rule.severe_interval_km_max,
        v_rule.severe_interval_months, v_rule.manual_id, v_rule.evidence_page, v_rule.market,
        v_rule.severe_same_as_normal, v_rule.first_interval_km, v_rule.first_interval_months, v_rule.draft_note
      )
      ON CONFLICT DO NOTHING;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      v_added := v_added + v_rows;
      v_placed := v_placed OR v_rows > 0;
    END LOOP;

    IF v_placed AND NOT public.maintenance_rule_fits_family(v_rule.task_name, v_manual.platform_id) THEN
      UPDATE public.maintenance_task_templates
      SET archived_at = now(),
          updated_at = now(),
          draft_note = NULLIF(btrim(concat_ws(' ', draft_note,
            'Moved: the book prints this for cars of another family it covers.')), '')
      WHERE id = v_rule.id;
    END IF;
  END LOOP;

  RETURN v_added;
END;
$$;

REVOKE ALL ON FUNCTION public.maintenance_rule_fits_family(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.maintenance_manual_share_rules(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_rule_fits_family(text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_share_rules(uuid) TO service_role;

-- The two existing functions change in one place each; the rest of each body stays exactly as it is.
DO $do$
DECLARE
  v_def text;
  v_old text;
  v_new text;
BEGIN
  -- 1. A value can be approved onto a car of any family the book covers.
  v_def := pg_get_functiondef('public.maintenance_manual_spec_approve(uuid, uuid[], uuid)'::regprocedure);
  v_old := 'AND (vc.platform_id = m.platform_id OR p.parent_id = m.platform_id)';
  v_new := 'AND (vc.platform_id = m.platform_id OR p.parent_id = m.platform_id'
        || ' OR vc.platform_id = ANY (m.extra_platform_ids) OR p.parent_id = ANY (m.extra_platform_ids))';
  IF position(v_new IN v_def) = 0 THEN
    IF position(v_old IN v_def) = 0 THEN
      RAISE EXCEPTION 'maintenance_manual_spec_approve: family check not found';
    END IF;
    EXECUTE replace(v_def, v_old, v_new);
  END IF;

  -- 2. Approving a book's rules shares them with the other families it covers.
  v_def := pg_get_functiondef('public.maintenance_manual_approve(uuid, uuid[], uuid)'::regprocedure);
  v_new := 'PERFORM public.maintenance_manual_share_rules(p_manual_id);';
  IF position(v_new IN v_def) = 0 THEN
    IF position('RETURN QUERY' IN v_def) = 0 THEN
      RAISE EXCEPTION 'maintenance_manual_approve: RETURN QUERY not found';
    END IF;
    EXECUTE replace(v_def, 'RETURN QUERY', v_new || E'\n\n  RETURN QUERY');
  END IF;
END;
$do$;
