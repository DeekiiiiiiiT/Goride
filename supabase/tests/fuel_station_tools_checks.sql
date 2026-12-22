-- Dominion Fuel revamp S3: station tools (docs/plans/dominion-fuel-revamp.md §5.2, §5.4).
-- "Not a duplicate" is remembered, fills by week, the Independent brand, and who can reach them.
-- Rolls back. Run after migrations, not on its own.
BEGIN;

INSERT INTO places.place (id, place_type, name, lat, lng, status, pin_state)
VALUES
  -- Two stations 20 m apart: a possible duplicate pair.
  ('st-a', 'gas_station', 'ST Twin A', 18.3000, -77.4000, 'pending', 'unchecked'),
  ('st-b', 'gas_station', 'ST Twin B', 18.30018, -77.4000, 'pending', 'unchecked'),
  -- A third one next to them: still a possible duplicate after the pair is remembered.
  ('st-c', 'gas_station', 'ST Twin C', 18.30009, -77.40005, 'pending', 'unchecked'),
  -- Ids where plain byte order and language order disagree ('-' sorts before '_' byte-wise).
  ('st-z', 'gas_station', 'ST Mixed Z', 18.5000, -77.6000, 'pending', 'unchecked'),
  ('st_y', 'gas_station', 'ST Mixed Y', 18.50018, -77.6000, 'pending', 'unchecked');

-- Fills at st-a: two this week, one three weeks ago, one at another station, one too old to show.
INSERT INTO fleet.fuel_entries (id, organization_id, legacy_kv_id, payload_json)
VALUES
  ('st-f1', 'st-org', 'st-f1', jsonb_build_object('date', to_char(current_date, 'YYYY-MM-DD'), 'matchedStationId', 'st-a')),
  ('st-f2', 'st-org', 'st-f2', jsonb_build_object('date', to_char(current_date, 'YYYY-MM-DD'), 'metadata', jsonb_build_object('matchedStationId', 'st-a'))),
  ('st-f3', 'st-org', 'st-f3', jsonb_build_object('date', to_char(current_date - 21, 'YYYY-MM-DD'), 'metadata', jsonb_build_object('bridgedStationId', 'st-a'))),
  ('st-f4', 'st-org', 'st-f4', jsonb_build_object('date', to_char(current_date, 'YYYY-MM-DD'), 'matchedStationId', 'st-b')),
  ('st-f5', 'st-org', 'st-f5', jsonb_build_object('date', to_char(current_date - 400, 'YYYY-MM-DD'), 'matchedStationId', 'st-a'));

DO $$
DECLARE
  ids text[];
  n int;
  total int;
  this_week int;
BEGIN
  -- 1. Before: A and B are each other's possible duplicates.
  SELECT possible_duplicate_ids INTO ids FROM places.station_list_row WHERE id = 'st-a';
  IF NOT ('st-b' = ANY (ids)) THEN
    RAISE EXCEPTION 'setup: st-b should be a possible duplicate of st-a (got %)', ids;
  END IF;

  -- 2. Remember "not a duplicate": the pair goes, from both sides, and the third station stays.
  INSERT INTO places.place_not_duplicate (place_a, place_b, reason, actor) VALUES ('st-a', 'st-b', 'Two stations across the road', 'test');
  SELECT possible_duplicate_ids INTO ids FROM places.station_list_row WHERE id = 'st-a';
  IF 'st-b' = ANY (ids) THEN
    RAISE EXCEPTION 'remembered pair still a possible duplicate of st-a';
  END IF;
  IF NOT ('st-c' = ANY (ids)) THEN
    RAISE EXCEPTION 'st-c should still be a possible duplicate of st-a';
  END IF;
  SELECT possible_duplicate_ids INTO ids FROM places.station_list_row WHERE id = 'st-b';
  IF 'st-a' = ANY (ids) THEN
    RAISE EXCEPTION 'remembered pair still a possible duplicate of st-b';
  END IF;

  -- 2b. The server sorts a pair byte-wise ('st-z' before 'st_y'); the table accepts that order and the pair goes.
  INSERT INTO places.place_not_duplicate (place_a, place_b, reason, actor) VALUES ('st-z', 'st_y', 'Mixed ids', 'test');
  SELECT possible_duplicate_ids INTO ids FROM places.station_list_row WHERE id = 'st_y';
  IF 'st-z' = ANY (ids) THEN
    RAISE EXCEPTION 'remembered mixed-id pair still a possible duplicate of st_y';
  END IF;

  -- 3. The pair is stored in one order only, and needs a reason.
  BEGIN
    INSERT INTO places.place_not_duplicate (place_a, place_b, reason) VALUES ('st-b', 'st-a', 'wrong order');
    RAISE EXCEPTION 'pair in the wrong order was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO places.place_not_duplicate (place_a, place_b, reason) VALUES ('st-a', 'st-c', '  ');
    RAISE EXCEPTION 'pair without a reason was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- 4. Fills by week: 12 weeks by default, counts only, the old fill and the other station left out.
  SELECT count(*), coalesce(sum(fills), 0) INTO n, total FROM fleet.station_fill_weeks('st-a');
  IF n <> 12 THEN
    RAISE EXCEPTION 'station_fill_weeks gave % weeks, expected 12', n;
  END IF;
  IF total <> 3 THEN
    RAISE EXCEPTION 'station_fill_weeks counted % fills, expected 3', total;
  END IF;
  SELECT fills INTO this_week FROM fleet.station_fill_weeks('st-a') WHERE week = date_trunc('week', current_date)::date;
  IF this_week <> 2 THEN
    RAISE EXCEPTION 'this week has % fills, expected 2', this_week;
  END IF;
  SELECT count(*) INTO n FROM fleet.station_fill_weeks('st-a', 4);
  IF n <> 4 THEN
    RAISE EXCEPTION 'station_fill_weeks(…, 4) gave % weeks', n;
  END IF;

  -- 5. One Independent brand.
  SELECT count(*) INTO n FROM places.brand WHERE slug = 'independent' AND name = 'Independent' AND 'gas_station' = ANY (place_types);
  IF n <> 1 THEN
    RAISE EXCEPTION 'expected one Independent gas-station brand, found %', n;
  END IF;

  -- 6. Only the server can reach them.
  IF has_function_privilege('anon', 'fleet.station_fill_weeks(text, integer)', 'execute')
     OR has_function_privilege('authenticated', 'fleet.station_fill_weeks(text, integer)', 'execute') THEN
    RAISE EXCEPTION 'station_fill_weeks is open to the public';
  END IF;
  IF NOT has_function_privilege('service_role', 'fleet.station_fill_weeks(text, integer)', 'execute') THEN
    RAISE EXCEPTION 'service_role cannot run station_fill_weeks';
  END IF;
  IF has_table_privilege('anon', 'places.place_not_duplicate', 'select')
     OR has_table_privilege('authenticated', 'places.place_not_duplicate', 'select')
     OR has_table_privilege('authenticated', 'places.place_not_duplicate', 'insert') THEN
    RAISE EXCEPTION 'place_not_duplicate is open to the public';
  END IF;
END;
$$;

ROLLBACK;
