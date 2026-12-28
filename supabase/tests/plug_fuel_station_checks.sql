-- Roam Plug prices need two different people; fill readings go after 30 days. Rolls back. Run after migrations.
-- docs/plans/plug-fuel-station.md scenarios 14-20.
BEGIN;
INSERT INTO places.place (id, place_type, name, lat, lng, status, pin_state) VALUES ('pf-st', 'gas_station', 'PF Station', 18.40000, -77.90000, 'verified', 'confirmed');
INSERT INTO fuel.refinery_price (refinery_id, product_code, effective_date, price_jmd, source)
SELECT r.id, 'gasolene_87', current_date, 150, 'manual' FROM fuel.refinery r
WHERE r.is_benchmark AND coalesce(places.latest_petrojam_date(), '2000-01-01') < current_date - 6;

CREATE FUNCTION pg_temp.plug(p_who text, p_price numeric, p_grade text, p_fleet boolean DEFAULT false, p_days int DEFAULT 0) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  INSERT INTO places.plug_price_report (fuel_log_id, reporter_hash, place_id, grade, grade_source, litres, amount, station_match, reported_at, also_fleet)
  VALUES (gen_random_uuid(), p_who, 'pf-st', p_grade, 'vehicle_locked', 10, p_price * 10, 'auto', now() - make_interval(days => p_days), p_fleet) RETURNING id INTO v;
  -- The engine's own reasons (big change, bounds) have their own checks: here every report is a good one.
  UPDATE places.price_report_check SET status = 'accepted', reasons = '{}', weight = 1 WHERE source = 'plug' AND report_id = v;
  PERFORM places.price_engine_publish('pf-st', p_grade);
  RETURN v;
