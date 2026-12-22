-- Dominion Fuel revamp S2: one live-price rule, one station count, merge moves everything,
-- pin checked or moved (docs/plans/dominion-fuel-revamp.md §6 Rules 4, 5, 6; §11 findings 7, 9, 10).
-- Rolls back. Run after migrations, not on its own.
BEGIN;

INSERT INTO places.brand (id, slug, name, active, sort)
VALUES ('7d000000-0000-4000-8000-000000000001', 'fr-test-brand', 'FR Test Brand', true, 999)
ON CONFLICT (id) DO NOTHING;

INSERT INTO places.place (id, place_type, name, brand_id, lat, lng, status, pin_state)
VALUES
  -- A live E10-87 price.
  ('fr-a', 'gas_station', 'FR Live A', '7d000000-0000-4000-8000-000000000001', 17.9474, -77.0712, 'verified', 'confirmed'),
  -- Two live grades at one station: the price rows are 3, the stations with a live price are 2.
  ('fr-b', 'gas_station', 'FR Live B', '7d000000-0000-4000-8000-000000000001', 17.9600, -77.0900, 'pending', 'unchecked'),
  -- Merge pair: both have price rows; the kept station has an open check too.
  ('fr-keep', 'gas_station', 'FR Keep', '7d000000-0000-4000-8000-000000000001', 17.9900, -77.1200, 'verified', 'confirmed'),
  ('fr-drop', 'gas_station', 'FR Drop', '7d000000-0000-4000-8000-000000000001', 18.0100, -77.1400, 'pending', 'unchecked'),
  -- Verify gate: pin known to be off.
  ('fr-v', 'gas_station', 'FR Verify Gate', '7d000000-0000-4000-8000-000000000001', 18.1500, -77.3000, 'pending', 'offset'),
  -- Second merge pair: only the dropped station has an open check, so the check moves.
  ('fr-keep2', 'gas_station', 'FR Keep Two', null, 18.2000, -77.3500, 'pending', 'unchecked'),
  ('fr-drop2', 'gas_station', 'FR Drop Two', null, 18.2200, -77.3700, 'pending', 'unchecked');

-- Aliases + facilities on the dropped station.
INSERT INTO places.place_alias (place_id, kind, raw_value, normalized_value, source)
VALUES ('fr-drop', 'gps', 'fr old pin', 'fr old pin', 'import');
-- A company's card-statement name: it must stay that company's after the merge.
INSERT INTO places.place_alias (place_id, kind, organization_id, issuer, raw_value, normalized_value, source)
VALUES ('fr-drop', 'merchant_name', 'fr-org-1', 'fr-bank', 'FR DROP SS', 'fr drop ss', 'import');
INSERT INTO places.place_facility (place_id, facility_type, source)
VALUES ('fr-drop', 'fuel_pump', 'admin');

-- Current prices:
--   fr-a  e10_87  live
--   fr-b  e10_87  live, e10_90 live
--   fr-keep  e10_87 future but outdated (not live), diesel older, e10_90 keep and future but outdated
--   fr-drop  e10_87 expired (not live), diesel newer, e10_90 older and expired
INSERT INTO places.price_current
  (station_id, grade, price_per_litre, observed_at, place_id, confidence, report_count, valid_until, outdated, last_report_at)
VALUES
  ('fr-a', 'e10_87', 205, now() - interval '10 minutes', 'fr-a', 'medium', 1, now() + interval '3 days', false, now() - interval '10 minutes'),
  ('fr-b', 'e10_87', 210, now() - interval '20 minutes', 'fr-b', 'medium', 1, now() + interval '3 days', false, now() - interval '20 minutes'),
  ('fr-b', 'e10_90', 225, now() - interval '25 minutes', 'fr-b', 'medium', 1, now() + interval '3 days', false, now() - interval '25 minutes'),
  ('fr-keep', 'e10_87', 200, now() - interval '2 hours', 'fr-keep', 'medium', 1, now() + interval '3 days', true, now() - interval '2 hours'),
  ('fr-drop', 'e10_87', 215, now() - interval '1 hour', 'fr-drop', 'medium', 1, now() - interval '1 hour', false, now() - interval '1 hour'),
  ('fr-keep', 'diesel', 300, now() - interval '3 hours', 'fr-keep', 'medium', 1, now() - interval '1 hour', false, now() - interval '3 hours'),
  ('fr-drop', 'diesel', 290, now() - interval '1 hour', 'fr-drop', 'medium', 1, now() - interval '1 hour', false, now() - interval '1 hour'),
  ('fr-keep', 'e10_90', 230, now() - interval '30 minutes', 'fr-keep', 'medium', 1, now() + interval '3 days', true, now() - interval '30 minutes'),
  ('fr-drop', 'e10_90', 235, now() - interval '1 day', 'fr-drop', 'medium', 1, now() - interval '1 day', false, now() - interval '1 day');

