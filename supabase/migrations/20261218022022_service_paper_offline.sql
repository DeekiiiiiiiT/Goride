-- Driver offline P1.5 (docs/driver-offline-plan.md 5.7): service papers saved on the phone.
--
-- 1. captured_at: when the driver scanned the paper (the phone's time), kept apart from created_at
--    (when it reached the server, maybe days later).
-- 2. service_paper_put: the paper and all its pages in one step. A re-send of the same capture is the
--    same paper; a paper an older send left with no pages gets the pages now (repaired, not left blank).
--    Server-only (service_role).

ALTER TABLE fleet.service_papers ADD COLUMN IF NOT EXISTS captured_at timestamptz;

CREATE OR REPLACE VIEW public.fleet_service_papers WITH (security_invoker = 'true') AS
SELECT id, organization_id, vehicle_id, sent_by_driver_id, sent_by_user_id, source, capture_id, fingerprint,
  status, read_status, paper_kind, read_json, read_at, read_error, flagged, duplicate_of, joined_into,
  service_date, shop_name, invoice_number, currency, subtotal, tax, discount, credits, total, odo, note,
  driver_answer, driver_paid_amount, driver_paid_method, fleet_answer, payback_amount, payback_state,
  payback_movement_id, expense_match_answer, expense_match_transaction_id, logged_work_order_id, logged_at,
  logged_by, checking_at, needs_page_reason, rejected_reason, rejected_by, rejected_at, created_at, updated_at,
  split_logged, pages_deleted_at, work_order_id, paper_role, captured_at
FROM fleet.service_papers;

CREATE OR REPLACE FUNCTION public.service_paper_put(p_paper jsonb, p_pages jsonb)
RETURNS TABLE (paper_id uuid, created boolean, repaired boolean, other_company boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_capture uuid := (p_paper->>'capture_id')::uuid;
  v_org text := p_paper->>'organization_id';
  v_id uuid;
  v_org_found text;
  v_created boolean := false;
  v_repaired boolean := false;
BEGIN
  IF v_capture IS NULL OR v_org IS NULL THEN
    RAISE EXCEPTION 'service_paper_put: capture_id and organization_id are required';
  END IF;
  IF jsonb_typeof(p_pages) <> 'array' OR jsonb_array_length(p_pages) = 0 THEN
    RAISE EXCEPTION 'service_paper_put: at least one page';
  END IF;

  -- A re-send of the same capture is the same paper: look first (a re-send may carry only the ids).
  SELECT sp.id, sp.organization_id INTO v_id, v_org_found
  FROM fleet.service_papers sp WHERE sp.capture_id = v_capture;

  IF v_id IS NULL THEN
  INSERT INTO fleet.service_papers (
    organization_id, vehicle_id, sent_by_driver_id, sent_by_user_id, source, capture_id, note,
    driver_answer, driver_paid_amount, driver_paid_method, work_order_id, paper_role, flagged, captured_at
  ) VALUES (
    v_org,
    p_paper->>'vehicle_id',
    p_paper->>'sent_by_driver_id',
    nullif(p_paper->>'sent_by_user_id', '')::uuid,
    p_paper->>'source',
    v_capture,
    p_paper->>'note',
    p_paper->>'driver_answer',
    nullif(p_paper->>'driver_paid_amount', '')::numeric,
    p_paper->>'driver_paid_method',
    nullif(p_paper->>'work_order_id', '')::uuid,
    p_paper->>'paper_role',
    coalesce(ARRAY(SELECT jsonb_array_elements_text(coalesce(p_paper->'flagged', '[]'::jsonb))), '{}'::text[]),
    nullif(p_paper->>'captured_at', '')::timestamptz
  )
  ON CONFLICT (capture_id) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NOT NULL THEN
    v_created := true;
  ELSE
    -- Two sends at once: the other one made it.
    SELECT sp.id, sp.organization_id INTO v_id, v_org_found
    FROM fleet.service_papers sp WHERE sp.capture_id = v_capture;
  END IF;
  END IF;

  IF NOT v_created AND v_org_found IS DISTINCT FROM v_org THEN
    RETURN QUERY SELECT NULL::uuid, false, false, true;
    RETURN;
  END IF;

  -- New paper, or one an older send left with no pages: write the pages now.
  IF v_created OR NOT EXISTS (SELECT 1 FROM fleet.service_paper_pages pg WHERE pg.paper_id = v_id) THEN
    INSERT INTO fleet.service_paper_pages (paper_id, page_no, kind, file_url, mime, bytes, added_after_send)
    SELECT v_id,
      (pg->>'page_no')::int,
      pg->>'kind',
      pg->>'file_url',
      pg->>'mime',
      nullif(pg->>'bytes', '')::int,
      false
    FROM jsonb_array_elements(p_pages) AS pg
    ON CONFLICT ON CONSTRAINT service_paper_pages_paper_id_page_no_key DO NOTHING;
    v_repaired := NOT v_created;
  END IF;

  RETURN QUERY SELECT v_id, v_created, v_repaired, false;
END;
$$;

REVOKE ALL ON FUNCTION public.service_paper_put(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_paper_put(jsonb, jsonb) TO service_role;
