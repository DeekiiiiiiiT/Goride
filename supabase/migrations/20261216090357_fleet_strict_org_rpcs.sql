-- Close the last "no company = visible to all" rule in the driver read RPCs.
-- A company caller passes its own p_org_id and must not count unstamped or legacy
-- placeholder rows. A platform caller with no company passes NULL and stays unscoped.
-- Follows the same KV switch as the edge functions: OFF (default/absent) keeps
-- today's behavior, ON refuses unstamped/placeholder rows. Safe to apply before
-- or after stamping; turning the switch off reverts these functions instantly.
-- Undo: restore the five function bodies from 20260320000000_baseline_prod_schema.sql
-- (four) and 20261214122659_roster_todays_trips_completed_only.sql (trip buckets).

-- Switch helper: OFF (default/absent) keeps today's no-company fallback; ON refuses
-- unstamped/placeholder rows for company callers. Reads the platform KV flag fresh
-- so turning the edge flag off is the instant rollback for these functions too.
CREATE OR REPLACE FUNCTION fleet.strict_org_isolation_enabled()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public', 'fleet'
AS $$
  SELECT COALESCE(
    (SELECT (value @> '{"enabled":true}'::jsonb)
       FROM kv_store_37f42386
      WHERE key = 'feature_flag:strict_org_isolation'
      LIMIT 1),
    false
  );
$$;
REVOKE ALL ON FUNCTION fleet.strict_org_isolation_enabled() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fleet.strict_org_isolation_enabled() TO service_role;

CREATE OR REPLACE FUNCTION "public"."fleet_fare_earnings_by_driver"("p_org_id" "text" DEFAULT NULL::"text", "p_today" "date" DEFAULT CURRENT_DATE, "p_month_start" "date" DEFAULT NULL::"date", "p_month_end" "date" DEFAULT NULL::"date") RETURNS TABLE("driver_id" "text", "lifetime_earnings" numeric, "monthly_earnings" numeric, "today_earnings" numeric, "lifetime_trip_count" bigint, "monthly_trip_count" bigint, "today_trip_count" bigint)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'ledger', 'public'
    AS $$
  WITH bounds AS (
    SELECT
      p_today AS today,
      COALESCE(
        p_month_start,
        date_trunc('month', p_today::timestamp)::date
      ) AS month_start,
      COALESCE(
        p_month_end,
        (date_trunc('month', p_today::timestamp) + interval '1 month' - interval '1 day')::date
      ) AS month_end
  ),
  fare AS (
    SELECT
      NULLIF(trim(COALESCE(e.metadata->>'driverId', '')), '') AS driver_id,
      e.organization_id::text AS organization_id,
      (e.effective_at AT TIME ZONE 'UTC')::date AS entry_date,
      COALESCE(
        NULLIF(e.metadata->>'grossAmount', '')::numeric,
        abs(e.amount_minor::numeric) / 100.0
      ) AS gross
    FROM ledger.entries e
    WHERE e.entry_type = 'fare_earning'
      AND e.product = ANY (ARRAY['roam_driver', 'roam_fleet'])
  )
  SELECT
    f.driver_id,
    ROUND(COALESCE(SUM(f.gross), 0)::numeric, 2) AS lifetime_earnings,
    ROUND(COALESCE(SUM(f.gross) FILTER (
      WHERE f.entry_date >= b.month_start AND f.entry_date <= b.month_end
    ), 0)::numeric, 2) AS monthly_earnings,
    ROUND(COALESCE(SUM(f.gross) FILTER (WHERE f.entry_date = b.today), 0)::numeric, 2) AS today_earnings,
    COUNT(*)::bigint AS lifetime_trip_count,
    COUNT(*) FILTER (
      WHERE f.entry_date >= b.month_start AND f.entry_date <= b.month_end
    )::bigint AS monthly_trip_count,
    COUNT(*) FILTER (WHERE f.entry_date = b.today)::bigint AS today_trip_count
  FROM fare f
  CROSS JOIN bounds b
  WHERE f.driver_id IS NOT NULL
    AND f.driver_id <> 'unknown'
    AND (
      p_org_id IS NULL
      OR f.organization_id = p_org_id
      OR (
        NOT (SELECT fleet.strict_org_isolation_enabled())
        AND (
          f.organization_id IS NULL
          OR lower(f.organization_id) = 'roam-default-org'
        )
      )
    )
  GROUP BY f.driver_id;
$$;

