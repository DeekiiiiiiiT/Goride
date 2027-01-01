-- A printed condition is data: a wording or a fact nobody coded for works by adding rows, and what is not known waits.
-- Fixture data only; the approval and the schedule are the real functions. Rolls back.
-- Run with psql -v ON_ERROR_STOP=1 -f supabase/tests/mm_conditions_are_data_checks.sql
BEGIN;
CREATE FUNCTION pg_temp.id(n int) RETURNS uuid LANGUAGE sql AS $f$ SELECT ('0ff00005-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $f$;
CREATE FUNCTION pg_temp.say(p_what text, p_got text, p_want text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_got IS DISTINCT FROM p_want THEN RAISE EXCEPTION 'CHECK FAILED: %: got %, wanted %', p_what, p_got, p_want; END IF;
END;
$f$;
CREATE FUNCTION pg_temp.refused(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN EXECUTE p_sql; RETURN 'done'; EXCEPTION WHEN raise_exception THEN RETURN SQLERRM; END;
$f$;

-- Reading the words.
CREATE FUNCTION pg_temp.means(t text) RETURNS text LANGUAGE sql AS $f$
  SELECT CASE WHEN private.mm_phrase_checks(t) IS NULL THEN 'not known' ELSE COALESCE((SELECT string_agg((x ->> 'fact') || ':' || (SELECT string_agg(v, '/' ORDER BY v) FROM jsonb_array_elements_text(COALESCE(x -> 'is', x -> 'starts')) v), ' + ' ORDER BY x ->> 'fact')
    FROM jsonb_array_elements(private.mm_phrase_checks(t)) x), 'every car') END $f$;
SELECT pg_temp.say('"' || v.t || '"', pg_temp.means(v.t), v.want) FROM (VALUES
  ('CVT, except turbo', 'gearbox:cvt + induction:none/supercharger'),
  ('Vehicles equipped with CVT', 'gearbox:cvt'),
  ('Automatic (except CVT)', 'gearbox:amt/dct/geared/single'),
  ('M/T', 'gearbox:manual'),
  ('4WD vehicle (viscous differential)', 'drive:4wd + viscous_4wd:yes'),
  ('Platinum/iridium plug', 'spark_plug:iridium_platinum'),
  ('Platinum / Iridium plugs', 'spark_plug:iridium_platinum'),
  ('GD engine', 'engine:gd'), ('3NR-VE', 'engine:3nrve'), ('MA原動機搭載車', 'engine:ma'), ('1KR-FE, 1KR-VET', 'engine:1krfe/1krvet'),
  ('無段自動変速機付車', 'gearbox:cvt'), ('ドラムブレーキ付車のみ', 'drum_brakes:yes'), ('AT車のみ', 'gearbox:amt/cvt/dct/geared/single'),
  ('5AT', 'gearbox:geared + gears:5'), ('6MT', 'gearbox:manual + gears:6'), ('6-speed manual transmission', 'gearbox:manual + gears:6'), ('1AT', 'gearbox:single'), ('5AT/6AT', 'gearbox:geared + gears:5/6'), ('Automatic (CVT)', 'gearbox:cvt'), ('Automatic (CVT, DCT)', 'gearbox:cvt/dct'), ('FF (2WD)', 'drive:front'),
  ('1NZ-FE, automatic (CVT)', 'engine:1nzfe + gearbox:cvt'),
  -- A list that reads two ways is never guessed.
  ('Except CVT and turbo', 'not known'), ('Except CVT or DCT', 'not known'), ('4WD or turbo', 'not known'), ('4WD/turbo', 'not known'), ('CVT車、ターボ車を除く', 'not known'), ('MT, 5AT', 'not known'),
  ('Automatic (except CVT), 4WD', 'drive:4wd + gearbox:amt/dct/geared/single'), ('AT車(CVT車を除く)', 'gearbox:amt/dct/geared/single'), ('Without LSD, with turbo', 'induction:turbo + lsd:no'), ('Turbo, CVT or DCT', 'gearbox:cvt/dct + induction:turbo'),
  ('15X', 'not known'), ('20TL', 'not known'), ('Type A', 'not known'), ('CVT, type A', 'not known'), ('4WD with', 'not known'), ('LLC', 'every car'), ('', 'every car'),
  ('ABS', 'not known'), ('With snow package', 'not known'), ('CVT, with snow package', 'not known')) AS v(t, want);

INSERT INTO public.vehicle_platform (id, code, maker, label) VALUES (pg_temp.id(1), 'COND-1', 'CondMaker', 'One'), (pg_temp.id(2), 'COND-2', 'CondMaker', 'Two');
INSERT INTO public.vehicle_catalog (id, make, model, chassis_code, transmission, drivetrain, engine_type, engine_code, production_start_year, platform_id, market)
SELECT pg_temp.id(v.n), 'CondMaker', v.model, v.code, v.gear, v.drive, v.eng, v.engine, 2021, pg_temp.id(v.fam), 'JP'
FROM (VALUES (11, 'One', 'TURBO', 'CVT', '4WD', 'Turbo', '1GD-FTV', 1), (12, 'One', 'PLAIN', '5MT', '2WD', 'Petrol', '1NR-VE', 1),
  (13, 'One', 'BOTH', '4AT / MT', '2WD', 'Petrol', '1NR-VE', 1), (14, 'One', 'BLANK', NULL, '4WD', NULL, NULL, 1), (21, 'Two', 'FAR', 'CVT', '4WD', 'Turbo', '2GD-FTV', 2)) AS v(n, model, code, gear, drive, eng, engine, fam);
INSERT INTO public.maintenance_manual (id, platform_id, extra_platform_ids, market, make, model, models, title, file_key, file_sha256, page_count, page_from, page_to, status, doc_type)
VALUES (pg_temp.id(100), pg_temp.id(1), ARRAY[pg_temp.id(2)], 'JP', 'CondMaker', 'One', ARRAY['One', 'Two'], 'The booklet', 'manuals/cond.pdf', repeat('7', 64), 8, 1, 8, 'waiting_check', 'schedule');
INSERT INTO public.maintenance_service_categories (id, kind, code, name, status)
SELECT pg_temp.id(200 + n), 'component', 'COND_TEST_' || n, 'Condition test ' || n, 'active' FROM generate_series(1, 9) n;
INSERT INTO public.maintenance_task_templates (id, task_name, applies_to, task_code, template_scope, platform_id, component_id, interval_km, interval_months, interval_months_max, interval_is_guide, status, source_type, confidence, manual_id, evidence_page, evidence_url, applicable_vehicle_classes)
SELECT pg_temp.id(300 + v.n), v.name || COALESCE(' (' || v.remark || ')', ''), v.remark, 'cond-' || v.n, 'platform', pg_temp.id(1), pg_temp.id(200 + v.part), v.km, v.mo, v.mo2, v.mo2 IS NOT NULL, 'draft', 'maker_manual', 'likely', pg_temp.id(100), 2, 'r2:private/manuals/c.pdf', ARRAY['car']
FROM (VALUES
  (1, 1, 'Gear oil', 'CVT', 40000, NULL::int, NULL::int), (2, 1, 'Gear oil', NULL, 90000, NULL, NULL),
  (3, 2, 'Spark plug', '3-electrode plug', 100000, NULL, NULL), (4, 2, 'Spark plug', 'Except 3-electrode plug', 200000, NULL, NULL),
  (5, 3, 'Air filter', 'Wet type', 50000, NULL, NULL),
  (6, 4, 'Winch grease', 'With snow package', 30000, NULL, NULL), (7, 4, 'Winch grease', 'Without snow package', 60000, NULL, NULL),
  (8, 5, 'Fuel filter', 'GD engine', 70000, NULL, NULL),
  (9, 6, 'Brake hose', NULL, NULL, 60, 84),
  (10, 7, 'Transfer oil', '4WD', 80000, NULL, NULL), (11, 7, 'Transfer oil', '4WD (viscous coupling)', 45000, NULL, NULL),
  (12, 8, 'Hose', 'High pressure', 200000, NULL, NULL), (13, 8, 'Hose low', 'Low pressure', 200000, NULL, NULL)) AS v(n, part, name, remark, km, mo, mo2);

CREATE FUNCTION pg_temp.cars(p_rule int, p_verdict text) RETURNS text LANGUAGE sql AS $f$
  SELECT COALESCE(string_agg(vc.chassis_code || CASE WHEN p_verdict = 'ask' THEN '?' || array_to_string(v.needs, '+') ELSE '' END, ' ' ORDER BY vc.id), 'none')
  FROM public.maintenance_task_templates t, public.vehicle_catalog vc, LATERAL private.mm_rule_verdict(t.task_name, t.manual_id, vc.id) v
  WHERE vc.make = 'CondMaker' AND t.id = pg_temp.id(300 + p_rule) AND v.verdict = p_verdict; $f$;

SELECT pg_temp.say('the CVT line', pg_temp.cars(1, 'fits'), 'TURBO FAR');
SELECT pg_temp.say('a car with no gearbox on file waits', pg_temp.cars(1, 'ask'), 'BLANK?gearbox');
SELECT pg_temp.say('the line for the rest goes to the rest', pg_temp.cars(2, 'fits'), 'PLAIN BOTH');
SELECT pg_temp.say('and waits for the same car', pg_temp.cars(2, 'ask'), 'BLANK?gearbox');
SELECT pg_temp.say('a kind of plug the book gives a choice of', pg_temp.cars(3, 'fits') || ' / ' || pg_temp.cars(3, 'ask'), 'none / TURBO?spark_plug PLAIN?spark_plug BOTH?spark_plug BLANK?spark_plug FAR?spark_plug');
SELECT pg_temp.say('a kind of filter with no other line is for every car', pg_temp.cars(5, 'fits'), 'TURBO PLAIN BOTH BLANK FAR');
SELECT pg_temp.say('wording nobody explained reaches no car', pg_temp.cars(6, 'fits'), 'none');
SELECT pg_temp.say('and says which words', pg_temp.cars(6, 'ask'), 'TURBO?phrase:With snow package PLAIN?phrase:With snow package BOTH?phrase:With snow package BLANK?phrase:With snow package FAR?phrase:With snow package');
SELECT pg_temp.say('an engine family', pg_temp.cars(8, 'fits') || ' / ' || pg_temp.cars(8, 'ask'), 'TURBO FAR / BLANK?engine');
SELECT pg_temp.say('the plain line waits while a narrower one may be right', pg_temp.cars(10, 'ask'), 'TURBO?viscous_4wd BLANK?viscous_4wd FAR?viscous_4wd');
SELECT pg_temp.say('two pieces of one job are for every car', pg_temp.cars(12, 'fits') || ' / ' || pg_temp.cars(13, 'fits'), 'TURBO PLAIN BOTH BLANK FAR / TURBO PLAIN BOTH BLANK FAR');

-- Everything is approved, and what waits still reaches no schedule.
SELECT public.maintenance_manual_approve(pg_temp.id(100), ARRAY[pg_temp.id(300 + n)], NULL) FROM generate_series(1, 13) n ORDER BY n;
CREATE FUNCTION pg_temp.due(p_car int, p_part int) RETURNS text LANGUAGE sql AS $f$
  SELECT COALESCE((SELECT COALESCE(s.interval_km::text, s.interval_months || ' months') FROM public.mm_car_schedule(pg_temp.id(p_car)) s WHERE s.component_id = pg_temp.id(200 + p_part)), 'nothing'); $f$;
SELECT pg_temp.say('the unexplained line is on no schedule', pg_temp.due(11, 4), 'nothing');
SELECT pg_temp.say('the line that waits kept its place in the other family', (SELECT count(*)::text FROM public.maintenance_task_templates WHERE manual_id = pg_temp.id(100) AND platform_id = pg_temp.id(2) AND applies_to = 'With snow package'), '1');

-- A wording and a fact nobody coded for, added as data.
SELECT public.condition_phrase_set('With snow package', 'car', '[{"fact":"snow_package","is":["yes"]}]', 'book', NULL, '{"key":"snow_package","name":"Snow package","question":"Does it have the snow package?"}');
SELECT public.condition_phrase_set('Without snow package', 'car', '[{"fact":"snow_package","is":["no"]}]', 'book');
SELECT pg_temp.say('now the car is the question', pg_temp.cars(6, 'ask'), 'TURBO?snow_package PLAIN?snow_package BOTH?snow_package BLANK?snow_package FAR?snow_package');
SELECT pg_temp.say('the list of what waits', (SELECT string_agg(DISTINCT need, ' ' ORDER BY need) FROM public.mm_waiting_lines() WHERE make = 'CondMaker'), 'engine gearbox snow_package spark_plug viscous_4wd');
SELECT pg_temp.say('one answer', public.car_fact_set(ARRAY[pg_temp.id(11), pg_temp.id(21)], 'snow_package', 'yes')::text, '2');
SELECT public.car_fact_set(ARRAY[pg_temp.id(12)], 'snow_package', 'no');
SELECT pg_temp.say('sorts every line at once', concat_ws(' ', pg_temp.due(11, 4), pg_temp.due(21, 4), pg_temp.due(12, 4), pg_temp.due(13, 4)), '30000 30000 60000 nothing');
SELECT public.car_fact_set(ARRAY[pg_temp.id(11)], 'viscous_4wd', 'yes'), public.car_fact_set(ARRAY[pg_temp.id(21)], 'viscous_4wd', 'no');
SELECT pg_temp.say('the narrower line wins for its car', pg_temp.due(11, 7) || ' ' || pg_temp.due(21, 7), '45000 80000');

-- Changing and taking back an answer.
SELECT public.car_fact_set(ARRAY[pg_temp.id(11)], 'snow_package', 'no');
SELECT pg_temp.say('a changed answer', pg_temp.due(11, 4), '60000');
SELECT public.car_fact_set(ARRAY[pg_temp.id(11)], 'snow_package', NULL);
SELECT pg_temp.say('an answer taken back', pg_temp.due(11, 4), 'nothing');
SELECT pg_temp.say('the old answers are kept', (SELECT count(*)::text FROM public.car_fact WHERE vehicle_catalog_id = pg_temp.id(11) AND fact_key = 'snow_package' AND ended_at IS NOT NULL), '2');
SELECT pg_temp.say('a manual never replaces the owner', public.car_fact_set(ARRAY[pg_temp.id(12)], 'snow_package', 'yes', NULL, pg_temp.id(100), 3)::text || ' ' || pg_temp.due(12, 4), '0 60000');
SELECT public.condition_phrase_set('With snow package', 'words', NULL, 'owner');
SELECT public.condition_phrase_set('With snow package', 'car', '[{"fact":"snow_package","is":["yes"]}]', 'book');
SELECT pg_temp.say('nor does Roam''s own reading', (SELECT about FROM public.condition_phrase WHERE printed = 'With snow package'), 'words');

-- What is refused.
SELECT pg_temp.say('an answer not in the list', pg_temp.refused($$SELECT public.car_fact_set(ARRAY[pg_temp.id(11)], 'gearbox', 'rocket')$$), 'Choose one of the answers in the list');
SELECT pg_temp.say('a fact nobody knows', pg_temp.refused($$SELECT public.car_fact_set(ARRAY[pg_temp.id(11)], 'nope', 'yes')$$), 'That question is not in the list');
SELECT pg_temp.say('a car that is gone', pg_temp.refused($$SELECT public.car_fact_set(ARRAY[pg_temp.id(999)], 'gearbox', 'cvt')$$), 'One of these cars is no longer in the catalogue');
SELECT pg_temp.say('a check with an unknown answer', pg_temp.refused($$SELECT public.condition_phrase_set('x y', 'car', '[{"fact":"gearbox","is":["rocket"]}]', 'owner')$$), 'That answer is not in the list');
SELECT pg_temp.say('a check with no answer', pg_temp.refused($$SELECT public.condition_phrase_set('x y', 'car', '[{"fact":"gearbox"}]', 'owner')$$), 'That answer is not in the list');

SELECT public.car_fact_set(ARRAY[pg_temp.id(14)], 'engine', ' 1GD-FTV ');
SELECT pg_temp.say('an engine code the owner types', pg_temp.cars(8, 'fits'), 'TURBO BLANK FAR');
-- Any screen that changes the first figure past the later one drops the later one.
UPDATE public.maintenance_task_templates SET interval_months = 72 WHERE id = pg_temp.id(309);
SELECT pg_temp.say('still a range', (SELECT interval_months_max::text FROM public.maintenance_task_templates WHERE id = pg_temp.id(309)), '84');
UPDATE public.maintenance_task_templates SET interval_months = 96 WHERE id = pg_temp.id(309);
SELECT pg_temp.say('no range left', (SELECT interval_months_max::text FROM public.maintenance_task_templates WHERE id = pg_temp.id(309)), NULL);
UPDATE public.maintenance_task_templates SET interval_months = 60, interval_months_max = 84 WHERE id = pg_temp.id(309);

-- Ranges: both ends kept, the earlier one is when it is due.
SELECT pg_temp.say('5 to 7 years as a guide', (SELECT concat_ws(' ', interval_months, interval_months_max, interval_is_guide) FROM public.maintenance_task_templates WHERE id = pg_temp.id(309)) || ' ' || pg_temp.due(11, 6), '60 84 t 60 months');
SELECT pg_temp.say('the other family has it whole', (SELECT concat_ws(' ', interval_months, interval_months_max, interval_is_guide) FROM public.maintenance_task_templates WHERE manual_id = pg_temp.id(100) AND task_name = 'Brake hose' AND platform_id = pg_temp.id(2)), '60 84 t');

-- A plain line waits while the line beside it has words nobody explained, and only then.
CREATE FUNCTION pg_temp.line(p_rule int, p_part int, p_name text, p_remark text, p_km int, p_book int DEFAULT 100, p_status text DEFAULT 'active') RETURNS void LANGUAGE sql AS $f$
  INSERT INTO public.maintenance_task_templates (id, task_name, applies_to, task_code, template_scope, platform_id, component_id, interval_km, status, source_type, confidence, manual_id, evidence_page, evidence_url, applicable_vehicle_classes, verified_at)
  VALUES (pg_temp.id(300 + p_rule), p_name || COALESCE(' (' || p_remark || ')', ''), p_remark, 'cond-' || p_rule, 'platform', pg_temp.id(1), pg_temp.id(200 + p_part), p_km, p_status, 'maker_manual', 'likely', pg_temp.id(p_book), 2, 'r2:private/x', ARRAY['car'], now() + p_rule * interval '1 second') $f$;
SELECT pg_temp.line(20, 9, 'Hub grease', NULL, 100000), pg_temp.line(21, 9, 'Hub grease', 'Tow kit', 50000, 100, 'draft');
SELECT pg_temp.say('the plain line waits for the words beside it', pg_temp.cars(20, 'fits') || ' / ' || pg_temp.cars(20, 'ask'), 'none / TURBO?phrase:Tow kit PLAIN?phrase:Tow kit BOTH?phrase:Tow kit BLANK?phrase:Tow kit FAR?phrase:Tow kit');
SELECT public.condition_phrase_set('Tow kit', 'car', '[{"fact":"tow_kit","is":["yes"]}]', 'owner', NULL, '{"key":"tow_kit","name":"Tow kit","question":"Does it have a tow kit?"}');
SELECT public.car_fact_set(ARRAY[pg_temp.id(11)], 'tow_kit', 'no');
SELECT pg_temp.say('and is sorted with them', pg_temp.cars(20, 'fits') || ' ' || pg_temp.due(11, 9), 'TURBO 100000');
-- Taking an explanation back: it waits again, it is asked again, and not of Roam's own readers.
SELECT pg_temp.say('an explanation taken back', public.condition_phrase_clear('tow kit') || ' ' || pg_temp.due(11, 9), 'Tow kit nothing');
SELECT pg_temp.say('is asked again', (SELECT count(*) FILTER (WHERE p = 'all') || ' ' || count(*) FILTER (WHERE p = 'readers') FROM (
  SELECT 'all' AS p, printed FROM public.condition_phrases_unknown(100) UNION ALL SELECT 'readers', printed FROM public.condition_phrases_unknown(100, 2)) u WHERE printed = 'Tow kit'), '1 0');
-- A reader that is down: no try is used, and the wording rests for an hour. The owner still sees it.
SELECT pg_temp.line(22, 9, 'Hub grease', 'Roof rack', 60000, 100, 'draft');
CREATE FUNCTION pg_temp.rack() RETURNS text LANGUAGE sql AS $f$ SELECT (SELECT count(*) FROM public.condition_phrases_unknown(100) WHERE printed = 'Roof rack') || ' ' || (SELECT count(*) FROM public.condition_phrases_unknown(100, 2) WHERE printed = 'Roof rack') $f$;
SELECT pg_temp.say('a new wording is for the readers', pg_temp.rack(), '1 1');
SELECT public.condition_phrase_tried('Roof rack', NULL, true);
SELECT pg_temp.say('a reader down leaves it alone', pg_temp.rack() || ' ' || (SELECT tries FROM public.condition_phrase_try WHERE key = 'roof rack'), '1 0 0');
UPDATE public.condition_phrase_try SET not_before = now() - interval '1 second' WHERE key = 'roof rack';
SELECT pg_temp.say('and an hour later it is read again', pg_temp.rack(), '1 1');
DELETE FROM public.maintenance_task_templates WHERE id = pg_temp.id(322);
SELECT pg_temp.say('only once', pg_temp.refused($$SELECT public.condition_phrase_clear('tow kit')$$), 'That wording is already waiting for an answer');
SELECT pg_temp.say('what Roam always knows stays', pg_temp.refused($$SELECT public.condition_phrase_clear('cvt')$$), 'That wording is already waiting for an answer');

-- The number of gears: asked only when the book prints another line for that part.
INSERT INTO public.maintenance_service_categories (id, kind, code, name, status) SELECT pg_temp.id(200 + n), 'component', 'COND_TEST_' || n, 'Condition test ' || n, 'active' FROM generate_series(10, 14) n;
INSERT INTO public.vehicle_catalog (id, make, model, chassis_code, transmission, drivetrain, engine_type, engine_code, production_start_year, platform_id, market)
SELECT pg_temp.id(n), 'CondMaker', 'One', code, gear, '2WD', 'Petrol', '1NR-VE', 2021, pg_temp.id(1), 'JP' FROM (VALUES (15, 'SIX', '6AT'), (16, 'FIVE', '5AT')) v(n, code, gear);
SELECT pg_temp.line(30, 10, 'Gear oil', '5AT', 40000);
SELECT pg_temp.say('one line for geared automatics is for all of them', pg_temp.cars(30, 'fits'), 'SIX FIVE');
SELECT pg_temp.line(31, 10, 'Gear oil', '6AT', 60000);
SELECT pg_temp.say('two lines go by the number of gears', concat_ws(' / ', pg_temp.cars(30, 'fits'), pg_temp.cars(31, 'fits'), pg_temp.cars(31, 'ask')), 'FIVE / SIX / BOTH?gearbox+gears BLANK?gearbox+gears');

-- Two books print the same words with other figures: they clash on approval, not silently once the words are explained.
INSERT INTO public.maintenance_manual (id, platform_id, market, make, model, title, file_key, file_sha256, page_count, page_from, page_to, status, doc_type)
VALUES (pg_temp.id(101), pg_temp.id(1), 'JP', 'CondMaker', 'One', 'The other booklet', 'manuals/cond2.pdf', repeat('8', 64), 8, 1, 8, 'waiting_check', 'schedule');
CREATE FUNCTION pg_temp.st(VARIADIC r int[]) RETURNS text LANGUAGE sql AS $f$ SELECT string_agg(t.status, ' ' ORDER BY t.id) FROM public.maintenance_task_templates t WHERE t.id IN (SELECT pg_temp.id(300 + x) FROM unnest(r) x) $f$;
SELECT pg_temp.line(40, 11, 'Rail grease', 'Crawler kit', 20000), pg_temp.line(41, 11, 'Rail grease', 'Crawler kit', 40000, 101);
SELECT pg_temp.say('the same words in two books', pg_temp.st(40, 41) || ' ' || (SELECT count(*) FROM public.maintenance_rule_conflict WHERE component_id = pg_temp.id(211) AND status = 'open'), 'active needs_checking 1');
SELECT pg_temp.line(42, 12, 'Rod grease', 'With LSD', 20000, 100, 'draft'), pg_temp.line(43, 12, 'Rod grease', 'Without LSD', 40000, 101, 'draft');
SELECT public.maintenance_manual_approve(pg_temp.id(b), ARRAY[pg_temp.id(r)], NULL) FROM (VALUES (100, 342), (101, 343)) v(b, r);
SELECT pg_temp.say('lines for different cars do not clash while they wait', pg_temp.st(42, 43), 'active active');
-- A changed answer can bring a line back beside one that took its place.
SELECT pg_temp.line(45, 13, 'Cam grease', 'Crane kit', 20000), pg_temp.line(46, 13, 'Cam grease', 'Hoist', 40000, 101);
SELECT pg_temp.say('two unknown wordings cannot be compared', pg_temp.st(45, 46), 'active active');
SELECT public.condition_phrase_set('Crane kit', 'words', NULL, 'owner');
SELECT pg_temp.say('one of them explained', pg_temp.st(45, 46), 'active active');
SELECT public.condition_phrase_set('Hoist', 'words', NULL, 'owner');
SELECT pg_temp.say('both explained: they clash now', pg_temp.st(45, 46) || ' ' || (SELECT count(*) FROM public.maintenance_rule_conflict WHERE component_id = pg_temp.id(213) AND status = 'open'), 'active needs_checking 1');

-- Undoing a run of the final check puts the whole range back; a copy for other years keeps it.
SELECT pg_temp.line(50, 14, 'Seal', NULL, 20000, 101, 'draft');
UPDATE public.maintenance_task_templates SET interval_months = 60, interval_months_max = 84, interval_is_guide = true WHERE id = pg_temp.id(350);
INSERT INTO public.mm_final_log (run_id, mode, manual_id, spec_id, action, rule, before, after)
SELECT pg_temp.id(900), 'on', pg_temp.id(101), pg_temp.id(350), 'fix', 'rule_fix', public.mm_final_rule_fix(pg_temp.id(350), '{"interval_months_max": 120, "interval_is_guide": false}'), '{}';
SELECT pg_temp.say('a fix to a range', (SELECT concat_ws(' ', interval_months, interval_months_max, interval_is_guide) FROM public.maintenance_task_templates WHERE id = pg_temp.id(350)), '60 120 f');
SELECT public.mm_final_rule_undo(pg_temp.id(900));
SELECT pg_temp.say('undone', (SELECT concat_ws(' ', interval_months, interval_months_max, interval_is_guide) FROM public.maintenance_task_templates WHERE id = pg_temp.id(350)), '60 84 t');

-- Nobody signed in to an app reads or writes any of it.
SELECT pg_temp.say('closed to the apps', (SELECT string_agg(r || ':' || t, ' ') FROM unnest(ARRAY['anon', 'authenticated']) r, unnest(ARRAY['car_fact', 'car_fact_kind', 'condition_phrase']) t WHERE has_table_privilege(r, 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE')), NULL);
SELECT pg_temp.say('and the functions', (SELECT string_agg(p.proname, ' ') FROM pg_proc p WHERE p.proname IN ('car_fact_set', 'condition_phrase_set', 'mm_waiting_lines', 'condition_phrases_unknown', 'condition_phrase_clear', 'mm_rules_changed', 'mm_lines_may_meet', 'mm_rule_verdict', 'car_fact_values')
  AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))), NULL);
-- A wording waiting for the two readers wakes the worker, only with the switch on.
SELECT pg_temp.say('the worker is woken for a wording', (pg_get_functiondef('private.invoke_maintenance_manual_worker()'::regprocedure) ~ 'condition_phrases_unknown')::text, 'true');
SELECT 'conditions are data: all checks passed' AS result;
ROLLBACK;
