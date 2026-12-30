-- Fleet Admin invites wait in app_metadata.invitedRole until the person proves the mailbox is theirs.
-- The staff list shows them as invited, whoever may have signed in with that address meanwhile.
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
    'lastSignIn', CASE WHEN NOT u.waiting THEN u.last_sign_in_at END,
    'twoStep', EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = u.id AND f.status = 'verified'),
    'banned', u.banned_until IS NOT NULL AND u.banned_until > now()
  ) ORDER BY u.email), '[]'::jsonb)
  FROM (
    SELECT x.*, r.role_name, r.waiting
    FROM auth.users x
    CROSS JOIN LATERAL (
      SELECT role_name, waiting
      FROM (
        SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(x.raw_app_meta_data->'roles') = 'array' THEN x.raw_app_meta_data->'roles' ELSE '[]'::jsonb END) AS role_name, false AS waiting
        UNION ALL
        SELECT x.raw_app_meta_data->>'role', false
        UNION ALL
        SELECT x.raw_app_meta_data->>'invitedRole', true
      ) rr
      WHERE role_name IN ('superadmin', 'platform_owner', 'platform_support', 'platform_analyst', 'fleet_admin', 'fleet_ops', 'fleet_admin_viewer')
      ORDER BY waiting, CASE role_name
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

-- Invites sent before this and never used: the role waits as well.
UPDATE auth.users u
SET raw_app_meta_data = (u.raw_app_meta_data - 'role' - 'roles') || jsonb_build_object('role', 'unassigned', 'roles', jsonb_build_array('unassigned'), 'invitedRole', u.raw_app_meta_data->>'role')
WHERE u.invited_at IS NOT NULL AND u.last_sign_in_at IS NULL
  AND u.raw_app_meta_data->>'role' IN ('fleet_admin', 'fleet_ops', 'fleet_admin_viewer')
  AND u.raw_app_meta_data->'roles' = jsonb_build_array(u.raw_app_meta_data->>'role');