CREATE OR REPLACE FUNCTION "public"."fleet_operational_rollup_by_driver"("p_org_id" "text" DEFAULT NULL::"text", "p_from" "date" DEFAULT NULL::"date", "p_to" "date" DEFAULT NULL::"date") RETURNS TABLE("driver_id" "text", "trip_count" bigint, "completed_count" bigint, "cancelled_count" bigint, "distance_km" numeric, "duration_minutes" numeric, "rating_sum" numeric, "rating_count" bigint, "acceptance_rate" numeric, "cancellation_rate" numeric)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'ledger', 'public'
    AS $$
  SELECT
    d.driver_id,
    COALESCE(SUM(d.trip_count), 0)::bigint AS trip_count,
    COALESCE(SUM(d.completed_count), 0)::bigint AS completed_count,
    COALESCE(SUM(d.cancelled_count), 0)::bigint AS cancelled_count,
    ROUND(COALESCE(SUM(d.distance_km), 0)::numeric, 2) AS distance_km,
    ROUND(COALESCE(SUM(d.duration_minutes), 0)::numeric, 2) AS duration_minutes,
    ROUND(COALESCE(SUM(d.rating_sum), 0)::numeric, 2) AS rating_sum,
    COALESCE(SUM(d.rating_count), 0)::bigint AS rating_count,
    CASE
      WHEN SUM(d.completed_count) + SUM(d.cancelled_count) > 0
      THEN ROUND(
        (SUM(d.completed_count)::numeric /
          NULLIF(SUM(d.completed_count) + SUM(d.cancelled_count), 0)),
        4
      )
      ELSE NULL
    END AS acceptance_rate,
    CASE
      WHEN SUM(d.completed_count) + SUM(d.cancelled_count) > 0
      THEN ROUND(
        (SUM(d.cancelled_count)::numeric /
          NULLIF(SUM(d.completed_count) + SUM(d.cancelled_count), 0)),
        4
      )
      ELSE NULL
    END AS cancellation_rate
  FROM ledger.driver_operational_periods d
  WHERE (
    p_org_id IS NULL
    OR d.organization_id::text = p_org_id
    OR (NOT (SELECT fleet.strict_org_isolation_enabled()) AND d.organization_id IS NULL)
  )
    AND (p_from IS NULL OR d.period_end >= p_from)
    AND (p_to IS NULL OR d.period_anchor <= p_to)
  GROUP BY d.driver_id;
$$;

CREATE OR REPLACE FUNCTION "public"."fleet_period_earnings_by_driver"("p_org_id" "text" DEFAULT NULL::"text", "p_today" "date" DEFAULT CURRENT_DATE, "p_month_start" "date" DEFAULT NULL::"date", "p_month_end" "date" DEFAULT NULL::"date") RETURNS TABLE("driver_id" "text", "lifetime_earnings" numeric, "monthly_earnings" numeric, "lifetime_trip_count" bigint, "monthly_trip_count" bigint, "period_row_count" bigint)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'ledger', 'public'
    AS $$
  WITH bounds AS (
    SELECT
      COALESCE(
        p_month_start,
        date_trunc('month', p_today::timestamp)::date
      ) AS month_start,
      COALESCE(
        p_month_end,
        (date_trunc('month', p_today::timestamp) + interval '1 month' - interval '1 day')::date
      ) AS month_end
  )
  SELECT
    p.driver_id,
    ROUND(COALESCE(SUM(p.earnings_gross), 0)::numeric, 2) AS lifetime_earnings,
    ROUND(COALESCE(SUM(p.earnings_gross) FILTER (
      WHERE p.period_end >= b.month_start AND p.period_anchor <= b.month_end
    ), 0)::numeric, 2) AS monthly_earnings,
    COALESCE(SUM(p.trip_count), 0)::bigint AS lifetime_trip_count,
    COALESCE(SUM(p.trip_count) FILTER (
      WHERE p.period_end >= b.month_start AND p.period_anchor <= b.month_end
    ), 0)::bigint AS monthly_trip_count,
    COUNT(*)::bigint AS period_row_count
  FROM ledger.driver_financial_periods p
  CROSS JOIN bounds b
  WHERE p.driver_id IS NOT NULL
    AND trim(p.driver_id) <> ''
    AND (
      p_org_id IS NULL
      OR p.organization_id::text = p_org_id
      OR (
        NOT (SELECT fleet.strict_org_isolation_enabled())
        AND (
          p.organization_id IS NULL
          OR lower(p.organization_id::text) = 'roam-default-org'
        )
      )
    )
  GROUP BY p.driver_id;
$$;

