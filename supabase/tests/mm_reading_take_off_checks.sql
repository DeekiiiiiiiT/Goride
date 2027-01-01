-- Taking a reading off a car: the car must be left as if that book had never written it.
-- Fixture data only; the approval, the removal and the undo are the real functions. Rolls back.
-- Run with psql -v ON_ERROR_STOP=1 -f supabase/tests/mm_reading_take_off_checks.sql
BEGIN;

INSERT INTO public.vehicle_platform (id, code, maker, label)
VALUES ('0ff00001-0000-4000-8000-000000000001', 'TAKEOFF-FAMILY', 'TakeOff', 'Take off family');

INSERT INTO public.maintenance_manual (id, platform_id, market, make, model, title, file_key, file_sha256, page_count, page_from, page_to, status, doc_type)
SELECT ('0ff00001-0000-4000-8000-00000000010' || n)::uuid, '0ff00001-0000-4000-8000-000000000001', 'JP', 'TakeOff', 'Take Off',
       'Take off book ' || n, 'manuals/takeoff-' || n || '.pdf', repeat(n::text, 64), 300 + n, 1, 300 + n, 'waiting_check', 'owners_manual'
FROM generate_series(1, 3) n;

CREATE FUNCTION pg_temp.car() RETURNS uuid LANGUAGE sql AS $f$
  INSERT INTO public.vehicle_catalog (make, model, chassis_code, production_start_year, production_end_year, platform_id, market)
  VALUES ('TakeOff', 'Take Off', 'TO-' || left(gen_random_uuid()::text, 8), 2016, 2020, '0ff00001-0000-4000-8000-000000000001', 'JP')
  RETURNING id;
$f$;

