-- Batch C1 (paste into the Supabase SQL editor, all of it, once).
-- Adds the book's words on cars + keeps body/frame words from the model-code table.

-- Batch C1: the book's model-code (型式) table is law. Its printed body / frame words go onto the cars it names.
--
-- 1. vehicle_catalog.book_details  text[]  the printed words for that car's code, e.g. {bus, short frame}
--    + book_details_manual_id / book_details_page (which book and page said so).
-- 2. maintenance_manual_type_codes_save keeps each row's body words and grade, and no longer folds a short-frame row
--    and a long-frame row of one code into one (the dedupe key now includes the body).
-- 3. public.mm_book_details_write(manual): every catalogue car the book covers (mm_manual_covers_car) whose chassis code
--    the table prints gets the row's words. Blank drive / gearbox / engine code are filled from the same row when the
--    rows agree. Owner-set values (*_source = 'owner') are never touched.

ALTER TABLE public.vehicle_catalog
  ADD COLUMN IF NOT EXISTS book_details text[],
  ADD COLUMN IF NOT EXISTS book_details_manual_id uuid,
  ADD COLUMN IF NOT EXISTS book_details_page integer;

COMMENT ON COLUMN public.vehicle_catalog.book_details IS
  'Batch C1: the body / frame words the maker''s own model-code table prints for this car (lower case, English).';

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
  -- What the book already holds, by code and engine and drive and body: the same printed build is never kept twice,
  -- and a short-frame row and a long-frame row of one code stay two rows (Batch C1).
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

    -- A 型式 code is letters and digits together (NCP58G, S710M, KDH201V), never a word.
    v_code := upper(regexp_replace(btrim(COALESCE(v_row ->> 'code', '')), '\s+', '', 'g'));
    IF v_code !~ '^[A-Z0-9-]{2,20}$' OR v_code !~ '[A-Z]' OR v_code !~ '[0-9]' THEN CONTINUE; END IF;

    v_engine := upper(regexp_replace(btrim(COALESCE(v_row ->> 'engine', '')), '\s+', '', 'g'));
    IF v_engine !~ '^[A-Z0-9-]{2,20}$' OR v_engine !~ '[A-Z]' OR v_engine !~ '[0-9]' THEN v_engine := NULL; END IF;
    -- Step D (D-5): the engine size the SAME printed row names (排気量 / engine displacement), in cc.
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
    -- Batch C1: the body / frame words the SAME row prints (English, lower case, at most 6 short phrases), and its grade.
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

  -- A book that prints no model code on its cover gets the codes its own 型式 rows print (item 2). A cover's list is
  -- the book's own and is never replaced; a list that already came from these rows (every code it holds is one of
  -- them) keeps growing as more pages print more codes — a 4WD code printed on a later page is not lost.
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

  -- Batch C1: the cars this table names carry its words from now on.
  PERFORM public.mm_book_details_write(p_manual_id);

  RETURN v_added;
END;
$function$;

