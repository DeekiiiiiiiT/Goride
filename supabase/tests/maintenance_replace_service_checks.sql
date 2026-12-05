-- Edit a finished service: fleet_replace_work_order / fleet_undo_replace_work_order on made-up data.
-- Needs migration 20261205085942_maintenance_replace_service_atomic.sql. Everything is rolled back.

BEGIN;

DO $$
DECLARE
  v_org text := 'replace-service-db-test';
  v_veh text := 'rs-veh-never-real';
  v_actor uuid := 'a0000000-0000-4000-8000-0000000000a1';
  v_old uuid := 'a1111111-1111-4111-8111-1111111111a1';
  v_old_line uuid := 'a2222222-2222-4222-8222-2222222222a2';
  v_found uuid := 'a3333333-3333-4333-8333-3333333333a3';
  v_cat uuid;
  v_before jsonb;
  v_after jsonb;
  v_res jsonb;
  v_new uuid;
  v_voided_at timestamptz;
  v_caught text;
  v_good_lines jsonb;
  v_bad_lines jsonb;
  v_wo jsonb;
BEGIN
  SELECT id INTO v_cat FROM public.maintenance_service_categories LIMIT 1;
  IF v_cat IS NULL THEN RAISE EXCEPTION 'no maintenance_service_categories row for fixture'; END IF;

  INSERT INTO public.maintenance_work_orders (
    id, organization_id, vehicle_id, status, closed_at, odometer, discount_amount, total_cost
  ) VALUES (v_old, v_org, v_veh, 'in_progress', NULL, 50000, 0, 1000);
  INSERT INTO public.maintenance_work_order_lines (id, work_order_id, component_id, action, line_total)
  VALUES (v_old_line, v_old, v_cat, 'replace', 1000);
  INSERT INTO public.maintenance_work_order_lines (id, work_order_id, component_id, action, line_total, recommended)
  VALUES (v_found, v_old, v_cat, 'inspect', 0, true);
  UPDATE public.maintenance_work_orders SET status = 'completed', closed_at = now() WHERE id = v_old;

  SELECT to_jsonb(w) - ARRAY['updated_at', 'version'] INTO v_before
  FROM public.maintenance_work_orders w WHERE w.id = v_old;

  v_good_lines := jsonb_build_array(jsonb_build_object(
    'component_id', v_cat, 'action', 'replace', 'line_total', 1200, 'items_amount', 0));
  v_bad_lines := jsonb_build_array(jsonb_build_object(
    'component_id', v_cat, 'action', 'replace', 'declined', true,
    'items', jsonb_build_array(jsonb_build_object('item_name', 'x'))));
  v_wo := jsonb_build_object(
    'vehicle_id', v_veh, 'idempotency_key', 'rs-key-1', 'odometer', 50100, 'discount_amount', 0);

  -- 1. A failing save leaves the old service exactly as it was.
  v_caught := NULL;
  BEGIN
    PERFORM public.fleet_replace_work_order(
      v_org, v_actor, v_old, 'Edited [replace:rs-key-1]', 'in_progress', v_wo, v_bad_lines);
  EXCEPTION WHEN OTHERS THEN
    v_caught := SQLERRM;
  END;
  IF v_caught IS NULL OR position('line_items_on_declined' IN v_caught) = 0 THEN
    RAISE EXCEPTION 'bad save should fail with line_items_on_declined, got %', v_caught;
  END IF;
  SELECT to_jsonb(w) - ARRAY['updated_at', 'version'] INTO v_after
  FROM public.maintenance_work_orders w WHERE w.id = v_old;
  IF v_after IS DISTINCT FROM v_before THEN
    RAISE EXCEPTION 'old service changed after a failed save: % -> %', v_before, v_after;
  END IF;
  IF EXISTS (SELECT 1 FROM public.maintenance_work_orders WHERE organization_id = v_org AND idempotency_key = 'rs-key-1') THEN
    RAISE EXCEPTION 'failed save left a copy behind';
  END IF;
  IF (SELECT closed_at FROM public.maintenance_work_order_lines WHERE id = v_found) IS NOT NULL THEN
    RAISE EXCEPTION 'failed save closed the found job';
  END IF;

  -- 2. Success: old voided, copy saved in progress, found job closed by the void.
  v_res := public.fleet_replace_work_order(
    v_org, v_actor, v_old, 'Edited [replace:rs-key-1]', 'in_progress', v_wo, v_good_lines);
  v_new := (v_res -> 'work_order' ->> 'id')::uuid;
  v_voided_at := (v_res ->> 'voided_at')::timestamptz;
  IF (SELECT voided_at FROM public.maintenance_work_orders WHERE id = v_old) IS DISTINCT FROM v_voided_at THEN
    RAISE EXCEPTION 'old service not voided at the returned time';
  END IF;
  IF (SELECT status FROM public.maintenance_work_orders WHERE id = v_new) IS DISTINCT FROM 'in_progress' THEN
    RAISE EXCEPTION 'copy not saved in progress';
  END IF;
  IF (SELECT closed_reason FROM public.maintenance_work_order_lines WHERE id = v_found) IS DISTINCT FROM 'service_deleted' THEN
    RAISE EXCEPTION 'void should close the old found job';
  END IF;

  -- 3. A second replace of the same old service is refused (already voided).
  v_caught := NULL;
  BEGIN
    PERFORM public.fleet_replace_work_order(
      v_org, v_actor, v_old, 'Edited [replace:rs-key-2]', 'in_progress',
      v_wo || jsonb_build_object('idempotency_key', 'rs-key-2'), v_good_lines);
  EXCEPTION WHEN OTHERS THEN
    v_caught := SQLERRM;
  END;
  IF v_caught IS NULL OR position('already_voided' IN v_caught) = 0 THEN
    RAISE EXCEPTION 'second replace should be already_voided, got %', v_caught;
  END IF;

  -- 4. Undo refuses a different void time.
  v_caught := NULL;
  BEGIN
    PERFORM public.fleet_undo_replace_work_order(v_org, v_old, v_voided_at - interval '1 second', v_new);
  EXCEPTION WHEN OTHERS THEN
    v_caught := SQLERRM;
  END;
  IF v_caught IS NULL OR position('replace_not_undoable' IN v_caught) = 0 THEN
    RAISE EXCEPTION 'undo with the wrong void time should be refused, got %', v_caught;
  END IF;

  -- 5. Undo puts the old service back exactly and removes the copy; the same key can then be saved again.
  v_res := public.fleet_undo_replace_work_order(v_org, v_old, v_voided_at, v_new);
  IF (v_res ->> 'reopened_found_jobs')::int IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'undo should reopen 1 found job, got %', v_res;
  END IF;
  SELECT to_jsonb(w) - ARRAY['updated_at', 'version'] INTO v_after
  FROM public.maintenance_work_orders w WHERE w.id = v_old;
  IF v_after IS DISTINCT FROM v_before THEN
    RAISE EXCEPTION 'old service not restored: % -> %', v_before, v_after;
  END IF;
  IF EXISTS (SELECT 1 FROM public.maintenance_work_orders WHERE id = v_new) THEN
    RAISE EXCEPTION 'undo left the copy behind';
  END IF;
  IF (SELECT closed_at FROM public.maintenance_work_order_lines WHERE id = v_found) IS NOT NULL
     OR (SELECT declined FROM public.maintenance_work_order_lines WHERE id = v_found) THEN
    RAISE EXCEPTION 'undo should reopen the found job';
  END IF;

  -- 6. Still locked afterwards: a plain un-void of a finished service is refused.
  v_res := public.fleet_replace_work_order(
    v_org, v_actor, v_old, 'Edited [replace:rs-key-1]', 'in_progress', v_wo, v_good_lines);
  v_new := (v_res -> 'work_order' ->> 'id')::uuid;
  v_caught := NULL;
  BEGIN
    UPDATE public.maintenance_work_orders SET voided_at = NULL WHERE id = v_old;
  EXCEPTION WHEN OTHERS THEN
    v_caught := SQLERRM;
  END;
  IF v_caught IS NULL THEN
    RAISE EXCEPTION 'plain un-void must stay refused';
  END IF;

  -- 7. Undo refuses once the copy is finished.
  UPDATE public.maintenance_work_orders SET status = 'completed', closed_at = now() WHERE id = v_new;
  v_caught := NULL;
  BEGIN
    PERFORM public.fleet_undo_replace_work_order(v_org, v_old, (v_res ->> 'voided_at')::timestamptz, v_new);
  EXCEPTION WHEN OTHERS THEN
    v_caught := SQLERRM;
  END;
  IF v_caught IS NULL OR position('replacement_completed' IN v_caught) = 0 THEN
    RAISE EXCEPTION 'undo of a finished copy should be refused, got %', v_caught;
  END IF;

  -- 8. Server only.
  IF has_function_privilege('authenticated',
       'public.fleet_replace_work_order(text, uuid, uuid, text, text, jsonb, jsonb)', 'EXECUTE')
     OR has_function_privilege('anon',
       'public.fleet_undo_replace_work_order(text, uuid, timestamptz, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'replace functions must not be callable by app users';
  END IF;

  RAISE NOTICE 'maintenance_replace_service_checks: all passed';
END;
$$;

ROLLBACK;
