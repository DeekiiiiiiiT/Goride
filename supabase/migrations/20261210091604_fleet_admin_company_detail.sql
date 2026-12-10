-- Roam Fleet Admin revamp: one company's cars and drivers for the company page (Cars + People tabs).
-- Cars: plate, car, driver, tracker. Drivers: name, email, status, last sign-in.
-- Service-role only, like the tracker admin reads. Capped at 500 rows each.
CREATE OR REPLACE FUNCTION public.fleet_admin_company_detail(p_org text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'fleet', 'public'
AS $$
  SELECT jsonb_build_object(
    'cars', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'vehicleId', v.id,
        'plate', v.license_plate,
        'make', v.make,
        'model', v.model,
        'year', v.year,
        'trackerId', v.gps_tracker_id,
        'driverName', d.name
      ) ORDER BY v.license_plate), '[]'::jsonb)
      FROM (
        SELECT id, license_plate, make, model, year, gps_tracker_id, current_driver_id
        FROM fleet.vehicles
        WHERE organization_id = p_org
        ORDER BY license_plate
        LIMIT 500
      ) v
      LEFT JOIN LATERAL (
        SELECT dr.name
        FROM fleet.drivers dr
        WHERE dr.organization_id = p_org
          AND (dr.id = v.current_driver_id OR dr.assigned_vehicle_id = v.id)
        ORDER BY (dr.id = v.current_driver_id) DESC
        LIMIT 1
      ) d ON true
    ),
    'drivers', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', x.id,
        'name', x.name,
        'email', x.email,
        'status', x.status,
        'lastSignIn', u.last_sign_in_at
      ) ORDER BY x.name), '[]'::jsonb)
      FROM (
        SELECT id, name, email, status
        FROM fleet.drivers
        WHERE organization_id = p_org
        ORDER BY name
        LIMIT 500
      ) x
      LEFT JOIN auth.users u ON u.id::text = x.id
    )
  );
$$;

REVOKE ALL ON FUNCTION public.fleet_admin_company_detail(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_admin_company_detail(text) TO service_role;

-- Cars and drivers counted per company, for the Companies cards. The database counts; the app shows the answer.
CREATE OR REPLACE FUNCTION public.fleet_admin_company_counts()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'fleet', 'public'
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('orgId', o.org_id, 'cars', o.cars, 'drivers', o.drivers)), '[]'::jsonb)
  FROM (
    SELECT org_id, sum(cars)::int AS cars, sum(drivers)::int AS drivers
    FROM (
      SELECT organization_id AS org_id, count(*) AS cars, 0 AS drivers
      FROM fleet.vehicles WHERE organization_id IS NOT NULL GROUP BY organization_id
      UNION ALL
      SELECT organization_id, 0, count(*)
      FROM fleet.drivers WHERE organization_id IS NOT NULL GROUP BY organization_id
    ) t
    GROUP BY org_id
  ) o;
$$;

REVOKE ALL ON FUNCTION public.fleet_admin_company_counts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_admin_company_counts() TO service_role;

-- "Sign out of all devices" for admin screens. auth.admin.signOut() needs the person's own token,
-- so passing a user id never worked. Ending their sessions here stops every refresh; the current
-- sign-in runs out within the hour.
CREATE OR REPLACE FUNCTION public.admin_sign_out_user_everywhere(p_user uuid)
RETURNS integer
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path TO ''
AS $$
  WITH t AS (
    DELETE FROM auth.refresh_tokens WHERE user_id = p_user::text RETURNING 1
  ), s AS (
    DELETE FROM auth.sessions WHERE user_id = p_user RETURNING 1
  )
  SELECT (SELECT count(*) FROM s)::integer;
$$;

REVOKE ALL ON FUNCTION public.admin_sign_out_user_everywhere(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_sign_out_user_everywhere(uuid) TO service_role;

-- Every company's drivers for the People page (name, email, company, status, last sign-in). Capped at 2000.
CREATE OR REPLACE FUNCTION public.fleet_admin_drivers()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'fleet', 'public'
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', x.id,
    'name', x.name,
    'email', x.email,
    'status', x.status,
    'organizationId', x.organization_id,
    'lastSignIn', u.last_sign_in_at
  ) ORDER BY x.name), '[]'::jsonb)
  FROM (
    SELECT id, name, email, status, organization_id
    FROM fleet.drivers
    WHERE organization_id IS NOT NULL
    ORDER BY name
    LIMIT 2000
  ) x
  LEFT JOIN auth.users u ON u.id::text = x.id;
$$;

REVOKE ALL ON FUNCTION public.fleet_admin_drivers() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_admin_drivers() TO service_role;
