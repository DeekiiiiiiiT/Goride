-- Test copy only: fuel fills that wait for a Roam station check (Dominion Fuel revamp S1).
-- Fake data, modelled on live 19 Dec: a phone cash fill 252 m from a verified station whose fence is 150 m.
--   tc-fuel-held-1  Andre Campbell  near "TC Buds Old Harbour Road" (verified, outside its fence)  → outside_fence
--   tc-fuel-held-2  Keisha Brown    at "TC Total Spanish Town" (pending, no brand, pin unchecked)   → pending_station
--   tc-fuel-held-3  Devon Williams  on a road with no station within 1 km                          → no_station
-- They are held and have an open check, like fills that were waiting before 28 Dec (new fills are never held).
-- Safe to run again: every row is upserted by its fixed id.

INSERT INTO places.place (id, place_type, name, brand_id, lat, lng, status, pin_state, geofence_m, address, verified_at)
VALUES
  ('tc-station-buds', 'gas_station', 'TC Buds Old Harbour Road', (SELECT id FROM places.brand WHERE name = 'Texaco'), 17.9474, -77.0712, 'verified', 'confirmed', 150, 'Old Harbour Road, Spanish Town', now()),
  ('tc-station-total', 'gas_station', 'TC Total Spanish Town', null, 17.9906, -76.9571, 'pending', 'unchecked', 150, 'Burke Road, Spanish Town', null)
ON CONFLICT (id) DO NOTHING;
INSERT INTO places.place_facility (place_id, facility_type, source)
VALUES ('tc-station-buds', 'fuel_pump', 'admin'), ('tc-station-total', 'fuel_pump', 'admin')
ON CONFLICT DO NOTHING;

WITH f(id, driver_id, driver_name, vehicle_id, plate, lat, lng, acc, amount, claim) AS (
  VALUES
    ('tc-fuel-held-1', 'a7e50001-0000-4000-8000-000000000003', 'Andre Campbell', 'tc_car_01', '4101TC', 17.9451917, -77.07145, 8.3, 3500, null),
    ('tc-fuel-held-2', 'a7e50001-0000-4000-8000-000000000102', 'Keisha Brown', 'tc_car_02', '4102TC', 17.9907, -76.9572, 6.0, 4200, 'tc-station-total'),
    ('tc-fuel-held-3', 'a7e50001-0000-4000-8000-000000000103', 'Devon Williams', 'tc_car_03', '4103TC', 18.0590, -77.1180, 11.0, 2800, null)
)
INSERT INTO fleet.transactions (id, organization_id, date, driver_id, vehicle_id, type, category, amount, status, legacy_kv_id, payload_json)
SELECT f.id, 'a7e50000-0000-4000-8000-000000000001', (now() AT TIME ZONE 'America/Jamaica')::date - 2, f.driver_id, f.vehicle_id,
  'Expense', 'Fuel', -f.amount, 'Pending', 'transaction:' || f.id,
  jsonb_build_object(
    'id', f.id,
    'date', ((now() AT TIME ZONE 'America/Jamaica')::date - 2)::text,
    'time', '14:32',
    'type', 'Expense',
    'category', 'Fuel',
    'amount', -f.amount,
    'status', 'Pending',
    'source', 'testcopy_seed',
    'driverId', f.driver_id,
    'driverName', f.driver_name,
    'vehicleId', f.vehicle_id,
    'vehiclePlate', f.plate,
    'organizationId', 'a7e50000-0000-4000-8000-000000000001',
    'paymentMethod', 'Cash',
    'description', 'Fuel',
    'productLine', 'fleet',
    'metadata', jsonb_strip_nulls(jsonb_build_object(
      'source', 'Driver App',
      'entrySource', 'driver-app',
      'totalCost', f.amount,
      'fuelVolume', round(f.amount / 205.0, 2),
      'pricePerLiter', 205,
      'paymentSource', 'cash',
      'locationMetadata', jsonb_build_object('lat', f.lat, 'lng', f.lng, 'accuracy', f.acc),
      'driverClaim', CASE WHEN f.claim IS NULL THEN NULL ELSE jsonb_build_object('stationId', f.claim) END,
      'autoApproveCheck', jsonb_build_object('passed', false, 'problems', jsonb_build_array('Not at a verified station'))
    ))
  )
FROM f
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE
  f record;
  v_check text;
BEGIN
  FOR f IN
    SELECT * FROM (VALUES
      ('tc-fuel-held-1', null, 'outside_fence'),
      ('tc-fuel-held-2', 'tc-station-total', 'pending_station'),
      ('tc-fuel-held-3', null, 'no_station')
    ) v(ref, place, why)
    JOIN fleet.transactions t ON t.id = v.ref
  LOOP
    v_check := places.open_or_join_station_check(
      'fleet_fill', f.ref, f.organization_id::text,
      (f.payload_json->'metadata'->'locationMetadata'->>'lat')::float8,
      (f.payload_json->'metadata'->'locationMetadata'->>'lng')::float8,
      (f.payload_json->'metadata'->'locationMetadata'->>'accuracy')::numeric,
      f.place, f.why, null
    )::text;
    UPDATE fleet.transactions SET payload_json = jsonb_set(payload_json, '{metadata}', (payload_json->'metadata') || jsonb_build_object(
      'stationGateHold', true, 'stationCheckId', v_check, 'gateReason', 'Roam is checking this station'))
    WHERE id = f.ref;
  END LOOP;
END;
$$;
