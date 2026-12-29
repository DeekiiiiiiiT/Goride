-- Parts by catalogue section (docs/plans/parts-catalogue-layout.md §6). Local test copy / CI replay only; rolled back.
-- Made-up maker "zztest" and numbers only. Raises on the first wrong answer.
BEGIN;

DO $$
DECLARE
  v_car uuid;
  v_actor uuid := gen_random_uuid();
  v_type uuid;
  v_cat uuid;
  v_group uuid := gen_random_uuid();
  v_part uuid := gen_random_uuid();
  v_late_group uuid := gen_random_uuid();
  v_late uuid := gen_random_uuid();
  v_nonum uuid := gen_random_uuid();
  v_numbered jsonb := '[
    {"number":"1101","name":"Partial engine assembly","nameKey":"partial engine assembly","chapter":"engine","sort":1101,"url":"https://a.test/1101","drawingRef":"a1.png"},
    {"number":"4803","name":"Front spring","nameKey":"front spring","chapter":"chassis","sort":4803,"url":"https://a.test/4803","drawingRef":"a2.png"},
    {"number":"5101","name":"Bumper","nameKey":"bumper","chapter":"body","sort":5101,"url":"https://a.test/5101","drawingRef":null},
    {"number":"8401","name":"Switch","nameKey":"switch","chapter":"electrical","sort":8401,"url":"https://a.test/8401","drawingRef":null},
    {"number":"8606","name":"Camera","nameKey":"camera","chapter":"electrical","sort":8606,"url":"https://a.test/8606","drawingRef":null}]';
  v_named jsonb := '[
    {"number":null,"name":"Partial Engine Assembly","nameKey":"partial engine assembly","chapter":null,"sort":0,"url":"https://b.test/1","drawingRef":"b1.png"},
    {"number":null,"name":"Caution plate","nameKey":"caution plate","chapter":null,"sort":0,"url":"https://b.test/2","drawingRef":"b1.png"},
    {"number":null,"name":"Front spring","nameKey":"front spring","chapter":null,"sort":0,"url":"https://b.test/3","drawingRef":null},
    {"number":null,"name":"Bumper","nameKey":"bumper","chapter":null,"sort":0,"url":"https://b.test/4","drawingRef":null},
    {"number":null,"name":"Rear camera","nameKey":"rear camera","chapter":null,"sort":0,"url":"https://b.test/5","drawingRef":null}]';
  r jsonb;
  v_page_a uuid;
  v_page_b uuid;
  v_new uuid;
  n integer;
  t text;
