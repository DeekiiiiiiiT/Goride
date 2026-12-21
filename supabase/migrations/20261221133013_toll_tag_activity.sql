-- One toll tag's money for a date range: tolls out, top-ups and rebates in, and the totals.
-- Read by the Tag Inventory tag page. The database adds up; org and date range are always set.
-- No logbook INSERT here: Supabase records migration versions itself.

CREATE OR REPLACE FUNCTION toll_system.tag_activity(p_company uuid, p_tag text, p_from date, p_to date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_key text;
  v_like text;
  v_tolls jsonb;
  v_topups jsonb;
  v_rebates jsonb;
BEGIN
  IF p_tag IS NULL OR char_length(btrim(p_tag)) NOT BETWEEN 1 AND 80
     OR p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 92 THEN
    RAISE EXCEPTION USING MESSAGE = 'BAD_REQUEST', DETAIL = '{"range":"1 to 93 days, tag required"}', ERRCODE = 'P0001';
  END IF;

  -- Same key as the toll imports and the T-Tag pull: trimmed, no tabs, leading zeros dropped.
  v_key := coalesce(nullif(regexp_replace(btrim(replace(p_tag, E'\t', '')), '^0+', ''), ''), '0');
  v_like := 'tag:' || replace(replace(replace(v_key, '\', '\\'), '%', '\%'), '_', '\_') || '|%';

  WITH ch AS (
    SELECT c.*, toll_system.charge_state(p_company, c.id) AS state
    FROM toll.charges c
    WHERE c.organization_id = p_company
      AND c.week_key BETWEEN date_trunc('week', p_from)::date AND p_to
      AND (c.occurred_at AT TIME ZONE 'America/Jamaica')::date BETWEEN p_from AND p_to
      AND c.source_ref LIKE v_like
      AND c.adjusts_charge_id IS NULL
    ORDER BY c.occurred_at DESC
    LIMIT 2000
  ), live AS (
    SELECT * FROM ch WHERE ch.state NOT IN ('duplicate', 'rejected')
  ), alloc AS (
    SELECT a.charge_id, a.bearer, max(pb.platform) AS platform, sum(a.amount_minor)::bigint AS amount_minor
    FROM toll.allocations a
    LEFT JOIN toll.paybacks pb ON pb.organization_id = a.organization_id AND pb.id = a.payback_id
    WHERE a.organization_id = p_company AND a.reversed_by IS NULL
      AND a.charge_id IN (SELECT live.id FROM live)
    GROUP BY a.charge_id, a.bearer
  ), who AS (
    SELECT DISTINCT ON (al.charge_id) al.charge_id, al.bearer, al.platform,
           count(*) OVER (PARTITION BY al.charge_id) AS bearers
    FROM alloc al
    ORDER BY al.charge_id, al.amount_minor DESC
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', l.id,
           'occurredAt', l.occurred_at,
           'weekKey', l.week_key,
           'amountMinor', l.amount_minor,
           'plazaName', coalesce(nullif(split_part(l.source_ref, '|', 2), ''), tp.name),
           'lane', nullif(split_part(l.source_ref, '|', 3), ''),
           'vehicleId', l.vehicle_id,
           'plate', coalesce(v.license_plate, l.vehicle_id),
           'driverName', dr.name,
           'source', l.source,
           'whoPays', CASE
             WHEN l.state IN ('decided', 'short_paid') AND w.bearers > 1 THEN 'split'
             WHEN l.state IN ('decided', 'short_paid') THEN w.bearer
             ELSE 'open' END,
           'platform', w.platform
         ) ORDER BY l.occurred_at DESC), '[]'::jsonb)
  INTO v_tolls
  FROM live l
  LEFT JOIN who w ON w.charge_id = l.id
  LEFT JOIN fleet.toll_plazas tp ON tp.id::text = l.plaza_id
  LEFT JOIN fleet.vehicles v ON v.organization_id::text = p_company::text AND v.id::text = l.vehicle_id
  LEFT JOIN LATERAL (SELECT d.name FROM fleet.drivers d
                     WHERE d.organization_id::text = p_company::text
                       AND (d.id::text = l.driver_id OR d.legacy_kv_id = l.driver_id)
                     LIMIT 1) dr ON true;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'toppedUpOn', t.topped_up_on, 'weekKey', t.week_key,
           'amountMinor', t.amount_minor,
           'reference', CASE WHEN t.source_ref LIKE 'tagtopup:%' THEN NULL ELSE t.source_ref END
         ) ORDER BY t.topped_up_on DESC, t.created_at DESC), '[]'::jsonb)
  INTO v_topups
  FROM (
    SELECT t.* FROM toll.tag_topups t
    JOIN toll.tag_accounts a ON a.organization_id = t.organization_id AND a.id = t.tag_account_id
    WHERE t.organization_id = p_company AND a.account_ref = v_key
      AND t.topped_up_on BETWEEN p_from AND p_to
    ORDER BY t.topped_up_on DESC
    LIMIT 2000
  ) t;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'rebatedAt', r.rebated_at, 'weekKey', r.week_key,
           'amountMinor', r.amount_minor, 'plazaName', r.plaza_name, 'source', r.source
         ) ORDER BY r.rebated_at DESC), '[]'::jsonb)
  INTO v_rebates
  FROM (
    SELECT r.* FROM toll.tag_rebates r
    JOIN toll.tag_accounts a ON a.organization_id = r.organization_id AND a.id = r.tag_account_id
    WHERE r.organization_id = p_company AND a.account_ref = v_key
      AND (r.rebated_at AT TIME ZONE 'America/Jamaica')::date BETWEEN p_from AND p_to
    ORDER BY r.rebated_at DESC
    LIMIT 2000
  ) r;

  RETURN jsonb_build_object(
    'tagKey', v_key,
    'from', p_from,
    'to', p_to,
    'totals', jsonb_build_object(
      'tollsMinor', coalesce((SELECT sum((x ->> 'amountMinor')::bigint) FROM jsonb_array_elements(v_tolls) x), 0),
      'tollsCount', jsonb_array_length(v_tolls),
      'rebatesMinor', coalesce((SELECT sum((x ->> 'amountMinor')::bigint) FROM jsonb_array_elements(v_rebates) x), 0),
      'rebatesCount', jsonb_array_length(v_rebates),
      'topupsMinor', coalesce((SELECT sum((x ->> 'amountMinor')::bigint) FROM jsonb_array_elements(v_topups) x), 0),
      'topupsCount', jsonb_array_length(v_topups)
    ),
    'tolls', v_tolls,
    'topups', v_topups,
    'rebates', v_rebates
  );
END;
$$;
REVOKE ALL ON FUNCTION toll_system.tag_activity(uuid, text, date, date) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION toll_read.tag_activity(p_tag text, p_from date, p_to date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company uuid := toll_read.check_view();
BEGIN
  RETURN toll_system.tag_activity(v_company, p_tag, p_from, p_to);
END;
$$;
REVOKE ALL ON FUNCTION toll_read.tag_activity(text, date, date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION toll_read.tag_activity(text, date, date) TO authenticated;

CREATE OR REPLACE FUNCTION public.toll_v2_tag_activity(p_tag text, p_from date, p_to date)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$ SELECT toll_read.tag_activity(p_tag, p_from, p_to); $$;
REVOKE ALL ON FUNCTION public.toll_v2_tag_activity(text, date, date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.toll_v2_tag_activity(text, date, date) TO authenticated;

NOTIFY pgrst, 'reload schema';
