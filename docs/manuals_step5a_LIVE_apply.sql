-- Step 5a paste copy (4 Dec 2026) - the exact SQL of
-- supabase/migrations/20261204120747_mm_step5a_cars_and_markets.sql, ending with the logbook line CLAUDE.md requires.
-- Paste this whole file into the Supabase SQL editor of csfllzzastacofsvcdsc. It is safe to run once.
-- THEN run docs/manuals_step5a_data_LIVE_apply.sql (the one-time passes: markets for the books already in the library,
-- and the maker's-book stamp for the figures already approved).

-- Step 5a (G4 + G6 + R5-02 + R5-03), 4 Dec 2026 - docs/manuals-self-running-audit.md §5 "Step 5a", items 1-6.
--
-- The owner's rule: THE MAKER'S BOOK IS THE ONLY SOURCE OF TRUTH. Step 5a lets a book finish the catalogue's cars by
-- itself instead of asking the owner:
--   * item 1 - a car with no proven market takes the book's market ONLY when a book of that market prints the car's
--     own 型式 code (its chassis_code) AND the car's engine code is one the book prints. Saved as
--     market_source = 'manual' with the code + the book's title + the page as market_evidence. An owner's answer
--     (market_source = 'owner') is never overwritten. The car is queued on maintenance_manual_car_match, so its book's
--     waiting values are placed again.
--   * item 2 - the 型式 rows an owner's-manual page prints (code, engine, drive, gearbox, fuel) are kept on the book
--     with their page. A book whose cover prints no model code (the Dyna) gets its model_codes from its own rows.
--   * item 3 - an empty engine_type is filled ONLY from a row that prints both the engine code and its fuel
--     (ガソリン / ディーゼル / LPG / hybrid), with the same proof stamp as the market. Never guessed from the code.
--   * item 4 - the build the 型式 rows name and the catalogue lacks is added from the book by the edge function
--     (buildMissingVehicle, the existing add-missing-vehicle path), stamped added_from_manual_id.
--   * item 5 (R5-02) is server code only: one tolerant JSON reader for identify and the page readers.
--   * item 6 (R5-03) - public.maintenance_manual_spec_approve now INSERTS the catalog_spec_value stamp for oil /
--     coolant / fuel tank when the car has no row, so "from the maker's book" reaches the car page and the range flag
--     (public.mm_car_outside_range) instead of only updating a row that happened to exist.
--
-- Every write here is a per-row PL/pgSQL helper with `SET search_path = ''` that refuses to overwrite an owner's own
-- answer, writes one before/after row to dominion_audit_log, and never touches anything else on the car. Nothing here
-- reads the ledger.
-- ---------------------------------------------------------------------------
-- 1. The book: the 型式 rows its own pages print, with their page (item 2)
-- ---------------------------------------------------------------------------
-- One row per printed build: {"code":"NCP58G","engine":"1NZ-FE","drive":"2WD","gearbox":"at","fuel":"ガソリン",
-- "page":339}. Written by public.maintenance_manual_type_codes_save from each owner's-manual page the worker reads, so
-- a book whose cover prints no model code still has its codes after its own pages are read.
ALTER TABLE public.maintenance_manual ADD COLUMN IF NOT EXISTS type_codes jsonb;

COMMENT ON COLUMN public.maintenance_manual.type_codes IS
  'Step 5a: the 型式 / model-code rows the book''s own pages print — [{code, engine, drive, gearbox, fuel, page}], page = the PDF page. Written by public.maintenance_manual_type_codes_save. A book whose cover prints no model code gets its model_codes from these rows.';

-- ---------------------------------------------------------------------------
-- 2. The car: the same proof stamp for engine_type that the market has (item 3)
-- ---------------------------------------------------------------------------
-- The catalogue's engine_type is a free label ("Turbo", "Diesel", "Hybrid", "N/A"). Filling it from a book is a proof,
-- so it carries the same three fields as the market: how, the evidence, and when.
ALTER TABLE public.vehicle_catalog ADD COLUMN IF NOT EXISTS engine_type_source text;
ALTER TABLE public.vehicle_catalog ADD COLUMN IF NOT EXISTS engine_type_evidence text;
ALTER TABLE public.vehicle_catalog ADD COLUMN IF NOT EXISTS engine_type_set_at timestamptz;

ALTER TABLE public.vehicle_catalog DROP CONSTRAINT IF EXISTS vehicle_catalog_engine_type_source_check;
ALTER TABLE public.vehicle_catalog
  ADD CONSTRAINT vehicle_catalog_engine_type_source_check
  CHECK (engine_type_source IS NULL OR engine_type_source IN ('manual', 'owner', 'import'));

COMMENT ON COLUMN public.vehicle_catalog.engine_type_source IS
  'Step 5a: how engine_type was set — manual (a maker''s book row printed the engine code AND its fuel), owner, or import. NULL = never proven.';
COMMENT ON COLUMN public.vehicle_catalog.engine_type_evidence IS
  'Step 5a: the printed row that proves engine_type — the 型式 code, the engine code, the fuel word, the book and the page.';
COMMENT ON COLUMN public.vehicle_catalog.engine_type_set_at IS
  'Step 5a: when engine_type was proven.';

-- The proof lookup: the cars of one model that still have no market. Partial, so it only holds what a book can fill.
CREATE INDEX IF NOT EXISTS vehicle_catalog_unproven_model_idx
  ON public.vehicle_catalog (lower(btrim(make)), lower(btrim(model)))
  WHERE market IS NULL;

-- The fuel-tank figure reaches catalog_spec_value for the FIRST time with item 6 (before, only an existing row was
-- updated), and that table's spec_key references public.spec_key. Give the key its home, beside the oil and coolant
-- keys the catalogue already has, or every fuel-tank stamp raises a foreign-key error.
INSERT INTO public.spec_key (key, label, value_type, unit)
VALUES ('fuel_tank_capacity', 'Fuel tank capacity', 'number', 'L')
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Item 2: keep the 型式 rows a page printed on the book, and give a book with no codes its own
-- ---------------------------------------------------------------------------
-- Called once per owner's-manual page read (the edge worker), after the page's values are placed. Idempotent: one
-- printed build is one row (code + engine + drive), so a page read twice adds nothing. A book whose model_codes is
-- empty gets the distinct codes its own 型式 rows print — that is how the Dyna book (model_codes null) gets its codes.
CREATE OR REPLACE FUNCTION public.maintenance_manual_type_codes_save(
  p_manual_id uuid,
  p_page integer,
  p_codes jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  m public.maintenance_manual%ROWTYPE;
  v_row jsonb;
  v_code text;
  v_engine text;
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
BEGIN
  IF jsonb_typeof(COALESCE(p_codes, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'the 型式 rows must be a list';
  END IF;

  SELECT * INTO m FROM public.maintenance_manual WHERE id = p_manual_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  v_kept := CASE WHEN jsonb_typeof(m.type_codes) = 'array' THEN m.type_codes ELSE '[]'::jsonb END;
  -- What the book already holds, by code and engine and drive: the same printed build is never kept twice.
  FOR v_row IN SELECT * FROM jsonb_array_elements(v_kept) LOOP
    v_seen := v_seen || (COALESCE(upper(btrim(v_row ->> 'code')), '') || '|' ||
                         COALESCE(upper(btrim(v_row ->> 'engine')), '') || '|' ||
                         COALESCE(upper(btrim(v_row ->> 'drive')), ''));
  END LOOP;

  FOR v_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_codes, '[]'::jsonb)) LOOP
    IF jsonb_typeof(v_row) <> 'object' THEN CONTINUE; END IF;
    EXIT WHEN jsonb_array_length(v_kept) >= 400 OR v_added >= 200;

    -- A 型式 code is letters and digits together (NCP58G, S710M, KDH201V), never a word.
    v_code := upper(regexp_replace(btrim(COALESCE(v_row ->> 'code', '')), '\s+', '', 'g'));
    IF v_code !~ '^[A-Z0-9-]{2,20}$' OR v_code !~ '[A-Z]' OR v_code !~ '[0-9]' THEN CONTINUE; END IF;

    v_engine := upper(regexp_replace(btrim(COALESCE(v_row ->> 'engine', '')), '\s+', '', 'g'));
    IF v_engine !~ '^[A-Z0-9-]{2,20}$' OR v_engine !~ '[A-Z]' OR v_engine !~ '[0-9]' THEN v_engine := NULL; END IF;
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

    v_key := v_code || '|' || COALESCE(v_engine, '') || '|' || COALESCE(v_drive, '');
    IF v_key = ANY (v_seen) THEN CONTINUE; END IF;
    v_seen := v_seen || v_key;

    v_kept := v_kept || jsonb_build_object(
      'code', v_code,
      'engine', v_engine,
      'drive', v_drive,
      'gearbox', v_gearbox,
      'fuel', v_fuel,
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

  RETURN v_added;
END;
$fn$;

COMMENT ON FUNCTION public.maintenance_manual_type_codes_save(uuid, integer, jsonb) IS
  'Step 5a item 2: keep the 型式 rows a page printed on the book (deduplicated, with the PDF page), and give a book whose cover prints no model code the codes its own rows print. Returns how many rows were new.';

REVOKE ALL ON FUNCTION public.maintenance_manual_type_codes_save(uuid, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_type_codes_save(uuid, integer, jsonb) TO service_role;

-- ---------------------------------------------------------------------------
-- 4. Item 1: one car takes the book's market, with its proof — and never over an owner's answer
-- ---------------------------------------------------------------------------
-- The ONE writer for a proven market (the edge function calls it per car, the library-wide prover below calls it in a
-- loop). Returns false, writing nothing, when the car already has a market, when an owner answered, and when filling
-- it would make the row a duplicate of another car (the catalogue's identity index includes the market).
CREATE OR REPLACE FUNCTION public.mm_car_market_set(
  p_car_id uuid,
  p_market text,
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
  v_market text := upper(btrim(COALESCE(p_market, '')));
  v_evidence text := left(btrim(COALESCE(p_evidence, '')), 500);
  v_car public.vehicle_catalog%ROWTYPE;
  v_set boolean := false;
BEGIN
  IF v_market NOT IN ('JP', 'EU', 'US', 'GCC', 'AU', 'GEN', 'JM') THEN
    RAISE EXCEPTION 'choose one of the seven markets';
  END IF;
  -- The proof stamp is the point of this write: no evidence, no market.
  IF v_evidence = '' THEN
    RAISE EXCEPTION 'a proven market names its proof';
  END IF;

  SELECT * INTO v_car FROM public.vehicle_catalog vc WHERE vc.id = p_car_id FOR UPDATE;
  IF NOT FOUND OR v_car.merged_into_id IS NOT NULL OR COALESCE(v_car.status, 'active') <> 'active' THEN
    RETURN false;
  END IF;
  -- A market that is already proven is left exactly as it is, and an owner's answer is never overwritten.
  IF NULLIF(btrim(COALESCE(v_car.market, '')), '') IS NOT NULL OR v_car.market_source = 'owner' THEN
    RETURN false;
  END IF;

  BEGIN
    UPDATE public.vehicle_catalog
    SET market = v_market,
        market_source = 'manual',
        market_evidence = v_evidence,
        market_set_by = p_actor,
        market_set_at = now(),
        updated_at = now()
    WHERE id = p_car_id
      AND market IS NULL
      AND market_source IS DISTINCT FROM 'owner';
    v_set := FOUND;
  EXCEPTION WHEN unique_violation THEN
    -- Filling the market made this row the same car as another one: it is left as it was, and the book's proof stands
    -- on the row it already matched.
    RETURN false;
  END;

  IF NOT v_set THEN
    RETURN false;
  END IF;

  INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  VALUES (p_actor, 'manual_market_from_book', 'vehicle_catalog', p_car_id::text,
          jsonb_build_object('market', v_car.market, 'market_source', v_car.market_source),
          jsonb_build_object('market', v_market, 'market_source', 'manual',
                             'market_evidence', v_evidence, 'market_set_at', now(),
                             'manual_id', p_manual_id));

  -- The car's own book's waiting values are placed again (maintenance_manual_car_match), the same queue a changed car
  -- already uses.
  INSERT INTO public.maintenance_manual_car_match (vehicle_catalog_id)
  VALUES (p_car_id)
  ON CONFLICT (vehicle_catalog_id) DO UPDATE
  SET queued_at = now(), attempts = 0, last_error = NULL;

  RETURN true;
END;
$fn$;

COMMENT ON FUNCTION public.mm_car_market_set(uuid, text, text, uuid, uuid) IS
  'Step 5a item 1: the ONE writer of a market a maker''s book proves — market_source = manual, the code + book + page as evidence, an owner''s answer never overwritten, a before/after audit row, and the car queued for car-match.';

REVOKE ALL ON FUNCTION public.mm_car_market_set(uuid, text, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_car_market_set(uuid, text, text, uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 5. Item 3: one car's engine_type, from a row that printed the engine AND its fuel
-- ---------------------------------------------------------------------------
-- The same shape as the market writer. It fills an EMPTY engine_type only: a value the catalogue or the owner already
-- holds is never changed, and the engine code alone is never enough (the edge function decides; this writes).
CREATE OR REPLACE FUNCTION public.mm_car_engine_type_set(
  p_car_id uuid,
  p_engine_type text,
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
  v_type text := left(btrim(COALESCE(p_engine_type, '')), 60);
  v_evidence text := left(btrim(COALESCE(p_evidence, '')), 500);
  v_car public.vehicle_catalog%ROWTYPE;
  v_set boolean := false;
BEGIN
  IF v_type = '' THEN
    RAISE EXCEPTION 'the engine type to fill is empty';
  END IF;
  IF v_evidence = '' THEN
    RAISE EXCEPTION 'a proven engine type names its proof';
  END IF;

  SELECT * INTO v_car FROM public.vehicle_catalog vc WHERE vc.id = p_car_id FOR UPDATE;
  IF NOT FOUND OR v_car.merged_into_id IS NOT NULL OR COALESCE(v_car.status, 'active') <> 'active' THEN
    RETURN false;
  END IF;
  IF NULLIF(btrim(COALESCE(v_car.engine_type, '')), '') IS NOT NULL OR v_car.engine_type_source = 'owner' THEN
    RETURN false;
  END IF;

  BEGIN
    UPDATE public.vehicle_catalog
    SET engine_type = v_type,
        engine_type_source = 'manual',
        engine_type_evidence = v_evidence,
        engine_type_set_at = now(),
        updated_at = now()
    WHERE id = p_car_id
      AND NULLIF(btrim(COALESCE(engine_type, '')), '') IS NULL
      AND engine_type_source IS DISTINCT FROM 'owner';
    v_set := FOUND;
  EXCEPTION WHEN unique_violation THEN
    -- engine_type is part of the catalogue's identity: a row that becomes the same car as another one is left alone.
    RETURN false;
  END;

  IF NOT v_set THEN
    RETURN false;
  END IF;

  INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  VALUES (p_actor, 'manual_engine_type_from_book', 'vehicle_catalog', p_car_id::text,
          jsonb_build_object('engine_type', v_car.engine_type, 'engine_type_source', v_car.engine_type_source),
          jsonb_build_object('engine_type', v_type, 'engine_type_source', 'manual',
                             'engine_type_evidence', v_evidence, 'engine_type_set_at', now(),
                             'manual_id', p_manual_id));

  -- The turbo / hybrid word changes which of the book's values fit the car, so it is placed again.
  INSERT INTO public.maintenance_manual_car_match (vehicle_catalog_id)
  VALUES (p_car_id)
  ON CONFLICT (vehicle_catalog_id) DO UPDATE
  SET queued_at = now(), attempts = 0, last_error = NULL;

  RETURN true;
END;
$fn$;

COMMENT ON FUNCTION public.mm_car_engine_type_set(uuid, text, text, uuid, uuid) IS
  'Step 5a item 3: fill an EMPTY engine_type from a book row that printed the engine code and its fuel — stamped manual with the evidence, an existing value never changed.';

REVOKE ALL ON FUNCTION public.mm_car_engine_type_set(uuid, text, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_car_engine_type_set(uuid, text, text, uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 6. Item 1, for every book already in the library: the same rule, over the whole book
-- ---------------------------------------------------------------------------
-- The one-time data pass (docs/manuals_step5a_data_LIVE_apply.sql) walks the library with this. Keep the rule in step
-- with the edge function's own copy (supabase/functions/_fleet-server/maintenance_manual_cars.ts, `marketProofs`):
--   the car's make is the book's, the car's chassis_code is one of the codes the book prints (its cover's model_codes
--   or its own 型式 rows), the car's engine code is one of the engines the book prints (its engine_codes or its 型式
--   rows' engines), and the car has no market yet. The page named in the evidence is the 型式 row's page when the
--   book printed one, else "the cover".
CREATE OR REPLACE FUNCTION public.mm_prove_car_markets(
  p_manual_id uuid,
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  m public.maintenance_manual%ROWTYPE;
  v_codes text[];
  v_engines text[];
  v_car record;
  v_page integer;
  v_evidence text;
  v_label text;
  v_n integer := 0;
BEGIN
  SELECT * INTO m FROM public.maintenance_manual WHERE id = p_manual_id;
  IF NOT FOUND
     OR upper(btrim(COALESCE(m.market, ''))) NOT IN ('JP', 'EU', 'US', 'GCC', 'AU', 'GEN', 'JM')
     OR NULLIF(btrim(COALESCE(m.make, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(m.title, '')), '') IS NULL THEN
    -- A book with no market of the seven (a retired "OTHER", or none) proves no market: it cannot give one it has not.
    RETURN 0;
  END IF;

  -- Every 型式 code the book prints: the cover's list, then the rows its own pages print.
  SELECT array_agg(DISTINCT upper(regexp_replace(btrim(c.x), '\s+', '', 'g'))) INTO v_codes
  FROM (
    SELECT u.x FROM unnest(COALESCE(m.model_codes, ARRAY[]::text[])) AS u(x)
    UNION ALL
    SELECT t ->> 'code'
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(m.type_codes) = 'array' THEN m.type_codes ELSE '[]'::jsonb END) t
  ) c
  WHERE btrim(COALESCE(c.x, '')) <> '';

  -- Every engine code the book prints, as the catalogue writes it (letters and digits only, so "1NZ-FE" is "1nzfe").
  SELECT array_agg(DISTINCT regexp_replace(lower(c.x), '[^a-z0-9]', '', 'g')) INTO v_engines
  FROM (
    SELECT u.x FROM unnest(COALESCE(m.engine_codes, ARRAY[]::text[])) AS u(x)
    UNION ALL
    SELECT t ->> 'engine'
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(m.type_codes) = 'array' THEN m.type_codes ELSE '[]'::jsonb END) t
  ) c
  WHERE btrim(COALESCE(c.x, '')) <> '';

  -- No code, or no engine: the book proves neither, and a market is never guessed.
  IF COALESCE(cardinality(v_codes), 0) = 0 OR COALESCE(cardinality(v_engines), 0) = 0 THEN
    RETURN 0;
  END IF;

  FOR v_car IN
    SELECT vc.id, vc.chassis_code, vc.engine_code
    FROM public.vehicle_catalog vc
    WHERE COALESCE(vc.status, 'active') = 'active'
      AND vc.merged_into_id IS NULL
      AND vc.market IS NULL
      AND vc.market_source IS DISTINCT FROM 'owner'
      AND lower(btrim(vc.make)) = lower(btrim(m.make))
      AND upper(regexp_replace(btrim(COALESCE(vc.chassis_code, '')), '\s+', '', 'g')) = ANY (v_codes)
      AND regexp_replace(lower(COALESCE(vc.engine_code, '')), '[^a-z0-9]', '', 'g') = ANY (v_engines)
  LOOP
    SELECT min(NULLIF(regexp_replace(COALESCE(t ->> 'page', ''), '[^0-9]', '', 'g'), '')::integer) INTO v_page
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(m.type_codes) = 'array' THEN m.type_codes ELSE '[]'::jsonb END) t
    WHERE upper(regexp_replace(btrim(COALESCE(t ->> 'code', '')), '\s+', '', 'g'))
          = upper(regexp_replace(btrim(COALESCE(v_car.chassis_code, '')), '\s+', '', 'g'));

    v_label := CASE WHEN v_page IS NULL THEN 'the cover' ELSE format('PDF p. %s', v_page) END;
    v_evidence := format('型式 %s, %s — printed in "%s" (%s)',
                         v_car.chassis_code, v_car.engine_code, left(m.title, 160), v_label);

    IF public.mm_car_market_set(v_car.id, m.market, v_evidence, m.id, p_actor) THEN
      v_n := v_n + 1;
    END IF;
  END LOOP;

  RETURN v_n;
END;
$fn$;

COMMENT ON FUNCTION public.mm_prove_car_markets(uuid, uuid) IS
  'Step 5a item 1, for a whole book: every car that has no market yet and whose chassis_code AND engine code the book prints takes the book''s market. Returns how many cars it proved. Keep in step with marketProofs in maintenance_manual_cars.ts.';

REVOKE ALL ON FUNCTION public.mm_prove_car_markets(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_prove_car_markets(uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. Item 6 / R5-03: approving the oil / coolant / fuel-tank figure writes its stamp too
-- ---------------------------------------------------------------------------
-- The ONE writer of a maker value is unchanged in every other way: same refusals, same history, same undo. Only the
-- three plain catalogue columns (engine_oil_capacity_l, coolant_capacity_l, fuel_tank_capacity) now UPSERT the
-- catalog_spec_value stamp instead of updating a row that had to exist already — so a car that had no row for the key
-- gets one, and "from the maker's book" reaches the car page and public.mm_car_outside_range.

CREATE OR REPLACE FUNCTION public.maintenance_manual_spec_approve(p_spec_id uuid, p_version_ids uuid[] DEFAULT NULL::uuid[], p_actor uuid DEFAULT NULL::uuid, p_rule_reason text DEFAULT NULL::text, p_rule_run uuid DEFAULT NULL::uuid)
 RETURNS TABLE(written_version_id uuid, target_table text, old_value text, new_value text, changed boolean, refused_reason text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_watts text;
  r public.maintenance_manual_spec_row%ROWTYPE;
  m public.maintenance_manual%ROWTYPE;
  v_ids uuid[];
  v_id uuid;
  v_printed integer;
  v_text text;
  v_old text;
  v_target text;
  v_note text;
  v_before jsonb;
  v_after jsonb;
  v_reason text;
  v_newer text;
  v_key text;
  v_new_value text;
  v_written uuid[] := ARRAY[]::uuid[];
  v_other_id uuid;
  v_other_value text;
  v_also text;
  v_spec_old text;
  v_pos text;
  v_printed_lamp text;
  v_cond_note text;
  v_cond_code text;
  v_car_cond text;
  v_is_option boolean;
  v_this_cond text;
  v_car_words text;
BEGIN
  SELECT * INTO r FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'spec row % not found', p_spec_id;
  END IF;

  SELECT * INTO m FROM public.maintenance_manual mm WHERE mm.id = r.manual_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'manual % not found', r.manual_id;
  END IF;

  IF r.status <> 'draft' THEN
    RAISE EXCEPTION 'this value is already %', r.status
      USING HINT = 'Only a draft can be approved.';
  END IF;

  v_ids := COALESCE(NULLIF(p_version_ids, ARRAY[]::uuid[]), r.version_ids);
  IF v_ids IS NULL OR cardinality(v_ids) = 0 THEN
    RAISE EXCEPTION 'choose at least one version for this value'
      USING HINT = 'A value is written to catalogue versions, never to the whole model.';
  END IF;

  -- Which figure this coolant line is: the engine's, the power control unit's, the intercooler's or the fuel-cell
  -- stack's (BU-ENG-41). Each keeps its own key, so none is ever written over the car's main coolant. G9: a bulb's key
  -- is its position code. C4c-4: a front differential, a total fill, a clutch or a power-steering fluid has its own key.
  v_key := private.mm_spec_key_of(r.kind, r.key, r.applies_to);
  v_new_value := private.mm_spec_value_text(r.kind, r.value);
  -- G9-4: the lamp position this row is filed under (NULL when Roam does not know the printed lamp).
  v_pos := private.mm_bulb_position_for(r.key, r.applies_to);
  -- The words the page printed, kept beside the code as evidence: the reader's own field when it set one (G9-3), the
  -- row's key otherwise.
  v_printed_lamp := COALESCE(NULLIF(btrim(COALESCE(r.value ->> 'printed_name', '')), ''), r.key);
  -- C4c-1 / C4c-8: the words the page printed for this figure. The condition a CAR stores it under is read per car
  -- below (private.mm_condition_for_car): the narrowing words say which cars the figure is for, and the option word is
  -- the condition. A "without / except X" remark is the car's base figure. A bulb's key is a lamp position, so a bulb
  -- never carries an option.
  v_cond_note := private.mm_spec_condition_for(r.kind, r.key, r.applies_to);
  IF v_cond_note IS NOT NULL AND left(v_cond_note, 1) <> '?' AND r.kind <> 'bulb' THEN
    v_cond_code := v_cond_note;
  END IF;

  -- L2 (CR-04): the other grades the maker allows. `value` stays one grade; the rest is kept in the note, in the order
  -- the page printed them, without repeating the main grade. NULL when the page printed none.
  IF jsonb_typeof(r.value -> 'also') = 'array' THEN
    SELECT string_agg(btrim(e), ', ' ORDER BY ord)
      INTO v_also
    FROM jsonb_array_elements_text(r.value -> 'also') WITH ORDINALITY AS t(e, ord)
    WHERE btrim(e) <> ''
      AND lower(btrim(e)) <> lower(btrim(v_new_value));
    IF v_also IS NOT NULL THEN
      v_also := 'Also allowed: ' || v_also;
    END IF;
  END IF;

  v_printed := r.evidence_page - COALESCE(m.page_offset, 0);
  v_note := format(
    'Read from %s (%s), printed page %s.',
    m.title,
    COALESCE(m.market, 'market unknown'),
    v_printed
  );
  -- G9-4: the printed lamp name stays with the car's row, under the position code.
  IF r.kind = 'bulb' THEN
    v_note := v_note || format(' Printed as "%s".', v_printed_lamp);
  END IF;
  -- C4c-7: the printed condition stays with the car's row, under the option.
  IF v_cond_code IS NOT NULL THEN
    v_note := v_note || format(' Printed as "%s".', btrim(COALESCE(r.applies_to, '')));
  END IF;

  FOREACH v_id IN ARRAY v_ids LOOP
    -- --- CR-06: a refused car is skipped and reported; it never loses the value for the other cars ------
    v_reason := public.mm_manual_covers_car(m.id, v_id);
    IF v_reason IS NOT NULL THEN
      written_version_id := v_id;
      target_table := NULL;
      old_value := NULL;
      new_value := NULL;
      changed := false;
      refused_reason := v_reason;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- G9-2/G9-4: Roam never guesses a lamp, so a bulb it cannot place is refused for every car the same way.
    IF r.kind = 'bulb' AND v_pos IS NULL THEN
      written_version_id := v_id;
      target_table := NULL;
      old_value := NULL;
      new_value := NULL;
      changed := false;
      refused_reason := format('Roam does not know the lamp "%s", so it cannot be filed under a lamp position', left(v_printed_lamp, 160));
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- C4c-3 / C4c-8 / C4c-9: what the printed words mean for THIS car. '~' = the car's own row names the opposite
    -- kind, so the figure is another car's: it is skipped and listed (CR-06), never written on the wrong car.
    v_car_cond := private.mm_spec_condition_of(r.kind, r.key, r.applies_to, v_id);
    IF v_car_cond = '~' THEN
      SELECT NULLIF(btrim(concat_ws(' ', vc.drivetrain, vc.transmission)), '') INTO v_car_words
      FROM public.vehicle_catalog vc WHERE vc.id = v_id;
      written_version_id := v_id;
      target_table := NULL;
      old_value := NULL;
      new_value := NULL;
      changed := false;
      refused_reason := format(
        'the catalogue records this car as %s, so the %s figure is another car''s figure',
        COALESCE(v_car_words, 'a different drive or gearbox'), COALESCE(v_cond_code, r.key));
      RETURN NEXT;
      CONTINUE;
    END IF;
    v_is_option := (v_car_cond IS NOT NULL);
    v_this_cond := v_car_cond;

    v_newer := public.mm_newer_edition_value(r.id, v_id);
    IF v_newer IS NOT NULL THEN
      written_version_id := v_id;
      target_table := NULL;
      old_value := NULL;
      new_value := NULL;
      changed := false;
      refused_reason := format('a newer edition already gives this figure for that car: %s', v_newer);
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- S4 (a): one book, one value per car and key and condition ---------------------------------------
    IF r.kind <> 'tyre' THEN
      v_other_id := NULL;
      v_other_value := NULL;
      SELECT a.id, private.mm_spec_value_text(a.kind, a.value)
        INTO v_other_id, v_other_value
      FROM public.maintenance_manual_spec_row a
      WHERE a.manual_id = r.manual_id
        AND a.status = 'active'
        AND a.kind = r.kind
        AND a.id <> r.id
        AND private.mm_spec_key_of(a.kind, a.key, a.applies_to) = v_key
        AND v_id = ANY (a.version_ids)
        -- C4c-2: the same condition only. A book's "with rear heater" figure and its plain one are two figures, not
        -- two values for one car.
        AND private.mm_spec_condition_of(a.kind, a.key, a.applies_to, v_id) IS NOT DISTINCT FROM v_this_cond
        AND private.mm_spec_value_core(private.mm_spec_value_text(a.kind, a.value))
            <> private.mm_spec_value_core(v_new_value)
      LIMIT 1;
      IF v_other_id IS NOT NULL THEN
        written_version_id := v_id;
        target_table := NULL;
        old_value := NULL;
        new_value := NULL;
        changed := false;
        refused_reason := format(
          'this book already gives this car %s for %s; this value is %s',
          COALESCE(NULLIF(v_other_value, ''), 'an empty value'),
          v_key,
          COALESCE(NULLIF(v_new_value, ''), 'an empty value')
        );
        RETURN NEXT;
        CONTINUE;
      END IF;
    END IF;

    v_old := NULL;
    v_target := NULL;
    v_before := NULL;
    v_after := NULL;
    v_spec_old := NULL;
    refused_reason := NULL;

    -- --- a plain catalogue column: oil capacity, coolant capacity, fuel tank -------------------------
    -- C4c-2: an option figure never overwrites the car's own column; it is written to its option row below.
    IF NOT v_is_option
       AND r.kind IN ('fluid', 'fuel')
       AND v_key IN ('engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity') THEN      v_target := 'vehicle_catalog';
      v_text := btrim(COALESCE(r.value ->> 'value', ''));
      IF v_text = '' THEN
        RAISE EXCEPTION 'the value for % is empty', r.key;
      END IF;

      EXECUTE format('SELECT %I::text FROM public.vehicle_catalog WHERE id = $1', r.key)
        INTO v_old USING v_id;
      EXECUTE format('UPDATE public.vehicle_catalog SET %I = $1::numeric WHERE id = $2', r.key)
        USING v_text, v_id;

      SELECT s.value INTO v_spec_old
      FROM public.catalog_spec_value s
      WHERE s.scope = 'variant' AND s.spec_key = r.key AND s.vehicle_catalog_id = v_id;

      v_before := jsonb_build_object('column', r.key, 'value', v_old, 'spec_value', v_spec_old);
      v_after := jsonb_build_object(
        'column', r.key, 'value', v_text, 'spec_key', r.key,
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := v_text;
      changed := v_old IS DISTINCT FROM v_text;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text, v_before, v_after);

      -- Step 5a item 6 / R5-03: the catalogue column and the catalog_spec_value stamp are written together, so a car
      -- that had no row for this key gets one now. Before, only an EXISTING row was updated, so 272 oil / 243 coolant /
      -- 338 fuel-tank cars carried an approved maker figure with no "from the maker's book" stamp — and the car page's
      -- range flag (public.mm_car_outside_range) never saw it.
      INSERT INTO public.catalog_spec_value (
        spec_key, scope, vehicle_catalog_id, value, evidence_url, verified_by, verified_at,
        trust, trust_route, source_note
      ) VALUES (
        r.key, 'variant', v_id, v_text, 'r2:private/' || m.file_key, p_actor, now(),
        'confirmed', 'maker_document', concat_ws(' ', v_note, v_also)
      )
      ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant' DO UPDATE
      SET value = EXCLUDED.value,
          evidence_url = EXCLUDED.evidence_url,
          verified_by = EXCLUDED.verified_by,
          verified_at = EXCLUDED.verified_at,
          trust = EXCLUDED.trust,
          trust_route = EXCLUDED.trust_route,
          source_note = EXCLUDED.source_note;
      v_written := v_written || v_id;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- tyres: one row per position and size and condition (a full-load pressure is its own row) ------
    IF r.kind = 'tyre' THEN
      v_target := 'vehicle_tyre';
      v_text := btrim(COALESCE(r.value ->> 'size', ''));
      IF v_text = '' OR r.key NOT IN ('front', 'rear', 'spare') THEN
        RAISE EXCEPTION 'a tyre value needs a position (front/rear/spare) and a size';
      END IF;

      SELECT concat_ws(' ', t.size, t.pressure_kpa || ' kPa')
        INTO v_old
      FROM public.vehicle_tyre t
      WHERE t.vehicle_catalog_id = v_id
        AND t.position = r.key
        AND t.condition_code IS NOT DISTINCT FROM v_this_cond
      ORDER BY (t.is_optional = COALESCE((r.value ->> 'is_optional')::boolean, false)) DESC, t.size
      LIMIT 1;

      IF v_this_cond IS NULL THEN
        INSERT INTO public.vehicle_tyre (
          vehicle_catalog_id, position, size, load_speed_index, wheel_size, pressure_kpa, is_optional,
          source_note, evidence_url, manual_id, evidence_page
        ) VALUES (
          v_id,
          r.key,
          v_text,
          NULLIF(btrim(COALESCE(r.value ->> 'load_speed_index', '')), ''),
          NULLIF(btrim(COALESCE(r.value ->> 'wheel_size', '')), ''),
          NULLIF(btrim(COALESCE(r.value ->> 'pressure_kpa', '')), '')::integer,
          COALESCE((r.value ->> 'is_optional')::boolean, false),
          v_note,
          'r2:private/' || m.file_key,
          m.id,
          r.evidence_page
        )
        ON CONFLICT (vehicle_catalog_id, position, size) WHERE condition_code IS NULL DO UPDATE
        SET load_speed_index = EXCLUDED.load_speed_index,
            wheel_size = EXCLUDED.wheel_size,
            pressure_kpa = EXCLUDED.pressure_kpa,
            is_optional = EXCLUDED.is_optional,
            source_note = EXCLUDED.source_note,
            evidence_url = EXCLUDED.evidence_url,
            manual_id = EXCLUDED.manual_id,
            evidence_page = EXCLUDED.evidence_page,
            updated_at = now();
      ELSE
        INSERT INTO public.vehicle_tyre (
          vehicle_catalog_id, position, size, load_speed_index, wheel_size, pressure_kpa, is_optional,
          condition_code, source_note, evidence_url, manual_id, evidence_page
        ) VALUES (
          v_id,
          r.key,
          v_text,
          NULLIF(btrim(COALESCE(r.value ->> 'load_speed_index', '')), ''),
          NULLIF(btrim(COALESCE(r.value ->> 'wheel_size', '')), ''),
          NULLIF(btrim(COALESCE(r.value ->> 'pressure_kpa', '')), '')::integer,
          COALESCE((r.value ->> 'is_optional')::boolean, false),
          v_this_cond,
          v_note,
          'r2:private/' || m.file_key,
          m.id,
          r.evidence_page
        )
        ON CONFLICT (vehicle_catalog_id, position, size, condition_code) WHERE condition_code IS NOT NULL DO UPDATE
        SET load_speed_index = EXCLUDED.load_speed_index,
            wheel_size = EXCLUDED.wheel_size,
            pressure_kpa = EXCLUDED.pressure_kpa,
            is_optional = EXCLUDED.is_optional,
            source_note = EXCLUDED.source_note,
            evidence_url = EXCLUDED.evidence_url,
            manual_id = EXCLUDED.manual_id,
            evidence_page = EXCLUDED.evidence_page,
            updated_at = now();
      END IF;

      v_after := jsonb_build_object(
        'position', r.key, 'size', v_text,
        'condition', v_this_cond,
        'pressure_kpa', r.value ->> 'pressure_kpa',
        'is_optional', COALESCE((r.value ->> 'is_optional')::boolean, false),
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := concat_ws(' ', v_text, COALESCE(r.value ->> 'pressure_kpa', '') || ' kPa');
      changed := true;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
        jsonb_build_object('position', r.key, 'value', v_old, 'condition', v_this_cond), v_after);
      v_written := v_written || v_id;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- bulbs: one row per lamp position (G9-4: the position is the list's code) ---------------------
    IF r.kind = 'bulb' THEN
      v_target := 'vehicle_bulb';
      v_text := btrim(COALESCE(r.value ->> 'bulb_ref', ''));
      -- 74-32: the word Unknown is not a bulb; a lamp table that prints only watts is stored as its watts (BU-ENG-57).
      IF v_text ~* '^[[:space:]]*unknown[[:space:]]*$' THEN
        v_text := '';
      END IF;
      v_watts := btrim(regexp_replace(COALESCE(r.value ->> 'wattage_w', r.value ->> 'watts', ''), '[[:space:]]*W$', '', 'i'));
      IF v_text = '' AND v_watts = '' AND NOT COALESCE((r.value ->> 'is_led')::boolean, false) THEN
        RAISE EXCEPTION 'a bulb value needs the bulb or the wattage the page prints';
      END IF;

      SELECT NULLIF(concat_ws(' ', NULLIF(b.bulb_ref, ''), b.wattage_w || ' W'), '') INTO v_old
      FROM public.vehicle_bulb b
      WHERE b.vehicle_catalog_id = v_id AND b.position = v_pos;

      INSERT INTO public.vehicle_bulb (
        vehicle_catalog_id, position, bulb_ref, wattage_w, is_led, grade_note, source_note,
        evidence_url, manual_id, evidence_page
      ) VALUES (
        v_id,
        v_pos,
        v_text,
        NULLIF(v_watts, ''),
        COALESCE((r.value ->> 'is_led')::boolean, false),
        NULLIF(btrim(COALESCE(r.value ->> 'grade_note', '')), ''),
        v_note,
        'r2:private/' || m.file_key,
        m.id,
        r.evidence_page
      )
      ON CONFLICT (vehicle_catalog_id, position) DO UPDATE
      SET bulb_ref = EXCLUDED.bulb_ref,
          wattage_w = EXCLUDED.wattage_w,
          is_led = EXCLUDED.is_led,
          grade_note = EXCLUDED.grade_note,
          source_note = EXCLUDED.source_note,
          evidence_url = EXCLUDED.evidence_url,
          manual_id = EXCLUDED.manual_id,
          evidence_page = EXCLUDED.evidence_page,
          updated_at = now();

      v_after := jsonb_build_object(
        'position', v_pos, 'bulb_ref', v_text,
        'wattage_w', NULLIF(v_watts, ''),
        'printed_name', v_printed_lamp,
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := NULLIF(concat_ws(' ', NULLIF(v_text, ''), NULLIF(v_watts, '') || ' W'), '');
      changed := v_old IS DISTINCT FROM new_value;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
        jsonb_build_object('position', v_pos, 'value', v_old, 'printed_name', v_printed_lamp), v_after);
      v_written := v_written || v_id;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- C4c-2: an option figure is its own row, under its own condition -------------------------------
    IF v_is_option THEN
      v_target := 'catalog_spec_value_option';
      v_text := btrim(COALESCE(r.value ->> 'value', ''));
      IF v_text = '' THEN
        RAISE EXCEPTION 'the value for % is empty', v_key;
      END IF;

      SELECT s.value INTO v_old
      FROM public.catalog_spec_value_option s
      WHERE s.spec_key = v_key AND s.vehicle_catalog_id = v_id AND s.condition_code = v_this_cond;

      INSERT INTO public.catalog_spec_value_option (
        spec_key, vehicle_catalog_id, condition_code, value, evidence_url, verified_by, verified_at,
        trust, trust_route, source_note
      ) VALUES (
        v_key, v_id, v_this_cond, v_text, 'r2:private/' || m.file_key, p_actor, now(),
        'confirmed', 'maker_document',
        v_note || COALESCE(' ' || NULLIF(btrim(COALESCE(r.value ->> 'note', '')), ''), '') || COALESCE(' ' || v_also, '')
      )
      ON CONFLICT (spec_key, vehicle_catalog_id, condition_code) DO UPDATE
      SET value = EXCLUDED.value,
          evidence_url = EXCLUDED.evidence_url,
          verified_by = EXCLUDED.verified_by,
          verified_at = EXCLUDED.verified_at,
          trust = EXCLUDED.trust,
          trust_route = EXCLUDED.trust_route,
          source_note = EXCLUDED.source_note;

      v_after := jsonb_build_object(
        'spec_key', v_key, 'condition', v_this_cond, 'value', v_text,
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := v_text;
      changed := v_old IS DISTINCT FROM v_text;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
        jsonb_build_object('spec_key', v_key, 'condition', v_this_cond, 'value', v_old), v_after);
      v_written := v_written || v_id;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- everything else is a named spec value on the version ---------------------------------------
    v_target := 'catalog_spec_value';
    v_text := btrim(COALESCE(r.value ->> 'value', ''));
    IF v_text = '' THEN
      RAISE EXCEPTION 'the value for % is empty', v_key;
    END IF;

    SELECT s.value INTO v_old
    FROM public.catalog_spec_value s
    WHERE s.scope = 'variant' AND s.spec_key = v_key AND s.vehicle_catalog_id = v_id;

    INSERT INTO public.catalog_spec_value (
      spec_key, scope, vehicle_catalog_id, value, evidence_url, verified_by, verified_at,
      trust, trust_route, source_note
    ) VALUES (
      v_key, 'variant', v_id, v_text, 'r2:private/' || m.file_key, p_actor, now(),
      'confirmed', 'maker_document',
      v_note || COALESCE(' ' || NULLIF(btrim(COALESCE(r.value ->> 'note', '')), ''), '') || COALESCE(' ' || v_also, '')
    )
    ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant' DO UPDATE
    SET value = EXCLUDED.value,
        evidence_url = EXCLUDED.evidence_url,
        verified_by = EXCLUDED.verified_by,
        verified_at = EXCLUDED.verified_at,
        trust = EXCLUDED.trust,
        trust_route = EXCLUDED.trust_route,
        source_note = EXCLUDED.source_note;

    v_after := jsonb_build_object(
      'spec_key', v_key, 'value', v_text,
      'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
      'printed_page', v_printed, 'spec_row_id', r.id
    );
    written_version_id := v_id;
    target_table := v_target;
    old_value := v_old;
    new_value := v_text;
    changed := v_old IS DISTINCT FROM v_text;
    PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
      jsonb_build_object('spec_key', v_key, 'value', v_old), v_after);
    v_written := v_written || v_id;
    RETURN NEXT;
  END LOOP;

  IF cardinality(v_written) > 0 THEN
    UPDATE public.maintenance_manual_spec_row
    SET status = 'active',
        confidence = 'confirmed',
        version_ids = v_written,
        verified_by = p_actor,
        verified_at = now(),
        approved_by_rule = p_rule_reason IS NOT NULL,
        approval_reason = p_rule_reason,
        approval_run_id = p_rule_run,
        updated_at = now()
    WHERE id = p_spec_id;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid, text, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 8. The decide walk reaches every book again
-- ---------------------------------------------------------------------------
-- A book is decided again only when it was decided after the latest row here (public.mm_decide_apply_books). Without
-- this row the walk would pass over the books already decided, and the cars and markets Step 5a proves for them would
-- never reach their waiting values.
INSERT INTO public.mm_decide_rule_change (note)
VALUES ('Step 5a: the book proves its cars'' markets and engine types, and adds the builds its 型式 rows name, so every book is decided again');

NOTIFY pgrst, 'reload schema';

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261204120747', 'mm_step5a_cars_and_markets') ON CONFLICT (version) DO NOTHING;
