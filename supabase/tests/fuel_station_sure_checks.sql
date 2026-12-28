-- Fuel stations only when sure: good fills confirm a pin where it is, several good fills with no
-- station open one check, and readings go after 30 days. Rolls back. Run after migrations.
BEGIN;

INSERT INTO places.place (id, place_type, name, lat, lng, status, pin_state) VALUES
  ('fs-near', 'gas_station', 'FS Near', 18.40000, -77.90000, 'verified', 'unchecked'),
  ('fs-off', 'gas_station', 'FS Off', 18.45000, -77.90000, 'verified', 'unchecked'),
  ('fs-few', 'gas_station', 'FS Few', 18.50000, -77.90000, 'verified', 'unchecked'),
  ('fs-pend', 'gas_station', 'FS Pending', 18.55000, -77.90000, 'pending', 'unchecked');

-- 10 days of sure fills 11 m from fs-near, 60 m from fs-off, and 9 days at fs-few. No station on any.
INSERT INTO fleet.fill_gps (capture_id, ref_id, organization_id, filled_on, lat, lng, accuracy_m)
SELECT gen_random_uuid(), 'fs-n' || i, 'fs-org', current_date - i, 18.40010, -77.90000, 5 FROM generate_series(1, 10) i
UNION ALL SELECT gen_random_uuid(), 'fs-o' || i, 'fs-org', current_date - i, 18.45054, -77.90000, 5 FROM generate_series(1, 10) i
UNION ALL SELECT gen_random_uuid(), 'fs-f' || i, 'fs-org', current_date - i, 18.50010, -77.90000, 5 FROM generate_series(1, 9) i
-- A spot with no station (3 days), one with 3 fills in 1 day, and a pending station.
UNION ALL SELECT gen_random_uuid(), 'fs-new' || i, 'fs-org', current_date - i, 18.60000, -77.90000, 5 FROM generate_series(1, 3) i
UNION ALL SELECT gen_random_uuid(), 'fs-day' || i, 'fs-org', current_date - 1, 18.65000, -77.90000, 5 FROM generate_series(1, 3) i
UNION ALL SELECT gen_random_uuid(), 'fs-p' || i, 'fs-org', current_date - i, 18.55005, -77.90000, 5 FROM generate_series(1, 3) i;

-- A tenth fill at fs-few, seen in the cash record, the fuel log and the readings: still one fill.
INSERT INTO fleet.fill_gps (capture_id, ref_id, organization_id, filled_on, lat, lng, accuracy_m)
VALUES ('5130cded-7d97-4d0f-9c85-88ce28abcbf1', 'fs-dup', 'fs-org', current_date - 1, 18.50010, -77.90000, 5);
INSERT INTO fleet.fuel_entries (id, organization_id, legacy_kv_id, date, payload_json)
VALUES ('fs-dup-log', 'fs-org', 'fs-dup-log', current_date - 1, jsonb_build_object('date', to_char(current_date - 1, 'YYYY-MM-DD'), 'matchedStationId', 'fs-few', 'transactionId', 'fs-dup',
  'metadata', jsonb_build_object('captureId', '5130CDED-7d97-4d0f-9c85-88ce28abcbf1', 'locationMetadata', jsonb_build_object('lat', 18.5001, 'lng', -77.9, 'accuracy', 5))));

INSERT INTO fleet.fill_gps (capture_id, ref_id, user_id, filled_on, why, readings, created_at)
VALUES (gen_random_uuid(), 'fs-old', gen_random_uuid(), current_date - 40, 'few', '{"readings":[]}', now() - interval '31 days'),
       (gen_random_uuid(), 'fs-young', gen_random_uuid(), current_date - 5, 'few', '{"readings":[]}', now() - interval '29 days');

DO $$
DECLARE
  n int;
  s record;
