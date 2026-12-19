-- Driver offline P1 (docs/driver-offline-plan.md 8.4): driver work held for Fleet review.
-- A phone item the server cannot apply as-is (closed week, car not his at capture, report closed,
-- module off, a cash toll whose amount could not be read from its photo) is stored here instead of being lost or refused to the driver. Fleet decides; nothing
-- is deleted by a "Don't add" / "Keep closed" action.
-- Same pattern as fleet.driver_offline_receipts: fleet tables, thin public views, service_role only.

CREATE TABLE fleet.driver_work_review (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id text,
  user_id uuid NOT NULL,
  driver_id text NOT NULL,
  client_item_id uuid NOT NULL,
  work_type text NOT NULL CHECK (work_type IN ('cash_toll', 'manual_trip', 'handover', 'kit_check', 'report_update')),
  vehicle_id text,
  captured_at timestamptz NOT NULL,
  reason_code text NOT NULL CHECK (reason_code IN (
    'CLOSED_WEEK', 'VEHICLE_NOT_YOURS_AT_CAPTURE', 'REPORT_CLOSED', 'MODULE_DISABLED',
    'AMOUNT_NOT_READ'
  )),
  destination text NOT NULL CHECK (destination IN ('toll_reconciliation', 'driver_work_review', 'report_detail')),
  existing_record_type text,
  existing_record_id text,
  payload_json jsonb NOT NULL CHECK (jsonb_typeof(payload_json) = 'object' AND pg_column_size(payload_json) <= 65536),
  status text NOT NULL DEFAULT 'needs_review' CHECK (status IN ('needs_review', 'resolved')),
  resolution_action text CHECK (resolution_action IS NULL OR resolution_action IN (
    'add_to_open_week', 'add_to_captured_car', 'add_anyway', 'dont_add', 'reopen_report', 'keep_closed'
  )),
  resolution_reason text,
  resolved_by uuid,
  resolved_at timestamptz,
  result_record_type text,
  result_record_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT driver_work_review_user_item_key UNIQUE (user_id, client_item_id),
  CONSTRAINT driver_work_review_resolved CHECK (
    (status = 'resolved') = (resolution_action IS NOT NULL AND resolved_at IS NOT NULL)
  ),
  CONSTRAINT driver_work_review_reason_needed CHECK (
    resolution_action IS NULL
    OR resolution_action NOT IN ('dont_add', 'keep_closed')
    OR length(btrim(coalesce(resolution_reason, ''))) > 0
  )
);

COMMENT ON TABLE fleet.driver_work_review IS
  'Driver phone work held for Fleet review (closed week, car not his at capture, report closed, module off). Plan 8.4.';
COMMENT ON COLUMN fleet.driver_work_review.vehicle_id IS 'The car at capture; never replaced with the driver''s current car.';
COMMENT ON COLUMN fleet.driver_work_review.payload_json IS 'The captured item as the phone sent it (photo references, not photos).';

CREATE INDEX driver_work_review_org_dest_idx
  ON fleet.driver_work_review (organization_id, destination, status, captured_at);
CREATE INDEX driver_work_review_org_driver_idx
  ON fleet.driver_work_review (organization_id, driver_id, captured_at DESC);

ALTER TABLE fleet.driver_work_review ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE fleet.driver_work_review FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON fleet.driver_work_review TO service_role;

CREATE TABLE fleet.driver_work_review_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id uuid NOT NULL REFERENCES fleet.driver_work_review (id),
  action text NOT NULL CHECK (action IN (
    'add_to_open_week', 'add_to_captured_car', 'add_anyway', 'dont_add', 'reopen_report', 'keep_closed'
  )),
  reason text,
  actor_user_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  result_record_type text,
  result_record_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT driver_work_review_actions_key UNIQUE (actor_user_id, idempotency_key)
);

CREATE INDEX driver_work_review_actions_review_idx
  ON fleet.driver_work_review_actions (review_id, created_at);

ALTER TABLE fleet.driver_work_review_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE fleet.driver_work_review_actions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON fleet.driver_work_review_actions TO service_role;

-- Explicit columns (a new column must be added here too).
CREATE OR REPLACE VIEW public.fleet_driver_work_review AS
  SELECT
    id,
    organization_id,
    user_id,
    driver_id,
    client_item_id,
    work_type,
    vehicle_id,
    captured_at,
    reason_code,
    destination,
    existing_record_type,
    existing_record_id,
    payload_json,
    status,
    resolution_action,
    resolution_reason,
    resolved_by,
    resolved_at,
    result_record_type,
    result_record_id,
    created_at,
    updated_at
  FROM fleet.driver_work_review;
ALTER VIEW public.fleet_driver_work_review SET (security_invoker = true);
REVOKE ALL ON public.fleet_driver_work_review FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fleet_driver_work_review TO service_role;

CREATE OR REPLACE VIEW public.fleet_driver_work_review_actions AS
  SELECT
    id,
    review_id,
    action,
    reason,
    actor_user_id,
    idempotency_key,
    result_record_type,
    result_record_id,
    created_at
  FROM fleet.driver_work_review_actions;
ALTER VIEW public.fleet_driver_work_review_actions SET (security_invoker = true);
REVOKE ALL ON public.fleet_driver_work_review_actions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fleet_driver_work_review_actions TO service_role;

