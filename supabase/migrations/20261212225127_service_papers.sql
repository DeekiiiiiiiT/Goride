-- Scan service papers (docs/service-papers-scan-plan.md, Step 2).
-- A driver (or Fleet) photographs the papers a shop handed over. They wait here, are read by the
-- server reader, then Fleet checks them once and they become an ordinary service.
--
-- Rules carried from the plan:
--   * capture_id is the only hard unique key: the same phone capture is always the same paper.
--   * fingerprint (shop|date|total|invoice no) has a plain index only. A match is a flag, never a merge.
--   * No money moves here. Money posts only when Fleet saves the service (existing path), and the
--     driver pay-back is a ledger.settlement_movements row keyed 'maintenance-payback:<paper id>'.
--   * The driver never reads these tables. The driver app reads GET /service-papers/mine (server, own ids only).

CREATE TABLE fleet.service_papers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id text NOT NULL CHECK (length(btrim(organization_id)) > 0),
  vehicle_id text,
  sent_by_driver_id text,
  sent_by_user_id uuid,
  source text NOT NULL DEFAULT 'driver' CHECK (source IN ('driver', 'fleet')),
  capture_id uuid NOT NULL UNIQUE,
  fingerprint text,
  status text NOT NULL DEFAULT 'sent'
    CHECK (status IN ('sent', 'to_check', 'checking', 'logged', 'rejected', 'needs_page', 'joined')),
  read_status text NOT NULL DEFAULT 'waiting' CHECK (read_status IN ('waiting', 'read', 'needs_look')),
  paper_kind text CHECK (paper_kind IS NULL OR paper_kind IN ('invoice', 'receipt', 'quote', 'inspection', 'mixed', 'not_a_service')),
  read_json jsonb,
  read_at timestamptz,
  read_error text CHECK (read_error IS NULL OR length(read_error) <= 500),
  flagged text[] NOT NULL DEFAULT '{}',
  duplicate_of uuid REFERENCES fleet.service_papers (id) ON DELETE SET NULL,
  joined_into uuid REFERENCES fleet.service_papers (id) ON DELETE SET NULL,
  service_date date,
  shop_name text CHECK (shop_name IS NULL OR length(shop_name) <= 120),
  invoice_number text CHECK (invoice_number IS NULL OR length(invoice_number) <= 60),
  currency text,
  subtotal numeric(14, 2),
  tax numeric(14, 2),
  discount numeric(14, 2),
  credits jsonb NOT NULL DEFAULT '[]',
  total numeric(14, 2),
  odo integer CHECK (odo IS NULL OR odo > 0),
  note text CHECK (note IS NULL OR length(note) <= 300),
  -- What the driver said: fleet = the fleet paid the shop, all / part = the driver paid, unsure = I'm not sure.
  driver_answer text NOT NULL DEFAULT 'fleet' CHECK (driver_answer IN ('fleet', 'all', 'part', 'unsure')),
  driver_paid_amount numeric(14, 2) CHECK (driver_paid_amount IS NULL OR driver_paid_amount >= 0),
  driver_paid_method text CHECK (driver_paid_method IS NULL OR driver_paid_method IN ('cash', 'card', 'transfer')),
  -- What Fleet saved (may differ from what the driver said).
  fleet_answer text CHECK (fleet_answer IS NULL OR fleet_answer IN ('fleet', 'all', 'part')),
  payback_amount numeric(14, 2) CHECK (payback_amount IS NULL OR payback_amount >= 0),
  payback_state text NOT NULL DEFAULT 'none' CHECK (payback_state IN ('none', 'owed', 'paid', 'manual_task')),
  payback_movement_id uuid,
  expense_match_answer text CHECK (expense_match_answer IS NULL OR expense_match_answer IN ('same', 'different')),
  expense_match_transaction_id text,
  logged_work_order_id uuid,
  logged_at timestamptz,
  logged_by uuid,
  checking_at timestamptz,
  needs_page_reason text CHECK (needs_page_reason IS NULL OR length(needs_page_reason) <= 300),
  rejected_reason text CHECK (rejected_reason IS NULL OR length(rejected_reason) <= 300),
  rejected_by uuid,
  rejected_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (driver_answer IN ('fleet', 'unsure') OR driver_paid_amount IS NOT NULL)
);

COMMENT ON TABLE fleet.service_papers IS
  'Scan service papers: one row per bundle of pages a driver or Fleet sent. Read by the server, checked once by Fleet.';

CREATE INDEX service_papers_org_created_idx ON fleet.service_papers (organization_id, created_at DESC);
CREATE INDEX service_papers_org_open_idx ON fleet.service_papers (organization_id, created_at DESC)
  WHERE status IN ('sent', 'to_check', 'checking', 'needs_page');
