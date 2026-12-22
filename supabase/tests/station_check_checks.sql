-- Dominion Fuel revamp S1: Station checks (docs/plans/dominion-fuel-revamp.md §7, §10).
-- Rolls back. Run after migrations, not on its own.
BEGIN;

INSERT INTO places.brand (id, slug, name, active, sort)
VALUES ('5c000000-0000-4000-8000-000000000001', 'sc-test-brand', 'SC Test Brand', true, 999)
ON CONFLICT (id) DO NOTHING;

INSERT INTO places.place (id, place_type, name, brand_id, lat, lng, status, pin_state, geofence_m)
VALUES
  -- A verified station 252 m from the fill spot (Kenny's case: outside its 150 m fence).
  ('sc-buds', 'gas_station', 'SC Buds', '5c000000-0000-4000-8000-000000000001', 17.9474, -77.0712, 'verified', 'confirmed', 150),
  -- A pending station with no brand and an unchecked pin.
  ('sc-total', 'gas_station', 'SC Total', null, 17.9800, -77.1000, 'pending', 'unchecked', 150);
INSERT INTO places.place_facility (place_id, facility_type, source) VALUES ('sc-buds', 'fuel_pump', 'admin'), ('sc-total', 'fuel_pump', 'admin');

DO $$
DECLARE
  c1 uuid; c2 uuid; c3 uuid; c4 uuid; c5 uuid;
  r jsonb;
  n int;
  failed boolean;
BEGIN
  -- 1. Status list has not_a_station; an unknown status is refused.
  BEGIN
    UPDATE places.place SET status = 'nonsense' WHERE id = 'sc-total';
    RAISE EXCEPTION 'unknown status was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  UPDATE places.place SET status = 'not_a_station' WHERE id = 'sc-total';
  UPDATE places.place SET status = 'pending' WHERE id = 'sc-total';

  -- Start clean: checks already open on this database (test-copy fake fills) are closed for this rolled-back run.
  UPDATE places.station_check SET status = 'closed', resolution = 'withdrawn', resolved_at = now(), reason = 'checks start clean' WHERE status = 'open';
  UPDATE places.station_check_release SET done_at = now() WHERE done_at IS NULL;
  UPDATE places.place SET status = 'not_a_station' WHERE id LIKE 'tc-%';

  -- 2. Two fills 40 m apart, no station: one check. Same ref twice: still one item.
  c1 := places.open_or_join_station_check('fleet_fill', 'sc-tx-1', 'org-a', 17.9452, -77.0714, 8, null, 'outside_fence');
  c2 := places.open_or_join_station_check('fleet_fill', 'sc-tx-2', 'org-b', 17.9455, -77.0715, 9, null, 'outside_fence');
  c3 := places.open_or_join_station_check('fleet_fill', 'sc-tx-1', 'org-a', 17.9452, -77.0714, 8, null, 'outside_fence');
  IF c1 <> c2 OR c1 <> c3 THEN RAISE EXCEPTION 'fills at one spot made more than one check'; END IF;
  SELECT count(*) INTO n FROM places.station_check_item WHERE check_id = c1;
  IF n <> 2 THEN RAISE EXCEPTION 'expected 2 items in the spot check, got %', n; END IF;

  -- 3. A fill 1 km away opens a new check; a fill at the pending station joins that station's check.
  c4 := places.open_or_join_station_check('fleet_fill', 'sc-tx-3', 'org-a', 17.9540, -77.0714, 8, null, 'no_station');
  IF c4 = c1 THEN RAISE EXCEPTION 'a fill 1 km away joined the same check'; END IF;
  c5 := places.open_or_join_station_check('fleet_fill', 'sc-tx-4', 'org-a', 17.9801, -77.1001, 5, 'sc-total', 'pending_station');
  IF places.open_or_join_station_check('fleet_fill', 'sc-tx-5', 'org-b', 17.9802, -77.1002, 5, 'sc-total', 'pending_station') <> c5 THEN
    RAISE EXCEPTION 'a second fill at the pending station opened a second check';
  END IF;

  -- 3a. A location Roam can't trust gets its own check: it joins none, and no fill joins it.
  DECLARE u1 uuid; u2 uuid; u3 uuid;
  BEGIN
    u1 := places.open_or_join_station_check('fleet_fill', 'sc-u1', 'org-a', 17.9452, -77.0714, 8, null, 'gps_unclear', null, false, 'apart');
    IF u1 = c1 THEN RAISE EXCEPTION 'a doubtful fill joined another fill''s check'; END IF;
    u2 := places.open_or_join_station_check('fleet_fill', 'sc-u2', 'org-a', 17.9452, -77.0714, 8, null, 'gps_unclear', null, false, 'single');
    IF u2 = u1 THEN RAISE EXCEPTION 'two doubtful fills shared a check'; END IF;
    u3 := places.open_or_join_station_check('fleet_fill', 'sc-u3', 'org-a', 17.9452, -77.0714, 8, null, 'outside_fence');
    IF u3 <> c1 THEN RAISE EXCEPTION 'a good fill did not join the good check'; END IF;
    IF (SELECT gps_doubt FROM places.station_check WHERE id = u1) <> 'apart' THEN RAISE EXCEPTION 'the reason was not kept'; END IF;
    PERFORM places.withdraw_station_check_item('fleet_fill', x) FROM unnest(array['sc-u1','sc-u2','sc-u3']) x;
  END;

  -- 3b. Grouping distance: 149 m joins, 150 m and 151 m open new checks (plan test 34). 1 deg lat ~ 110.6 km here.
  DECLARE g0 uuid; g1 uuid; g2 uuid; g3 uuid; d149 double precision; d150 double precision; d151 double precision;
  BEGIN
    g0 := places.open_or_join_station_check('fleet_fill', 'sc-g0', 'org-a', 18.2000, -77.5000, 5, null, 'no_station');
    -- find latitudes at exactly 149/150/151 m north of g0
    SELECT 18.2000 + 149.0 / 110600, 18.2000 + 150.5 / 110600, 18.2000 + 152.0 / 110600 INTO d149, d150, d151;
    IF public.st_distance(public.st_makepoint(-77.5, 18.2)::public.geography, public.st_makepoint(-77.5, d149)::public.geography) >= 150 THEN
      RAISE EXCEPTION 'test spot for 149 m is not under 150 m';
    END IF;
    g1 := places.open_or_join_station_check('fleet_fill', 'sc-g1', 'org-a', d149, -77.5000, 5, null, 'no_station');
    IF g1 <> g0 THEN RAISE EXCEPTION 'a fill 149 m away did not join'; END IF;
    PERFORM places.withdraw_station_check_item('fleet_fill', 'sc-g1', 'test');
    g2 := places.open_or_join_station_check('fleet_fill', 'sc-g2', 'org-a', d150, -77.5000, 5, null, 'no_station');
    IF g2 = g0 THEN RAISE EXCEPTION 'a fill 150 m away joined'; END IF;
    PERFORM places.withdraw_station_check_item('fleet_fill', 'sc-g2', 'test');
    g3 := places.open_or_join_station_check('fleet_fill', 'sc-g3', 'org-a', d151, -77.5000, 5, null, 'no_station');
    IF g3 = g0 THEN RAISE EXCEPTION 'a fill 151 m away joined'; END IF;
    PERFORM places.withdraw_station_check_item('fleet_fill', 'sc-g0', 'test');
    PERFORM places.withdraw_station_check_item('fleet_fill', 'sc-g3', 'test');
  END;

  -- 4. Dominion list: counts only, no organisation in any row.
  r := places.station_check_list();
  IF (r->'counts'->>'open')::int < 3 THEN RAISE EXCEPTION 'list counts wrong: %', r->'counts'; END IF;
  IF r::text ILIKE '%org-a%' OR r::text ILIKE '%organization%' THEN RAISE EXCEPTION 'the list carries a company'; END IF;
  IF (SELECT x->>'nearest_id' FROM jsonb_array_elements(r->'rows') x WHERE (x->>'id')::uuid = c1) <> 'sc-buds' THEN
    RAISE EXCEPTION 'nearest station for the spot check is not SC Buds';
  END IF;

  -- 5. Verify runs the checklist: no brand, pin not checked → refused, nothing changes.
  r := places.verify_station('sc-total', null, 'looks right');
  IF (r->>'ok')::boolean THEN RAISE EXCEPTION 'verify passed without brand and pin'; END IF;
  IF NOT (r->'missing' ? 'Brand' AND r->'missing' ? 'Pin checked') THEN RAISE EXCEPTION 'missing list wrong: %', r; END IF;
  IF (SELECT status FROM places.place WHERE id = 'sc-total') <> 'pending' THEN RAISE EXCEPTION 'failed verify changed status'; END IF;
  failed := false;
  BEGIN
    PERFORM places.resolve_station_check(c5, 'verified', null, 'looks right', null);
  EXCEPTION WHEN OTHERS THEN failed := true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'resolve verified passed the checklist'; END IF;
  IF (SELECT status FROM places.station_check WHERE id = c5) <> 'open' THEN RAISE EXCEPTION 'failed resolve closed the check'; END IF;

  -- 6. A reason is required.
  failed := false;
  BEGIN
    PERFORM places.resolve_station_check(c1, 'linked', 'sc-buds', '  ', null);
  EXCEPTION WHEN OTHERS THEN failed := true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'resolve without a reason was accepted'; END IF;

  -- 7. It's this station + GPS alias: check closes, both fills queued for release in the same step.
  r := places.resolve_station_check(c1, 'linked', 'sc-buds', 'Pump photo shows the canopy', null, '{"add_alias": true}');
  IF (r->>'fills')::int <> 2 THEN RAISE EXCEPTION 'linked released % fills, expected 2', r->>'fills'; END IF;
  IF (SELECT status || '/' || resolution || '/' || resolved_place_id FROM places.station_check WHERE id = c1) <> 'closed/linked/sc-buds' THEN
    RAISE EXCEPTION 'linked check not closed right';
  END IF;
  SELECT count(*) INTO n FROM places.station_check_release r2 JOIN places.station_check_item i ON i.id = r2.item_id WHERE i.check_id = c1;
  IF n <> 2 THEN RAISE EXCEPTION 'expected 2 release rows, got %', n; END IF;
  IF NOT EXISTS (SELECT 1 FROM places.place_alias WHERE place_id = 'sc-buds' AND source = 'admin_link') THEN
    RAISE EXCEPTION 'GPS alias not added';
  END IF;
  failed := false;
  BEGIN
    PERFORM places.resolve_station_check(c1, 'not_a_station', null, 'again', null);
  EXCEPTION WHEN OTHERS THEN failed := true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'a closed check was resolved twice'; END IF;

  -- 8. Release queue: claim, fail once (retry later), then succeed; releasing twice changes nothing.
  SELECT count(*) INTO n FROM places.station_check_release_claim(10);
  IF n <> 2 THEN RAISE EXCEPTION 'claimed % rows, expected 2', n; END IF;
  SELECT count(*) INTO n FROM places.station_check_release_claim(10);
  IF n <> 0 THEN RAISE EXCEPTION 'claimed rows were handed out twice'; END IF;
  PERFORM places.station_check_release_finish(r2.id, false, 'boom')
    FROM places.station_check_release r2 JOIN places.station_check_item i ON i.id = r2.item_id WHERE i.ref_id = 'sc-tx-1';
  IF (SELECT next_attempt_at <= now() FROM places.station_check_release r2 JOIN places.station_check_item i ON i.id = r2.item_id WHERE i.ref_id = 'sc-tx-1') THEN
    RAISE EXCEPTION 'a failed release is retried at once';
  END IF;
  PERFORM places.station_check_release_finish(r2.id, true)
    FROM places.station_check_release r2 JOIN places.station_check_item i ON i.id = r2.item_id;
  PERFORM places.station_check_release_finish(r2.id, true)
    FROM places.station_check_release r2 JOIN places.station_check_item i ON i.id = r2.item_id;
  SELECT count(*) INTO n FROM places.station_check_item WHERE check_id = c1 AND released_at IS NOT NULL;
  IF n <> 2 THEN RAISE EXCEPTION 'released_at not set on both items'; END IF;

  -- 9. Eight failures: the row is dead (counted on Fuel home), never lost.
  UPDATE places.station_check_release r2 SET attempts = 8, done_at = null
    FROM places.station_check_item i WHERE i.id = r2.item_id AND i.ref_id = 'sc-tx-2';
  UPDATE places.station_check_item SET released_at = null WHERE ref_id = 'sc-tx-2';
  PERFORM places.station_check_release_finish(r2.id, false, 'still failing')
    FROM places.station_check_release r2 JOIN places.station_check_item i ON i.id = r2.item_id WHERE i.ref_id = 'sc-tx-2';
  IF NOT EXISTS (SELECT 1 FROM places.station_check_release r2 JOIN places.station_check_item i ON i.id = r2.item_id WHERE i.ref_id = 'sc-tx-2' AND r2.dead_at IS NOT NULL) THEN
    RAISE EXCEPTION 'release not marked dead after 8 tries';
  END IF;

  -- 9b. Dead releases show on the list and Dominion's "Try again" makes them due again.
  IF coalesce((places.station_check_list(null, 'most_waiting', 50, 0)->'counts'->>'stuck')::int, 0) < 1 THEN
    RAISE EXCEPTION 'dead release not counted as stuck';
  END IF;
  IF places.station_check_release_retry() < 1 THEN RAISE EXCEPTION 'retry woke nothing'; END IF;
  IF EXISTS (SELECT 1 FROM places.station_check_release r2 JOIN places.station_check_item i ON i.id = r2.item_id
             WHERE i.ref_id = 'sc-tx-2' AND (r2.dead_at IS NOT NULL OR r2.attempts <> 0 OR r2.next_attempt_at > now())) THEN
    RAISE EXCEPTION 'retried release is not due again';
  END IF;

  -- 9c. A released fill held again (its station stopped being verified) moves to an OPEN check
  --     with a fresh release, never back into the closed one.
  DECLARE
    again uuid;
  BEGIN
    again := places.open_or_join_station_check('fleet_fill', 'sc-tx-1', 'org-a', 18.30, -77.80, 10, null, 'no_station', null, false);
    IF again = c1 THEN RAISE EXCEPTION 're-held fill joined its closed check'; END IF;
    IF (SELECT status FROM places.station_check WHERE id = again) <> 'open' THEN RAISE EXCEPTION 're-held fill not in an open check'; END IF;
    IF EXISTS (SELECT 1 FROM places.station_check_item WHERE ref_id = 'sc-tx-1' AND (check_id <> again OR released_at IS NOT NULL)) THEN
      RAISE EXCEPTION 're-held item not moved or still marked released';
    END IF;
    IF EXISTS (SELECT 1 FROM places.station_check_release r2 JOIN places.station_check_item i ON i.id = r2.item_id WHERE i.ref_id = 'sc-tx-1') THEN
      RAISE EXCEPTION 'old release row kept: the next close would not queue a release';
    END IF;
    IF places.open_or_join_station_check('fleet_fill', 'sc-tx-1', 'org-a', 18.30, -77.80, 10, null, 'no_station', null, false) <> again THEN
      RAISE EXCEPTION 're-held fill not idempotent';
    END IF;
  END;

  -- 10. Withdraw: the last fill rejected by its company closes the check as withdrawn.
  PERFORM places.withdraw_station_check_item('fleet_fill', 'sc-tx-3', 'duplicate');
  IF (SELECT status || '/' || resolution FROM places.station_check WHERE id = c4) <> 'closed/withdrawn' THEN
    RAISE EXCEPTION 'check with no fills left was not withdrawn';
  END IF;

  -- 11. Fix brand + pin, then Verify this station: verified through the one gate, fills queued.
  UPDATE places.place SET brand_id = '5c000000-0000-4000-8000-000000000001', pin_state = 'confirmed' WHERE id = 'sc-total';
  r := places.resolve_station_check(c5, 'verified', null, 'Visited; canopy and pumps match', null);
  IF (SELECT status FROM places.place WHERE id = 'sc-total') <> 'verified' OR (SELECT verified_at FROM places.place WHERE id = 'sc-total') IS NULL THEN
    RAISE EXCEPTION 'verify did not set verified + verified_at';
  END IF;
  IF (r->>'fills')::int <> 2 THEN RAISE EXCEPTION 'verify released % fills, expected 2', r->>'fills'; END IF;

  -- 12. Not a fuel station on a new spot check: closes, pending place (if any) marked, fills queued.
  c1 := places.open_or_join_station_check('fleet_fill', 'sc-tx-6', 'org-a', 18.0003, -76.8202, 12, null, 'no_station');
  r := places.resolve_station_check(c1, 'not_a_station', null, 'Private yard tank', null);
  IF (r->>'fills')::int <> 1 OR (SELECT resolution FROM places.station_check WHERE id = c1) <> 'not_a_station' THEN
    RAISE EXCEPTION 'not a station did not close and release';
  END IF;

  -- 13. Add a new station here: created at the spot, verified through the checklist.
  c1 := places.open_or_join_station_check('fleet_fill', 'sc-tx-7', 'org-a', 18.0103, -76.8302, 6, null, 'no_station');
  r := places.resolve_station_check(c1, 'added', null, 'New Petcom', null,
    '{"name": "SC Petcom", "brand_id": "5c000000-0000-4000-8000-000000000001"}');
  IF NOT EXISTS (SELECT 1 FROM places.place WHERE id = r->>'place_id' AND status = 'verified' AND name = 'SC Petcom') THEN
    RAISE EXCEPTION 'added station not verified';
  END IF;

  -- 14. Grants: service role only.
  IF has_table_privilege('authenticated', 'places.station_check', 'select')
     OR has_table_privilege('anon', 'places.station_check_item', 'select')
     OR has_table_privilege('authenticated', 'places.station_check_release', 'select') THEN
    RAISE EXCEPTION 'a station check table is readable by app users';
  END IF;
  IF has_function_privilege('authenticated', 'places.resolve_station_check(uuid,text,text,text,text,jsonb)', 'execute')
     OR has_function_privilege('anon', 'places.open_or_join_station_check(text,text,text,double precision,double precision,numeric,text,text,text,boolean,text)', 'execute')
     OR has_function_privilege('authenticated', 'places.verify_station(text,text,text)', 'execute')
     OR has_function_privilege('authenticated', 'places.station_check_list(text,text,int,int)', 'execute')
     OR has_function_privilege('authenticated', 'places.station_check_release_retry()', 'execute') THEN
    RAISE EXCEPTION 'a station check function is callable by app users';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'places.station_check'::regclass) THEN
    RAISE EXCEPTION 'RLS is off on station_check';
  END IF;

  -- 15. Data rules: no open check without an item; no item in two checks.
  IF EXISTS (SELECT 1 FROM places.station_check c WHERE c.status = 'open' AND NOT EXISTS (SELECT 1 FROM places.station_check_item i WHERE i.check_id = c.id)) THEN
    RAISE EXCEPTION 'an open check has no item';
  END IF;
  IF EXISTS (SELECT source, ref_id FROM places.station_check_item GROUP BY 1, 2 HAVING count(DISTINCT check_id) > 1) THEN
    RAISE EXCEPTION 'an item is in two checks';
  END IF;
END $$;

ROLLBACK;
