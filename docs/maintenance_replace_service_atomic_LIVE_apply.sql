-- PASTE INTO THE SUPABASE SQL EDITOR (GoRide project) AND PRESS RUN.
-- Edit a finished service in Roam Fleet without ever losing the old one (migration 20261205085942).
-- Safe to run twice.

-- Edit a finished service (Roam Fleet) without ever losing the old one.
--
-- Editing a finished service saves a corrected copy and voids the old one. Before this, the server voided the old
-- service first and saved the copy in a second step; if the save failed, the old service stayed voided and dropped
-- out of the car's history.
--
-- 1. fleet_replace_work_order: voids the old service AND saves the corrected copy (as in_progress) in one
--    transaction. If the save fails, the void rolls back with it: the old service is exactly as it was.
--    The server posts the old service's ledger / odometer / due-date changes only after the copy is finished.
-- 2. fleet_undo_replace_work_order: if finishing the copy then fails before anything was recorded for it, puts the
--    old service back (un-voids it, reopens the found jobs the void closed) and removes the unfinished copy, in one
--    transaction. Only the void made by the same request (same voided_at) can be undone.

CREATE OR REPLACE FUNCTION public.fleet_replace_work_order(
  p_organization_id text,
  p_actor_id uuid,
  p_old_work_order_id uuid,
  p_void_reason text,
  p_status text,
  p_work_order jsonb,
  p_lines jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_old public.maintenance_work_orders%ROWTYPE;
  v_now timestamptz := now();
  v_saved jsonb;
BEGIN
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'actor_required' USING HINT = 'Saving user is required.';
  END IF;
  IF nullif(btrim(coalesce(p_void_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'reason_required' USING HINT = 'A void reason is required.';
  END IF;

  SELECT * INTO v_old
  FROM public.maintenance_work_orders
  WHERE id = p_old_work_order_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'work_order_not_found' USING HINT = 'Work order not found.';
  END IF;
  IF v_old.organization_id IS DISTINCT FROM p_organization_id THEN
    RAISE EXCEPTION 'work_order_org_mismatch' USING HINT = 'Work order is not in this fleet.';
  END IF;
  IF v_old.status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'not_completed' USING HINT = 'Only finished services are edited this way.';
  END IF;
  IF v_old.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'already_voided' USING HINT = 'This service was already removed.';
  END IF;
  IF (p_work_order ->> 'vehicle_id') IS DISTINCT FROM v_old.vehicle_id THEN
    RAISE EXCEPTION 'wrong_car' USING HINT = 'That service belongs to a different car.';
  END IF;

  -- Void first so the copy may close the same found jobs the old service closed (found-job link guard).
  UPDATE public.maintenance_work_orders
  SET voided_at = v_now,
      void_reason = p_void_reason
  WHERE id = p_old_work_order_id;

  -- Any error in here rolls back the void above as well.
  v_saved := public.fleet_save_work_order(
    p_organization_id,
    p_actor_id,
    p_status,
    p_work_order,
    NULL,
    NULL,
    p_lines
  );

  RETURN v_saved || jsonb_build_object(
    'voided_work_order_id', p_old_work_order_id,
    'voided_at', v_now
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.fleet_replace_work_order(text, uuid, uuid, text, text, jsonb, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_replace_work_order(text, uuid, uuid, text, text, jsonb, jsonb)
  TO service_role;

CREATE OR REPLACE FUNCTION public.fleet_undo_replace_work_order(
  p_organization_id text,
  p_old_work_order_id uuid,
  p_voided_at timestamptz,
  p_new_work_order_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_old public.maintenance_work_orders%ROWTYPE;
  v_new public.maintenance_work_orders%ROWTYPE;
  v_reopened integer := 0;
BEGIN
  SELECT * INTO v_old
  FROM public.maintenance_work_orders
  WHERE id = p_old_work_order_id
  FOR UPDATE;
  IF NOT FOUND OR v_old.organization_id IS DISTINCT FROM p_organization_id THEN
    RAISE EXCEPTION 'work_order_not_found' USING HINT = 'Work order not found.';
  END IF;
  -- Only the void made by fleet_replace_work_order in the same edit (its exact time) is undone.
  IF v_old.voided_at IS NULL OR p_voided_at IS NULL OR v_old.voided_at IS DISTINCT FROM p_voided_at THEN
    RAISE EXCEPTION 'replace_not_undoable' USING HINT = 'The old service was not voided by this edit.';
  END IF;

  SELECT * INTO v_new
  FROM public.maintenance_work_orders
  WHERE id = p_new_work_order_id
  FOR UPDATE;
  IF FOUND THEN
    IF v_new.organization_id IS DISTINCT FROM p_organization_id
       OR v_new.idempotency_key IS NULL
       OR position(('[replace:' || v_new.idempotency_key || ']') IN coalesce(v_old.void_reason, '')) = 0 THEN
      RAISE EXCEPTION 'replace_not_undoable' USING HINT = 'That copy does not belong to this edit.';
    END IF;
    IF v_new.status = 'completed' THEN
      RAISE EXCEPTION 'replacement_completed' USING HINT = 'The corrected service already finished.';
    END IF;
    IF v_new.completing_since IS NOT NULL THEN
      RAISE EXCEPTION 'completion_in_progress' USING HINT = 'The corrected service is still finishing.';
    END IF;
    -- Anything already recorded for the copy means it is part-finished: keep it so Save again finishes it.
    IF EXISTS (SELECT 1 FROM public.maintenance_records r WHERE r.work_order_id = v_new.id)
       OR EXISTS (SELECT 1 FROM public.maintenance_service_ledger s WHERE s.work_order_id = v_new.id)
       OR EXISTS (SELECT 1 FROM public.maintenance_parts_usage u WHERE u.work_order_id = v_new.id) THEN
      RAISE EXCEPTION 'replacement_partly_saved' USING HINT = 'The corrected service is part-saved.';
    END IF;
    -- Children first: their audit rows look up the company through the work order, so it must still exist.
    DELETE FROM public.maintenance_work_order_line_item WHERE work_order_id = v_new.id;
    DELETE FROM public.maintenance_work_order_lines WHERE work_order_id = v_new.id;
    DELETE FROM public.maintenance_work_orders WHERE id = v_new.id;
  END IF;

  -- Finished services are locked; this repair is the one allowed way back, for this transaction only.
  PERFORM set_config('fleet.legacy_repair', 'on', true);

  -- The void closed the old service's open found jobs (trg_close_found_on_service_void) at the void time.
  UPDATE public.maintenance_work_order_lines l
  SET closed_at = NULL,
      closed_reason = NULL,
      declined = false,
      updated_at = now()
  WHERE l.work_order_id = v_old.id
    AND l.recommended = true
    AND l.voided_at IS NULL
    AND l.closed_reason = 'service_deleted'
    AND l.closed_at = v_old.voided_at;
  GET DIAGNOSTICS v_reopened = ROW_COUNT;

  UPDATE public.maintenance_work_orders
  SET voided_at = NULL,
      void_reason = NULL,
      version = v_old.version + 1,
      updated_at = now()
  WHERE id = v_old.id;

  PERFORM set_config('fleet.legacy_repair', 'off', true);

  RETURN jsonb_build_object(
    'restored_work_order_id', v_old.id,
    'removed_work_order_id', CASE WHEN v_new.id IS NULL THEN NULL ELSE v_new.id END,
    'reopened_found_jobs', v_reopened
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.fleet_undo_replace_work_order(text, uuid, timestamptz, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_undo_replace_work_order(text, uuid, timestamptz, uuid)
  TO service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261205085942', 'maintenance_replace_service_atomic') ON CONFLICT (version) DO NOTHING;
