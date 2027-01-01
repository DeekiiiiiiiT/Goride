-- A Japanese type code (DBA-RB3) proves the car was sold in Japan. That was worked out once, for the cars there at the time,
-- so every car added since had no market and no manual could be put on it. The database now does it for every new car.
CREATE OR REPLACE FUNCTION private.market_from_model_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  -- Same list as JP_TYPE_PREFIXES in manualPlacement.ts.
  v_prefix text := substring(upper(btrim(NEW.full_model_code)) FROM
    '^(E|M|GF|GH|TA|UA|CBA|ABA|DBA|DAA|DLA|ZAA|ZBA|LA|LDA|3BA|4BA|5BA|6BA|7BA|5AA|6AA|5LA|6LA|XBU|KK|PB|PDG|SDG|KC|KS)-');
BEGIN
  -- "Don't know" is an answer too: what the owner said is never worked out again.
  IF NEW.market_source = 'owner' THEN
    RETURN NEW;
  END IF;
  -- A market that came from the old code goes when the code is corrected.
  IF TG_OP = 'UPDATE' AND NEW.market_source = 'jp_type_code' AND OLD.market_source = 'jp_type_code'
     AND NEW.full_model_code IS DISTINCT FROM OLD.full_model_code THEN
    NEW.market := NULL;
    NEW.market_source := NULL;
    NEW.market_evidence := NULL;
    NEW.market_set_at := NULL;
    NEW.market_set_by := NULL;
  END IF;
  IF NEW.market IS NULL AND v_prefix IS NOT NULL THEN
    NEW.market := 'JP';
    NEW.market_source := 'jp_type_code';
    NEW.market_evidence := v_prefix || '- on the model code';
    NEW.market_set_at := now();
    NEW.market_set_by := NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.market_from_model_code() FROM PUBLIC, anon, authenticated;

-- Runs before vehicle_catalog_no_twin (triggers run in name order), so a twin is judged with its market filled in.
DROP TRIGGER IF EXISTS vehicle_catalog_market_from_code ON public.vehicle_catalog;
CREATE TRIGGER vehicle_catalog_market_from_code
  BEFORE INSERT OR UPDATE OF full_model_code, market ON public.vehicle_catalog
  FOR EACH ROW EXECUTE FUNCTION private.market_from_model_code();

-- A code typed in on its own can now bring a market with it, so it asks for the car's manuals again as well.
DROP TRIGGER IF EXISTS mm_queue_car_match ON public.vehicle_catalog;
CREATE TRIGGER mm_queue_car_match
  AFTER INSERT OR UPDATE OF make, model, market, full_model_code, engine_code, engine_type, drivetrain, transmission, catalog_trim,
    production_start_year, production_start_month, production_end_year, production_end_month, platform_id ON public.vehicle_catalog
  FOR EACH ROW EXECUTE FUNCTION private.mm_queue_car_match();

-- Cars already here with such a code and no market get theirs now (the trigger fills it in).
UPDATE public.vehicle_catalog
SET full_model_code = full_model_code
WHERE market IS NULL AND market_source IS DISTINCT FROM 'owner' AND full_model_code ~ '^\s*[0-9A-Za-z]{1,3}-';