-- Price reports (both sources behind places.price_report), plus the other place_id tables.
INSERT INTO places.fleet_price_report
  (id, fuel_entry_id, organization_id, place_id, grade, grade_source, litres, amount, reported_at)
VALUES
  ('7f000000-0000-4000-8000-000000000001', 'fr-fill-entry-1', 'fr-org', 'fr-drop', 'e10_87', 'fill', 30, 6000, now());

INSERT INTO places.plug_price_report
  (id, fuel_log_id, reporter_hash, place_id, grade, grade_source, litres, amount, station_match, reported_at)
VALUES
  ('7f000000-0000-4000-8000-000000000002', gen_random_uuid(), 'fr-reporter-hash', 'fr-drop', 'e10_87', 'user_changed', 20, 4200, 'manual', now());

INSERT INTO places.price_observation (station_id, grade, price_per_litre, origin_app, in_band, place_id)
VALUES ('fr-drop', 'e10_87', 210, 'manual', true, 'fr-drop');

INSERT INTO places.published_fuel_price
  (place_id, grade, price_per_litre, report_count, fleet_count, plug_count, confidence, petrojam_week,
   window_start, window_end, valid_until)
VALUES
  ('fr-drop', 'e10_87', 210, 1, 1, 0, 'medium', current_date, now() - interval '1 day', now(), now() + interval '3 days');

INSERT INTO places.place_capability (place_id, station_id, kind, details)
VALUES ('fr-drop', 'fr-drop', 'fuel', '{}'::jsonb);

INSERT INTO places.place_change_proposal (place_id, kind, payload)
VALUES ('fr-drop', 'rename', '{}'::jsonb);

INSERT INTO places.place_evidence (place_id, user_hash, origin_app)
VALUES ('fr-drop', 'fr-user-hash', 'manual');

-- Station checks: an open check on the dropped station and another on the kept station (the
-- collision case), plus a lone open check on fr-drop2 (the simple move case).
INSERT INTO places.station_check (id, why, place_id, lat, lng, status)
VALUES
  ('7e000000-0000-4000-8000-000000000001', 'no_station', 'fr-drop', 18.01, -77.14, 'open'),
  ('7e000000-0000-4000-8000-000000000002', 'no_station', 'fr-keep', 17.99, -77.12, 'open'),
  ('7e000000-0000-4000-8000-000000000003', 'pending_station', 'fr-drop2', 18.22, -77.37, 'open');

INSERT INTO places.station_check_item (check_id, source, ref_id)
VALUES
  ('7e000000-0000-4000-8000-000000000001', 'fleet_fill', 'fr-fill-1'),
  ('7e000000-0000-4000-8000-000000000001', 'price_report', 'fr-report-1'),
  ('7e000000-0000-4000-8000-000000000002', 'fleet_fill', 'fr-fill-2'),
  ('7e000000-0000-4000-8000-000000000003', 'plug_pin', 'fr-pin-1');

-- The fill whose station link points at the dropped station. Found by its station_check_item row.
INSERT INTO fleet.transactions (id, organization_id, legacy_kv_id, category, type, amount, payload_json)
VALUES (
  'fr-fill-1', 'fr-org', 'transaction:fr-fill-1', 'Fuel', 'Fuel', 6000,
  '{"amount":6000,"litres":30,"odometer":12345,"matchedStationId":"fr-drop","metadata":{"matchedStationId":"fr-drop","stationResolution":{"state":"verified","stationId":"fr-drop"},"amount":6000,"litres":30,"odometer":12345}}'::jsonb
);

DO $$
DECLARE
  r jsonb;
  ov jsonb;
  pe jsonb;
  sa jsonb;
  failed boolean;
  v_sl1 int; v_f1 int; v_p1 int; v_g1 int;
  v_sl_total int; v_sl_ver int; v_sl_pend int;
  v_grade87 int;
  v_amount numeric;
  v_pay_amount numeric;
  v_pay_litres numeric;
  v_pay_odometer numeric;
  v_before text;
  v_after text;
  v_missing text[];
  v_tx jsonb;
  v_n int;
