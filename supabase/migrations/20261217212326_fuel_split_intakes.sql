-- Driver offline P0.5 (docs/driver-offline-plan.md 5.1, 8.2): a Gas Card + Cash fill saved on the
-- phone without signal has photos but no total or litres yet. The phone sends it as a pending
-- split intake; the photo reader (fleet.fuel_photo_read_queue job "split:<id>") reads the pump
-- photo and only then creates the cash and card halves. A retry of the phone send finds this row
-- and never creates a half.
-- Server only (service_role). The driver sees the outcome in the fuel list, not this table.

CREATE TABLE fleet.fuel_split_intakes (
  -- = the phone's capture id; the fill group id uses the same value.
  id uuid PRIMARY KEY,
  organization_id text NOT NULL CHECK (length(btrim(organization_id)) > 0),
  user_id uuid NOT NULL,
  driver_id text NOT NULL CHECK (length(btrim(driver_id)) > 0),
  vehicle_id text,
  captured_at timestamptz NOT NULL,
  odometer_file_url text CHECK (odometer_file_url IS NULL OR length(odometer_file_url) <= 2048),
  pump_file_url text CHECK (pump_file_url IS NULL OR length(pump_file_url) <= 2048),
  -- The split as the phone sent it (both halves, station claim, location). The reader adds the
  -- read numbers to it and saves it with the split fill path. Kept small.
  split_body jsonb NOT NULL CHECK (jsonb_typeof(split_body) = 'object' AND pg_column_size(split_body) <= 32768),
  status text NOT NULL DEFAULT 'waiting_photo_read'
    CHECK (status IN ('waiting_photo_read', 'needs_look', 'created', 'refused')),
  read_amount numeric CHECK (read_amount IS NULL OR read_amount > 0),
  read_liters numeric CHECK (read_liters IS NULL OR read_liters > 0),
  read_error text CHECK (read_error IS NULL OR length(read_error) <= 500),
  created_transaction_id text,
  created_fuel_entry_id text,
  review_transaction_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CONSTRAINT fuel_split_intakes_user_id_key UNIQUE (user_id, id),
  CONSTRAINT fuel_split_intakes_created_ids CHECK (
    status <> 'created' OR (created_transaction_id IS NOT NULL AND created_fuel_entry_id IS NOT NULL)
  )
);

COMMENT ON TABLE fleet.fuel_split_intakes IS
  'Gas Card + Cash fills saved on a phone without the pump numbers; the photo reader creates the two halves. Server-only.';

CREATE INDEX fuel_split_intakes_org_status_idx
  ON fleet.fuel_split_intakes (organization_id, status, created_at);

ALTER TABLE fleet.fuel_split_intakes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE fleet.fuel_split_intakes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON fleet.fuel_split_intakes TO service_role;

-- Thin read view for the edge functions (fleet tables are reached through public views).
CREATE VIEW public.fleet_fuel_split_intakes
WITH (security_invoker = true) AS
SELECT
  id,
  organization_id,
  user_id,
  driver_id,
  vehicle_id,
  captured_at,
  odometer_file_url,
  pump_file_url,
  split_body,
  status,
  read_amount,
  read_liters,
  read_error,
  created_transaction_id,
  created_fuel_entry_id,
  review_transaction_id,
  created_at,
  updated_at,
  completed_at
FROM fleet.fuel_split_intakes;

REVOKE ALL ON public.fleet_fuel_split_intakes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fleet_fuel_split_intakes TO service_role;

-- Store an intake once. A re-send of the same fill returns the stored row and changes nothing.
CREATE OR REPLACE FUNCTION public.fuel_split_intake_put(
  p_id uuid,
  p_organization_id text,
  p_user_id uuid,
  p_driver_id text,
  p_vehicle_id text,
  p_captured_at timestamptz,
  p_odometer_file_url text,
  p_pump_file_url text,
  p_split_body jsonb
)
RETURNS SETOF public.fleet_fuel_split_intakes
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $$
BEGIN
  INSERT INTO fleet.fuel_split_intakes (
    id, organization_id, user_id, driver_id, vehicle_id, captured_at,
    odometer_file_url, pump_file_url, split_body
  ) VALUES (
    p_id, btrim(p_organization_id), p_user_id, btrim(p_driver_id), NULLIF(btrim(p_vehicle_id), ''),
    p_captured_at, NULLIF(btrim(p_odometer_file_url), ''), NULLIF(btrim(p_pump_file_url), ''), p_split_body
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN QUERY SELECT * FROM public.fleet_fuel_split_intakes WHERE id = p_id;
END;
$$;

-- Record what the reader did. Only a waiting (or needs-look) intake can change; a created one
-- stays as it is, so a late second run can never point it at other rows.
CREATE OR REPLACE FUNCTION public.fuel_split_intake_finish(
  p_id uuid,
  p_status text,
  p_read_amount numeric,
  p_read_liters numeric,
  p_read_error text,
  p_created_transaction_id text,
  p_created_fuel_entry_id text,
  p_review_transaction_id text
)
RETURNS SETOF public.fleet_fuel_split_intakes
LANGUAGE sql
SECURITY INVOKER
SET search_path TO ''
AS $$
  UPDATE fleet.fuel_split_intakes
  SET status = p_status,
      read_amount = COALESCE(p_read_amount, read_amount),
      read_liters = COALESCE(p_read_liters, read_liters),
      read_error = left(NULLIF(btrim(p_read_error), ''), 500),
      created_transaction_id = COALESCE(p_created_transaction_id, created_transaction_id),
      created_fuel_entry_id = COALESCE(p_created_fuel_entry_id, created_fuel_entry_id),
      review_transaction_id = COALESCE(p_review_transaction_id, review_transaction_id),
      updated_at = now(),
      completed_at = CASE WHEN p_status IN ('created', 'refused') THEN now() ELSE completed_at END
  WHERE id = p_id AND status IN ('waiting_photo_read', 'needs_look');
  SELECT * FROM public.fleet_fuel_split_intakes WHERE id = p_id;
$$;

REVOKE ALL ON FUNCTION public.fuel_split_intake_put(uuid, text, uuid, text, text, timestamptz, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fuel_split_intake_finish(uuid, text, numeric, numeric, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fuel_split_intake_put(uuid, text, uuid, text, text, timestamptz, text, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.fuel_split_intake_finish(uuid, text, numeric, numeric, text, text, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';
