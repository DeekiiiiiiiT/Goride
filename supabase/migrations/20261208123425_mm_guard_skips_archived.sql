-- Plan G1 (8 Dec 2026): an archived rule is not live. Two writers archive a rule without changing its status
-- (the final check's undo for share copies, and step 6 "Moved: the book prints this for cars of another family"),
-- leaving status 'active' + archived_at set. The overlap guard still counted those, so every other edition's
-- copy of the same schedule (HiAce Van 2016 vs HiAce 2022) was turned to needs_checking and never went live.
-- Fix: the guard (before + after) only compares with rules that are not archived; undo retires its copies.

CREATE OR REPLACE FUNCTION public.trg_mtt_overlap_guard_before()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_other record;
  v_lock_key bigint;
  v_target text;
  v_years int4range;
BEGIN
  IF NEW.component_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.status NOT IN ('active', 'needs_checking') THEN
    RETURN NEW;
  END IF;

  v_target := public.mm_rule_target_key(
    NEW.template_scope,
    NEW.vehicle_catalog_id,
    NEW.platform_id,
    NEW.engine_family_id
  );

  v_lock_key := hashtext(NEW.component_id::text || NEW.template_scope || v_target);
  PERFORM pg_advisory_xact_lock(v_lock_key);

  v_years := int4range(
    coalesce(NEW.year_from, 0),
    coalesce(NEW.year_to, 9999),
    '[]'
  );

  SELECT t.id
  INTO v_other
  FROM public.maintenance_task_templates t
  WHERE t.id IS DISTINCT FROM NEW.id
    AND t.component_id = NEW.component_id
    AND t.template_scope = NEW.template_scope
    AND t.status = 'active'
    AND t.archived_at IS NULL
    AND public.mm_rule_target_key(
      t.template_scope, t.vehicle_catalog_id, t.platform_id, t.engine_family_id
    ) = v_target
    -- MER-06: a Jamaica manual and a Japan manual for the same family are both legitimate.
    -- The market rank decides which one a car gets, so that pair is not "needs checking".
    AND NOT (
      t.market IS NOT NULL
      AND NEW.market IS NOT NULL
      AND t.market <> NEW.market
    )
    AND int4range(coalesce(t.year_from, 0), coalesce(t.year_to, 9999), '[]') && v_years
    AND public.mm_classes_overlap(t.applicable_vehicle_classes, NEW.applicable_vehicle_classes)
    AND public.maintenance_rules_share_a_car(t.task_name, t.manual_id, NEW.task_name, NEW.manual_id, COALESCE(NEW.platform_id, t.platform_id))
  LIMIT 1;

  IF FOUND AND NEW.status = 'active' THEN
    NEW.status := 'needs_checking';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_mtt_overlap_guard_after()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_other uuid;
  v_target text;
  v_years int4range;
BEGIN
  IF NEW.component_id IS NULL OR NEW.status <> 'needs_checking' THEN
    RETURN NEW;
  END IF;

  v_target := public.mm_rule_target_key(
    NEW.template_scope,
    NEW.vehicle_catalog_id,
    NEW.platform_id,
    NEW.engine_family_id
  );

  v_years := int4range(
    coalesce(NEW.year_from, 0),
    coalesce(NEW.year_to, 9999),
    '[]'
  );

  SELECT t.id
  INTO v_other
  FROM public.maintenance_task_templates t
  WHERE t.id IS DISTINCT FROM NEW.id
    AND t.component_id = NEW.component_id
    AND t.template_scope = NEW.template_scope
    AND t.status = 'active'
    AND t.archived_at IS NULL
    AND public.mm_rule_target_key(
      t.template_scope, t.vehicle_catalog_id, t.platform_id, t.engine_family_id
    ) = v_target
    AND int4range(coalesce(t.year_from, 0), coalesce(t.year_to, 9999), '[]') && v_years
    AND public.mm_classes_overlap(t.applicable_vehicle_classes, NEW.applicable_vehicle_classes)
    AND public.maintenance_rules_share_a_car(t.task_name, t.manual_id, NEW.task_name, NEW.manual_id, COALESCE(NEW.platform_id, t.platform_id))
  LIMIT 1;

  IF FOUND
    AND NOT EXISTS (
      SELECT 1
      FROM public.maintenance_rule_conflict c
      WHERE c.status = 'open'
        AND c.component_id = NEW.component_id
        AND (
          (c.rule_id_a = v_other AND c.rule_id_b = NEW.id)
          OR (c.rule_id_a = NEW.id AND c.rule_id_b = v_other)
        )
    )
  THEN
    INSERT INTO public.maintenance_rule_conflict (
      component_id, rule_id_a, rule_id_b, status, detail
    )
    VALUES (
      NEW.component_id,
      v_other,
      NEW.id,
      'open',
      jsonb_build_object(
        'scope', NEW.template_scope,
        'target', v_target,
        'demoted_status', 'needs_checking'
      )
    );
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mm_final_rule_undo(p_run_id uuid)
RETURNS TABLE(approvals_undone integer, reopened integer, fixes_restored integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  l record;
  v_code text;
  v_a integer := 0;
  v_r integer := 0;
  v_f integer := 0;
  v_books uuid[] := ARRAY[]::uuid[];
  v_b uuid;
BEGIN
  FOR l IN
    SELECT x.* FROM public.mm_final_log x
    WHERE x.run_id = p_run_id AND x.mode = 'on' AND x.rule LIKE 'rule%'
    ORDER BY x.id DESC
  LOOP
    v_books := v_books || l.manual_id;
    IF l.action = 'approve' THEN
      SELECT t.task_code INTO v_code FROM public.maintenance_task_templates t WHERE t.id = l.spec_id;
      UPDATE public.maintenance_task_templates t
      SET status = 'draft', confidence = COALESCE(l.before ->> 'confidence', 'likely'), verified_by = NULL,
          verified_at = NULL, archived_at = NULL, updated_at = now()
      WHERE t.id = l.spec_id AND t.status = 'active';
      IF FOUND THEN
        v_a := v_a + 1;
      END IF;
      UPDATE public.maintenance_task_templates c
      SET status = 'retired', archived_at = now(), updated_at = now(),
          draft_note = NULLIF(btrim(concat_ws(' ', c.draft_note, 'Undone with the final check''s run.')), '')
      WHERE c.manual_id = l.manual_id AND c.id <> l.spec_id AND c.status = 'active' AND c.archived_at IS NULL
        AND c.task_code IS NOT DISTINCT FROM v_code
        AND c.created_at BETWEEN l.created_at - interval '10 minutes' AND l.created_at + interval '1 minute';
      PERFORM public.recompute_component_schedules_for_rule(l.spec_id);
    ELSIF l.action = 'close' THEN
      UPDATE public.maintenance_task_templates t
      SET archived_at = NULL, draft_note = l.before ->> 'draft_note', final_tries = 0, updated_at = now()
      WHERE t.id = l.spec_id AND t.archived_at IS NOT NULL;
      IF FOUND THEN
        v_r := v_r + 1;
      END IF;
    ELSIF l.action = 'fix' AND jsonb_typeof(l.before) = 'object' THEN
      UPDATE public.maintenance_task_templates t SET
        interval_km = CASE WHEN l.before ? 'interval_km' THEN (l.before ->> 'interval_km')::integer ELSE t.interval_km END,
        interval_months = CASE WHEN l.before ? 'interval_months' THEN (l.before ->> 'interval_months')::integer ELSE t.interval_months END,
        severe_interval_km = CASE WHEN l.before ? 'severe_interval_km' THEN (l.before ->> 'severe_interval_km')::integer ELSE t.severe_interval_km END,
        severe_interval_months = CASE WHEN l.before ? 'severe_interval_months' THEN (l.before ->> 'severe_interval_months')::integer ELSE t.severe_interval_months END,
        first_interval_km = CASE WHEN l.before ? 'first_interval_km' THEN (l.before ->> 'first_interval_km')::integer ELSE t.first_interval_km END,
        first_interval_months = CASE WHEN l.before ? 'first_interval_months' THEN (l.before ->> 'first_interval_months')::integer ELSE t.first_interval_months END,
        component_id = CASE WHEN l.before ? 'component_id' THEN (l.before ->> 'component_id')::uuid ELSE t.component_id END,
        draft_note = CASE WHEN l.before ? 'draft_note' THEN l.before ->> 'draft_note' ELSE t.draft_note END,
        updated_at = now()
      WHERE t.id = l.spec_id;
      v_f := v_f + 1;
    END IF;
  END LOOP;

  FOREACH v_b IN ARRAY (SELECT array_agg(DISTINCT b) FROM unnest(v_books) b) LOOP
    PERFORM private.mm_book_status_refresh(v_b);
  END LOOP;

  approvals_undone := v_a;
  reopened := v_r;
  fixes_restored := v_f;
  RETURN NEXT;
END;
$function$;
