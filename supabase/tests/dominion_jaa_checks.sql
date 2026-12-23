-- The JAA list (docs/plans/dominion-jaa.md §10): saving uploads, answering, the gap rule, and that
-- Roam's own stations and prices never change. Rolls back. Run after migrations, not on its own.
BEGIN;

CREATE FUNCTION pg_temp.must(p_ok boolean, p_what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'JAA check failed: %', p_what; END IF; END $$;
-- True when the statement is refused with this text.
CREATE FUNCTION pg_temp.refused(p_sql text, p_like text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN EXECUTE p_sql; RETURN false; EXCEPTION WHEN OTHERS THEN
  IF sqlerrm NOT LIKE p_like THEN RAISE EXCEPTION 'wrong refusal: % (wanted %)', sqlerrm, p_like; END IF; RETURN true; END $$;
CREATE FUNCTION pg_temp.today(p int DEFAULT 0) RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'America/Jamaica')::date - p $$;
CREATE FUNCTION pg_temp.r(p_id text, p_company text, p_station text, p_address text, p_parish text, p_fuel text, p_price numeric, p_ago int DEFAULT 1)
RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('id', p_id, 'company', p_company, 'station', p_station, 'address', p_address, 'parish', p_parish,
    'fuel', p_fuel, 'price', p_price, 'price_date', pg_temp.today(p_ago)) $$;
CREATE FUNCTION pg_temp.site(p_name text) RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM places.jaa_site WHERE station_name = p_name $$;
CREATE FUNCTION pg_temp.badge(p_name text) RETURNS text LANGUAGE sql AS $$ SELECT badge FROM places.jaa_site_rows() WHERE id = pg_temp.site(p_name) $$;
CREATE FUNCTION pg_temp.state(p_name text, p_fuel text) RETURNS text LANGUAGE sql AS $$
  SELECT state FROM places.jaa_price_state() WHERE station_name = p_name AND fuel_label = p_fuel $$;
-- Everything of ours, as one fingerprint.
CREATE FUNCTION pg_temp.ours() RETURNS text LANGUAGE sql AS $$
  SELECT md5(concat_ws('|',
    (SELECT string_agg(t::text, ',' ORDER BY t.id) FROM places.place t),
    (SELECT string_agg(t::text, ',' ORDER BY t.id::text) FROM places.place_facility t),
    (SELECT string_agg(t::text, ',' ORDER BY t.id::text) FROM places.place_alias t),
    (SELECT string_agg(t::text, ',' ORDER BY t.station_id, t.grade) FROM places.price_current t),
    (SELECT string_agg(t::text, ',' ORDER BY t::text) FROM places.price_observation t),
    (SELECT string_agg(t::text, ',' ORDER BY t::text) FROM places.published_fuel_price t),
    (SELECT string_agg(t::text, ',' ORDER BY t::text) FROM places.fleet_price_report t),
    (SELECT string_agg(t::text, ',' ORDER BY t::text) FROM places.plug_price_report t),
    (SELECT string_agg(t::text, ',' ORDER BY t::text) FROM places.price_reporter t),
    (SELECT string_agg(t::text, ',' ORDER BY t.id) FROM places.public_place t))) $$;

DELETE FROM places.jaa_run; DELETE FROM places.jaa_site; DELETE FROM places.jaa_batch;
UPDATE fuel.refinery_price SET superseded_at = now() WHERE superseded_at IS NULL;
INSERT INTO fuel.refinery_price (refinery_id, product_code, effective_date, price_jmd, source)
SELECT r.id, (SELECT code FROM fuel.refinery_product ORDER BY code LIMIT 1), pg_temp.today(3), 150, 'manual' FROM fuel.refinery r WHERE r.is_benchmark;

-- The test copy may hold the Playwright stations (supabase/seeds/testcopy_jaa.sql); same addresses, so out of the way. Rolled back.
UPDATE places.place SET status = 'pending' WHERE id LIKE 'tc-jaa-%';
INSERT INTO places.place (id, place_type, name, brand_id, address, parish, lat, lng, status, pin_state)
SELECT v.id, 'gas_station', v.name, (SELECT b.id FROM places.brand b WHERE b.slug = v.brand), v.address, v.parish, v.lat, v.lng, v.status, 'confirmed'
FROM (VALUES
  ('jt-old', 'JT Total Old Harbour', 'totalenergies', '77a Old Harbour Rd, Spanish Town', 'Saint Catherine', 17.9, -76.90, 'verified'),
  ('jt-gil', 'TotalEnergies Gilmour Drive', 'totalenergies', NULL, 'Kingston', 17.9, -76.92, 'verified'),
  ('jt-kew', 'JT Total Kew Road', 'totalenergies', '22 - 24 Kew Rd', 'Saint Andrew', 17.9, -76.94, 'verified'),
  ('jt-far', 'JT Rubis Far', 'rubis', '5 Nowhere Lane', 'Portland', 17.9, -76.96, 'verified'),
  ('jt-pend', 'JT Pending', 'rubis', '9 Pending Road', 'Portland', 17.9, -76.98, 'pending')
) AS v(id, name, brand, address, parish, lat, lng, status);

-- 1. A first upload is saved whole; the same upload again adds nothing.
DO $$
DECLARE run uuid; r jsonb; before text := pg_temp.ours(); rows1 jsonb;
BEGIN
  rows1 := jsonb_build_array(
    pg_temp.r('1', 'TOTAL JAMAICA', 'JT TOTAL SPANISH TOWN', '77 OLD HARBOUR ROAD, SPANISH TOWN', 'St. Catherine', 'E10 - 87', 200),
    pg_temp.r('2', 'TOTAL JAMAICA', 'JT TOTAL SPANISH TOWN', '77 OLD HARBOUR ROAD, SPANISH TOWN', 'St. Catherine', 'E10 - 90', 210),
    pg_temp.r('3', 'TOTAL JAMAICA', 'JT TOTAL SPANISH TOWN', '77 OLD HARBOUR ROAD, SPANISH TOWN', 'St. Catherine', 'OCTANE 93', 230),
    pg_temp.r('4', 'TOTAL JAMAICA', 'JT TOTAL SPANISH TOWN', '77 OLD HARBOUR ROAD, SPANISH TOWN', 'St. Catherine', 'Diesel', 205, 8),
    pg_temp.r('5', 'TOTAL JAMAICA', 'JT KEW A', '22-24 KEW ROAD', 'Kingston & St. Andrew', 'E10 - 87', 201),
    pg_temp.r('6', 'TOTAL JAMAICA', 'JT KEW B', '22-24 KEW ROAD', 'Kingston & St. Andrew', 'E10 - 87', 202),
    pg_temp.r('7', 'TOTAL JAMAICA', 'JT TOTAL GILMOUR DRIVE', 'GILMOUR DRIVE', 'Kingston & St. Andrew', 'E10 - 87', 220),
    pg_temp.r('8', 'TOTAL JAMAICA', 'JT TOTAL GILMOUR DRIVE', 'GILMOUR DRIVE', 'Kingston & St. Andrew', 'E10 - 90', 210),
    pg_temp.r('9', 'INDEPENDENT', 'JT BOB GAS', '3 MAIN STREET', 'Hanover', 'E10 - 87', 199),
    pg_temp.r('10', 'RUBIS', 'JT NEW ONE', '188 1/2 ORANGE STREET', 'Hanover', 'ULSD', 240),
    pg_temp.r('11', 'RUBIS', 'JT WILL GO', '14 ST. ANN STREET', 'Hanover', 'E10 - 87', 50),
    pg_temp.r('12', 'RUBIS', 'JT OLD HARBOUR OTHER BRAND', '77-79 OLD HARBOUR RD', 'Clarendon', 'E10 - 87', 198));
  run := places.jaa_start_run('tester');
  PERFORM pg_temp.must(places.jaa_start_run('tester') IS NULL, '5: a second check at the same time is refused');
  r := places.jaa_save_upload(run, 'b1', now(), rows1);
  PERFORM pg_temp.must(r->>'outcome' = 'new_upload' AND (r->>'new_sites')::int = 8 AND (r->>'prices')::int = 12, '1: first upload ' || r::text);
  run := places.jaa_start_run('tester');
  r := places.jaa_save_upload(run, 'b1', now(), rows1);
  PERFORM pg_temp.must(r->>'outcome' = 'nothing_new' AND (SELECT count(*) FROM places.jaa_price) = 12, '1: same upload again');

  -- 9. Badges and suggestions.
  PERFORM pg_temp.must(pg_temp.badge('JT TOTAL SPANISH TOWN') = 'yours', '9: 77 matches 77a: ' || coalesce(pg_temp.badge('JT TOTAL SPANISH TOWN'), 'none'));
  PERFORM pg_temp.must(pg_temp.badge('JT KEW A') = 'shared' AND pg_temp.badge('JT KEW B') = 'shared', '9: two at one address are shared');
  PERFORM pg_temp.must(pg_temp.badge('JT TOTAL GILMOUR DRIVE') = 'maybe', '9: same street in both names');
  PERFORM pg_temp.must(pg_temp.badge('JT NEW ONE') = 'new' AND pg_temp.badge('JT OLD HARBOUR OTHER BRAND') = 'new', '9: nothing like it, another parish');
  PERFORM pg_temp.must(places.jaa_site_get(pg_temp.site('JT BOB GAS'))->'brand' = 'null'::jsonb, '9: JAA independent has no brand');
  PERFORM pg_temp.must(places.jaa_site_get(pg_temp.site('JT TOTAL SPANISH TOWN'))->'brand'->>'name' IS NOT NULL, '9: Total has a brand');
  -- 10. Reading saves no answer.
  PERFORM pg_temp.must(NOT EXISTS (SELECT 1 FROM places.jaa_site WHERE place_id IS NOT NULL OR skipped_reason IS NOT NULL), '10: no automatic link');
  PERFORM pg_temp.must(pg_temp.state('JT TOTAL SPANISH TOWN', 'E10 - 87') = 'not_linked', '10: unlinked price is not used');

  -- 11-14. Answering.
  PERFORM places.jaa_decide(pg_temp.site('JT TOTAL SPANISH TOWN'), 'link', 'jt-old', NULL, NULL, 'tester');
  PERFORM pg_temp.must(pg_temp.refused(format('select places.jaa_decide(%L, ''link'', ''jt-far'', null, null, ''t'')', pg_temp.site('JT TOTAL SPANISH TOWN')), 'Someone already answered%'), '9.x: second answer refused');
  PERFORM pg_temp.must(pg_temp.refused(format('select places.jaa_decide(%L, ''link'', ''jt-old'', null, null, ''t'')', pg_temp.site('JT KEW A')), 'That station is already linked%'), '13: one JAA station per station');
  PERFORM pg_temp.must(pg_temp.refused(format('select places.jaa_decide(%L, ''link'', ''jt-pend'', null, null, ''t'')', pg_temp.site('JT KEW A')), 'That station isn''t verified yet%'), 'only verified stations');
  PERFORM pg_temp.must(pg_temp.refused(format('select places.jaa_decide(%L, ''skip'', null, ''other'', '' '', ''t'')', pg_temp.site('JT KEW B')), 'Say why%'), 'Other needs words');
  PERFORM places.jaa_decide(pg_temp.site('JT KEW B'), 'skip', NULL, 'duplicate_listing', NULL, 'tester');
  PERFORM pg_temp.must(pg_temp.badge('JT KEW A') = 'yours', 'skipping the double clears the shared badge');
  PERFORM places.jaa_decide(pg_temp.site('JT KEW B'), 'undo', NULL, NULL, NULL, 'tester');
  PERFORM pg_temp.must(pg_temp.badge('JT KEW B') = 'shared', '14: undo puts it back');
  PERFORM places.jaa_decide(pg_temp.site('JT KEW B'), 'skip', NULL, 'duplicate_listing', NULL, 'tester');
  PERFORM places.jaa_decide(pg_temp.site('JT TOTAL GILMOUR DRIVE'), 'link', 'jt-gil', NULL, NULL, 'tester');
  PERFORM pg_temp.must((SELECT count(*) FROM fleet.master_change_log WHERE dataset = 'jaa_site' AND actor = 'tester') >= 4, 'answers are in the change log');

  -- 17, 18, 20, 21. What each price is used for.
  PERFORM pg_temp.must(pg_temp.state('JT TOTAL SPANISH TOWN', 'E10 - 87') = 'filling', '17: fills the gap');
  PERFORM pg_temp.must(pg_temp.state('JT TOTAL SPANISH TOWN', 'Diesel') = 'old', '18: 8 days old');
  PERFORM pg_temp.must(pg_temp.state('JT TOTAL SPANISH TOWN', 'OCTANE 93') = 'unused', '21: octane 93 is never used');
  PERFORM pg_temp.must(pg_temp.state('JT TOTAL GILMOUR DRIVE', 'E10 - 87') = 'check', '20: 87 dearer than 90');
  PERFORM pg_temp.must(places.jaa_gap_prices(ARRAY['jt-old', 'jt-gil'])->'jt-old'->'e10_87'->>'price' = '200.00'
    AND NOT places.jaa_gap_prices(ARRAY['jt-old', 'jt-gil'])->'jt-old' ? 'diesel'
    AND NOT places.jaa_gap_prices(ARRAY['jt-old', 'jt-gil'])->'jt-gil' ? 'e10_87', '23: Plug gets only what fills a gap');
  PERFORM pg_temp.must(places.jaa_gap_prices(NULL) = '{}'::jsonb, 'no station asked for, no price');

  -- 6. Nothing of ours moved.
  PERFORM pg_temp.must(before = pg_temp.ours(), '6: our stations and prices are byte for byte the same');
END $$;

-- 18. A price from before this Petrojam week is Old even when it is only 5 days old.
DO $$
BEGIN
  UPDATE places.jaa_price SET price_date = pg_temp.today(5) WHERE jaa_row_id = '1';
  PERFORM pg_temp.must(pg_temp.state('JT TOTAL SPANISH TOWN', 'E10 - 87') = 'old', '18: before this Petrojam week');
  UPDATE places.jaa_price SET price_date = pg_temp.today(-1) WHERE jaa_row_id = '1';
  PERFORM pg_temp.must(pg_temp.state('JT TOTAL SPANISH TOWN', 'E10 - 87') = 'check', 'a price from tomorrow');
  UPDATE places.jaa_price SET price_date = pg_temp.today(1) WHERE jaa_row_id = '1';

  -- 16. A live real price wins over a newer JAA one.
  INSERT INTO places.price_current (station_id, place_id, grade, price_per_litre, observed_at, last_report_at, valid_until, outdated)
  VALUES ('jt-old', 'jt-old', 'e10_87', 195, now() - interval '2 days', now() - interval '2 days', now() + interval '2 days', false);
  PERFORM pg_temp.must(pg_temp.state('JT TOTAL SPANISH TOWN', 'E10 - 87') = 'real', '16: real price wins');
  PERFORM pg_temp.must(NOT places.jaa_gap_prices(ARRAY['jt-old'])->'jt-old' ? 'e10_87', '16: Plug gets no JAA price then');
  -- 17. It ran out: JAA fills in. 19. Unless our last report is newer than JAA's price.
  UPDATE places.price_current SET valid_until = now() - interval '1 hour' WHERE station_id = 'jt-old';
  PERFORM pg_temp.must(pg_temp.state('JT TOTAL SPANISH TOWN', 'E10 - 87') = 'filling', '17: ran out, JAA fills in');
  UPDATE places.price_current SET last_report_at = now() WHERE station_id = 'jt-old';
  PERFORM pg_temp.must(pg_temp.state('JT TOTAL SPANISH TOWN', 'E10 - 87') = 'old', '19: older than our last report');
END $$;

-- 11, 12. Adding: one verified station and its link, or nothing.
DO $$
DECLARE r jsonb; n int := (SELECT count(*) FROM places.place); site uuid := pg_temp.site('JT NEW ONE'); rubis uuid := (SELECT id FROM places.brand WHERE slug = 'rubis');
BEGIN
  PERFORM pg_temp.must(pg_temp.refused(format('select places.jaa_add_station(%L, ''JT New'', %L, null, ''Hanover'', 17.90001, -76.96, ''Seen'', ''t'')', site, rubis), 'Not ready%duplicate%'), '12: too close to ours');
  PERFORM pg_temp.must(pg_temp.refused(format('select places.jaa_add_station(%L, ''JT New'', null, null, ''Hanover'', 17.95, -76.8, ''Seen'', ''t'')', site), 'Not ready%Brand%'), '12: no brand');
  PERFORM pg_temp.must(pg_temp.refused(format('select places.jaa_add_station(%L, ''JT New'', %L, null, ''Hanover'', 25, -80, ''Seen'', ''t'')', site, rubis), 'Not ready%Jamaica%'), '12: outside Jamaica');
  PERFORM pg_temp.must((SELECT count(*) FROM places.place) = n AND (SELECT place_id FROM places.jaa_site WHERE id = site) IS NULL, '12: nothing left behind');
  r := places.jaa_add_station(site, 'JT New One', rubis, '188 Orange Street', 'Hanover', 17.95, -76.8, 'Seen on the map', 'tester');
  PERFORM pg_temp.must((SELECT status || pin_state FROM places.place WHERE id = r->>'place_id') = 'verifiedconfirmed' AND (SELECT count(*) FROM places.place) = n + 1, '11: one verified station');
  PERFORM pg_temp.must((SELECT status FROM places.jaa_site_rows() WHERE id = site) = 'added', '11: marked added');
  PERFORM pg_temp.must(places.station_verify_missing(r->>'place_id') = ARRAY[]::text[], '11: complete');
  PERFORM places.jaa_decide(site, 'undo', NULL, NULL, NULL, 'tester');
  PERFORM pg_temp.must(EXISTS (SELECT 1 FROM places.place WHERE id = r->>'place_id' AND status = 'verified'), '14: undo leaves the station');
END $$;

-- 2, 3. The next upload keeps answers; a broken one changes nothing.
DO $$
DECLARE run uuid; r jsonb; was uuid := pg_temp.site('JT TOTAL SPANISH TOWN'); now_id uuid;
BEGIN
  UPDATE places.jaa_batch SET read_at = now() - interval '1 day'; -- one transaction has one clock
  run := places.jaa_start_run('tester');
  PERFORM pg_temp.must(pg_temp.refused(format('select places.jaa_save_upload(%L, ''b2'', now(), %L)', run, jsonb_build_array(pg_temp.r('1', 'RUBIS', 'JT ONLY', 'X', 'Hanover', 'E10 - 87', 200))), 'JAA sent only 1 stations%'), '3: far fewer stations');
  PERFORM pg_temp.must(pg_temp.refused(format('select places.jaa_save_upload(%L, ''b2'', now(), %L)', run, jsonb_build_array(pg_temp.r('1', 'RUBIS', 'JT ONLY', 'X', 'Hanover', 'E10 - 87', NULL))), 'JAA sent a row%'), '3: missing price');
  PERFORM pg_temp.must(NOT EXISTS (SELECT 1 FROM places.jaa_batch WHERE batch_id = 'b2'), '3: nothing saved');
  PERFORM pg_temp.must(pg_temp.refused(format('select places.jaa_save_upload(%L, ''b2'', now(), %L)', run, (SELECT jsonb_agg(pg_temp.r(g::text, 'RUBIS', 'JT F' || g, 'X', 'Hanover', 'E10 - 87', 200)) FROM generate_series(1, 8) g)), 'JAA sent no prices for Diesel, E10 - 90, ULSD%'), '3: a fuel went missing');
  r := places.jaa_save_upload(run, 'b2', now(), jsonb_build_array(
    pg_temp.r('7', 'INDEPENDENT', 'JT BOB GAS', '3 MAIN STREET', 'Hanover', 'E10 - 90', 209),
    pg_temp.r('8', 'INDEPENDENT', 'JT BOB GAS', '3 MAIN STREET', 'Hanover', 'Diesel', 209),
    pg_temp.r('1', 'TOTAL JAMAICA', 'JT TOTAL SPANISH TOWN', '77 OLD HARBOUR ROAD SPANISH TOWN BY-PASS', 'St. Catherine', 'E10 - 87', 204),
    pg_temp.r('2', 'TOTAL JAMAICA', 'JT KEW A', '22-24 KEW ROAD', 'Kingston & St. Andrew', 'E10 - 87', 201),
    pg_temp.r('3', 'TOTAL JAMAICA', 'JT KEW B', '22-24  kew road', 'Kingston & St. Andrew', 'E10 - 87', 202),
    pg_temp.r('4', 'TOTAL JAMAICA', 'JT TOTAL GILMOUR DRIVE', 'GILMOUR DRIVE', 'Kingston & St. Andrew', 'E10 - 87', 200),
    pg_temp.r('5', 'INDEPENDENT', 'JT BOB GAS', '3 MAIN STREET', 'Hanover', 'E10 - 85', 199),
    pg_temp.r('6', 'RUBIS', 'JT NEW ONE', '188 1/2 ORANGE STREET', 'Hanover', 'ULSD', 240)));
  PERFORM pg_temp.must((r->>'new_sites')::int = 1 AND r->'unknown_fuels' = '["E10 - 85"]'::jsonb, '2: second upload ' || r::text);
  PERFORM pg_temp.must((SELECT skipped_reason FROM places.jaa_site WHERE station_name = 'JT KEW B') = 'duplicate_listing', '2: answers are kept');
  PERFORM pg_temp.must((SELECT count(*) FROM places.jaa_price WHERE batch_id = 'b1') = 12, '2: the older prices stay');
  PERFORM pg_temp.must(pg_temp.badge('JT WILL GO') IS NULL AND NOT EXISTS (SELECT 1 FROM places.jaa_site_rows() WHERE id = pg_temp.site('JT WILL GO')), 'gone and unanswered is not listed');
  PERFORM pg_temp.must((SELECT badge FROM places.jaa_site_rows() WHERE id = was) = 'gone', 'gone but answered stays');
  -- JAA changed the address: offered, then moved with a tap.
  SELECT id INTO now_id FROM places.jaa_site WHERE station_name = 'JT TOTAL SPANISH TOWN' AND id <> was;
  PERFORM pg_temp.must(places.jaa_site_get(now_id)->'was'->>'id' = was::text, 'same station, new address is offered');
  PERFORM places.jaa_decide(now_id, 'same_as', was::text, NULL, NULL, 'tester');
  PERFORM pg_temp.must((SELECT place_id FROM places.jaa_site WHERE id = now_id) = 'jt-old' AND (SELECT place_id FROM places.jaa_site WHERE id = was) IS NULL, 'the answer moved');
END $$;

-- A merged station takes its link along; two links on one station stop filling.
DO $$
BEGIN
  UPDATE places.place SET status = 'duplicate', duplicate_of = 'jt-far' WHERE id = 'jt-gil';
  PERFORM pg_temp.must((SELECT place_id FROM places.jaa_price_state(ARRAY['jt-far'])) = 'jt-far', 'a merged link follows to the kept station');
  PERFORM places.jaa_decide(pg_temp.site('JT KEW A'), 'link', 'jt-far', NULL, NULL, 'tester');
  PERFORM pg_temp.must((SELECT bool_and(state = 'check') AND count(*) = 2 FROM places.jaa_price_state(ARRAY['jt-far'])), 'two on one station: Check, not filling');
END $$;

-- 4. A block pauses the daily job for 3 days; a person can still check.
DO $$
DECLARE run uuid := places.jaa_start_run('schedule');
BEGIN
  PERFORM places.jaa_finish_run(run, 'failed', 'JAA''s page refused the check.', true);
  UPDATE places.jaa_run SET started_at = started_at - interval '1 hour' WHERE id <> run;
  PERFORM pg_temp.must(places.jaa_start_run('schedule') IS NULL, '4: the daily job waits after a block');
  UPDATE places.jaa_run SET started_at = now() - interval '72 hours' WHERE id = run;
  UPDATE places.jaa_run SET started_at = now() - interval '90 hours' WHERE id <> run;
  run := places.jaa_start_run('schedule');
  PERFORM pg_temp.must(run IS NOT NULL, '4: and tries again after 3 days');
  -- A check that died is cleared after 5 minutes.
  UPDATE places.jaa_run SET started_at = now() - interval '6 minutes' WHERE id = run;
  PERFORM pg_temp.must(places.jaa_start_run('tester') IS NOT NULL, 'a new check starts');
  PERFORM pg_temp.must((SELECT outcome FROM places.jaa_run WHERE id = run) = 'failed', 'a stuck check is cleared');
END $$;

-- Only the server can reach it.
DO $$
DECLARE r text; t text; f record;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    FOREACH t IN ARRAY ARRAY['jaa_batch', 'jaa_run', 'jaa_site', 'jaa_price'] LOOP
      PERFORM pg_temp.must(NOT has_table_privilege(r, 'places.' || t, 'SELECT, INSERT, UPDATE, DELETE'), r || ' on ' || t);
      PERFORM pg_temp.must((SELECT relrowsecurity FROM pg_class WHERE oid = ('places.' || t)::regclass), 'row rules on ' || t);
    END LOOP;
    FOR f IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE (n.nspname = 'places' AND p.proname LIKE 'jaa\_%') OR (n.nspname = 'private' AND p.proname = 'invoke_jaa_check') LOOP
      PERFORM pg_temp.must(NOT has_function_privilege(r, f.oid, 'EXECUTE'), r || ' runs ' || f.oid::regprocedure);
    END LOOP;
  END LOOP;
END $$;

SELECT 'JAA list checks passed' AS result;
ROLLBACK;
