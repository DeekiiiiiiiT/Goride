-- Data quality: the counts, the gaps, parts to check, parts that are gone, and Confirm / Remove / Undo.
-- Runs in one transaction and rolls back.
BEGIN;
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION pg_temp.ok(p_good boolean, p_what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_good IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', p_what; END IF;
  RAISE NOTICE 'ok  %', p_what;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.car(p_make text, p_model text, p_code text, p_from int, p_to int) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.vehicle_catalog (make, model, chassis_code, engine_code, production_start_year, production_end_year, source, market, status)
  VALUES (p_make, p_model, p_code, 'zq' || left(gen_random_uuid()::text, 6), p_from, p_to, 'csv_import', 'JP', 'active') RETURNING id
$$;
CREATE OR REPLACE FUNCTION pg_temp.grp(p_code text, p_label text) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.part_interchange_group (code, label, fit_scope) VALUES (p_code, p_label, 'chassis') RETURNING id
$$;
CREATE OR REPLACE FUNCTION pg_temp.part(p_group uuid, p_name text, p_number text, p_decision text) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.part_master (category_id, name, oem_part_number, manufacturer, interchange_group_id, catalog_decision, evidence_url)
  VALUES ((SELECT id FROM public.part_category ORDER BY id LIMIT 1), p_name, p_number, 'Zzparts', p_group, p_decision, 'https://example.com/part') RETURNING id
$$;
-- A fit with the owner's own doubt, or (no reason given) with Roam's.
CREATE OR REPLACE FUNCTION pg_temp.fit(p_group uuid, p_car uuid, p_reason text, p_side text DEFAULT NULL) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.part_listing (interchange_group_id, vehicle_catalog_id, position, side, evidence_url, trust, trust_reason, trust_set_by)
  VALUES (p_group, p_car, 'front', p_side, 'https://nobody-trusts-this.example/page', CASE WHEN p_reason IS NULL THEN NULL ELSE 'needs_checking' END, p_reason, CASE WHEN p_reason IS NULL THEN 'auto' ELSE 'owner' END) RETURNING id
$$;
CREATE OR REPLACE FUNCTION pg_temp.refused(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE p_sql; RETURN NULL; EXCEPTION WHEN raise_exception THEN RETURN SQLERRM; END $$;
CREATE OR REPLACE FUNCTION pg_temp.has(p_group uuid, p_list jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT x FROM jsonb_array_elements(p_list) x WHERE x ->> 'groupId' = p_group::text
$$;

DO $$
DECLARE
  o0 jsonb; o jsonb; r jsonb; g record; n int; txt text; actor uuid := gen_random_uuid();
  a uuid; b uuid; c uuid; hidden uuid; pads uuid; lost uuid; no uuid; f1 uuid; f2 uuid; f3 uuid; l1 uuid; l2 uuid; was jsonb;
BEGIN
  o0 := public.vehicle_quality_overview();

  a := pg_temp.car('Zzmake', 'Swift', 'ZQ1', 2010, 2017);
  b := pg_temp.car('Zzmake', 'Swift', NULL, 2017, NULL);
  c := pg_temp.car('zzMAKE', 'Alto', 'ZQ3', 2009, 2014);
  hidden := pg_temp.car('Zzmake', 'Hidden', 'ZQ4', 2009, 2014);
  UPDATE public.vehicle_catalog SET status = 'retired' WHERE id = hidden;
  pads := pg_temp.grp('ZQ-PADS', 'Front brake pad set'); lost := pg_temp.grp('ZQ-LOST', 'Lost pads'); no := pg_temp.grp('ZQ-NO', 'Refused part');
  PERFORM pg_temp.part(pads, 'Front brake pad set', 'ZQ-1', 'confirmed'), pg_temp.part(pads, 'Pads, other brand', 'ZQ-2', 'pending'), pg_temp.part(no, 'Refused part', 'ZQ-9', 'rejected');
  f1 := pg_temp.fit(pads, a, 'just need to confirm'); f2 := pg_temp.fit(pads, b, NULL); f3 := pg_temp.fit(pads, a, 'Custom G only', 'left');
  PERFORM pg_temp.fit(pads, hidden, 'on a car that is gone'), pg_temp.fit(no, a, 'on a part that was refused');
  l1 := pg_temp.fit(lost, a, 'lost'); l2 := pg_temp.fit(lost, c, NULL);

  -- ---- the counts
  o := public.vehicle_quality_overview();
  PERFORM pg_temp.ok((o #>> '{fix,parts}')::int = (o0 #>> '{fix,parts}')::int + 1 AND (o #>> '{fix,partCars}')::int = (o0 #>> '{fix,partCars}')::int + 2, 'one part on two cars waits; a hidden car and a refused part do not count');
  PERFORM pg_temp.ok((o #>> '{fix,gone}')::int = (o0 #>> '{fix,gone}')::int + 1 AND (o #>> '{fix,goneFits}')::int = (o0 #>> '{fix,goneFits}')::int + 2, 'the lost part counts once, with both its fits');
  PERFORM pg_temp.ok((o #>> '{fix,twice}')::int = (public.vehicle_section_counts() ->> 'doubles')::int AND (o #>> '{gaps,manual,of}')::int = (public.vehicle_section_counts() ->> 'cars')::int, 'the same numbers as every other Vehicles screen');
  PERFORM pg_temp.ok((o #>> '{gaps,manual,missing}')::int = (o0 #>> '{gaps,manual,missing}')::int + 3 AND (o #>> '{gaps,frame,missing}')::int = (o0 #>> '{gaps,frame,missing}')::int + 1, 'the gaps grow by the new cars');
  PERFORM pg_temp.ok((SELECT bool_and((x.value ->> 'have') IS NOT NULL AND (x.value ->> 'of') IS NOT NULL AND (x.value ->> 'missing')::int >= 0) FROM jsonb_each(o -> 'gaps') x) AND (SELECT count(*) = 5 FROM jsonb_each(o -> 'gaps')), 'five gaps, each with all its numbers');

  -- ---- each gap's makers, and a maker's models, add up
  FOR g IN SELECT key, (value ->> 'missing')::int AS missing FROM jsonb_each(o -> 'gaps') LOOP
    r := public.vehicle_quality_gap(g.key);
    PERFORM pg_temp.ok((SELECT coalesce(sum((x ->> 'cars')::int), 0) FROM jsonb_array_elements(r) x) = g.missing, g.key || ': the makers add up to the number on the card');
  END LOOP;
  r := public.vehicle_quality_gap('manual', 'ZZMAKE');
  PERFORM pg_temp.ok(jsonb_array_length(r) = 2 AND r -> 0 ->> 'model' = 'Swift' AND (r -> 0 ->> 'cars')::int = 2 AND (r -> 0 ->> 'from')::int = 2010 AND (r -> 0 ->> 'to') IS NULL, 'a maker''s models, most cars first, however its name is written; still built leaves the end open');
  PERFORM pg_temp.ok(pg_temp.refused('SELECT public.vehicle_quality_gap(''everything'')') = 'Unknown list', 'an unknown list is refused');

  -- ---- parts to check
  r := pg_temp.has(pads, public.vehicle_quality_fits());
  PERFORM pg_temp.ok(jsonb_array_length(r -> 'fits') = 3 AND r ->> 'name' = 'Front brake pad set' AND jsonb_array_length(r -> 'numbers') = 2, 'one card for the part: its confirmed name, both numbers, three fits');
  PERFORM pg_temp.ok((SELECT bool_and((x ->> 'own')::boolean = (x ->> 'id' <> f2::text)) FROM jsonb_array_elements(r -> 'fits') x), 'the owner''s own doubt is told from Roam''s');
  PERFORM pg_temp.ok(pg_temp.has(lost, public.vehicle_quality_fits()) IS NULL AND pg_temp.has(no, public.vehicle_quality_fits()) IS NULL, 'a lost or refused part is not in this list');
  PERFORM pg_temp.ok(jsonb_array_length(public.vehicle_quality_fits()) = (public.vehicle_quality_overview() #>> '{fix,parts}')::int, 'the list is as long as its card says');

  -- ---- confirm
  PERFORM pg_temp.ok(pg_temp.refused('SELECT public.admin_check_fits(''{}'', NULL, NULL)') LIKE 'Pick%', 'nothing picked is refused');
  SELECT jsonb_object_agg(id, jsonb_build_array(trust, trust_reason, trust_set_by)) INTO was FROM public.part_listing WHERE id IN (f1, f2, f3);
  r := public.admin_check_fits(ARRAY[f1, f2, l1], NULL, actor);
  PERFORM pg_temp.ok((r ->> 'done')::int = 2 AND (SELECT trust = 'needs_checking' FROM public.part_listing WHERE id = l1), 'two confirmed; a fit of a lost part is left alone');
  PERFORM pg_temp.ok((SELECT trust = 'confirmed' AND trust_set_by = 'owner' AND trust_reason = 'just need to confirm' FROM public.part_listing WHERE id = f1), 'the owner''s own note stays');
  PERFORM pg_temp.ok((SELECT trust = 'confirmed' AND trust_reason IS NULL FROM public.part_listing WHERE id = f2), 'Roam''s doubt goes once it is checked');
  PERFORM pg_temp.ok((SELECT count(*) = 2 AND count(DISTINCT l.actor) = 1 FROM fleet.master_change_log l WHERE l.record_id IN (f1::text, f2::text) AND l.action = 'fit_confirmed'), 'each one is in the log with who did it');
  PERFORM pg_temp.ok((public.admin_check_fits(ARRAY[f1, f2], NULL, actor) ->> 'done')::int = 0, 'confirming again changes nothing');
  PERFORM public.trust_recompute_auto();
  PERFORM pg_temp.ok((SELECT bool_and(trust = 'confirmed') FROM public.part_listing WHERE id IN (f1, f2)), 'the nightly check does not take the owner''s answer back');

  -- ---- undo
  PERFORM pg_temp.ok((public.admin_undo_fit_check(ARRAY[f1, f2, f3], actor) ->> 'done')::int = 2, 'undo touches only what was confirmed');
  PERFORM pg_temp.ok((SELECT jsonb_object_agg(id, jsonb_build_array(trust, trust_reason, trust_set_by)) = was FROM public.part_listing WHERE id IN (f1, f2, f3)), 'undo puts back the answer, the reason and who gave it');
  PERFORM pg_temp.ok((public.admin_undo_fit_check(ARRAY[f1, f2], actor) ->> 'done')::int = 0, 'undo twice does nothing');
  DELETE FROM private.variant_parts_readiness_marks;
  PERFORM public.admin_check_fits(ARRAY[f3], '  Electric brake  ', actor);
  PERFORM pg_temp.ok(EXISTS (SELECT 1 FROM private.variant_parts_readiness_marks), 'confirming marks which cars are ready as out of date');
  PERFORM pg_temp.ok((SELECT trust_reason = 'Electric brake' FROM public.part_listing WHERE id = f3), 'a new note replaces the old one');
  UPDATE public.part_listing SET trust = 'needs_checking', trust_reason = 'newer doubt', trust_set_at = clock_timestamp() + interval '1 second' WHERE id = f3;
  r := public.admin_undo_fit_check(ARRAY[f3], actor);
  PERFORM pg_temp.ok((r ->> 'done')::int = 0 AND (SELECT trust_reason = 'newer doubt' FROM public.part_listing WHERE id = f3), 'undo never overwrites a newer answer');
  PERFORM public.admin_check_fits(ARRAY[f3], '', actor);
  PERFORM pg_temp.ok((SELECT trust = 'confirmed' AND trust_reason IS NULL FROM public.part_listing WHERE id = f3), 'an empty note clears it');

  -- ---- parts that are gone
  r := pg_temp.has(lost, public.vehicle_quality_gone());
  PERFORM pg_temp.ok((r ->> 'fits')::int = 2 AND r ->> 'name' = 'Lost pads' AND jsonb_array_length(r -> 'cars') = 2, 'the lost part with its fits and cars');
  PERFORM pg_temp.ok(pg_temp.has(pads, public.vehicle_quality_gone()) IS NULL AND pg_temp.has(no, public.vehicle_quality_gone()) IS NULL, 'a part that exists is not in this list');
  SELECT jsonb_agg(to_jsonb(l) - 'trust_set_at' ORDER BY id) INTO was FROM public.part_listing l WHERE interchange_group_id = lost;
  r := public.admin_remove_gone_parts(ARRAY[lost, pads], actor);
  PERFORM pg_temp.ok((r ->> 'done')::int = 2 AND NOT EXISTS (SELECT 1 FROM public.part_listing WHERE interchange_group_id = lost) AND (SELECT count(*) = 4 FROM public.part_listing WHERE interchange_group_id = pads), 'its fits go; a part that exists loses nothing, even when asked for');
  r := public.admin_undo_fit_check(ARRAY[l1, l2], actor); -- its own statement: a query does not see what a function inside it changed
  PERFORM pg_temp.ok((r ->> 'done')::int = 2 AND (SELECT jsonb_agg(to_jsonb(l) - 'trust_set_at' ORDER BY id) = was FROM public.part_listing l WHERE interchange_group_id = lost), 'undo brings them back exactly');
  PERFORM pg_temp.part(lost, 'Found again', 'ZQ-3', 'pending');
  PERFORM pg_temp.ok((public.admin_remove_gone_parts(ARRAY[lost], actor) ->> 'done')::int = 0, 'a part that came back is left alone');

  -- ---- schedules: the same number as the Review page
  INSERT INTO public.catalog_governance_proposal (entity_table, entity_id, action, payload, status) VALUES ('maintenance_task_templates', gen_random_uuid()::text, 'update', '{}', 'pending');
  r := public.mm_schedule_overview() -> 'review';
  PERFORM pg_temp.ok((public.vehicle_quality_overview() #>> '{fix,schedules}')::int = (r ->> 'pairs')::int + (r ->> 'requests')::int + (r ->> 'checking')::int AND (r ->> 'requests')::int > 0, 'schedules to review is what the Review page counts');

  -- ---- makers, matching, and who may call this
  PERFORM pg_temp.ok(pg_temp.refused('SELECT public.admin_retry_catalog_sync(''Nobody'')') = 'That maker is up to date.', 'a maker with nothing waiting is refused');
  INSERT INTO public.catalog_sync_job (make_key, why, attempts, last_error, run_after) VALUES ('zzmake', 'test', 4, 'broken', now() + interval '1 hour');
  PERFORM pg_temp.ok((public.vehicle_quality_overview() #>> '{fix,makers}')::int = (o0 #>> '{fix,makers}')::int + 1, 'a maker that keeps failing shows');
  PERFORM public.admin_retry_catalog_sync('Zzmake');
  PERFORM pg_temp.ok((SELECT attempts = 0 AND last_error IS NULL AND run_after <= now() FROM public.catalog_sync_job WHERE make_key = 'zzmake'), 'trying again puts it first in line');
  INSERT INTO public.part_match_recompute_log (run_id, kind, started_at, finished_at) VALUES (gen_random_uuid(), 'nightly', now() + interval '1 second', now() + interval '1 second');
  PERFORM pg_temp.ok(public.vehicle_quality_overview() #>> '{matching,state}' IN ('ok', 'off'), 'a good run is good');
  INSERT INTO public.part_match_recompute_log (run_id, kind, started_at, finished_at, error) VALUES (gen_random_uuid(), 'nightly', now() + interval '2 seconds', now() + interval '2 seconds', 'broken');
  PERFORM pg_temp.ok(public.vehicle_quality_overview() #>> '{matching,state}' IN ('late', 'off'), 'a failed run shows');
  PERFORM pg_temp.ok((public.part_match_health(NULL) -> 'tierBreakdown') = '{}'::jsonb AND public.part_match_health(a) ? 'tierBreakdown', 'the health read no longer visits every car');
  PERFORM pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.part_norm_position_backfill_report WHERE resolved_at IS NULL AND table_name = 'part_import_row'), 'the old position lines are closed');
  SELECT string_agg(p.proname, ', ') INTO txt FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'vehicle\_quality\_%' OR p.proname IN ('admin_check_fits', 'admin_remove_gone_parts', 'admin_undo_fit_check', 'admin_retry_catalog_sync'))
    AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'));
  PERFORM pg_temp.ok(txt IS NULL, 'only the server may call these');
END $$;
ROLLBACK;
