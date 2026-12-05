-- Step B paste copy (docs/manuals-waiting-to-zero-plan.md §2 W-02 / W-03 / W-15, 5 Dec 2026). This is the SAME SQL as
-- supabase/migrations/20261205161712_mm_waiting_stepb_cars.sql, plus the logbook line at the end (the file in
-- supabase/migrations/ never carries that line: supabase db start records it itself, and CI replays the migrations).
--
-- Paste it once. Then run supabase/tests/mm_waiting_stepB_CHECK.sql (it always rolls back; expect "STEP B CHECK PASSED").
-- Then, in Dominion → Vehicles → car library, press "Run on everything waiting" (or let the worker decide three books a
-- minute): each book's decide now fills its blank car fields, adds the versions it prints, and takes off a car it does
-- not cover. Measure on three books first with (this WRITES new cars, each logged and stamped; it approves nothing):
--   SELECT * FROM public.mm_add_missing_cars_from_books(p_book_limit => 3);
-- and repeat with the returned next_after until done.
--
-- Nothing on live changes except the rule's own functions, the new proof columns on vehicle_catalog, and ONE
-- mm_decide_rule_change row: every value is still approved by the ordinary decide, under its run id, so "Undo Roam's
-- approvals from this run" keeps working.
-- Step B (docs/manuals-waiting-to-zero-plan.md §2 W-02 / W-03 / W-15), 5 Dec 2026.
--
-- W-02 — a car version the book prints and the catalogue lacks is added from the book.
--   The version may come from the book's own 型式 table (code, engine, drive, gearbox, fuel, page) or from the words a
--   value prints (4WD / 2WD, manual / automatic, turbo, petrol / diesel, an engine size on its page, a load class in kg).
--   Only what the book proves is written: maker, model, its years (inside the template's years), its market, the printed
--   engine code / size, and the printed drive / gearbox / turbo / load / fuel. The model code is left blank when the book
--   prints none (Honda). Every new car carries added_from_manual_id + added_from_page and a plain-words market evidence,
--   and is queued on maintenance_manual_car_match so the book's waiting values are placed again by the usual rule.
--   It runs per book inside the decide (upload, the worker and "Run on everything waiting" all reach it through
--   private.mm_decide_apply_book), so the walk's own pace — a few books a call — is the pace of this pass. The batch
--   function public.mm_add_missing_cars_from_books measures it on a few books at a time.
--
-- W-03 — a car with a blank drive / gearbox / fuel type takes it from the book's own 型式 row.
--   Only a row that prints the car's own model code (chassis_code) and that field writes it, with the same proof stamp
--   as the Step 5a engine-type fill (source = manual, the evidence, when). An owner's or an existing value is never
--   touched, and the car is queued so its book's waiting values are placed again.
--
-- W-15 — a value never claims a car its book does not cover.
--   public.mm_decide_classify now counts a claim only for a car its own book covers
--   (public.mm_manual_covers_car(book, car) IS NULL), so a car outside a book's dates can no longer make two books
--   "disagree". private.mm_untick_uncovered_cars takes such a car off the value with the book's own reason in the note,
--   and marks the other books of the same market "to decide".
--
-- Every write is a per-row PL/pgSQL helper with `SET search_path = ''` that refuses to overwrite an owner's answer,
-- writes one before/after row to dominion_audit_log, and is best-effort when called from the decide: a problem here never
-- stops the decision. Keys and values are compared with private.mm_spec_key_of / private.mm_spec_value_core, never raw.
-- The paste copy for production is docs/manuals_waiting_stepB_LIVE_apply.sql (plus the logbook line).

-- ---------------------------------------------------------------------------
-- 1. The catalogue's proof stamps: added_from_page, and the three fields W-03 fills
-- ---------------------------------------------------------------------------
ALTER TABLE public.vehicle_catalog
  ADD COLUMN IF NOT EXISTS added_from_page integer;

COMMENT ON COLUMN public.vehicle_catalog.added_from_page IS
  'Step B (W-02): the PDF page of the maker''s book row that proved this car, when the book printed one. Shown beside "added from a manual".';

ALTER TABLE public.vehicle_catalog
  ADD COLUMN IF NOT EXISTS drivetrain_source text,
  ADD COLUMN IF NOT EXISTS drivetrain_evidence text,
  ADD COLUMN IF NOT EXISTS drivetrain_set_at timestamptz,
  ADD COLUMN IF NOT EXISTS transmission_source text,
  ADD COLUMN IF NOT EXISTS transmission_evidence text,
  ADD COLUMN IF NOT EXISTS transmission_set_at timestamptz,
  ADD COLUMN IF NOT EXISTS fuel_type_source text,
  ADD COLUMN IF NOT EXISTS fuel_type_evidence text,
  ADD COLUMN IF NOT EXISTS fuel_type_set_at timestamptz;

COMMENT ON COLUMN public.vehicle_catalog.drivetrain_source IS
  'Step B (W-03): how the drive was set — manual (the book''s own 型式 row printed the car''s code and its drive), owner, or import. NULL = never proven.';
COMMENT ON COLUMN public.vehicle_catalog.transmission_source IS
  'Step B (W-03): how the gearbox was set — manual (the book''s own 型式 row printed the car''s code and its gearbox), owner, or import. NULL = never proven.';
COMMENT ON COLUMN public.vehicle_catalog.fuel_type_source IS
  'Step B (W-03): how fuel_type was set — manual (the book''s own 型式 row printed the car''s code and its fuel), owner, or import. NULL = never proven.';

-- ---------------------------------------------------------------------------
-- 2. Small helpers: the book's own words, as the catalogue writes them
-- ---------------------------------------------------------------------------
-- The printed fuel word (ガソリン / ディーゼル / LPG / hybrid) as the catalogue's fuel_type. Mirrors fuelToEngineType in
-- supabase/functions/_fleet-server/maintenance_manual_cars.ts: the same book word gives the same catalogue word.
CREATE OR REPLACE FUNCTION private.mm_book_fuel_word(p_word text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $fn$
  SELECT CASE
    WHEN NULLIF(btrim(COALESCE(p_word, '')), '') IS NULL THEN NULL
    WHEN p_word ~* 'plug-?in|phev|プラグイン' THEN 'Plug-in Hybrid'
    WHEN p_word ~* 'ハイブリッド|hybrid|\mhev\M|\mmhev\M' THEN 'Hybrid'
    WHEN p_word ~* 'ディーゼル|diesel|軽油' THEN 'Diesel'
    WHEN p_word ~* '\mlpg\M|液化石油' THEN 'LPG'
    WHEN p_word ~* '\mcng\M|天然ガス|compressed natural' THEN 'CNG'
    WHEN p_word ~* '電気|\belectric\b|\bbev\b' THEN 'Electric'
    WHEN p_word ~* '燃料電池|fuel ?cell' THEN 'Fuel Cell'
    WHEN p_word ~* 'ガソリン|gasoline|petrol|unleaded|レギュラー|ハイオク' THEN 'Petrol'
    ELSE NULL
  END;
$fn$;

COMMENT ON FUNCTION private.mm_book_fuel_word(text) IS
  'Step B (W-02 / W-03): the catalogue fuel_type a book''s printed fuel word proves (ガソリン → Petrol, ディーゼル → Diesel, …). NULL = a word Roam does not know, so nothing is filled.';

-- The printed gearbox word as the catalogue's transmission.
CREATE OR REPLACE FUNCTION private.mm_book_gearbox_word(p_word text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $fn$
  SELECT CASE lower(btrim(COALESCE(p_word, '')))
    WHEN 'cvt' THEN 'CVT'
    WHEN 'ecvt' THEN 'eCVT'
    WHEN 'e-cvt' THEN 'eCVT'
    WHEN 'e.cvt' THEN 'eCVT'
    WHEN 'dct' THEN 'DCT'
    WHEN 'amt' THEN 'AMT'
    WHEN 'mt' THEN 'MT'
    WHEN 'at' THEN 'AT'
    ELSE NULL
  END;
$fn$;

COMMENT ON FUNCTION private.mm_book_gearbox_word(text) IS
  'Step B (W-02 / W-03): the catalogue transmission a book''s printed gearbox word proves (cvt → CVT, mt → MT, …). NULL = a word Roam does not know.';

-- A car's drive as one of the four words the rule speaks ("4WD", "2WD", …).
CREATE OR REPLACE FUNCTION private.mm_car_drive_word(p_drivetrain text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $fn$
  SELECT CASE upper(btrim(COALESCE(p_drivetrain, '')))
    WHEN '4WD' THEN '4WD'
    WHEN 'AWD' THEN 'AWD'
    WHEN '2WD' THEN '2WD'
    WHEN 'FWD' THEN 'FWD'
    WHEN 'FF' THEN '2WD'
    WHEN 'FR' THEN '2WD'
    WHEN 'RWD' THEN '2WD'
    ELSE NULL
  END;
$fn$;

COMMENT ON FUNCTION private.mm_car_drive_word(text) IS
  'Step B (W-02): a catalogue car''s drive as the rule speaks it (FF / FR / RWD count as two-wheel drive). NULL = not recorded.';

-- Whether a car's gearbox is one kind: "manual" or "automatic" (CVT / AT / DCT / AMT are all automatic). A car recorded
-- with both ("4AT / MT") answers true for both, exactly as the placement rule reads it.
CREATE OR REPLACE FUNCTION private.mm_car_has_gearbox(p_transmission text, p_kind text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $fn$
  SELECT CASE lower(btrim(COALESCE(p_kind, '')))
    WHEN 'manual' THEN COALESCE(p_transmission, '') ~* '(^|[^a-z])(\d+ ?)?mt\M|manual'
    WHEN 'automatic' THEN COALESCE(p_transmission, '') ~* '(^|[^a-z])(\d+ ?)?at\M|automatic|cvt|multidrive|\mdct\M|\mamt\M|ecvt'
    ELSE false
  END;
$fn$;

COMMENT ON FUNCTION private.mm_car_has_gearbox(text, text) IS
  'Step B (W-02): whether a catalogue car''s gearbox is manual or automatic (CVT / AT / DCT / AMT count as automatic). A car recorded with both answers true for both.';

-- A car's fuel kind: diesel / petrol / hybrid / lpg / cng / electric / hydrogen.
CREATE OR REPLACE FUNCTION private.mm_car_fuel_kind(p_fuel_type text, p_fuel_category text, p_fuel text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $fn$
  SELECT CASE
    WHEN concat_ws(' ', p_fuel_type, p_fuel_category, p_fuel) ~* 'diesel|軽油' THEN 'diesel'
    WHEN concat_ws(' ', p_fuel_type, p_fuel_category, p_fuel) ~* 'hybrid' THEN 'hybrid'
    WHEN concat_ws(' ', p_fuel_type, p_fuel_category, p_fuel) ~* '\mlpg\M' THEN 'lpg'
    WHEN concat_ws(' ', p_fuel_type, p_fuel_category, p_fuel) ~* '\mcng\M' THEN 'cng'
    WHEN concat_ws(' ', p_fuel_type, p_fuel_category, p_fuel) ~* 'electric' THEN 'electric'
    WHEN concat_ws(' ', p_fuel_type, p_fuel_category, p_fuel) ~* 'hydrogen|fuel cell' THEN 'hydrogen'
    WHEN concat_ws(' ', p_fuel_type, p_fuel_category, p_fuel) ~* 'petrol|gasoline|gas' THEN 'petrol'
    ELSE NULL
  END;
$fn$;

COMMENT ON FUNCTION private.mm_car_fuel_kind(text, text, text) IS
  'Step B (W-02): a catalogue car''s fuel as one kind (diesel / petrol / hybrid / lpg / cng / electric / hydrogen). NULL = not recorded.';

-- ---------------------------------------------------------------------------
-- 3. W-03: one car's blank drive / gearbox / fuel type, from the book's own row
-- ---------------------------------------------------------------------------
-- The same shape as public.mm_car_engine_type_set (Step 5a): an EMPTY field only, an owner's answer never touched, the
-- proof written beside it, one before/after history row, and the car queued so its book's values are placed again.
CREATE OR REPLACE FUNCTION private.mm_car_book_field_set(
  p_car_id uuid,
  p_field text,
  p_value text,
  p_evidence text,
  p_manual_id uuid DEFAULT NULL::uuid,
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_field text := lower(btrim(COALESCE(p_field, '')));
  v_value text := left(btrim(COALESCE(p_value, '')), 40);
  v_evidence text := left(btrim(COALESCE(p_evidence, '')), 500);
  v_car public.vehicle_catalog%ROWTYPE;
  v_old text;
  v_set boolean := false;
BEGIN
  IF v_field NOT IN ('drivetrain', 'transmission', 'fuel_type') THEN
    RAISE EXCEPTION 'only drivetrain, transmission or fuel_type can be proven from a book row';
  END IF;
  IF v_value = '' THEN
    RETURN false;
  END IF;
  IF v_evidence = '' THEN
    RAISE EXCEPTION 'a proven field names its proof';
  END IF;

  SELECT * INTO v_car FROM public.vehicle_catalog vc WHERE vc.id = p_car_id FOR UPDATE;
  IF NOT FOUND OR v_car.merged_into_id IS NOT NULL OR COALESCE(v_car.status, 'active') <> 'active' THEN
    RETURN false;
  END IF;

  IF v_field = 'drivetrain' THEN
    v_old := v_car.drivetrain;
    IF NULLIF(btrim(COALESCE(v_old, '')), '') IS NOT NULL OR v_car.drivetrain_source = 'owner' THEN
      RETURN false;
    END IF;
  ELSIF v_field = 'transmission' THEN
    v_old := v_car.transmission;
    IF NULLIF(btrim(COALESCE(v_old, '')), '') IS NOT NULL OR v_car.transmission_source = 'owner' THEN
      RETURN false;
    END IF;
  ELSE
    v_old := v_car.fuel_type;
    IF NULLIF(btrim(COALESCE(v_old, '')), '') IS NOT NULL OR v_car.fuel_type_source = 'owner' THEN
      RETURN false;
    END IF;
  END IF;

  BEGIN
    IF v_field = 'drivetrain' THEN
      UPDATE public.vehicle_catalog
      SET drivetrain = v_value,
          drivetrain_source = 'manual',
          drivetrain_evidence = v_evidence,
          drivetrain_set_at = now(),
          updated_at = now()
      WHERE id = p_car_id
        AND NULLIF(btrim(COALESCE(drivetrain, '')), '') IS NULL
        AND drivetrain_source IS DISTINCT FROM 'owner';
    ELSIF v_field = 'transmission' THEN
      UPDATE public.vehicle_catalog
      SET transmission = v_value,
          transmission_source = 'manual',
          transmission_evidence = v_evidence,
          transmission_set_at = now(),
          updated_at = now()
      WHERE id = p_car_id
        AND NULLIF(btrim(COALESCE(transmission, '')), '') IS NULL
        AND transmission_source IS DISTINCT FROM 'owner';
    ELSE
      UPDATE public.vehicle_catalog
      SET fuel_type = v_value,
          fuel_type_source = 'manual',
          fuel_type_evidence = v_evidence,
          fuel_type_set_at = now(),
          updated_at = now()
      WHERE id = p_car_id
        AND NULLIF(btrim(COALESCE(fuel_type, '')), '') IS NULL
        AND fuel_type_source IS DISTINCT FROM 'owner';
    END IF;
    v_set := FOUND;
  EXCEPTION WHEN unique_violation THEN
    -- The field is part of the catalogue's identity: a row that becomes the same car as another one is left alone.
    RETURN false;
  END;

  IF NOT v_set THEN
    RETURN false;
  END IF;

  INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  VALUES (p_actor,
          CASE v_field WHEN 'drivetrain' THEN 'manual_drivetrain_from_book'
                       WHEN 'transmission' THEN 'manual_transmission_from_book'
                       ELSE 'manual_fuel_type_from_book' END,
          'vehicle_catalog', p_car_id::text,
          jsonb_build_object(v_field, v_old),
          jsonb_build_object(v_field, v_value, v_field || '_source', 'manual',
                             v_field || '_evidence', v_evidence, v_field || '_set_at', now(),
                             'manual_id', p_manual_id));

  -- The drive / gearbox / fuel word changes which of the book's values fit the car, so it is placed again.
  INSERT INTO public.maintenance_manual_car_match (vehicle_catalog_id)
  VALUES (p_car_id)
  ON CONFLICT (vehicle_catalog_id) DO UPDATE
  SET queued_at = now(), attempts = 0, last_error = NULL;

  RETURN true;
END;
$fn$;

COMMENT ON FUNCTION private.mm_car_book_field_set(uuid, text, text, text, uuid, uuid) IS
  'Step B (W-03): fill ONE EMPTY catalogue field (drivetrain / transmission / fuel_type) from a book row that printed the car''s own code — stamped manual with the evidence, an existing or owner value never changed, logged, and the car queued for placement.';

REVOKE ALL ON FUNCTION private.mm_car_book_field_set(uuid, text, text, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_car_book_field_set(uuid, text, text, text, uuid, uuid) TO service_role;

-- The per-book pass: every printed 型式 row, the cars carrying that code, and the blanks it proves.
CREATE OR REPLACE FUNCTION public.mm_fill_car_fields_from_book(
  p_manual_id uuid,
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS TABLE (drivetrains integer, gearboxes integer, fuels integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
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
    v_fuel := private.mm_book_fuel_word(t ->> 'fuel');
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
$fn$;

COMMENT ON FUNCTION public.mm_fill_car_fields_from_book(uuid, uuid) IS
  'Step B (W-03): for one book, fill the blank drive / gearbox / fuel_type of every car its own 型式 row names by that car''s model code, through the one writer (proof stamped, owner values never touched). Returns how many fields it filled. Runs per book inside the decide.';

REVOKE ALL ON FUNCTION public.mm_fill_car_fields_from_book(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_fill_car_fields_from_book(uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 4. W-02: the new catalogue car, built from a book row
-- ---------------------------------------------------------------------------
-- The one insert. Everything shared with the template car (body, doors, seats, class, trims) is copied; only the facts
-- the book proves are overridden. The years are the book's years cut inside the template's, never wider; the market and
-- the proof stamps are the book's. A row that would duplicate another car is skipped (never an error).
CREATE OR REPLACE FUNCTION private.mm_car_add_from_book(
  p_manual_id uuid,
  p_template_id uuid,
  p_overrides jsonb,
  p_page integer,
  p_reason text,
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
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
$fn$;

COMMENT ON FUNCTION private.mm_car_add_from_book(uuid, uuid, jsonb, integer, text, uuid) IS
  'Step B (W-02): insert ONE catalogue version the book prints, copied from a car the book is for and overridden only with what the book proves. Years are the book''s inside the template''s; the row carries added_from_manual_id + added_from_page; a duplicate row is skipped; the car is queued so the book''s values are placed on it.';

REVOKE ALL ON FUNCTION private.mm_car_add_from_book(uuid, uuid, jsonb, integer, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_car_add_from_book(uuid, uuid, jsonb, integer, text, uuid) TO service_role;

-- The per-book pass. Version sources, in order:
--   1. the book's own 型式 rows (code, engine, drive, gearbox, fuel, page) — the book printed the build;
--   2. the words its waiting values print (4WD / 2WD, manual / automatic, turbo, petrol / diesel, a load class in kg);
--   3. the engine size its specifications page prints (page_engine_cc) when a value came from that page.
-- A version that a car the book covers already has is never added. Never a car the book does not print: every add needs
-- a printed row / word / page size AND a template car the book covers.
CREATE OR REPLACE FUNCTION public.mm_add_missing_cars_from_book(
  p_manual_id uuid,
  p_actor uuid DEFAULT NULL::uuid,
  p_limit integer DEFAULT 8
)
RETURNS TABLE (cars_added integer, versions_seen integer, stopped text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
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
  v_engine_row record;
  v_same_fuel record;
  v_have_same_fuel boolean;
  v_fuel_type_out text;
  v_fuel_cat_out text;
  v_fuel_word_out text;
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
    v_drive := private.mm_car_drive_word(t ->> 'drive');
    v_gear := private.mm_book_gearbox_word(t ->> 'gearbox');
    v_fuel := private.mm_book_fuel_word(t ->> 'fuel');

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
        AND (v_drive IS NULL OR private.mm_car_drive_word(vc.drivetrain) = v_drive)
        AND (v_gear IS NULL OR private.mm_book_gearbox_word(vc.transmission) = v_gear
             OR (private.mm_book_gearbox_word(vc.transmission) IS NULL
                 AND private.mm_car_has_gearbox(vc.transmission,
                     CASE WHEN v_gear = 'MT' THEN 'manual' ELSE 'automatic' END)))
        AND (v_fuel IS NULL OR private.mm_car_fuel_kind(vc.fuel_type, vc.fuel_category, vc.fuel) = lower(v_fuel))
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
    v_have_same_fuel := false;
    v_fuel_type_out := v_tpl_row.fuel_type;
    v_fuel_cat_out := v_tpl_row.fuel_category;
    v_fuel_word_out := v_tpl_row.fuel;
    IF v_fuel IS NOT NULL
       AND lower(v_fuel) IS DISTINCT FROM private.mm_car_fuel_kind(v_tpl_row.fuel_type, v_tpl_row.fuel_category, v_tpl_row.fuel) THEN
      SELECT vc.fuel_type, vc.fuel_category, vc.fuel INTO v_same_fuel
      FROM public.vehicle_catalog vc
      WHERE COALESCE(vc.status, 'active') = 'active' AND vc.merged_into_id IS NULL
        AND lower(btrim(vc.make)) = lower(btrim(m.make))
        AND private.mm_car_fuel_kind(vc.fuel_type, vc.fuel_category, vc.fuel) = lower(v_fuel)
      ORDER BY (lower(btrim(vc.model)) = lower(btrim(m.model))) DESC, vc.id
      LIMIT 1;
      v_have_same_fuel := FOUND;
      IF v_have_same_fuel THEN
        v_fuel_type_out := v_same_fuel.fuel_type;
        v_fuel_cat_out := v_same_fuel.fuel_category;
        v_fuel_word_out := v_same_fuel.fuel;
      ELSE
        v_fuel_type_out := v_fuel;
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
      'engine_displacement_cc', v_tpl_row.engine_displacement_cc,
      'engine_displacement_l', v_tpl_row.engine_displacement_l,
      'engine_type', CASE WHEN v_fuel IS NOT NULL
                            AND lower(v_fuel) IS DISTINCT FROM private.mm_car_fuel_kind(v_tpl_row.fuel_type, v_tpl_row.fuel_category, v_tpl_row.fuel)
                          THEN v_fuel
                          ELSE v_tpl_row.engine_type END,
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
          'engine_displacement_cc', to_jsonb(v_engine_row.engine_displacement_cc),
          'engine_displacement_l', to_jsonb(v_engine_row.engine_displacement_l),
          'engine_type', to_jsonb(v_engine_row.engine_type));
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

      -- Claude R-B2 (review): a drive or gearbox word names no engine. When the cars the book covers have more than one
      -- engine (or one Roam does not know), which engine the new version has is not proved: nothing is added (the value
      -- keeps waiting). And when a covered car has that field blank, that car may already be this version: nothing is
      -- added either (W-03 or the owner fills the blank; a new car would be a duplicate of it).
      IF v_over IS NOT NULL AND v_tok IN ('drive_4wd', 'drive_2wd', 'gearbox_manual', 'gearbox_automatic') THEN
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

      IF v_over IS NOT NULL THEN
        SELECT vc.id INTO v_tpl
        FROM public.vehicle_catalog vc
        WHERE vc.id = ANY (v_templates) AND public.mm_manual_covers_car(m.id, vc.id) IS NULL
        ORDER BY vc.production_start_year NULLS LAST, vc.id
        LIMIT 1;
        CONTINUE WHEN v_tpl IS NULL;
        v_new := private.mm_car_add_from_book(m.id, v_tpl, v_over, r.evidence_page, v_reason, p_actor);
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
$fn$;

COMMENT ON FUNCTION public.mm_add_missing_cars_from_book(uuid, uuid, integer) IS
  'Step B (W-02): for one book, add the car versions the book prints (its 型式 rows, its values'' words, its page engine sizes, a printed load class) that no car the book covers has. Built only from a car the book is for, stamped added_from_manual_id + added_from_page, capped per book. Runs inside the decide, so the walk paces it.';

REVOKE ALL ON FUNCTION public.mm_add_missing_cars_from_book(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_add_missing_cars_from_book(uuid, uuid, integer) TO service_role;

-- The measured, paced batch: a few books a call, the same shape as the decide walk. Used over the library once, and by
-- the check to measure on three books.
CREATE OR REPLACE FUNCTION public.mm_add_missing_cars_from_books(
  p_after uuid DEFAULT NULL::uuid,
  p_book_limit integer DEFAULT 3,
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS TABLE (books_done integer, books_left integer, next_after uuid, cars_added integer, done boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_book_limit, 3), 10));
  b record;
  v_counts record;
  v_done integer := 0;
  v_added integer := 0;
  v_last uuid := p_after;
  v_left integer := 0;
BEGIN
  FOR b IN
    SELECT m.id
    FROM public.maintenance_manual m
    WHERE m.status IN ('checked', 'waiting_check')
      AND m.id > COALESCE(p_after, '00000000-0000-0000-0000-000000000000'::uuid)
    ORDER BY m.id
    LIMIT v_limit
  LOOP
    SELECT * INTO v_counts FROM public.mm_add_missing_cars_from_book(b.id, p_actor, 8);
    v_added := v_added + COALESCE(v_counts.cars_added, 0);
    v_done := v_done + 1;
    v_last := b.id;
  END LOOP;

  SELECT count(*)::integer INTO v_left
  FROM public.maintenance_manual m
  WHERE m.status IN ('checked', 'waiting_check') AND m.id > COALESCE(v_last, p_after);

  books_done := v_done;
  books_left := v_left;
  next_after := v_last;
  cars_added := v_added;
  done := v_left = 0;
  RETURN NEXT;
END;
$fn$;

COMMENT ON FUNCTION public.mm_add_missing_cars_from_books(uuid, integer, uuid) IS
  'Step B (W-02) for the whole library, a few books a call (three by default, the walk''s own pace). Returns the counts and where to carry on; the same rule as one book, never one big statement.';

REVOKE ALL ON FUNCTION public.mm_add_missing_cars_from_books(uuid, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_add_missing_cars_from_books(uuid, integer, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 5. W-15: take a car the book does not cover off its waiting values, with the book's own reason
-- ---------------------------------------------------------------------------
-- The book is the law: a value never claims a car the book does not cover (another model, outside its dates, another
-- market, an unproven market). The placement step keeps such a car off; this pass takes it off the values already
-- stored, says why in the value's own note, and marks the other books of the same market "to decide" so their side of
-- the old false clash is decided again.
CREATE OR REPLACE FUNCTION private.mm_untick_uncovered_cars(p_manual_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  r record;
  c uuid;
  v_reason text;
  v_label text;
  v_note text;
  v_ids uuid[];
  v_left uuid[];
  v_n integer := 0;
BEGIN
  FOR r IN
    SELECT s.id, s.kind, s.key, s.applies_to, s.version_ids, s.draft_note
    FROM public.maintenance_manual_spec_row s
    WHERE s.manual_id = p_manual_id
      AND s.status = 'draft'
      AND COALESCE(cardinality(s.version_ids), 0) > 0
  LOOP
    v_ids := COALESCE(r.version_ids, ARRAY[]::uuid[]);
    FOR c IN
      SELECT u.car FROM unnest(v_ids) AS u(car)
    LOOP
      v_reason := public.mm_manual_covers_car(p_manual_id, c);
      CONTINUE WHEN v_reason IS NULL;

      SELECT concat_ws(' ', NULLIF(btrim(vc.make), ''), NULLIF(btrim(vc.model), ''),
                       NULLIF(vc.production_start_year::text, ''))
        INTO v_label
      FROM public.vehicle_catalog vc WHERE vc.id = c;
      v_note := left(format('Left off %s: %s.', COALESCE(v_label, 'a car'), v_reason), 220);
      v_left := array_remove(v_ids, c);

      UPDATE public.maintenance_manual_spec_row s
      SET version_ids = v_left,
          draft_note = left(concat_ws(' ', NULLIF(btrim(s.draft_note), ''), v_note), 300),
          updated_at = now()
      WHERE s.id = r.id;
      v_ids := v_left;

      -- The other book of the same market that holds this car and key decides its side again.
      PERFORM public.mm_decide_books_todo_add(
        p_manual_id, r.kind, r.key, r.applies_to, ARRAY[c],
        'a car was left off a value outside the book''s dates');

      v_n := v_n + 1;
    END LOOP;
  END LOOP;
  RETURN v_n;
END;
$fn$;

COMMENT ON FUNCTION private.mm_untick_uncovered_cars(uuid) IS
  'Step B (W-15): take every car public.mm_manual_covers_car refuses off the book''s waiting values, write the book''s own reason in the value''s note, and mark the other books of the same market "to decide". Returns how many car links it took off.';

REVOKE ALL ON FUNCTION private.mm_untick_uncovered_cars(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_untick_uncovered_cars(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 6. W-15: the decide rule counts a claim only for a car its own book covers
-- ---------------------------------------------------------------------------
-- The Step 7 rule unchanged, except one line: the claim rows are joined with the (book, car) pairs its book really
-- covers. A 2026 Camry book ticked on a 2019 Camry can no longer make that car's own book "disagree" — it claims
-- nothing there. Keys and values are still compared with private.mm_spec_key_of and private.mm_spec_value_core only.
CREATE OR REPLACE FUNCTION public.mm_decide_classify(p_manual_id uuid DEFAULT NULL::uuid, p_spec_id uuid DEFAULT NULL::uuid, p_after uuid DEFAULT NULL::uuid, p_limit integer DEFAULT NULL::integer)
 RETURNS TABLE(spec_row_id uuid, manual_id uuid, kind text, spec_key text, value_text text, evidence_page integer, verdict text, test text, code text, needs_second_read boolean, set_aside boolean, set_aside_kind text, newer_edition_car_ids uuid[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH rows AS (
    SELECT s.id,
           s.manual_id,
           s.kind,
           s.key,
           s.value,
           s.applies_to,
           s.evidence_page,
           s.version_ids,
           s.confidence,
           s.draft_note,
           s.second_read,
           private.mm_spec_key_of(s.kind, s.key, s.applies_to) AS spec_key,
           private.mm_spec_value_text(s.kind, s.value) AS value_text,
           private.mm_spec_value_core(private.mm_spec_value_text(s.kind, s.value)) AS core,
           -- C4c-5: the grades the page allows beside the one it recommends ("Also allowed: 5W-30", L2). A row whose
           -- grade is one of them is the same value printed once more, never a second value for the car.
           ARRAY(
             SELECT private.mm_spec_value_core(e)
             FROM jsonb_array_elements_text(
               CASE WHEN jsonb_typeof(s.value -> 'also') = 'array' THEN s.value -> 'also' ELSE '[]'::jsonb END) AS e
           ) AS also_cores,
           private.mm_spec_number(s.kind, s.value) AS num,
           -- Step 5b item 2: the lamp this row is filed under, and the words it prints beside the figure (its own note,
           -- and a bulb's printed grade note and lamp name).
           private.mm_bulb_position_for(s.key, s.applies_to) AS lamp_position,
           private.mm_spec_condition_for(s.kind, s.key, s.applies_to, s.value) AS cond_note,
           -- G8-1: a tyre is compared by the SIZE at its position and then by the pressure.
           CASE WHEN s.kind = 'tyre'
                THEN upper(regexp_replace(COALESCE(s.value ->> 'size', ''), '\s+', '', 'g'))
           END AS tyre_size,
           CASE WHEN s.kind = 'tyre'
                THEN NULLIF(regexp_replace(COALESCE(s.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
           END AS tyre_pressure
    FROM public.maintenance_manual_spec_row s
    WHERE s.status = 'draft'
      AND (p_spec_id IS NULL OR s.id = p_spec_id)
      AND (p_manual_id IS NULL OR s.manual_id = p_manual_id)
      AND (p_after IS NULL OR s.id > p_after)
    ORDER BY s.id
    LIMIT CASE WHEN p_limit IS NULL THEN NULL ELSE GREATEST(1, p_limit) END
  ),
  checked AS (
    SELECT r.*,
           -- G9-4: a bulb is no longer refused for being a bulb. It needs a position code to be placed; without one
           -- the value waits with `unknown_lamp`, and the sentence names the printed lamp.
           (r.kind <> 'bulb' OR private.mm_bulb_position_for(r.key, r.applies_to) IS NOT NULL) AS ok_position,
           -- C4c-1: a condition word Roam knows but cannot use on this figure's key waits, and the sentence names it.
           (r.cond_note IS NULL OR left(r.cond_note, 1) <> '?') AS ok_condition,
           (r.confidence = 'likely') AS ok_confidence,
           (cardinality(r.version_ids) > 0) AS ok_car,
           (COALESCE(r.draft_note, '') !~* 'no car is ticked|choose the cars|left out|cannot tell|hard to read|waiting') AS ok_note,
           (r.kind <> 'tyre' OR r.key IN ('front', 'rear', 'spare')) AS ok_key,
           EXISTS (
             SELECT 1 FROM unnest(r.version_ids) AS c
             WHERE public.mm_manual_covers_car(r.manual_id, c) IS NULL
           ) AS ok_covered
    FROM rows r
  ),
  proved AS (
    SELECT c.*,
           (c.ok_position AND c.ok_condition AND c.ok_confidence AND c.ok_car AND c.ok_note AND c.ok_key AND c.ok_covered) AS proved,
           -- C4c-8: what each of the value's own cars stores it under, read ONCE per value and car (R4b-02). The
           -- comparisons below then read this answer instead of calling the per-car helper for every row of every book.
           ARRAY(SELECT v FROM unnest(c.version_ids) v ORDER BY v) AS car_ids,
           -- Claude R4d-03: a value that prints no condition word (4 in 5) is every car's plain figure; only a value
           -- with a condition word (or a clutch figure, C4c-9) is worked out per car. Step 5b: the value's own printed
           -- note is read too, so a bulb's "12V (gasoline/LPG)" narrows the cars.
           ARRAY(SELECT CASE
                         WHEN (c.cond_note IS NULL OR left(c.cond_note, 1) = '?')
                              AND c.spec_key IS DISTINCT FROM 'clutch_fluid' THEN NULL
                         -- Step 7 item 3: the per-car answer is read from the car's own row (`v`), so a phrase that
                         -- names an engine code or a size ("except 1.5L gasoline FF automatic") is answered with the
                         -- car's own engine code and displacement, not guessed from four coarse words.
                         ELSE private.mm_condition_for_car_at(c.kind, c.key, c.applies_to, v, c.value)
                       END
                FROM unnest(c.version_ids) v
                JOIN public.vehicle_catalog vc ON vc.id = v
                ORDER BY v) AS car_conds
    FROM checked c
  ),
  -- Step 5c item 3: every proved value + car, the shape the newer-edition question is asked in.
  proved_cars AS MATERIALIZED (
    SELECT p.id, p.version_ids, p.kind, p.spec_key, p.manual_id, p.core, p.tyre_size, p.tyre_pressure, c AS car
    FROM proved p, unnest(p.version_ids) AS c
    WHERE p.proved
  ),
  scope AS (
    SELECT DISTINCT p.kind, p.spec_key, car
    FROM proved p, unnest(p.version_ids) AS car
  ),
  -- Claude R4d-05: the other values on the same cars, read in three steps so each costly helper runs once per value
  -- (never once per value, car and scope row), and the per-car condition only for the cars and keys this run is about.
  claim_rows AS MATERIALIZED (
    SELECT s.id,
           s.manual_id,
           s.kind,
           s.key,
           s.applies_to,
           s.value,
           s.version_ids,
           private.mm_spec_key_of(s.kind, s.key, s.applies_to) AS spec_key
    FROM public.maintenance_manual_spec_row s
    WHERE s.status IN ('draft', 'active')
      AND s.kind IN ('fluid', 'fuel', 'battery', 'tyre', 'bulb')
      -- R4b-02: only values for the cars this run is about (GIN mm_spec_row_version_ids_gin), never the whole library.
      AND s.version_ids && (SELECT array_agg(DISTINCT sc.car) FROM scope sc)
  ),
  claim_cars AS MATERIALIZED (
    SELECT r.id, vc AS car
    FROM claim_rows r
    JOIN unnest(r.version_ids) AS vc ON true
    WHERE EXISTS (
      SELECT 1 FROM scope sc
      WHERE sc.car = vc
        AND sc.kind = r.kind
        AND sc.spec_key = r.spec_key
    )
  ),
  -- Step B (W-15): the (book, car) pairs the claim's own book really covers. One read per pair, not one per value and
  -- car: a car outside a book's dates, model or market claims nothing there.
  covered AS MATERIALIZED (
    SELECT DISTINCT r.manual_id, cc.car
    FROM claim_rows r
    JOIN claim_cars cc ON cc.id = r.id
    WHERE public.mm_manual_covers_car(r.manual_id, cc.car) IS NULL
  ),
  -- The printed condition words and the value, read once per value that is on one of this run's cars and keys.
  claim_values AS MATERIALIZED (
    SELECT r.id,
           r.manual_id,
           r.kind,
           r.key,
           r.applies_to,
           r.value,
           r.spec_key,
           private.mm_spec_condition_for(r.kind, r.key, r.applies_to, r.value) AS note,
           private.mm_spec_value_core(private.mm_spec_value_text(r.kind, r.value)) AS core,
           -- C4c-5: the grades the page allows beside the one it recommends ("Also allowed: 5W-30", L2). A row whose
           -- grade is one of them is the same value printed once more, never a second value for the car.
           ARRAY(
             SELECT private.mm_spec_value_core(e)
             FROM jsonb_array_elements_text(
               CASE WHEN jsonb_typeof(r.value -> 'also') = 'array' THEN r.value -> 'also' ELSE '[]'::jsonb END) AS e
           ) AS also_cores,
           CASE WHEN r.kind = 'tyre'
                THEN upper(regexp_replace(COALESCE(r.value ->> 'size', ''), '\s+', '', 'g'))
           END AS tyre_size,
           CASE WHEN r.kind = 'tyre'
                THEN NULLIF(regexp_replace(COALESCE(r.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
           END AS tyre_pressure
    FROM claim_rows r
    WHERE r.id IN (SELECT cc.id FROM claim_cars cc)
  ),
  claims AS MATERIALIZED (
    SELECT r.id, r.manual_id, r.kind, r.spec_key, r.core, r.also_cores, r.tyre_size, r.tyre_pressure,
           -- C4c-2 / C4c-8: the condition is per car — the narrowing words filter the car, and the option word is
           -- the condition its figure is stored under. `~` means the figure is not that car's at all, so it never
           -- claims the car (and never clashes with the car's own figure). A value that prints no condition word (or
           -- only one Roam cannot use) is the car's plain figure, except a clutch figure (C4c-9) — R4d-03.
           cc.cond AS cond,
           c.car
    FROM claim_cars c
    JOIN claim_values r ON r.id = c.id
    -- Step B (W-15): only a car the claim's own book covers.
    JOIN covered cv ON cv.manual_id = r.manual_id AND cv.car = c.car
    CROSS JOIN LATERAL (
      SELECT CASE
               WHEN (r.note IS NULL OR left(r.note, 1) = '?') AND r.spec_key IS DISTINCT FROM 'clutch_fluid' THEN NULL
               ELSE private.mm_spec_condition_of(r.kind, r.key, r.applies_to, c.car, r.value)
             END AS cond) cc
    WHERE cc.cond IS DISTINCT FROM '~'
  ),
  -- Claude R4d-05: the book-against-book answers, worked out once per pair of books (never once per value and car).
  book_pairs AS MATERIALIZED (
    SELECT b.this_book,
           b.other_book,
           -- G8-3: the other book is an OLDER edition of the same market.
           public.mm_decide_older_same_market(b.other_book, b.this_book) AS x_older,
           -- R3-03: the other book is a copy of the same edition.
           public.mm_decide_same_edition(b.other_book, b.this_book) AS same_edition,
           -- What mm_decide_newer_edition asks of the other book before anything else: same market, not rejected,
           -- a later edition (and not a copy, below). A book that fails this can never set a value aside.
           COALESCE(mo.market = mt.market
                    AND mo.status <> 'rejected'
                    AND (public.mm_edition_date(mo.id), mo.uploaded_at) > (public.mm_edition_date(mt.id), mt.uploaded_at),
                    false) AS x_newer
    FROM (
      SELECT DISTINCT p.manual_id AS this_book, x.manual_id AS other_book
      FROM proved p
      CROSS JOIN LATERAL unnest(p.car_ids, p.car_conds) AS u(car, cond)
      JOIN claims x
        ON x.kind = p.kind
       AND x.spec_key = p.spec_key
       AND x.car = u.car
       AND x.cond IS NOT DISTINCT FROM u.cond
      WHERE p.proved
        AND x.manual_id <> p.manual_id
    ) b
    LEFT JOIN public.maintenance_manual mo ON mo.id = b.other_book
    LEFT JOIN public.maintenance_manual mt ON mt.id = b.this_book
  ),
  -- G8-3: for each proved value + car, does a NEWER edition of the same market print a different value?
  -- Claude R4d-05: the proved values' cars where a NEWER edition of the same market prints a different value (same key
  -- and condition): exactly the books mm_decide_newer_edition looks for first.
  differs AS MATERIALIZED (
    SELECT DISTINCT p.id AS row_id, u.car
    FROM proved p
    CROSS JOIN LATERAL unnest(p.car_ids, p.car_conds) AS u(car, cond)
    JOIN claims x
      ON x.kind = p.kind
     AND x.spec_key = p.spec_key
     AND x.car = u.car
     AND x.cond IS NOT DISTINCT FROM u.cond
    JOIN book_pairs bp ON bp.this_book = p.manual_id AND bp.other_book = x.manual_id
    WHERE p.proved
      AND x.manual_id <> p.manual_id
      AND bp.x_newer
      AND NOT bp.same_edition
      AND CASE
        WHEN p.kind = 'tyre' THEN
          x.tyre_size IS NOT DISTINCT FROM p.tyre_size
          AND x.tyre_pressure IS DISTINCT FROM p.tyre_pressure
        ELSE x.core <> p.core
      END
  ),
  -- Step 5c item 3: exactly the cars a newer edition decides for (the same question as 5b, asked exactly as often).
  newer AS MATERIALIZED (
    SELECT pc.id AS row_id,
           COALESCE(array_agg(pc.car ORDER BY pc.car) FILTER (WHERE ne.title IS NOT NULL), ARRAY[]::uuid[]) AS covered_cars
    FROM proved_cars pc
    -- Claude R4d-05: a newer edition can only decide for a car when a newer edition of the same market prints a
    -- DIFFERENT value for that car, key and condition. Only those cars ask the full edition question.
    CROSS JOIN LATERAL (
      SELECT CASE
               WHEN pc.kind NOT IN ('fluid', 'fuel', 'battery', 'tyre', 'bulb')
                    OR (pc.id, pc.car) IN (SELECT dv.row_id, dv.car FROM differs dv)
                 THEN public.mm_decide_newer_edition(pc.id, pc.car)
             END AS title) ne
    GROUP BY pc.id
  ),
  -- Step 5c item 3: the cars this value is still decided on, and whether a newer edition decides for all of them.
  cars_scope AS MATERIALIZED (
    SELECT p.id,
           p.version_ids,
           COALESCE(n.covered_cars, ARRAY[]::uuid[]) AS covered_cars,
           COALESCE((
             SELECT array_agg(c ORDER BY c)
             FROM unnest(p.version_ids) AS c
             WHERE NOT (c = ANY (COALESCE(n.covered_cars, ARRAY[]::uuid[])))
           ), ARRAY[]::uuid[]) AS open_cars,
           COALESCE(cardinality(COALESCE(n.covered_cars, ARRAY[]::uuid[])) > 0
             AND COALESCE(n.covered_cars, ARRAY[]::uuid[]) @> p.version_ids, false) AS newer_all
    FROM proved p
    LEFT JOIN newer n ON n.row_id = p.id
  ),
  -- Claude R4d-05: every proved value meets the other values on its own cars in ONE hash join (kind, key, car), never
  -- one scan of every claim per value. Same three tests as before, same answers — but Step 5c item 3 leaves out the cars
  -- a newer edition decides for: another book's figure for a covered car is not a reason to hold this value back.
  pairs AS MATERIALIZED (
    SELECT p.id AS row_id,
           bool_or(
             p.kind <> 'tyre'
             AND x.id <> p.id
             AND x.manual_id = p.manual_id
             AND x.core <> p.core
             -- C4c-5: a grade the page allows beside this one is the same value, not a second one.
             AND NOT (x.core = ANY (p.also_cores) OR p.core = ANY (x.also_cores))
           ) AS clash_same_book,
           -- G8-1: a tyre clashes only at the SAME size with a DIFFERENT pressure; another size never clashes.
           -- G8-3: an OLDER edition of the same market never decides for this book, so it is not a clash.
           bool_or(
             x.manual_id <> p.manual_id
             AND CASE
               WHEN p.kind = 'tyre' THEN
                 x.tyre_size IS NOT DISTINCT FROM p.tyre_size
                 AND x.tyre_pressure IS DISTINCT FROM p.tyre_pressure
               ELSE x.core <> p.core
             END
             AND NOT COALESCE(bp.x_older, false)
           ) AS clash_other_book,
           bool_or(
             x.manual_id <> p.manual_id
             AND CASE
               WHEN p.kind = 'tyre' THEN
                 x.tyre_size IS NOT DISTINCT FROM p.tyre_size
                 AND x.tyre_pressure IS NOT DISTINCT FROM p.tyre_pressure
               ELSE x.core = p.core
             END
             -- R3-03: a copy of the same edition is the same book, not a second one.
             AND NOT COALESCE(bp.same_edition, false)
           ) AS agrees_other_book
    FROM proved p
    -- C4c-2: one book's "with rear heater" figure never meets its plain one: the car's own condition must match.
    CROSS JOIN LATERAL unnest(p.car_ids, p.car_conds) AS u(car, cond)
    JOIN claims x
      ON x.kind = p.kind
     AND x.spec_key = p.spec_key
     AND x.car = u.car
     AND x.cond IS NOT DISTINCT FROM u.cond
    LEFT JOIN book_pairs bp ON bp.this_book = p.manual_id AND bp.other_book = x.manual_id
    LEFT JOIN cars_scope cs ON cs.id = p.id
    WHERE p.proved
      AND NOT (u.car = ANY (cs.covered_cars))
    GROUP BY p.id
  ),
  -- Step 5b item 2: two rows of ONE lamp that read the same after the reading (same position, same condition words, same
  -- figure) are one value, not two. The later row is the duplicate and names the earlier one — which may already have been
  -- approved, so the earlier row is read from the table, not only from this batch.
  lamp_rows AS MATERIALIZED (
    SELECT s.id,
           s.manual_id,
           s.status,
           s.created_at,
           private.mm_bulb_position_for(s.key, s.applies_to) AS lamp_position,
           private.mm_spec_condition_for(s.kind, s.key, s.applies_to, s.value) AS cond_note,
           private.mm_spec_value_core(private.mm_spec_value_text(s.kind, s.value)) AS core
    FROM public.maintenance_manual_spec_row s
    WHERE s.kind = 'bulb'
      AND s.status IN ('draft', 'active')
      AND s.manual_id IN (SELECT b.manual_id FROM rows b WHERE b.kind = 'bulb')
  ),
  lamp_dupes AS MATERIALIZED (
    -- Claude review (4 Dec): the row that stays is the APPROVED one, then the oldest (uuid order is random, and
    -- Postgres 17 has no min(uuid)).
    SELECT b.id AS row_id,
           (array_agg(a.id ORDER BY (a.status <> 'active'), a.created_at, a.id::text))[1] AS first_id
    FROM rows b
    JOIN lamp_rows me ON me.id = b.id
    JOIN lamp_rows a
      ON a.manual_id = b.manual_id
     AND a.id <> b.id
     AND ((a.status = 'active' AND me.status <> 'active')
          OR (a.status = me.status AND (a.created_at, a.id::text) < (me.created_at, me.id::text)))
     AND a.lamp_position = b.lamp_position
     AND a.cond_note IS NOT DISTINCT FROM b.cond_note
     AND a.core = b.core
    WHERE b.kind = 'bulb'
      AND b.lamp_position IS NOT NULL
      AND b.core <> ''
    GROUP BY b.id
  ),
  flags AS (
    SELECT p.*,
           cs.covered_cars,
           cs.open_cars,
           cs.newer_all,
           ld.first_id AS duplicate_of,
           f.*
    FROM proved p
    JOIN cars_scope cs ON cs.id = p.id
    LEFT JOIN pairs pr ON pr.row_id = p.id
    LEFT JOIN lamp_dupes ld ON ld.row_id = p.id
    LEFT JOIN LATERAL (
      SELECT
        COALESCE(pr.clash_same_book, false) AS clash_same_book,
        COALESCE(pr.clash_other_book, false) AS clash_other_book,
        COALESCE(pr.agrees_other_book, false) AS agrees_other_book,
        EXISTS (
          SELECT 1
          -- Step 5c item 3: only the cars this value is still decided on (a covered car is the newer book's).
          FROM unnest(cs.open_cars) AS c
          -- Claude R4d-03: the per-car answer was already worked out once for this value (car_conds).
          CROSS JOIN LATERAL (SELECT p.car_conds[array_position(p.car_ids, c)] AS cond) cc
          WHERE CASE
            -- C4c-2: an option figure is checked against the car's option row, never against its base value.
            WHEN cc.cond IS NOT NULL THEN
              EXISTS (
                SELECT 1 FROM public.catalog_spec_value_option o
                WHERE o.spec_key = p.spec_key
                  AND o.vehicle_catalog_id = c
                  AND o.condition_code = cc.cond
                  AND private.mm_spec_value_core(o.value) = p.core
              )
            WHEN p.spec_key IN ('engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity') THEN
              private.mm_spec_value_core(COALESCE((
                SELECT CASE p.spec_key
                  WHEN 'engine_oil_capacity_l' THEN vc.engine_oil_capacity_l::text
                  WHEN 'coolant_capacity_l' THEN vc.coolant_capacity_l::text
                  ELSE vc.fuel_tank_capacity::text
                END
                FROM public.vehicle_catalog vc WHERE vc.id = c
              ), '')) = p.core
            WHEN p.kind = 'tyre' THEN
              EXISTS (
                SELECT 1 FROM public.vehicle_tyre t
                WHERE t.vehicle_catalog_id = c
                  AND t.position = p.key
                  AND t.condition_code IS NULL
                  AND upper(regexp_replace(t.size, '\s+', '', 'g')) IS NOT DISTINCT FROM p.tyre_size
                  AND t.pressure_kpa IS NOT DISTINCT FROM p.tyre_pressure
              )
            -- G9-4: the car already holds this very bulb under the position code (one row per car and lamp).
            WHEN p.kind = 'bulb' THEN
              EXISTS (
                SELECT 1 FROM public.vehicle_bulb vb
                WHERE vb.vehicle_catalog_id = c
                  AND vb.position = p.spec_key
                  AND private.mm_spec_value_core(private.mm_bulb_value_text(vb.bulb_ref, vb.wattage_w)) = p.core
              )
            ELSE
              EXISTS (
                SELECT 1 FROM public.catalog_spec_value s
                WHERE s.scope = 'variant'
                  AND s.spec_key = p.spec_key
                  AND s.vehicle_catalog_id = c
                  AND private.mm_spec_value_core(s.value) = p.core
              )
          END
        ) AS agrees_catalogue,
        -- Step 4e: has_range / in_range are INFORMATION ONLY. Nothing in the decision below waits on them any more:
        -- outside the range an agreeing second book, the catalogue or an agreeing second read approves the value, and
        -- the screens explain it ("Outside Roam's normal range - the maker's book prints it", public.mm_spec_outside_range).
        (g.key IS NOT NULL) AS has_range,
        (g.key IS NOT NULL AND p.num IS NOT NULL AND p.num BETWEEN g.min_value AND g.max_value) AS in_range,
        CASE
          WHEN p.second_read IS NULL THEN NULL
          WHEN COALESCE((p.second_read ->> 'agrees')::boolean, false) THEN true
          ELSE false
        END AS second_read_agrees
      FROM (SELECT 1) AS one
      LEFT JOIN public.mm_spec_range g
        ON g.key = CASE WHEN p.kind = 'tyre' THEN 'tyre_pressure_kpa' ELSE p.spec_key END
      WHERE p.proved
    ) f ON true
  ),
  decided AS (
    SELECT f.*,
      CASE
        -- G9-4: a bulb with no position code waits here, and says which lamp it could not place.
        WHEN NOT f.ok_position THEN 'unknown_lamp'
        -- C4c-1: a condition word Roam knows but cannot use on this figure's key.
        WHEN NOT f.ok_condition THEN 'unknown_condition'
        WHEN NOT f.ok_confidence THEN 'not_sure'
        WHEN NOT f.ok_car THEN 'no_car'
        WHEN NOT f.ok_note THEN 'waits_note'
        WHEN NOT f.ok_key THEN 'bad_key'
        WHEN NOT f.ok_covered THEN 'not_covered'
        -- Step 5b item 2: this is the same lamp, the same figure and the same words as an earlier row of this book.
        WHEN f.duplicate_of IS NOT NULL THEN 'duplicate_row'
        WHEN f.clash_same_book THEN 'same_book'
        -- Step 5c item 3: a newer edition decides for EVERY car this value claims (a value covered for some cars only
        -- is decided on the other cars by the tests below instead).
        WHEN f.newer_all THEN 'newer_edition'
        WHEN f.clash_other_book THEN 'cross_book'
        -- Step 4e: the maker's book is the truth. A value another book prints for this car, or one the catalogue
        -- already holds, approves whatever the normal range says. The range never comes before these two tests (that
        -- was R3-04's order, and it parked correct figures the books print), and it is never a reason to wait.
        WHEN f.agrees_other_book THEN NULL
        WHEN f.agrees_catalogue THEN NULL
        -- Step 4e: a value that only this book prints is approved by a second reader that agrees on the same page
        -- (inside or outside the range alike); a reader that disagrees is the only thing that waits for a person.
        WHEN f.second_read_agrees IS TRUE THEN NULL
        WHEN f.second_read_agrees IS FALSE THEN 'second_read_disagrees'
        -- Step 4e: `needs_second_read` is now the LAST answer, not the answer for values inside the range: any value
        -- that no second book and no catalogue entry backs waits for its second read, whether the range knows it or not.
        ELSE 'needs_second_read'
      END AS code
    FROM flags f
  )
  SELECT d.id,
         d.manual_id,
         d.kind,
         d.spec_key,
         d.value_text,
         d.evidence_page,
         CASE
           WHEN d.code IS NULL THEN 'approve'
           WHEN d.code = 'needs_second_read' THEN 'second_read'
           ELSE 'wait'
         END AS verdict,
         CASE
           WHEN d.code IS NULL AND d.agrees_other_book THEN 'second_book'
           WHEN d.code IS NULL AND d.agrees_catalogue THEN 'catalogue'
           -- Step 4e: two readers agreed on the same page. The name no longer says "range": the range has nothing to
           -- do with it, and a value the range does not know is approved the same way.
           WHEN d.code IS NULL AND d.second_read_agrees IS TRUE THEN 'second_read'
           ELSE NULL
         END AS test,
         d.code,
         (d.code = 'needs_second_read') AS needs_second_read,
         -- G8-3: a newer edition decides for every car this value claims. Step 5b item 2: a duplicate lamp is set aside
         -- too, naming the row that keeps the value.
         COALESCE((d.code = 'newer_edition' AND d.newer_all) OR d.code = 'duplicate_row', false) AS set_aside,
         -- Step 5c items 1-2: the fixed type the screens count and show (NULL = not set aside).
         CASE
           WHEN d.code = 'newer_edition' AND d.newer_all THEN 'newer_edition'
           WHEN d.code = 'duplicate_row' THEN 'duplicate'
           ELSE NULL
         END AS set_aside_kind,
         -- Step 5c item 3: the cars a newer edition decides for — evidence on the row, never written to a car.
         CASE WHEN cardinality(d.covered_cars) > 0 THEN d.covered_cars ELSE NULL END AS newer_edition_car_ids
  FROM decided d
  ORDER BY d.id;
$function$;

COMMENT ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) IS
  'The decide rule (Step 3, 4a-5c, Step B): one answer per waiting value. Step B (W-15): a claim counts only for a car its own book covers (public.mm_manual_covers_car IS NULL), so a car outside a book''s dates can never make two books disagree.';

REVOKE ALL ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. One book decided: the two car passes and the untick first, then the words
-- ---------------------------------------------------------------------------
-- The Step 5c worker, unchanged except the three Step B passes at the top. Each is best-effort: a problem in a car pass
-- never stops the book's values from being decided.
CREATE OR REPLACE FUNCTION private.mm_decide_apply_book(
  p_run_id uuid,
  p_manual_id uuid,
  p_max_rows integer DEFAULT 500,
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS TABLE (approved integer, waited integer, second_reads_needed integer, truncated boolean, set_aside integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_row record;
  v_approval record;
  v_ids uuid[];
  v_title text;
  v_reason text;
  v_ok boolean;
  v_approved integer := 0;
  v_waited integer := 0;
  v_needed integer := 0;
  v_set_aside integer := 0;
  v_seen integer := 0;
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_max_rows, 500), 5000));
  v_cut boolean := false;
BEGIN
  -- Step B (W-03, W-02, W-15). Cars first, then the words: a car the book proves a blank field for (its own 型式 row),
  -- the versions the book prints and the catalogue lacks, and the cars a value claims that the book does not cover.
  BEGIN
    PERFORM public.mm_fill_car_fields_from_book(p_manual_id, p_actor);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Step B car fields pass failed for book %: %', p_manual_id, SQLERRM;
  END;
  BEGIN
    PERFORM public.mm_add_missing_cars_from_book(p_manual_id, p_actor);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Step B missing cars pass failed for book %: %', p_manual_id, SQLERRM;
  END;
  BEGIN
    PERFORM private.mm_untick_uncovered_cars(p_manual_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Step B untick pass failed for book %: %', p_manual_id, SQLERRM;
  END;

  FOR v_row IN
    SELECT c.spec_row_id, c.verdict, c.test, c.code, c.set_aside, c.set_aside_kind, c.newer_edition_car_ids
    FROM public.mm_decide_classify(p_manual_id, NULL, NULL, v_limit) c
    ORDER BY c.spec_row_id
  LOOP
    -- R3-11: stop at 20 s into the statement (limit 30 s) after at least one value; the caller carries on with this
    -- book next time. Values already approved are no longer drafts, so the book always moves forward.
    IF v_seen > 0 AND clock_timestamp() - now() > interval '20 seconds' THEN
      v_cut := true;
      EXIT;
    END IF;
    v_seen := v_seen + 1;

    -- Step 5c item 3: the cars a newer edition decides for are kept on the row as evidence, never written. Written
    -- only when it changes, so a book of 500 waiting values costs no more than before.
    UPDATE public.maintenance_manual_spec_row s
    SET newer_edition_car_ids = v_row.newer_edition_car_ids,
        updated_at = now()
    WHERE s.id = v_row.spec_row_id
      AND s.status = 'draft'
      AND s.newer_edition_car_ids IS DISTINCT FROM v_row.newer_edition_car_ids;

    -- Step 5c item 2: the mark follows the facts. When nothing sets this value aside any more (the newer value was
    -- rejected, undone, or now agrees) the mark is cleared — whatever the verdict below is. Only a draft is touched,
    -- and only when a mark is really there, so a book of 500 waiting values costs no more than before.
    IF v_row.set_aside_kind IS NULL THEN
      UPDATE public.maintenance_manual_spec_row s
      SET set_aside_kind = NULL,
          updated_at = now()
      WHERE s.id = v_row.spec_row_id
        AND s.status = 'draft'
        AND s.set_aside_kind IN ('newer_edition', 'duplicate');
    END IF;

    IF v_row.verdict = 'approve' THEN
      SELECT s.version_ids INTO v_ids
      FROM public.maintenance_manual_spec_row s WHERE s.id = v_row.spec_row_id;

      -- Step 5c item 3: only the cars this value is still decided on are offered to the one writer.
      IF COALESCE(cardinality(v_row.newer_edition_car_ids), 0) > 0 THEN
        SELECT array_agg(c ORDER BY c) INTO v_ids
        FROM unnest(v_ids) AS c
        WHERE NOT (c = ANY (v_row.newer_edition_car_ids));
      END IF;

      IF v_ids IS NULL OR cardinality(v_ids) = 0 THEN
        v_waited := v_waited + 1;
        CONTINUE;
      END IF;

      IF v_row.test = 'second_book' THEN
        SELECT o.title INTO v_title
        FROM public.mm_decide_other_book(ARRAY[v_row.spec_row_id]) o
        LIMIT 1;
        v_reason := 'second book ' || COALESCE(v_title, 'another book');
      ELSIF v_row.test = 'catalogue' THEN
        v_reason := 'catalogue already holds it';
      ELSE
        -- Step 4e: the other reader read the same page the same way. (Was "range + second read": the range no
        -- longer takes part.)
        v_reason := 'second read';
      END IF;

      v_ok := false;
      FOR v_approval IN
        SELECT * FROM public.maintenance_manual_spec_approve(
          v_row.spec_row_id, v_ids, p_actor, v_reason, p_run_id
        )
      LOOP
        IF v_approval.refused_reason IS NULL THEN v_ok := true; END IF;
      END LOOP;

      IF v_ok THEN v_approved := v_approved + 1; ELSE v_waited := v_waited + 1; END IF;

    ELSIF v_row.verdict = 'second_read' THEN
      v_needed := v_needed + 1;
    ELSE
      -- Step 5c item 1: a value set aside is decided, not waiting: it is counted on its own line by the screens and
      -- never in "wait". G8-3 (an older edition) and 5b item 2 (the same lamp printed twice) are the two kinds.
      IF COALESCE(v_row.set_aside, false) THEN
        v_set_aside := v_set_aside + 1;
      ELSE
        v_waited := v_waited + 1;
      END IF;

      -- G8-3: a newer edition decides for EVERY car this value claims, so the value is set aside there. It is kept
      -- (still a draft, still visible) and the screen shows its reason with both books named.
      IF v_row.set_aside_kind = 'newer_edition' THEN
        UPDATE public.maintenance_manual_spec_row s
        SET set_aside_kind = 'newer_edition',
            updated_at = now()
        WHERE s.id = v_row.spec_row_id
          AND s.status = 'draft'
          AND s.set_aside_kind IS DISTINCT FROM 'newer_edition';
      ELSIF v_row.set_aside_kind = 'duplicate' THEN
        UPDATE public.maintenance_manual_spec_row s
        SET set_aside_kind = 'duplicate',
            updated_at = now()
        WHERE s.id = v_row.spec_row_id
          AND s.status = 'draft'
          AND s.set_aside_kind IS DISTINCT FROM 'duplicate';
      END IF;
    END IF;
  END LOOP;

  -- Step 4e: this is the one place a book is decided, so it is also the one place that remembers which books still hold
  -- a value waiting for its second read. The walk, the worker and the "Do the second reads" button all read that list,
  -- so about 500 stored values stop being invisible. A truncated book is left as it is: this call did not see all of it.
  IF NOT (v_cut OR v_seen >= v_limit) THEN
    IF v_needed > 0 THEN
      INSERT INTO public.mm_second_read_book (manual_id, needed, decided_at, updated_at)
      VALUES (p_manual_id, v_needed, now(), now())
      ON CONFLICT (manual_id) DO UPDATE
      SET needed = EXCLUDED.needed,
          decided_at = EXCLUDED.decided_at,
          updated_at = EXCLUDED.updated_at;
    ELSE
      DELETE FROM public.mm_second_read_book q WHERE q.manual_id = p_manual_id;
    END IF;

    -- Step 5c item 1: set-aside values are not waiting, so a book whose only drafts are set aside is checked, and a
    -- book whose mark was just cleared comes back in front of a person.
    PERFORM private.mm_book_status_refresh(p_manual_id);
  END IF;

  approved := v_approved;
  waited := v_waited;
  second_reads_needed := v_needed;
  truncated := v_cut OR (v_seen >= v_limit);
  set_aside := v_set_aside;
  RETURN NEXT;
END;
$fn$;

COMMENT ON FUNCTION private.mm_decide_apply_book(uuid, uuid, integer, uuid) IS
  'One book decided in one transaction: Step B fills the book''s blank car fields (W-03), adds the car versions it prints (W-02) and takes off a car it does not cover (W-15) first — each best-effort — then the Step 5c decide, the one writer and the book''s mark.';

REVOKE ALL ON FUNCTION private.mm_decide_apply_book(uuid, uuid, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_decide_apply_book(uuid, uuid, integer, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 8. W-02's done-when: "added from a manual" names the page it was built from
-- ---------------------------------------------------------------------------
-- Same answer as before, with one addition: a car added from a book lists that book even when it has no value yet, and
-- carries the page the build was printed on (vehicle_catalog.added_from_page). The rest is unchanged.
DROP FUNCTION IF EXISTS public.catalog_verification(uuid[]);

CREATE FUNCTION public.catalog_verification(p_ids uuid[])
RETURNS TABLE(vehicle_catalog_id uuid, status text, manuals jsonb, fields jsonb, coverage jsonb)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH cars AS (
    SELECT vc.id, vc.added_from_manual_id, vc.added_from_page
    FROM public.vehicle_catalog vc
    WHERE vc.id = ANY (p_ids)
  ), vals AS (
    -- Only values from a book that still covers the car count (a book the gate now refuses proves nothing).
    SELECT c.id AS car_id, m.id AS manual_id, m.title, m.checked_at, s.kind, s.key,
           s.evidence_page - COALESCE(m.page_offset, 0) AS printed_page
    FROM cars c
    JOIN public.maintenance_manual_spec_row s ON s.status = 'active' AND c.id = ANY (s.version_ids)
    JOIN public.maintenance_manual m ON m.id = s.manual_id AND m.status <> 'rejected'
    WHERE public.mm_manual_covers_car(m.id, c.id) IS NULL
  ), have AS (
    SELECT c.id AS car_id,
           ARRAY(SELECT DISTINCT v.kind || ':' || v.key FROM vals v WHERE v.car_id = c.id
                 AND v.kind || ':' || v.key = ANY (public.mm_needed_spec_keys())) AS keys
    FROM cars c
  ), added AS (
    -- Step B (W-02): the book a car was built from, with the page of the row that built it.
    SELECT c.id AS car_id, m.id AS manual_id, m.title, m.checked_at, c.added_from_page AS page
    FROM cars c
    JOIN public.maintenance_manual m ON m.id = c.added_from_manual_id AND m.status <> 'rejected'
    WHERE c.added_from_manual_id IS NOT NULL
  )
  SELECT
    c.id,
    CASE
      WHEN cardinality(h.keys) = cardinality(public.mm_needed_spec_keys()) THEN 'verified'
      WHEN EXISTS (SELECT 1 FROM vals v WHERE v.car_id = c.id) THEN 'partly'
      WHEN c.added_from_manual_id IS NOT NULL THEN 'added_from_manual'
      ELSE 'unverified'
    END,
    COALESCE((
      SELECT jsonb_agg(DISTINCT jsonb_build_object('id', v.manual_id, 'title', v.title, 'checked_at', v.checked_at))
      FROM vals v WHERE v.car_id = c.id
    ), '[]'::jsonb)
    || COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', a.manual_id, 'title', a.title, 'checked_at', a.checked_at, 'page', a.page))
      FROM added a
      WHERE a.car_id = c.id
        AND NOT EXISTS (SELECT 1 FROM vals v WHERE v.car_id = c.id AND v.manual_id = a.manual_id)
    ), '[]'::jsonb),
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object('kind', v.kind, 'key', v.key, 'manual_id', v.manual_id, 'title', v.title, 'printed_page', v.printed_page)
                       ORDER BY v.kind, v.key)
      FROM vals v WHERE v.car_id = c.id
    ), '[]'::jsonb),
    jsonb_build_object(
      'have', cardinality(h.keys),
      'need', cardinality(public.mm_needed_spec_keys()),
      'missing', to_jsonb(ARRAY(SELECT k FROM unnest(public.mm_needed_spec_keys()) k WHERE NOT k = ANY (h.keys)))
    )
  FROM cars c
  JOIN have h ON h.car_id = c.id;
$function$;

REVOKE ALL ON FUNCTION public.catalog_verification(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalog_verification(uuid[]) TO service_role;

-- ---------------------------------------------------------------------------
-- 9. The rule change: every book is decided again under the new rule (and so runs the two car passes once)
-- ---------------------------------------------------------------------------
-- The walk passes over a book decided since its pages were last read. Without this row the car passes would never reach
-- a book already decided, and the cars it proves would stay missing. Three books a minute by the worker.
INSERT INTO public.mm_decide_rule_change (note)
VALUES ('Step B: a car version the book prints is added from the book, a blank drive / gearbox / fuel type comes from its own 型式 row, and a value never claims a car its book does not cover');

NOTIFY pgrst, 'reload schema';

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261205161712', 'mm_waiting_stepb_cars') ON CONFLICT (version) DO NOTHING;
