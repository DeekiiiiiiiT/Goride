-- Roam Tracking, Phase 3: the server reads a fleet's GPS day totals through this function
-- (the fleet schema is not exposed to the API). Always one org and at most 62 days.
CREATE OR REPLACE FUNCTION public.telematics_days(p_org text, p_from date, p_to date)
RETURNS TABLE (
  vehicle_id text,
  day date,
  tracker_id text,
  distance_km numeric,
  start_odometer_km numeric,
  end_odometer_km numeric,
  engine_minutes integer,
  idle_minutes integer,
  moving_minutes integer,
  max_speed_kmh numeric,
  positions integer,
  last_fix_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'fleet', 'public'
AS $$
  SELECT t.vehicle_id, t.day, t.tracker_id, t.distance_km, t.start_odometer_km, t.end_odometer_km,
         t.engine_minutes, t.idle_minutes, t.moving_minutes, t.max_speed_kmh, t.positions, t.last_fix_at
  FROM fleet.vehicle_telematics_day t
  WHERE t.organization_id = p_org
    AND t.day BETWEEN p_from AND p_to
    AND p_to - p_from <= 62
  ORDER BY t.day
  LIMIT 5000;
$$;

REVOKE ALL ON FUNCTION public.telematics_days(text, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telematics_days(text, date, date) TO service_role;

-- Logbook line (paste only, never in the committed migration)
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261206234229', 'telematics_days_read') ON CONFLICT (version) DO NOTHING;
