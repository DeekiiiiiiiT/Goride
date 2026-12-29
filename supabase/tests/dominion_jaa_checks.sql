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
-- p_save false: only checks the file.
CREATE FUNCTION pg_temp.file(p_rows jsonb, p_save boolean DEFAULT true) RETURNS jsonb LANGUAGE sql AS $$
  SELECT places.jaa_import_report(p_rows, 'Fuel Prices.csv', 'tester', p_save) $$;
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

DELETE FROM places.jaa_site; DELETE FROM places.jaa_batch;
UPDATE fuel.refinery_price SET superseded_at = now() WHERE superseded_at IS NULL;
INSERT INTO fuel.refinery_price (refinery_id, product_code, effective_date, price_jmd, source)
SELECT r.id, (SELECT code FROM fuel.refinery_product ORDER BY code LIMIT 1), pg_temp.today(3), 150, 'manual' FROM fuel.refinery r WHERE r.is_benchmark;

-- The test copy may hold the Playwright stations (supabase/seeds/testcopy_jaa.sql); same addresses, so out of the way. Rolled back.
UPDATE places.place SET status = 'pending' WHERE id LIKE 'tc-jaa-%';
-- ...and the two pretend parishes of the price checks (e2e/stationChecksTestcopy.ts): without a map, Jamaica's box decides.
DELETE FROM geo.boundaries WHERE admin_level = 1 AND current_version_id IS NULL AND pcode IN ('JM14', 'JM12');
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
DECLARE r jsonb; before text := pg_temp.ours(); rows1 jsonb;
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
  PERFORM pg_temp.must(places.jaa_file_due(), 'no file yet: one is due');
  r := pg_temp.file(rows1, false);
  PERFORM pg_temp.must(r->>'outcome' = 'ready' AND jsonb_array_length(r->'new_stations') = 8 AND (r->>'prices')::int = 12 AND (r->>'this_week')::int = 11, '1: checked ' || r::text);
  PERFORM pg_temp.must(NOT EXISTS (SELECT 1 FROM places.jaa_batch) AND NOT EXISTS (SELECT 1 FROM places.jaa_site), '1: checking saves nothing');
  r := pg_temp.file(rows1);
  PERFORM pg_temp.must(r->>'outcome' = 'saved' AND (SELECT count(*) FROM places.jaa_site) = 8 AND (SELECT count(*) FROM places.jaa_price) = 12, '1: first file ' || r::text);
  PERFORM pg_temp.must((SELECT uploaded_by || file_name FROM places.jaa_batch) = 'testerFuel Prices.csv', '1: who and which file is kept');
  PERFORM pg_temp.must(NOT places.jaa_file_due(), 'this week''s file is in');
  -- The same prices in another order are the same file.
  r := pg_temp.file((SELECT jsonb_agg(x ORDER BY n DESC) FROM jsonb_array_elements(rows1) WITH ORDINALITY t(x, n)));
  PERFORM pg_temp.must(r->>'outcome' = 'same' AND (SELECT count(*) FROM places.jaa_price) = 12, '1: same file again');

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
  UPDATE places.jaa_price SET price_date = pg_temp.today(5) WHERE site_id = pg_temp.site('JT TOTAL SPANISH TOWN') AND grade = 'e10_87';
  PERFORM pg_temp.must(pg_temp.state('JT TOTAL SPANISH TOWN', 'E10 - 87') = 'old', '18: before this Petrojam week');
  UPDATE places.jaa_price SET price_date = pg_temp.today(-1) WHERE site_id = pg_temp.site('JT TOTAL SPANISH TOWN') AND grade = 'e10_87';
  PERFORM pg_temp.must(pg_temp.state('JT TOTAL SPANISH TOWN', 'E10 - 87') = 'check', 'a price from tomorrow');
  UPDATE places.jaa_price SET price_date = pg_temp.today(1) WHERE site_id = pg_temp.site('JT TOTAL SPANISH TOWN') AND grade = 'e10_87';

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
  PERFORM pg_temp.must(pg_temp.refused(format('select places.jaa_add_station(%L, ''JT New'', %L, null, ''Hanover'', 25, -80, ''Seen'', ''t'')', site, rubis), 'Not ready%inside the country%'), '12: outside Jamaica');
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
DECLARE few jsonb; eight jsonb; r jsonb; first_batch text := (SELECT batch_id FROM places.jaa_batch); was uuid := pg_temp.site('JT TOTAL SPANISH TOWN'); now_id uuid;
BEGIN
  few := (SELECT jsonb_agg(pg_temp.r('x', 'RUBIS', 'JT ONLY', 'X', 'Hanover', f, 200, 0)) FROM unnest(ARRAY['E10 - 87', 'E10 - 90', 'Diesel', 'ULSD']) f);
  PERFORM pg_temp.must(pg_temp.refused(format('select pg_temp.file(%L)', few), 'This file has only 1 stations; the last one had 8%'), '3: far fewer stations');
  PERFORM pg_temp.must(pg_temp.refused(format('select pg_temp.file(%L)', few || jsonb_build_array(pg_temp.r('1', 'RUBIS', 'JT NO PRICE', 'X', 'Hanover', 'E10 - 87', NULL))), 'A row in this file%'), '3: missing price');
  PERFORM pg_temp.must(pg_temp.refused(format('select pg_temp.file(%L, false)', few - 2), 'This file has no prices for Diesel.%'), '3: a fuel is missing, also when only checking');
  PERFORM pg_temp.must(pg_temp.refused('select pg_temp.file(''[]'')', 'There are no prices%'), '3: empty');
  -- Older than what we have: by its newest price, or, on the same day, by most of its prices.
  eight := (SELECT jsonb_agg(pg_temp.r('x', s.company, s.station_name, s.address, s.parish, x.fuel_label, x.price_per_litre + 1, 1 + g.back))
    FROM places.jaa_price x JOIN places.jaa_site s ON s.id = x.site_id, (SELECT 9 AS back) g);
  PERFORM pg_temp.must(pg_temp.refused(format('select pg_temp.file(%L)', eight), 'This file is older%'), '3: an older file');
  eight := eight || jsonb_build_array(pg_temp.r('x', 'RUBIS', 'JT WILL GO', '14 ST. ANN STREET', 'Hanover', 'E10 - 87', 51, 1));
  PERFORM pg_temp.must(pg_temp.refused(format('select pg_temp.file(%L)', eight), 'This file is older%'), '3: same newest day, older prices');
  eight := (SELECT jsonb_agg(x || jsonb_build_object('price_date', pg_temp.today(-300))) FROM jsonb_array_elements(eight) x);
  PERFORM pg_temp.must(pg_temp.refused(format('select pg_temp.file(%L)', eight), 'Every price in this file is dated in the future%'), '3: future dates');
  PERFORM pg_temp.must((SELECT count(*) FROM places.jaa_batch) = 1, '3: nothing saved');
  r := pg_temp.file(jsonb_build_array(
    pg_temp.r('7', 'INDEPENDENT', 'JT BOB GAS', '3 MAIN STREET', 'Hanover', 'E10 - 90', 209),
    pg_temp.r('8', 'INDEPENDENT', 'JT BOB GAS', '3 MAIN STREET', 'Hanover', 'Diesel', 209),
    pg_temp.r('1', 'TOTAL JAMAICA', 'JT TOTAL SPANISH TOWN', '77 OLD HARBOUR ROAD SPANISH TOWN BY-PASS', 'St. Catherine', 'E10 - 87', 204),
    pg_temp.r('2', 'TOTAL JAMAICA', 'JT KEW A', '22-24 KEW ROAD', 'Kingston & St. Andrew', 'E10 - 87', 201),
    pg_temp.r('3', 'TOTAL JAMAICA', 'JT KEW B', '22-24  kew road', 'Kingston & St. Andrew', 'E10 - 87', 202),
    pg_temp.r('4', 'TOTAL JAMAICA', 'JT TOTAL GILMOUR DRIVE', 'GILMOUR DRIVE', 'Kingston & St. Andrew', 'E10 - 87', 200),
    pg_temp.r('5', 'INDEPENDENT', 'JT BOB GAS', '3 MAIN STREET', 'Hanover', 'E10 - 85', 199),
    pg_temp.r('9', 'RUBIS', 'JT NEW ONE', '188 1/2 ORANGE STREET', 'Hanover', 'ULSD', 260, -300),
    pg_temp.r('6', 'RUBIS', 'JT NEW ONE', '188 1/2 ORANGE STREET', 'Hanover', 'ULSD', 240)));
  PERFORM pg_temp.must((SELECT price_per_litre FROM places.jaa_price WHERE site_id = pg_temp.site('JT NEW ONE') AND batch_id <> first_batch) = 240, 'listed twice: a date still to come never beats a real one');
  PERFORM pg_temp.must(jsonb_array_length(r->'new_stations') = 1 AND r->'gone_stations' ? 'JT WILL GO' AND r->'unknown_fuels' = '["E10 - 85"]'::jsonb, '2: second upload ' || r::text);
  PERFORM pg_temp.must((SELECT skipped_reason FROM places.jaa_site WHERE station_name = 'JT KEW B') = 'duplicate_listing', '2: answers are kept');
  PERFORM pg_temp.must((SELECT count(*) FROM places.jaa_price WHERE batch_id = first_batch) = 12, '2: the older prices stay');
  PERFORM pg_temp.must(pg_temp.badge('JT WILL GO') IS NULL AND NOT EXISTS (SELECT 1 FROM places.jaa_site_rows() WHERE id = pg_temp.site('JT WILL GO')), 'gone and unanswered is not listed');
  PERFORM pg_temp.must((SELECT badge FROM places.jaa_site_rows() WHERE id = was) = 'gone', 'gone but answered stays');
  PERFORM pg_temp.must(NOT EXISTS (SELECT 1 FROM places.jaa_price_state(ARRAY['jt-old'])), 'a linked station that left the file has no JAA price');
  -- A price dated next year is kept and marked Check; it doesn't make the next file look old.
  PERFORM pg_temp.must((SELECT newest_price_date FROM places.jaa_batch ORDER BY read_at DESC LIMIT 1) <= pg_temp.today(), 'newest price is never in the future');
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

