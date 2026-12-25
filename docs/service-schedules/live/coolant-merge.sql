-- One-off data fix, asked for by the owner on 25 Dec 2026: "Radiator Coolant Flush" and "Coolant" are the same work,
-- so a Toyota Roomy was told to do both. Coolant stays. Not a migration: it changes catalogue rows only, no tables or functions.
-- Safe to run again (does nothing once the flush is retired).
-- To undo: select maintenance_job_merge_undo(<merge id>); then make the "Coolant (as needed)" rule active again.
BEGIN;
DO $fix$
DECLARE
  f public.maintenance_service_categories%ROWTYPE;
  k public.maintenance_service_categories%ROWTYPE;
  v_top uuid;
  r record;
  v_out jsonb;
BEGIN
  SELECT * INTO f FROM public.maintenance_service_categories WHERE code = 'coolant_flush' AND kind = 'component';
  SELECT * INTO k FROM public.maintenance_service_categories WHERE code = 'coolant_part' AND kind = 'component';
  IF f.id IS NULL OR k.id IS NULL OR f.status <> 'active' OR k.status <> 'active' THEN
    RAISE NOTICE 'nothing to merge'; RETURN;
  END IF;

  -- 1. Every car's reminder (100,000 km or 60 months) moves to Coolant, in place of Coolant's "as needed" rule.
  UPDATE public.maintenance_task_templates SET status = 'retired', archived_at = now(), updated_at = now()
  WHERE component_id = k.id AND template_scope = 'global' AND frequency_kind = 'manual_only' AND archived_at IS NULL;
  UPDATE public.maintenance_task_templates SET component_id = k.id, task_name = 'Coolant', updated_at = now()
  WHERE component_id = f.id AND template_scope = 'global' AND status = 'active' AND archived_at IS NULL;
  IF NOT EXISTS (SELECT 1 FROM public.maintenance_task_templates
                 WHERE component_id = k.id AND template_scope = 'global' AND status = 'active' AND frequency_kind = 'recurring') THEN
    RAISE EXCEPTION 'the every-car coolant reminder was not kept';
  END IF;

  -- 2. Coolant takes over what the flush did: pickable as a job, a change of coolant, engines only (no pure EVs).
  UPDATE public.maintenance_service_categories
  SET default_action = f.default_action, quick_job_eligible = f.quick_job_eligible, fits_powertrains = f.fits_powertrains,
      description = 'Draining the old coolant (antifreeze) from the radiator and engine and refilling with fresh coolant, so the engine doesn''t overheat. If a part that holds this fluid is replaced in the same visit (for example a water pump), log the fluid on that part''s job instead; don''t log both.',
      updated_at = now()
  WHERE id = k.id;

  -- 3. A top-up is not a change: those words open the top-up job.
  SELECT id INTO v_top FROM public.maintenance_service_categories WHERE code = 'fluids' AND status = 'active';
  IF v_top IS NOT NULL THEN
    UPDATE public.part_term_synonym SET maintenance_component_id = v_top, canonical = 'Fluids (Washer / Coolant)'
    WHERE term IN ('coolant top up', 'antifreeze top up') AND maintenance_component_id = k.id;
  END IF;
  UPDATE public.maintenance_inspection_items SET label = 'Coolant' WHERE component_id = f.id AND label = f.name;

  -- 4. The Jobs screen's own merge (it keeps a record and can be undone). It only pairs two parts, so the flush counts as one here.
  UPDATE public.maintenance_service_categories SET is_part = true WHERE id = f.id;
  v_out := public.maintenance_job_merge(f.id, k.id);
  UPDATE public.maintenance_service_categories SET is_part = f.is_part WHERE id = f.id;
  UPDATE public.part_term_synonym SET canonical = k.name WHERE maintenance_component_id = k.id;

  -- 5. Cars that tracked both keep the Coolant row; the leftover goes unless it holds a service.
  DELETE FROM public.vehicle_component_schedule s
  WHERE s.category_id = f.id AND s.last_performed_km IS NULL AND s.last_performed_date IS NULL
    AND EXISTS (SELECT 1 FROM public.vehicle_component_schedule o WHERE o.category_id = k.id AND o.vehicle_id = s.vehicle_id
      AND o.organization_id = s.organization_id AND o.position IS NOT DISTINCT FROM s.position);
  IF EXISTS (SELECT 1 FROM public.vehicle_component_schedule WHERE category_id = f.id) THEN
    RAISE EXCEPTION 'a car is still on the flush';
  END IF;
  FOR r IN SELECT * FROM public.vehicle_component_schedule WHERE category_id = k.id LOOP
    PERFORM public.mm_recompute_schedule_row(r.organization_id, r.vehicle_id, k.id, r.position, r.id);
  END LOOP;
  RAISE NOTICE 'merged %', v_out;
END
$fix$;
COMMIT;
