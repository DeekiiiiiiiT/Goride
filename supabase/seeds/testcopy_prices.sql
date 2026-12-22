-- TEST COPY ONLY (fake data). Dominion Fuel S4 — Prices (To review, Waiting on station, Published, Reporters, Settings).
-- Loaded by e2e/pricesTestcopy.ts before each scenario. Never run on live.
--   tc-s4-rubis   verified Rubis, Saint Catherine     → a "Big change" report and a live price
--   tc-s4-texaco  verified Texaco, Saint Catherine    → 12 weeks of published prices (the drawer chart)
--   tc-s4-fesco   verified, Manchester                → a medium-confidence live price, a "Below benchmark" report
--   tc-s4-old     verified, Saint Catherine           → an outdated price
--   tc-s4-pending pending Total Old Harbour           → 2 reports waiting on its station check
--   (no station)  a report outside every fence        → waiting on an "outside the fence" check near Texaco
-- Reporters: fleet:tc-s4-driver-a (many reports), fleet:tc-s4-driver-b (1 rejected), plug:tc-s4-plug-1.

-- 0. Clean the last run.
DELETE FROM places.station_check_item WHERE ref_id IN (
  SELECT id::text FROM places.fleet_price_report WHERE fuel_entry_id LIKE 'tc-s4-%'
);
DELETE FROM places.station_check WHERE place_id LIKE 'tc-s4-%' OR reason = 'tc-s4' OR (lat = 17.9612 AND lng = -76.8823);
DELETE FROM places.price_report_check WHERE report_id IN (
  SELECT id FROM places.fleet_price_report WHERE fuel_entry_id LIKE 'tc-s4-%'
  UNION ALL SELECT id FROM places.plug_price_report WHERE reporter_hash LIKE 'tc-s4-%'
);
DELETE FROM places.price_reporter_reset WHERE reporter_key LIKE '%:tc-s4-%';
DELETE FROM places.price_reporter WHERE reporter_key LIKE '%:tc-s4-%';
DELETE FROM places.fleet_price_report WHERE fuel_entry_id LIKE 'tc-s4-%';
DELETE FROM places.plug_price_report WHERE reporter_hash LIKE 'tc-s4-%';
DELETE FROM places.published_fuel_price WHERE place_id LIKE 'tc-s4-%';
DELETE FROM places.price_current WHERE place_id LIKE 'tc-s4-%';
DELETE FROM places.place WHERE id LIKE 'tc-s4-%';
DELETE FROM fuel.refinery_price WHERE source_url = 'https://example.test/tc-s4';
UPDATE places.price_engine_settings
SET bounds_low = 0.80, bounds_high = 1.50, change_pct = 0.12, mad_k = 3.5, mad_min_reports = 4,
    window_days = 7, fleet_weight = 2.0, plug_weight = 1.0
WHERE id = 1;

-- 1. Two parishes (the test copy has no parish map).
INSERT INTO geo.boundaries (pcode, admin_level, name, slug, status)
VALUES ('JM14', 1, 'Saint Catherine', 'saint-catherine', 'active'),
       ('JM12', 1, 'Manchester', 'manchester', 'active')
ON CONFLICT DO NOTHING;

-- 2. Stations.
INSERT INTO places.place (id, place_type, name, brand_id, lat, lng, status, pin_state, geofence_m, address, pcode, verified_at)
VALUES
  ('tc-s4-rubis', 'gas_station', 'TC S4 Rubis Old Harbour Road', (SELECT id FROM places.brand WHERE name = 'Rubis'), 17.9710, -76.9020, 'verified', 'confirmed', 120, 'Old Harbour Road, Spanish Town', 'JM1401', now()),
  ('tc-s4-texaco', 'gas_station', 'TC S4 Texaco Portmore Mall', (SELECT id FROM places.brand WHERE name ILIKE 'Texaco%' LIMIT 1), 17.9600, -76.8810, 'verified', 'confirmed', 120, 'Portmore Mall, Portmore', 'JM1402', now()),
  ('tc-s4-fesco', 'gas_station', 'TC S4 Fesco Mandeville', (SELECT id FROM places.brand WHERE name ILIKE 'Fesco%' LIMIT 1), 18.0420, -77.5030, 'verified', 'confirmed', 120, 'Manchester Road, Mandeville', 'JM1201', now()),
  ('tc-s4-old', 'gas_station', 'TC S4 Blaize Old Harbour', null, 17.9420, -77.1080, 'verified', 'confirmed', 120, 'Main Road, Old Harbour', 'JM1403', now()),
  ('tc-s4-pending', 'gas_station', 'TC S4 Total Old Harbour', (SELECT id FROM places.brand WHERE name ILIKE 'Total%' LIMIT 1), 17.9450, -77.1100, 'pending', 'unchecked', 120, 'Old Harbour Bay Road', 'JM1403', null);

