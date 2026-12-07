-- Roam Tracking, Fleet Admin "Trackers" screen (plan docs/roam-tracking-trackers-screen-plan.md).
-- Roam staff see every tracker on a car in every company, and put a tracker on a car, move it or take it off.
-- The fleet schema is not API-exposed: these public functions are for service_role (fleet-core) only.

-- ---------------------------------------------------------------------------
-- 1. Every move is written down (who, when, from which car to which car).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fleet.tracker_moves (
  id bigserial PRIMARY KEY,
  tracker_id text NOT NULL,
  from_vehicle_id text,
  from_org text,
  to_vehicle_id text,
  to_org text,
  by_email text,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tracker_moves_tracker_idx ON fleet.tracker_moves (tracker_id, at DESC);

COMMENT ON TABLE fleet.tracker_moves IS
  'Roam Tracking: every time Fleet Admin puts a tracker on a car, moves it or takes it off.';

ALTER TABLE fleet.tracker_moves ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE fleet.tracker_moves FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON fleet.tracker_moves TO service_role;
GRANT USAGE ON SEQUENCE fleet.tracker_moves_id_seq TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Every car with a tracker, across companies (small: only cars with a tracker).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.telematics_admin_trackers()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'fleet', 'public'
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'trackerId', v.gps_tracker_id,
    'vehicleId', v.id,
    'orgId', v.organization_id,
    'company', o.name,
    'plate', v.license_plate,
    'make', v.make,
    'model', v.model,
    'year', v.year
  ) ORDER BY v.license_plate), '[]'::jsonb)
  FROM (
    SELECT id, organization_id, license_plate, make, model, year, gps_tracker_id
    FROM fleet.vehicles
    WHERE gps_tracker_id IS NOT NULL
    LIMIT 5000
  ) v
  LEFT JOIN public.organizations o ON o.id::text = v.organization_id;
$$;

-- ---------------------------------------------------------------------------
-- 3. Companies that have cars (for the Company picker).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.telematics_admin_companies()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'fleet', 'public'
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id::text, 'name', o.name) ORDER BY o.name), '[]'::jsonb)
  FROM public.organizations o
  WHERE EXISTS (SELECT 1 FROM fleet.vehicles v WHERE v.organization_id = o.id::text);
$$;

-- ---------------------------------------------------------------------------
-- 4. One company's cars without a tracker (for the Car picker), at most 500.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.telematics_admin_free_vehicles(p_org text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'fleet', 'public'
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'vehicleId', v.id, 'plate', v.license_plate, 'make', v.make, 'model', v.model, 'year', v.year
  ) ORDER BY v.license_plate), '[]'::jsonb)
  FROM (
    SELECT id, license_plate, make, model, year
    FROM fleet.vehicles
    WHERE organization_id = p_org AND gps_tracker_id IS NULL
    ORDER BY license_plate
    LIMIT 500
  ) v;
$$;

-- ---------------------------------------------------------------------------
-- 5. Put a tracker on a car, move it, or take it off (p_vehicle null), in one step.
--    The column and the vehicle's own record (payload_json.gpsTrackerId) change together,
--    so the Fleet app shows the same tracker the server uses.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.telematics_admin_set_tracker(p_tracker text, p_vehicle text, p_by text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'fleet', 'public'
AS $$
DECLARE
  v_old_id text;
  v_old_org text;
  v_old_plate text;
  v_new_id text;
  v_new_org text;
  v_new_plate text;
  v_new_tracker text;
BEGIN
  IF p_tracker IS NULL OR p_tracker !~ '^[0-9A-Z]{6,20}$' THEN
    RAISE EXCEPTION 'TRACKER_ID_INVALID';
  END IF;

  SELECT id, organization_id, license_plate INTO v_old_id, v_old_org, v_old_plate
  FROM fleet.vehicles WHERE gps_tracker_id = p_tracker
  FOR UPDATE;

  IF p_vehicle IS NOT NULL THEN
    SELECT id, organization_id, license_plate, gps_tracker_id INTO v_new_id, v_new_org, v_new_plate, v_new_tracker
    FROM fleet.vehicles WHERE id = p_vehicle
    FOR UPDATE;
    IF v_new_id IS NULL THEN
      RAISE EXCEPTION 'VEHICLE_NOT_FOUND';
    END IF;
    IF v_old_id IS NOT NULL AND v_old_id = v_new_id THEN
      RETURN jsonb_build_object('changed', false);
    END IF;
    IF v_new_tracker IS NOT NULL THEN
      RAISE EXCEPTION 'VEHICLE_HAS_TRACKER' USING DETAIL = v_new_tracker;
    END IF;
  ELSIF v_old_id IS NULL THEN
    RETURN jsonb_build_object('changed', false);
  END IF;

  IF v_old_id IS NOT NULL THEN
    UPDATE fleet.vehicles
    SET gps_tracker_id = NULL,
        payload_json = coalesce(payload_json, '{}'::jsonb) - 'gpsTrackerId',
        updated_at = now()
    WHERE id = v_old_id;
  END IF;

  IF v_new_id IS NOT NULL THEN
    UPDATE fleet.vehicles
    SET gps_tracker_id = p_tracker,
        payload_json = jsonb_set(coalesce(payload_json, '{}'::jsonb), '{gpsTrackerId}', to_jsonb(p_tracker)),
        updated_at = now()
    WHERE id = v_new_id;
  END IF;

  INSERT INTO fleet.tracker_moves (tracker_id, from_vehicle_id, from_org, to_vehicle_id, to_org, by_email)
  VALUES (p_tracker, v_old_id, v_old_org, v_new_id, v_new_org, p_by);

  RETURN jsonb_build_object('changed', true, 'fromPlate', v_old_plate, 'toPlate', v_new_plate);
END;
$$;

REVOKE ALL ON FUNCTION public.telematics_admin_trackers() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.telematics_admin_companies() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.telematics_admin_free_vehicles(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.telematics_admin_set_tracker(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telematics_admin_trackers() TO service_role;
GRANT EXECUTE ON FUNCTION public.telematics_admin_companies() TO service_role;
GRANT EXECUTE ON FUNCTION public.telematics_admin_free_vehicles(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.telematics_admin_set_tracker(text, text, text) TO service_role;

-- Logbook line (paste only, never in the committed migration):
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261207040324', 'tracker_admin') ON CONFLICT (version) DO NOTHING;
