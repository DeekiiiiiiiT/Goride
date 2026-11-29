-- PASTE INTO THE SUPABASE SQL EDITOR (project csfllzzastacofsvcdsc), all at once. 29 Nov 2026.
-- Manuals one plan, step 6: leaving a value out clears its cars; a note is checked only when nothing is left;
-- rules keep their printed remark in their own column; rules follow the book's engine once answered.
-- Tested on live in a rolled-back transaction: 0 of 162 rule/car pairs changed. Paste BEFORE the fleet-ops +
-- maintenance-manual-worker deploy (the reader now sends the remark column).

-- Manuals section, one plan — step 6 in the database (docs/manuals-section-full-review.md §15 step 6). 29 Nov 2026.
--
-- 9.4  Leaving a value out clears its cars: a rejected value points at no car.
-- 8.3  A maintenance note is "checked" only when nothing is left to decide (no waiting rule, no waiting value, no
--      page still being read) — the same rule finishIfDone uses for owner's manuals. Before, the first approved rule
--      marked the whole note checked.
-- 10.6 A rule keeps the remark the page printed in its own column (applies_to), written by the page reader and
--      copied when a rule is shared; maintenance_rule_fits_car reads it, and only falls back to the name's brackets
--      for rules saved before this. The 21 existing rules with a bracketed remark get it copied from their name.
-- 10.1 maintenance_rule_fits_car uses the one gate (mm_manual_covers_car): model, dates and — once answered — the
--      book's engine, before the remark tests. Until a book's engine is answered nothing changes for its rules.
-- 10.5 Sharing already requires a car of the other family to pass maintenance_rule_fits_car, so with 10.1 a shared
--      copy now also follows the book's engine. Unchanged otherwise.

-- 9.4 --------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.maintenance_manual_spec_reject(p_spec_id uuid, p_reason text, p_actor uuid DEFAULT NULL::uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_reason text := btrim(COALESCE(p_reason, ''));
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id) THEN
    RAISE EXCEPTION 'spec row % not found', p_spec_id;
  END IF;

  IF length(v_reason) < 10 THEN
    RAISE EXCEPTION 'A reason of at least 10 characters is required to reject a value.';
  END IF;

  UPDATE public.maintenance_manual_spec_row
  SET status = 'rejected',
      reject_reason = v_reason,
      -- A value left out is on no car (review 9.4).
      version_ids = ARRAY[]::uuid[],
      verified_by = p_actor,
      verified_at = now(),
      updated_at = now()
  WHERE id = p_spec_id
    AND status = 'draft';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'this value is no longer a draft, so it cannot be rejected';
  END IF;
END;
$function$;

UPDATE public.maintenance_manual_spec_row
SET version_ids = ARRAY[]::uuid[], updated_at = now()
WHERE status = 'rejected' AND COALESCE(cardinality(version_ids), 0) > 0;

-- 8.3 --------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.maintenance_manual_approve(p_manual_id uuid, p_rule_ids uuid[] DEFAULT NULL::uuid[], p_actor uuid DEFAULT NULL::uuid)
RETURNS TABLE(rule_id uuid, component_id uuid, became_active boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_ids uuid[];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.maintenance_manual m WHERE m.id = p_manual_id) THEN
    RAISE EXCEPTION 'manual % not found', p_manual_id;
  END IF;

  SELECT array_agg(t.id) INTO v_ids
  FROM public.maintenance_task_templates t
  WHERE t.manual_id = p_manual_id
    AND t.status = 'draft'
    AND (
      (p_rule_ids IS NOT NULL AND t.id = ANY (p_rule_ids))
      OR (p_rule_ids IS NULL AND t.confidence <> 'uncertain')
    );

  IF v_ids IS NULL OR cardinality(v_ids) = 0 THEN
    RETURN;
  END IF;

  UPDATE public.maintenance_task_templates t
  SET status = 'active',
      confidence = 'confirmed',
      verified_by = p_actor,
      verified_at = now(),
      updated_by = p_actor,
      updated_at = now()
  WHERE t.id = ANY (v_ids);

  -- Checked only when nothing is left to decide (review 8.3).
  UPDATE public.maintenance_manual m
  SET status = 'checked',
      checked_by = p_actor,
      checked_at = now(),
      updated_at = now()
  WHERE m.id = p_manual_id
    AND m.status = 'waiting_check'
    AND NOT EXISTS (
      SELECT 1 FROM public.maintenance_task_templates t
      WHERE t.manual_id = p_manual_id AND t.archived_at IS NULL AND t.status IN ('draft', 'needs_checking'))
    AND NOT EXISTS (
      SELECT 1 FROM public.maintenance_manual_spec_row s WHERE s.manual_id = p_manual_id AND s.status = 'draft')
    AND NOT EXISTS (
      SELECT 1 FROM public.maintenance_manual_page_job j WHERE j.manual_id = p_manual_id AND j.status IN ('queued', 'reading'));

  PERFORM public.maintenance_manual_share_rules(p_manual_id);

  RETURN QUERY
  SELECT t.id, t.component_id, (t.status = 'active')
  FROM public.maintenance_task_templates t
  WHERE t.id = ANY (v_ids)
  ORDER BY t.task_name;
