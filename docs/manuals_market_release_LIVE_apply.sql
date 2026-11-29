-- PASTE INTO THE SUPABASE SQL EDITOR (project csfllzzastacofsvcdsc), all at once. 29 Nov 2026.
-- Manuals one plan, step 7 — the market release: 396 cars proven Japanese by their model code; a book only fills
-- proven cars of its own market; the owner answers once for cars with no proven market.
-- Tested on live in a rolled-back transaction: 0 of 162 rule/car pairs changed (the 3 Roomy schedule cars stay).
-- Paste, THEN deploy fleet-ops + maintenance-manual-worker right after (same sitting).

-- Manuals one plan — step 7, the market release (docs/catalogue-market-design.md §8 migrations 1–3, §10 Release A).
-- 29 Nov 2026. Ships as ONE paste with the fleet-ops + maintenance-manual-worker deploy that turns the gate on in
-- the placement rule: the gate without the backfill would cut the three Roomy cars off their 27 schedule rules.
--
-- 1. A car's market is one of the seven codes; one row per market (identity index gains market); an index to find a
--    family's cars of one market.
-- 2. Backfill: a Japanese type-designation prefix on full_model_code proves a Japanese build (396 cars at 01:17 UTC).
--    Nothing else is used as evidence. A re-run only touches rows still without a market.
-- 3. The one gate (mm_manual_covers_car) now also needs the car's PROVEN market to be the book's market. Unknown is
--    never "some market": an unproven car is never filled; the owner answers once per family (mm_set_cars_market).
-- 4. mm_market_rank: the seven codes. After the gate it only breaks ties between books of the same market.
-- 5. mm_set_cars_market: the owner's one answer for cars whose market is not proven — never overwrites a market
--    that is already set, records who/when/why on the car and in dominion_audit_log.

-- 1 ----------------------------------------------------------------------------------------------------------------
ALTER TABLE public.vehicle_catalog DROP CONSTRAINT IF EXISTS vehicle_catalog_market_check;
ALTER TABLE public.vehicle_catalog
  ADD CONSTRAINT vehicle_catalog_market_check
  CHECK (market IS NULL OR market IN ('JP', 'EU', 'US', 'GCC', 'AU', 'GEN', 'JM'));

CREATE INDEX IF NOT EXISTS vehicle_catalog_market_platform_idx
  ON public.vehicle_catalog (platform_id, market) WHERE market IS NOT NULL;

DROP INDEX IF EXISTS public.idx_vehicle_catalog_variant_identity;
CREATE UNIQUE INDEX idx_vehicle_catalog_variant_identity ON public.vehicle_catalog USING btree (
  lower(TRIM(BOTH FROM make)), lower(TRIM(BOTH FROM model)), lower(COALESCE(trim_series, ''::text)),
  lower(COALESCE(full_model_code, ''::text)), lower(COALESCE(catalog_trim, ''::text)),
  lower(COALESCE(emissions_prefix, ''::text)), lower(COALESCE(trim_suffix_code, ''::text)),
  lower(COALESCE(chassis_code, ''::text)), lower(COALESCE(engine_code, ''::text)),
  lower(COALESCE(engine_type, ''::text)), production_start_year,
  COALESCE((production_start_month)::integer, 1), COALESCE(production_end_year, 9999),
  COALESCE((production_end_month)::integer, 12), lower(COALESCE(drivetrain, ''::text)),
  lower(COALESCE(fuel_type, ''::text)), lower(COALESCE(fuel_category, ''::text)), lower(COALESCE(fuel_grade, ''::text)),
  lower(COALESCE(transmission, ''::text)), lower(COALESCE(vehicle_class, 'car'::text)),
  lower(COALESCE(final_drive, ''::text)), lower(COALESCE(starter_type, ''::text)),
  lower(COALESCE(front_tire_size, ''::text)), lower(COALESCE(rear_tire_size, ''::text)),
  lower(COALESCE(front_brake_type, ''::text)), lower(COALESCE(rear_brake_type, ''::text)),
  lower(COALESCE(market, ''::text))
);