-- Hold one item once. A second hold for the same phone key changes nothing and returns the first row.
CREATE OR REPLACE FUNCTION public.driver_work_review_hold(
  p_organization_id text,
  p_user_id uuid,
  p_driver_id text,
  p_client_item_id uuid,
  p_work_type text,
  p_vehicle_id text,
  p_captured_at timestamptz,
  p_reason_code text,
  p_destination text,
  p_existing_record_type text,
  p_existing_record_id text,
  p_payload jsonb
)
RETURNS public.fleet_driver_work_review
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $$
DECLARE
  v_row public.fleet_driver_work_review;
BEGIN
  INSERT INTO fleet.driver_work_review (
    organization_id, user_id, driver_id, client_item_id, work_type, vehicle_id, captured_at,
    reason_code, destination, existing_record_type, existing_record_id, payload_json
  ) VALUES (
    NULLIF(btrim(p_organization_id), ''), p_user_id, p_driver_id, p_client_item_id, p_work_type,
    NULLIF(btrim(p_vehicle_id), ''), p_captured_at, p_reason_code, p_destination,
    NULLIF(btrim(p_existing_record_type), ''), NULLIF(btrim(p_existing_record_id), ''),
    COALESCE(p_payload, '{}'::jsonb)
  )
  ON CONFLICT (user_id, client_item_id) DO NOTHING;

  SELECT * INTO v_row
  FROM public.fleet_driver_work_review
  WHERE user_id = p_user_id AND client_item_id = p_client_item_id;
  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.driver_work_review_hold(text, uuid, text, uuid, text, text, timestamptz, text, text, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.driver_work_review_hold(text, uuid, text, uuid, text, text, timestamptz, text, text, text, text, jsonb)
  TO service_role;

-- One Fleet decision, once. Same actor + same key returns the first action; a second decision on a
-- resolved item is refused (nothing changes). The posted row (if any) is made by the server first and
-- passed in, so the decision and its result are recorded together.
CREATE OR REPLACE FUNCTION public.driver_work_review_resolve(
  p_review_id uuid,
  p_organization_id text,
  p_action text,
  p_reason text,
  p_actor_user_id uuid,
  p_idempotency_key uuid,
  p_result_record_type text,
  p_result_record_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $$
DECLARE
  v_prev fleet.driver_work_review_actions%ROWTYPE;
  v_review fleet.driver_work_review%ROWTYPE;
BEGIN
  SELECT * INTO v_prev FROM fleet.driver_work_review_actions
  WHERE actor_user_id = p_actor_user_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', true, 'replay', true, 'action', v_prev.action,
      'result_record_type', v_prev.result_record_type, 'result_record_id', v_prev.result_record_id);
  END IF;

  SELECT * INTO v_review FROM fleet.driver_work_review
  WHERE id = p_review_id AND organization_id IS NOT DISTINCT FROM NULLIF(btrim(p_organization_id), '')
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  IF v_review.status <> 'needs_review' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_DECIDED', 'action', v_review.resolution_action);
  END IF;
  IF p_action IN ('dont_add', 'keep_closed') AND length(btrim(coalesce(p_reason, ''))) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REASON_REQUIRED');
  END IF;

  INSERT INTO fleet.driver_work_review_actions (
    review_id, action, reason, actor_user_id, idempotency_key, result_record_type, result_record_id
  ) VALUES (
    p_review_id, p_action, NULLIF(btrim(p_reason), ''), p_actor_user_id, p_idempotency_key,
    NULLIF(btrim(p_result_record_type), ''), NULLIF(btrim(p_result_record_id), '')
  );

  UPDATE fleet.driver_work_review SET
    status = 'resolved',
    resolution_action = p_action,
    resolution_reason = NULLIF(btrim(p_reason), ''),
    resolved_by = p_actor_user_id,
    resolved_at = now(),
    result_record_type = NULLIF(btrim(p_result_record_type), ''),
    result_record_id = NULLIF(btrim(p_result_record_id), ''),
    updated_at = now()
  WHERE id = p_review_id;

  RETURN jsonb_build_object('ok', true, 'replay', false, 'action', p_action,
    'result_record_type', NULLIF(btrim(p_result_record_type), ''), 'result_record_id', NULLIF(btrim(p_result_record_id), ''));
END;
$$;

REVOKE ALL ON FUNCTION public.driver_work_review_resolve(uuid, text, text, text, uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.driver_work_review_resolve(uuid, text, text, text, uuid, uuid, text, text)
  TO service_role;

-- The driver's own phone cash tolls for one period (driver Tolls list). Company + driver + dates
-- always; at most 200 rows; only the fields the list shows.
DROP FUNCTION IF EXISTS public.toll_sys_driver_cash_tolls(uuid, text, date, date);
CREATE OR REPLACE FUNCTION public.toll_sys_driver_cash_tolls(p_company uuid, p_driver text, p_from date, p_to date)
RETURNS TABLE (id uuid, occurred_at timestamptz, amount_minor bigint, plaza text, source_ref text, receipt_url text, fleet_decision text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT c.id, c.occurred_at, c.amount_minor, c.evidence->>'plaza', c.source_ref, c.evidence->>'receipt_url',
         c.evidence->>'fleetDecision'
  FROM toll.charges c
  WHERE c.organization_id = p_company
    AND c.driver_id = p_driver
    AND c.source = 'driver_cash'
    AND c.occurred_at >= (p_from::timestamp AT TIME ZONE 'America/Jamaica')
    AND c.occurred_at < ((p_to + 1)::timestamp AT TIME ZONE 'America/Jamaica')
  ORDER BY c.occurred_at DESC
  LIMIT 200;
$$;

REVOKE ALL ON FUNCTION public.toll_sys_driver_cash_tolls(uuid, text, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.toll_sys_driver_cash_tolls(uuid, text, date, date) TO service_role;

NOTIFY pgrst, 'reload schema';
