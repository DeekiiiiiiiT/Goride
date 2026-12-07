-- Roam Tracking review fixes (7 Dec): tracker start dates, pump checks that follow fill edits, no double km on a move.

-- ---------------------------------------------------------------------------
-- 1. When did the car get its current tracker? Set automatically on every change
--    (vehicle Profile save and Fleet Admin moves alike).
-- ---------------------------------------------------------------------------
ALTER TABLE fleet.vehicles ADD COLUMN IF NOT EXISTS gps_tracker_since timestamptz;

UPDATE fleet.vehicles v
SET gps_tracker_since = coalesce(
  (SELECT min(t.first_fix_at) FROM fleet.vehicle_telematics_day t
   WHERE t.vehicle_id = v.id AND t.tracker_id = v.gps_tracker_id),
  now()
)
WHERE v.gps_tracker_id IS NOT NULL AND v.gps_tracker_since IS NULL;

CREATE OR REPLACE FUNCTION fleet.vehicles_gps_tracker_since()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'fleet', 'public'
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.gps_tracker_since := CASE WHEN NEW.gps_tracker_id IS NULL THEN NULL ELSE now() END;
  ELSIF NEW.gps_tracker_id IS DISTINCT FROM OLD.gps_tracker_id THEN
    NEW.gps_tracker_since := CASE WHEN NEW.gps_tracker_id IS NULL THEN NULL ELSE now() END;
  ELSE
    NEW.gps_tracker_since := OLD.gps_tracker_since;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS vehicles_gps_tracker_since ON fleet.vehicles;
CREATE TRIGGER vehicles_gps_tracker_since
  BEFORE INSERT OR UPDATE OF gps_tracker_id, gps_tracker_since ON fleet.vehicles
  FOR EACH ROW EXECUTE FUNCTION fleet.vehicles_gps_tracker_since();

COMMENT ON COLUMN fleet.vehicles.gps_tracker_since IS
  'Roam Tracking: when the current tracker was put on this car (set by trigger). Older fills and days are not checked against it.';

-- Explicit-column view: the new column goes on the end.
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
  gps_tracker_id,
  gps_tracker_since
FROM fleet.vehicles;

-- ---------------------------------------------------------------------------
-- 2. A saved pump check remembers the station it was checked against, so the server can tell
--    when the fill was edited afterwards and check it again.
-- ---------------------------------------------------------------------------
ALTER TABLE fleet.fuel_fill_tracker_check ADD COLUMN IF NOT EXISTS station_id text;

DROP FUNCTION IF EXISTS public.telematics_pump_checks(text, text[]);
CREATE FUNCTION public.telematics_pump_checks(p_org text, p_entry_ids text[])
RETURNS TABLE (
  fuel_entry_id text,
  vehicle_id text,
  tracker_id text,
  station_id text,
  result text,
  nearest_m integer,
  nearest_at timestamptz,
  at_from timestamptz,
  at_to timestamptz,
  window_from timestamptz,
  window_to timestamptz,
  checked_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'fleet', 'public'
AS $$
  SELECT c.fuel_entry_id, c.vehicle_id, c.tracker_id, c.station_id, c.result, c.nearest_m, c.nearest_at,
         c.at_from, c.at_to, c.window_from, c.window_to, c.checked_at
  FROM fleet.fuel_fill_tracker_check c
  WHERE c.organization_id = p_org
    AND c.fuel_entry_id = ANY (p_entry_ids)
    AND coalesce(array_length(p_entry_ids, 1), 0) <= 500
  LIMIT 500;
$$;

REVOKE ALL ON FUNCTION public.telematics_pump_checks(text, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telematics_pump_checks(text, text[]) TO service_role;

CREATE OR REPLACE FUNCTION public.telematics_save_pump_checks(p_org text, p_rows jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'fleet', 'public'
AS $$
DECLARE
  n integer;
BEGIN
  IF jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) > 500 THEN
    RAISE EXCEPTION 'p_rows must be an array of at most 500 rows';
  END IF;
  INSERT INTO fleet.fuel_fill_tracker_check AS c (
    fuel_entry_id, organization_id, vehicle_id, tracker_id, station_id, result, nearest_m, nearest_at,
    at_from, at_to, window_from, window_to, checked_at
  )
  SELECT r.fuel_entry_id, p_org, r.vehicle_id, r.tracker_id, r.station_id, r.result, r.nearest_m, r.nearest_at,
         r.at_from, r.at_to, r.window_from, r.window_to, now()
  FROM jsonb_to_recordset(p_rows) AS r (
    fuel_entry_id text, vehicle_id text, tracker_id text, station_id text, result text, nearest_m integer,
    nearest_at timestamptz, at_from timestamptz, at_to timestamptz, window_from timestamptz, window_to timestamptz
  )
  JOIN fleet.fuel_entries e ON e.id = r.fuel_entry_id AND e.organization_id = p_org
  ON CONFLICT (fuel_entry_id) DO UPDATE SET
    vehicle_id = excluded.vehicle_id,
    tracker_id = excluded.tracker_id,
    station_id = excluded.station_id,
    result = excluded.result,
    nearest_m = excluded.nearest_m,
    nearest_at = excluded.nearest_at,
    at_from = excluded.at_from,
    at_to = excluded.at_to,
    window_from = excluded.window_from,
    window_to = excluded.window_to,
    checked_at = now()
  WHERE c.organization_id = p_org;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.telematics_save_pump_checks(text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telematics_save_pump_checks(text, jsonb) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Day totals: never write a day onto a car from before it got the tracker, and the day of a move
--    stays with the car that already has it (the tracking server resends today and yesterday).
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
      -- Days before the tracker reached this car belong to the car it was on then.
      AND (v.gps_tracker_since IS NULL OR i.day >= (v.gps_tracker_since AT TIME ZONE 'America/Jamaica')::date)
      -- The day of a move stays with the car that already has it, so it is never counted twice.
      AND NOT EXISTS (
        SELECT 1 FROM fleet.vehicle_telematics_day o
        WHERE o.tracker_id = i.tracker_id AND o.day = i.day AND o.vehicle_id <> v.id
      )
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

-- Logbook line (paste only, never in the committed migration):
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261207042152', 'tracker_review_fixes') ON CONFLICT (version) DO NOTHING;