-- The public page read is gone, and an earlier week's prices ask for a new file.
DO $$
BEGIN
  PERFORM pg_temp.must(to_regclass('places.jaa_run') IS NULL AND to_regprocedure('places.jaa_start_run(text)') IS NULL AND to_regprocedure('private.invoke_jaa_check()') IS NULL, 'the public read is gone');
  UPDATE places.jaa_batch SET newest_price_date = pg_temp.today(4);
  PERFORM pg_temp.must(places.jaa_file_due() AND (places.jaa_overview()->>'due')::boolean, 'a new file is due');
END $$;

-- The saved login (§17): the password is only in the vault, and nothing shows it.
CREATE OR REPLACE FUNCTION pg_temp.raises(q text, words text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE q;
  RAISE EXCEPTION 'should have been refused: %', q USING errcode = 'XX000';
EXCEPTION WHEN raise_exception OR sqlstate 'P0409' THEN
  IF sqlerrm NOT LIKE '%' || words || '%' THEN RAISE EXCEPTION 'wrong words: %', sqlerrm; END IF;
END $f$;
DO $$
DECLARE sid uuid;
BEGIN
  PERFORM pg_temp.raises($q$SELECT places.jaa_pull_start('tester')$q$, 'Save the JAA login first');
  PERFORM pg_temp.raises($q$SELECT places.jaa_login_save(' ', 'x', 'tester')$q$, 'Type the JAA username');
  PERFORM places.jaa_login_save(' roam ', 'jt pass one', 'tester');
  SELECT secret_id INTO sid FROM places.jaa_pull;
  PERFORM pg_temp.must((SELECT decrypted_secret FROM vault.decrypted_secrets WHERE id = sid) = 'jt pass one', 'in the vault');
  PERFORM places.jaa_login_save('roam', 'jt pass two', 'tester');
  PERFORM pg_temp.must((SELECT secret_id FROM places.jaa_pull) = sid AND (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE id = sid) = 'jt pass two', 'changed in place');
  PERFORM pg_temp.must((places.jaa_settings_get() || places.jaa_overview() || (SELECT to_jsonb(p) FROM places.jaa_pull p))::text NOT LIKE '%jt pass%', 'never shown');
  PERFORM pg_temp.must(places.jaa_overview()::text NOT LIKE '%"roam"%', 'the username is for the owner only');
END $$;

-- The schedule: Jamaica's day and time as the job's UTC line; there only while it can work.
DO $$
DECLARE base jsonb := '{"schedule_on":true,"days":[6,1],"at_time":"20:30","skip_fuels":[],"skip_parishes":[],"skip_companies":[],"tell_failed":true}';
BEGIN
  PERFORM pg_temp.must(private.jaa_cron_line('{4}', '07:00') = '0 12 * * 4', 'morning');
  PERFORM pg_temp.must(private.jaa_cron_line('{6,1}', '20:30') = '30 1 * * 0,2', 'evening is the next day in UTC');
  PERFORM places.jaa_settings_save(base, 'tester');
  PERFORM pg_temp.must((SELECT schedule FROM cron.job WHERE jobname = 'jaa-pull') = '30 1 * * 0,2', 'one job');
  UPDATE places.jaa_pull SET login_state = 'refused'; PERFORM private.jaa_schedule();
  PERFORM pg_temp.must(NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'jaa-pull'), 'a refused login stops the schedule');
  PERFORM pg_temp.raises($q$SELECT places.jaa_pull_start('schedule')$q$, 'didn''t accept');
  PERFORM places.jaa_login_save('roam', 'jt pass three', 'tester');
  PERFORM pg_temp.must(EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'jaa-pull'), 'a new login starts it again');
  PERFORM places.jaa_settings_save(base || '{"schedule_on":false}', 'tester');
  PERFORM pg_temp.must(NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'jaa-pull'), 'switched off');
  PERFORM pg_temp.raises(format('SELECT places.jaa_settings_save(%L, ''tester'')', base || '{"days":[]}'), 'at least one day');
  PERFORM pg_temp.raises(format('SELECT places.jaa_settings_save(%L, ''tester'')', base || jsonb_build_object('skip_fuels', places.jaa_settings_get()->'fuels')), 'at least one fuel');
