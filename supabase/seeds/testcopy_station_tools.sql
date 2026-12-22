-- TEST COPY ONLY (fake data). Dominion Fuel S3 — Stations list, Data fixes, merge, verify.
-- Loaded by e2e/stationToolsTestcopy.ts before each scenario. Never run on live.
--   tc-s3-keep  verified Rubis, pin checked, live 87 price      ┐ 20 m apart → a possible duplicate pair
--   tc-s3-dupe  pending, no brand, pin not checked              ┘
--   tc-s3-ltd   pending, registry-style name ("… LIMITED")      → Names queue
--   tc-s3-moved verified Petcom, pin moved                      → shows "Moved"
DELETE FROM places.place_not_duplicate WHERE place_a LIKE 'tc-s3-%' OR place_b LIKE 'tc-s3-%';
DELETE FROM places.price_current WHERE place_id LIKE 'tc-s3-%';
DELETE FROM places.place_alias WHERE place_id LIKE 'tc-s3-%';
DELETE FROM places.place_facility WHERE place_id LIKE 'tc-s3-%';
UPDATE places.place SET duplicate_of = NULL WHERE duplicate_of LIKE 'tc-s3-%';
DELETE FROM places.place WHERE id LIKE 'tc-s3-%';

INSERT INTO places.place (id, place_type, name, brand_id, lat, lng, status, pin_state, geofence_m, address, verified_at)
VALUES
  ('tc-s3-keep', 'gas_station', 'TC S3 Rubis Half Way Tree', (SELECT id FROM places.brand WHERE name = 'Rubis'), 18.0106, -76.7973, 'verified', 'confirmed', 120, 'Half Way Tree Road, Kingston', now()),
  ('tc-s3-dupe', 'gas_station', 'TC S3 Halfway Tree Gas', null, 18.01075, -76.79738, 'pending', 'unchecked', 120, 'Half Way Tree Road, Kingston', null),
  ('tc-s3-ltd', 'gas_station', 'TC S3 MANDEVILLE FUELS LIMITED', null, 18.0420, -77.5070, 'pending', 'unchecked', 120, 'Main Street, Mandeville', null),
  ('tc-s3-moved', 'gas_station', 'TC S3 Petcom Ocho Rios', (SELECT id FROM places.brand WHERE name ILIKE 'Petcom%' LIMIT 1), 18.4078, -77.1030, 'verified', 'offset', 120, 'Main Street, Ocho Rios', now());

INSERT INTO places.price_current
  (station_id, grade, price_per_litre, observed_at, place_id, confidence, report_count, valid_until, outdated, last_report_at)
VALUES
  ('tc-s3-keep', 'e10_87', 207.5, now() - interval '30 minutes', 'tc-s3-keep', 'medium', 1, now() + interval '3 days', false, now() - interval '30 minutes');
