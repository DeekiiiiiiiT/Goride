-- A booklet that names two cars ("Tank/Roomy") is saved for the exact catalogue versions the owner confirmed.
--
-- 1. maintenance_manual.car_scope keeps that answer: how the versions were matched (print date / first edition / the
--    owner), the day used, the confirmed versions, the ones left out, who confirmed them and when. NULL for every other
--    book, so no existing book changes.
-- 2. mm_manual_covers_car, the one gate every write goes through, refuses a version the owner left out. Everything else
--    in the function is the live body word for word (20261203234339_mm_step4d_speed.sql). A version added to the
--    catalogue later is in neither list, so the book's own dates decide it, as for any other book.
--
-- Run this BEFORE the server code that reads the column goes live.

ALTER TABLE public.maintenance_manual ADD COLUMN IF NOT EXISTS car_scope jsonb;

ALTER TABLE public.maintenance_manual DROP CONSTRAINT IF EXISTS maintenance_manual_car_scope_shape;
ALTER TABLE public.maintenance_manual ADD CONSTRAINT maintenance_manual_car_scope_shape CHECK (
  car_scope IS NULL OR COALESCE(
    jsonb_typeof(car_scope -> 'confirmed') = 'array'
    AND car_scope -> 'confirmed' <> '[]'::jsonb
    AND jsonb_typeof(car_scope -> 'left_out') = 'array'
    AND car_scope ->> 'basis' IN ('print_date', 'first_edition', 'owner'), false)
);

COMMENT ON COLUMN public.maintenance_manual.car_scope IS
  'Two-name booklets only: the catalogue versions the owner confirmed and left out, and how they were matched. Never printed by the car maker.';

CREATE OR REPLACE FUNCTION public.mm_manual_covers_car(p_manual_id uuid, p_car_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  -- Claude R4d-04: PL/pgSQL, not SQL, so Postgres 17 plans it once per session instead of on every call.
  RETURN (
    -- NULL = the book covers the car; otherwise why not, in plain words.
    SELECT CASE
      WHEN m.id IS NULL THEN 'the manual was not found'
      WHEN vc.id IS NULL THEN 'the car was not found'
      -- A two-name booklet: the owner looked at this version and left it out.
      WHEN COALESCE((m.car_scope -> 'left_out') ? (vc.id::text), false)
        THEN 'you left this version out when you added the book'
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
    LEFT JOIN public.vehicle_platform p ON p.id = vc.platform_id
  );
END;
$function$;
