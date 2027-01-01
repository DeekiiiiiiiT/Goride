-- A booklet's "with oil monitor" and "without oil monitor" rows reach the cars whose own manuals say so, and no others.
-- Fixture data only; the approval and the schedule are the real functions. Rolls back.
-- Run with psql -v ON_ERROR_STOP=1 -f supabase/tests/mm_oil_monitor_checks.sql
BEGIN;

CREATE FUNCTION pg_temp.id(n int) RETURNS uuid LANGUAGE sql AS $f$ SELECT ('0ff00004-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $f$;
CREATE FUNCTION pg_temp.say(p_what text, p_got text, p_want text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_got IS DISTINCT FROM p_want THEN RAISE EXCEPTION 'CHECK FAILED: %: got %, wanted %', p_what, p_got, p_want; END IF;
END;
$f$;

-- Six models of one maker, one family each.
INSERT INTO public.vehicle_platform (id, code, maker, label)
SELECT pg_temp.id(n), 'OILMON-' || n, 'OilMaker', 'Oil ' || n FROM generate_series(1, 6) n;
INSERT INTO public.vehicle_catalog (id, make, model, chassis_code, transmission, drivetrain, engine_type, production_start_year, platform_id, market)
SELECT pg_temp.id(10 + v.n), 'OilMaker', v.model, v.model, 'CVT', '2WD', 'Petrol', 2021, pg_temp.id(v.n), 'JP'
FROM (VALUES (1, 'HasIt'), (2, 'HasNot'), (3, 'SomeDo'), (4, 'NoBook'), (5, 'Differ'), (6, 'Silent')) AS v(n, model);

CREATE FUNCTION pg_temp.owners(n int, fam int, p_model text, p_says text, p_page int) RETURNS void LANGUAGE sql AS $f$
  INSERT INTO public.maintenance_manual (id, platform_id, market, make, model, title, file_key, file_sha256, page_count, page_from, page_to, status, doc_type, oil_monitor, oil_monitor_page)
  VALUES (pg_temp.id(100 + n), pg_temp.id(fam), 'JP', 'OilMaker', p_model, 'Owner''s manual ' || n, 'manuals/oil-' || n || '.pdf', md5('a' || n) || md5('b' || n), 500, 1, 500, 'checked', 'owners_manual', p_says, p_page);
$f$;
SELECT pg_temp.owners(1, 1, 'HasIt', 'every_car', 400), pg_temp.owners(2, 2, 'HasNot', 'none', NULL), pg_temp.owners(3, 3, 'SomeDo', 'some_cars', 301),
  pg_temp.owners(4, 5, 'Differ', 'every_car', 300), pg_temp.owners(5, 5, 'Differ', 'none', NULL), pg_temp.owners(6, 6, 'Silent', NULL, NULL);

CREATE FUNCTION pg_temp.has(n int) RETURNS text LANGUAGE sql AS $f$ SELECT COALESCE(private.mm_car_oil_monitor(pg_temp.id(10 + n))::text, 'not known') $f$;
SELECT pg_temp.say('its manual has the chapter', pg_temp.has(1), 'true');
SELECT pg_temp.say('its manual never names it', pg_temp.has(2), 'false');
SELECT pg_temp.say('only some versions have one', pg_temp.has(3), 'not known');
SELECT pg_temp.say('no manual', pg_temp.has(4), 'not known');
SELECT pg_temp.say('two manuals that differ', pg_temp.has(5), 'not known');
SELECT pg_temp.say('a manual Roam could not tell from', pg_temp.has(6), 'not known');

-- One booklet for all six, as Honda prints it.
INSERT INTO public.maintenance_manual (id, platform_id, extra_platform_ids, market, make, model, models, title, file_key, file_sha256, page_count, page_from, page_to, status, doc_type)
VALUES (pg_temp.id(200), pg_temp.id(2), ARRAY(SELECT pg_temp.id(n) FROM generate_series(1, 6) n WHERE n <> 2), 'JP', 'OilMaker', 'HasNot',
  ARRAY['HasIt', 'HasNot', 'SomeDo', 'NoBook', 'Differ', 'Silent'], 'The booklet', 'manuals/oil-booklet.pdf', repeat('c', 64), 28, 25, 26, 'waiting_check', 'schedule');
INSERT INTO public.maintenance_service_categories (id, kind, code, name, status) VALUES (pg_temp.id(300), 'component', 'OILMON_TEST_OIL', 'Oil monitor test oil', 'active');
INSERT INTO public.maintenance_task_templates (id, task_name, applies_to, task_code, template_scope, platform_id, component_id, interval_km, interval_months, status, source_type, confidence, manual_id, evidence_page, evidence_url, applicable_vehicle_classes)
SELECT pg_temp.id(v.n), 'Engine oil (' || v.remark || ')', v.remark, 'oilmon-' || v.n, 'platform', pg_temp.id(2), pg_temp.id(300), v.km, 12, 'draft', 'maker_manual', 'likely', pg_temp.id(200), 26, 'r2:private/manuals/oil.pdf', ARRAY['car']
FROM (VALUES (401, 'Without oil monitor system', 15000), (402, 'With oil monitor system', NULL::int)) AS v(n, remark, km);

CREATE FUNCTION pg_temp.fits(p_rule int) RETURNS text LANGUAGE sql AS $f$
  SELECT COALESCE(string_agg(vc.chassis_code, ' ' ORDER BY vc.id), 'none') FROM public.vehicle_catalog vc, public.maintenance_task_templates t
  WHERE vc.make = 'OilMaker' AND t.id = pg_temp.id(p_rule) AND public.maintenance_rule_fits_car(t.task_name, pg_temp.id(200), vc.id);
$f$;
SELECT pg_temp.say('the without row', pg_temp.fits(401), 'HasNot');
SELECT pg_temp.say('the with row', pg_temp.fits(402), 'HasIt');

-- Approved one at a time, as the final check does: the two rows are for different cars, so neither blocks the other.
SELECT public.maintenance_manual_approve(pg_temp.id(200), ARRAY[pg_temp.id(401)], NULL);
SELECT pg_temp.say('no live rule stands in the way', (SELECT count(*)::text FROM public.mm_final_rule_live_twin(pg_temp.id(402))), '0');
SELECT public.maintenance_manual_approve(pg_temp.id(200), ARRAY[pg_temp.id(402)], NULL);
CREATE FUNCTION pg_temp.due(n int) RETURNS text LANGUAGE sql AS $f$
  SELECT COALESCE((SELECT concat_ws(' ', COALESCE(s.interval_km::text, 'no km'), s.interval_months, s.status) FROM public.mm_car_schedule(pg_temp.id(10 + n)) s WHERE s.component_id = pg_temp.id(300)), 'nothing');
$f$;
SELECT pg_temp.say('a car with a monitor', pg_temp.due(1), 'no km 12 active');
SELECT pg_temp.say('a car without', pg_temp.due(2), '15000 12 active');
SELECT pg_temp.say('a car Roam is not sure of: ' || n, pg_temp.due(n), 'nothing') FROM generate_series(3, 6) n;

-- A manual that arrives later settles the car, and the booklet's row reaches it.
SELECT pg_temp.owners(7, 4, 'NoBook', 'every_car', 352);
SELECT pg_temp.say('the manual came after the booklet', pg_temp.has(4) || ', ' || pg_temp.due(4), 'true, no km 12 active');
UPDATE public.maintenance_manual SET oil_monitor = 'none' WHERE id = pg_temp.id(106);
SELECT pg_temp.say('an answer filled in later', pg_temp.due(6), '15000 12 active');
-- The manual is taken back: the car is not known again, and the row leaves it.
UPDATE public.maintenance_manual SET status = 'rejected', reject_reason = 'The wrong book' WHERE id = pg_temp.id(107);
SELECT pg_temp.say('a rejected manual proves nothing', pg_temp.has(4) || ', ' || pg_temp.due(4), 'not known, nothing');
UPDATE public.maintenance_manual SET status = 'rejected', reject_reason = 'The wrong book' WHERE id = pg_temp.id(105);
SELECT pg_temp.say('the manual that differed is gone', pg_temp.has(5) || ', ' || pg_temp.due(5), 'true, no km 12 active');

-- A manual already in the library whose cars are put right later.
SELECT pg_temp.owners(8, 3, 'AnotherCar', 'every_car', 310);
UPDATE public.maintenance_manual SET status = 'rejected', reject_reason = 'The wrong book' WHERE id = pg_temp.id(103);
SELECT pg_temp.say('no manual names this car yet', pg_temp.has(3) || ', ' || pg_temp.due(3), 'not known, nothing');
UPDATE public.maintenance_manual SET model = 'SomeDo' WHERE id = pg_temp.id(108);
SELECT pg_temp.say('the manual now names it', pg_temp.has(3) || ', ' || pg_temp.due(3), 'true, no km 12 active');

-- A manual nobody has checked yet proves nothing and takes nothing away; once it is checked, it counts.
SELECT pg_temp.owners(9, 1, 'HasIt', 'none', NULL);
SELECT pg_temp.say('two checked manuals that differ', pg_temp.due(1), 'nothing');
UPDATE public.maintenance_manual SET status = 'waiting_check' WHERE id = pg_temp.id(109);
SELECT pg_temp.say('the second one still waits for its check', pg_temp.has(1) || ', ' || pg_temp.due(1), 'true, no km 12 active');
UPDATE public.maintenance_manual SET status = 'reading' WHERE id = pg_temp.id(108);
SELECT pg_temp.say('only an unchecked manual', pg_temp.has(3) || ', ' || pg_temp.due(3), 'not known, nothing');
UPDATE public.maintenance_manual SET status = 'checked' WHERE id = pg_temp.id(108);
SELECT pg_temp.say('checked', pg_temp.has(3) || ', ' || pg_temp.due(3), 'true, no km 12 active');

SELECT 'oil monitor: all checks passed' AS result;
ROLLBACK;
