-- Manuals: an approved value goes onto one more car in ONE step (code review, 29 Nov 2026, BU-ENG-16).
--
-- The car-match worker used to extend an approved value by hand: set the row to 'draft', call
-- maintenance_manual_spec_approve(p_spec_id, [carId], actor), then put the old cars back. The approve function sets
-- version_ids = [carId], verified_by = p_actor and verified_at = now(), so a crash or an error in between left the row
-- listing only the new car, or stuck as 'draft' — which the next retickDrafts then treats as a waiting value. And the
-- history line named the original approver, though a machine wrote it.
--
-- Now the database does the whole extension in its own transaction:
--
--   public.maintenance_manual_car_match_extend(p_spec_id, p_car_id)
--     - only an already-approved value ('active') can be extended;
--     - the same covers-car check and the same newer-edition rule as approving (the very same function does the
--       writing, so the car gets exactly what approving it would give);
--     - the car is added to version_ids, and the row keeps status 'active', the original verified_by / verified_at
--       and confidence;
--     - the history line says the worker did it: actor = the system uuid, and after.by = 'car-match: <book title>'
--       (mm_spec_history now carries that note when the caller sets mm.audit_by). Never the original approver, never
--       null.
--
-- Where a failed write is visible: the worker keeps the car in maintenance_manual_car_match with attempts + 1 and
-- last_error, and after 5 tries it stops there — the manuals library (GET /maintenance-manuals/library,
-- `stalled_cars`) lists it for the owner.

-- 1. The history line can name who acted, when the actor alone is not the whole story.
CREATE OR REPLACE FUNCTION public.mm_spec_history(
  p_actor uuid,
  p_table text,
  p_row_id text,
  p_before jsonb,
  p_after jsonb
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  VALUES (
    -- "car-match: <book>" set by the car-match worker: the line is the worker's (the system uuid), not the person
    -- whose approval the value came from. A person approving has no mm.audit_by and keeps their own id.
    CASE
      WHEN COALESCE(current_setting('mm.audit_by', true), '') <> '' THEN '00000000-0000-0000-0000-000000000000'::uuid
      ELSE p_actor
    END,
    'spec_approve',
    p_table,
    p_row_id,
    p_before,
    p_after || CASE
      WHEN COALESCE(current_setting('mm.audit_by', true), '') <> ''
        THEN jsonb_build_object('by', current_setting('mm.audit_by', true))
      ELSE '{}'::jsonb
    END
  );
$$;

COMMENT ON FUNCTION public.mm_spec_history(uuid, text, text, jsonb, jsonb) IS
  'Appends one catalogue history line for an approved spec value (DOC-12). Append-only table. when mm.audit_by is set, after.by names the machine actor (the car-match worker).';

-- 2. One approved value onto one more car, in one transaction.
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
      updated_at = now()
  WHERE id = p_spec_id;
END;
$function$;

COMMENT ON FUNCTION public.maintenance_manual_car_match_extend(uuid, uuid) IS
  'Extends an already-approved manual value to one more car in one transaction: writes the value as approving does, adds the car to version_ids, keeps status / verified_by / verified_at / confidence, and records the worker in History.';

REVOKE ALL ON FUNCTION public.maintenance_manual_car_match_extend(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_car_match_extend(uuid, uuid) TO service_role;

-- Logbook line (paste only, never in the committed migration file).
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261129190252', 'mm_car_match_extend') ON CONFLICT (version) DO NOTHING;
