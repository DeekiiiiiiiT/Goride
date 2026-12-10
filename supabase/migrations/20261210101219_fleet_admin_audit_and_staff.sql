-- Roam Fleet Admin revamp, round 4.
-- 1. platform.admin_audit_log: one row per Roam staff action (was KV keys "audit:*", read by loading every key).
--    Old KV entries are copied in once. Service-role only.
-- 2. fleet_admin_audit_page(): filtered, paged list for the Audit log screen (newest first, keyset paging).
-- 3. fleet_admin_staff(): Roam people who can sign in to Fleet Admin, with two-step status and last sign-in.

CREATE SCHEMA IF NOT EXISTS platform;

CREATE TABLE IF NOT EXISTS platform.admin_audit_log (
  id           bigserial PRIMARY KEY,
  at           timestamptz NOT NULL DEFAULT now(),
  actor_id     uuid,
  actor_name   text NOT NULL DEFAULT '',
  action       text NOT NULL,
  kind         text NOT NULL DEFAULT 'other',
  product      text NOT NULL DEFAULT 'roam',
  target_id    text,
  target_email text,
  org_id       text,
  details      text
);

CREATE INDEX IF NOT EXISTS admin_audit_log_at_idx ON platform.admin_audit_log (at DESC, id DESC);
CREATE INDEX IF NOT EXISTS admin_audit_log_actor_idx ON platform.admin_audit_log (actor_id, at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_log_org_idx ON platform.admin_audit_log (org_id, at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_log_kind_idx ON platform.admin_audit_log (kind, at DESC);

ALTER TABLE platform.admin_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON platform.admin_audit_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE platform.admin_audit_log_id_seq FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON platform.admin_audit_log TO service_role;
GRANT USAGE ON SEQUENCE platform.admin_audit_log_id_seq TO service_role;

-- Same grouping the server uses for new rows (auditKind in _fleet-server/audit_log.ts).
CREATE OR REPLACE FUNCTION platform.admin_audit_kind(p_action text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_action LIKE 'tracker%' THEN 'tracker'
    WHEN p_action LIKE 'toll_platform%' THEN 'toll_platform'
    WHEN p_action LIKE 'week_calculator%' THEN 'week_calculator'
    WHEN p_action LIKE 'storage%' THEN 'storage'
    WHEN p_action LIKE '%service_lines%' OR p_action LIKE '%feature_flag%' OR p_action LIKE '%org_modules%' THEN 'feature'
    WHEN p_action LIKE 'approve_%' OR p_action LIKE 'reject_%' THEN 'sign_up'
    WHEN p_action LIKE 'suspend_%' OR p_action LIKE 'reactivate_%' OR p_action LIKE 'delete_%' OR p_action LIKE 'full_delete%' THEN 'account'
    WHEN p_action LIKE 'staff%' OR p_action LIKE '%platform_staff' OR p_action LIKE '%platform_role' OR p_action LIKE 'role.%' THEN 'staff'
    WHEN p_action LIKE '%password%' OR p_action LIKE '%sign_out%' OR p_action LIKE '%logout%' OR p_action = 'terminate_all_sessions' THEN 'security'
    WHEN p_action LIKE '%settings%' THEN 'settings'
    ELSE 'other'
  END;
$$;

-- One-time copy of the old KV entries (key range uses the primary-key index).
INSERT INTO platform.admin_audit_log (at, actor_id, actor_name, action, kind, product, target_id, target_email, org_id, details)
SELECT
  (k.value->>'timestamp')::timestamptz,
  CASE WHEN k.value->>'actorId' ~* '^[0-9a-f-]{36}$' THEN (k.value->>'actorId')::uuid END,
  coalesce(k.value->>'actorName', ''),
  coalesce(k.value->>'action', 'unknown'),
  platform.admin_audit_kind(coalesce(k.value->>'action', '')),
  CASE WHEN k.value->>'action' LIKE '%enterprise%' THEN 'enterprise' ELSE 'roam' END,
  k.value->>'targetId',
  k.value->>'targetEmail',
  nullif(k.value->>'orgId', ''),
  k.value->>'details'
FROM public.kv_store_37f42386 k
WHERE k.key >= 'audit:' AND k.key < 'audit;'
  AND k.value ? 'timestamp'
  AND NOT EXISTS (SELECT 1 FROM platform.admin_audit_log a WHERE a.at = (k.value->>'timestamp')::timestamptz AND a.action = coalesce(k.value->>'action', 'unknown'));

-- Audit log screen: filters + keyset paging. p_before_* = last row of the previous page.
CREATE OR REPLACE FUNCTION public.fleet_admin_audit_page(
  p_actor uuid DEFAULT NULL,
  p_org text DEFAULT NULL,
  p_kind text DEFAULT NULL,
  p_since timestamptz DEFAULT NULL,
  p_q text DEFAULT NULL,
  p_before_at timestamptz DEFAULT NULL,
  p_before_id bigint DEFAULT NULL,
  p_limit int DEFAULT 50,
  p_all_products boolean DEFAULT false,
  p_org_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'platform', 'public'
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'at', r.at,
    'actorId', r.actor_id,
    'actorName', r.actor_name,
    'action', r.action,
    'kind', r.kind,
    'targetId', r.target_id,
    'targetEmail', r.target_email,
    'orgId', r.org_id,
    'details', r.details
  ) ORDER BY r.at DESC, r.id DESC), '[]'::jsonb)
  FROM (
    SELECT *
    FROM platform.admin_audit_log a
    WHERE (p_all_products OR a.product <> 'enterprise')
      AND (p_actor IS NULL OR a.actor_id = p_actor)
      -- Older rows have no company id; a company's owner email finds those.
      AND (p_org IS NULL OR a.org_id = p_org OR (p_org_email IS NOT NULL AND a.org_id IS NULL AND lower(a.target_email) = lower(p_org_email)))
      AND (p_kind IS NULL OR a.kind = p_kind)
      AND (p_since IS NULL OR a.at >= p_since)
      AND (p_before_at IS NULL OR (a.at, a.id) < (p_before_at, coalesce(p_before_id, 9223372036854775807)))
      AND (
        p_q IS NULL OR p_q = ''
        OR a.details ILIKE '%' || p_q || '%'
        OR a.target_email ILIKE '%' || p_q || '%'
        OR a.actor_name ILIKE '%' || p_q || '%'
        OR a.action ILIKE '%' || p_q || '%'
      )
    ORDER BY a.at DESC, a.id DESC
    LIMIT least(greatest(coalesce(p_limit, 50), 1), 5000)
  ) r;
$$;

REVOKE ALL ON FUNCTION public.fleet_admin_audit_page(uuid, text, text, timestamptz, text, timestamptz, bigint, int, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_admin_audit_page(uuid, text, text, timestamptz, text, timestamptz, bigint, int, boolean, text) TO service_role;

-- Staff & access: everyone whose login role lets them into Fleet Admin.
CREATE OR REPLACE FUNCTION public.fleet_admin_staff()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'auth', 'public'
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', u.id,
    'email', u.email,
    'name', coalesce(u.raw_user_meta_data->>'name', u.raw_user_meta_data->>'full_name', ''),
    'role', u.role_name,
    'invitedAt', u.invited_at,
    'lastSignIn', u.last_sign_in_at,
    'twoStep', EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = u.id AND f.status = 'verified'),
    'banned', u.banned_until IS NOT NULL AND u.banned_until > now()
  ) ORDER BY u.email), '[]'::jsonb)
  FROM (
    SELECT x.*, r.role_name
    FROM auth.users x
    CROSS JOIN LATERAL (
      SELECT role_name
      FROM (
        SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(x.raw_app_meta_data->'roles') = 'array' THEN x.raw_app_meta_data->'roles' ELSE '[]'::jsonb END) AS role_name
        UNION ALL
        SELECT x.raw_app_meta_data->>'role'
      ) rr
      WHERE role_name IN ('superadmin', 'platform_owner', 'platform_support', 'platform_analyst', 'fleet_admin', 'fleet_ops', 'fleet_admin_viewer')
      ORDER BY CASE role_name
        WHEN 'superadmin' THEN 1 WHEN 'platform_owner' THEN 2 WHEN 'fleet_admin' THEN 3
        WHEN 'platform_support' THEN 4 WHEN 'fleet_ops' THEN 5 ELSE 6 END
      LIMIT 1
    ) r
    WHERE x.deleted_at IS NULL
    LIMIT 500
  ) u;
$$;

REVOKE ALL ON FUNCTION public.fleet_admin_staff() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_admin_staff() TO service_role;
