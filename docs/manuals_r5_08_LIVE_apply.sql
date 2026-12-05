-- Manuals R5-08 (4 Dec 2026): a value Roam approved by rule loses its run link when it reaches one more car.
--
-- maintenance_manual_car_match_extend writes the new car through maintenance_manual_spec_approve, which sets
-- approved_by_rule / approval_reason / approval_run_id from its own (empty) rule arguments. The row was put back to
-- what the owner approved, but those three columns were not, so "Undo Roam's approvals from this run" could no longer
-- find the value. Now they are put back too. Checked on live 4 Dec: no row had lost its link yet, so no repair pass.

CREATE OR REPLACE FUNCTION public.maintenance_manual_car_match_extend(
  p_spec_id uuid,
  p_car_id uuid
)
RETURNS TABLE (written_version_id uuid, target_table text, old_value text, new_value text, changed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  r public.maintenance_manual_spec_row%ROWTYPE;
  m public.maintenance_manual%ROWTYPE;
  v_reason text;
  v_newer text;
BEGIN
  SELECT * INTO r FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'spec row % not found', p_spec_id;
  END IF;

  SELECT * INTO m FROM public.maintenance_manual mm WHERE mm.id = r.manual_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'manual % not found', r.manual_id;
  END IF;

  IF r.status <> 'active' THEN
    RAISE EXCEPTION 'only an approved value can reach one more car: this value is %', r.status
      USING HINT = 'A waiting value is placed by the book check screen; this path only extends an approval.';
  END IF;

  -- Already on the car: nothing to do (a retry of a write the worker never saw the answer to lands here).
  IF p_car_id = ANY (r.version_ids) THEN
    RETURN;
  END IF;

  v_reason := public.mm_manual_covers_car(m.id, p_car_id);
  IF v_reason IS NOT NULL THEN
    RAISE EXCEPTION 'this book does not cover that car: %', v_reason
      USING HINT = 'A value can only be written to a car the book is for (its model, its dates, its engine, its market).';
  END IF;

  v_newer := public.mm_newer_edition_value(r.id, p_car_id);
  IF v_newer IS NOT NULL THEN
    RAISE EXCEPTION 'a newer edition already gives this figure for that car: %', v_newer
      USING HINT = 'The newest edition that covers a car wins; this older book stays as evidence.';
  END IF;

  -- The one writer does the writing, so the car gets exactly what approving the value would give it: the same
  -- covers-car check, the same newer-edition rule, the same history. It also writes the row's own state, which is put
  -- back to what the owner approved below. Nothing can be left half-done: this whole function is one transaction.
  -- The actor is the person who approved the reading (a real user, as the row's own column requires); mm.audit_by
  -- makes the history line the worker's, so History never says the approver wrote the car.
  UPDATE public.maintenance_manual_spec_row SET status = 'draft' WHERE id = p_spec_id;

  PERFORM set_config('mm.audit_by', 'car-match: ' || COALESCE(m.title, 'a manual'), true);
  RETURN QUERY
    SELECT w.written_version_id, w.target_table, w.old_value, w.new_value, w.changed
    FROM public.maintenance_manual_spec_approve(p_spec_id, ARRAY[p_car_id], r.verified_by) AS w;
  PERFORM set_config('mm.audit_by', '', true);

  UPDATE public.maintenance_manual_spec_row
  SET status = 'active',
      confidence = r.confidence,
      verified_by = r.verified_by,
      verified_at = r.verified_at,
      version_ids = r.version_ids || ARRAY[p_car_id],
      -- R5-08: the approve call above cleared the rule link (no rule reason was passed). Put back the row's own link,
      -- so "Undo Roam's approvals from this run" still finds a value that later reached one more car, and undoes that
      -- car too (undo walks every history line of the value).
      approved_by_rule = r.approved_by_rule,
      approval_reason = r.approval_reason,
      approval_run_id = r.approval_run_id,
      updated_at = now()
  WHERE id = p_spec_id;
END;
$function$;

COMMENT ON FUNCTION public.maintenance_manual_car_match_extend(uuid, uuid) IS
  'Extends an already-approved manual value to one more car in one transaction: writes the value as approving does, adds the car to version_ids, keeps status / verified_by / verified_at / confidence and the rule link (R5-08), and records the worker in History.';

REVOKE ALL ON FUNCTION public.maintenance_manual_car_match_extend(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_car_match_extend(uuid, uuid) TO service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261204152238', 'mm_r5_08_extend_keeps_rule_link') ON CONFLICT (version) DO NOTHING;