CREATE INDEX service_papers_fingerprint_idx ON fleet.service_papers (organization_id, fingerprint)
  WHERE fingerprint IS NOT NULL;
CREATE INDEX service_papers_driver_idx ON fleet.service_papers (organization_id, sent_by_driver_id, created_at DESC);
CREATE INDEX service_papers_work_order_idx ON fleet.service_papers (logged_work_order_id)
  WHERE logged_work_order_id IS NOT NULL;

CREATE TABLE fleet.service_paper_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  paper_id uuid NOT NULL REFERENCES fleet.service_papers (id) ON DELETE CASCADE,
  page_no int NOT NULL CHECK (page_no >= 1 AND page_no <= 40),
  kind text NOT NULL DEFAULT 'page' CHECK (kind IN ('page', 'mileage')),
  file_url text NOT NULL CHECK (length(file_url) BETWEEN 8 AND 2000),
  mime text,
  bytes int CHECK (bytes IS NULL OR bytes >= 0),
  added_after_send boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (paper_id, page_no)
);

CREATE TABLE fleet.service_paper_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  paper_id uuid NOT NULL REFERENCES fleet.service_papers (id) ON DELETE CASCADE,
  line_no int NOT NULL CHECK (line_no >= 1),
  kind text NOT NULL CHECK (kind IN ('job', 'part', 'labour', 'fee', 'credit', 'finding')),
  raw_text text NOT NULL CHECK (length(raw_text) <= 200),
  description text CHECK (description IS NULL OR length(description) <= 120),
  part_number text,
  size_text text,
  qty numeric(10, 2),
  unit_price numeric(14, 2),
  amount numeric(14, 2),
  plate text,
  matched_category_id uuid,
  assigned_vehicle_id text,
  human_edited boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (paper_id, line_no)
);

CREATE TABLE fleet.service_paper_read_queue (
  paper_id uuid PRIMARY KEY REFERENCES fleet.service_papers (id) ON DELETE CASCADE,
  organization_id text,
  queued_at timestamptz NOT NULL DEFAULT now(),
  attempts int NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text CHECK (last_error IS NULL OR length(last_error) <= 500),
  done_at timestamptz,
  outcome text CHECK (outcome IS NULL OR outcome IN ('read', 'needs_look', 'gone'))
);

CREATE INDEX service_paper_read_queue_due_idx ON fleet.service_paper_read_queue (next_attempt_at)
  WHERE done_at IS NULL;

-- Row security: Fleet (and the org owner) may read their own company's papers. Nobody writes
-- directly; the server writes with the service role. No driver policy: drivers go through the server.
ALTER TABLE fleet.service_papers ENABLE ROW LEVEL SECURITY;
ALTER TABLE fleet.service_paper_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE fleet.service_paper_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE fleet.service_paper_read_queue ENABLE ROW LEVEL SECURITY;

CREATE POLICY service_papers_read_org ON fleet.service_papers
  FOR SELECT TO authenticated USING (fleet.can_read_org(organization_id));
CREATE POLICY service_paper_pages_read_org ON fleet.service_paper_pages
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM fleet.service_papers p WHERE p.id = paper_id AND fleet.can_read_org(p.organization_id))
  );
CREATE POLICY service_paper_lines_read_org ON fleet.service_paper_lines
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM fleet.service_papers p WHERE p.id = paper_id AND fleet.can_read_org(p.organization_id))
  );

REVOKE ALL ON TABLE fleet.service_papers, fleet.service_paper_pages, fleet.service_paper_lines,
  fleet.service_paper_read_queue FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE fleet.service_papers, fleet.service_paper_pages, fleet.service_paper_lines TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE fleet.service_papers, fleet.service_paper_pages,
  fleet.service_paper_lines, fleet.service_paper_read_queue TO service_role;

