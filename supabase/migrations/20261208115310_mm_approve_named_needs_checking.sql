-- Plan G1 (8 Dec 2026): a rule named by id is approved whether it is "draft" or "needs_checking". Before, only drafts
-- were taken, so the final checker's approval of a needs_checking rule did nothing ("The rule did not go live") and the
-- rule was closed as unclear after two tries. Approving the whole book (no ids) still takes drafts only.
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
    AND t.archived_at IS NULL
    AND (
      (p_rule_ids IS NOT NULL AND t.id = ANY (p_rule_ids) AND t.status IN ('draft', 'needs_checking'))
      OR (p_rule_ids IS NULL AND t.status = 'draft' AND t.confidence <> 'uncertain')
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