-- The writer. Small by design: one book's rows (≤ 400) against the cars of that book's make + models only.
CREATE OR REPLACE FUNCTION public.mm_book_details_write(p_manual_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  m public.maintenance_manual%ROWTYPE;
  v_names text[];
  v_done integer := 0;
  r record;
BEGIN
  SELECT * INTO m FROM public.maintenance_manual WHERE id = p_manual_id;
  IF NOT FOUND OR jsonb_typeof(m.type_codes) <> 'array' OR jsonb_array_length(m.type_codes) = 0 THEN
    RETURN 0;
  END IF;
  v_names := ARRAY(SELECT DISTINCT lower(btrim(x))
                   FROM unnest(COALESCE(m.models, ARRAY[]::text[]) || ARRAY[m.model]) x
                   WHERE btrim(COALESCE(x, '')) <> '');

  FOR r IN
    WITH rows AS (
      SELECT upper(btrim(t ->> 'code')) AS code,
             NULLIF(upper(btrim(COALESCE(t ->> 'engine', ''))), '') AS engine,
             NULLIF(upper(btrim(COALESCE(t ->> 'drive', ''))), '') AS drive,
             NULLIF(upper(btrim(COALESCE(t ->> 'gearbox', ''))), '') AS gearbox,
             CASE WHEN jsonb_typeof(t -> 'body') = 'array' THEN t -> 'body' ELSE '[]'::jsonb END AS body,
             NULLIF(regexp_replace(COALESCE(t ->> 'page', ''), '[^0-9]', '', 'g'), '')::integer AS page
      FROM jsonb_array_elements(m.type_codes) t
      WHERE btrim(COALESCE(t ->> 'code', '')) <> ''
    ),
    cars AS (
      SELECT c.id, c.drivetrain, c.drivetrain_source, c.transmission, c.transmission_source, c.engine_code,
             upper(btrim(c.chassis_code)) AS code, upper(btrim(COALESCE(c.engine_code, ''))) AS car_engine
      FROM public.vehicle_catalog c
      WHERE lower(btrim(c.make)) = lower(btrim(m.make))
        AND lower(btrim(c.model)) = ANY (v_names)
        AND btrim(COALESCE(c.chassis_code, '')) <> ''
    ),
    hits AS (
      SELECT c.*, w.engine, w.drive, w.gearbox, w.body, w.page
      FROM cars c
      JOIN rows w ON w.code = c.code
      -- The row's engine, when printed, must be the car's (1GD-FTV vs 3GD-FTV); a car with no engine yet is fine.
      WHERE w.engine IS NULL OR c.car_engine = '' OR c.car_engine = w.engine
         OR c.car_engine LIKE w.engine || '-%' OR w.engine LIKE c.car_engine || '-%'
    )
    SELECT h.id,
           max(h.drivetrain) AS drivetrain, max(h.drivetrain_source) AS drivetrain_source,
           max(h.transmission) AS transmission, max(h.transmission_source) AS transmission_source,
           max(h.engine_code) AS engine_code,
           ARRAY(SELECT DISTINCT b FROM hits h2, jsonb_array_elements_text(h2.body) b
                 WHERE h2.id = h.id ORDER BY b) AS details,
           min(h.page) AS page,
           CASE WHEN count(DISTINCT h.drive) = 1 THEN max(h.drive) END AS drive,
           CASE WHEN count(DISTINCT h.gearbox) = 1 THEN max(h.gearbox) END AS gearbox,
           CASE WHEN count(DISTINCT h.engine) = 1 THEN max(h.engine) END AS engine
    FROM hits h
    GROUP BY h.id
  LOOP
    -- The same gate every other book step uses: the book covers this car (years, market, powertrain).
    CONTINUE WHEN public.mm_manual_covers_car(p_manual_id, r.id) IS NOT NULL;

    UPDATE public.vehicle_catalog c
    SET book_details = CASE WHEN cardinality(r.details) > 0 THEN r.details ELSE c.book_details END,
        book_details_manual_id = CASE WHEN cardinality(r.details) > 0 THEN p_manual_id ELSE c.book_details_manual_id END,
        book_details_page = CASE WHEN cardinality(r.details) > 0 THEN r.page ELSE c.book_details_page END,
        drivetrain = CASE WHEN btrim(COALESCE(c.drivetrain, '')) = '' AND COALESCE(c.drivetrain_source, '') <> 'owner'
                          THEN COALESCE(r.drive, c.drivetrain) ELSE c.drivetrain END,
        drivetrain_source = CASE WHEN btrim(COALESCE(c.drivetrain, '')) = '' AND COALESCE(c.drivetrain_source, '') <> 'owner'
                                  AND r.drive IS NOT NULL THEN 'book' ELSE c.drivetrain_source END,
        transmission = CASE WHEN btrim(COALESCE(c.transmission, '')) = '' AND COALESCE(c.transmission_source, '') <> 'owner'
                            THEN COALESCE(r.gearbox, c.transmission) ELSE c.transmission END,
        transmission_source = CASE WHEN btrim(COALESCE(c.transmission, '')) = '' AND COALESCE(c.transmission_source, '') <> 'owner'
                                    AND r.gearbox IS NOT NULL THEN 'book' ELSE c.transmission_source END,
        engine_code = CASE WHEN btrim(COALESCE(c.engine_code, '')) = '' THEN COALESCE(r.engine, c.engine_code)
                           ELSE c.engine_code END
    WHERE c.id = r.id
      AND (c.book_details IS DISTINCT FROM CASE WHEN cardinality(r.details) > 0 THEN r.details ELSE c.book_details END
           OR (btrim(COALESCE(c.drivetrain, '')) = '' AND r.drive IS NOT NULL)
           OR (btrim(COALESCE(c.transmission, '')) = '' AND r.gearbox IS NOT NULL)
           OR (btrim(COALESCE(c.engine_code, '')) = '' AND r.engine IS NOT NULL));
    IF FOUND THEN
      v_done := v_done + 1;
    END IF;
  END LOOP;

  RETURN v_done;
END;
$function$;

REVOKE ALL ON FUNCTION public.mm_book_details_write(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_book_details_write(uuid) TO service_role;

-- A car whose book words change is matched again (the same queue a drive / gearbox change uses), so its books'
-- figures are placed on it again with the new words (Batch C2 reads the same queue).
DROP TRIGGER IF EXISTS mm_queue_car_match_book_details ON public.vehicle_catalog;
CREATE TRIGGER mm_queue_car_match_book_details
  AFTER UPDATE OF book_details ON public.vehicle_catalog
  FOR EACH ROW
  WHEN (OLD.book_details IS DISTINCT FROM NEW.book_details)
  EXECUTE FUNCTION private.mm_queue_car_match();

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261206171240', 'mm_book_details_on_cars') ON CONFLICT (version) DO NOTHING;