-- One value of book n, approved on one car by the real writer. Its page is 10 x the book's number.
CREATE FUNCTION pg_temp.put(p_book int, p_car uuid, p_kind text, p_key text, p_value jsonb, p_applies text DEFAULT NULL, p_run uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql AS $f$
DECLARE v_id uuid; v_why text;
BEGIN
  INSERT INTO public.maintenance_manual_spec_row (manual_id, evidence_page, kind, key, value, applies_to, version_ids)
  VALUES (('0ff00001-0000-4000-8000-00000000010' || p_book)::uuid, p_book * 10, p_kind, p_key, p_value || jsonb_build_object('check_car', p_car), p_applies, ARRAY[p_car])
  RETURNING id INTO v_id;
  SELECT refused_reason INTO v_why FROM public.maintenance_manual_spec_approve(v_id, NULL, NULL, CASE WHEN p_run IS NOT NULL THEN 'check' END, p_run);
  IF v_why IS NOT NULL THEN RAISE EXCEPTION 'the fixture value was refused: %', v_why; END IF;
  RETURN v_id;
END;
$f$;

CREATE FUNCTION pg_temp.off(p_spec uuid, p_car uuid) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF (SELECT removed FROM private.mm_wrong_car_remove_book(p_spec, p_car, 'check', NULL)) IS NOT TRUE THEN
    RAISE EXCEPTION 'the removal did not run';
  END IF;
END;
$f$;

-- What the car shows: the reading, its book's number (- = no book), its page.
CREATE FUNCTION pg_temp.bulb(p_car uuid) RETURNS text LANGUAGE sql AS $f$
  SELECT COALESCE((SELECT string_agg(concat_ws(' ', NULLIF(b.bulb_ref, ''), b.wattage_w || ' W', CASE WHEN b.is_led THEN 'led' END,
    'book ' || COALESCE(right(b.manual_id::text, 1), '-'), 'page ' || COALESCE(b.evidence_page::text, '-')), ', ')
    FROM public.vehicle_bulb b WHERE b.vehicle_catalog_id = p_car), 'nothing');
$f$;
CREATE FUNCTION pg_temp.tyre(p_car uuid) RETURNS text LANGUAGE sql AS $f$
  SELECT COALESCE((SELECT string_agg(concat_ws(' ', t.size, t.pressure_kpa || ' kPa',
    'book ' || COALESCE(right(t.manual_id::text, 1), '-'), 'page ' || COALESCE(t.evidence_page::text, '-')), ', ' ORDER BY t.size)
    FROM public.vehicle_tyre t WHERE t.vehicle_catalog_id = p_car), 'nothing');
$f$;
CREATE FUNCTION pg_temp.spec(p_car uuid, p_key text) RETURNS text LANGUAGE sql AS $f$
  SELECT COALESCE((SELECT concat_ws(' ', s.value, s.trust, 'book ' || COALESCE(substring(s.evidence_url FROM 'takeoff-(\d)'), '-'))
    FROM public.catalog_spec_value s WHERE s.scope = 'variant' AND s.vehicle_catalog_id = p_car AND s.spec_key = p_key), 'nothing');
$f$;
CREATE FUNCTION pg_temp.opt(p_car uuid) RETURNS text LANGUAGE sql AS $f$
  SELECT COALESCE((SELECT string_agg(concat_ws(' ', s.value, s.trust, 'book ' || COALESCE(substring(s.evidence_url FROM 'takeoff-(\d)'), '-')), ', ')
    FROM public.catalog_spec_value_option s WHERE s.vehicle_catalog_id = p_car), 'nothing');
$f$;

CREATE TEMP TABLE result (n int GENERATED ALWAYS AS IDENTITY, what text, want text, got text);
CREATE FUNCTION pg_temp.same(p_what text, p_got text, p_want text) RETURNS void LANGUAGE sql AS $f$
  INSERT INTO result (what, want, got) VALUES (p_what, p_want, COALESCE(p_got, 'null'));
$f$;

DO $do$
DECLARE
  c uuid; a uuid; b uuid; d uuid; v_run uuid; u record;
  h4 CONSTANT jsonb := '{"bulb_ref":"H4","wattage_w":"60/55"}';
  h11 CONSTANT jsonb := '{"bulb_ref":"H11","wattage_w":"55"}';
  led CONSTANT jsonb := '{"is_led":true}';
  t230 CONSTANT jsonb := '{"size":"235/40R19","pressure_kpa":"230"}';
  lamp CONSTANT text := 'headlamp_low_beam';
BEGIN
  -- Lamps: three books, one reading.
  c := pg_temp.car(); a := pg_temp.put(1, c, 'bulb', lamp, h4); b := pg_temp.put(2, c, 'bulb', lamp, h4); d := pg_temp.put(3, c, 'bulb', lamp, h4);
  PERFORM pg_temp.off(d, c); PERFORM pg_temp.same('lamp: newest off, the next book has it', pg_temp.bulb(c), 'H4 60/55 W book 2 page 20');
  PERFORM pg_temp.off(b, c); PERFORM pg_temp.same('lamp: then the oldest book has it', pg_temp.bulb(c), 'H4 60/55 W book 1 page 10');
  PERFORM pg_temp.off(a, c); PERFORM pg_temp.same('lamp: all three off, newest first', pg_temp.bulb(c), 'nothing');

  c := pg_temp.car(); a := pg_temp.put(1, c, 'bulb', lamp, h4); b := pg_temp.put(2, c, 'bulb', lamp, h4); d := pg_temp.put(3, c, 'bulb', lamp, h4);
  PERFORM pg_temp.off(a, c); PERFORM pg_temp.same('lamp: oldest off, the newest keeps it', pg_temp.bulb(c), 'H4 60/55 W book 3 page 30');
  PERFORM pg_temp.off(b, c); PERFORM pg_temp.off(d, c); PERFORM pg_temp.same('lamp: all three off, oldest first', pg_temp.bulb(c), 'nothing');

  c := pg_temp.car(); a := pg_temp.put(1, c, 'bulb', lamp, h4); b := pg_temp.put(2, c, 'bulb', lamp, h11);
  PERFORM pg_temp.off(b, c); PERFORM pg_temp.same('lamp: two readings, the older comes back whole', pg_temp.bulb(c), 'H4 60/55 W book 1 page 10');
  c := pg_temp.car(); a := pg_temp.put(1, c, 'bulb', lamp, h4); b := pg_temp.put(2, c, 'bulb', lamp, h11);
  PERFORM pg_temp.off(a, c); PERFORM pg_temp.off(b, c); PERFORM pg_temp.same('lamp: a reading already taken off never comes back', pg_temp.bulb(c), 'nothing');

  c := pg_temp.car(); a := pg_temp.put(1, c, 'bulb', lamp, led); b := pg_temp.put(2, c, 'bulb', lamp, led);
  PERFORM pg_temp.off(b, c); PERFORM pg_temp.same('lamp: an LED with no number goes back to its book', pg_temp.bulb(c), 'led book 1 page 10');
  PERFORM pg_temp.off(a, c); PERFORM pg_temp.same('lamp: an LED with no number comes off', pg_temp.bulb(c), 'nothing');

  c := pg_temp.car(); INSERT INTO public.vehicle_bulb (vehicle_catalog_id, position, bulb_ref, wattage_w) VALUES (c, lamp, '', '21');
  a := pg_temp.put(1, c, 'bulb', lamp, h4); b := pg_temp.put(2, c, 'bulb', lamp, h11); PERFORM pg_temp.off(a, c); PERFORM pg_temp.off(b, c);
  PERFORM pg_temp.same('lamp: a person''s own reading comes back, with no book', pg_temp.bulb(c), '21 W book - page -');

  c := pg_temp.car(); a := pg_temp.put(1, c, 'bulb', lamp, h4); UPDATE public.vehicle_bulb SET bulb_ref = 'HB3', manual_id = NULL, evidence_page = NULL WHERE vehicle_catalog_id = c;
  PERFORM pg_temp.off(a, c); PERFORM pg_temp.same('lamp: a reading a person wrote since stays', pg_temp.bulb(c), 'HB3 60/55 W book - page -');

  -- Tyres, and the tyre size copied from them.
  c := pg_temp.car(); a := pg_temp.put(1, c, 'tyre', 'front', t230); b := pg_temp.put(2, c, 'tyre', 'front', t230);
  PERFORM pg_temp.off(b, c); PERFORM pg_temp.same('tyre: goes back to its book', pg_temp.tyre(c), '235/40R19 230 kPa book 1 page 10');
  PERFORM pg_temp.same('tyre: the copied size names that book', pg_temp.spec(c, 'front_tire_size'), '235/40R19 confirmed book 1');
  PERFORM pg_temp.off(a, c); PERFORM pg_temp.same('tyre: both off', pg_temp.tyre(c), 'nothing');
  PERFORM pg_temp.same('tyre: the copied size goes too', pg_temp.spec(c, 'front_tire_size'), 'nothing');
  PERFORM pg_temp.same('tyre: the car''s own size too', (SELECT front_tire_size FROM public.vehicle_catalog WHERE id = c), 'null');

  c := pg_temp.car(); a := pg_temp.put(1, c, 'tyre', 'front', t230); b := pg_temp.put(2, c, 'tyre', 'front', '{"size":"225/50R17","pressure_kpa":"240","is_optional":true}');
  PERFORM pg_temp.off(a, c); PERFORM pg_temp.same('tyre: another size stays', pg_temp.tyre(c), '225/50R17 240 kPa book 2 page 20');
  PERFORM pg_temp.same('tyre: the copied size follows the tyre left', pg_temp.spec(c, 'front_tire_size'), '225/50R17 confirmed book 2');
  PERFORM pg_temp.off(b, c); PERFORM pg_temp.same('tyre: a size already off never comes back', pg_temp.tyre(c), 'nothing');

  c := pg_temp.car(); INSERT INTO public.vehicle_tyre (vehicle_catalog_id, position, size, pressure_kpa) VALUES (c, 'front', '235/40R19', 250);
  a := pg_temp.put(1, c, 'tyre', 'front', t230); b := pg_temp.put(2, c, 'tyre', 'front', t230); PERFORM pg_temp.off(b, c); PERFORM pg_temp.off(a, c);
  PERFORM pg_temp.same('tyre: a person''s own pressure comes back, with no book', pg_temp.tyre(c), '235/40R19 250 kPa book - page -');
  PERFORM pg_temp.same('tyre: its copied size then needs checking', pg_temp.spec(c, 'front_tire_size'), '235/40R19 needs_checking book -');

  -- One size, one condition, two printed labels: each is its own reading.
  c := pg_temp.car(); a := pg_temp.put(1, c, 'tyre', 'rear', '{"size":"185/75R15","pressure_kpa":"450"}', 'Long van, light load'); b := pg_temp.put(1, c, 'tyre', 'rear', '{"size":"185/75R15","pressure_kpa":"525"}', 'Super long van, light load');
  PERFORM pg_temp.same('tyre: two labels are on the car', (SELECT count(DISTINCT label) || ' ' || count(DISTINCT condition_code) FROM public.vehicle_tyre WHERE vehicle_catalog_id = c), '2 1');
  PERFORM pg_temp.off(a, c); PERFORM pg_temp.same('tyre: one label off, the other stays', pg_temp.tyre(c), '185/75R15 525 kPa book 1 page 10');
  PERFORM pg_temp.off(b, c); PERFORM pg_temp.same('tyre: the other label''s pressure never comes back', pg_temp.tyre(c), 'nothing');

  c := pg_temp.car(); INSERT INTO public.vehicle_bulb (vehicle_catalog_id, position, bulb_ref, wattage_w) VALUES (c, lamp, 'W5W', '14V-1.4');
  a := pg_temp.put(1, c, 'bulb', lamp, h4); PERFORM pg_temp.off(a, c);
  PERFORM pg_temp.same('lamp: unusual watts stay watts', (SELECT bulb_ref || '|' || wattage_w FROM public.vehicle_bulb WHERE vehicle_catalog_id = c), 'W5W|14V-1.4');

  -- A named figure.
  c := pg_temp.car(); a := pg_temp.put(1, c, 'fluid', 'engine_oil_grade', '{"value":"0W-20"}'); b := pg_temp.put(2, c, 'fluid', 'engine_oil_grade', '{"value":"0W-20"}');
  PERFORM pg_temp.off(b, c); PERFORM pg_temp.same('figure: two books agree, the other keeps it', pg_temp.spec(c, 'engine_oil_grade'), '0W-20 confirmed book 1');
  PERFORM pg_temp.off(a, c); PERFORM pg_temp.same('figure: both off', pg_temp.spec(c, 'engine_oil_grade'), 'nothing');
  c := pg_temp.car(); a := pg_temp.put(1, c, 'fluid', 'engine_oil_grade', '{"value":"0W-20"}'); b := pg_temp.put(2, c, 'fluid', 'engine_oil_grade', '{"value":"0W-20"}');
  PERFORM pg_temp.off(a, c); PERFORM pg_temp.same('figure: the older book off, the newer keeps it', pg_temp.spec(c, 'engine_oil_grade'), '0W-20 confirmed book 2');
  c := pg_temp.car(); a := pg_temp.put(1, c, 'fluid', 'engine_oil_grade', '{"value":"0W-20"}'); b := pg_temp.put(2, c, 'fluid', 'engine_oil_grade', '{"value":"5W-30"}');
  PERFORM pg_temp.off(a, c); PERFORM pg_temp.off(b, c); PERFORM pg_temp.same('figure: one already off never comes back', pg_temp.spec(c, 'engine_oil_grade'), 'nothing');
  c := pg_temp.car();
  INSERT INTO public.catalog_spec_value (spec_key, scope, vehicle_catalog_id, value, trust, trust_route, evidence_url) VALUES ('engine_oil_grade', 'variant', c, '10W-30', 'confirmed', 'a', 'https://example.com/x');
  a := pg_temp.put(1, c, 'fluid', 'engine_oil_grade', '{"value":"0W-20"}'); PERFORM pg_temp.off(a, c);
  PERFORM pg_temp.same('figure: a person''s own comes back to check, with no book', pg_temp.spec(c, 'engine_oil_grade'), '10W-30 needs_checking book -');
  c := pg_temp.car(); a := pg_temp.put(1, c, 'fluid', 'engine_oil_grade', '{"value":"0W-20"}');
  UPDATE public.catalog_spec_value SET trust_route = 'a', evidence_url = 'https://example.com/y' WHERE vehicle_catalog_id = c AND spec_key = 'engine_oil_grade';
  PERFORM pg_temp.off(a, c); PERFORM pg_temp.same('figure: confirmed since from another source, it stays', pg_temp.spec(c, 'engine_oil_grade'), '0W-20 confirmed book -');

  -- A figure in the car's own column.
  c := pg_temp.car(); UPDATE public.vehicle_catalog SET engine_oil_capacity_l = 4.0 WHERE id = c;
  a := pg_temp.put(1, c, 'fluid', 'engine_oil_capacity_l', '{"value":"3.50","unit":"L"}'); b := pg_temp.put(2, c, 'fluid', 'engine_oil_capacity_l', '{"value":"3.7","unit":"L"}');
  PERFORM pg_temp.off(b, c); PERFORM pg_temp.same('column: the older book''s figure is back with its stamp', pg_temp.spec(c, 'engine_oil_capacity_l'), '3.50 confirmed book 1');
  PERFORM pg_temp.same('column: and on the car', (SELECT trim_scale(engine_oil_capacity_l)::text FROM public.vehicle_catalog WHERE id = c), '3.5');
  PERFORM pg_temp.off(a, c); PERFORM pg_temp.same('column: what the car had before the books', (SELECT trim_scale(engine_oil_capacity_l)::text FROM public.vehicle_catalog WHERE id = c), '4');
  PERFORM pg_temp.same('column: no stamp left', pg_temp.spec(c, 'engine_oil_capacity_l'), 'nothing');

  -- An option figure.
  c := pg_temp.car(); a := pg_temp.put(1, c, 'fluid', 'washer_capacity_l', '{"value":"2.3","unit":"L"}', 'With rear wiper'); b := pg_temp.put(2, c, 'fluid', 'washer_capacity_l', '{"value":"2.3","unit":"L"}', 'With rear wiper');
  PERFORM pg_temp.off(b, c); PERFORM pg_temp.same('option: goes back to its book', pg_temp.opt(c), '2.3 confirmed book 1');
  PERFORM pg_temp.off(a, c); PERFORM pg_temp.same('option: both off', pg_temp.opt(c), 'nothing');

  -- The other remover: the value's own words exclude the car. It only acts when they do.
  c := pg_temp.car(); a := pg_temp.put(1, c, 'fluid', 'differential_oil_grade', '{"value":"GL-5"}', 'Rear differential, LSD, FR');
  PERFORM pg_temp.same('words: a car they allow is left alone', (SELECT removed::text FROM private.mm_wrong_car_remove(a, c, NULL)), 'false');
  UPDATE public.vehicle_catalog SET drivetrain = '4WD' WHERE id = c;
  PERFORM pg_temp.same('words: a car they exclude comes off', (SELECT removed::text FROM private.mm_wrong_car_remove(a, c, NULL)), 'true');
  PERFORM pg_temp.same('words: and holds nothing', pg_temp.opt(c) || ', ' || pg_temp.spec(c, 'differential_oil_grade'), 'nothing, nothing');

  -- The undo of a whole run: two books of the run, one book from before it.
  c := pg_temp.car(); a := pg_temp.put(1, c, 'bulb', lamp, h4);
  v_run := public.mm_decide_run_start('apply', 'manual', '0ff00001-0000-4000-8000-000000000102', NULL);
  b := pg_temp.put(2, c, 'bulb', lamp, h11, NULL, v_run); d := pg_temp.put(3, c, 'bulb', lamp, h11, NULL, v_run);
  SELECT * INTO u FROM public.mm_decide_undo(v_run, NULL);
  PERFORM pg_temp.same('undo: the book from before the run has the lamp', pg_temp.bulb(c), 'H4 60/55 W book 1 page 10');
  PERFORM pg_temp.same('undo: both values wait again', (SELECT string_agg(DISTINCT status || ' ' || cardinality(version_ids), ',') FROM public.maintenance_manual_spec_row WHERE id IN (b, d)), 'draft 1');
  PERFORM pg_temp.same('undo: its counts', u.rows_returned || ' ' || u.values_restored || ' ' || u.values_kept, '2 1 0');

  c := pg_temp.car();
  v_run := public.mm_decide_run_start('apply', 'manual', '0ff00001-0000-4000-8000-000000000102', NULL);
  a := pg_temp.put(1, c, 'bulb', lamp, h4, NULL, v_run); b := pg_temp.put(2, c, 'bulb', lamp, h11);
  SELECT * INTO u FROM public.mm_decide_undo(v_run, NULL);
  PERFORM pg_temp.same('undo: a newer book''s lamp stays', pg_temp.bulb(c), 'H11 55 W book 2 page 20');
  PERFORM pg_temp.same('undo: and is counted as kept', u.rows_returned || ' ' || u.values_restored || ' ' || u.values_kept, '1 0 1');
END;
$do$;

SELECT n, CASE WHEN got = want THEN 'PASS' ELSE 'FAIL' END AS result, what, CASE WHEN got <> want THEN 'wanted ' || want || ', got ' || got END AS why FROM result ORDER BY n;
DO $do$
DECLARE v_bad int; v_all int;
BEGIN
  SELECT count(*) FILTER (WHERE got <> want), count(*) INTO v_bad, v_all FROM result;
  IF v_bad > 0 THEN RAISE EXCEPTION '% of % reading take-off checks failed', v_bad, v_all; END IF;
  RAISE NOTICE 'PASS: % reading take-off checks', v_all;
END;
$do$;
ROLLBACK;