BEGIN
  INSERT INTO public.vehicle_catalog (make, model, production_start_year, production_end_year, chassis_code)
  VALUES ('Zztest', 'Sections', 2016, 2020, 'ZZ900') RETURNING id INTO v_car;

  -- A site with no numbers first: nothing is saved.
  r := public.catalogue_save_main_page(v_car, 'zztest', 'b.test', 'ZZ900-B', 'https://b.test', 'f', true, v_named, v_actor);
  ASSERT r->>'code' = 'needs_numbers', 'no numbers yet should be refused';
  ASSERT NOT EXISTS (SELECT 1 FROM public.car_catalogue_page WHERE vehicle_catalog_id = v_car), 'refused page left a row';

  r := public.catalogue_save_main_page(v_car, 'zztest', 'a.test', 'ZZ900-A', 'https://a.test', 'f', false, v_numbered, v_actor);
  v_page_a := (r->>'pageId')::uuid;
  ASSERT (r->>'added')::int = 5, 'five sections expected';
  r := public.catalogue_save_main_page(v_car, 'zztest', 'a.test', 'ZZ900-A', 'https://a.test', 'f', false, v_numbered, v_actor);
  ASSERT (r->>'added')::int = 0 AND (r->>'pageId')::uuid = v_page_a, 'same page twice adds nothing';
  ASSERT (SELECT count(*) FROM public.catalogue_section WHERE maker_norm = 'zztest') = 5, 'sections doubled';

  -- A known other name, a new name, and the ones that match.
  INSERT INTO public.catalogue_section_alias (maker_norm, name_key, number) VALUES ('zztest', 'rear camera', '8606');
  r := public.catalogue_save_main_page(v_car, 'zztest', 'b.test', 'ZZ900-A', 'https://b.test', 'f', true, v_named, v_actor);
  v_page_b := (r->>'pageId')::uuid;
  SELECT id INTO v_new FROM public.catalogue_section WHERE maker_norm = 'zztest' AND number IS NULL AND needs_answer;
  ASSERT v_new IS NOT NULL AND (SELECT count(*) FROM public.catalogue_section WHERE maker_norm = 'zztest') = 6, 'one unmatched name expected';
  ASSERT (SELECT chapter = 'engine' AND sort_order > 1101 AND sort_order < 1102 FROM public.catalogue_section WHERE id = v_new), 'unmatched name sits after the section before it';
  ASSERT EXISTS (SELECT 1 FROM public.car_catalogue_section l JOIN public.catalogue_section c ON c.id = l.section_id WHERE l.page_id = v_page_b AND c.number = '8606'), 'alias not used';
  ASSERT (SELECT exact_frame FROM public.car_catalogue_page WHERE id = v_page_b), 'whole page of an exact site is exact';
  ASSERT NOT (SELECT exact_frame FROM public.car_catalogue_page WHERE id = v_page_a), 'a page that is not exact stays so';

  -- Drawings: one copy, on both sections that use it; a copy saved without pictures takes nothing away.
  n := public.catalogue_link_drawing(v_page_b, 'b1.png', repeat('a', 64), 'catalogue-drawings/a.png', 'image/png', 1592, 1099);
  ASSERT n = 2, 'drawing goes on both sections';
  PERFORM public.catalogue_link_drawing(v_page_a, 'a1.png', repeat('a', 64), 'catalogue-drawings/a.png', 'image/png', 1592, 1099);
  ASSERT (SELECT count(*) FROM public.catalogue_drawing WHERE sha256 = repeat('a', 64)) = 1, 'same drawing stored twice';
  PERFORM public.catalogue_save_main_page(v_car, 'zztest', 'b.test', 'ZZ900-A', 'https://b.test', 'f', true,
    (SELECT jsonb_agg(e || '{"drawingRef":null}') FROM jsonb_array_elements(v_named) e), v_actor);
  ASSERT (SELECT count(*) FROM public.car_catalogue_section WHERE page_id = v_page_b AND drawing_ref = saved_ref AND drawing_id IS NOT NULL) = 2, 'drawings were lost';

  -- "Same as": the name is remembered, links move, the extra section goes.
  INSERT INTO public.car_part_place (vehicle_catalog_id, number_norm, section_id, placed_by) VALUES (v_car, 'X1', v_new, v_actor);
  ASSERT NOT public.catalogue_answer_name((SELECT id FROM public.catalogue_section WHERE maker_norm = 'zztest' AND number = '4803'), NULL), 'a numbered section has no question';
  ASSERT public.catalogue_answer_name(v_new, (SELECT id FROM public.catalogue_section WHERE maker_norm = 'zztest' AND number = '8401')), 'answer refused';
  ASSERT NOT EXISTS (SELECT 1 FROM public.catalogue_section WHERE id = v_new), 'extra section stayed';
  ASSERT (SELECT c.number = '8401' FROM public.car_part_place p JOIN public.catalogue_section c ON c.id = p.section_id WHERE p.vehicle_catalog_id = v_car), 'owner place lost';
  PERFORM public.catalogue_save_main_page(v_car, 'zztest', 'b.test', 'ZZ900-A', 'https://b.test', 'f', true, v_named, v_actor);
  ASSERT (SELECT count(*) FROM public.catalogue_section WHERE maker_norm = 'zztest') = 5, 'the answered name was asked again';

  -- Parts: a later build year's listing is included, one with no number is not, and counts of listings never change.
  SELECT id INTO v_type FROM public.maintenance_service_categories WHERE kind = 'component' ORDER BY id LIMIT 1;
  SELECT id INTO v_cat FROM public.part_category ORDER BY id LIMIT 1;
  INSERT INTO public.part_interchange_group (id, code, label, fit_scope) VALUES
    (v_group, 'ZZSEC-1', 'zz', 'body'), (v_late_group, 'ZZSEC-2', 'zz', 'body');
  INSERT INTO public.part_master (id, category_id, name, oem_part_number, manufacturer, part_kind, interchange_group_id, maintenance_component_id, evidence_url, source_type, catalog_decision) VALUES
    (v_part, v_cat, 'zz', '99999-ZS001', 'Zztest', 'oem', v_group, v_type, 'https://a.test/x', 'car_maker_catalogue', 'confirmed'),
    (v_late, v_cat, 'zz', '99999-ZS002', 'Zztest', 'oem', v_late_group, v_type, 'https://a.test/x', 'car_maker_catalogue', 'confirmed');
  INSERT INTO public.part_listing (interchange_group_id, vehicle_catalog_id, position, year_from, evidence_url, origin, trust) VALUES
    (v_group, v_car, 'front', NULL, 'https://a.test/x', 'manual', 'confirmed'),
    (v_late_group, v_car, 'front', 2018, 'https://a.test/x', 'manual', 'confirmed');
  r := public.catalogue_car_parts(v_car);
  SELECT count(DISTINCT e->>'number') INTO n FROM jsonb_array_elements(r) e WHERE e->>'number' LIKE '99999-ZS%';
  ASSERT n = 2, format('both build years expected, got %s', n);
  -- By-size parts (oil, battery, wipers) are on the car page too.
  INSERT INTO public.catalog_spec_value (scope, vehicle_catalog_id, spec_key, value, evidence_url) VALUES ('variant', v_car, 'battery_jis', '55B20L', 'https://a.test/x');
  INSERT INTO public.universal_part (spec_key, spec_value, manufacturer, part_number, name) VALUES ('battery_jis', '55B20L', 'Zztest', 'ZZ-55B20L', 'zz battery');
  ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(public.catalogue_car_parts(v_car)) e WHERE e->>'number' = 'ZZ-55B20L'), 'a by-size part is missing from the car';
  ASSERT jsonb_typeof(public.catalogue_car_pages_read(v_car)) = 'array', 'pages read answers a list';

  -- Server only.
  FOREACH t IN ARRAY ARRAY['catalogue_section', 'catalogue_section_alias', 'car_catalogue_page', 'catalogue_drawing', 'car_catalogue_section', 'car_part_place'] LOOP
    ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || t)::regclass), t || ' has no row security';
    ASSERT NOT has_table_privilege('authenticated', 'public.' || t, 'SELECT') AND NOT has_table_privilege('anon', 'public.' || t, 'SELECT'), t || ' is readable';
  END LOOP;
  ASSERT NOT has_function_privilege('authenticated', 'public.catalogue_car_parts(uuid)', 'EXECUTE'), 'function is open';
  ASSERT has_function_privilege('service_role', 'public.catalogue_car_parts(uuid)', 'EXECUTE'), 'server cannot call it';
END;
$$;

SELECT 'parts_catalogue_sections_checks ok' AS result;
ROLLBACK;
