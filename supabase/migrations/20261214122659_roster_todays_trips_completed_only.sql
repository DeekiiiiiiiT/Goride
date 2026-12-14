-- Drivers list: "today's trips" counts completed trips only, the same rule as total trips
-- (cancelled and still-processing rows are not trips the driver did). Same signature, so grants stay.
CREATE OR REPLACE FUNCTION public.fleet_trip_status_buckets_by_driver(p_org_id text DEFAULT NULL::text, p_today date DEFAULT CURRENT_DATE)
 RETURNS TABLE(driver_id text, total bigint, completed bigint, cancelled bigint, todays_trips bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'fleet', 'public'
AS $function$
  SELECT
    NULLIF(trim(t.driver_id), '') AS driver_id,
    COUNT(*)::bigint AS total,
    COUNT(*) FILTER (WHERE t.status = 'Completed')::bigint AS completed,
    COUNT(*) FILTER (WHERE t.status = 'Cancelled')::bigint AS cancelled,
    COUNT(*) FILTER (WHERE t.date = p_today AND t.status = 'Completed')::bigint AS todays_trips
  FROM fleet.trips t
  WHERE t.driver_id IS NOT NULL
    AND trim(t.driver_id) <> ''
    AND trim(t.driver_id) <> 'unknown'
    AND (
      p_org_id IS NULL
      OR t.organization_id IS NULL
      OR lower(t.organization_id) = 'roam-default-org'
      OR t.organization_id = p_org_id
    )
  GROUP BY NULLIF(trim(t.driver_id), '');
$function$;

-- Server only (same as production since r5_02): signed-out and signed-in app users cannot call it.
REVOKE ALL ON FUNCTION public.fleet_trip_status_buckets_by_driver(text, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_trip_status_buckets_by_driver(text, date) TO service_role;
