-- BU-ENG-71 — paste this whole file into the Supabase SQL editor, once (project csfllzzastacofsvcdsc).
-- Same SQL as supabase/migrations/20261202011430_mm_covers_car_code_gate_null.sql, plus the logbook line at the end.

-- BU-ENG-71: mm_manual_covers_car's 型式 gate never closed for a car whose family has no parent.
--
-- The gate was NOT (code matches OR vc.platform_id = m.platform_id OR p.parent_id = m.platform_id OR …). For a car
-- whose family has no parent, p.parent_id = m.platform_id is NULL, so the whole OR is NULL when nothing else matches,
-- NOT NULL is NULL, and CASE skips the branch: the book "covered" a car of another 型式. Found 2 Dec 2026 on the
-- GR Yaris trial (the 2022 book, 型式 MXPA12 / GXPA16, covered the Yaris MXPA10).
-- The worker's own check (manual_placement.ts, "other-car") was right, so no value was placed on a wrong car
-- (re-counted live: 0 links). This makes the database check agree with it. Only the 型式 OR changes: each family test
-- is now COALESCE(…, false).

CREATE OR REPLACE FUNCTION public.mm_manual_covers_car(p_manual_id uuid, p_car_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- NULL = the book covers the car; otherwise why not, in plain words.
  SELECT CASE
    WHEN m.id IS NULL THEN 'the manual was not found'
    WHEN vc.id IS NULL THEN 'the car was not found'
    WHEN m.make IS NOT NULL
         AND NOT (lower(btrim(vc.make)) = lower(btrim(m.make)) AND private.mm_same_book_model(m.model, m.models, vc.model))
      THEN 'it is another model'
    WHEN m.make IS NULL
         AND NOT (vc.platform_id = m.platform_id OR p.parent_id = m.platform_id
                  OR vc.platform_id = ANY (m.extra_platform_ids) OR p.parent_id = ANY (m.extra_platform_ids))
      THEN 'it is not in the book''s families'
    -- BU-ENG-41: the powertrain the book proves from its own words. fuel_type cannot tell a PHEV from an HEV, so the
    -- book's proved powertrain is the gate and the car's derived column is the fact.
    WHEN m.powertrain IS NOT NULL AND vc.powertrain IS DISTINCT FROM m.powertrain
      THEN 'the book is for a ' || m.powertrain || ' car, and this car is '
           || COALESCE(NULLIF(btrim(vc.powertrain), ''), 'not derived yet')
    -- BU-ENG-41: the 型式 codes the book prints. Its own cars are the ones carrying one of those codes, or the cars of
    -- the families it is linked to. A book that prints no 型式 table keeps today's rule.
    -- BU-ENG-71: every family test is COALESCE(…, false), so a car with no parent family cannot make the gate NULL.
    WHEN COALESCE(cardinality(m.model_codes), 0) > 0
         AND NOT (
           regexp_replace(upper(COALESCE(vc.chassis_code, '')), '[^A-Z0-9]', '', 'g')
             = ANY (ARRAY(SELECT regexp_replace(upper(x), '[^A-Z0-9]', '', 'g') FROM unnest(m.model_codes) x))
           OR COALESCE(vc.platform_id = m.platform_id, false)
           OR COALESCE(p.parent_id = m.platform_id, false)
           OR COALESCE(vc.platform_id = ANY (m.extra_platform_ids), false)
           OR COALESCE(p.parent_id = ANY (m.extra_platform_ids), false)
         )
      THEN 'the book prints the 型式 ' || array_to_string(m.model_codes, ', ') || ', and this car is not one of them'
    WHEN m.year_from IS NOT NULL AND NOT (
          (COALESCE(vc.production_start_year, 0) * 12 + COALESCE(vc.production_start_month, 1))
            <= (COALESCE(m.year_to, 9999) * 12 + COALESCE(m.month_to, 12))
          AND (COALESCE(vc.production_end_year, 9999) * 12 + COALESCE(vc.production_end_month, 12))
            >= (m.year_from * 12 + COALESCE(m.month_from, 1)))
      THEN 'it was built outside the book''s dates'
    WHEN COALESCE(cardinality(m.engine_codes), 0) > 0
         AND NOT (regexp_replace(lower(COALESCE(vc.engine_code, '')), '[^a-z0-9]', '', 'g')
                  = ANY (ARRAY(SELECT regexp_replace(lower(e), '[^a-z0-9]', '', 'g') FROM unnest(m.engine_codes) e)))
      THEN 'the book is for the ' || array_to_string(m.engine_codes, ', ') || ', and this car has '
           || COALESCE(NULLIF(btrim(vc.engine_code), ''), 'no engine on record')
    -- The market gate (market design §4): only a car whose market is proven, and only the book's own market.
    WHEN NULLIF(btrim(vc.market), '') IS NULL
      THEN 'the car''s market is not proven yet'
    WHEN upper(btrim(vc.market)) <> upper(btrim(COALESCE(m.market, '')))
      THEN 'the book is for ' || COALESCE(m.market, 'an unknown market') || ' cars, and this car is ' || vc.market
    ELSE NULL
  END
  FROM (SELECT 1) one
  LEFT JOIN public.maintenance_manual m ON m.id = p_manual_id
  LEFT JOIN public.vehicle_catalog vc ON vc.id = p_car_id
  LEFT JOIN public.vehicle_platform p ON p.id = vc.platform_id;
$function$;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261202011430', 'mm_covers_car_code_gate_null') ON CONFLICT (version) DO NOTHING;