-- House pattern: public.fleet_* views, explicit columns, security_invoker (the base table's rules apply).
CREATE VIEW public.fleet_service_papers WITH (security_invoker = 'true') AS
SELECT id, organization_id, vehicle_id, sent_by_driver_id, sent_by_user_id, source, capture_id, fingerprint,
  status, read_status, paper_kind, read_json, read_at, read_error, flagged, duplicate_of, joined_into,
  service_date, shop_name, invoice_number, currency, subtotal, tax, discount, credits, total, odo, note,
  driver_answer, driver_paid_amount, driver_paid_method, fleet_answer, payback_amount, payback_state,
  payback_movement_id, expense_match_answer, expense_match_transaction_id, logged_work_order_id, logged_at,
  logged_by, checking_at, needs_page_reason, rejected_reason, rejected_by, rejected_at, created_at, updated_at
FROM fleet.service_papers;

CREATE VIEW public.fleet_service_paper_pages WITH (security_invoker = 'true') AS
SELECT id, paper_id, page_no, kind, file_url, mime, bytes, added_after_send, created_at
FROM fleet.service_paper_pages;

CREATE VIEW public.fleet_service_paper_lines WITH (security_invoker = 'true') AS
SELECT id, paper_id, line_no, kind, raw_text, description, part_number, size_text, qty, unit_price, amount,
  plate, matched_category_id, assigned_vehicle_id, human_edited, created_at
FROM fleet.service_paper_lines;

REVOKE ALL ON TABLE public.fleet_service_papers, public.fleet_service_paper_pages,
  public.fleet_service_paper_lines FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.fleet_service_papers, public.fleet_service_paper_pages,
  public.fleet_service_paper_lines TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.fleet_service_papers, public.fleet_service_paper_pages,
  public.fleet_service_paper_lines TO service_role;

CREATE OR REPLACE FUNCTION fleet.service_papers_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER service_papers_touch BEFORE UPDATE ON fleet.service_papers
  FOR EACH ROW EXECUTE FUNCTION fleet.service_papers_touch();

-- The reader queue (same shape as fleet.fuel_photo_read_queue).
CREATE OR REPLACE FUNCTION public.service_paper_read_enqueue(p_paper_id uuid, p_organization_id text)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path TO ''
AS $$
  INSERT INTO fleet.service_paper_read_queue AS q (paper_id, organization_id)
  VALUES (p_paper_id, NULLIF(btrim(p_organization_id), ''))
  ON CONFLICT (paper_id) DO UPDATE SET
    organization_id = COALESCE(EXCLUDED.organization_id, q.organization_id),
    queued_at = now(),
    attempts = 0,
    next_attempt_at = now(),
    last_error = NULL,
    done_at = NULL,
    outcome = NULL;
$$;

CREATE OR REPLACE FUNCTION public.service_paper_read_claim(p_limit int)
RETURNS TABLE (paper_id uuid, organization_id text, attempts int)
LANGUAGE sql
SECURITY INVOKER
SET search_path TO ''
AS $$
  WITH due AS (
    SELECT q.paper_id
    FROM fleet.service_paper_read_queue q
    WHERE q.done_at IS NULL AND q.next_attempt_at <= now()
    ORDER BY q.next_attempt_at
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 4), 10))
    FOR UPDATE SKIP LOCKED
  )
  UPDATE fleet.service_paper_read_queue q
  SET attempts = q.attempts + 1,
      next_attempt_at = now() + interval '15 minutes'
  FROM due
  WHERE q.paper_id = due.paper_id
  RETURNING q.paper_id, q.organization_id, q.attempts;
$$;

CREATE OR REPLACE FUNCTION public.service_paper_read_finish(
  p_paper_id uuid,
  p_outcome text,
  p_last_error text,
  p_retry_at timestamptz
)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path TO ''
AS $$
  UPDATE fleet.service_paper_read_queue
  SET done_at = CASE WHEN p_outcome IS NULL THEN NULL ELSE now() END,
      outcome = p_outcome,
      last_error = left(NULLIF(btrim(p_last_error), ''), 500),
      next_attempt_at = COALESCE(p_retry_at, next_attempt_at)
  WHERE paper_id = p_paper_id;
$$;

REVOKE ALL ON FUNCTION public.service_paper_read_enqueue(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_paper_read_claim(int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_paper_read_finish(uuid, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_paper_read_enqueue(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_paper_read_claim(int) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_paper_read_finish(uuid, text, text, timestamptz) TO service_role;

-- Every 5 minutes: fleet-ops reads the papers that are due. Returns at once when nothing is due.
CREATE OR REPLACE FUNCTION private.invoke_service_paper_read()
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
    SELECT 1 FROM fleet.service_paper_read_queue
    WHERE done_at IS NULL AND next_attempt_at <= now()
  ) THEN
    RETURN NULL;
  END IF;
  SELECT value INTO secret FROM private.fleet_ops_secrets WHERE name = 'fleet_cron_secret';
  IF secret IS NULL OR length(secret) < 8 THEN
    RAISE EXCEPTION 'fleet_cron_secret missing';
  END IF;
  SELECT net.http_post(
    url := private.maintenance_manual_functions_url('fleet-ops/service-papers/read/run'),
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

ALTER FUNCTION private.invoke_service_paper_read() OWNER TO postgres;
REVOKE ALL ON FUNCTION private.invoke_service_paper_read() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.invoke_service_paper_read() TO postgres;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    RAISE NOTICE 'pg_cron missing; service-paper-read not scheduled';
    RETURN;
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'service-paper-read';
  PERFORM cron.schedule('service-paper-read', '*/5 * * * *', $cron$SELECT private.invoke_service_paper_read()$cron$);
END;
$$;

NOTIFY pgrst, 'reload schema';