END;
$function$;

-- 10.6 -------------------------------------------------------------------------------------------------------------
UPDATE public.maintenance_task_templates t
SET applies_to = btrim(substring(t.task_name FROM '\(([^)]*)\)\s*$'))
WHERE t.manual_id IS NOT NULL
  AND t.applies_to IS NULL
  AND t.task_name ~ '\(([^)]*)\)\s*$';

CREATE OR REPLACE FUNCTION public.maintenance_manual_replace_page_drafts(p_manual_id uuid, p_page_no integer, p_rows jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_manual public.maintenance_manual%ROWTYPE;
  v_inserted integer := 0;
  v_stamp text := to_char(clock_timestamp(), 'YYYYMMDDHH24MISS');
BEGIN
  SELECT * INTO v_manual FROM public.maintenance_manual WHERE id = p_manual_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'manual % not found', p_manual_id;
  END IF;

  IF NOT (p_page_no = ANY (v_manual.pages)) THEN
    RAISE EXCEPTION 'page % outside %', p_page_no, array_to_string(v_manual.pages, ',');
  END IF;

  -- Only this page's drafts. An approved (active) rule is never touched, and neither is
  -- another page's draft.
  DELETE FROM public.maintenance_task_templates t
  WHERE t.manual_id = p_manual_id
    AND t.evidence_page = p_page_no
    AND t.status = 'draft';

  WITH input AS (
    SELECT *
    FROM jsonb_to_recordset(COALESCE(p_rows, '[]'::jsonb)) AS x(
      component_id uuid,
      task_name text,
      task_code text,
      interval_km integer,
      interval_months integer,
      severe_interval_km integer,
      severe_interval_months integer,
      severe_same_as_normal boolean,
      first_interval_km integer,
      first_interval_months integer,
      confidence text,
      draft_note text,
      applies_to text
    )
  ), matched AS (
    -- The rule this row already is (same family, same code, not retired), if any.
    SELECT
      i.*,
      e.id AS existing_id,
      (
        e.id IS NOT NULL
        AND e.interval_km IS NOT DISTINCT FROM i.interval_km
        AND e.interval_months IS NOT DISTINCT FROM i.interval_months
        AND e.severe_interval_km IS NOT DISTINCT FROM i.severe_interval_km
        AND e.severe_interval_months IS NOT DISTINCT FROM i.severe_interval_months
        AND COALESCE(e.severe_same_as_normal, false) = COALESCE(i.severe_same_as_normal, false)
        AND e.first_interval_km IS NOT DISTINCT FROM i.first_interval_km
        AND e.first_interval_months IS NOT DISTINCT FROM i.first_interval_months
      ) AS same_numbers,
      CASE
        WHEN e.id IS NULL THEN NULL
        ELSE concat_ws(
          ' or ',
          CASE WHEN e.interval_km IS NOT NULL THEN e.interval_km::text || ' km' END,
          CASE WHEN e.interval_months IS NOT NULL THEN e.interval_months::text || ' months' END
        )
      END AS existing_every
    FROM input i
    LEFT JOIN public.maintenance_task_templates e
      ON e.template_scope = 'platform'
     AND e.platform_id = v_manual.platform_id
     AND e.task_code = NULLIF(btrim(i.task_code), '')
     AND e.archived_at IS NULL
     AND e.status <> 'draft'
  ), inserted AS (
    INSERT INTO public.maintenance_task_templates (
      task_name,
      task_code,
      template_scope,
      platform_id,
      component_id,
      interval_km,
      interval_months,
      severe_interval_km,
      severe_interval_months,
      severe_same_as_normal,
      first_interval_km,
      first_interval_months,
      status,
      source_type,
      confidence,
      manual_id,
      evidence_page,
      -- A car-maker part rule must name where it came from (step 1's evidence check). The readable
      -- address is the manual row plus the page; this column names the stored file itself.
      evidence_url,
      applicable_vehicle_classes,
      -- DOC-05: a rule made from a dated document carries that document's years.
      year_from,
      year_to,
      draft_note,
      -- 10.6: the remark the page printed, so it is never parsed back out of the name.
      applies_to
    )
    SELECT
      left(COALESCE(NULLIF(btrim(m.task_name), ''), 'Manual row'), 120),
      -- A row that differs from its approved rule gets its own code, so both can stand until the owner decides.
      CASE
        WHEN m.existing_id IS NULL THEN NULLIF(btrim(m.task_code), '')
        ELSE btrim(m.task_code) || '-r' || v_stamp
      END,
      'platform',
      v_manual.platform_id,
      m.component_id,
      m.interval_km,
      m.interval_months,
      m.severe_interval_km,
      m.severe_interval_months,
      COALESCE(m.severe_same_as_normal, false),
      m.first_interval_km,
      m.first_interval_months,
      'draft',
      'maker_manual',
      CASE WHEN m.confidence IN ('likely', 'uncertain', 'confirmed') THEN m.confidence ELSE 'uncertain' END,
      p_manual_id,
      p_page_no,
      'r2:private/' || v_manual.file_key,
      ARRAY['car']::text[],
      v_manual.year_from,
      v_manual.year_to,
      NULLIF(btrim(concat_ws(
        ' ',
        NULLIF(btrim(m.draft_note), ''),
        CASE
          WHEN m.existing_id IS NOT NULL
            THEN 'Read again: this differs from the rule you approved before'
              || CASE WHEN m.existing_every <> '' THEN ' (every ' || m.existing_every || ')' ELSE '' END
              || '. Approve it to use the new figure.'
        END
      )), ''),
      NULLIF(btrim(m.applies_to), '')
    FROM matched m
    -- Already approved with the same numbers: nothing new, the approved rule stays in use.
    WHERE NOT m.same_numbers
    RETURNING 1
  )
  SELECT count(*) INTO v_inserted FROM inserted;

  RETURN v_inserted;
END;
$function$;

-- 10.1 + 10.6 ------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.maintenance_rule_fits_car(p_task_name text, p_manual_id uuid, p_catalog_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  c public.vehicle_catalog%ROWTYPE;
  v_remark text;
  v_codes text[];
BEGIN
  IF p_manual_id IS NULL OR p_catalog_id IS NULL THEN
    RETURN true;
  END IF;
  SELECT * INTO c FROM public.vehicle_catalog WHERE id = p_catalog_id;
  IF c.id IS NULL OR NOT EXISTS (SELECT 1 FROM public.maintenance_manual WHERE id = p_manual_id) THEN
    RETURN true;
  END IF;

  -- The one gate: the book's model, its dates and (once answered) its engine.
  IF public.mm_manual_covers_car(p_manual_id, p_catalog_id) IS NOT NULL THEN
    RETURN false;
  END IF;

  -- The remark the page printed: its own column; rules saved before 29 Nov keep it in brackets in the name.
  SELECT lower(t.applies_to) INTO v_remark
  FROM public.maintenance_task_templates t
  WHERE t.manual_id = p_manual_id AND t.task_name = p_task_name AND t.applies_to IS NOT NULL
  LIMIT 1;
  v_remark := COALESCE(v_remark, lower(COALESCE(substring(p_task_name FROM '\(([^)]*)\)\s*$'), '')));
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
$function$;

REVOKE ALL ON FUNCTION public.maintenance_rule_fits_car(text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_rule_fits_car(text, uuid, uuid) TO service_role;

-- 10.6 (sharing) — the shared copy keeps the remark column. Body otherwise unchanged.
CREATE OR REPLACE FUNCTION public.maintenance_manual_share_rules(p_manual_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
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
      -- At least one car of that family passes the full gate (model, dates, engine, remark).
      CONTINUE WHEN NOT EXISTS (
        SELECT 1 FROM public.vehicle_catalog vc JOIN public.vehicle_platform vp ON vp.id = vc.platform_id
        WHERE COALESCE(vp.parent_id, vp.id) = v_family
          AND public.maintenance_rule_fits_car(v_rule.task_name, v_rule.manual_id, vc.id));
      CONTINUE WHEN v_manual.make IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.vehicle_catalog vc JOIN public.vehicle_platform vp ON vp.id = vc.platform_id
        WHERE COALESCE(vp.parent_id, vp.id) = v_family
          AND lower(btrim(vc.make)) = lower(btrim(v_manual.make)) AND lower(btrim(vc.model)) = lower(btrim(v_manual.model)));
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
        first_interval_months, draft_note, applies_to
      ) VALUES (
        v_rule.task_name, v_rule.description, v_rule.interval_km, v_rule.interval_months, v_rule.priority,
        v_rule.sort_order, v_rule.frequency_kind, v_rule.frequency_label, 'platform', v_rule.task_code,
        v_rule.interval_km_max, v_rule.icon_key, v_rule.due_kind, v_rule.applicable_vehicle_classes,
        v_rule.component_id, v_family, v_rule.engine_family_id, v_rule.is_mandatory, 'active', v_rule.confidence,
        v_rule.source_type, v_rule.evidence_url, v_rule.verified_by, v_rule.verified_at, v_rule.created_by,
        v_rule.updated_by, v_rule.year_from, v_rule.year_to, v_rule.severe_interval_km, v_rule.severe_interval_km_max,
        v_rule.severe_interval_months, v_rule.manual_id, v_rule.evidence_page, v_rule.market,
        v_rule.severe_same_as_normal, v_rule.first_interval_km, v_rule.first_interval_months, v_rule.draft_note,
        v_rule.applies_to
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
$function$;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261129010912', 'mm_manuals_step6_rules_and_notes') ON CONFLICT (version) DO NOTHING;