-- 3. Thirteen weeks of refinery prices (the benchmark). Newest: Gasolene 87 J$189.47.
INSERT INTO fuel.refinery_price (refinery_id, product_code, effective_date, price_jmd, source, source_url)
SELECT r.id, x.code, (date_trunc('week', now())::date - (w * 7)), x.base - w * x.step, 'manual', 'https://example.test/tc-s4'
FROM fuel.refinery r
CROSS JOIN generate_series(0, 12) w
CROSS JOIN (VALUES ('gasolene_87', 189.47, 0.9), ('gasolene_90', 196.20, 0.9), ('auto_diesel', 203.10, 0.8), ('ulsd', 208.40, 0.8)) AS x(code, base, step)
WHERE r.is_benchmark
  AND NOT EXISTS (
    SELECT 1 FROM fuel.refinery_price p
    WHERE p.refinery_id = r.id AND p.product_code = x.code
      AND p.effective_date = (date_trunc('week', now())::date - (w * 7)) AND p.superseded_at IS NULL
  );

-- 5. Price reports (the engine checks each one; step 6 then sets the case each scenario needs).
INSERT INTO places.fleet_price_report
  (fuel_entry_id, organization_id, driver_id, place_id, grade, grade_source, litres, amount, pump_photo_path, reported_at)
VALUES
  ('tc-s4-big',      'tc-s4-org', 'tc-s4-driver-a', 'tc-s4-rubis',   'e10_87',  'vehicle', 10, 2199.00, null, now() - interval '4 days'),
  ('tc-s4-unusual',  'tc-s4-org', 'tc-s4-driver-a', 'tc-s4-texaco',  'e10_90',  'vehicle', 10, 2140.00, null, now() - interval '3 days'),
  ('tc-s4-below',    'tc-s4-org', 'tc-s4-driver-b', 'tc-s4-fesco',   'diesel',  'vehicle', 10, 1980.00, null, now() - interval '2 days'),
  ('tc-s4-unknown',  'tc-s4-org', 'tc-s4-driver-a', 'tc-s4-old',     'unknown', 'unknown', 10, 2070.00, null, now() - interval '1 day'),
  ('tc-s4-dupe',     'tc-s4-org', 'tc-s4-driver-a', 'tc-s4-texaco',  'e10_87',  'vehicle', 10, 2082.00, null, now() - interval '20 hours'),
  ('tc-s4-wait-87',  'tc-s4-org', 'tc-s4-driver-a', 'tc-s4-pending', 'e10_87',  'vehicle', 10, 2089.00, null, now() - interval '3 days'),
  ('tc-s4-wait-d',   'tc-s4-org', 'tc-s4-driver-a', 'tc-s4-pending', 'diesel',  'vehicle', 10, 2220.00, null, now() - interval '2 days'),
  ('tc-s4-wait-far', 'tc-s4-org', 'tc-s4-driver-a', null,            'e10_87',  'vehicle', 10, 2082.00, null, now() - interval '1 day'),
  ('tc-s4-ok-1',     'tc-s4-org', 'tc-s4-driver-a', 'tc-s4-texaco',  'e10_87',  'vehicle', 10, 2082.00, null, now() - interval '30 hours'),
  ('tc-s4-ok-2',     'tc-s4-org', 'tc-s4-driver-a', 'tc-s4-texaco',  'e10_87',  'vehicle', 10, 2080.00, null, now() - interval '54 hours');

INSERT INTO places.plug_price_report
  (fuel_log_id, reporter_hash, place_id, grade, grade_source, litres, amount, station_match, reported_at)
VALUES ('00000000-0000-4000-8000-0000000000c4', 'tc-s4-plug-1', 'tc-s4-texaco', 'e10_87', 'vehicle_locked', 10, 2084.00, 'auto', now() - interval '3 days');

-- 6. The case each report is in.
UPDATE places.price_report_check k
SET status = x.status, reasons = x.reasons, reviewed_at = null, reviewed_by = null, review_note = null,
    checked_at = now() - x.age
