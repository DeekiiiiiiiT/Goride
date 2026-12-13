-- Scan service papers, Step 7 extras (docs/service-papers-scan-plan.md):
--  * split_logged: one paper naming two cars becomes one service per car; car id -> work order id as each is logged.
--  * pages_deleted_at: a rejected paper's photos are deleted 14 days after the rejection (a logged one is kept).
--  * a daily cron calls fleet-ops/service-papers/cleanup/run only when something is due.

ALTER TABLE fleet.service_papers
  ADD COLUMN IF NOT EXISTS split_logged jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS pages_deleted_at timestamptz;

CREATE INDEX IF NOT EXISTS service_papers_rejected_cleanup_idx
  ON fleet.service_papers (rejected_at)
  WHERE status = 'rejected' AND pages_deleted_at IS NULL;

CREATE OR REPLACE VIEW public.fleet_service_papers WITH (security_invoker = 'true') AS
SELECT id, organization_id, vehicle_id, sent_by_driver_id, sent_by_user_id, source, capture_id, fingerprint,
  status, read_status, paper_kind, read_json, read_at, read_error, flagged, duplicate_of, joined_into,
  service_date, shop_name, invoice_number, currency, subtotal, tax, discount, credits, total, odo, note,
  driver_answer, driver_paid_amount, driver_paid_method, fleet_answer, payback_amount, payback_state,
  payback_movement_id, expense_match_answer, expense_match_transaction_id, logged_work_order_id, logged_at,
  logged_by, checking_at, needs_page_reason, rejected_reason, rejected_by, rejected_at, created_at, updated_at,
  split_logged, pages_deleted_at
FROM fleet.service_papers;

CREATE OR REPLACE FUNCTION private.invoke_service_paper_cleanup()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'private', 'public', 'net'
AS $$
DECLARE
  secret text;
  req_id bigint;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM fleet.service_papers
    WHERE status = 'rejected' AND pages_deleted_at IS NULL AND rejected_at <= now() - interval '14 days'
  ) THEN
    RETURN NULL;
  END IF;
  SELECT value INTO secret FROM private.fleet_ops_secrets WHERE name = 'fleet_cron_secret';
  IF secret IS NULL OR length(secret) < 8 THEN
    RAISE EXCEPTION 'fleet_cron_secret missing';
  END IF;
  SELECT net.http_post(
    url := private.maintenance_manual_functions_url('fleet-ops/service-papers/cleanup/run'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Fleet-Cron-Secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  ) INTO req_id;
  RETURN req_id;
END;
$$;

ALTER FUNCTION private.invoke_service_paper_cleanup() OWNER TO postgres;
REVOKE ALL ON FUNCTION private.invoke_service_paper_cleanup() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.invoke_service_paper_cleanup() TO postgres;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    RAISE NOTICE 'pg_cron missing; service-paper-cleanup not scheduled';
    RETURN;
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'service-paper-cleanup';
  PERFORM cron.schedule('service-paper-cleanup', '17 5 * * *', $cron$SELECT private.invoke_service_paper_cleanup()$cron$);
END;
$$;

NOTIFY pgrst, 'reload schema';
