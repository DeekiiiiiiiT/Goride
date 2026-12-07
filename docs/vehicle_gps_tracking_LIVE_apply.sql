-- Roam Tracking, Phase 2: each vehicle can carry one GPS tracker, and the tracking
-- server sends one small row per vehicle per day (km, engine time, idle time).
-- Raw positions stay on the tracking server; only these day totals live here.

-- ---------------------------------------------------------------------------
-- 1. Tracker ID on the vehicle (IMEI for a hardware tracker, or the phone app's ID)
-- ---------------------------------------------------------------------------
ALTER TABLE fleet.vehicles
  ADD COLUMN IF NOT EXISTS gps_tracker_id text;

ALTER TABLE fleet.vehicles DROP CONSTRAINT IF EXISTS vehicles_gps_tracker_id_check;
ALTER TABLE fleet.vehicles
  ADD CONSTRAINT vehicles_gps_tracker_id_check
  CHECK (gps_tracker_id IS NULL OR gps_tracker_id ~ '^[0-9A-Za-z]{6,20}$');

-- One tracker, one vehicle, across every company.
CREATE UNIQUE INDEX IF NOT EXISTS vehicles_gps_tracker_id_key
  ON fleet.vehicles (gps_tracker_id)
  WHERE gps_tracker_id IS NOT NULL;

COMMENT ON COLUMN fleet.vehicles.gps_tracker_id IS
  'Roam Tracking: the tracker''s ID (IMEI, or the phone app''s device ID). Letters and digits only. Unique across all companies.';

-- Explicit-column view (F-14 lesson): the new column goes on the end.
CREATE OR REPLACE VIEW public.fleet_vehicles
WITH (security_invoker = true)
AS
SELECT
  id,
  organization_id,
  license_plate,
  vin,
  make,
  model,
  year,
  color,
  status,
  current_driver_id,
  toll_tag_id,
  vehicle_catalog_id,
  legacy_kv_id,
  payload_json,
  created_at,
  updated_at,
  custody_status,
  handed_over_at,
  handed_over_by,
  custody_confirmed_at,
  custody_confirmed_by,
  service_lines,
  fleet_unit_id,
  home_base,
  do_not_drive,
  do_not_drive_reason,
  do_not_drive_set_at,
  severe_duty,
  plate_aliases,
  color_standard,
  picture_id,
  severe_duty_source,
  severe_duty_why,
  severe_duty_signs,
  severe_duty_checked_at,
  severe_duty_kept_normal_until,
  severe_duty_clear_since,
  severe_duty_kept_hard_until,
  gps_tracker_id
FROM fleet.vehicles;

-- ---------------------------------------------------------------------------
-- 2. One row per vehicle per Jamaica day
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fleet.vehicle_telematics_day (
  vehicle_id text NOT NULL REFERENCES fleet.vehicles(id) ON DELETE CASCADE,
  day date NOT NULL,
  organization_id text NOT NULL,
  tracker_id text NOT NULL,
  distance_km numeric(10, 2) NOT NULL DEFAULT 0,
  start_odometer_km numeric(12, 1),
  end_odometer_km numeric(12, 1),
  engine_minutes integer NOT NULL DEFAULT 0,
  idle_minutes integer NOT NULL DEFAULT 0,
  moving_minutes integer NOT NULL DEFAULT 0,
  max_speed_kmh numeric(6, 1),
  positions integer NOT NULL DEFAULT 0,
  first_fix_at timestamptz,
  last_fix_at timestamptz,
  last_lat double precision,
  last_lng double precision,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (vehicle_id, day),
  CHECK (distance_km >= 0 AND engine_minutes >= 0 AND idle_minutes >= 0 AND moving_minutes >= 0)
);

CREATE INDEX IF NOT EXISTS vehicle_telematics_day_org_day_idx
  ON fleet.vehicle_telematics_day (organization_id, day);

COMMENT ON TABLE fleet.vehicle_telematics_day IS
  'Roam Tracking: day totals per vehicle (Jamaica date), sent by the tracking server every 15 minutes for today and yesterday. Raw positions are never stored here.';

ALTER TABLE fleet.vehicle_telematics_day ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE fleet.vehicle_telematics_day FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON fleet.vehicle_telematics_day TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Save a batch of day totals. The database matches tracker → vehicle.
--    Returns how many were saved and which tracker IDs matched no vehicle.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.telematics_save_days(p_rows jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'fleet', 'public'
AS $$
DECLARE
  v_saved int := 0;
  v_unmatched text[] := '{}';
BEGIN
  IF jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'rows must be an array';
  END IF;
  IF jsonb_array_length(p_rows) > 2000 THEN
    RAISE EXCEPTION 'too many rows (max 2000)';
  END IF;

  WITH input AS (
    SELECT
      nullif(trim(r->>'trackerId'), '') AS tracker_id,
      (r->>'day')::date AS day,
      greatest(coalesce((r->>'distanceKm')::numeric, 0), 0) AS distance_km,
      (r->>'startOdometerKm')::numeric AS start_odometer_km,
      (r->>'endOdometerKm')::numeric AS end_odometer_km,
      greatest(coalesce((r->>'engineMinutes')::int, 0), 0) AS engine_minutes,
      greatest(coalesce((r->>'idleMinutes')::int, 0), 0) AS idle_minutes,
      greatest(coalesce((r->>'movingMinutes')::int, 0), 0) AS moving_minutes,
      (r->>'maxSpeedKmh')::numeric AS max_speed_kmh,
      greatest(coalesce((r->>'positions')::int, 0), 0) AS positions,
      (r->>'firstFixAt')::timestamptz AS first_fix_at,
      (r->>'lastFixAt')::timestamptz AS last_fix_at,
      (r->>'lastLat')::double precision AS last_lat,
      (r->>'lastLng')::double precision AS last_lng
    FROM jsonb_array_elements(p_rows) r
  ),
  matched AS (
    SELECT i.*, v.id AS vehicle_id, v.organization_id
    FROM input i
    JOIN fleet.vehicles v ON v.gps_tracker_id = i.tracker_id
    WHERE i.day IS NOT NULL AND v.organization_id IS NOT NULL
  ),
  up AS (
    INSERT INTO fleet.vehicle_telematics_day AS t (
      vehicle_id, day, organization_id, tracker_id, distance_km, start_odometer_km, end_odometer_km,
      engine_minutes, idle_minutes, moving_minutes, max_speed_kmh, positions,
      first_fix_at, last_fix_at, last_lat, last_lng, updated_at
    )
    SELECT
      vehicle_id, day, organization_id, tracker_id, distance_km, start_odometer_km, end_odometer_km,
      engine_minutes, idle_minutes, moving_minutes, max_speed_kmh, positions,
      first_fix_at, last_fix_at, last_lat, last_lng, now()
    FROM matched
    ON CONFLICT (vehicle_id, day) DO UPDATE SET
      organization_id = EXCLUDED.organization_id,
      tracker_id = EXCLUDED.tracker_id,
      distance_km = EXCLUDED.distance_km,
      start_odometer_km = EXCLUDED.start_odometer_km,
      end_odometer_km = EXCLUDED.end_odometer_km,
      engine_minutes = EXCLUDED.engine_minutes,
      idle_minutes = EXCLUDED.idle_minutes,
      moving_minutes = EXCLUDED.moving_minutes,
      max_speed_kmh = EXCLUDED.max_speed_kmh,
      positions = EXCLUDED.positions,
      first_fix_at = EXCLUDED.first_fix_at,
      last_fix_at = EXCLUDED.last_fix_at,
      last_lat = EXCLUDED.last_lat,
      last_lng = EXCLUDED.last_lng,
      updated_at = now()
    -- Skip the write when nothing changed (keeps Disk IO low on the 15-minute resend).
    WHERE (t.distance_km, t.engine_minutes, t.idle_minutes, t.positions, t.last_fix_at)
      IS DISTINCT FROM (EXCLUDED.distance_km, EXCLUDED.engine_minutes, EXCLUDED.idle_minutes, EXCLUDED.positions, EXCLUDED.last_fix_at)
    RETURNING 1
  )
  SELECT count(*) INTO v_saved FROM up;

  SELECT coalesce(array_agg(DISTINCT i.tracker_id), '{}') INTO v_unmatched
  FROM (
    SELECT nullif(trim(r->>'trackerId'), '') AS tracker_id FROM jsonb_array_elements(p_rows) r
  ) i
  WHERE i.tracker_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM fleet.vehicles v WHERE v.gps_tracker_id = i.tracker_id);

  RETURN jsonb_build_object('saved', v_saved, 'unmatched', to_jsonb(v_unmatched));
END;
$$;

REVOKE ALL ON FUNCTION public.telematics_save_days(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telematics_save_days(jsonb) TO service_role;

-- Logbook line (paste only, never in the committed migration)
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261206230042', 'vehicle_gps_tracking') ON CONFLICT (version) DO NOTHING;
