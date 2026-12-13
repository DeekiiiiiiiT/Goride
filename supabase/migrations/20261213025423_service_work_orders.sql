-- Service work orders (docs/service-work-orders-plan.md).
-- The fleet sends a work order to the car's driver; the driver scans the shop's prices; the fleet approves
-- line by line and picks how the shop is paid; the driver scans the final bill; the fleet checks it and logs
-- the service through the existing Check one paper → Log service path.
--
-- Its own tables, not public.maintenance_work_orders: that table is the logged service (history, due list,
-- ledger, guards). A work order only points at the service it became (logged_work_order_id).
-- No money moves here. Paying a driver back uses the existing settlement / Bank & Cards paths.

CREATE TABLE fleet.service_work_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id text NOT NULL CHECK (length(btrim(organization_id)) > 0),
  vehicle_id text NOT NULL,
  driver_id text,
  driver_name text CHECK (driver_name IS NULL OR length(driver_name) <= 120),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'sent', 'at_shop', 'quote_in', 'approved', 'final_in', 'done', 'cancelled')),
  inspection_requested boolean NOT NULL DEFAULT false,
  note_to_mechanic text CHECK (note_to_mechanic IS NULL OR length(note_to_mechanic) <= 500),
  shop_vendor_id text,
  shop_name text CHECK (shop_name IS NULL OR length(shop_name) <= 120),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  at_shop_at timestamptz,
  quote_paper_id uuid,
  quote_in_at timestamptz,
  quote_total numeric(14, 2) CHECK (quote_total IS NULL OR quote_total >= 0),
  driver_note text CHECK (driver_note IS NULL OR length(driver_note) <= 300),
  approved_at timestamptz,
  approved_by uuid,
  approved_by_driver boolean NOT NULL DEFAULT false,
  approved_total numeric(14, 2) CHECK (approved_total IS NULL OR approved_total >= 0),
  -- How the shop is paid: the fleet pays it / the fleet sends the money to the driver / the driver pays and is
  -- paid back / part each.
  pay_method text CHECK (pay_method IS NULL OR pay_method IN ('fleet_pays_shop', 'money_to_driver', 'driver_pays_back', 'split')),
  fleet_amount numeric(14, 2) CHECK (fleet_amount IS NULL OR fleet_amount >= 0),
  driver_amount numeric(14, 2) CHECK (driver_amount IS NULL OR driver_amount >= 0),
  payback_due text CHECK (payback_due IS NULL OR payback_due IN ('settlement', 'date')),
  payback_due_date date,
  money_sent_at timestamptz,
  money_sent_amount numeric(14, 2) CHECK (money_sent_amount IS NULL OR money_sent_amount >= 0),
  money_sent_from text CHECK (money_sent_from IS NULL OR length(money_sent_from) <= 120),
  money_received_at timestamptz,
  money_not_received_at timestamptz,
  final_paper_id uuid,
  final_in_at timestamptz,
  driver_paid_amount numeric(14, 2) CHECK (driver_paid_amount IS NULL OR driver_paid_amount >= 0),
  logged_work_order_id uuid,
  done_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text CHECK (cancel_reason IS NULL OR length(cancel_reason) <= 300),
  new_quote_reason text CHECK (new_quote_reason IS NULL OR length(new_quote_reason) <= 300),
  idempotency_key text CHECK (idempotency_key IS NULL OR length(idempotency_key) <= 100),
  version int NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, idempotency_key)
);

COMMENT ON TABLE fleet.service_work_orders IS
  'A work order the fleet sends to a driver: jobs, quote approval, how the shop is paid, final bill check.';

CREATE INDEX service_work_orders_org_idx ON fleet.service_work_orders (organization_id, created_at DESC);
CREATE INDEX service_work_orders_open_idx ON fleet.service_work_orders (organization_id, vehicle_id)
  WHERE status NOT IN ('done', 'cancelled');
CREATE INDEX service_work_orders_driver_idx ON fleet.service_work_orders (organization_id, driver_id, created_at DESC);
-- One open work order per car at a time.
CREATE UNIQUE INDEX service_work_orders_one_open_per_car ON fleet.service_work_orders (organization_id, vehicle_id)
  WHERE status NOT IN ('draft', 'done', 'cancelled');