BEGIN
  -- 1. Live-price rule boundaries: future AND not outdated is the only live combination.
  IF NOT places.price_is_live(now() + interval '1 day', false) THEN
    RAISE EXCEPTION 'a future price that is not outdated was not live';
  END IF;
  IF places.price_is_live(now() + interval '1 day', true) THEN
    RAISE EXCEPTION 'a future price flagged outdated counted as live';
  END IF;
  IF places.price_is_live(now() - interval '1 day', false) THEN
    RAISE EXCEPTION 'an expired price that is not flagged counted as live';
  END IF;
  IF places.price_is_live(now() - interval '1 day', true) THEN
    RAISE EXCEPTION 'an expired, outdated price counted as live';
  END IF;
  IF places.price_is_live(NULL, false) THEN
    RAISE EXCEPTION 'a price with no valid_until counted as live';
  END IF;

  -- 2. Live-price count is the same from station_list_row, fuel_overview and price_engine_overview.
  --    The fixture has 3 live price rows at 2 stations (fr-b has E10-87 and E10-90); the three
  --    pages all count stations with a live price, so all three must agree. Both live stations
  --    also have a live E10-87 price, which is the grade station_list_row shows.
  SELECT count(*) INTO v_sl1 FROM places.station_list_row WHERE price_e10_87 IS NOT NULL AND NOT price_outdated;
  v_f1 := (places.fuel_overview()->'prices'->>'live')::int;
  v_p1 := (places.price_engine_overview()->>'livePrices')::int;
  SELECT coalesce((g->>'live')::int, 0) INTO v_g1
  FROM jsonb_array_elements(places.fuel_overview()->'prices'->'by_grade') g WHERE g->>'grade' = 'e10_87';
  v_g1 := coalesce(v_g1, 0);

  IF v_sl1 <> v_f1 THEN
    RAISE EXCEPTION 'live price count differs: station_list_row=% fuel_overview=%', v_sl1, v_f1;
  END IF;
  IF v_f1 <> v_p1 THEN
    RAISE EXCEPTION 'live price count differs: fuel_overview=% price_engine_overview=%', v_f1, v_p1;
  END IF;
  IF v_sl1 <> v_g1 THEN
    RAISE EXCEPTION 'E10-87 live price count differs: station_list_row=% fuel_overview by_grade=%', v_sl1, v_g1;
  END IF;
  -- The fixture must actually add live prices (2 stations: fr-a and fr-b), or the check is hollow.
  IF v_sl1 < 2 THEN
    RAISE EXCEPTION 'fixture live prices missing: station_list_row live count=%', v_sl1;
  END IF;
  -- fr-a's E10-87 is live; fr-keep's E10-87 (future + outdated) and fr-drop's E10-87 (expired) are not.
  IF (SELECT price_e10_87 FROM places.station_list_row WHERE id = 'fr-a') IS NULL THEN
    RAISE EXCEPTION 'fr-a live E10-87 price is missing from station_list_row';
  END IF;
  IF (SELECT price_e10_87 FROM places.station_list_row WHERE id = 'fr-keep') IS NOT NULL
     OR NOT (SELECT price_outdated FROM places.station_list_row WHERE id = 'fr-keep') THEN
    RAISE EXCEPTION 'fr-keep future+outdated price counted live in station_list_row';
  END IF;
  IF (SELECT price_e10_87 FROM places.station_list_row WHERE id = 'fr-drop') IS NOT NULL
     OR NOT (SELECT price_outdated FROM places.station_list_row WHERE id = 'fr-drop') THEN
    RAISE EXCEPTION 'fr-drop expired price counted live in station_list_row';
  END IF;

  -- 3. Station totals are the same number from all three pages, and all read station_list_row.
  SELECT count(*), count(*) FILTER (WHERE status = 'verified'), count(*) FILTER (WHERE status = 'pending')
    INTO v_sl_total, v_sl_ver, v_sl_pend
  FROM places.station_list_row;

  ov := places.fuel_overview();
  pe := places.price_engine_overview();
  sa := places.station_analytics('e10_87');

  IF (ov->'stations'->>'total')::int <> v_sl_total THEN
    RAISE EXCEPTION 'fuel_overview station total % <> station_list_row %', ov->'stations'->>'total', v_sl_total;
  END IF;
  IF (sa->'kpis'->>'stationsInScope')::int <> v_sl_total THEN
    RAISE EXCEPTION 'station_analytics stationsInScope % <> station_list_row %', sa->'kpis'->>'stationsInScope', v_sl_total;
  END IF;
  IF (ov->'stations'->>'verified')::int <> v_sl_ver
     OR (pe->>'verifiedStations')::int <> v_sl_ver
     OR (sa->'kpis'->>'verified')::int <> v_sl_ver THEN
    RAISE EXCEPTION 'verified station total differs: station_list_row=% fuel_overview=% price_engine_overview=% station_analytics=%',
      v_sl_ver, ov->'stations'->>'verified', pe->>'verifiedStations', sa->'kpis'->>'verified';
  END IF;
  IF (ov->'stations'->>'pending')::int <> v_sl_pend THEN
    RAISE EXCEPTION 'fuel_overview pending total % <> station_list_row %', ov->'stations'->>'pending', v_sl_pend;
  END IF;
  -- The parish and brand breakdowns also add up to the one station total.
  IF (SELECT coalesce(sum((p->>'stations')::int), 0) FROM jsonb_array_elements(pe->'parishes') p) <> v_sl_ver THEN
    RAISE EXCEPTION 'price_engine_overview parish station counts do not add up to verified stations %', v_sl_ver;
  END IF;
  IF (SELECT coalesce(sum((b->>'stations')::int), 0) FROM jsonb_array_elements(sa->'brands') b) <> v_sl_total THEN
    RAISE EXCEPTION 'station_analytics brand station counts do not add up to stationsInScope %', v_sl_total;
  END IF;

  -- 3b. The health view and station analytics use the same live rule.
  IF (SELECT h.outdated_share FROM places.price_engine_health h) IS DISTINCT FROM (
       SELECT CASE WHEN count(*) = 0 THEN 0::numeric
         ELSE (count(*) FILTER (WHERE NOT places.price_is_live(valid_until, outdated)))::numeric / count(*) END
       FROM places.price_current) THEN
    RAISE EXCEPTION 'price_engine_health.outdated_share does not use the live rule';
  END IF;
  IF (sa->'trust'->>'live')::int <> (
       SELECT count(*)::int FROM places.price_current pc
       WHERE pc.grade = 'e10_87' AND places.price_is_live(pc.valid_until, pc.outdated)
         AND EXISTS (SELECT 1 FROM places.station_list_row sl WHERE sl.id = pc.place_id)) THEN
    RAISE EXCEPTION 'station_analytics trust.live does not use the live rule';
  END IF;
  IF (SELECT coalesce(sum((p->>'live')::int), 0) FROM jsonb_array_elements(pe->'parishes') p) <> (
       SELECT count(distinct pc.place_id)::int FROM places.price_current pc
       JOIN places.station_list_row sl ON sl.id = pc.place_id
       WHERE sl.status = 'verified' AND places.price_is_live(pc.valid_until, pc.outdated)) THEN
    RAISE EXCEPTION 'price_engine_overview parish live counts do not use the live rule';
  END IF;

  -- 4. Verify gate: an offset pin (known to be off; Fleet skips it, the map hides it) is not checked.
  v_missing := places.station_verify_missing('fr-v');
  IF NOT ('Pin checked' = ANY (v_missing)) THEN
    RAISE EXCEPTION 'verify gate passed an offset pin: %', v_missing;
  END IF;
  UPDATE places.place SET pin_state = 'unchecked' WHERE id = 'fr-v';
  v_missing := places.station_verify_missing('fr-v');
  IF NOT ('Pin checked' = ANY (v_missing)) THEN
    RAISE EXCEPTION 'verify gate did not ask for Pin checked on an unchecked pin: %', v_missing;
  END IF;
  UPDATE places.place SET pin_state = 'confirmed' WHERE id = 'fr-v';
  v_missing := places.station_verify_missing('fr-v');
  IF 'Pin checked' = ANY (v_missing) THEN
    RAISE EXCEPTION 'verify gate refused a confirmed pin: %', v_missing;
  END IF;

  -- 5. A refused merge (same id twice, blank reason) changes nothing.
  SELECT md5(string_agg(x, '|' ORDER BY x)) INTO v_before FROM (
    SELECT to_jsonb(p)::text AS x FROM places.place p WHERE p.id IN ('fr-keep', 'fr-drop')
    UNION ALL SELECT to_jsonb(a)::text FROM places.place_alias a WHERE a.place_id IN ('fr-keep', 'fr-drop')
    UNION ALL SELECT to_jsonb(f)::text FROM places.place_facility f WHERE f.place_id IN ('fr-keep', 'fr-drop')
    UNION ALL SELECT to_jsonb(pc)::text FROM places.price_current pc WHERE pc.place_id IN ('fr-keep', 'fr-drop') OR pc.station_id IN ('fr-keep', 'fr-drop')
    UNION ALL SELECT to_jsonb(fpr)::text FROM places.fleet_price_report fpr WHERE fpr.place_id IN ('fr-keep', 'fr-drop')
    UNION ALL SELECT to_jsonb(ppr)::text FROM places.plug_price_report ppr WHERE ppr.place_id IN ('fr-keep', 'fr-drop')
    UNION ALL SELECT to_jsonb(c)::text FROM places.station_check c WHERE c.place_id IN ('fr-keep', 'fr-drop') OR c.resolved_place_id IN ('fr-keep', 'fr-drop')
    UNION ALL SELECT to_jsonb(i)::text FROM places.station_check_item i
      JOIN places.station_check c ON c.id = i.check_id
      WHERE c.place_id IN ('fr-keep', 'fr-drop') OR c.resolved_place_id IN ('fr-keep', 'fr-drop')
    UNION ALL SELECT to_jsonb(t)::text FROM fleet.transactions t WHERE t.id = 'fr-fill-1'
  ) s;

  failed := false;
  BEGIN
    PERFORM places.merge_place('fr-keep', 'fr-keep', 'FR same id', 'fr-actor');
  EXCEPTION WHEN OTHERS THEN failed := true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'merging a place into itself was accepted'; END IF;

  failed := false;
  BEGIN
    PERFORM places.merge_place('fr-keep', 'fr-drop', '   ', 'fr-actor');
  EXCEPTION WHEN OTHERS THEN failed := true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'merge with a blank reason was accepted'; END IF;

  SELECT md5(string_agg(x, '|' ORDER BY x)) INTO v_after FROM (
    SELECT to_jsonb(p)::text AS x FROM places.place p WHERE p.id IN ('fr-keep', 'fr-drop')
    UNION ALL SELECT to_jsonb(a)::text FROM places.place_alias a WHERE a.place_id IN ('fr-keep', 'fr-drop')
    UNION ALL SELECT to_jsonb(f)::text FROM places.place_facility f WHERE f.place_id IN ('fr-keep', 'fr-drop')
    UNION ALL SELECT to_jsonb(pc)::text FROM places.price_current pc WHERE pc.place_id IN ('fr-keep', 'fr-drop') OR pc.station_id IN ('fr-keep', 'fr-drop')
    UNION ALL SELECT to_jsonb(fpr)::text FROM places.fleet_price_report fpr WHERE fpr.place_id IN ('fr-keep', 'fr-drop')
    UNION ALL SELECT to_jsonb(ppr)::text FROM places.plug_price_report ppr WHERE ppr.place_id IN ('fr-keep', 'fr-drop')
    UNION ALL SELECT to_jsonb(c)::text FROM places.station_check c WHERE c.place_id IN ('fr-keep', 'fr-drop') OR c.resolved_place_id IN ('fr-keep', 'fr-drop')
    UNION ALL SELECT to_jsonb(i)::text FROM places.station_check_item i
      JOIN places.station_check c ON c.id = i.check_id
      WHERE c.place_id IN ('fr-keep', 'fr-drop') OR c.resolved_place_id IN ('fr-keep', 'fr-drop')
    UNION ALL SELECT to_jsonb(t)::text FROM fleet.transactions t WHERE t.id = 'fr-fill-1'
  ) s;
  IF v_before IS DISTINCT FROM v_after THEN
    RAISE EXCEPTION 'a refused merge changed the data';
  END IF;

  -- Snapshot the fill's money, litres and odometer before the real merge.
  SELECT t.amount, (t.payload_json->>'amount')::numeric, (t.payload_json->>'litres')::numeric,
         (t.payload_json->>'odometer')::numeric
    INTO v_amount, v_pay_amount, v_pay_litres, v_pay_odometer
  FROM fleet.transactions t WHERE t.id = 'fr-fill-1';

  -- 6. The real merge moves everything.
  PERFORM places.merge_place('fr-keep', 'fr-drop', 'FR merge the duplicates', 'fr-actor');

  IF (SELECT status || '/' || duplicate_of FROM places.place WHERE id = 'fr-drop') <> 'duplicate/fr-keep' THEN
    RAISE EXCEPTION 'the dropped station was not marked a duplicate of the kept one';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM places.place_alias WHERE place_id = 'fr-keep' AND normalized_value = 'fr old pin') THEN
    RAISE EXCEPTION 'merge did not move the alias';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM places.place_alias WHERE place_id = 'fr-keep' AND normalized_value = 'fr drop ss'
                 AND organization_id = 'fr-org-1' AND issuer = 'fr-bank') THEN
    RAISE EXCEPTION 'merge lost the company or issuer of a merchant-name alias';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM places.place_facility WHERE place_id = 'fr-keep' AND facility_type = 'fuel_pump') THEN
    RAISE EXCEPTION 'merge did not move the facility';
  END IF;

  IF (SELECT place_id FROM places.fleet_price_report WHERE id = '7f000000-0000-4000-8000-000000000001') <> 'fr-keep' THEN
    RAISE EXCEPTION 'merge did not move the fleet price report';
  END IF;
  IF (SELECT place_id FROM places.plug_price_report WHERE id = '7f000000-0000-4000-8000-000000000002') <> 'fr-keep' THEN
    RAISE EXCEPTION 'merge did not move the plug price report';
  END IF;
  IF EXISTS (SELECT 1 FROM places.price_report WHERE id IN ('7f000000-0000-4000-8000-000000000001', '7f000000-0000-4000-8000-000000000002') AND place_id <> 'fr-keep') THEN
    RAISE EXCEPTION 'places.price_report still shows a moved report on the dropped station';
  END IF;
  IF (SELECT place_id || '/' || station_id FROM places.price_observation WHERE station_id = 'fr-keep' AND grade = 'e10_87' LIMIT 1) <> 'fr-keep/fr-keep' THEN
    RAISE EXCEPTION 'merge did not move the price observation';
  END IF;
  IF EXISTS (SELECT 1 FROM places.published_fuel_price WHERE place_id = 'fr-drop') THEN
    RAISE EXCEPTION 'merge did not move the published price history';
  END IF;
  IF (SELECT place_id || '/' || station_id FROM places.place_capability WHERE kind = 'fuel' AND place_id = 'fr-keep' LIMIT 1) <> 'fr-keep/fr-keep' THEN
    RAISE EXCEPTION 'merge did not move the place capability';
  END IF;
  IF EXISTS (SELECT 1 FROM places.place_change_proposal WHERE place_id = 'fr-drop') THEN
    RAISE EXCEPTION 'merge did not move the change proposal';
  END IF;
  IF EXISTS (SELECT 1 FROM places.place_evidence WHERE place_id = 'fr-drop') THEN
    RAISE EXCEPTION 'merge did not move the place evidence';
  END IF;

  -- Current prices: one row per grade on the kept station, the newest observation wins.
  SELECT count(*) INTO v_n FROM places.price_current WHERE place_id = 'fr-keep' OR station_id = 'fr-keep';
  IF v_n <> 3 THEN RAISE EXCEPTION 'expected 3 current prices on the kept station, got %', v_n; END IF;
  IF EXISTS (SELECT 1 FROM places.price_current WHERE place_id = 'fr-drop' OR station_id = 'fr-drop') THEN
    RAISE EXCEPTION 'a current price was left on the dropped station';
  END IF;
  IF (SELECT price_per_litre::int FROM places.price_current WHERE place_id = 'fr-keep' AND grade = 'e10_87') <> 215 THEN
    RAISE EXCEPTION 'merge did not keep the newest E10-87 price on the kept station';
  END IF;
  IF (SELECT price_per_litre::int FROM places.price_current WHERE place_id = 'fr-keep' AND grade = 'diesel') <> 290 THEN
    RAISE EXCEPTION 'merge did not keep the newest diesel price on the kept station';
  END IF;
  IF (SELECT price_per_litre::int FROM places.price_current WHERE place_id = 'fr-keep' AND grade = 'e10_90') <> 230 THEN
    RAISE EXCEPTION 'merge did not keep the newest E10-90 price on the kept station';
  END IF;

  -- Station checks: the kept check survives; the dropped check's items moved into it and the
  -- dropped check is closed as linked with the reason.
  SELECT count(*) INTO v_n FROM places.station_check WHERE status = 'open' AND place_id IN ('fr-keep', 'fr-drop');
  IF v_n <> 1 THEN RAISE EXCEPTION 'expected one open check at most, got %', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM places.station_check WHERE id = '7e000000-0000-4000-8000-000000000002' AND status = 'open' AND place_id = 'fr-keep') THEN
    RAISE EXCEPTION 'the kept station''s own open check did not survive';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM places.station_check WHERE id = '7e000000-0000-4000-8000-000000000001' AND status = 'closed' AND resolution = 'linked' AND reason = 'FR merge the duplicates' AND resolved_place_id = 'fr-keep') THEN
    RAISE EXCEPTION 'the dropped open check was not closed as linked with the reason';
  END IF;
  IF (SELECT check_id FROM places.station_check_item WHERE source = 'fleet_fill' AND ref_id = 'fr-fill-1') <> '7e000000-0000-4000-8000-000000000002' THEN
    RAISE EXCEPTION 'the dropped check''s fill item was not moved into the kept check';
  END IF;
  IF (SELECT count(*) FROM places.station_check_item WHERE check_id = '7e000000-0000-4000-8000-000000000002') <> 3 THEN
    RAISE EXCEPTION 'the kept check does not hold all three merged items after the merge';
  END IF;

  -- Fill link moved by primary key; amount, litres and odometer unchanged.
  SELECT payload_json INTO v_tx FROM fleet.transactions WHERE id = 'fr-fill-1';
  IF v_tx->>'matchedStationId' <> 'fr-keep' THEN RAISE EXCEPTION 'fill link matchedStationId was not moved'; END IF;
  IF v_tx->'metadata'->>'matchedStationId' <> 'fr-keep' THEN RAISE EXCEPTION 'fill link metadata.matchedStationId was not moved'; END IF;
  IF v_tx->'metadata'->'stationResolution'->>'stationId' <> 'fr-keep' THEN RAISE EXCEPTION 'fill link stationResolution.stationId was not moved'; END IF;
  IF (SELECT amount FROM fleet.transactions WHERE id = 'fr-fill-1') <> v_amount
     OR (v_tx->>'amount')::numeric <> v_pay_amount
     OR (v_tx->>'litres')::numeric <> v_pay_litres
     OR (v_tx->>'odometer')::numeric <> v_pay_odometer THEN
    RAISE EXCEPTION 'merge changed a fill''s amount, litres or odometer';
  END IF;

  -- 7. Simple move case: the kept station has no open check, so the dropped open check moves.
  PERFORM places.merge_place('fr-keep2', 'fr-drop2', 'FR merge two', 'fr-actor');
  IF NOT EXISTS (SELECT 1 FROM places.station_check WHERE id = '7e000000-0000-4000-8000-000000000003' AND status = 'open' AND place_id = 'fr-keep2') THEN
    RAISE EXCEPTION 'a lone open check on the dropped station did not move to the kept station';
  END IF;
  IF EXISTS (SELECT 1 FROM places.station_check WHERE status = 'open' AND place_id = 'fr-drop2') THEN
    RAISE EXCEPTION 'an open check was left on the dropped station';
  END IF;

  -- 8. Grants: price_is_live and merge_place cannot be run by anon or authenticated.
  IF has_function_privilege('anon', 'places.price_is_live(timestamptz,boolean)', 'execute')
     OR has_function_privilege('authenticated', 'places.price_is_live(timestamptz,boolean)', 'execute') THEN
    RAISE EXCEPTION 'price_is_live is callable by anon or authenticated';
  END IF;
  IF has_function_privilege('anon', 'places.merge_place(text,text,text,text)', 'execute')
     OR has_function_privilege('authenticated', 'places.merge_place(text,text,text,text)', 'execute') THEN
    RAISE EXCEPTION 'merge_place is callable by anon or authenticated';
  END IF;
  IF NOT has_function_privilege('service_role', 'places.price_is_live(timestamptz,boolean)', 'execute')
     OR NOT has_function_privilege('service_role', 'places.merge_place(text,text,text,text)', 'execute') THEN
    RAISE EXCEPTION 'service_role cannot call price_is_live or merge_place';
  END IF;
END $$;

ROLLBACK;