FROM places.fleet_price_report f
JOIN (VALUES
  ('tc-s4-big',      'review',        ARRAY['BIG_CHANGE'],          interval '4 days'),
  ('tc-s4-unusual',  'review',        ARRAY['UNUSUAL_FOR_STATION'], interval '3 days'),
  ('tc-s4-below',    'review',        ARRAY['OUT_OF_BOUNDS'],       interval '2 days'),
  ('tc-s4-unknown',  'review',        ARRAY['GRADE_UNKNOWN'],       interval '1 day'),
  ('tc-s4-dupe',     'review',        ARRAY['DUPLICATE'],           interval '20 hours'),
  ('tc-s4-wait-87',  'waiting_place', ARRAY['PLACE_NOT_VERIFIED'],  interval '3 days'),
  ('tc-s4-wait-d',   'waiting_place', ARRAY['PLACE_NOT_VERIFIED'],  interval '2 days'),
  ('tc-s4-wait-far', 'waiting_place', ARRAY['PLACE_NOT_VERIFIED'],  interval '1 day'),
  ('tc-s4-ok-1',     'accepted',      ARRAY[]::text[],              interval '30 hours'),
  ('tc-s4-ok-2',     'accepted',      ARRAY[]::text[],              interval '54 hours')
) AS x(entry, status, reasons, age) ON x.entry = f.fuel_entry_id
WHERE k.source = 'fleet' AND k.report_id = f.id;

UPDATE places.price_report_check k
SET status = 'review', reasons = ARRAY['BIG_CHANGE'], checked_at = now() - interval '3 days 2 hours'
FROM places.plug_price_report g
WHERE k.source = 'plug' AND k.report_id = g.id AND g.reporter_hash = 'tc-s4-plug-1';

UPDATE places.price_reporter SET trust_weight = 0.55, reports = 1, accepted = 0, owner_rejected = 1
WHERE reporter_key = 'fleet:tc-s4-driver-b';

-- 7. Station checks holding the waiting reports.
INSERT INTO places.station_check (why, place_id, lat, lng, status, reason)
VALUES ('pending_station', 'tc-s4-pending', 17.9450, -77.1100, 'open', null);
WITH c AS (
  INSERT INTO places.station_check (why, place_id, lat, lng, status, reason)
  VALUES ('outside_fence', null, 17.9612, -76.8823, 'open', null)
  RETURNING id
)
INSERT INTO places.station_check_item (check_id, source, ref_id, lat, lng)
SELECT c.id, 'price_report', f.id::text, 17.9612, -76.8823
FROM c, places.fleet_price_report f WHERE f.fuel_entry_id = 'tc-s4-wait-far';

-- 8. Published prices last: the engine republishes when reports arrive, so put the fake ones back.
DELETE FROM places.price_current WHERE place_id LIKE 'tc-s4-%';
DELETE FROM places.published_fuel_price WHERE place_id LIKE 'tc-s4-%';
INSERT INTO places.published_fuel_price
  (place_id, grade, price_per_litre, report_count, fleet_count, plug_count, confidence, petrojam_week,
   window_start, window_end, published_at, valid_until)
SELECT 'tc-s4-texaco', 'e10_87', 208.20 - w * 0.65, 7, 6, 1, 'high', (date_trunc('week', now()) - make_interval(weeks => w))::date,
       date_trunc('week', now()) - make_interval(weeks => w) - interval '7 days',
       date_trunc('week', now()) - make_interval(weeks => w),
       date_trunc('week', now()) - make_interval(weeks => w) + interval '1 day',
       date_trunc('week', now()) - make_interval(weeks => w) + interval '8 days'
FROM generate_series(0, 11) w;

INSERT INTO places.price_current
  (station_id, grade, price_per_litre, observed_at, place_id, confidence, report_count, fleet_count, plug_count, valid_until, outdated, last_report_at)
VALUES
  ('tc-s4-texaco', 'e10_87', 208.20, now() - interval '1 day', 'tc-s4-texaco', 'high', 7, 6, 1, now() + interval '4 days', false, now() - interval '1 day'),
  ('tc-s4-rubis', 'e10_87', 207.50, now() - interval '2 days', 'tc-s4-rubis', 'high', 6, 6, 0, now() + interval '4 days', false, now() - interval '2 days'),
  ('tc-s4-fesco', 'diesel', 209.10, now() - interval '2 days', 'tc-s4-fesco', 'medium', 2, 2, 0, now() + interval '4 days', false, now() - interval '2 days'),
  ('tc-s4-old', 'e10_87', 205.80, now() - interval '12 days', 'tc-s4-old', 'low', 1, 1, 0, now() - interval '10 days', true, now() - interval '12 days');

