-- TEST COPY ONLY (fake data). Dominion JAA list. Loaded by e2e/jaaTestcopy.ts. Never run on live.
--   tc-jaa-old   verified Total, "77a Old Harbour Rd"      → one firm match
--   tc-jaa-gil   verified Total, no address                → a softer match (same brand and street)
--   tc-jaa-kew   verified Total, "22 - 24 Kew Rd"          → two JAA stations at one address
--   tc-jaa-far   verified Rubis with a live real 87 price  → the real price must win
INSERT INTO places.place (id, place_type, name, brand_id, address, parish, lat, lng, status, pin_state, geofence_m, verified_at)
SELECT v.id, 'gas_station', v.name, (SELECT b.id FROM places.brand b WHERE b.slug = v.brand), v.address, v.parish, v.lat, v.lng, 'verified', 'confirmed', 120, now()
FROM (VALUES
  ('tc-jaa-old', 'TC JAA Total Old Harbour', 'totalenergies', '77a Old Harbour Rd, Spanish Town', 'Saint Catherine', 17.9971, -76.9601),
  ('tc-jaa-gil', 'TotalEnergies Gilmour Drive', 'totalenergies', NULL, 'Kingston', 18.0201, -76.8201),
  ('tc-jaa-kew', 'TC JAA Total Kew Road', 'totalenergies', '22 - 24 Kew Rd', 'Saint Andrew', 18.0301, -76.8101),
  ('tc-jaa-far', 'TC JAA Rubis Nowhere Lane', 'rubis', '5 Nowhere Lane', 'Portland', 18.1801, -76.4501)
) AS v(id, name, brand, address, parish, lat, lng)
ON CONFLICT (id) DO UPDATE SET name = excluded.name, brand_id = excluded.brand_id, address = excluded.address, parish = excluded.parish,
  lat = excluded.lat, lng = excluded.lng, status = excluded.status, pin_state = excluded.pin_state;

INSERT INTO places.price_current (station_id, grade, price_per_litre, observed_at, place_id, confidence, report_count, valid_until, outdated, last_report_at)
VALUES ('tc-jaa-far', 'e10_87', 207.5, now() - interval '30 minutes', 'tc-jaa-far', 'medium', 1, now() + interval '3 days', false, now() - interval '30 minutes')
ON CONFLICT (station_id, grade) DO UPDATE SET price_per_litre = excluded.price_per_litre, observed_at = excluded.observed_at,
  valid_until = excluded.valid_until, outdated = false, last_report_at = excluded.last_report_at;

-- The current Petrojam week, so a price dated today counts as this week's.
INSERT INTO fuel.refinery_price (refinery_id, product_code, effective_date, price_jmd, source, source_url)
SELECT r.id, 'gasolene_87', (now() AT TIME ZONE 'America/Jamaica')::date - 3, 189.47, 'manual', 'https://example.test/tc-jaa'
FROM fuel.refinery r
WHERE r.is_benchmark AND coalesce(places.latest_petrojam_date(), '2000-01-01') < (now() AT TIME ZONE 'America/Jamaica')::date - 6;

-- The database's own JAA sign-in goes to the pretend JAA on this computer (e2e/fakeJaaSite.mjs), never the real one.
CREATE OR REPLACE FUNCTION private.jaa_origin() RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$ SELECT 'http://host.docker.internal:5187'::text $$;
