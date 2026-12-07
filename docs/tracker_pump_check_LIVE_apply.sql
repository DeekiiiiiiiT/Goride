-- PASTE INTO SUPABASE SQL EDITOR (project csfllzzastacofsvcdsc). Roam Tracking: Was it at the pump?
-- Same as supabase/migrations/20261207025003_tracker_pump_check.sql, plus the logbook line at the end.

-- Roam Tracking, Phase 3 part 3: "Was it at the pump?"
-- One saved result per fuel fill: was the car itself (its tracker) at the station when the fill happened.
-- Only final results are saved (the server decides). Read and written only by the server, through the two
-- functions below (the fleet schema is not exposed to the API). Always one org.

CREATE TABLE IF NOT EXISTS fleet.fuel_fill_tracker_check (
  fuel_entry_id text PRIMARY KEY,
  organization_id text NOT NULL,
  vehicle_id text NOT NULL,
  tracker_id text NOT NULL,
  result text NOT NULL CHECK (result IN ('at_pump', 'not_at_pump', 'no_data')),
  nearest_m integer,
  nearest_at timestamptz,
  at_from timestamptz,
  at_to timestamptz,
  window_from timestamptz NOT NULL,
  window_to timestamptz NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS fuel_fill_tracker_check_org_entry
  ON fleet.fuel_fill_tracker_check (organization_id, fuel_entry_id);

ALTER TABLE fleet.fuel_fill_tracker_check ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE fleet.fuel_fill_tracker_check FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON fleet.fuel_fill_tracker_check TO service_role;

-- Saved results for some of one org's fills (at most 500 ids per call).
CREATE OR REPLACE FUNCTION public.telematics_pump_checks(p_org text, p_entry_ids text[])
RETURNS TABLE (
  fuel_entry_id text,
  vehicle_id text,
  tracker_id text,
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
  SELECT c.fuel_entry_id, c.vehicle_id, c.tracker_id, c.result, c.nearest_m, c.nearest_at,
         c.at_from, c.at_to, c.window_from, c.window_to, c.checked_at
  FROM fleet.fuel_fill_tracker_check c
  WHERE c.organization_id = p_org
    AND c.fuel_entry_id = ANY (p_entry_ids)
    AND coalesce(array_length(p_entry_ids, 1), 0) <= 500
  LIMIT 500;
$$;

REVOKE ALL ON FUNCTION public.telematics_pump_checks(text, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telematics_pump_checks(text, text[]) TO service_role;

-- Save final results for one org. Rows: [{fuel_entry_id, vehicle_id, tracker_id, result, nearest_m, nearest_at,
-- at_from, at_to, window_from, window_to}]. Only that org's own fills are saved; another org's row is never touched.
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
    fuel_entry_id, organization_id, vehicle_id, tracker_id, result, nearest_m, nearest_at,
    at_from, at_to, window_from, window_to, checked_at
  )
  SELECT r.fuel_entry_id, p_org, r.vehicle_id, r.tracker_id, r.result, r.nearest_m, r.nearest_at,
         r.at_from, r.at_to, r.window_from, r.window_to, now()
  FROM jsonb_to_recordset(p_rows) AS r (
    fuel_entry_id text, vehicle_id text, tracker_id text, result text, nearest_m integer,
    nearest_at timestamptz, at_from timestamptz, at_to timestamptz, window_from timestamptz, window_to timestamptz
  )
  JOIN fleet.fuel_entries e ON e.id = r.fuel_entry_id AND e.organization_id = p_org
  ON CONFLICT (fuel_entry_id) DO UPDATE SET
    vehicle_id = excluded.vehicle_id,
    tracker_id = excluded.tracker_id,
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

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261207025003', 'tracker_pump_check') ON CONFLICT (version) DO NOTHING;