-- 2 ----------------------------------------------------------------------------------------------------------------
UPDATE public.vehicle_catalog vc
SET market = 'JP',
    market_source = 'jp_type_code',
    market_evidence = substring(upper(btrim(vc.full_model_code)) FROM '^([0-9A-Z]{1,3})-') || '- on the model code',
    market_set_at = now()
WHERE vc.market IS NULL
  AND upper(btrim(vc.full_model_code)) ~ '^(E|M|GF|GH|TA|UA|CBA|ABA|DBA|DAA|ZAA|LA|LDA|3BA|4BA|5BA|6BA|7BA|5AA|6AA|KK|PB|PDG|SDG|KC|KS)-';

-- 3 ----------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mm_manual_covers_car(p_manual_id uuid, p_car_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- NULL = the book covers the car; otherwise why not, in plain words.
  SELECT CASE
    WHEN m.id IS NULL THEN 'the manual was not found'
    WHEN vc.id IS NULL THEN 'the car was not found'
    WHEN m.make IS NOT NULL
         AND NOT (lower(btrim(vc.make)) = lower(btrim(m.make)) AND lower(btrim(vc.model)) = lower(btrim(m.model)))
      THEN 'it is another model'
    WHEN m.make IS NULL
         AND NOT (vc.platform_id = m.platform_id OR p.parent_id = m.platform_id
                  OR vc.platform_id = ANY (m.extra_platform_ids) OR p.parent_id = ANY (m.extra_platform_ids))
      THEN 'it is not in the book''s families'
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
$$;

REVOKE ALL ON FUNCTION public.mm_manual_covers_car(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_manual_covers_car(uuid, uuid) TO service_role;

-- 4 ----------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mm_market_rank(p_market text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $function$
  -- A display / tie-break order only: the gate already keeps every rule to its own market.
  SELECT CASE upper(btrim(coalesce(p_market, '')))
    WHEN 'JP' THEN 1
    WHEN 'JM' THEN 2
    WHEN 'GEN' THEN 3
    WHEN 'EU' THEN 4
    WHEN 'US' THEN 5
    WHEN 'GCC' THEN 6
    WHEN 'AU' THEN 7
    ELSE 9
  END;
$function$;

-- 5 ----------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mm_set_cars_market(p_car_ids uuid[], p_market text, p_actor uuid, p_reason text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_market text := upper(btrim(COALESCE(p_market, '')));
  v_reason text := left(btrim(COALESCE(p_reason, '')), 300);
  v_car public.vehicle_catalog%ROWTYPE;
  v_done integer := 0;
BEGIN
  IF v_market NOT IN ('JP', 'EU', 'US', 'GCC', 'AU', 'GEN', 'JM') THEN
    RAISE EXCEPTION 'choose one of the seven markets';
  END IF;
  FOR v_car IN
    SELECT * FROM public.vehicle_catalog vc
    WHERE vc.id = ANY (COALESCE(p_car_ids, ARRAY[]::uuid[]))
      -- Never overwrite a market that is already proven or answered.
      AND NULLIF(btrim(vc.market), '') IS NULL
    FOR UPDATE
  LOOP
    UPDATE public.vehicle_catalog
    SET market = v_market,
        market_source = 'owner',
        market_evidence = NULLIF(v_reason, ''),
        market_set_by = p_actor,
        market_set_at = now(),
        updated_at = now()
    WHERE id = v_car.id;
    INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    VALUES (p_actor, 'catalog_market_set', 'vehicle_catalog', v_car.id::text,
            jsonb_build_object('market', v_car.market),
            jsonb_build_object('market', v_market, 'market_source', 'owner', 'why', NULLIF(v_reason, '')));
    v_done := v_done + 1;
  END LOOP;
  RETURN v_done;
END;
$function$;

REVOKE ALL ON FUNCTION public.mm_set_cars_market(uuid[], text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_set_cars_market(uuid[], text, uuid, text) TO service_role;

-- Check: expect JP | jp_type_code | 396
SELECT market, market_source, count(*) FROM public.vehicle_catalog WHERE market IS NOT NULL GROUP BY 1, 2;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261129011708', 'mm_market_release') ON CONFLICT (version) DO NOTHING;
