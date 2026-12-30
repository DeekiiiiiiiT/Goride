-- Vehicles on one ledger, steps 4, 6 and 7: each fact in one place, no new doubles, one set of counts.
-- docs/plans/vehicles-one-ledger.md
-- Undo: drop the triggers named vehicle_catalog_facts_out, catalog_spec_value_to_car and
--   vehicle_catalog_no_twin. Every changed car and spec row has its old values in platform_revision.
SET lock_timeout = '5s';

-- ---------------------------------------------------------------- 1. ten facts live in catalog_spec_value
-- The car keeps a copy for the apps that read it. The database fills the copy; a confirmed fact always wins
-- over what is typed on the car, and in this catalogue confirmed means the maker's manual.
CREATE OR REPLACE FUNCTION private.pump_grade(p_words text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $function$
  -- The manual's words in the grades sold at a Jamaican pump. '' = not a pump fuel. NULL = words not known, change nothing.
  SELECT CASE
    WHEN btrim(p_words) ~ '^[0-9]{2,3}$' THEN btrim(p_words)
    WHEN p_words ~* 'lpg|autogas|hydrogen|natural gas|gas business' THEN ''
    WHEN p_words ~* 'diesel|軽油' THEN 'Diesel'
    WHEN p_words ~* 'premium|high.?octane|ハイオク|octane number 9[58]' THEN '90'
    WHEN p_words ~* 'regular|レギュラー' THEN '87'
  END;
$function$;

CREATE OR REPLACE FUNCTION private.tyre_size_only(p_words text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $function$
  -- "205/60R16 92H" is the size 205/60R16. Words that are not a tyre size ("16 inch") give NULL.
  SELECT CASE WHEN btrim(p_words) ~ '^[0-9]{2,3}(/|R|\.)'
    THEN regexp_replace(btrim(p_words), '\s+[0-9]{2,3}(/[0-9]{2,3})?[A-Z]{1,2}(\s+LT)?$', '') END;
$function$;

CREATE OR REPLACE FUNCTION private.car_maker_facts(p_car uuid, p_tire_size text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH facts AS (
    SELECT s.spec_key,
           CASE
             WHEN s.spec_key = 'fuel_grade' THEN private.pump_grade(s.value)
             WHEN s.spec_key IN ('tire_size', 'front_tire_size', 'rear_tire_size') THEN private.tyre_size_only(s.value)
             WHEN s.spec_key IN ('engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity')
               THEN CASE WHEN s.value ~ '^[0-9]+(\.[0-9]+)?$' THEN s.value END
             ELSE s.value
           END AS v
    FROM public.catalog_spec_value s
    WHERE s.scope = 'variant' AND s.vehicle_catalog_id = p_car
      AND s.trust = 'confirmed'
      AND s.spec_key IN ('fuel_grade', 'tire_size', 'front_tire_size', 'rear_tire_size', 'front_brake_type',
                         'rear_brake_type', 'bolt_pattern', 'engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity')
  )
  SELECT coalesce((SELECT jsonb_object_agg(spec_key, nullif(v, '')) FROM facts WHERE v IS NOT NULL), '{}'::jsonb)
    -- The book lists several sizes and the car's size is none of them: the car's size was a guess.
    || CASE
      WHEN p_tire_size IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM facts WHERE spec_key = 'tire_size' AND v IS NOT NULL)
        AND EXISTS (SELECT 1 FROM public.vehicle_tyre t WHERE t.vehicle_catalog_id = p_car)
        AND NOT EXISTS (
          SELECT 1 FROM public.vehicle_tyre t
          WHERE t.vehicle_catalog_id = p_car
            AND private.tyre_size_only(t.size) = private.tyre_size_only(p_tire_size))
      THEN '{"tire_size": null}'::jsonb ELSE '{}'::jsonb END;
$function$;

DROP TRIGGER IF EXISTS vehicle_catalog_maker_facts ON public.vehicle_catalog;
DROP FUNCTION IF EXISTS private.vehicle_catalog_maker_facts();

-- A manual's fact is written or taken away: the car's copy follows.
CREATE OR REPLACE FUNCTION private.car_copy_refresh(p_car uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_old public.vehicle_catalog%ROWTYPE;
  v_new public.vehicle_catalog%ROWTYPE;
BEGIN
  SELECT * INTO v_old FROM public.vehicle_catalog WHERE id = p_car;
  IF NOT FOUND THEN RETURN false; END IF;
  v_new := jsonb_populate_record(v_old, private.car_maker_facts(p_car, v_old.tire_size));
  IF v_new IS NOT DISTINCT FROM v_old THEN RETURN false; END IF;
  BEGIN
    UPDATE public.vehicle_catalog SET
      fuel_grade = v_new.fuel_grade, tire_size = v_new.tire_size, front_tire_size = v_new.front_tire_size,
      rear_tire_size = v_new.rear_tire_size, front_brake_type = v_new.front_brake_type,
      rear_brake_type = v_new.rear_brake_type, bolt_pattern = v_new.bolt_pattern,
      engine_oil_capacity_l = v_new.engine_oil_capacity_l, coolant_capacity_l = v_new.coolant_capacity_l,
      fuel_tank_capacity = v_new.fuel_tank_capacity, updated_at = now()
    WHERE id = p_car;
  EXCEPTION WHEN unique_violation THEN
    -- With the maker's facts the car equals another car: a double for a person to join (Data quality lists it).
    RETURN false;
  END;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION private.catalog_spec_value_to_car()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_keys text[] := ARRAY['fuel_grade', 'tire_size', 'front_tire_size', 'rear_tire_size', 'front_brake_type',
    'rear_brake_type', 'bolt_pattern', 'engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity'];
BEGIN
  IF TG_OP <> 'DELETE' AND NEW.vehicle_catalog_id IS NOT NULL AND NEW.spec_key = ANY (v_keys) THEN
    IF NEW.trust = 'confirmed' THEN
      PERFORM private.car_copy_refresh(NEW.vehicle_catalog_id);
    ELSIF NEW.spec_key NOT IN ('engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity')
       OR NEW.value ~ '^[0-9]+(\.[0-9]+)?$' THEN
      -- Not confirmed yet, or a confirmation undone: the car shows this value as it is.
      BEGIN
        EXECUTE format('UPDATE public.vehicle_catalog SET %1$I = $1%2$s, updated_at = now() WHERE id = $2 AND %1$I IS DISTINCT FROM $1%2$s',
                       NEW.spec_key,
                       CASE WHEN NEW.spec_key IN ('engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity') THEN '::numeric' ELSE '' END)
          USING NEW.value, NEW.vehicle_catalog_id;
      EXCEPTION WHEN unique_violation THEN
        NULL;
      END;
    END IF;
  END IF;
  -- The fact was taken away: the copy must not keep it. A value put back in the same breath (an undo) stays.
  IF TG_OP = 'DELETE' AND OLD.vehicle_catalog_id IS NOT NULL AND OLD.spec_key = ANY (v_keys) THEN
    BEGIN
      EXECUTE format('UPDATE public.vehicle_catalog SET %1$I = NULL, updated_at = now() WHERE id = $1 AND %1$I::text IN ($2, $3)', OLD.spec_key)
        USING OLD.vehicle_catalog_id, OLD.value, CASE
          WHEN OLD.spec_key = 'fuel_grade' THEN private.pump_grade(OLD.value)
          WHEN OLD.spec_key LIKE '%tire_size' THEN private.tyre_size_only(OLD.value) ELSE OLD.value END;
    EXCEPTION WHEN unique_violation THEN
      NULL;
    END;
  END IF;
  RETURN NULL;
END;
$function$;

-- Undoing a manual approval puts the old value back and changes nothing else on the row. That old value is not the
-- maker's, so it must not keep the maker's name (it would then win over every correction). A real confirmation brings
-- its own time; two in one save (a page with two sizes) share it, so a row written in this same save is left alone.
CREATE OR REPLACE FUNCTION private.catalog_spec_value_undone()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF OLD.trust = 'confirmed' AND OLD.trust_route = 'maker_document' AND OLD.verified_at IS DISTINCT FROM now()
    AND to_jsonb(NEW) - 'value' = to_jsonb(OLD) - 'value' THEN
    NEW.trust := 'needs_checking';
    NEW.trust_route := NULL;
    NEW.trust_set_by := 'import';
    NEW.source_note := 'Put back when a manual''s value was undone';
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS catalog_spec_value_undone ON public.catalog_spec_value;
CREATE TRIGGER catalog_spec_value_undone
  BEFORE UPDATE OF value ON public.catalog_spec_value
  FOR EACH ROW EXECUTE FUNCTION private.catalog_spec_value_undone();

DROP TRIGGER IF EXISTS catalog_spec_value_to_car ON public.catalog_spec_value;
CREATE TRIGGER catalog_spec_value_to_car
  AFTER INSERT OR DELETE OR UPDATE OF value, trust, trust_route, vehicle_catalog_id ON public.catalog_spec_value
  FOR EACH ROW EXECUTE FUNCTION private.catalog_spec_value_to_car();

-- A person or a spreadsheet fills one of the ten on the car: it goes to the specs table as "needs checking".
-- Runs when the work is saved, from the car as it then stands, so a manual that writes both the car and its fact is
-- never mistaken for a person.
CREATE OR REPLACE FUNCTION private.vehicle_catalog_facts_out()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_car jsonb;
  v_key text;
  v_value text;
BEGIN
  -- A confirmed fact wins over what was typed on the car.
  PERFORM private.car_copy_refresh(NEW.id);
  SELECT to_jsonb(v) INTO v_car FROM public.vehicle_catalog v WHERE v.id = NEW.id;
  IF v_car IS NULL THEN RETURN NULL; END IF;
  FOREACH v_key IN ARRAY ARRAY['fuel_grade', 'tire_size', 'front_tire_size', 'rear_tire_size', 'front_brake_type',
    'rear_brake_type', 'bolt_pattern', 'engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity'] LOOP
    v_value := nullif(btrim(v_car ->> v_key), '');
    IF v_value IS NULL THEN
      DELETE FROM public.catalog_spec_value s
      WHERE s.scope = 'variant' AND s.vehicle_catalog_id = NEW.id AND s.spec_key = v_key AND s.trust = 'needs_checking';
    ELSE
      INSERT INTO public.catalog_spec_value AS s (spec_key, scope, vehicle_catalog_id, value, trust, trust_set_by, source_note)
      VALUES (v_key, 'variant', NEW.id, v_value, 'needs_checking', 'import', 'From the car record, not from a manual')
      ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant'
      DO UPDATE SET value = excluded.value, verified_at = now()
      WHERE s.trust = 'needs_checking' AND s.value IS DISTINCT FROM excluded.value;
    END IF;
  END LOOP;
  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS vehicle_catalog_facts_out ON public.vehicle_catalog;
CREATE CONSTRAINT TRIGGER vehicle_catalog_facts_out
  AFTER INSERT OR UPDATE OF fuel_grade, tire_size, front_tire_size, rear_tire_size, front_brake_type, rear_brake_type,
    bolt_pattern, engine_oil_capacity_l, coolant_capacity_l, fuel_tank_capacity
  ON public.vehicle_catalog
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION private.vehicle_catalog_facts_out();

-- Today's cars. Maker facts first, then the car's own values that the specs table never had.
DO $fill$
DECLARE
  r record;
BEGIN
  -- Four facts of the 2016 C-HR (ZYX10) book sit on the 2023 C-HR (ZYX20). They belong to the other car.
  DELETE FROM public.catalog_spec_value s
  WHERE s.vehicle_catalog_id = 'f237e804-0a17-4858-a0a4-2f6c08f9d05f'
    AND s.trust = 'confirmed' AND s.trust_route = 'maker_document'
    AND s.spec_key IN ('headlight_low_bulb', 'headlight_high_bulb', 'tire_size', 'hybrid_coolant_capacity_l')
    AND NOT EXISTS (
      SELECT 1 FROM public.maintenance_manual_spec_row_car c
      JOIN public.maintenance_manual_spec_row m ON m.id = c.spec_row_id AND m.status = 'active'
      WHERE c.vehicle_catalog_id = s.vehicle_catalog_id);

  -- The maker's book and both parts catalogues start this C-HR (ZYX10) in December 2016.
  UPDATE public.vehicle_catalog
  SET production_start_month = 12, updated_at = now()
  WHERE id = '27c521ae-0d0a-4d4e-8620-70c7194fde13'
    AND production_start_year = 2016 AND production_start_month = 11;

  FOR r IN
    SELECT DISTINCT x.id FROM (
      SELECT s.vehicle_catalog_id AS id FROM public.catalog_spec_value s
      WHERE s.scope = 'variant' AND s.trust = 'confirmed' AND s.trust_route = 'maker_document'
        AND s.spec_key IN ('fuel_grade', 'tire_size', 'front_tire_size', 'rear_tire_size', 'front_brake_type',
          'rear_brake_type', 'bolt_pattern', 'engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity')
      UNION
      SELECT t.vehicle_catalog_id FROM public.vehicle_tyre t
    ) x
  LOOP
    PERFORM private.car_copy_refresh(r.id);
  END LOOP;

  INSERT INTO public.catalog_spec_value (spec_key, scope, vehicle_catalog_id, value, trust, trust_set_by, source_note)
  SELECT f.key, 'variant', v.id, btrim(f.value), 'needs_checking', 'import', 'From the car record, not from a manual'
  FROM public.vehicle_catalog v
  CROSS JOIN LATERAL (VALUES
    ('fuel_grade', v.fuel_grade), ('tire_size', v.tire_size), ('front_tire_size', v.front_tire_size),
    ('rear_tire_size', v.rear_tire_size), ('front_brake_type', v.front_brake_type), ('rear_brake_type', v.rear_brake_type),
    ('bolt_pattern', v.bolt_pattern), ('engine_oil_capacity_l', v.engine_oil_capacity_l::text),
    ('coolant_capacity_l', v.coolant_capacity_l::text), ('fuel_tank_capacity', v.fuel_tank_capacity::text)
  ) AS f(key, value)
  WHERE nullif(btrim(f.value), '') IS NOT NULL AND v.merged_into_id IS NULL
  ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant' DO NOTHING;

  -- The specs table and the car held two different unconfirmed values: the specs table is the owner.
  UPDATE public.catalog_spec_value s SET value = s.value
  FROM public.vehicle_catalog v
  WHERE v.id = s.vehicle_catalog_id AND s.scope = 'variant' AND s.trust = 'needs_checking'
    AND s.spec_key IN ('tire_size', 'front_tire_size', 'rear_tire_size', 'front_brake_type', 'rear_brake_type', 'bolt_pattern')
    AND s.value IS DISTINCT FROM (to_jsonb(v) ->> s.spec_key);
END
$fill$;

-- Typing a spec by hand used to replace the manual's value and keep the manual's name on it. Now the manual is law.
DO $spec$
DECLARE
  v_def text;
BEGIN
  SELECT replace(pg_get_functiondef('public.save_catalog_spec(jsonb)'::regprocedure), chr(13), '') INTO v_def;
  IF v_def LIKE '%manual gives%' THEN RETURN; END IF;
  IF position('  IF v_id IS NULL THEN' in v_def) = 0 THEN RAISE EXCEPTION 'save_catalog_spec has changed'; END IF;
  IF position('        verified_at = now(),' in v_def) = 0 THEN RAISE EXCEPTION 'save_catalog_spec has changed'; END IF;
  -- Saving with a source link confirms the value, also when an unchecked one was already there.
  v_def := replace(v_def, '        verified_at = now(),', $add$        verified_at = now(),
        trust_route = CASE WHEN trust = 'confirmed' THEN trust_route END,
        trust_set_by = CASE WHEN trust = 'confirmed' THEN trust_set_by ELSE 'owner' END,
        trust = 'confirmed',$add$);
  EXECUTE replace(v_def, '  IF v_id IS NULL THEN', $add$  IF EXISTS (
    SELECT 1 FROM public.catalog_spec_value s
    WHERE s.id = v_id AND s.trust = 'confirmed' AND s.trust_route = 'maker_document' AND s.value IS DISTINCT FROM v_value
  ) THEN
    RAISE EXCEPTION 'The maker''s manual gives this for the % %: %. Correct it in Manuals.', v_src.make, v_src.model,
      (SELECT s.value FROM public.catalog_spec_value s WHERE s.id = v_id);
  END IF;

  IF v_id IS NULL THEN$add$);
END
$spec$;

-- The same for a maker's front and rear tyre: it confirms the row even when an unchecked one was there first.
DO $tyre$
DECLARE
  v_def text;
  v_set text := 'SET value = EXCLUDED.value, evidence_url = EXCLUDED.evidence_url, source_note = EXCLUDED.source_note';
  v_where text := 'WHERE public.catalog_spec_value.value IS DISTINCT FROM EXCLUDED.value;';
BEGIN
  SELECT replace(pg_get_functiondef('public.mm_manual_bulb_tyre_to_specs(uuid)'::regprocedure), chr(13), '') INTO v_def;
  IF v_def LIKE '%trust_route = EXCLUDED.trust_route%' THEN RETURN; END IF;
  IF position(v_set in v_def) = 0 OR position(v_where in v_def) = 0 THEN
    RAISE EXCEPTION 'mm_manual_bulb_tyre_to_specs has changed';
  END IF;
  v_def := replace(v_def, v_set, v_set || ', verified_at = now(), trust = EXCLUDED.trust, trust_route = EXCLUDED.trust_route');
  v_def := replace(v_def, v_where,
    'WHERE public.catalog_spec_value.value IS DISTINCT FROM EXCLUDED.value OR public.catalog_spec_value.trust = ''needs_checking'';');
  EXECUTE v_def;
END
$tyre$;

-- The two other ways a spec is saved with a source (a fluid page, a specs spreadsheet): the manual's value stays, any other
-- is confirmed. Undoing the import gives back how sure the old value was, too.
DO $others$
DECLARE
  v_def text;
  v_name text;
  v_old text;
  v_new text;
  v_n integer;
BEGIN
  FOR v_name, v_old, v_new IN VALUES
    ('public.save_self_serve_fluid_bundle(jsonb)', E'    ELSE\n      UPDATE public.catalog_spec_value\n',
      E'    ELSIF v_before->>''trust'' = ''confirmed'' AND v_before->>''trust_route'' = ''maker_document'' THEN\n      NULL; -- the manual is law\n    ELSE\n      UPDATE public.catalog_spec_value\n'),
    ('public.save_self_serve_fluid_bundle(jsonb)', E'          verified_at = now()\n      WHERE id = v_row_id;',
      E'          trust_route = CASE WHEN trust = ''confirmed'' THEN trust_route END,\n          trust_set_by = CASE WHEN trust = ''confirmed'' THEN trust_set_by ELSE ''owner'' END,\n          trust = CASE WHEN nullif(btrim(v_evidence), '''') IS NULL THEN trust ELSE ''confirmed'' END,\n          verified_at = now()\n      WHERE id = v_row_id;'),
    ('public.part_import_promote_car_specs(uuid,uuid)', E'      UPDATE public.catalog_spec_value\n',
      E'      IF v_before->>''trust'' = ''confirmed'' AND v_before->>''trust_route'' = ''maker_document'' THEN\n        CONTINUE; -- the manual is law\n      END IF;\n      UPDATE public.catalog_spec_value\n'),
    ('public.part_import_promote_car_specs(uuid,uuid)', E'          verified_at = now()\n      WHERE id = v_row_id;',
      E'          trust_route = CASE WHEN trust = ''confirmed'' THEN trust_route END,\n          trust_set_by = CASE WHEN trust = ''confirmed'' THEN trust_set_by ELSE ''import'' END,\n          trust = CASE WHEN nullif(btrim(v_src), '''') IS NULL THEN trust ELSE ''confirmed'' END,\n          verified_at = now()\n      WHERE id = v_row_id;'),
    ('UNDO', E'          verified_at = coalesce((c.before->>''verified_at'')::timestamptz, s.verified_at)\n',
      E'          verified_at = coalesce((c.before->>''verified_at'')::timestamptz, s.verified_at),\n          trust = coalesce(c.before->>''trust'', s.trust),\n          trust_route = CASE WHEN c.before ? ''trust'' THEN c.before->>''trust_route'' ELSE s.trust_route END,\n          trust_set_by = CASE WHEN c.before ? ''trust'' THEN c.before->>''trust_set_by'' ELSE s.trust_set_by END\n')
  LOOP
    SELECT count(*), max(replace(pg_get_functiondef(p.oid), chr(13), '')) INTO v_n, v_def
    FROM pg_proc p
    WHERE CASE WHEN v_name = 'UNDO' THEN p.proname = 'part_import_undo' AND p.pronamespace = 'public'::regnamespace
      ELSE p.oid = to_regprocedure(v_name) END;
    IF v_n <> 1 THEN RAISE EXCEPTION '% not found once (%)', v_name, v_n; END IF;
    CONTINUE WHEN position(v_new in v_def) > 0;
    IF (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) THEN
      RAISE EXCEPTION '% has changed', v_name;
    END IF;
    EXECUTE replace(v_def, v_old, v_new);
  END LOOP;
END
$others$;

-- ---------------------------------------------------------------- 2. the same car is never added twice
CREATE OR REPLACE FUNCTION private.vehicle_catalog_no_twin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.status IS DISTINCT FROM 'retired' AND EXISTS (
    SELECT 1 FROM public.vehicle_catalog v
    WHERE lower(btrim(v.make)) = lower(btrim(NEW.make)) AND lower(btrim(v.model)) = lower(btrim(NEW.model))
      AND v.status <> 'retired' AND v.merged_into_id IS NULL AND v.id IS DISTINCT FROM NEW.id
      AND private.car_twin_key(v) = private.car_twin_key(NEW)
  ) THEN
    RAISE EXCEPTION 'This car is already in the catalogue: % % %', NEW.make, NEW.model, coalesce(NEW.chassis_code, '')
      USING ERRCODE = 'unique_violation';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS vehicle_catalog_no_twin ON public.vehicle_catalog;
CREATE TRIGGER vehicle_catalog_no_twin
  BEFORE INSERT ON public.vehicle_catalog
  FOR EACH ROW EXECUTE FUNCTION private.vehicle_catalog_no_twin();

-- The doubles already here, for a person to look at.
CREATE TABLE IF NOT EXISTS public.catalog_not_same_car (
  car_a uuid NOT NULL REFERENCES public.vehicle_catalog(id) ON DELETE CASCADE,
  car_b uuid NOT NULL REFERENCES public.vehicle_catalog(id) ON DELETE CASCADE,
  decided_by uuid,
  decided_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (car_a, car_b),
  CHECK (car_a < car_b)
);
ALTER TABLE public.catalog_not_same_car ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.catalog_not_same_car FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.catalog_not_same_car TO service_role;

CREATE OR REPLACE FUNCTION public.catalog_doubles()
RETURNS TABLE (keep_id uuid, drop_id uuid, car text, details text, differs jsonb, keep_verified boolean, drop_verified boolean, drop_in_use boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH live AS MATERIALIZED (
    SELECT v.id, private.car_twin_key(v) AS k FROM public.vehicle_catalog v
    WHERE v.status <> 'retired' AND v.merged_into_id IS NULL
  ), ranked AS (
    SELECT v.*, l.k, ms.manual_status = 'verified' AS verified, private.vehicle_catalog_in_use(v.id) AS in_use,
           row_number() OVER (
             PARTITION BY l.k
             ORDER BY private.vehicle_catalog_in_use(v.id) DESC,
                      -- A Toyota hybrid engine code (…-FXE, …-FXS) on a petrol-only car is the wrong copy.
                      (coalesce(v.engine_code, '') ~* '-FX[A-Z]' AND v.powertrain = 'ice'),
                      (ms.manual_status = 'verified') DESC, v.created_at, v.id
           ) AS place
    FROM live l
    JOIN public.vehicle_catalog v ON v.id = l.id
    LEFT JOIN public.vehicle_manual_status ms ON ms.vehicle_catalog_id = v.id
    WHERE l.k IN (SELECT k FROM live GROUP BY k HAVING count(*) > 1)
  )
  SELECT a.id, b.id,
         concat_ws(' ', a.make, a.model, a.chassis_code),
         concat_ws(' · ', a.engine_code, a.drivetrain, a.transmission,
                   a.production_start_year || '–' || coalesce(a.production_end_year::text, 'now')),
         (SELECT coalesce(jsonb_object_agg(x.name, jsonb_build_array(x.va, x.vb)), '{}'::jsonb)
          FROM (VALUES
            ('Fuel', a.fuel_type, b.fuel_type),
            ('Fuel grade', a.fuel_grade, b.fuel_grade),
            ('Tyres', a.tire_size, b.tire_size),
            ('Engine size', a.engine_displacement_cc::text, b.engine_displacement_cc::text),
            ('Doors', a.doors::text, b.doors::text)
          ) AS x(name, va, vb)
          WHERE x.va IS DISTINCT FROM x.vb),
         coalesce(a.verified, false), coalesce(b.verified, false), b.in_use
  FROM ranked a
  JOIN ranked b ON b.k = a.k AND b.place > 1
  WHERE a.place = 1
    AND NOT EXISTS (
      SELECT 1 FROM public.catalog_not_same_car n
      WHERE n.car_a = least(a.id, b.id) AND n.car_b = greatest(a.id, b.id))
  ORDER BY 3, 4, b.id;
$function$;

CREATE OR REPLACE FUNCTION public.catalog_join_cars(p_keep uuid, p_drop uuid, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  k public.vehicle_catalog%ROWTYPE;
  d public.vehicle_catalog%ROWTYPE;
  v_moved jsonb;
  v_rows uuid[];
  v_fleet text[];
  v_plug uuid[];
  v_new_rows uuid[];
  v_facts jsonb;
BEGIN
  SELECT * INTO k FROM public.vehicle_catalog WHERE id = least(p_keep, p_drop) FOR UPDATE;
  SELECT * INTO d FROM public.vehicle_catalog WHERE id = greatest(p_keep, p_drop) FOR UPDATE;
  SELECT * INTO k FROM public.vehicle_catalog WHERE id = p_keep;
  SELECT * INTO d FROM public.vehicle_catalog WHERE id = p_drop;
  IF k.id IS NULL OR d.id IS NULL OR k.id = d.id
     OR k.status = 'retired' OR d.status = 'retired' OR k.merged_into_id IS NOT NULL OR d.merged_into_id IS NOT NULL THEN
    RAISE EXCEPTION 'One of these cars is no longer in the catalogue' USING ERRCODE = 'P0001';
  END IF;
  IF private.car_twin_key(k) <> private.car_twin_key(d) THEN
    RAISE EXCEPTION 'These two are no longer the same car' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.part_listing x WHERE x.vehicle_catalog_id = d.id)
     OR EXISTS (SELECT 1 FROM public.part_fitment x WHERE x.vehicle_catalog_id = d.id)
     OR EXISTS (SELECT 1 FROM public.vehicle_oe_number x WHERE x.vehicle_catalog_id = d.id)
     OR EXISTS (SELECT 1 FROM public.car_catalogue_page x WHERE x.vehicle_catalog_id = d.id)
     OR EXISTS (SELECT 1 FROM public.maintenance_task_templates x WHERE x.vehicle_catalog_id = d.id) THEN
    RAISE EXCEPTION 'Both cars have parts or schedules. They cannot be joined here' USING ERRCODE = 'P0001';
  END IF;

  -- First out of the lists: the kept car may take a fact that made the two differ, and both can't be live and equal.
  UPDATE public.vehicle_catalog
  SET merged_into_id = k.id, status = 'retired', status_reason = 'joined:' || d.status, retired_at = now(), updated_at = now(), updated_by = p_actor
  WHERE id = d.id;

  WITH m AS (
    UPDATE fleet.vehicles SET vehicle_catalog_id = k.id::text WHERE vehicle_catalog_uuid = d.id RETURNING id::text
  ) SELECT array_agg(id) INTO v_fleet FROM m;
  WITH m AS (
    UPDATE explorer.user_vehicle SET catalog_variant_id = k.id WHERE catalog_variant_id = d.id RETURNING id
  ) SELECT array_agg(id) INTO v_plug FROM m;
  -- What the manuals say about the dropped copy now speaks for the kept car. Undo needs to know what was new to it.
  SELECT array_agg(s.id) INTO v_new_rows FROM public.maintenance_manual_spec_row s
  WHERE d.id = ANY (s.version_ids) AND NOT (k.id = ANY (s.version_ids));
  SELECT jsonb_agg(jsonb_build_object('key', s.spec_key, 'value', s.value, 'before', to_jsonb(b))) INTO v_facts
  FROM public.catalog_spec_value s
  LEFT JOIN public.catalog_spec_value b ON b.scope = 'variant' AND b.vehicle_catalog_id = k.id AND b.spec_key = s.spec_key
  WHERE s.vehicle_catalog_id = d.id AND s.scope = 'variant' AND s.trust = 'confirmed'
    AND (b.id IS NULL OR b.trust = 'needs_checking');
  WITH m AS (
    UPDATE public.maintenance_manual_spec_row s
    SET version_ids = (SELECT array_agg(DISTINCT x) FROM unnest(array_append(array_remove(s.version_ids, d.id), k.id)) x)
    WHERE d.id = ANY (s.version_ids)
    RETURNING s.id
  ) SELECT array_agg(id) INTO v_rows FROM m;
  INSERT INTO public.catalog_spec_value (spec_key, scope, vehicle_catalog_id, value, evidence_url, verified_by, verified_at,
    trust, trust_route, trust_set_by, evidence_read_ids, source_note)
  SELECT s.spec_key, 'variant', k.id, s.value, s.evidence_url, s.verified_by, s.verified_at,
         s.trust, s.trust_route, s.trust_set_by, s.evidence_read_ids, s.source_note
  FROM public.catalog_spec_value s
  WHERE s.vehicle_catalog_id = d.id AND s.scope = 'variant' AND s.trust = 'confirmed'
  ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant'
  DO UPDATE SET value = excluded.value, evidence_url = excluded.evidence_url, trust = 'confirmed',
    trust_route = excluded.trust_route, trust_set_by = excluded.trust_set_by, source_note = excluded.source_note
  WHERE catalog_spec_value.trust = 'needs_checking';
  PERFORM private.car_copy_refresh(k.id);

  v_moved := jsonb_build_object('new_rows', coalesce(to_jsonb(v_new_rows), '[]'::jsonb), 'facts', coalesce(v_facts, '[]'::jsonb), 'into', k.id, 'fleet', coalesce(to_jsonb(v_fleet), '[]'::jsonb),
    'plug', coalesce(to_jsonb(v_plug), '[]'::jsonb), 'manual_rows', coalesce(to_jsonb(v_rows), '[]'::jsonb));
  INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  VALUES (p_actor, 'catalog_cars_joined', 'vehicle_catalog', d.id::text, to_jsonb(d), v_moved);
  RETURN v_moved;
END;
$function$;

CREATE OR REPLACE FUNCTION public.catalog_unjoin_car(p_drop uuid, p_actor uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v jsonb;
  v_keep uuid;
  f jsonb;
BEGIN
  SELECT a.after INTO v FROM public.dominion_audit_log a
  WHERE a.action = 'catalog_cars_joined' AND a.row_id = p_drop::text
  ORDER BY a.at DESC LIMIT 1;
  IF v IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.vehicle_catalog c WHERE c.id = p_drop AND c.merged_into_id = (v ->> 'into')::uuid AND c.status_reason LIKE 'joined:%'
  ) THEN
    RAISE EXCEPTION 'This car was not joined here' USING ERRCODE = 'P0001';
  END IF;
  v_keep := (v ->> 'into')::uuid;
  -- The kept car gives back what the join gave it, unless somebody changed it since.
  UPDATE public.maintenance_manual_spec_row
  SET version_ids = array_remove(version_ids, v_keep)
  WHERE id::text IN (SELECT jsonb_array_elements_text(coalesce(v -> 'new_rows', '[]'::jsonb)));
  FOR f IN SELECT * FROM jsonb_array_elements(coalesce(v -> 'facts', '[]'::jsonb)) LOOP
    IF jsonb_typeof(f -> 'before') = 'object' THEN
      UPDATE public.catalog_spec_value s
      SET value = f -> 'before' ->> 'value', trust = 'needs_checking', trust_route = NULL,
          trust_set_by = f -> 'before' ->> 'trust_set_by', evidence_url = f -> 'before' ->> 'evidence_url',
          source_note = f -> 'before' ->> 'source_note'
      WHERE s.scope = 'variant' AND s.vehicle_catalog_id = v_keep AND s.spec_key = f ->> 'key' AND s.value = f ->> 'value';
    ELSE
      DELETE FROM public.catalog_spec_value s
      WHERE s.scope = 'variant' AND s.vehicle_catalog_id = v_keep AND s.spec_key = f ->> 'key' AND s.value = f ->> 'value';
    END IF;
  END LOOP;
  UPDATE public.vehicle_catalog
  SET merged_into_id = NULL, status = coalesce(nullif(split_part(status_reason, ':', 2), ''), 'active'), status_reason = NULL,
      retired_at = NULL, updated_at = now(), updated_by = p_actor
  WHERE id = p_drop;
  UPDATE fleet.vehicles SET vehicle_catalog_id = p_drop::text
  WHERE vehicle_catalog_uuid = v_keep AND id::text IN (SELECT jsonb_array_elements_text(v -> 'fleet'));
  UPDATE explorer.user_vehicle SET catalog_variant_id = p_drop
  WHERE catalog_variant_id = v_keep AND id::text IN (SELECT jsonb_array_elements_text(v -> 'plug'));
  UPDATE public.maintenance_manual_spec_row
  SET version_ids = array_append(version_ids, p_drop)
  WHERE id::text IN (SELECT jsonb_array_elements_text(v -> 'manual_rows')) AND NOT (p_drop = ANY (version_ids));
  INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  VALUES (p_actor, 'catalog_cars_unjoined', 'vehicle_catalog', p_drop::text, v, NULL);
END;
$function$;

-- A car with a frame code and no platform joins the platform of that code.
DO $platforms$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT id FROM public.vehicle_catalog_live WHERE platform_id IS NULL AND nullif(btrim(chassis_code), '') IS NOT NULL LOOP
    PERFORM public.apply_vehicle_catalog_links(r.id);
  END LOOP;
END
$platforms$;

-- ---------------------------------------------------------------- 3. one set of counts, honest score
CREATE OR REPLACE FUNCTION public.vehicle_section_counts()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH s AS MATERIALIZED (
    SELECT v.id, lower(btrim(v.make)) || '|' || lower(btrim(v.model)) AS model_key, v.platform_id, v.status_reason,
           nullif(btrim(v.chassis_code), '') AS frame, ms.manual_status
    FROM public.vehicle_catalog_live v
    JOIN public.vehicle_manual_status ms ON ms.vehicle_catalog_id = v.id
  )
  SELECT jsonb_build_object(
    'cars', (SELECT count(*) FROM s),
    'models', (SELECT count(DISTINCT model_key) FROM s),
    'verified', (SELECT count(*) FROM s WHERE manual_status = 'verified'),
    'otherYears', (SELECT count(*) FROM s WHERE manual_status = 'other_years'),
    'noManual', (SELECT count(*) FROM s WHERE manual_status = 'none'),
    'forAPerson', (SELECT count(*) FROM s WHERE status_reason = 'placeholder_in_use'),
    'hidden', (SELECT count(*) FROM public.vehicle_catalog WHERE status = 'retired' AND status_reason LIKE 'placeholder_hidden:%'),
    'noPlatform', (SELECT count(*) FROM s WHERE platform_id IS NULL),
    'noFrameCode', (SELECT count(*) FROM s WHERE frame IS NULL),
    'doubles', (SELECT count(*) FROM public.catalog_doubles()),
    'manuals', (SELECT count(*) FROM public.maintenance_manual WHERE status = 'checked'),
    'carsWithParts', (SELECT count(DISTINCT l.vehicle_catalog_id) FROM public.part_listing l JOIN s ON s.id = l.vehicle_catalog_id),
    'partsOnFile', (SELECT count(*) FROM public.part_master WHERE catalog_decision IS DISTINCT FROM 'rejected'),
    'updating', (SELECT count(*) FROM public.catalog_sync_job WHERE waiting),
    'updateFailed', (SELECT count(*) FROM public.catalog_sync_job WHERE waiting AND attempts >= 3)
  );
$function$;

-- The two older counts of the same things use the same cars.
DO $counts$
DECLARE
  v_def text;
  v_new text;
BEGIN
  SELECT replace(pg_get_functiondef('public.admin_parts_overview()'::regprocedure), chr(13), '') INTO v_def;
  v_new := replace(v_def, 'SELECT count(DISTINCT vehicle_catalog_id) FROM public.part_listing',
    'SELECT count(DISTINCT l.vehicle_catalog_id) FROM public.part_listing l JOIN public.vehicle_catalog_live v ON v.id = l.vehicle_catalog_id');
  EXECUTE v_new;

  -- Vehicles scored 100 because only a missing make or model counted. A car no manual backs is not checked data.
  SELECT replace(pg_get_functiondef('fleet.score_master_data()'::regprocedure), chr(13), '') INTO v_def;
  v_new := replace(v_def, 'execute ''select count(*) from public.vehicle_catalog'' into total;',
    'execute ''select count(*) from public.vehicle_manual_status'' into total;');
  v_new := replace(v_new, 'execute ''select count(*) from public.vehicle_catalog where make is null or model is null'' into failing;',
    'execute ''select count(*) from public.vehicle_manual_status where manual_status <> ''''verified'''''' into failing;');
  v_new := replace(v_new, 'values (''vehicles'', score, failing, now(), note)',
    'values (''vehicles'', score, failing, now(), coalesce(note, case when failing > 0 then failing || '' cars have no manual yet'' end))');
  IF v_new NOT LIKE '%vehicle_manual_status where%' OR v_new NOT LIKE '%cars have no manual yet%' THEN
    RAISE EXCEPTION 'score_master_data was not changed: its vehicle lines have moved';
  END IF;
  EXECUTE v_new;
END
$counts$;

REVOKE ALL ON FUNCTION private.pump_grade(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.tyre_size_only(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.car_maker_facts(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.car_copy_refresh(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.catalog_spec_value_to_car() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.vehicle_catalog_facts_out() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.vehicle_catalog_no_twin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.catalog_doubles() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.catalog_join_cars(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.catalog_unjoin_car(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.vehicle_section_counts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalog_doubles() TO service_role;
GRANT EXECUTE ON FUNCTION public.catalog_join_cars(uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.catalog_unjoin_car(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.vehicle_section_counts() TO service_role;

NOTIFY pgrst, 'reload schema';
