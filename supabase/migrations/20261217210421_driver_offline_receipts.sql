-- Driver offline P0.4 (docs/driver-offline-plan.md 4.5 / 8.1): the server's "this phone item already
-- arrived" receipt. One row per (driver, phone item key). A re-send with the same key gets the first
-- result back and nothing is written twice; the same key with different content is refused (KEY_REUSED).
-- Holds only the ids/state a retry needs, never the note, photo, address or amount.
-- Same pattern as fleet.driver_phone_outbox: fleet table, thin public view, service_role only.

CREATE TABLE fleet.driver_offline_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  organization_id text,
  client_item_id uuid NOT NULL,
  operation text NOT NULL CHECK (operation IN (
    'fuel_cash', 'fuel_gas_card', 'fuel_split', 'cash_toll', 'trip', 'check_in', 'kit_check',
    'report_new', 'report_update', 'service_paper', 'service_paper_page', 'maintenance_request'
  )),
  request_hash text NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  status text NOT NULL CHECK (status IN ('done', 'accepted_review')),
  review_reason text CHECK (review_reason IS NULL OR review_reason IN (
    'CLOSED_WEEK', 'VEHICLE_NOT_YOURS_AT_CAPTURE', 'REPORT_CLOSED', 'MODULE_DISABLED',
    'AMOUNT_NOT_READ'
  )),
  result jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(result) = 'object' AND pg_column_size(result) <= 4096),
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT driver_offline_receipts_user_item_key UNIQUE (user_id, client_item_id),
  CONSTRAINT driver_offline_receipts_review_reason CHECK (
    (status = 'accepted_review') = (review_reason IS NOT NULL)
  )
);

COMMENT ON TABLE fleet.driver_offline_receipts IS
  'Driver phone items already received (stop-sending-twice key). Server-only; kept 90 days. Plan 4.5.';
COMMENT ON COLUMN fleet.driver_offline_receipts.client_item_id IS 'The phone item''s one key (Idempotency-Key header).';
COMMENT ON COLUMN fleet.driver_offline_receipts.request_hash IS 'SHA-256 of the stable request fields; a different hash on the same key = KEY_REUSED.';
COMMENT ON COLUMN fleet.driver_offline_receipts.result IS 'Only the server ids/state the retry needs.';

CREATE INDEX driver_offline_receipts_org_created_idx
  ON fleet.driver_offline_receipts (organization_id, created_at);
CREATE INDEX driver_offline_receipts_created_idx
  ON fleet.driver_offline_receipts (created_at);

ALTER TABLE fleet.driver_offline_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE fleet.driver_offline_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON fleet.driver_offline_receipts TO service_role;

-- Explicit columns (a new column must be added here too).
CREATE OR REPLACE VIEW public.fleet_driver_offline_receipts AS
  SELECT
    id,
    user_id,
    organization_id,
    client_item_id,
    operation,
    request_hash,
    status,
    review_reason,
    result,
    created_at,
    finished_at
  FROM fleet.driver_offline_receipts;
ALTER VIEW public.fleet_driver_offline_receipts SET (security_invoker = true);
REVOKE ALL ON public.fleet_driver_offline_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fleet_driver_offline_receipts TO service_role;

-- Store a receipt once. A second store for the same key (a race between two tries) changes
-- nothing and returns the first row, so the caller can compare hashes.
CREATE OR REPLACE FUNCTION public.driver_offline_receipt_put(
  p_user_id uuid,
  p_organization_id text,
  p_client_item_id uuid,
  p_operation text,
  p_request_hash text,
  p_status text,
  p_review_reason text,
  p_result jsonb
)
RETURNS public.fleet_driver_offline_receipts
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $$
DECLARE
  v_row public.fleet_driver_offline_receipts;
BEGIN
  INSERT INTO fleet.driver_offline_receipts (
    user_id, organization_id, client_item_id, operation, request_hash, status, review_reason, result
  ) VALUES (
    p_user_id, NULLIF(btrim(p_organization_id), ''), p_client_item_id, p_operation, p_request_hash,
    p_status, p_review_reason, COALESCE(p_result, '{}'::jsonb)
  )
  ON CONFLICT (user_id, client_item_id) DO NOTHING;

  SELECT * INTO v_row
  FROM public.fleet_driver_offline_receipts
  WHERE user_id = p_user_id AND client_item_id = p_client_item_id;
  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.driver_offline_receipt_put(uuid, text, uuid, text, text, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.driver_offline_receipt_put(uuid, text, uuid, text, text, text, text, jsonb)
  TO service_role;

-- Receipts are kept 90 days; the real record (fill, toll, trip…) stays the permanent truth.
CREATE OR REPLACE FUNCTION private.driver_offline_receipts_purge()
RETURNS integer
LANGUAGE sql
SECURITY INVOKER
SET search_path TO ''
AS $$
  WITH gone AS (
    DELETE FROM fleet.driver_offline_receipts
    WHERE created_at < now() - interval '90 days'
    RETURNING 1
  )
  SELECT count(*)::integer FROM gone;
$$;

ALTER FUNCTION private.driver_offline_receipts_purge() OWNER TO postgres;
REVOKE ALL ON FUNCTION private.driver_offline_receipts_purge() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.driver_offline_receipts_purge() TO postgres;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    RAISE NOTICE 'pg_cron missing; driver-offline-receipts-purge not scheduled';
    RETURN;
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'driver-offline-receipts-purge';
  PERFORM cron.schedule('driver-offline-receipts-purge', '17 3 * * *', $cron$SELECT private.driver_offline_receipts_purge()$cron$);
END;
$$;

NOTIFY pgrst, 'reload schema';