END $$;

-- Pulls: one at a time, a stuck one is let go, an odd file waits for a person.
DO $$
DECLARE run uuid; v jsonb; rows jsonb; n int;
BEGIN
  run := places.jaa_pull_start('tester');
  PERFORM pg_temp.raises($q$SELECT places.jaa_pull_start('schedule')$q$, 'already getting');
  UPDATE places.jaa_pull_run SET started_at = now() - interval '6 minutes' WHERE id = run;
  run := places.jaa_pull_start('schedule');
  PERFORM pg_temp.must((SELECT count(*) FROM places.jaa_pull_run WHERE outcome = 'failed') = 1, 'the stuck one is closed');
  PERFORM places.jaa_pull_fail(run, 'JAA is down');
  PERFORM pg_temp.must(places.jaa_pull_alert() = 'failed', 'told');
  UPDATE places.jaa_pull SET tell_failed = false;
  PERFORM pg_temp.must(places.jaa_pull_alert() IS NULL, 'not told');
  UPDATE places.jaa_pull SET tell_failed = true;

  DELETE FROM places.jaa_site; DELETE FROM places.jaa_batch;
  -- As the stations were at the start; the checks above changed some.
  UPDATE places.place SET status = 'verified', duplicate_of = NULL WHERE id IN ('jt-old', 'jt-gil', 'jt-kew', 'jt-far');
  SELECT jsonb_agg(jsonb_build_object('company', 'RUBIS', 'station', 'JP ' || i, 'address', i || ' TEST ROAD', 'parish', CASE WHEN i > 15 THEN 'Portland' ELSE 'St. Ann' END,
    'fuel', f, 'price', '200', 'price_date', pg_temp.today(1))) INTO rows FROM generate_series(1, 20) i, unnest(ARRAY['E10 - 87', 'E10 - 90', 'Diesel', 'ULSD']) f;
  v := places.jaa_pull_finish(places.jaa_pull_start('tester'), rows);
  PERFORM pg_temp.must(v->>'outcome' = 'held' AND v->>'message' LIKE 'This is the first file%' AND NOT EXISTS (SELECT 1 FROM places.jaa_batch), 'the first file waits');
  PERFORM pg_temp.must(places.jaa_pull_alert() = 'held', 'told it waits');
  PERFORM pg_temp.raises($q$SELECT places.jaa_pull_held(gen_random_uuid(), true, 'tester')$q$, 'already answered');
  v := places.jaa_pull_held((v->>'run')::uuid, true, 'tester');
  PERFORM pg_temp.must(v->>'outcome' = 'saved' AND (SELECT count(*) FROM places.jaa_price) = 80 AND places.jaa_pull_alert() IS NULL, 'a person saves it');
  PERFORM pg_temp.raises($q$SELECT places.jaa_pull_held((SELECT id FROM places.jaa_pull_run ORDER BY started_at DESC LIMIT 1), true, 'tester')$q$, 'already answered');
  PERFORM pg_temp.must(places.jaa_pull_finish(places.jaa_pull_start('tester'), rows)->>'outcome' = 'same', 'the same file');
  v := places.jaa_pull_finish(places.jaa_pull_start('schedule'), (SELECT jsonb_agg(r || jsonb_build_object('price', '205', 'price_date', pg_temp.today())) FROM jsonb_array_elements(rows) r));
  PERFORM pg_temp.must(v->>'outcome' = 'saved' AND (SELECT count(*) FROM places.jaa_batch) = 2, 'a normal file saves itself');
  v := places.jaa_pull_finish(places.jaa_pull_start('schedule'), (SELECT jsonb_agg(r || jsonb_build_object('price', '240', 'price_date', pg_temp.today())) FROM jsonb_array_elements(rows) r));
  PERFORM pg_temp.must(v->>'outcome' = 'held' AND v->>'message' LIKE '%87 went from about J$205 to J$240%', 'a big jump waits: ' || v::text);
  PERFORM places.jaa_pull_held((v->>'run')::uuid, false, 'tester');
  PERFORM pg_temp.must((SELECT count(*) FROM places.jaa_batch) = 2 AND NOT EXISTS (SELECT 1 FROM places.jaa_pull_run WHERE held_rows IS NOT NULL), 'thrown away');
  v := places.jaa_pull_finish(places.jaa_pull_start('schedule'), (SELECT jsonb_agg(r || jsonb_build_object('price', '206', 'price_date', pg_temp.today())) FROM jsonb_array_elements(rows) r WHERE r->>'station' NOT IN ('JP 1', 'JP 2', 'JP 3')));
  PERFORM pg_temp.must(v->>'outcome' = 'held' AND v->>'message' LIKE '3 stations are missing%', 'missing stations wait');
  v := places.jaa_pull_finish(places.jaa_pull_start('schedule'), (SELECT jsonb_agg(r) FROM jsonb_array_elements(rows) r WHERE r->>'fuel' <> 'ULSD'));
  PERFORM pg_temp.must(v->>'outcome' = 'failed' AND v->>'message' LIKE '%no prices for ULSD%' AND (SELECT count(*) FROM places.jaa_batch) = 2, 'a bad file changes nothing');

  -- Leaving out: at once, both ways, and the file itself stays whole.
  UPDATE places.jaa_pull SET skip_parishes = '{Portland}', skip_fuels = '{ULSD}';
  PERFORM pg_temp.must((places.jaa_overview()->'counts'->>'todo')::int = 15 AND (places.jaa_site_list()->>'total')::int = 15, 'parish left out');
  PERFORM pg_temp.must((SELECT count(*) FROM places.jaa_price_state()) = 45 AND (places.jaa_price_list('ulsd')->>'total')::int = 0, 'fuel left out');
  PERFORM pg_temp.must(places.jaa_settings_get()->'parishes' = '["Portland", "St. Ann"]' AND (SELECT count(*) FROM places.jaa_price p JOIN (SELECT batch_id FROM places.jaa_batch ORDER BY read_at DESC LIMIT 1) b USING (batch_id)) = 80, 'still offered, still stored');
  UPDATE places.jaa_pull SET skip_parishes = '{}', skip_fuels = '{}', skip_companies = '{RUBIS}';
  PERFORM pg_temp.must((places.jaa_overview()->'counts'->>'todo')::int = 0, 'brand left out');
  UPDATE places.jaa_pull SET skip_companies = '{}';
  PERFORM pg_temp.must((places.jaa_overview()->'counts'->>'todo')::int = 20, 'back again');

  PERFORM places.jaa_login_forget('tester');
  SELECT count(*) INTO n FROM vault.secrets WHERE name = 'jaa_login_password';
  PERFORM pg_temp.must(n = 0 AND (SELECT login_state = 'none' AND username IS NULL FROM places.jaa_pull), 'forgotten for good');