CREATE TABLE fleet.service_work_order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  work_order_id uuid NOT NULL REFERENCES fleet.service_work_orders (id) ON DELETE CASCADE,
  -- job = what the fleet asked for; quote = a price line read off the shop's quote; final = a line on the final bill.
  kind text NOT NULL CHECK (kind IN ('job', 'quote', 'final')),
  sort_order int NOT NULL DEFAULT 0,
  category_id uuid,
  name text NOT NULL CHECK (length(btrim(name)) > 0 AND length(name) <= 160),
  -- For jobs: why it's on the list (overdue / soon / at_service / added) and the plain line under it.
  reason text CHECK (reason IS NULL OR reason IN ('overdue', 'soon', 'at_service', 'added')),
  reason_line text CHECK (reason_line IS NULL OR length(reason_line) <= 160),
  qty numeric(10, 2),
  amount numeric(14, 2),
  -- quote lines: the job they price (null = found by the mechanic); final lines: the quote line they bill.
  job_line_id uuid REFERENCES fleet.service_work_order_lines (id) ON DELETE SET NULL,
  quote_line_id uuid REFERENCES fleet.service_work_order_lines (id) ON DELETE SET NULL,
  found_by_mechanic boolean NOT NULL DEFAULT false,
  -- quote lines: null = not decided, true = do it, false = not this time (goes to work to do later).
  approved boolean,
  -- final lines the fleet did not approve: accepted / questioned / not_paying.
  final_answer text CHECK (final_answer IS NULL OR final_answer IN ('accepted', 'questioned', 'not_paying')),
  paper_line_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX service_work_order_lines_wo_idx ON fleet.service_work_order_lines (work_order_id, kind, sort_order);

-- Money left between the fleet and a driver by a work order: owed to the driver, or the driver to return.
-- Unique per work order + direction, so it is never paid twice.
CREATE TABLE fleet.driver_money_owed (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id text NOT NULL CHECK (length(btrim(organization_id)) > 0),
  work_order_id uuid NOT NULL REFERENCES fleet.service_work_orders (id) ON DELETE RESTRICT,
  driver_id text,
  vehicle_id text,
  direction text NOT NULL CHECK (direction IN ('to_driver', 'from_driver')),
  amount numeric(14, 2) NOT NULL CHECK (amount > 0),
  due_kind text NOT NULL CHECK (due_kind IN ('settlement', 'date')),
  due_date date,
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'paid_settlement', 'paid_bank', 'written_off')),
  paid_at timestamptz,
  paid_by uuid,
  paid_ref text CHECK (paid_ref IS NULL OR length(paid_ref) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (work_order_id, direction)
);

CREATE INDEX driver_money_owed_open_idx ON fleet.driver_money_owed (organization_id, state, due_date);

-- Papers: a quote or final bill scanned for a work order.
ALTER TABLE fleet.service_papers
  ADD COLUMN work_order_id uuid REFERENCES fleet.service_work_orders (id) ON DELETE SET NULL,
  ADD COLUMN paper_role text CHECK (paper_role IS NULL OR paper_role IN ('quote', 'final'));
CREATE INDEX service_papers_service_work_order_idx ON fleet.service_papers (work_order_id)
  WHERE work_order_id IS NOT NULL;

ALTER TABLE fleet.service_work_orders
  ADD CONSTRAINT service_work_orders_quote_paper_fk FOREIGN KEY (quote_paper_id) REFERENCES fleet.service_papers (id) ON DELETE SET NULL,
  ADD CONSTRAINT service_work_orders_final_paper_fk FOREIGN KEY (final_paper_id) REFERENCES fleet.service_papers (id) ON DELETE SET NULL;

-- Row security: Fleet reads its own company's rows; only the server (service role) writes.
ALTER TABLE fleet.service_work_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE fleet.service_work_order_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE fleet.driver_money_owed ENABLE ROW LEVEL SECURITY;

CREATE POLICY service_work_orders_read_org ON fleet.service_work_orders
  FOR SELECT TO authenticated USING (fleet.can_read_org(organization_id));
CREATE POLICY service_work_order_lines_read_org ON fleet.service_work_order_lines
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM fleet.service_work_orders w WHERE w.id = work_order_id AND fleet.can_read_org(w.organization_id))
  );
