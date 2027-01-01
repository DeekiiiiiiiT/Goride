-- A booklet's gearbox and equipment rows reach only the cars they are printed for.
-- Fixture data only; the approval and the schedule are the real functions. Rolls back.
-- Run with psql -v ON_ERROR_STOP=1 -f supabase/tests/mm_schedule_rows_gearbox_checks.sql
BEGIN;

CREATE FUNCTION pg_temp.id(n int) RETURNS uuid LANGUAGE sql AS $f$ SELECT ('0ff00003-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $f$;
CREATE FUNCTION pg_temp.say(p_what text, p_got text, p_want text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_got IS DISTINCT FROM p_want THEN RAISE EXCEPTION 'CHECK FAILED: %: got %, wanted %', p_what, p_got, p_want; END IF;
END;
$f$;

SELECT pg_temp.say('gearboxes read from ' || v.t, array_to_string(private.mm_gearbox_kinds(v.t), '+'), v.want)
FROM (VALUES ('5MT', 'manual'), ('M/T', 'manual'), ('Manual', 'manual'), ('CVT', 'cvt'), ('eCVT', 'cvt'), ('6AT', 'geared'), ('10AT/6MT', 'manual+geared'),
  ('CVT / 5MT', 'manual+cvt'), ('AT', 'other'), ('1AT', 'other'), ('Automatic', 'other'), ('6-speed automatic', 'geared'), ('5AMT', 'other'), ('7DCT', 'other'), ('', '')) AS v(t, want);

INSERT INTO public.vehicle_platform (id, code, maker, label) VALUES
  (pg_temp.id(1), 'GEAR-ONE', 'GearMaker', 'Gear One'), (pg_temp.id(2), 'GEAR-TWO', 'GearMaker', 'Gear Two');
INSERT INTO public.vehicle_catalog (id, make, model, chassis_code, transmission, drivetrain, engine_type, production_start_year, platform_id, market)
SELECT pg_temp.id(v.n), 'GearMaker', v.model, v.code, v.gear, v.drive, 'Petrol', 2021, pg_temp.id(v.fam), 'JP'
FROM (VALUES (11, 'One', 'CVT', 'CVT', '2WD', 1), (12, 'One', 'AT6', '6AT', '2WD', 1), (13, 'One', 'MT5', '5MT', '2WD', 1), (14, 'One', 'BLANK', NULL, '2WD', 1),
  (15, 'One', 'BARE', 'AT', '2WD', 1), (21, 'Two', 'CVT4', 'CVT', '4WD', 2)) AS v(n, model, code, gear, drive, fam);

-- Book 1 is Honda's page: a row per gearbox. Book 2 has one automatic row and no CVT row.
INSERT INTO public.maintenance_manual (id, platform_id, extra_platform_ids, market, make, model, models, title, file_key, file_sha256, page_count, page_from, page_to, status, doc_type)
VALUES
  (pg_temp.id(101), pg_temp.id(1), ARRAY[pg_temp.id(2)], 'JP', 'GearMaker', 'One', ARRAY['One', 'Two'], 'Rows per gearbox', 'manuals/gear-1.pdf', repeat('d', 64), 28, 25, 26, 'waiting_check', 'schedule'),
  (pg_temp.id(102), pg_temp.id(1), '{}', 'JP', 'GearMaker', 'One', NULL, 'One automatic row', 'manuals/gear-2.pdf', repeat('e', 64), 28, 25, 26, 'waiting_check', 'schedule');
-- These cars' own manual never names an oil monitor.
INSERT INTO public.maintenance_manual (id, platform_id, extra_platform_ids, market, make, model, models, title, file_key, file_sha256, page_count, page_from, page_to, status, doc_type, oil_monitor)
VALUES (pg_temp.id(103), pg_temp.id(1), ARRAY[pg_temp.id(2)], 'JP', 'GearMaker', 'One', ARRAY['One', 'Two'], 'Owner''s manual', 'manuals/gear-3.pdf', repeat('f', 64), 400, 1, 400, 'checked', 'owners_manual', 'none');
INSERT INTO public.maintenance_service_categories (id, kind, code, name, status) VALUES
  (pg_temp.id(201), 'component', 'GEAR_TEST_OIL', 'Gear test oil', 'active'), (pg_temp.id(202), 'component', 'GEAR_TEST_BELT', 'Gear test belt', 'active'),
  (pg_temp.id(203), 'component', 'GEAR_TEST_ENGINE', 'Gear test engine oil', 'active'), (pg_temp.id(204), 'component', 'GEAR_TEST_DIFF', 'Gear test diff oil', 'active'),
  (pg_temp.id(205), 'component', 'GEAR_TEST_PUMP', 'Gear test pump', 'active'), (pg_temp.id(206), 'component', 'GEAR_TEST_TWO', 'Gear test two', 'active');
INSERT INTO public.maintenance_task_templates (id, task_name, applies_to, task_code, template_scope, platform_id, component_id, interval_km, status, source_type, confidence, manual_id, evidence_page, evidence_url, applicable_vehicle_classes)
SELECT pg_temp.id(300 + v.n), v.name || COALESCE(' (' || v.remark || ')', ''), v.remark, 'gear-test-' || v.n, 'platform', pg_temp.id(1), pg_temp.id(200 + v.part), v.km, 'draft', 'maker_manual', 'likely', pg_temp.id(100 + v.book), 25, 'r2:private/manuals/gear.pdf', ARRAY['car']
FROM (VALUES
  (1, 1, 1, 'Automatic transmission oil', 'Automatic transmission vehicle', 61000), (2, 1, 1, 'Automatic transmission oil', 'Honda Multi Matic or CVT vehicle', 62000),
  (3, 1, 1, 'Manual transmission oil', NULL, 63000), (4, 1, 2, 'Timing belt', 'Timing belt equipped vehicles', 100000),
  (5, 1, 3, 'Engine oil', 'With oil monitor system', 20000), (6, 1, 3, 'Engine oil', 'Without oil monitor system', 15000),
  (7, 1, 4, 'Differential oil', '4WD vehicle (viscous differential)', 60000), (8, 1, 4, 'Differential oil', '4WD vehicle, REALTIME AWD vehicle', 80000),
  (11, 2, 1, 'Automatic transmission oil', 'Automatic transmission vehicle', 64000), (12, 2, 5, 'Water pump', 'when replacing the timing belt', 90000),
  (13, 2, 2, 'Timing belt', 'Timing belt equipped vehicles, except turbo', 90000), (14, 2, 6, 'Transmission oil', 'Automatic transmission or CVT vehicle', 65000),
  (15, 2, 1, 'Manual transmission oil', NULL, 66000)) AS v(n, book, part, name, remark, km);

CREATE FUNCTION pg_temp.fits(p_book int, p_rule int) RETURNS text LANGUAGE sql AS $f$
  SELECT COALESCE(string_agg(vc.chassis_code, ' ' ORDER BY vc.id), 'none') FROM public.vehicle_catalog vc, public.maintenance_task_templates t
  WHERE vc.make = 'GearMaker' AND t.id = pg_temp.id(300 + p_rule) AND public.maintenance_rule_fits_car(t.task_name, pg_temp.id(100 + p_book), vc.id);
$f$;
SELECT pg_temp.say('automatic beside a CVT row', pg_temp.fits(1, 1), 'AT6');
SELECT pg_temp.say('the CVT row', pg_temp.fits(1, 2), 'CVT CVT4');
SELECT pg_temp.say('the manual row, named only in its name', pg_temp.fits(1, 3), 'MT5');
SELECT pg_temp.say('a timing belt nobody recorded', pg_temp.fits(1, 4), 'none');
SELECT pg_temp.say('with an oil monitor', pg_temp.fits(1, 5), 'none');
SELECT pg_temp.say('without an oil monitor', pg_temp.fits(1, 6), 'CVT AT6 MT5 BLANK BARE CVT4');
SELECT pg_temp.say('a viscous 4WD', pg_temp.fits(1, 7), 'none');
SELECT pg_temp.say('the other 4WD row', pg_temp.fits(1, 8), 'none');
SELECT public.car_fact_set(ARRAY[pg_temp.id(21)], 'viscous_4wd', 'no');
SELECT pg_temp.say('the other 4WD row, once the car is known not to be viscous', pg_temp.fits(1, 8), 'CVT4');
SELECT pg_temp.say('automatic where the book has no CVT row', pg_temp.fits(2, 11), 'CVT AT6 BARE');
SELECT pg_temp.say('words nobody explained', pg_temp.fits(2, 12), 'none');
SELECT public.condition_phrase_set('when replacing the timing belt', 'words', NULL, 'owner');
SELECT pg_temp.say('a job that only mentions the belt', pg_temp.fits(2, 12), 'CVT AT6 MT5 BLANK BARE');
SELECT pg_temp.say('except turbo does not prove a belt', pg_temp.fits(2, 13), 'none');
SELECT pg_temp.say('one row for two gearboxes', pg_temp.fits(2, 14), 'CVT AT6 BARE');
SELECT pg_temp.say('manual beside automatic', pg_temp.fits(2, 15), 'MT5');
UPDATE public.maintenance_task_templates SET task_name = 'Automatic transmission oil', applies_to = NULL WHERE id = pg_temp.id(311);
SELECT pg_temp.say('automatic named only in its name', pg_temp.fits(2, 11), 'CVT AT6 BARE');

-- Approved one at a time in the printed order, as the nightly check does: the first row no longer blocks the right one.
SELECT public.maintenance_manual_approve(pg_temp.id(101), ARRAY[pg_temp.id(300 + n)], NULL) FROM generate_series(1, 8) n ORDER BY n;
CREATE FUNCTION pg_temp.due(p_car int, p_part int) RETURNS text LANGUAGE sql AS $f$
  SELECT COALESCE((SELECT s.interval_km || ' ' || s.status FROM public.mm_car_schedule(pg_temp.id(p_car)) s WHERE s.component_id = pg_temp.id(200 + p_part)), 'nothing');
$f$;
SELECT pg_temp.say('the CVT car''s oil', pg_temp.due(11, 1), '62000 active');
SELECT pg_temp.say('the automatic''s oil', pg_temp.due(12, 1), '61000 active');
SELECT pg_temp.say('the manual''s oil', pg_temp.due(13, 1), '63000 active');
SELECT pg_temp.say('a car with no gearbox on file', pg_temp.due(14, 1), 'nothing');
SELECT pg_temp.say('the second model''s CVT car', pg_temp.due(21, 1), '62000 active');
SELECT pg_temp.say('no belt', pg_temp.due(11, 2), 'nothing');
SELECT pg_temp.say('engine oil', pg_temp.due(21, 3), '15000 active');
SELECT pg_temp.say('4WD oil', pg_temp.due(21, 4), '80000 active');

-- Once a car is recorded as having the belt, the row is its.
INSERT INTO public.catalog_component_applicability (scope, vehicle_catalog_id, component_id, applicable, reason) SELECT 'variant', pg_temp.id(11), id, true, 'Has a timing belt' FROM public.maintenance_service_categories WHERE code = 'timing_belt';
SELECT pg_temp.say('a belt that is on record', pg_temp.fits(1, 4) || ', ' || pg_temp.due(11, 2), 'CVT, 100000 active');

SELECT 'schedule rows by gearbox: all checks passed' AS result;
ROLLBACK;