END $$;
CREATE FUNCTION pg_temp.fleet(p_driver text, p_price numeric, p_grade text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  INSERT INTO places.fleet_price_report (fuel_entry_id, organization_id, driver_id, place_id, grade, grade_source, litres, amount, reported_at)
  VALUES (gen_random_uuid()::text, 'pf-org', p_driver, 'pf-st', p_grade, 'fill', 10, p_price * 10, now()) RETURNING id INTO v;
  UPDATE places.price_report_check SET status = 'accepted', reasons = '{}', weight = 1 WHERE source = 'fleet' AND report_id = v;
  PERFORM places.price_engine_publish('pf-st', p_grade);
  RETURN v;
END $$;
CREATE FUNCTION pg_temp.price(p_grade text) RETURNS numeric LANGUAGE sql AS $$ SELECT round(price_per_litre, 2) FROM places.price_current WHERE place_id = 'pf-st' AND grade = p_grade $$;

DO $$
DECLARE v uuid; w uuid; u uuid; n int;
BEGIN
  -- 14. One person, once or three times: not public.
  v := pg_temp.plug('one', 200, 'e10_87');
  IF pg_temp.price('e10_87') IS NOT NULL THEN RAISE EXCEPTION '14: one person made a price public'; END IF;
  PERFORM pg_temp.plug('one', 200, 'e10_87', false, 1); PERFORM pg_temp.plug('one', 201, 'e10_87', false, 2);
  IF pg_temp.price('e10_87') IS NOT NULL THEN RAISE EXCEPTION '14: the same person three times made a price public'; END IF;
  -- 15. A second person who doesn't agree: still not. One who does: public.
  PERFORM pg_temp.plug('two', 240, 'e10_87');
  IF pg_temp.price('e10_87') IS NOT NULL THEN RAISE EXCEPTION '15: two people who disagree made a price public'; END IF;
  w := pg_temp.plug('three', 202, 'e10_87');
  IF pg_temp.price('e10_87') IS NULL OR pg_temp.price('e10_87') NOT BETWEEN 200 AND 202 THEN RAISE EXCEPTION '15: two who agree gave %', pg_temp.price('e10_87'); END IF;
  IF NOT places.price_report_counts('plug', v) OR NOT places.price_report_counts('plug', w) THEN RAISE EXCEPTION '15: agreeing reports don''t count'; END IF;
  -- 19. The second person takes theirs back: the first one stops counting.
  DELETE FROM places.plug_price_report WHERE id = w;
  IF places.price_report_counts('plug', v) THEN RAISE EXCEPTION '19: a report counts with nobody left to agree'; END IF;

  IF EXISTS (SELECT 1 FROM places.price_current WHERE place_id = 'pf-st' AND grade = 'e10_87' AND places.price_is_live(valid_until, outdated)) THEN RAISE EXCEPTION '19: one person''s price is still live'; END IF;

  -- 16. The same person in both apps is not two people. Someone who drives for nobody is a second person.
  v := pg_temp.plug('driver', 210, 'e10_90', true);
  PERFORM pg_temp.fleet('d1', 210, 'e10_90');
  IF places.price_report_counts('plug', v) THEN RAISE EXCEPTION '16: a driver backed up their own price'; END IF;
  w := pg_temp.plug('walker', 211, 'e10_90', false);
  IF NOT places.price_report_counts('plug', w) OR NOT places.price_report_counts('plug', v) THEN RAISE EXCEPTION '16: a different person did not count'; END IF;

  -- 17. A Fleet price alone is public, as before.
  PERFORM pg_temp.fleet('d2', 190, 'diesel');
  IF pg_temp.price('diesel') IS DISTINCT FROM 190 THEN RAISE EXCEPTION '17: a Fleet price alone gave %', pg_temp.price('diesel'); END IF;

  -- 18. Staff approve one Plug price by hand.
  v := pg_temp.plug('four', 195, 'ulsd');
  IF pg_temp.price('ulsd') IS NOT NULL THEN RAISE EXCEPTION '18: public before it was approved'; END IF;
  PERFORM places.price_engine_review('plug', v, 'approved', 'test', null);
  IF pg_temp.price('ulsd') IS DISTINCT FROM 195 THEN RAISE EXCEPTION '18: approved, and gave %', pg_temp.price('ulsd'); END IF;

  -- 19, 20. Readings go with the fill, and after 30 days; only the server can read them.
  u := gen_random_uuid(); v := gen_random_uuid();
  INSERT INTO auth.users (id, email) VALUES (u, 'pf-test@local.test');
  INSERT INTO explorer.profile (user_id) VALUES (u) ON CONFLICT DO NOTHING;
  INSERT INTO explorer.user_vehicle (id, user_id, year, make, model) VALUES (v, u, 2020, 'Toyota', 'Roomy');
  FOR n IN 1..3 LOOP
    INSERT INTO explorer.fuel_log (id, user_id, vehicle_id, litres, amount, client_id) VALUES (('00000000-0000-4000-8000-00000000f00' || n)::uuid, u, v, 10, 2000, 'pf' || n);
    INSERT INTO explorer.fuel_gps (fuel_log_id, user_id, readings, created_at) VALUES (('00000000-0000-4000-8000-00000000f00' || n)::uuid, u, '{}', now() - make_interval(days => 20 + n * 5 - CASE n WHEN 2 THEN 1 ELSE 0 END));
  END LOOP;
  PERFORM explorer.fuel_gps_tidy();
  SELECT count(*) INTO n FROM explorer.fuel_gps WHERE user_id = u;
  IF n <> 2 THEN RAISE EXCEPTION '20: % readings left, expected the 2 younger than 30 days', n; END IF;
  PERFORM explorer.drop_fuel(u, '00000000-0000-4000-8000-00000000f001');
  SELECT count(*) INTO n FROM explorer.fuel_gps WHERE user_id = u;
  IF n <> 1 THEN RAISE EXCEPTION '19: readings outlived their fill'; END IF;
  IF has_table_privilege('authenticated', 'explorer.fuel_gps', 'select') OR has_table_privilege('anon', 'explorer.fuel_gps', 'select') THEN RAISE EXCEPTION '20: readings can be read from an app'; END IF;
  IF has_function_privilege('authenticated', 'explorer.drives_for_fleet(uuid)', 'execute') OR has_function_privilege('authenticated', 'places.price_report_counts(text, uuid)', 'execute') THEN RAISE EXCEPTION 'an app can call a server function'; END IF;

  -- Someone who drives for a company is known by their sign-in.
  IF explorer.drives_for_fleet(u) THEN RAISE EXCEPTION 'nobody''s driver was called one'; END IF;
  INSERT INTO fleet.drivers (id, legacy_kv_id, user_id) VALUES ('pf-driver', 'pf-driver', u::text);
  IF NOT explorer.drives_for_fleet(u) THEN RAISE EXCEPTION 'a driver was not known'; END IF;
END $$;
ROLLBACK;
