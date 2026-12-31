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
