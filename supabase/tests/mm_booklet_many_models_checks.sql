-- One booklet for many models: it covers the ticked cars of every model, and no other car, now or later.
-- Fixture data only; the approval and the schedule are the real functions. Rolls back.
-- Run with psql -v ON_ERROR_STOP=1 -f supabase/tests/mm_booklet_many_models_checks.sql
BEGIN;

INSERT INTO public.vehicle_platform (id, code, maker, label) VALUES
  ('0ff00002-0000-4000-8000-000000000001', 'MANY-FIT', 'ManyMaker', 'Many Fit'),
  ('0ff00002-0000-4000-8000-000000000002', 'MANY-VEZEL', 'ManyMaker', 'Many Vezel');

INSERT INTO public.vehicle_catalog (id, make, model, chassis_code, engine_code, engine_type, fuel_type, fuel_category, production_start_year, platform_id, market)
SELECT ('0ff00002-0000-4000-8000-0000000000' || v.n)::uuid, 'ManyMaker', v.model, v.code, v.engine, v.kind, CASE v.kind WHEN 'Hybrid' THEN 'Hybrid(petrol)' ELSE v.kind END, v.cat, 2021, ('0ff00002-0000-4000-8000-00000000000' || v.fam)::uuid, 'JP'
FROM (VALUES
  ('11', 'Fit', 'MF1', 'L15Z', 'Petrol', 'gasoline', 1), ('12', 'Fit', 'MF2', 'L15Z', 'Petrol', 'gasoline', 1),
  ('13', 'Fit', 'MF3', 'LEB', 'Hybrid', 'hybrid', 1), ('14', 'Vezel', 'MV1', 'L15Z', 'Petrol', 'gasoline', 2)) AS v(n, model, code, engine, kind, cat, fam);