BEGIN
  SELECT * INTO s FROM places.good_fill_middles(true, 1) WHERE station_id = 'fs-few';
  IF s.fills <> 10 OR s.days <> 9 THEN RAISE EXCEPTION 'fs-few: % fills on % days, expected 10 on 9', s.fills, s.days; END IF;

  -- 1. Only the pin with 10 good days close to it is confirmed, and nothing moves.
  PERFORM places.confirm_pins_in_place();
  IF (SELECT pin_state FROM places.place WHERE id = 'fs-near') <> 'confirmed' THEN RAISE EXCEPTION 'fs-near was not confirmed'; END IF;
  IF (SELECT lat FROM places.place WHERE id = 'fs-near') <> 18.4 THEN RAISE EXCEPTION 'a pin moved'; END IF;
  IF (SELECT pin_state FROM places.place WHERE id = 'fs-off') <> 'unchecked' THEN RAISE EXCEPTION 'a pin 60 m off was confirmed'; END IF;
  IF (SELECT pin_state FROM places.place WHERE id = 'fs-few') <> 'unchecked' THEN RAISE EXCEPTION '9 days confirmed a pin'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fleet_station_pin_suggestions() WHERE station_id = 'fs-off') THEN RAISE EXCEPTION 'the pin 60 m off is not suggested'; END IF;

  -- 2. New stations: one check for the empty spot, one for the pending station; asking again adds none.
  PERFORM places.open_new_station_checks();
  PERFORM places.open_new_station_checks();
  SELECT count(*) INTO n FROM places.station_check WHERE status = 'open' AND place_id IS NULL AND abs(lat - 18.6) < 0.0005 AND abs(lng + 77.9) < 0.0005;
  IF n <> 1 THEN RAISE EXCEPTION '% checks for the new spot, expected 1', n; END IF;
  SELECT count(*) INTO n FROM places.station_check WHERE status = 'open' AND place_id = 'fs-pend';
  IF n <> 1 THEN RAISE EXCEPTION '% checks for the pending station, expected 1', n; END IF;
  IF EXISTS (SELECT 1 FROM places.station_check WHERE abs(lat - 18.65) < 0.0005 AND abs(lng + 77.9) < 0.0005) THEN RAISE EXCEPTION 'three fills in one day opened a check'; END IF;

  -- 3. Once Roam answers a spot it is never asked again.
  PERFORM places.resolve_station_check((SELECT id FROM places.station_check WHERE status = 'open' AND place_id IS NULL AND abs(lat - 18.6) < 0.0005 AND abs(lng + 77.9) < 0.0005), 'not_a_station', null, 'test', 'test');
  PERFORM places.open_new_station_checks();
  IF EXISTS (SELECT 1 FROM places.station_check WHERE status = 'open' AND abs(lat - 18.6) < 0.0005 AND abs(lng + 77.9) < 0.0005) THEN RAISE EXCEPTION 'an answered spot was asked again'; END IF;

  -- A check the system closed on 28 Dec answered nothing: the spot can still be asked about.
  UPDATE places.station_check SET resolved_by = 'system' WHERE status = 'closed' AND abs(lat - 18.6) < 0.0005 AND abs(lng + 77.9) < 0.0005;
  PERFORM places.open_new_station_checks();
  IF NOT EXISTS (SELECT 1 FROM places.station_check WHERE status = 'open' AND abs(lat - 18.6) < 0.0005 AND abs(lng + 77.9) < 0.0005) THEN RAISE EXCEPTION 'a spot the system closed is never asked about'; END IF;

  -- 4. Readings and the person go after 30 days, not before.
  PERFORM fleet.fill_gps_tidy();
  IF EXISTS (SELECT 1 FROM fleet.fill_gps WHERE ref_id = 'fs-old' AND (readings IS NOT NULL OR user_id IS NOT NULL)) THEN RAISE EXCEPTION 'old readings were kept'; END IF;
  IF NOT EXISTS (SELECT 1 FROM fleet.fill_gps WHERE ref_id = 'fs-young' AND readings IS NOT NULL) THEN RAISE EXCEPTION 'readings went too early'; END IF;

  -- A fill sent twice is kept once; a deleted account's readings go.
  PERFORM public.fleet_keep_fill_gps(jsonb_build_object('capture_id', 'a7e50009-0000-4000-8000-000000000001', 'ref_id', 'fs-keep', 'organization_id', 'fs-org',
    'user_id', 'a7e50009-0000-4000-8000-000000000002', 'filled_on', current_date, 'lat', null, 'lng', null, 'accuracy_m', null, 'why', v, 'readings', null, 'photo_key', null))
  FROM unnest(ARRAY['thin', 'apart']) v;
  IF (SELECT string_agg(why, ',') FROM fleet.fill_gps WHERE ref_id = 'fs-keep' AND readings IS NULL AND created_at IS NOT NULL) IS DISTINCT FROM 'thin' THEN RAISE EXCEPTION 'a re-sent fill was not kept once'; END IF;
  PERFORM public.fleet_forget_fill_gps('a7e50009-0000-4000-8000-000000000002');
  IF EXISTS (SELECT 1 FROM fleet.fill_gps WHERE ref_id = 'fs-keep') THEN RAISE EXCEPTION 'a deleted account left its readings'; END IF;

  -- 5. Only the server can reach any of it.
  IF has_table_privilege('authenticated', 'fleet.fill_gps', 'select') OR has_table_privilege('anon', 'fleet.fill_gps', 'select')
     OR has_function_privilege('authenticated', 'public.fleet_keep_fill_gps(jsonb)', 'execute')
     OR has_function_privilege('anon', 'public.fleet_forget_fill_gps(uuid)', 'execute')
     OR has_function_privilege('authenticated', 'places.good_fill_points()', 'execute')
     OR has_function_privilege('authenticated', 'places.confirm_pins_in_place()', 'execute')
     OR has_function_privilege('anon', 'places.open_new_station_checks()', 'execute') THEN
    RAISE EXCEPTION 'fill readings are open to the public';
  END IF;
END;
$$;

ROLLBACK;