END $$;

-- The password only ever goes to JAA.
DO $$ BEGIN
  PERFORM pg_temp.must(pg_get_functiondef('private.jaa_ask(text,text,jsonb,text)'::regprocedure) LIKE '%private.jaa_origin() || p_path%', 'one address');
END $$;

-- Only the server can reach it.
DO $$
DECLARE r text; t text; f record;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    FOREACH t IN ARRAY ARRAY['jaa_batch', 'jaa_site', 'jaa_price', 'jaa_pull', 'jaa_pull_run'] LOOP
      PERFORM pg_temp.must(NOT has_table_privilege(r, 'places.' || t, 'SELECT, INSERT, UPDATE, DELETE'), r || ' on ' || t);
      PERFORM pg_temp.must((SELECT relrowsecurity FROM pg_class WHERE oid = ('places.' || t)::regclass), 'row rules on ' || t);
    END LOOP;
    FOR f IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE (n.nspname = 'places' AND p.proname LIKE 'jaa\_%') OR (n.nspname = 'private' AND (p.proname LIKE 'jaa\_%' OR p.proname = 'invoke_jaa_pull')) LOOP
      PERFORM pg_temp.must(NOT has_function_privilege(r, f.oid, 'EXECUTE'), r || ' runs ' || f.oid::regprocedure);
    END LOOP;
  END LOOP;