CREATE OR REPLACE FUNCTION "public"."fleet_rebuild_operational_periods"("p_org_id" "text", "p_from" "date" DEFAULT NULL::"date", "p_to" "date" DEFAULT NULL::"date") RETURNS TABLE("weeks_upserted" bigint, "drivers_touched" bigint)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'ledger', 'fleet', 'public'
    AS $_$
DECLARE
  v_from date := COALESCE(p_from, (CURRENT_DATE - 400));
  v_to date := COALESCE(p_to, CURRENT_DATE);
  v_weeks bigint := 0;
  v_drivers bigint := 0;
BEGIN
  IF p_org_id IS NULL OR length(trim(p_org_id)) = 0 THEN
    RAISE EXCEPTION 'p_org_id required';
  END IF;

  WITH trip_norm AS (
    SELECT
      t.driver_id,
      COALESCE(
        t.date,
        CASE
          WHEN left(COALESCE(t.payload_json->>'date', ''), 10) ~ '^\d{4}-\d{2}-\d{2}$'
          THEN left(t.payload_json->>'date', 10)::date
          ELSE NULL
        END
      ) AS trip_date,
      lower(COALESCE(t.status, t.payload_json->>'status', '')) AS status_l,
      COALESCE(NULLIF(trim(COALESCE(t.platform, t.payload_json->>'platform', '')), ''), 'Other') AS platform,
      COALESCE(
        NULLIF(t.payload_json->>'distance', '')::numeric,
        NULLIF(t.payload_json->>'distanceKm', '')::numeric,
        NULLIF(t.payload_json->>'tripDistance', '')::numeric,
        0
      ) AS distance_km,
      COALESCE(
        NULLIF(t.payload_json->>'durationMinutes', '')::numeric,
        NULLIF(t.payload_json->>'duration', '')::numeric,
        NULLIF(t.payload_json->>'tripDuration', '')::numeric,
        0
      ) AS duration_minutes,
      COALESCE(
        NULLIF(t.payload_json->>'rating', '')::numeric,
        NULLIF(t.payload_json->>'driverRating', '')::numeric,
        0
      ) AS rating
    FROM fleet.trips t
    WHERE t.driver_id IS NOT NULL
      AND length(trim(t.driver_id)) > 0
      AND (
        t.organization_id = trim(p_org_id)
        OR (NOT (SELECT fleet.strict_org_isolation_enabled()) AND t.organization_id IS NULL)
      )
      AND COALESCE(
        t.date,
        CASE
          WHEN left(COALESCE(t.payload_json->>'date', ''), 10) ~ '^\d{4}-\d{2}-\d{2}$'
          THEN left(t.payload_json->>'date', 10)::date
          ELSE NULL
        END
      ) BETWEEN v_from AND v_to
  ),
  trip_week AS (
    SELECT
      driver_id,
      (date_trunc('week', trip_date::timestamp))::date AS period_anchor,
      ((date_trunc('week', trip_date::timestamp))::date + 6) AS period_end,
      status_l,
      platform,
      distance_km,
      duration_minutes,
      rating,
      CASE
        WHEN (status_l LIKE '%complet%' OR status_l = 'complete')
          AND status_l NOT LIKE '%cancel%'
        THEN true
        ELSE false
      END AS is_completed,
      (status_l LIKE '%cancel%') AS is_cancelled
    FROM trip_norm
    WHERE trip_date IS NOT NULL
  ),
  week_agg AS (
    SELECT
      driver_id,
      period_anchor,
      period_end,
      COUNT(*)::int AS trip_count,
      COUNT(*) FILTER (WHERE is_completed)::int AS completed_count,
      COUNT(*) FILTER (WHERE is_cancelled)::int AS cancelled_count,
      ROUND(SUM(distance_km)::numeric, 2) AS distance_km,
      ROUND(SUM(duration_minutes)::numeric, 2) AS duration_minutes,
      ROUND(SUM(CASE WHEN rating > 0 THEN rating ELSE 0 END)::numeric, 2) AS rating_sum,
      COUNT(*) FILTER (WHERE rating > 0)::int AS rating_count
    FROM trip_week
    GROUP BY driver_id, period_anchor, period_end
  ),
  platform_agg AS (
    SELECT
      driver_id,
      period_anchor,
      jsonb_object_agg(
        platform,
        jsonb_build_object(
          'trips', trips,
          'completed', completed,
          'cancelled', cancelled,
          'distanceKm', distance_km,
          'ratingSum', rating_sum,
          'ratingCount', rating_count
        )
      ) AS platform_breakdown
    FROM (
      SELECT
        driver_id,
        period_anchor,
        platform,
        COUNT(*)::int AS trips,
        COUNT(*) FILTER (WHERE is_completed)::int AS completed,
        COUNT(*) FILTER (WHERE is_cancelled)::int AS cancelled,
        ROUND(SUM(distance_km)::numeric, 2) AS distance_km,
        ROUND(SUM(CASE WHEN rating > 0 THEN rating ELSE 0 END)::numeric, 2) AS rating_sum,
        COUNT(*) FILTER (WHERE rating > 0)::int AS rating_count
      FROM trip_week
      GROUP BY driver_id, period_anchor, platform
    ) p
    GROUP BY driver_id, period_anchor
  ),
  upserted AS (
    INSERT INTO ledger.driver_operational_periods AS dop (
      organization_id,
      driver_id,
      period_anchor,
      period_end,
      timezone,
      trip_count,
      completed_count,
      cancelled_count,
      distance_km,
      duration_minutes,
      rating_sum,
      rating_count,
      acceptance_rate,
      cancellation_rate,
      platform_breakdown,
      projected_at,
      updated_at,
      projection_version
    )
    SELECT
      trim(p_org_id)::uuid,
      w.driver_id,
      w.period_anchor,
      w.period_end,
      'America/Jamaica',
      w.trip_count,
      w.completed_count,
      w.cancelled_count,
      w.distance_km,
      w.duration_minutes,
      w.rating_sum,
      w.rating_count,
      CASE
        WHEN (w.completed_count + w.cancelled_count) > 0
        THEN ROUND(
          w.completed_count::numeric / NULLIF(w.completed_count + w.cancelled_count, 0),
          4
        )
        ELSE NULL
      END,
      CASE
        WHEN (w.completed_count + w.cancelled_count) > 0
        THEN ROUND(
          w.cancelled_count::numeric / NULLIF(w.completed_count + w.cancelled_count, 0),
          4
        )
        ELSE NULL
      END,
      COALESCE(pa.platform_breakdown, '{}'::jsonb),
      now(),
      now(),
      1
    FROM week_agg w
    LEFT JOIN platform_agg pa
      ON pa.driver_id = w.driver_id AND pa.period_anchor = w.period_anchor
    ON CONFLICT (driver_id, period_anchor) DO UPDATE SET
      organization_id = EXCLUDED.organization_id,
      period_end = EXCLUDED.period_end,
      trip_count = EXCLUDED.trip_count,
      completed_count = EXCLUDED.completed_count,
      cancelled_count = EXCLUDED.cancelled_count,
      distance_km = EXCLUDED.distance_km,
      duration_minutes = EXCLUDED.duration_minutes,
      rating_sum = EXCLUDED.rating_sum,
      rating_count = EXCLUDED.rating_count,
      acceptance_rate = EXCLUDED.acceptance_rate,
      cancellation_rate = EXCLUDED.cancellation_rate,
      platform_breakdown = EXCLUDED.platform_breakdown,
      projected_at = EXCLUDED.projected_at,
      updated_at = EXCLUDED.updated_at,
      projection_version = EXCLUDED.projection_version
    RETURNING dop.driver_id
  )
  SELECT COUNT(*), COUNT(DISTINCT driver_id)
  INTO v_weeks, v_drivers
  FROM upserted;

  RETURN QUERY SELECT COALESCE(v_weeks, 0), COALESCE(v_drivers, 0);
END;
$_$;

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
      OR t.organization_id = p_org_id
      OR (
        NOT (SELECT fleet.strict_org_isolation_enabled())
        AND (
          t.organization_id IS NULL
          OR lower(t.organization_id) = 'roam-default-org'
        )
      )
    )
  GROUP BY NULLIF(trim(t.driver_id), '');
$function$;

REVOKE ALL ON FUNCTION public.fleet_fare_earnings_by_driver(text, date, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_fare_earnings_by_driver(text, date, date, date) TO service_role;
REVOKE ALL ON FUNCTION public.fleet_operational_rollup_by_driver(text, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_operational_rollup_by_driver(text, date, date) TO service_role;
REVOKE ALL ON FUNCTION public.fleet_period_earnings_by_driver(text, date, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_period_earnings_by_driver(text, date, date, date) TO service_role;
REVOKE ALL ON FUNCTION public.fleet_rebuild_operational_periods(text, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_rebuild_operational_periods(text, date, date) TO service_role;
REVOKE ALL ON FUNCTION public.fleet_trip_status_buckets_by_driver(text, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_trip_status_buckets_by_driver(text, date) TO service_role;