CREATE FUNCTION pg_temp.car(n int) RETURNS uuid LANGUAGE sql AS $f$ SELECT ('0ff00002-0000-4000-8000-0000000000' || n)::uuid $f$;
CREATE FUNCTION pg_temp.book(n int) RETURNS uuid LANGUAGE sql AS $f$ SELECT ('0ff00002-0000-4000-8000-00000000010' || n)::uuid $f$;
CREATE FUNCTION pg_temp.say(p_what text, p_got text, p_want text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_got IS DISTINCT FROM p_want THEN RAISE EXCEPTION 'CHECK FAILED: %: got %, wanted %', p_what, p_got, p_want; END IF;
END;
$f$;

-- Book 1: the petrol booklet, ticked for Fit MF1 and Vezel MV1. Book 2: a Fit owner's manual. Book 3: an upload with no file.
INSERT INTO public.maintenance_manual (id, platform_id, extra_platform_ids, market, make, model, models, title, file_key, file_sha256, page_count, page_from, page_to, status, doc_type, printed_date, car_scope)
VALUES
  (pg_temp.book(1), '0ff00002-0000-4000-8000-000000000001', ARRAY['0ff00002-0000-4000-8000-000000000002']::uuid[], 'JP', 'ManyMaker', 'Fit', ARRAY['Fit', 'Vezel'],
   'Guide', 'manuals/many-1.pdf', repeat('a', 64), 28, 25, 26, 'waiting_check', 'schedule', '2025-09-01',
   jsonb_build_object('v', 1, 'basis', 'owners_manuals', 'confirmed', jsonb_build_array(pg_temp.car(11), pg_temp.car(14)), 'left_out', jsonb_build_array())),
  (pg_temp.book(2), '0ff00002-0000-4000-8000-000000000001', '{}', 'JP', 'ManyMaker', 'Fit', NULL, 'Fit manual', 'manuals/many-2.pdf', repeat('b', 64), 300, 1, 300, 'checked', 'owners_manual', NULL, NULL),
  (pg_temp.book(3), '0ff00002-0000-4000-8000-000000000001', '{}', 'JP', 'ManyMaker', 'Fit', NULL, 'No file', 'manuals/many-3.pdf', repeat('c', 64), 300, 1, 300, 'reading', 'owners_manual', NULL, NULL);
INSERT INTO public.maintenance_manual_page_job (manual_id, page_no, status) VALUES (pg_temp.book(1), 25, 'done'), (pg_temp.book(2), 1, 'done');

CREATE FUNCTION pg_temp.covered(n int) RETURNS text LANGUAGE sql AS $f$
  SELECT COALESCE(string_agg(vc.chassis_code, ' ' ORDER BY vc.chassis_code), 'none') FROM public.vehicle_catalog vc
  WHERE vc.make = 'ManyMaker' AND vc.merged_into_id IS NULL AND public.mm_manual_covers_car(pg_temp.book(n), vc.id) IS NULL;
$f$;

SELECT pg_temp.say('only the ticked cars, of both models', pg_temp.covered(1), 'MF1 MV1');
SELECT pg_temp.say('and why not the other Fit', public.mm_manual_covers_car(pg_temp.book(1), pg_temp.car(12)), 'the booklet names no car, and you did not tick this version for it');
SELECT pg_temp.say('an owner''s manual is judged as before', pg_temp.covered(2), 'MF1 MF2 MF3');

-- A Fit added to the catalogue next year.
INSERT INTO public.vehicle_catalog (id, make, model, chassis_code, engine_code, engine_type, fuel_type, fuel_category, production_start_year, platform_id, market)
VALUES (pg_temp.car(15), 'ManyMaker', 'Fit', 'MF9', 'L15Z', 'Petrol', 'Petrol', 'gasoline', 2027, '0ff00002-0000-4000-8000-000000000001', 'JP');
SELECT pg_temp.say('a car added later is not covered', pg_temp.covered(1), 'MF1 MV1');

-- The cover's fuel still counts, even for a ticked car.
UPDATE public.maintenance_manual SET powertrain = 'ice', car_scope = jsonb_set(car_scope, '{confirmed}', jsonb_build_array(pg_temp.car(11), pg_temp.car(13), pg_temp.car(14))) WHERE id = pg_temp.book(1);
SELECT pg_temp.say('a hybrid is never covered by the petrol booklet', pg_temp.covered(1), 'MF1 MV1');

-- Its figure reaches the schedule of both models, and nobody else's.
INSERT INTO public.maintenance_service_categories (id, kind, code, name, status)
VALUES ('0ff00002-0000-4000-8000-000000000201', 'component', 'MANY_TEST_OIL', 'Many test oil', 'active');
INSERT INTO public.maintenance_task_templates (id, task_name, task_code, template_scope, platform_id, component_id, interval_km, interval_months, status, source_type, confidence, manual_id, evidence_page, evidence_url, applicable_vehicle_classes)
VALUES ('0ff00002-0000-4000-8000-000000000301', 'Many test oil', 'many-test-oil', 'platform', '0ff00002-0000-4000-8000-000000000001', '0ff00002-0000-4000-8000-000000000201',
        15000, 12, 'draft', 'maker_manual', 'likely', pg_temp.book(1), 25, 'r2:private/manuals/many-1.pdf', ARRAY['car']);
SELECT count(*) FROM public.maintenance_manual_approve(pg_temp.book(1), ARRAY['0ff00002-0000-4000-8000-000000000301']::uuid[], NULL);
CREATE FUNCTION pg_temp.due(n int) RETURNS text LANGUAGE sql AS $f$
  SELECT COALESCE((SELECT s.interval_km || ' km ' || s.status FROM public.mm_car_schedule(pg_temp.car(n)) s WHERE s.component_id = '0ff00002-0000-4000-8000-000000000201'), 'nothing');
$f$;
SELECT pg_temp.say('the ticked Fit', pg_temp.due(11), '15000 km active');
SELECT pg_temp.say('the ticked Vezel', pg_temp.due(14), '15000 km active');
SELECT pg_temp.say('the Fit that was not ticked', pg_temp.due(12), 'nothing');
SELECT pg_temp.say('the hybrid Fit', pg_temp.due(13), 'nothing');
SELECT pg_temp.say('the later Fit', pg_temp.due(15), 'nothing');

-- Two copies of one car joined: the kept car keeps what was ticked on the other.
UPDATE public.vehicle_catalog SET merged_into_id = pg_temp.car(12), status = 'retired' WHERE id = pg_temp.car(11);
SELECT pg_temp.say('the kept car of a join', pg_temp.covered(1), 'MF2 MV1');
UPDATE public.vehicle_catalog SET merged_into_id = pg_temp.car(15), status = 'retired' WHERE id = pg_temp.car(12);
SELECT pg_temp.say('and of a second join after it', pg_temp.covered(1), 'MF9 MV1');

-- The tick list's own question: every real book, and no upload without a file.
SELECT pg_temp.say('books on cars', (SELECT string_agg(b.title || ' ' || c.chassis_code, ', ' ORDER BY b.title, c.chassis_code) FROM public.mm_books_on_cars('manymaker') b JOIN public.vehicle_catalog c ON c.id = b.car_id),
  'Fit manual MF3, Fit manual MF9, Guide MF9, Guide MV1');
SELECT pg_temp.say('nobody signed in can ask it', concat(has_function_privilege('anon', 'public.mm_books_on_cars(text)', 'execute'), has_function_privilege('authenticated', 'public.mm_books_on_cars(text)', 'execute'), has_function_privilege('service_role', 'public.mm_books_on_cars(text)', 'execute')), 'fft');

DO $$ BEGIN
  UPDATE public.maintenance_manual SET car_scope = jsonb_set(car_scope, '{confirmed}', '[]') WHERE id = pg_temp.book(1);
  RAISE EXCEPTION 'CHECK FAILED: a booklet was saved with no ticked car';
EXCEPTION WHEN check_violation THEN NULL;
END $$;

-- A book matched by hand ('picked'): the ticked versions only, whatever car Roam had read, and the reason says so.
INSERT INTO public.vehicle_catalog (id, make, model, chassis_code, engine_code, engine_type, fuel_type, fuel_category, production_start_year, platform_id, market)
SELECT pg_temp.car(v.n), 'ManyMaker', 'Vezel', v.code, 'L15Z', 'Petrol', 'Petrol', 'gasoline', 2021, '0ff00002-0000-4000-8000-000000000002', 'JP' FROM (VALUES (16, 'MV2'), (17, 'MV3')) AS v(n, code);
INSERT INTO public.maintenance_manual (id, platform_id, market, make, model, title, file_key, file_sha256, page_count, page_from, page_to, status, doc_type, powertrain, year_from, car_scope)
VALUES (pg_temp.book(4), '0ff00002-0000-4000-8000-000000000002', 'JP', 'ManyMaker', 'Vezel', 'By hand', 'manuals/many-4.pdf', repeat('d', 64), 300, 1, 300, 'checked', 'owners_manual', 'ice', 2021,
  jsonb_build_object('v', 1, 'basis', 'picked', 'confirmed', jsonb_build_array(pg_temp.car(16)), 'left_out', jsonb_build_array()));
SELECT pg_temp.say('a book matched by hand', pg_temp.covered(4), 'MV2');
SELECT pg_temp.say('and why not the other Vezel', public.mm_manual_covers_car(pg_temp.book(4), pg_temp.car(17)), 'you chose this book''s cars yourself, and this version is not one of them');

ROLLBACK;
