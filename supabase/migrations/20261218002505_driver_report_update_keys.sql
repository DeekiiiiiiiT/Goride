-- Driver offline P1.4 (plan 5.6): a driver's kit-report update is saved once per phone item.
-- The phone sends the same key on every try; a retry returns the first update and changes nothing.
-- One transaction: the update row and the report's note / photos / status.
-- Server-only (service_role); the app server checks the driver and the car first.

ALTER TABLE fleet.inv_driver_report_update
  ADD COLUMN IF NOT EXISTS client_key text NULL;

CREATE UNIQUE INDEX IF NOT EXISTS inv_driver_report_update_client_key_uidx
  ON fleet.inv_driver_report_update (organization_id, report_id, client_key)
  WHERE client_key IS NOT NULL;

-- The public view lists its columns, so the new column is added to it too.
CREATE OR REPLACE VIEW public.fleet_inv_driver_report_update WITH (security_invoker = true) AS
SELECT id, organization_id, report_id, by_role, kind, note, created_at, photo_paths, client_key
FROM fleet.inv_driver_report_update;

-- A new kit report saved on a phone for a car that was not the driver's at that time is kept for
-- the fleet to check (plan 4.4 / 8): the normal row, with the reason. Empty for every other report.
ALTER TABLE fleet.inv_driver_report
  ADD COLUMN IF NOT EXISTS review_reason text NULL;

CREATE OR REPLACE VIEW public.fleet_inv_driver_report WITH (security_invoker = true) AS
SELECT id, organization_id, report_no, vehicle_id, kit_line_id, asset_id, item_id, issue, note, photo_paths,
  gps_lat, gps_lng, queued_area, client_key, status, seen_at, seen_by, fixed_at, fleet_reply,
  resolution_movement_id, driver_liability, created_at, seen_by_driver_at, review_reason
FROM fleet.inv_driver_report;

CREATE OR REPLACE FUNCTION public.driver_report_update_put(
  p_organization_id text,
  p_report_id uuid,
  p_client_key text,
  p_kind text,
  p_note text,
  p_photo_paths text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_update fleet.inv_driver_report_update;
  v_report fleet.inv_driver_report;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_photos text[] := COALESCE(p_photo_paths, '{}');
BEGIN
  IF NULLIF(btrim(COALESCE(p_client_key, '')), '') IS NULL THEN
    RAISE EXCEPTION 'client key required' USING ERRCODE = '22023';
  END IF;

  -- Lock the report so two tries of the same item never both write.
  SELECT * INTO v_report FROM fleet.inv_driver_report
  WHERE organization_id = p_organization_id AND id = p_report_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'report not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_update FROM fleet.inv_driver_report_update
  WHERE organization_id = p_organization_id AND report_id = p_report_id AND client_key = p_client_key;
  IF FOUND THEN
    RETURN jsonb_build_object('replay', true, 'update', to_jsonb(v_update), 'report', to_jsonb(v_report));
  END IF;

  INSERT INTO fleet.inv_driver_report_update (organization_id, report_id, by_role, kind, note, photo_paths, client_key)
  VALUES (p_organization_id, p_report_id, 'driver', p_kind, v_note, v_photos, p_client_key)
  RETURNING * INTO v_update;

  UPDATE fleet.inv_driver_report
  SET note = COALESCE(v_note, note),
      photo_paths = CASE WHEN cardinality(v_photos) > 0 THEN v_photos ELSE photo_paths END,
      status = CASE WHEN p_kind IN ('found_it', 'got_replacement') THEN 'fixed' ELSE status END,
      fixed_at = CASE WHEN p_kind IN ('found_it', 'got_replacement') THEN now() ELSE fixed_at END
  WHERE organization_id = p_organization_id AND id = p_report_id
  RETURNING * INTO v_report;

  RETURN jsonb_build_object('replay', false, 'update', to_jsonb(v_update), 'report', to_jsonb(v_report));
END;
$$;

REVOKE ALL ON FUNCTION public.driver_report_update_put(text, uuid, text, text, text, text[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.driver_report_update_put(text, uuid, text, text, text, text[])
  TO service_role;

NOTIFY pgrst, 'reload schema';
