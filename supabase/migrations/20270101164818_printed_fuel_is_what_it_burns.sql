-- A manual prints ガソリン (petrol) beside a hybrid's engine: what it burns, not what kind of car it is. Roam took it for
-- "not a hybrid", missed the hybrid already in the catalogue and added a petrol copy its own book then refused.
-- Also here: a car stays in sight while its book is read again, and NO4C in a table is the book's N04C.

CREATE OR REPLACE FUNCTION private.mm_book_row_fuel(p_word text, p_engine text, p_powertrain text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  -- The fuel word of a 型式 row, read with the book and the engine beside it.
  SELECT CASE
    WHEN w.word = 'Petrol' AND p_powertrain = 'phev' THEN 'Plug-in Hybrid'
    WHEN w.word = 'Petrol' AND p_powertrain = 'hev' THEN 'Hybrid'
    WHEN w.word = 'Diesel' AND p_powertrain IN ('hev', 'phev') THEN 'Hybrid(diesel)'
    -- A book for petrol and hybrid cars together: Toyota's hybrid engines end in FXE / FXS.
    WHEN w.word = 'Petrol' AND COALESCE(p_powertrain, '') = '' AND p_engine ~* '[0-9][A-Z]{1,2}-?FX[A-Z]$' THEN 'Hybrid'
    ELSE w.word
  END
  FROM (SELECT private.mm_book_fuel_word(p_word) AS word) w;
$function$;

CREATE OR REPLACE FUNCTION private.mm_catalogue_fuel_type(p_word text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  -- The catalogue's own fuel_type for a book's fuel word: its powertrain is worked out from this word.
  SELECT CASE p_word
    WHEN 'Hybrid' THEN 'Hybrid(petrol)'
    WHEN 'Plug-in Hybrid' THEN 'Hybrid(petrol)'
    WHEN 'Fuel Cell' THEN 'Hydrogen'
    ELSE p_word
  END;
$function$;

CREATE OR REPLACE FUNCTION private.mm_fuel_fits_car(p_word text, p_fuel_type text, p_fuel_category text, p_fuel text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT COALESCE(private.mm_car_fuel_kind(p_word, NULL, NULL) = k.kind OR (p_word = 'Petrol' AND k.kind = 'hybrid'), false)
  FROM (SELECT private.mm_car_fuel_kind(p_fuel_type, p_fuel_category, p_fuel) AS kind) k;
$function$;

REVOKE ALL ON FUNCTION private.mm_book_row_fuel(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.mm_catalogue_fuel_type(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.mm_fuel_fits_car(text, text, text, text) FROM PUBLIC;


CREATE OR REPLACE FUNCTION private.mm_car_add_from_book(p_manual_id uuid, p_template_id uuid, p_overrides jsonb, p_page integer, p_reason text, p_actor uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  m public.maintenance_manual%ROWTYPE;
  tpl public.vehicle_catalog%ROWTYPE;
  v_over jsonb;
  v_doc jsonb;
  v_new uuid;
  v_start_year integer;
  v_start_month integer;
  v_end_year integer;
  v_end_month integer;
  v_powertrain text;
  v_turbo boolean;
BEGIN
  SELECT * INTO m FROM public.maintenance_manual mm WHERE mm.id = p_manual_id;
  IF NOT FOUND
     OR NULLIF(btrim(COALESCE(m.make, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(m.model, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(m.market, '')), '') IS NULL
     OR m.year_from IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO tpl FROM public.vehicle_catalog vc WHERE vc.id = p_template_id;
  IF NOT FOUND
     OR COALESCE(tpl.status, 'active') <> 'active'
     OR tpl.merged_into_id IS NOT NULL
     OR lower(btrim(tpl.make)) <> lower(btrim(m.make))
     OR lower(btrim(tpl.model)) <> lower(btrim(m.model)) THEN
    RETURN NULL;
  END IF;

  -- The book's years inside the template's. An open end on either side stays open.
  v_start_year := CASE
    WHEN m.year_from IS NULL THEN tpl.production_start_year
    WHEN tpl.production_start_year IS NULL THEN m.year_from
    ELSE greatest(m.year_from, tpl.production_start_year) END;
  v_start_month := CASE
    WHEN v_start_year = m.year_from THEN COALESCE(m.month_from, 1)
    ELSE COALESCE(tpl.production_start_month, 1) END;
  v_end_year := CASE
    WHEN m.year_to IS NULL THEN tpl.production_end_year
    WHEN tpl.production_end_year IS NULL THEN m.year_to
    ELSE least(m.year_to, tpl.production_end_year) END;
  v_end_month := CASE
    WHEN v_end_year = m.year_to THEN COALESCE(m.month_to, 12)
    ELSE COALESCE(tpl.production_end_month, 12) END;
  IF v_start_year IS NULL THEN
    RETURN NULL;
  END IF;
  IF v_end_year IS NOT NULL
     AND (v_end_year * 12 + v_end_month) < (v_start_year * 12 + v_start_month) THEN
    RETURN NULL;
  END IF;

  v_over := jsonb_build_object(
    'id', gen_random_uuid(),
    'make', btrim(m.make),
    'model', btrim(m.model),
    'platform_id', COALESCE(tpl.platform_id, m.platform_id),
    'production_start_year', v_start_year,
    'production_start_month', v_start_month,
    'production_end_year', v_end_year,
    'production_end_month', v_end_month,
    'year', NULL,
    'added_from_manual_id', m.id,
    'added_from_page', p_page,
    'market', upper(btrim(m.market)),
    'market_source', 'manual',
    'market_evidence', left(format('Added from "%s"%s — %s',
                                   left(m.title, 200),
                                   CASE WHEN p_page IS NULL THEN '' ELSE format(' (PDF p. %s)', p_page) END,
                                   left(COALESCE(NULLIF(btrim(p_reason), ''), 'a version the book prints'), 200)), 500),
    'market_set_by', p_actor,
    'market_set_at', now(),
    'created_by', p_actor,
    'created_at', now(),
    'updated_at', now(),
    'source', 'manual',
    'status', 'active',
    'merged_into_id', NULL,
    'import_batch_id', NULL,
    -- The template's proof stamps are the template's car, never this one's: the new fields read "never proven" until a
    -- book row proves them for THIS car (Step B W-03), and the market stamp below is this book's, on purpose.
    'drivetrain_source', NULL, 'drivetrain_evidence', NULL, 'drivetrain_set_at', NULL,
    'transmission_source', NULL, 'transmission_evidence', NULL, 'transmission_set_at', NULL,
    'fuel_type_source', NULL, 'fuel_type_evidence', NULL, 'fuel_type_set_at', NULL);

  -- Claude R-B1 (review): the template is ANOTHER car. Its figures (tank, weights, oil and coolant, tyres, power …), its
  -- trim and serial codes, and its proof / owner-confirmation stamps are not proved for this version, so they are blank
  -- on the new car. Only the family's identity (make, model, generation, body, doors, seats, class, platform, engine
  -- unless overridden) is copied; the book's own figures reach the car through its values, never through the template.
  v_over := v_over || jsonb_build_object(
    'trim_series', NULL, 'catalog_trim', NULL, 'emissions_prefix', NULL, 'trim_suffix_code', NULL,
    'chassis_serial_from', NULL, 'chassis_serial_to', NULL, 'description', NULL, 'exterior_color', NULL,
    'length_mm', NULL, 'width_mm', NULL, 'height_mm', NULL, 'wheelbase_mm', NULL, 'ground_clearance_mm', NULL,
    'horsepower', NULL, 'torque', NULL, 'torque_unit', NULL, 'fuel_tank_capacity', NULL, 'fuel_tank_unit', NULL,
    'curb_weight_kg', NULL, 'gross_vehicle_weight_kg', NULL, 'max_payload_kg', NULL, 'max_towing_kg', NULL,
    'front_brake_type', NULL, 'rear_brake_type', NULL, 'brake_size_mm', NULL, 'tire_size', NULL, 'bolt_pattern', NULL,
    'wheel_offset_mm', NULL, 'engine_oil_capacity_l', NULL, 'coolant_capacity_l', NULL, 'fuel_grade', NULL,
    'fuel_economy_km_per_l', NULL, 'estimated_km_per_refuel', NULL, 'final_drive', NULL, 'gear_count', NULL,
    'dry_weight_kg', NULL, 'front_tire_size', NULL, 'rear_tire_size', NULL, 'wheel_size_front', NULL,
    'wheel_size_rear', NULL, 'front_suspension', NULL, 'rear_suspension', NULL, 'seat_height_mm', NULL,
    'abs_channels', NULL, 'handbrake_type', NULL)
  -- (two calls: one jsonb_build_object takes at most 100 arguments)
  || jsonb_build_object(
    'engine_type_source', NULL, 'engine_type_evidence', NULL, 'engine_type_set_at', NULL,
    'powertrain_status', NULL, 'powertrain_note', NULL, 'powertrain_last_confirmed_by', NULL,
    'powertrain_last_confirmed_at', NULL, 'updated_by', NULL, 'retired_at', NULL, 'status_reason', NULL);

  v_doc := to_jsonb(tpl) || v_over || COALESCE(p_overrides, '{}'::jsonb);

  -- The car a hybrid book describes is a hybrid, whatever a row or the engine's other car said. Otherwise the book
  -- refuses the very car it added. (buildMissingVehicle keeps the same rule.)
  IF m.powertrain IN ('hev', 'phev') THEN
    SELECT d.powertrain INTO v_powertrain
    FROM public.vehicle_catalog_derive_powertrain(v_doc ->> 'fuel_type', v_doc ->> 'engine_type', v_doc ->> 'fuel_category') d;
    IF v_powertrain IS DISTINCT FROM m.powertrain THEN
      v_turbo := COALESCE(v_doc ->> 'engine_type', '') ~* 'turbo';
      v_doc := v_doc || jsonb_build_object(
        'fuel_type', CASE WHEN concat_ws(' ', v_doc ->> 'fuel_type', v_doc ->> 'fuel') ~* 'diesel' THEN 'Hybrid(diesel)' ELSE 'Hybrid(petrol)' END,
        'fuel_category', 'Hybrid',
        'engine_type', CASE WHEN m.powertrain = 'phev' THEN 'Plug-in Hybrid' ELSE 'Hybrid' END || CASE WHEN v_turbo THEN ' Turbo' ELSE '' END);
    END IF;
  END IF;

  BEGIN
    INSERT INTO public.vehicle_catalog
    SELECT (jsonb_populate_record(NULL::public.vehicle_catalog, v_doc)).*
    RETURNING id INTO v_new;
  EXCEPTION WHEN unique_violation THEN
    -- The version is already the catalogue's (or the same body/engine/market/dates): nothing is added twice.
    RETURN NULL;
  END;

  INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  VALUES (p_actor, 'manual_car_added_from_book', 'vehicle_catalog', v_new::text, NULL,
          jsonb_build_object('manual_id', m.id, 'page', p_page, 'reason', left(COALESCE(p_reason, ''), 200),
                             'based_on', p_template_id,
                             'chassis_code', v_doc ->> 'chassis_code',
                             'engine_code', v_doc ->> 'engine_code',
                             'drivetrain', v_doc ->> 'drivetrain',
                             'transmission', v_doc ->> 'transmission',
                             'fuel_type', v_doc ->> 'fuel_type',
                             'engine_displacement_cc', v_doc ->> 'engine_displacement_cc'));

  -- The usual car-matches-its-books walk places the book's waiting values on it (the same queue a changed car uses).
  INSERT INTO public.maintenance_manual_car_match (vehicle_catalog_id)
  VALUES (v_new)
  ON CONFLICT (vehicle_catalog_id) DO UPDATE
  SET queued_at = now(), attempts = 0, last_error = NULL;

  RETURN v_new;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mm_add_missing_cars_from_book(p_manual_id uuid, p_actor uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 8)
 RETURNS TABLE(cars_added integer, versions_seen integer, stopped text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  m public.maintenance_manual%ROWTYPE;
  v_market text;
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_limit, 8), 12));
  v_added integer := 0;
  v_started timestamptz := clock_timestamp();
  v_templates uuid[] := ARRAY[]::uuid[];
  v_base_templates uuid[];
  v_tpl uuid;
  v_tpl_row public.vehicle_catalog%ROWTYPE;
  v_new uuid;
  t jsonb;
  v_code text;
  v_code_cc integer;
  v_engine text;
  v_drive text;
  v_gear text;
  v_fuel text;
  v_page integer;
  v_reason text;
  v_cc numeric;
  r record;
  v_tok text;
  v_word text;
  v_over jsonb;
  v_ver record;
  v_ver_engine text;
  v_ver_code text;
  v_ver_cc integer;
  v_ver_gear text;
  v_ver_drive text;
  v_ver_fuel text;
  v_ver_page integer;
  v_engine_row record;
  v_same_fuel record;
  v_have_same_fuel boolean;
  v_fuel_type_out text;
  v_fuel_cat_out text;
  v_fuel_word_out text;
  v_keep_fuel boolean;
BEGIN
  cars_added := 0;
  versions_seen := 0;
  stopped := NULL;
  SELECT * INTO m FROM public.maintenance_manual mm WHERE mm.id = p_manual_id;
  IF NOT FOUND THEN
    stopped := 'the book was not found';
    RETURN NEXT; RETURN;
  END IF;
  IF COALESCE(m.status, '') IN ('rejected', 'stopped') THEN
    stopped := 'the book is rejected or stopped';
    RETURN NEXT; RETURN;
  END IF;
  IF COALESCE(m.doc_type, '') = 'navigation' THEN
    stopped := 'a navigation book describes no car';
    RETURN NEXT; RETURN;
  END IF;
  v_market := upper(btrim(COALESCE(m.market, '')));
  IF NULLIF(btrim(COALESCE(m.make, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(m.model, '')), '') IS NULL
     OR v_market NOT IN ('JP', 'EU', 'US', 'GCC', 'AU', 'GEN', 'JM')
     OR m.year_from IS NULL THEN
    stopped := 'the book prints no maker, model, market or year';
    RETURN NEXT; RETURN;
  END IF;

  -- The cars the book is for: the template a version is built from. No such car means the whole model is missing, which
  -- the existing "Add the missing vehicle" path owns — this pass never builds a car from nothing.
  SELECT COALESCE(array_agg(vc.id ORDER BY vc.production_start_year NULLS LAST, vc.id), ARRAY[]::uuid[])
    INTO v_templates
  FROM public.vehicle_catalog vc
  WHERE COALESCE(vc.status, 'active') = 'active'
    AND vc.merged_into_id IS NULL
    AND lower(btrim(vc.make)) = lower(btrim(m.make))
    AND lower(btrim(vc.model)) = lower(btrim(m.model))
    AND upper(btrim(COALESCE(vc.market, ''))) = v_market
    AND public.mm_manual_covers_car(m.id, vc.id) IS NULL;
  v_base_templates := v_templates;
  IF COALESCE(cardinality(v_templates), 0) = 0 THEN
    stopped := 'no car of the book is in the catalogue yet';
    RETURN NEXT; RETURN;
  END IF;

  -- 1. The book's own 型式 rows -------------------------------------------------
  FOR t IN
    SELECT e.*
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(m.type_codes) = 'array' THEN m.type_codes ELSE '[]'::jsonb END) e
    ORDER BY COALESCE(NULLIF(regexp_replace(COALESCE(e ->> 'page', ''), '[^0-9]', '', 'g'), '')::integer, 0)
  LOOP
    EXIT WHEN v_added >= v_limit OR clock_timestamp() - v_started > interval '5 seconds';
    versions_seen := versions_seen + 1;

    v_code := upper(regexp_replace(btrim(COALESCE(t ->> 'code', '')), '\s+', '', 'g'));
    CONTINUE WHEN v_code = '' OR v_code !~ '^[A-Z0-9-]{2,20}$' OR v_code !~ '[A-Z]' OR v_code !~ '[0-9]';
    v_page := NULLIF(regexp_replace(COALESCE(t ->> 'page', ''), '[^0-9]', '', 'g'), '')::integer;
    IF v_page IS NULL OR v_page < 1 OR v_page > 20000 THEN CONTINUE; END IF;
    v_engine := upper(regexp_replace(btrim(COALESCE(t ->> 'engine', '')), '\s+', '', 'g'));
    IF v_engine !~ '^[A-Z0-9-]{2,20}$' OR v_engine !~ '[0-9]' THEN v_engine := NULL; END IF;
    -- Step D (D-5): the engine size the SAME printed row names (排気量), in cc.
    v_code_cc := NULLIF(regexp_replace(COALESCE(t ->> 'engine_cc', t ->> 'engine_displacement_cc', t ->> 'engine_size', ''), '[^0-9]', '', 'g'), '')::integer;
    IF v_code_cc IS NULL OR v_code_cc < 500 OR v_code_cc > 8000 THEN v_code_cc := NULL; END IF;
    v_drive := private.mm_car_drive_word(t ->> 'drive');
    v_gear := private.mm_book_gearbox_word(t ->> 'gearbox');
    v_fuel := private.mm_book_row_fuel(t ->> 'fuel', v_engine, m.powertrain);

    -- The catalogue already has this printed build on a car the book covers: nothing to add.
    CONTINUE WHEN EXISTS (
      SELECT 1 FROM public.vehicle_catalog vc
      WHERE COALESCE(vc.status, 'active') = 'active'
        AND vc.merged_into_id IS NULL
        AND lower(btrim(vc.make)) = lower(btrim(m.make))
        AND lower(btrim(vc.model)) = lower(btrim(m.model))
        AND upper(btrim(COALESCE(vc.market, ''))) = v_market
        AND public.mm_manual_covers_car(m.id, vc.id) IS NULL
        AND upper(regexp_replace(btrim(COALESCE(vc.chassis_code, '')), '\s+', '', 'g')) = v_code
        AND (v_engine IS NULL OR regexp_replace(lower(COALESCE(vc.engine_code, '')), '[^a-z0-9]', '', 'g')
             = regexp_replace(lower(v_engine), '[^a-z0-9]', '', 'g'))
        -- One code with one engine is one build: a drive that disagrees is a misread merged cell, never another car.
        AND (v_drive IS NULL OR v_engine IS NOT NULL OR private.mm_car_drive_word(vc.drivetrain) = v_drive)
        AND (v_gear IS NULL OR private.mm_book_gearbox_word(vc.transmission) = v_gear
             OR (private.mm_book_gearbox_word(vc.transmission) IS NULL
                 AND private.mm_car_has_gearbox(vc.transmission,
                     CASE WHEN v_gear = 'MT' THEN 'manual' ELSE 'automatic' END)))
        -- Same code and engine: a petrol hybrid burns the petrol the row prints, so it is that build already.
        AND (v_fuel IS NULL OR private.mm_fuel_fits_car(v_fuel, vc.fuel_type, vc.fuel_category, vc.fuel))
    );

    -- The closest template: the same printed code, else the same engine, else the same drive, else the first.
    SELECT vc.id INTO v_tpl
    FROM public.vehicle_catalog vc
    WHERE vc.id = ANY (v_templates)
      AND public.mm_manual_covers_car(m.id, vc.id) IS NULL
    ORDER BY (upper(regexp_replace(btrim(COALESCE(vc.chassis_code, '')), '\s+', '', 'g')) = v_code) DESC,
             (v_engine IS NOT NULL AND regexp_replace(lower(COALESCE(vc.engine_code, '')), '[^a-z0-9]', '', 'g')
              = regexp_replace(lower(v_engine), '[^a-z0-9]', '', 'g')) DESC,
             (v_drive IS NOT NULL AND private.mm_car_drive_word(vc.drivetrain) = v_drive) DESC,
             vc.production_start_year NULLS LAST, vc.id
    LIMIT 1;
    CONTINUE WHEN v_tpl IS NULL;
    SELECT * INTO v_tpl_row FROM public.vehicle_catalog vc WHERE vc.id = v_tpl;

    v_reason := format('型式 %s%s%s', v_code,
                       CASE WHEN v_engine IS NOT NULL THEN ', ' || v_engine ELSE '' END,
                       CASE WHEN NULLIF(btrim(COALESCE(t ->> 'fuel', '')), '') IS NOT NULL
                            THEN '（' || left(btrim(t ->> 'fuel'), 40) || '）' ELSE '' END);

    -- The printed fuel travels with the catalogue's own words for it (fuel_category / fuel). When it is the same kind
    -- of fuel the template already has, the template's own words stay exactly as they are.
    -- A template with the row's own engine keeps its words when it burns what the row prints; another engine must be the
    -- same kind of car (a petrol engine never takes a hybrid template's words).
    v_keep_fuel := v_fuel IS NULL
      OR private.mm_car_fuel_kind(v_fuel, NULL, NULL) IS NOT DISTINCT FROM private.mm_car_fuel_kind(v_tpl_row.fuel_type, v_tpl_row.fuel_category, v_tpl_row.fuel)
      OR (v_engine IS NOT NULL
          AND regexp_replace(lower(COALESCE(v_tpl_row.engine_code, '')), '[^a-z0-9]', '', 'g') = regexp_replace(lower(v_engine), '[^a-z0-9]', '', 'g')
          AND private.mm_fuel_fits_car(v_fuel, v_tpl_row.fuel_type, v_tpl_row.fuel_category, v_tpl_row.fuel));
    v_have_same_fuel := false;
    v_fuel_type_out := v_tpl_row.fuel_type;
    v_fuel_cat_out := v_tpl_row.fuel_category;
    v_fuel_word_out := v_tpl_row.fuel;
    IF NOT v_keep_fuel THEN
      SELECT vc.fuel_type, vc.fuel_category, vc.fuel INTO v_same_fuel
      FROM public.vehicle_catalog vc
      WHERE COALESCE(vc.status, 'active') = 'active' AND vc.merged_into_id IS NULL
        AND lower(btrim(vc.make)) = lower(btrim(m.make))
        AND private.mm_car_fuel_kind(vc.fuel_type, vc.fuel_category, vc.fuel) = private.mm_car_fuel_kind(v_fuel, NULL, NULL)
      ORDER BY (lower(btrim(vc.model)) = lower(btrim(m.model))) DESC, vc.id
      LIMIT 1;
      v_have_same_fuel := FOUND;
      IF v_have_same_fuel THEN
        v_fuel_type_out := v_same_fuel.fuel_type;
        v_fuel_cat_out := v_same_fuel.fuel_category;
        v_fuel_word_out := v_same_fuel.fuel;
      ELSE
        v_fuel_type_out := private.mm_catalogue_fuel_type(v_fuel);
        v_fuel_cat_out := NULL;
        v_fuel_word_out := NULL;
      END IF;
    END IF;

    v_over := jsonb_build_object(
      'chassis_code', v_code,
      'model_code', NULL,
      'full_model_code', NULL,
      'drivetrain', COALESCE(v_drive, v_tpl_row.drivetrain),
      'transmission', COALESCE(v_gear, v_tpl_row.transmission),
      'fuel_type', v_fuel_type_out,
      'fuel_category', v_fuel_cat_out,
      'fuel', v_fuel_word_out,
      'engine_code', COALESCE(v_engine, v_tpl_row.engine_code),
      -- Step D (D-5): when the version row printed the engine size, that size is the car's (the catalogue's engine
      -- lookup below no longer overrides it).
      'engine_displacement_cc', COALESCE(v_code_cc, v_tpl_row.engine_displacement_cc),
      'engine_displacement_l', CASE WHEN v_code_cc IS NOT NULL THEN round(v_code_cc / 1000.0, 1)
                                    ELSE v_tpl_row.engine_displacement_l END,
      'engine_type', CASE WHEN v_keep_fuel THEN v_tpl_row.engine_type ELSE v_fuel END,
      'engine_family_id', CASE WHEN v_engine IS NOT NULL
                               AND regexp_replace(lower(COALESCE(v_tpl_row.engine_code, '')), '[^a-z0-9]', '', 'g')
                                   <> regexp_replace(lower(v_engine), '[^a-z0-9]', '', 'g')
                               THEN NULL ELSE v_tpl_row.engine_family_id END);

    -- The engine the row prints, when the catalogue already knows that engine: its size and type travel with it.
    IF v_engine IS NOT NULL THEN
      SELECT vc.engine_displacement_cc, vc.engine_displacement_l, vc.engine_type INTO v_engine_row
      FROM public.vehicle_catalog vc
      WHERE COALESCE(vc.status, 'active') = 'active' AND vc.merged_into_id IS NULL
        AND regexp_replace(lower(COALESCE(vc.engine_code, '')), '[^a-z0-9]', '', 'g')
            = regexp_replace(lower(v_engine), '[^a-z0-9]', '', 'g')
      ORDER BY (lower(btrim(vc.make)) = lower(btrim(m.make))) DESC, vc.id
      LIMIT 1;
      IF FOUND THEN
        v_over := v_over || jsonb_build_object(
          -- Step D (D-5): the printed version row's own size wins over the catalogue's engine record.
          'engine_displacement_cc', to_jsonb(COALESCE(v_code_cc, v_engine_row.engine_displacement_cc)),
          'engine_displacement_l', CASE WHEN v_code_cc IS NOT NULL THEN to_jsonb(round(v_code_cc / 1000.0, 1))
                                        ELSE to_jsonb(v_engine_row.engine_displacement_l) END,
          -- The same engine is in hybrids and plug-ins: which one this is comes from the book, not from another car.
          'engine_type', CASE WHEN v_fuel IN ('Hybrid', 'Plug-in Hybrid')
                              THEN to_jsonb(v_fuel || CASE WHEN v_engine_row.engine_type ~* 'turbo' THEN ' Turbo' ELSE '' END)
                              ELSE to_jsonb(v_engine_row.engine_type) END);
      END IF;
    END IF;

    v_new := private.mm_car_add_from_book(m.id, v_tpl, v_over, v_page, v_reason, p_actor);
    IF v_new IS NOT NULL THEN
      v_added := v_added + 1;
      v_templates := array_append(v_templates, v_new);
    END IF;
  END LOOP;

  -- 2. The words the book's waiting values print -------------------------------
  FOR r IN
    SELECT s.id, s.kind, s.key, s.applies_to, s.evidence_page,
           private.mm_spec_condition_for(s.kind, s.key, s.applies_to, s.value) AS cond
    FROM public.maintenance_manual_spec_row s
    WHERE s.manual_id = p_manual_id
      AND s.status = 'draft'
      AND COALESCE(cardinality(s.version_ids), 0) = 0
      -- A value whose words name a version, or one read from a page whose engine size the book prints (a page of a
      -- Honda book names its own 排気量 and no remark at all).
      AND (
        (s.applies_to IS NOT NULL AND btrim(s.applies_to) <> '')
        OR (s.evidence_page IS NOT NULL AND jsonb_typeof(m.page_engine_cc) = 'object'
            AND (m.page_engine_cc ? s.evidence_page::text))
      )
    ORDER BY s.evidence_page NULLS LAST, s.id
    LIMIT 400
  LOOP
    EXIT WHEN v_added >= v_limit OR clock_timestamp() - v_started > interval '8 seconds';

    FOR v_tok IN
      SELECT DISTINCT x
      FROM regexp_split_to_table(COALESCE(r.cond, ''), '\+') AS x
      WHERE x NOT LIKE '!%' AND x NOT LIKE '?%' AND x NOT LIKE '%exc:%' AND x <> 'printed_option'
    LOOP
      versions_seen := versions_seen + 1;
      v_over := NULL;
      v_reason := NULL;

      IF v_tok = 'drive_4wd' THEN
        CONTINUE WHEN EXISTS (
          SELECT 1 FROM public.vehicle_catalog vc
          WHERE vc.id = ANY (v_templates) AND public.mm_manual_covers_car(m.id, vc.id) IS NULL
            AND private.mm_car_drive_word(vc.drivetrain) IN ('4WD', 'AWD'));
        v_over := jsonb_build_object('drivetrain', '4WD', 'chassis_code', NULL, 'model_code', NULL, 'full_model_code', NULL);
        v_reason := 'a 4WD version the book prints';

      ELSIF v_tok = 'drive_2wd' THEN
        CONTINUE WHEN EXISTS (
          SELECT 1 FROM public.vehicle_catalog vc
          WHERE vc.id = ANY (v_templates) AND public.mm_manual_covers_car(m.id, vc.id) IS NULL
            AND private.mm_car_drive_word(vc.drivetrain) = '2WD');
        v_over := jsonb_build_object('drivetrain', '2WD', 'chassis_code', NULL, 'model_code', NULL, 'full_model_code', NULL);
        v_reason := 'a 2WD version the book prints';

      ELSIF v_tok IN ('gearbox_manual', 'gearbox_automatic') THEN
        v_word := CASE WHEN v_tok = 'gearbox_manual' THEN 'MT'
                       WHEN r.applies_to ~* 'cvt|multidrive|e ?cvt' THEN 'CVT'
                       ELSE 'AT' END;
        CONTINUE WHEN EXISTS (
          SELECT 1 FROM public.vehicle_catalog vc
          WHERE vc.id = ANY (v_templates) AND public.mm_manual_covers_car(m.id, vc.id) IS NULL
            AND private.mm_car_has_gearbox(vc.transmission,
                CASE WHEN v_tok = 'gearbox_manual' THEN 'manual' ELSE 'automatic' END));
        v_over := jsonb_build_object('transmission', v_word, 'chassis_code', NULL, 'model_code', NULL, 'full_model_code', NULL);
        v_reason := CASE WHEN v_tok = 'gearbox_manual' THEN 'a manual-gearbox version the book prints'
                         ELSE 'an automatic-gearbox version the book prints' END;

      ELSIF v_tok = 'turbo' THEN
        CONTINUE WHEN EXISTS (
          SELECT 1 FROM public.vehicle_catalog vc
          WHERE vc.id = ANY (v_templates) AND public.mm_manual_covers_car(m.id, vc.id) IS NULL
            AND vc.engine_type ~* 'turbo');
        -- The engine the book's turbo car has, when the catalogue already knows a turbo engine of this make.
        SELECT vc.engine_code, vc.engine_displacement_cc, vc.engine_displacement_l, vc.engine_type INTO v_engine_row
        FROM public.vehicle_catalog vc
        WHERE COALESCE(vc.status, 'active') = 'active' AND vc.merged_into_id IS NULL
          AND lower(btrim(vc.make)) = lower(btrim(m.make))
          AND vc.engine_type ~* 'turbo'
        ORDER BY (lower(btrim(vc.model)) = lower(btrim(m.model))) DESC,
                 (upper(btrim(COALESCE(vc.market, ''))) = v_market) DESC, vc.id
        LIMIT 1;
        IF NOT FOUND THEN
          CONTINUE;
        END IF;
        -- The book's own engine list must hold the turbo engine, or the new car would not be a car the book covers.
        -- Claude R-B3: a book with no engine list proves no turbo engine, so nothing is added (never another model's).
        CONTINUE WHEN COALESCE(cardinality(m.engine_codes), 0) = 0
                    OR NOT (regexp_replace(lower(COALESCE(v_engine_row.engine_code, '')), '[^a-z0-9]', '', 'g')
                             = ANY (ARRAY(SELECT regexp_replace(lower(x), '[^a-z0-9]', '', 'g') FROM unnest(m.engine_codes) AS x)));
        v_over := jsonb_build_object(
          'engine_code', v_engine_row.engine_code,
          'engine_type', COALESCE(v_engine_row.engine_type, 'Turbo'),
          'engine_displacement_cc', to_jsonb(v_engine_row.engine_displacement_cc),
          'engine_displacement_l', to_jsonb(v_engine_row.engine_displacement_l),
          'engine_family_id', NULL,
          'chassis_code', NULL, 'model_code', NULL, 'full_model_code', NULL,
          'engine_oil_capacity_l', NULL, 'coolant_capacity_l', NULL);
        v_reason := 'a turbo version the book prints';

      ELSIF v_tok IN ('fuel_diesel', 'fuel_gasoline') THEN
        CONTINUE WHEN NULLIF(btrim(COALESCE(m.powertrain, '')), '') IS NOT NULL
                    AND m.powertrain NOT IN ('ice');
        -- The book is written for more than one engine: which one this fuel version has is not proved, so nothing is
        -- added (one answered engine is used below).
        CONTINUE WHEN COALESCE(cardinality(m.engine_codes), 0) > 1;
        CONTINUE WHEN EXISTS (
          SELECT 1 FROM public.vehicle_catalog vc
          WHERE vc.id = ANY (v_templates) AND public.mm_manual_covers_car(m.id, vc.id) IS NULL
            AND private.mm_car_fuel_kind(vc.fuel_type, vc.fuel_category, vc.fuel)
                = CASE WHEN v_tok = 'fuel_diesel' THEN 'diesel' ELSE 'petrol' END);
        -- The catalogue's own words for this fuel, from a car of the same make that already has it.
        SELECT vc.fuel_type, vc.fuel_category, vc.fuel INTO v_same_fuel
        FROM public.vehicle_catalog vc
        WHERE COALESCE(vc.status, 'active') = 'active' AND vc.merged_into_id IS NULL
          AND lower(btrim(vc.make)) = lower(btrim(m.make))
          AND private.mm_car_fuel_kind(vc.fuel_type, vc.fuel_category, vc.fuel)
              = CASE WHEN v_tok = 'fuel_diesel' THEN 'diesel' ELSE 'petrol' END
        ORDER BY (lower(btrim(vc.model)) = lower(btrim(m.model))) DESC, vc.id
        LIMIT 1;
        v_have_same_fuel := FOUND;
        v_fuel_type_out := CASE WHEN v_tok = 'fuel_diesel' THEN 'Diesel' ELSE 'Petrol' END;
        v_fuel_cat_out := CASE WHEN v_tok = 'fuel_diesel' THEN 'Diesel' ELSE 'Gas' END;
        v_fuel_word_out := CASE WHEN v_tok = 'fuel_diesel' THEN 'diesel' ELSE 'petrol' END;
        IF v_have_same_fuel THEN
          IF v_same_fuel.fuel_type IS NOT NULL THEN v_fuel_type_out := v_same_fuel.fuel_type; END IF;
          v_fuel_cat_out := v_same_fuel.fuel_category;
          v_fuel_word_out := v_same_fuel.fuel;
        END IF;
        v_over := jsonb_build_object(
          'fuel_type', v_fuel_type_out,
          'fuel_category', v_fuel_cat_out,
          'fuel', v_fuel_word_out,
          -- Claude R-B3: the template's (other fuel's) engine is not this version's. Only a book printing ONE engine
          -- proves it; the size is never copied from the other-fuel car.
          'engine_code', CASE WHEN COALESCE(cardinality(m.engine_codes), 0) = 1 THEN m.engine_codes[1] ELSE NULL END,
          'engine_displacement_cc', NULL, 'engine_displacement_l', NULL, 'engine_configuration', NULL,
          'engine_type', CASE WHEN v_tok = 'fuel_diesel' THEN 'Diesel' ELSE 'Petrol' END,
          'engine_family_id', NULL,
          'chassis_code', NULL, 'model_code', NULL, 'full_model_code', NULL,
          'engine_oil_capacity_l', NULL, 'coolant_capacity_l', NULL);
        v_reason := CASE WHEN v_tok = 'fuel_diesel' THEN 'a diesel version the book prints'
                         ELSE 'a petrol version the book prints' END;
      END IF;

      -- Step D (D-5): the book's own version row (型式 / 車両仕様) names this version's build — its chassis type, engine
      -- code, engine size, drive, gearbox and fuel. When a printed row names the version word, the SAME row's engine is
      -- the car's engine; the row is never guessed from the catalogue. One engine across the matching rows, else none.
      IF v_tok IN ('drive_4wd', 'drive_2wd', 'gearbox_manual', 'gearbox_automatic') THEN
        v_ver_engine := NULL;
        v_ver_code := NULL;
        v_ver_cc := NULL;
        v_ver_gear := NULL;
        v_ver_drive := NULL;
        v_ver_fuel := NULL;
        v_ver_page := NULL;
        SELECT count(*)::integer AS n,
               count(DISTINCT e.engine_c) FILTER (WHERE e.engine_c <> '') AS engines,
               min(e.engine) FILTER (WHERE e.engine_c <> '') AS engine,
               count(DISTINCT e.size) FILTER (WHERE e.size IS NOT NULL) AS sizes,
               min(e.size) FILTER (WHERE e.size IS NOT NULL) AS size,
               count(DISTINCT e.code_c) FILTER (WHERE e.code_c <> '') AS codes,
               min(e.code) FILTER (WHERE e.code_c <> '') AS code,
               count(DISTINCT e.gear) FILTER (WHERE e.gear IS NOT NULL) AS gears,
               min(e.gear) FILTER (WHERE e.gear IS NOT NULL) AS gear,
               count(DISTINCT e.drive) FILTER (WHERE e.drive IS NOT NULL) AS drives,
               min(e.drive) FILTER (WHERE e.drive IS NOT NULL) AS drive,
               count(DISTINCT e.fuel) FILTER (WHERE e.fuel IS NOT NULL) AS fuels,
               min(e.fuel) FILTER (WHERE e.fuel IS NOT NULL) AS fuel,
               min(e.page) AS page
          INTO v_ver
        FROM (
          SELECT upper(regexp_replace(btrim(COALESCE(vr ->> 'code', '')), '\s+', '', 'g')) AS code,
                 regexp_replace(upper(regexp_replace(btrim(COALESCE(vr ->> 'code', '')), '\s+', '', 'g')), '[^A-Z0-9]', '', 'g') AS code_c,
                 upper(regexp_replace(btrim(COALESCE(vr ->> 'engine', '')), '\s+', '', 'g')) AS engine,
                 regexp_replace(lower(COALESCE(vr ->> 'engine', '')), '[^a-z0-9]', '', 'g') AS engine_c,
                 NULLIF(regexp_replace(COALESCE(vr ->> 'engine_cc', vr ->> 'engine_displacement_cc', vr ->> 'engine_size', ''), '[^0-9]', '', 'g'), '')::integer AS size,
                 NULLIF(regexp_replace(COALESCE(vr ->> 'page', ''), '[^0-9]', '', 'g'), '')::integer AS page,
                 private.mm_book_gearbox_word(vr ->> 'gearbox') AS gear,
                 private.mm_car_drive_word(vr ->> 'drive') AS drive,
                 private.mm_book_row_fuel(vr ->> 'fuel', vr ->> 'engine', m.powertrain) AS fuel
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(m.type_codes) = 'array' THEN m.type_codes ELSE '[]'::jsonb END) vr
          WHERE CASE
                  WHEN v_tok = 'drive_4wd' THEN private.mm_car_drive_word(vr ->> 'drive') IN ('4WD', 'AWD')
                  WHEN v_tok = 'drive_2wd' THEN private.mm_car_drive_word(vr ->> 'drive') = '2WD'
                  WHEN v_tok = 'gearbox_manual' THEN private.mm_book_gearbox_word(vr ->> 'gearbox') = 'MT'
                  ELSE private.mm_book_gearbox_word(vr ->> 'gearbox') IN ('AT', 'CVT', 'eCVT', 'DCT', 'AMT')
                END
        ) e;
        IF v_ver.n IS NOT NULL AND v_ver.n > 0 THEN
          v_ver_engine := CASE WHEN v_ver.engines = 1 THEN v_ver.engine ELSE NULL END;
          v_ver_code := CASE WHEN v_ver.codes = 1 THEN v_ver.code ELSE NULL END;
          v_ver_cc := CASE WHEN v_ver.sizes = 1 THEN v_ver.size ELSE NULL END;
          v_ver_gear := CASE WHEN v_ver.gears = 1 THEN v_ver.gear ELSE NULL END;
          v_ver_drive := CASE WHEN v_ver.drives = 1 THEN v_ver.drive ELSE NULL END;
          v_ver_fuel := CASE WHEN v_ver.fuels = 1 THEN v_ver.fuel ELSE NULL END;
          v_ver_page := v_ver.page;
        END IF;
      END IF;

      -- Claude R-B2 (review): a drive or gearbox word names no engine. When the cars the book covers have more than one
      -- engine (or one Roam does not know), which engine the new version has is not proved: nothing is added (the value
      -- keeps waiting). And when a covered car has that field blank, that car may already be this version: nothing is
      -- added either (W-03 or the owner fills the blank; a new car would be a duplicate of it).
      -- Step D (D-5) lifts this ONLY where a printed version row names this version's engine: then the row's own row is
      -- the proof, and the car is added with that row's engine.
      IF v_over IS NOT NULL AND v_tok IN ('drive_4wd', 'drive_2wd', 'gearbox_manual', 'gearbox_automatic') THEN
        IF v_ver_engine IS NOT NULL THEN
          -- The book already prints a car the catalogue holds under this very chassis code: nothing to add.
          CONTINUE WHEN v_ver_code IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.vehicle_catalog vc
            WHERE vc.id = ANY (v_templates) AND public.mm_manual_covers_car(m.id, vc.id) IS NULL
              AND upper(regexp_replace(btrim(COALESCE(vc.chassis_code, '')), '\s+', '', 'g')) = v_ver_code);
        ELSE
          CONTINUE WHEN (
            SELECT count(DISTINCT COALESCE(NULLIF(regexp_replace(lower(COALESCE(vc.engine_code, '')), '[^a-z0-9]', '', 'g'), ''),
                                           vc.engine_displacement_cc::text, '?'))
            FROM public.vehicle_catalog vc
            -- The cars before this pass, so the answer never depends on the order the values are read in.
            WHERE vc.id = ANY (v_base_templates) AND public.mm_manual_covers_car(m.id, vc.id) IS NULL
          ) > 1
          OR EXISTS (
            SELECT 1 FROM public.vehicle_catalog vc
            WHERE vc.id = ANY (v_templates) AND public.mm_manual_covers_car(m.id, vc.id) IS NULL
              AND CASE WHEN v_tok LIKE 'drive_%' THEN private.mm_car_drive_word(vc.drivetrain) IS NULL
                       ELSE NULLIF(btrim(COALESCE(vc.transmission, '')), '') IS NULL END);
        END IF;
      END IF;

      IF v_over IS NOT NULL THEN
        SELECT vc.id INTO v_tpl
        FROM public.vehicle_catalog vc
        WHERE vc.id = ANY (v_templates) AND public.mm_manual_covers_car(m.id, vc.id) IS NULL
        ORDER BY vc.production_start_year NULLS LAST, vc.id
        LIMIT 1;
        CONTINUE WHEN v_tpl IS NULL;
        -- Step D (D-5): the version row's own build rides on the new car: its chassis type, engine code and size, and
        -- the drive / gearbox / fuel the SAME printed row names. Nothing here is copied from another version.
        IF v_ver_engine IS NOT NULL THEN
          SELECT * INTO v_tpl_row FROM public.vehicle_catalog vc WHERE vc.id = v_tpl;
          v_over := v_over || jsonb_build_object(
            'engine_code', v_ver_engine,
            'engine_displacement_cc', v_ver_cc,
            'engine_displacement_l', CASE WHEN v_ver_cc IS NULL THEN NULL ELSE round(v_ver_cc / 1000.0, 1) END,
            'engine_family_id', CASE
              WHEN regexp_replace(lower(COALESCE(v_tpl_row.engine_code, '')), '[^a-z0-9]', '', 'g')
                   = regexp_replace(lower(v_ver_engine), '[^a-z0-9]', '', 'g') THEN v_tpl_row.engine_family_id
              ELSE NULL END,
            'chassis_code', v_ver_code,
            'model_code', NULL, 'full_model_code', NULL);
          IF v_ver_gear IS NOT NULL THEN
            v_over := v_over || jsonb_build_object('transmission', v_ver_gear);
          END IF;
          IF v_ver_drive IS NOT NULL THEN
            v_over := v_over || jsonb_build_object('drivetrain', v_ver_drive);
          END IF;
          IF v_ver_fuel IS NOT NULL
             AND private.mm_car_fuel_kind(v_ver_fuel, NULL, NULL) IS DISTINCT FROM private.mm_car_fuel_kind(v_tpl_row.fuel_type, v_tpl_row.fuel_category, v_tpl_row.fuel) THEN
            v_over := v_over || jsonb_build_object(
              'fuel_type', private.mm_catalogue_fuel_type(v_ver_fuel), 'fuel_category', NULL, 'fuel', NULL, 'engine_type', v_ver_fuel);
          END IF;
        END IF;
        v_new := private.mm_car_add_from_book(m.id, v_tpl, v_over, COALESCE(v_ver_page, r.evidence_page), v_reason, p_actor);
        IF v_new IS NOT NULL THEN
          v_added := v_added + 1;
          v_templates := array_append(v_templates, v_new);
        END IF;
        EXIT WHEN v_added >= v_limit;
      END IF;
    END LOOP;

    -- 3. The engine size the page prints, when this value came from that page.
    IF v_added < v_limit AND r.evidence_page IS NOT NULL AND jsonb_typeof(m.page_engine_cc) = 'object' THEN
      -- The book is written for more than one engine: which one this size is is not proved (one answered engine is used).
      CONTINUE WHEN COALESCE(cardinality(m.engine_codes), 0) > 1;
      v_cc := NULLIF(m.page_engine_cc ->> r.evidence_page::text, '')::numeric;
      IF v_cc IS NOT NULL AND v_cc >= 500 AND v_cc <= 8000 THEN
        CONTINUE WHEN EXISTS (
          SELECT 1 FROM public.vehicle_catalog vc
          WHERE vc.id = ANY (v_templates) AND public.mm_manual_covers_car(m.id, vc.id) IS NULL
            -- Claude R-B2: a covered car with no size recorded may be this version: never add a duplicate of it.
            AND (vc.engine_displacement_cc IS NULL OR abs(vc.engine_displacement_cc - v_cc) <= 10));
        -- The closest size the book already has is the body/drive the new version keeps.
        SELECT vc.id INTO v_tpl
        FROM public.vehicle_catalog vc
        WHERE vc.id = ANY (v_templates) AND public.mm_manual_covers_car(m.id, vc.id) IS NULL
        -- Claude R-B4: a car the book already had, never one this pass just added (engine size is not part of the
        -- catalogue's identity, so a copy of a just-added car with only the size changed is refused as a duplicate).
        ORDER BY (vc.id = ANY (v_base_templates)) DESC,
                 abs(COALESCE(vc.engine_displacement_cc, 0) - v_cc), vc.production_start_year NULLS LAST, vc.id
        LIMIT 1;
        IF v_tpl IS NOT NULL THEN
          v_over := jsonb_build_object(
            'engine_displacement_cc', v_cc,
            'engine_displacement_l', round(v_cc / 1000.0, 1),
            -- Claude R-B3: the page proves a size, not an engine code (the one code a book lists may be the other
            -- size's): the code is left blank, never copied.
            'engine_code', NULL, 'engine_family_id', NULL, 'engine_configuration', NULL,
            'chassis_code', NULL, 'model_code', NULL, 'full_model_code', NULL,
            'engine_oil_capacity_l', NULL, 'coolant_capacity_l', NULL);
          v_new := private.mm_car_add_from_book(m.id, v_tpl, v_over, r.evidence_page,
                                                format('a %s L version its specifications page prints', round(v_cc / 1000.0, 1)),
                                                p_actor);
          IF v_new IS NOT NULL THEN
            v_added := v_added + 1;
            v_templates := array_append(v_templates, v_new);
          END IF;
        END IF;
      END IF;
    END IF;

    -- 4. A load class in kg the value prints ("100 kg load").
    IF v_added < v_limit
       AND r.kind IN ('fluid', 'fuel', 'battery')
       AND r.applies_to ~* '\d{2,5}\s*kg'
       AND r.applies_to !~* 'or more|or less|full load|loaded|light load|heavy load' THEN
      v_word := (regexp_match(r.applies_to, '(\d{2,5})\s*kg'))[1];
      IF v_word IS NOT NULL THEN
        CONTINUE WHEN EXISTS (
          SELECT 1 FROM public.vehicle_catalog vc
          WHERE vc.id = ANY (v_templates) AND public.mm_manual_covers_car(m.id, vc.id) IS NULL
            AND vc.max_payload_kg IS NOT NULL AND vc.max_payload_kg = v_word::numeric);
        SELECT vc.id INTO v_tpl
        FROM public.vehicle_catalog vc
        WHERE vc.id = ANY (v_templates) AND public.mm_manual_covers_car(m.id, vc.id) IS NULL
        ORDER BY vc.production_start_year NULLS LAST, vc.id
        LIMIT 1;
        IF v_tpl IS NOT NULL THEN
          v_over := jsonb_build_object('max_payload_kg', v_word::numeric,
                                       'chassis_code', NULL, 'model_code', NULL, 'full_model_code', NULL);
          v_new := private.mm_car_add_from_book(m.id, v_tpl, v_over, r.evidence_page,
                                                format('a %s kg version the book prints', v_word), p_actor);
          IF v_new IS NOT NULL THEN
            v_added := v_added + 1;
            v_templates := array_append(v_templates, v_new);
          END IF;
        END IF;
      END IF;
    END IF;
  END LOOP;

  IF v_added >= v_limit THEN
    stopped := 'the book''s own cap of new cars was reached';
  END IF;
  IF clock_timestamp() - v_started > interval '8 seconds' THEN
    stopped := COALESCE(stopped, 'the time budget was reached');
  END IF;

  cars_added := v_added;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mm_fill_car_fields_from_book(p_manual_id uuid, p_actor uuid DEFAULT NULL::uuid)
 RETURNS TABLE(drivetrains integer, gearboxes integer, fuels integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  m public.maintenance_manual%ROWTYPE;
  t jsonb;
  v_code text;
  v_engine text;
  v_drive text;
  v_gear text;
  v_fuel text;
  v_evidence text;
  v_page integer;
  v_car uuid;
  v_started timestamptz := clock_timestamp();
BEGIN
  drivetrains := 0;
  gearboxes := 0;
  fuels := 0;

  SELECT * INTO m FROM public.maintenance_manual mm WHERE mm.id = p_manual_id;
  IF NOT FOUND
     OR COALESCE(m.status, '') IN ('rejected', 'stopped')
     OR COALESCE(m.doc_type, '') = 'navigation'
     OR NULLIF(btrim(COALESCE(m.make, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(m.model, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(m.market, '')), '') IS NULL THEN
    RETURN NEXT;
    RETURN;
  END IF;

  FOR t IN
    SELECT e.*
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(m.type_codes) = 'array' THEN m.type_codes ELSE '[]'::jsonb END) e
  LOOP
    EXIT WHEN clock_timestamp() - v_started > interval '2 seconds';

    v_code := upper(regexp_replace(btrim(COALESCE(t ->> 'code', '')), '\s+', '', 'g'));
    CONTINUE WHEN v_code = '' OR v_code !~ '^[A-Z0-9-]{2,20}$' OR v_code !~ '[A-Z]' OR v_code !~ '[0-9]';

    v_engine := upper(regexp_replace(btrim(COALESCE(t ->> 'engine', '')), '\s+', '', 'g'));
    IF v_engine !~ '^[A-Z0-9-]{2,20}$' THEN v_engine := NULL; END IF;
    v_drive := upper(btrim(COALESCE(t ->> 'drive', '')));
    IF v_drive !~ '^(2WD|4WD|AWD|FWD|RWD|FF|FR)$' THEN v_drive := NULL; END IF;
    v_gear := private.mm_book_gearbox_word(t ->> 'gearbox');
    v_fuel := private.mm_catalogue_fuel_type(private.mm_book_row_fuel(t ->> 'fuel', v_engine, m.powertrain));
    CONTINUE WHEN v_drive IS NULL AND v_gear IS NULL AND v_fuel IS NULL;

    v_page := NULLIF(regexp_replace(COALESCE(t ->> 'page', ''), '[^0-9]', '', 'g'), '')::integer;
    IF v_page IS NOT NULL AND (v_page < 1 OR v_page > 20000) THEN v_page := NULL; END IF;
    v_evidence := format('型式 %s%s%s — printed in "%s" (%s)',
                         v_code,
                         CASE WHEN v_engine IS NOT NULL THEN ', ' || v_engine ELSE '' END,
                         CASE WHEN NULLIF(btrim(COALESCE(t ->> 'fuel', '')), '') IS NOT NULL
                              THEN '（' || left(btrim(t ->> 'fuel'), 40) || '）' ELSE '' END,
                         left(m.title, 160),
                         CASE WHEN v_page IS NULL THEN 'a specifications page' ELSE format('PDF p. %s', v_page) END);

    -- Only a car carrying the code the row printed. A row with no drive / gearbox / fuel proves none of them.
    FOR v_car IN
      SELECT vc.id
      FROM public.vehicle_catalog vc
      WHERE COALESCE(vc.status, 'active') = 'active'
        AND vc.merged_into_id IS NULL
        AND lower(btrim(vc.make)) = lower(btrim(m.make))
        AND lower(btrim(vc.model)) = lower(btrim(m.model))
        AND upper(regexp_replace(btrim(COALESCE(vc.chassis_code, '')), '\s+', '', 'g')) = v_code
    LOOP
      IF v_drive IS NOT NULL
         AND private.mm_car_book_field_set(v_car, 'drivetrain', v_drive, v_evidence, m.id, p_actor) THEN
        drivetrains := drivetrains + 1;
      END IF;
      IF v_gear IS NOT NULL
         AND private.mm_car_book_field_set(v_car, 'transmission', v_gear, v_evidence, m.id, p_actor) THEN
        gearboxes := gearboxes + 1;
      END IF;
      IF v_fuel IS NOT NULL
         AND private.mm_car_book_field_set(v_car, 'fuel_type', v_fuel, v_evidence, m.id, p_actor) THEN
        fuels := fuels + 1;
      END IF;
    END LOOP;
  END LOOP;

  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.maintenance_manual_type_codes_save(p_manual_id uuid, p_page integer, p_codes jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  m public.maintenance_manual%ROWTYPE;
  v_row jsonb;
  v_code text;
  v_engine text;
  v_engine_cc integer;
  v_drive text;
  v_gearbox text;
  v_fuel text;
  v_page integer;
  v_key text;
  v_kept jsonb;
  v_seen text[] := ARRAY[]::text[];
  v_added integer := 0;
  v_codes text[];
  v_models text[];
  v_body text[];
  v_grade text;
BEGIN
  IF jsonb_typeof(COALESCE(p_codes, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'the 型式 rows must be a list';
  END IF;

  SELECT * INTO m FROM public.maintenance_manual WHERE id = p_manual_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  v_kept := CASE WHEN jsonb_typeof(m.type_codes) = 'array' THEN m.type_codes ELSE '[]'::jsonb END;
  FOR v_row IN SELECT * FROM jsonb_array_elements(v_kept) LOOP
    v_seen := v_seen || (COALESCE(upper(btrim(v_row ->> 'code')), '') || '|' ||
                         COALESCE(upper(btrim(v_row ->> 'engine')), '') || '|' ||
                         COALESCE(upper(btrim(v_row ->> 'drive')), '') || '|' ||
                         COALESCE((SELECT string_agg(x, ',' ORDER BY x)
                                   FROM jsonb_array_elements_text(
                                     CASE WHEN jsonb_typeof(v_row -> 'body') = 'array' THEN v_row -> 'body' ELSE '[]'::jsonb END) x), ''));
  END LOOP;

  FOR v_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_codes, '[]'::jsonb)) LOOP
    IF jsonb_typeof(v_row) <> 'object' THEN CONTINUE; END IF;
    EXIT WHEN jsonb_array_length(v_kept) >= 400 OR v_added >= 200;

    v_code := upper(regexp_replace(btrim(COALESCE(v_row ->> 'code', '')), '\s+', '', 'g'));
    IF v_code !~ '^[A-Z0-9-]{2,20}$' OR v_code !~ '[A-Z]' OR v_code !~ '[0-9]' THEN CONTINUE; END IF;

    v_engine := upper(regexp_replace(btrim(COALESCE(v_row ->> 'engine', '')), '\s+', '', 'g'));
    IF v_engine !~ '^[A-Z0-9-]{2,20}$' OR v_engine !~ '[A-Z]' OR v_engine !~ '[0-9]' THEN v_engine := NULL; END IF;
    -- NO4C-WA (letter O) in a table of a book written for the N04C-WA (zero) is that engine: the book's own list decides.
    IF v_engine LIKE '%O%' OR v_engine LIKE '%0%' THEN
      v_engine := COALESCE((SELECT min(upper(btrim(e.x))) FROM unnest(m.engine_codes) AS e(x)
                            WHERE translate(upper(btrim(e.x)), 'O', '0') = translate(v_engine, 'O', '0')
                            HAVING count(DISTINCT upper(btrim(e.x))) = 1), v_engine);
    END IF;
    v_engine_cc := NULLIF(regexp_replace(COALESCE(v_row ->> 'engine_cc', v_row ->> 'engine_displacement_cc', v_row ->> 'engine_size', ''), '[^0-9]', '', 'g'), '')::integer;
    IF v_engine_cc IS NULL OR v_engine_cc < 500 OR v_engine_cc > 8000 THEN v_engine_cc := NULL; END IF;
    v_drive := upper(btrim(COALESCE(v_row ->> 'drive', '')));
    IF v_drive !~ '^(2WD|4WD|AWD|FWD|RWD|FF|FR|MR|RR)$' THEN v_drive := NULL; END IF;
    v_gearbox := lower(btrim(COALESCE(v_row ->> 'gearbox', '')));
    IF v_gearbox !~ '^(at|mt|cvt|dct|amt|ecvt|e-cvt)$' THEN v_gearbox := NULL; END IF;
    v_fuel := left(btrim(COALESCE(v_row ->> 'fuel', '')), 40);
    IF v_fuel = '' THEN v_fuel := NULL; END IF;
    v_page := COALESCE(NULLIF(regexp_replace(COALESCE(v_row ->> 'page', ''), '[^0-9]', '', 'g'), '')::integer, p_page);
    IF v_page IS NOT NULL AND (v_page < 1 OR v_page > 20000) THEN
      v_page := p_page;
    END IF;
    SELECT COALESCE(array_agg(DISTINCT w ORDER BY w), ARRAY[]::text[]) INTO v_body
    FROM (
      SELECT left(lower(btrim(regexp_replace(x, '\s+', ' ', 'g'))), 40) AS w
      FROM jsonb_array_elements_text(
        CASE WHEN jsonb_typeof(v_row -> 'body') = 'array' THEN v_row -> 'body' ELSE '[]'::jsonb END) x
    ) b
    WHERE length(w) >= 3;
    v_body := v_body[1:6];
    v_grade := left(btrim(COALESCE(v_row ->> 'grade', '')), 40);
    IF v_grade = '' THEN v_grade := NULL; END IF;

    v_key := v_code || '|' || COALESCE(v_engine, '') || '|' || COALESCE(v_drive, '') || '|' ||
             COALESCE(array_to_string(v_body, ','), '');
    IF v_key = ANY (v_seen) THEN CONTINUE; END IF;
    v_seen := v_seen || v_key;

    v_kept := v_kept || jsonb_build_object(
      'code', v_code,
      'engine', v_engine,
      'engine_cc', v_engine_cc,
      'drive', v_drive,
      'gearbox', v_gearbox,
      'fuel', v_fuel,
      'body', to_jsonb(v_body),
      'grade', v_grade,
      'page', v_page);
    v_added := v_added + 1;
  END LOOP;

  IF v_added = 0 THEN
    RETURN 0;
  END IF;

  SELECT array_agg(DISTINCT upper(btrim(t ->> 'code')) ORDER BY upper(btrim(t ->> 'code'))) INTO v_codes
  FROM jsonb_array_elements(v_kept) t
  WHERE btrim(COALESCE(t ->> 'code', '')) <> '';

  IF COALESCE(cardinality(m.model_codes), 0) = 0
     OR (SELECT bool_and(upper(btrim(u.x)) = ANY (v_codes)) FROM unnest(m.model_codes) AS u(x)) THEN
    v_models := v_codes[1:20];
  ELSE
    v_models := m.model_codes;
  END IF;

  UPDATE public.maintenance_manual
  SET type_codes = v_kept,
      model_codes = v_models,
      updated_at = now()
  WHERE id = p_manual_id;

  PERFORM public.mm_book_details_write(p_manual_id);

  RETURN v_added;
END;
$function$;

CREATE OR REPLACE FUNCTION public.catalog_placeholder_pass(p_make text DEFAULT NULL::text, p_apply boolean DEFAULT false)
 RETURNS TABLE(vehicle_catalog_id uuid, car text, decision text, changed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r record;
  v_status text;
  v_reason text;
BEGIN
  FOR r IN
    WITH books AS MATERIALIZED (
      SELECT m.id, m.model, m.models, m.model_codes, lower(btrim(m.make)) AS mk
      FROM public.maintenance_manual m
      WHERE m.status = 'checked' AND m.make IS NOT NULL
        AND (p_make IS NULL OR lower(btrim(m.make)) = lower(btrim(p_make)))
    ), cars AS MATERIALIZED (
      SELECT v.id, v.make, v.model, v.chassis_code, v.production_start_year, v.status, v.status_reason,
             lower(btrim(v.make)) AS mk, private.frame_code_key(v.chassis_code) AS frame
      FROM public.vehicle_catalog v
      LEFT JOIN public.vehicle_manual_status ms ON ms.vehicle_catalog_id = v.id
      WHERE v.merged_into_id IS NULL
        AND (p_make IS NULL OR lower(btrim(v.make)) = lower(btrim(p_make)))
        AND (v.status <> 'retired' OR v.status_reason LIKE 'placeholder_hidden:%')
        AND (ms.manual_status IS DISTINCT FROM 'verified' OR v.status_reason IS NOT NULL)
    ), judged AS MATERIALIZED (
      SELECT c.*,
             EXISTS (SELECT 1 FROM books b WHERE b.mk = c.mk AND private.mm_same_book_model(b.model, b.models, c.model)) AS has_book,
             -- A book being read again still backs its cars: they stay in sight while its pages are read.
             EXISTS (
               SELECT 1 FROM public.maintenance_manual_spec_row_car sc
               JOIN public.maintenance_manual_spec_row s ON s.id = sc.spec_row_id AND s.status = 'active'
               JOIN public.maintenance_manual b ON b.id = s.manual_id AND b.status IN ('checked', 'reading', 'waiting_check')
               WHERE sc.vehicle_catalog_id = c.id
             ) OR EXISTS (
               SELECT 1 FROM public.vehicle_catalog v
               JOIN public.maintenance_manual b ON b.id = v.added_from_manual_id AND b.status IN ('checked', 'reading', 'waiting_check')
               WHERE v.id = c.id
             ) AS backed
      FROM cars c
    )
    SELECT j.id, j.status, j.status_reason,
           concat_ws(' ', j.make, j.model, j.chassis_code, j.production_start_year) AS car,
           CASE
             WHEN NOT j.has_book THEN 'no_book'
             -- A book still being read or waiting for its check covers the car: it must stay in sight for that book.
             WHEN EXISTS (
               SELECT 1 FROM public.maintenance_manual m
               WHERE m.status IN ('reading', 'waiting_check') AND lower(btrim(m.make)) = j.mk
                 AND private.mm_same_book_model(m.model, m.models, j.model)
                 AND public.mm_manual_covers_car(m.id, j.id) IS NULL
             ) THEN 'keep'
             WHEN j.backed OR EXISTS (
               SELECT 1 FROM books b
               WHERE b.mk = j.mk AND private.mm_same_book_model(b.model, b.models, j.model)
                 AND public.mm_manual_covers_car(b.id, j.id) IS NULL
             ) THEN 'keep'
             WHEN j.frame IS NOT NULL AND EXISTS (
               SELECT 1 FROM books b CROSS JOIN LATERAL unnest(b.model_codes) AS x(code)
               WHERE b.mk = j.mk AND private.frame_code_key(x.code) = j.frame
             ) THEN 'years'
             WHEN private.vehicle_catalog_in_use(j.id) THEN 'person'
             ELSE 'hide'
           END AS decision
    FROM judged j
    ORDER BY j.make, j.model, j.production_start_year, j.id
  LOOP
    IF r.decision = 'hide' THEN
      v_status := 'retired';
      v_reason := CASE WHEN r.status = 'retired' THEN r.status_reason ELSE 'placeholder_hidden:' || r.status END;
    ELSE
      v_status := CASE
        WHEN r.status = 'retired' THEN coalesce(nullif(split_part(r.status_reason, ':', 2), ''), 'active')
        ELSE r.status END;
      v_reason := CASE r.decision
        WHEN 'years' THEN 'no_manual_for_years'
        WHEN 'person' THEN 'placeholder_in_use'
        ELSE CASE
          WHEN r.status_reason LIKE 'placeholder_hidden:%' OR r.status_reason IN ('no_manual_for_years', 'placeholder_in_use') THEN NULL
          ELSE r.status_reason END
        END;
    END IF;

    vehicle_catalog_id := r.id;
    car := r.car;
    decision := r.decision;
    changed := v_status IS DISTINCT FROM r.status OR v_reason IS DISTINCT FROM r.status_reason;
    -- It was added again while this copy was hidden: this copy stays hidden.
    IF changed AND r.status = 'retired' AND v_status <> 'retired' AND private.vehicle_live_twin(r.id) IS NOT NULL THEN
      changed := false;
    END IF;
    IF changed AND p_apply THEN
      BEGIN
        UPDATE public.vehicle_catalog v
        SET status = v_status,
            status_reason = v_reason,
            retired_at = CASE WHEN v_status = 'retired' THEN coalesce(v.retired_at, now()) END,
            updated_at = now()
        WHERE v.id = r.id;
        IF r.status = 'retired' AND v_status <> 'retired' AND r.decision = 'keep' THEN
          -- The books were read while it was hidden: match it to them now.
          INSERT INTO public.maintenance_manual_car_match (vehicle_catalog_id) VALUES (r.id)
          ON CONFLICT ON CONSTRAINT maintenance_manual_car_match_pkey DO UPDATE SET queued_at = now(), attempts = 0, last_error = NULL;
        END IF;
      EXCEPTION WHEN unique_violation THEN
        -- The same car was added again while this copy was hidden: the copy stays hidden.
        changed := false;
      END;
    END IF;
    IF changed OR r.decision IN ('years', 'person', 'hide') THEN
      RETURN NEXT;
    END IF;
  END LOOP;
END;
$function$;

-- The fuel decides which manuals cover a car, so a corrected fuel must send the car back to its manuals.
DROP TRIGGER IF EXISTS mm_queue_car_match_fuel ON public.vehicle_catalog;
CREATE TRIGGER mm_queue_car_match_fuel
  AFTER UPDATE OF fuel_type, fuel_category ON public.vehicle_catalog
  FOR EACH ROW
  WHEN (OLD.powertrain IS DISTINCT FROM NEW.powertrain)
  EXECUTE FUNCTION private.mm_queue_car_match();