CREATE POLICY driver_money_owed_read_org ON fleet.driver_money_owed
  FOR SELECT TO authenticated USING (fleet.can_read_org(organization_id));

REVOKE ALL ON TABLE fleet.service_work_orders, fleet.service_work_order_lines, fleet.driver_money_owed
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE fleet.service_work_orders, fleet.service_work_order_lines, fleet.driver_money_owed TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE fleet.service_work_orders, fleet.service_work_order_lines,
  fleet.driver_money_owed TO service_role;

-- House pattern: public.fleet_* views, explicit columns, security_invoker.
CREATE VIEW public.fleet_service_work_orders WITH (security_invoker = 'true') AS
SELECT id, organization_id, vehicle_id, driver_id, driver_name, status, inspection_requested, note_to_mechanic,
  shop_vendor_id, shop_name, created_by, created_at, sent_at, at_shop_at, quote_paper_id, quote_in_at, quote_total,
  driver_note, approved_at, approved_by, approved_by_driver, approved_total, pay_method, fleet_amount, driver_amount,
  payback_due, payback_due_date, money_sent_at, money_sent_amount, money_sent_from, money_received_at,
  money_not_received_at, final_paper_id, final_in_at, driver_paid_amount, logged_work_order_id, done_at,
  cancelled_at, cancelled_by, cancel_reason, new_quote_reason, idempotency_key, version, updated_at
FROM fleet.service_work_orders;

CREATE VIEW public.fleet_service_work_order_lines WITH (security_invoker = 'true') AS
SELECT id, work_order_id, kind, sort_order, category_id, name, reason, reason_line, qty, amount, job_line_id,
  quote_line_id, found_by_mechanic, approved, final_answer, paper_line_id, created_at, updated_at
FROM fleet.service_work_order_lines;

CREATE VIEW public.fleet_driver_money_owed WITH (security_invoker = 'true') AS
SELECT id, organization_id, work_order_id, driver_id, vehicle_id, direction, amount, due_kind, due_date, state,
  paid_at, paid_by, paid_ref, created_at, updated_at
FROM fleet.driver_money_owed;

CREATE OR REPLACE VIEW public.fleet_service_papers WITH (security_invoker = 'true') AS
SELECT id, organization_id, vehicle_id, sent_by_driver_id, sent_by_user_id, source, capture_id, fingerprint,
  status, read_status, paper_kind, read_json, read_at, read_error, flagged, duplicate_of, joined_into,
  service_date, shop_name, invoice_number, currency, subtotal, tax, discount, credits, total, odo, note,
  driver_answer, driver_paid_amount, driver_paid_method, fleet_answer, payback_amount, payback_state,
  payback_movement_id, expense_match_answer, expense_match_transaction_id, logged_work_order_id, logged_at,
  logged_by, checking_at, needs_page_reason, rejected_reason, rejected_by, rejected_at, created_at, updated_at,
  split_logged, pages_deleted_at, work_order_id, paper_role
FROM fleet.service_papers;

REVOKE ALL ON TABLE public.fleet_service_work_orders, public.fleet_service_work_order_lines,
  public.fleet_driver_money_owed FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.fleet_service_work_orders, public.fleet_service_work_order_lines,
  public.fleet_driver_money_owed TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.fleet_service_work_orders, public.fleet_service_work_order_lines,
  public.fleet_driver_money_owed TO service_role;

-- updated_at on every change; the work order's version lets the server refuse a stale write.
CREATE OR REPLACE FUNCTION fleet.service_work_orders_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  NEW.updated_at := now();
  IF TG_TABLE_NAME = 'service_work_orders' THEN
    NEW.version := OLD.version + 1;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER service_work_orders_touch BEFORE UPDATE ON fleet.service_work_orders
  FOR EACH ROW EXECUTE FUNCTION fleet.service_work_orders_touch();
CREATE TRIGGER service_work_order_lines_touch BEFORE UPDATE ON fleet.service_work_order_lines
  FOR EACH ROW EXECUTE FUNCTION fleet.service_work_orders_touch();
CREATE TRIGGER driver_money_owed_touch BEFORE UPDATE ON fleet.driver_money_owed
  FOR EACH ROW EXECUTE FUNCTION fleet.service_work_orders_touch();

NOTIFY pgrst, 'reload schema';