END $$;

SELECT 'JAA list checks passed' AS result;
-- Match up (§18): our verified stations with JAA's beside them. Same address, maybe, none, done.
CREATE FUNCTION pg_temp.mine(p_id text) RETURNS jsonb LANGUAGE sql AS $$ SELECT r FROM jsonb_array_elements(places.jaa_match_list()->'rows') r WHERE r->>'id' = p_id $$;
CREATE FUNCTION pg_temp.grp(p_id text) RETURNS text LANGUAGE sql AS $$ SELECT pg_temp.mine(p_id)->>'group' $$;
CREATE FUNCTION pg_temp.pair(p_place text, p_name text) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('place', p_place, 'site', pg_temp.site(p_name)) $$;
DO $$
DECLARE r jsonb; before text; rows1 jsonb; gone jsonb;
BEGIN
  DELETE FROM places.jaa_site; DELETE FROM places.jaa_batch;
  -- As the stations were at the start; the checks above changed some.
  UPDATE places.place SET status = 'verified', duplicate_of = NULL WHERE id IN ('jt-old', 'jt-gil', 'jt-kew', 'jt-far');
  rows1 := jsonb_build_array(
    pg_temp.r('1', 'TOTAL JAMAICA', 'JT TOTAL SPANISH TOWN', '77 OLD HARBOUR ROAD, SPANISH TOWN', 'St. Catherine', 'E10 - 87', 200),
    pg_temp.r('2', 'TOTAL JAMAICA', 'JT KEW A', '22-24 KEW ROAD', 'Kingston & St. Andrew', 'E10 - 87', 201),
    pg_temp.r('3', 'TOTAL JAMAICA', 'JT KEW B', '22-24 KEW ROAD', 'Kingston & St. Andrew', 'E10 - 87', 202),
    pg_temp.r('4', 'TOTAL JAMAICA', 'JT TOTAL GILMOUR DRIVE', 'GILMOUR DRIVE', 'Kingston & St. Andrew', 'E10 - 87', 203),
    pg_temp.r('5', 'RUBIS', 'JT ELSEWHERE', '3 MAIN STREET', 'Portland', 'E10 - 87', 204), pg_temp.r('7', 'RUBIS', 'JT ELSEWHERE', '3 MAIN STREET', 'Portland', 'E10 - 90', 214),
    pg_temp.r('8', 'RUBIS', 'JT ELSEWHERE', '3 MAIN STREET', 'Portland', 'Diesel', 215), pg_temp.r('9', 'RUBIS', 'JT ELSEWHERE', '3 MAIN STREET', 'Portland', 'ULSD', 225));
  PERFORM pg_temp.file(rows1);
  before := pg_temp.ours();
  -- The same file without the first station, and two others so it isn't refused as too short.
  gone := (rows1 - 0) || jsonb_build_array(pg_temp.r('10', 'RUBIS', 'JT OTHER', '1 X ROAD', 'Hanover', 'E10 - 87', 200), pg_temp.r('11', 'RUBIS', 'JT OTHER TWO', '2 X ROAD', 'Hanover', 'E10 - 87', 200));

  PERFORM pg_temp.must(pg_temp.grp('jt-old') = 'same' AND pg_temp.grp('jt-kew') = 'maybe' AND pg_temp.grp('jt-gil') = 'maybe' AND pg_temp.grp('jt-far') = 'none',
    '18: groups ' || concat_ws(',', pg_temp.grp('jt-old'), pg_temp.grp('jt-kew'), pg_temp.grp('jt-gil'), pg_temp.grp('jt-far')));
  PERFORM pg_temp.must(pg_temp.mine('jt-pend') IS NULL, '18: only verified stations');
  PERFORM pg_temp.must(jsonb_array_length(pg_temp.mine('jt-kew')->'offers') = 2, '18: two at one address are both offered');
  r := pg_temp.mine('jt-old')->'offers'->0;
  PERFORM pg_temp.must((r->>'same_brand')::boolean AND (r->>'same_number')::boolean AND (r->>'same_street')::boolean AND (r->>'same_parish')::boolean, '18: everything the same ' || r::text);
  PERFORM pg_temp.must((places.jaa_match_card('jt-far', pg_temp.site('JT ELSEWHERE'))->>'same_number')::boolean IS FALSE, '18: another number');

  -- Ticked together: the right one is matched, one that isn't at the same address is refused, and the rest go through.
  r := places.jaa_match_save(jsonb_build_array(pg_temp.pair('jt-far', 'JT ELSEWHERE'), pg_temp.pair('jt-old', 'JT TOTAL SPANISH TOWN')), true, 'tester');
  PERFORM pg_temp.must((r->>'matched')::int = 1 AND r->'failed'->0->>'place' = 'jt-far', '18: bulk ' || r::text);
  PERFORM pg_temp.must(pg_temp.grp('jt-old') = 'done' AND (pg_temp.mine('jt-old')->'answer'->>'matched')::boolean, '18: matched is done');
  -- A pair answered on purpose needs no same address. A matched station isn't matched twice, and one not verified is refused.
  PERFORM pg_temp.must((places.jaa_match_save(jsonb_build_array(pg_temp.pair('jt-far', 'JT ELSEWHERE')), false, 'tester')->>'matched')::int = 1, '18: one by one');
  PERFORM pg_temp.must(places.jaa_match_save(jsonb_build_array(pg_temp.pair('jt-far', 'JT KEW A')), false, 'tester')->'failed'->0->>'message' LIKE 'That station is already matched%', '18: never twice');
  PERFORM pg_temp.must(places.jaa_match_save(jsonb_build_array(pg_temp.pair('jt-pend', 'JT KEW A')), false, 'tester')->'failed'->0->>'message' LIKE 'That station isn''t in your verified%', '18: only verified');

  -- "Not this one" stays said; asking for it again brings it back.
  PERFORM places.jaa_match_act('jt-gil', 'no', ARRAY[pg_temp.site('JT TOTAL GILMOUR DRIVE')], 'tester');
  PERFORM pg_temp.must(pg_temp.grp('jt-gil') = 'none' AND (pg_temp.mine('jt-gil')->>'said_no')::int = 1, '18: no is remembered');
  PERFORM pg_temp.file(rows1 || jsonb_build_array(pg_temp.r('6', 'RUBIS', 'JT OTHER', '1 X ROAD', 'Hanover', 'E10 - 87', 200)));
  PERFORM pg_temp.must(pg_temp.grp('jt-gil') = 'none', '18: ...after a new file too');
  PERFORM places.jaa_match_act('jt-gil', 'again', '{}', 'tester');
  PERFORM pg_temp.must(pg_temp.grp('jt-gil') = 'maybe', '18: suggested again');

  -- Not on JAA, until JAA lists a new one like it. Undo. Matching it from the JAA list clears it.
  PERFORM places.jaa_match_act('jt-gil', 'not_listed', '{}', 'tester');
  PERFORM pg_temp.must(pg_temp.grp('jt-gil') = 'done' AND NOT (pg_temp.mine('jt-gil')->'answer'->>'matched')::boolean, '18: not on JAA is done');
  UPDATE places.jaa_not_listed SET decided_at = decided_at - interval '1 day' WHERE place_id = 'jt-gil';
  PERFORM pg_temp.must(pg_temp.grp('jt-gil') = 'maybe', '18: a newer JAA station opens it again');
  PERFORM places.jaa_match_act('jt-gil', 'undo', '{}', 'tester');
  PERFORM pg_temp.must(NOT EXISTS (SELECT 1 FROM places.jaa_not_listed WHERE place_id = 'jt-gil'), '18: undo');
  PERFORM pg_temp.must(pg_temp.refused('select places.jaa_match_act(''jt-gil'', ''undo'', ''{}'', ''t'')', 'There is nothing to undo%'), '18: nothing to undo');
  PERFORM places.jaa_match_act('jt-gil', 'not_listed', '{}', 'tester');
  PERFORM places.jaa_decide(pg_temp.site('JT TOTAL GILMOUR DRIVE'), 'link', 'jt-gil', NULL, NULL, 'tester');
  PERFORM pg_temp.must((pg_temp.mine('jt-gil')->'answer'->>'matched')::boolean AND NOT EXISTS (SELECT 1 FROM places.jaa_not_listed), '18: matching clears not on JAA');
  PERFORM pg_temp.must(pg_temp.refused('select places.jaa_match_act(''jt-gil'', ''not_listed'', ''{}'', ''t'')', 'That station is already matched%'), '18: matched can''t be not on JAA');
  PERFORM places.jaa_match_act('jt-gil', 'undo', '{}', 'tester');
  PERFORM pg_temp.must(pg_temp.grp('jt-gil') = 'maybe', '18: undo a match');

  -- JAA drops a matched station: it is waiting again and says what it was, and can be matched to another.
  PERFORM pg_temp.file(gone);
  PERFORM pg_temp.must(pg_temp.grp('jt-old') <> 'done' AND pg_temp.mine('jt-old')->>'was' = 'JT TOTAL SPANISH TOWN', '18: gone from JAA');
  PERFORM pg_temp.file(rows1 || jsonb_build_array(pg_temp.r('12', 'RUBIS', 'JT OTHER', '1 X ROAD', 'Hanover', 'E10 - 87', 201)));
  PERFORM pg_temp.must(pg_temp.grp('jt-old') = 'done', '18: back on JAA, still matched');
  PERFORM pg_temp.file(gone || jsonb_build_array(pg_temp.r('12', 'RUBIS', 'JT OTHER', '1 X ROAD', 'Hanover', 'E10 - 90', 211)));
  PERFORM pg_temp.must((places.jaa_match_save(jsonb_build_array(pg_temp.pair('jt-old', 'JT KEW B')), false, 'tester')->>'matched')::int = 1 AND pg_temp.grp('jt-old') = 'done', '18: matched to another');
  -- Ours merged into another: the match follows it.
  UPDATE places.place SET duplicate_of = 'jt-kew' WHERE id = 'jt-old';
  PERFORM pg_temp.must(pg_temp.mine('jt-old') IS NULL AND pg_temp.grp('jt-kew') = 'done', '18: follows a merge');
  UPDATE places.place SET duplicate_of = NULL WHERE id = 'jt-old';

  -- Search: only unanswered ones, by words, brand and parish.
  PERFORM pg_temp.must((places.jaa_match_search('jt-kew', 'kew')->>'total')::int = 1, '18: search leaves out answered ones');
  PERFORM pg_temp.must((places.jaa_match_search('jt-kew', NULL, true, true)->>'total')::int = 2, '18: same brand and parish');
  PERFORM pg_temp.must((places.jaa_match_search('jt-kew', 'road kew total')->>'total')::int = 1, '18: words in any order');
  PERFORM pg_temp.must((places.jaa_match_search('jt-kew', 'totalenergies kew')->>'total')::int = 1, '18: the brand as the card spells it');
  UPDATE places.jaa_site SET company = 'INDEPENDENT' WHERE station_name = 'JT OTHER';
  UPDATE places.place SET brand_id = (SELECT id FROM places.brand WHERE slug = 'independent') WHERE id = 'jt-pend';
  PERFORM pg_temp.must((places.jaa_match_card('jt-pend', pg_temp.site('JT OTHER'))->>'same_brand')::boolean AND (places.jaa_match_search('jt-pend', 'other', true)->>'total')::int = 1, '18: independent is independent');
  UPDATE places.place SET brand_id = (SELECT id FROM places.brand WHERE slug = 'rubis') WHERE id = 'jt-pend';
  PERFORM pg_temp.must((places.jaa_match_search('jt-kew', 'nothing like it')->>'total')::int = 0, '18: nothing found');
  PERFORM pg_temp.must(before = pg_temp.ours(), '18: our stations and prices are byte for byte the same');
  PERFORM pg_temp.must(NOT has_function_privilege('authenticated', 'places.jaa_match_list()', 'execute') AND NOT has_function_privilege('anon', 'places.jaa_match_save(jsonb, boolean, text)', 'execute')
    AND NOT has_table_privilege('authenticated', 'places.jaa_not_match', 'select') AND has_function_privilege('service_role', 'places.jaa_match_list()', 'execute'), '18: only the server');
END $$;

ROLLBACK;
