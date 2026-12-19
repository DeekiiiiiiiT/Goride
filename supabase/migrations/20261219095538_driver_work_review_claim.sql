-- Held driver work: one Fleet person decides at a time.
-- Before: the server posted the result (trip fare, hand-over, toll) and only then recorded the
-- decision. Two people choosing at the same moment could both post, e.g. a held trip's fare twice.
-- Now the server claims the item first; only the claimer posts. A claim older than 5 minutes
-- (a crashed request) can be taken over. Resolving clears the claim. Nothing is deleted.

ALTER TABLE fleet.driver_work_review
  ADD COLUMN IF NOT EXISTS claim_key uuid,
  ADD COLUMN IF NOT EXISTS claimed_by uuid,
  ADD COLUMN IF NOT EXISTS claimed_at timestamptz;

COMMENT ON COLUMN fleet.driver_work_review.claim_key IS
  'Idempotency key of the Fleet decision now being posted; only that request may post and resolve.';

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
    updated_at,
    claim_key,
    claimed_by,
    claimed_at
  FROM fleet.driver_work_review;
ALTER VIEW public.fleet_driver_work_review SET (security_invoker = true);
REVOKE ALL ON public.fleet_driver_work_review FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fleet_driver_work_review TO service_role;

-- Claim one held item before posting. ok = this request may post (a repeat of the same key is ok too).
-- BEING_DECIDED = someone else's request is posting it right now. ALREADY_DECIDED = it is resolved.
CREATE OR REPLACE FUNCTION public.driver_work_review_claim(
  p_review_id uuid,
  p_organization_id text,
  p_actor_user_id uuid,
  p_idempotency_key uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $$
DECLARE
  v_review fleet.driver_work_review%ROWTYPE;
BEGIN
  SELECT * INTO v_review FROM fleet.driver_work_review
  WHERE id = p_review_id AND organization_id IS NOT DISTINCT FROM NULLIF(btrim(p_organization_id), '')
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  IF v_review.status <> 'needs_review' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_DECIDED', 'action', v_review.resolution_action);
  END IF;
  IF v_review.claim_key IS NOT NULL
     AND v_review.claim_key <> p_idempotency_key
     AND v_review.claimed_at > now() - interval '5 minutes' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BEING_DECIDED');
  END IF;

  UPDATE fleet.driver_work_review SET
    claim_key = p_idempotency_key,
    claimed_by = p_actor_user_id,
    claimed_at = now()
  WHERE id = p_review_id;
  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.driver_work_review_claim(uuid, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.driver_work_review_claim(uuid, text, uuid, uuid) TO service_role;

-- Give the claim back when posting failed, so someone can try again at once.
CREATE OR REPLACE FUNCTION public.driver_work_review_release(
  p_review_id uuid,
  p_organization_id text,
  p_idempotency_key uuid
)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path TO ''
AS $$
  UPDATE fleet.driver_work_review SET claim_key = NULL, claimed_by = NULL, claimed_at = NULL
  WHERE id = p_review_id
    AND organization_id IS NOT DISTINCT FROM NULLIF(btrim(p_organization_id), '')
    AND status = 'needs_review'
    AND claim_key = p_idempotency_key;
$$;

REVOKE ALL ON FUNCTION public.driver_work_review_release(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.driver_work_review_release(uuid, text, uuid) TO service_role;

-- Resolve now also refuses while another request holds a live claim, and clears the claim.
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
  IF v_review.claim_key IS NOT NULL
     AND v_review.claim_key <> p_idempotency_key
     AND v_review.claimed_at > now() - interval '5 minutes' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BEING_DECIDED');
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
    claim_key = NULL,
    claimed_by = NULL,
    claimed_at = NULL,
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

NOTIFY pgrst, 'reload schema';
