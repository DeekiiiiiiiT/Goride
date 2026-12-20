-- Find parts home: one line per maker + model, added up in the database.
-- Replaces the edge function reading every vehicle_catalog row and then asking variant_parts_readiness about
-- each car in batches of 500 ids (8-10 s and a 500 on live with 3,180 cars, 20 Dec 2026).
-- The answer is one row per model, so its size follows the model list, not the number of cars or parts.
-- It returns ONE json value (an array of lines), not a set of rows: the API hands back at most 1,000 rows per
-- answer, and live already has 1,234 models.
CREATE OR REPLACE FUNCTION public.find_parts_car_lines()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO 'public'
AS $fn$
  SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.sort_make, l.sort_model), '[]'::jsonb)
  FROM (
    SELECT
      lower(btrim(v.make)) AS sort_make,
      lower(btrim(v.model)) AS sort_model,
      min(btrim(v.make)) AS make,
      min(btrim(v.model)) AS model,
      min(nullif(v.production_start_year, 0))::integer AS year_from,
      max(nullif(v.production_end_year, 0))::integer AS year_to,
      bool_or(nullif(v.production_start_year, 0) IS NOT NULL AND nullif(v.production_end_year, 0) IS NULL) AS ongoing,
      count(*)::integer AS versions,
      coalesce(
        array_agg(DISTINCT v.chassis_code ORDER BY v.chassis_code) FILTER (WHERE nullif(btrim(v.chassis_code), '') IS NOT NULL),
        '{}'::text[]
      ) AS frames,
      bool_or(coalesce(r.components_ready, 0) > 0) AS has_parts
    FROM public.vehicle_catalog v
    LEFT JOIN public.variant_parts_readiness r ON r.variant_id = v.id
    WHERE nullif(btrim(v.make), '') IS NOT NULL
      AND nullif(btrim(v.model), '') IS NOT NULL
    GROUP BY lower(btrim(v.make)), lower(btrim(v.model))
  ) l;
$fn$;

COMMENT ON FUNCTION public.find_parts_car_lines() IS
  'Dominion Find parts home: one row per maker + model with years, versions, frame codes and whether any version has parts. Read by the staff-only vehicle-options?cars=1 route (service role).';

REVOKE ALL ON FUNCTION public.find_parts_car_lines() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.find_parts_car_lines() TO service_role;
