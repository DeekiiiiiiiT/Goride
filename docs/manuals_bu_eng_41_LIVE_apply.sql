-- ============================================================================
-- BU-ENG-41 — PASTE THIS into the Supabase SQL editor of project csfllzzastacofsvcdsc.
-- Generated from supabase/migrations/20261201021821_mm_fuel_cell_coolant_and_powertrain_words.sql: the statements below its header are that file's,
-- unchanged, then the verification reads, then this paste's logbook line (which the committed file must not carry).
--
-- What it changes (schema and functions only — no data):
--   1. new spec key fc_stack_coolant_capacity_l, and public.mm_spec_key_for: a coolant line's own figure (engine /
--      power control unit / intercooler / FC stack) chosen in one place, so the FC stack's 16.4 L of the Crown FCEV
--      book (`トヨタ純正 FC スタッククーラント … FC スタック 16.4`) never lands on the car's coolant_capacity_l;
--   2. public.maintenance_manual_spec_approve now asks that function for the key (body otherwise unchanged);
--   3. maintenance_manual.powertrain + model_codes, and mm_manual_covers_car judging them — the same facts the draft
--      placement already uses (a PHEV book never covers an HEV car on the same engine; a book that prints 型式 codes
--      covers only the cars those codes, or its own families, name). NULL on every book before this, so no live book's
--      ticks change;
--   4. vehicle_catalog_derive_powertrain learns LPG, the LPG hybrid, flex-fuel (E85 / E100) and the hydrogen engine
--      (水素エンジン, H2-ICE → ice with fuel hydrogen).
--
-- Read live before writing this (1 Dec 2026, read-only): 2725 non-confirmed car rows, 0 of which derive a different
-- powertrain under the new words; 0 rows with an LPG / E85 / E100 / flex fuel type; 2 Hydrogen rows, both `Fuel Cell`;
-- 0 books with a powertrain or a 型式 list. The verification at the end re-proves all of it after the paste.
-- ============================================================================

-- Manuals: the fuel-cell coolant's own figure, the book's proved powertrain, and the fuels the catalogue could not
-- name (1 Dec 2026, BU-ENG-41; owner's rule: the manual is law, the book proves the car, nothing is guessed).
--
-- 1. The Crown FCEV book prints two coolants on PDF p.540: `トヨタ純正 FC スタッククーラント … FC スタック 16.4` and
--    `トヨタ純正スーパーロングライフクーラント … インバーター 3.9`. Both were read as `coolant_capacity_l`, so approving
--    the FC stack's 16.4 L would have written it over the car's main coolant. Same fix as the hybrid
--    (20261129022825) and the intercooler (20261129024832): a coolant line whose remark names the FC stack gets its own
--    key, `fc_stack_coolant_capacity_l`, and never touches `coolant_capacity_l`.
-- 2. `maintenance_manual.powertrain` and `maintenance_manual.model_codes`: the powertrain and the 型式 codes the book
--    proves from its own words. The draft placement (packages/vehicle-catalog-core/src/manualPlacement.ts and the edge
--    mirror) and the approve gate (`mm_manual_covers_car`) then judge the same facts — a PHEV book never fills an HEV
--    car on the same engine, and a book that prints 型式 codes fills only the cars those codes, or the families it is
--    linked to, name. Both are NULL on every book uploaded before this, so no existing book's ticks change.
-- 3. The fuels the catalogue could not name: LPG and the LPG hybrid (the JPN Taxi), flex-fuel (E85 / E100 / バイオ混合
--    ガソリン) and a hydrogen engine (水素エンジン, H2-ICE: a spark-ignition engine whose fuel is hydrogen → ice, fuel
--    hydrogen). `vehicle_catalog.fuel` keeps its five values (petrol / diesel / cng / hydrogen / electric): an LPG or
--    flex-fuel engine is a spark-ignition engine on petrol-class fuel, so it derives `ice` with fuel `petrol`, and the
--    car's own `fuel_type` keeps the book's word (LPG, Petrol/E85). No existing car's derived powertrain changes: the
--    trigger derives only on insert / update of fuel_type / engine_type / fuel_category, and no live row uses the new
--    words (read 1 Dec 2026: the only Hydrogen rows are two `Fuel Cell` cars; no LPG, E85, E100 or flex row exists).
--    The paste's verification proves it on the live catalogue.
--
-- The one-off repairs are in the pasted copy only (docs/manuals_bu_eng_41_LIVE_apply.sql).

-- ---------------------------------------------------------------------------
-- 1. The FC stack's coolant is its own figure
-- ---------------------------------------------------------------------------

-- One transaction: any failed CHECK below undoes the whole paste (Claude's BU-ENG-41 check, 1 Dec).
begin;

INSERT INTO public.spec_key (key, label, value_type, unit)
VALUES ('fc_stack_coolant_capacity_l', 'FC stack coolant capacity', 'number', 'L')
ON CONFLICT (key) DO NOTHING;

-- The key a coolant line is written to. One place, so the approve step and any checker ask the same question.
CREATE OR REPLACE FUNCTION public.mm_spec_key_for(p_key text, p_applies_to text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $function$
  SELECT CASE
    -- BU-ENG-41: the fuel-cell stack's own circuit, printed as `トヨタ純正 FC スタッククーラント … FC スタック 16.4`.
    WHEN p_key = 'coolant_capacity_l'
         AND COALESCE(p_applies_to, '') ~* 'fc[[:space:]]*(スタック|stack)|fuel ?cell ?(stack|module)'
      THEN 'fc_stack_coolant_capacity_l'
    -- A hybrid prints two coolant figures: the engine's and the power control unit's (inverter) own circuit.
    WHEN p_key = 'coolant_capacity_l'
         AND COALESCE(p_applies_to, '') ~* 'power control unit|inverter|hybrid system|\mpcu\M|パワーコントロールユニット|インバーター|ハイブリッドシステム'
      THEN 'hybrid_coolant_capacity_l'
    WHEN p_key = 'coolant_capacity_l'
         AND COALESCE(p_applies_to, '') ~* 'intercooler|inter cooler|charge air|インタークーラー'
      THEN 'intercooler_coolant_capacity_l'
    ELSE p_key
  END;
$function$;

REVOKE ALL ON FUNCTION public.mm_spec_key_for(text, text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. The book's proved powertrain and its printed 型式 codes
-- ---------------------------------------------------------------------------

ALTER TABLE public.maintenance_manual
  ADD COLUMN IF NOT EXISTS powertrain text,
  ADD COLUMN IF NOT EXISTS model_codes text[];

COMMENT ON COLUMN public.maintenance_manual.powertrain IS
  'The powertrain the book proves from its own words (ice/mhev/hev/phev/erev/bev/fcev). NULL = proved none.';
COMMENT ON COLUMN public.maintenance_manual.model_codes IS
  'The 型式 codes the book''s own table prints. NULL/empty = the book prints no 型式 table.';

DO $$ BEGIN
  ALTER TABLE public.maintenance_manual
    ADD CONSTRAINT maintenance_manual_powertrain_check
      CHECK (powertrain IS NULL OR powertrain = ANY (ARRAY['ice','mhev','hev','phev','erev','bev','fcev']::text[]));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- The only writer of a spec value (body unchanged from 20261129024832 except the key routing, which now asks
-- mm_spec_key_for).
CREATE OR REPLACE FUNCTION public.maintenance_manual_spec_approve(
  p_spec_id uuid,
  p_version_ids uuid[] DEFAULT NULL::uuid[],
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS TABLE(written_version_id uuid, target_table text, old_value text, new_value text, changed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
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
  -- stack's (BU-ENG-41). Each keeps its own key, so none is ever written over the car's main coolant.
  v_key := public.mm_spec_key_for(r.key, r.applies_to);

  v_printed := r.evidence_page - COALESCE(m.page_offset, 0);
  v_note := format(
    'Read from %s (%s), printed page %s.',
    m.title,
    COALESCE(m.market, 'market unknown'),
    v_printed
  );

  FOREACH v_id IN ARRAY v_ids LOOP
    v_reason := public.mm_manual_covers_car(m.id, v_id);
    IF v_reason IS NOT NULL THEN
      RAISE EXCEPTION 'this book does not cover that car: %', v_reason
        USING HINT = 'A value can only be written to a car the book is for (its model, its dates, its engine).';
    END IF;

    v_newer := public.mm_newer_edition_value(r.id, v_id);
    IF v_newer IS NOT NULL THEN
      RAISE EXCEPTION 'a newer edition already gives this figure for that car: %', v_newer
        USING HINT = 'The newest edition that covers a car wins; this older book stays as evidence.';
    END IF;

    v_old := NULL;
    v_target := NULL;
    v_before := NULL;
    v_after := NULL;

    -- --- a plain catalogue column: oil capacity, coolant capacity, fuel tank -------------------------
    IF r.kind IN ('fluid', 'fuel')
       AND v_key IN ('engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity') THEN
      v_target := 'vehicle_catalog';
      v_text := btrim(COALESCE(r.value ->> 'value', ''));
      IF v_text = '' THEN
        RAISE EXCEPTION 'the value for % is empty', r.key;
      END IF;

      EXECUTE format('SELECT %I::text FROM public.vehicle_catalog WHERE id = $1', r.key)
        INTO v_old USING v_id;
      EXECUTE format('UPDATE public.vehicle_catalog SET %I = $1::numeric WHERE id = $2', r.key)
        USING v_text, v_id;

      v_before := jsonb_build_object('column', r.key, 'value', v_old);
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

      -- The same value kept as a named spec on this version (an older import) takes the maker's number too.
      UPDATE public.catalog_spec_value s
      SET value = v_text,
          evidence_url = 'r2:private/' || m.file_key,
          verified_by = p_actor,
          verified_at = now(),
          trust = 'confirmed',
          trust_route = 'maker_document',
          source_note = v_note
      WHERE s.scope = 'variant' AND s.spec_key = r.key AND s.vehicle_catalog_id = v_id;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- tyres: one row per position and size -------------------------------------------------------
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
      ORDER BY (t.is_optional = COALESCE((r.value ->> 'is_optional')::boolean, false)) DESC, t.size
      LIMIT 1;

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
      ON CONFLICT (vehicle_catalog_id, position, size) DO UPDATE
      SET load_speed_index = EXCLUDED.load_speed_index,
          wheel_size = EXCLUDED.wheel_size,
          pressure_kpa = EXCLUDED.pressure_kpa,
          is_optional = EXCLUDED.is_optional,
          source_note = EXCLUDED.source_note,
          evidence_url = EXCLUDED.evidence_url,
          manual_id = EXCLUDED.manual_id,
          evidence_page = EXCLUDED.evidence_page,
          updated_at = now();

      v_after := jsonb_build_object(
        'position', r.key, 'size', v_text,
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
        jsonb_build_object('position', r.key, 'value', v_old), v_after);
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- bulbs: one row per lamp position -----------------------------------------------------------
    IF r.kind = 'bulb' THEN
      v_target := 'vehicle_bulb';
      v_text := btrim(COALESCE(r.value ->> 'bulb_ref', ''));
      IF v_text = '' THEN
        RAISE EXCEPTION 'a bulb value needs the bulb the page prints';
      END IF;

      SELECT b.bulb_ref INTO v_old
      FROM public.vehicle_bulb b
      WHERE b.vehicle_catalog_id = v_id AND b.position = r.key;

      INSERT INTO public.vehicle_bulb (
        vehicle_catalog_id, position, bulb_ref, wattage_w, is_led, grade_note, source_note,
        evidence_url, manual_id, evidence_page
      ) VALUES (
        v_id,
        r.key,
        v_text,
        NULLIF(btrim(COALESCE(r.value ->> 'wattage_w', '')), ''),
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
        'position', r.key, 'bulb_ref', v_text,
        'wattage_w', r.value ->> 'wattage_w',
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := v_text;
      changed := v_old IS DISTINCT FROM v_text;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
        jsonb_build_object('position', r.key, 'value', v_old), v_after);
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
      v_note || COALESCE(' ' || NULLIF(btrim(COALESCE(r.value ->> 'note', '')), ''), '')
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
    RETURN NEXT;
  END LOOP;

  UPDATE public.maintenance_manual_spec_row
  SET status = 'active',
      confidence = 'confirmed',
      version_ids = v_ids,
      verified_by = p_actor,
      verified_at = now(),
      updated_at = now()
  WHERE id = p_spec_id;
END;
$function$;

-- The approve gate: the same facts the draft placement uses (model, family, powertrain, 型式 codes, dates, engine,
-- market). Body unchanged from 20261130032205 except the powertrain and 型式-code clauses (BU-ENG-41).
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
    WHEN COALESCE(cardinality(m.model_codes), 0) > 0
         AND NOT (
           regexp_replace(upper(COALESCE(vc.chassis_code, '')), '[^A-Z0-9]', '', 'g')
             = ANY (ARRAY(SELECT regexp_replace(upper(x), '[^A-Z0-9]', '', 'g') FROM unnest(m.model_codes) x))
           OR vc.platform_id = m.platform_id OR p.parent_id = m.platform_id
           OR vc.platform_id = ANY (m.extra_platform_ids) OR p.parent_id = ANY (m.extra_platform_ids)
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

-- ---------------------------------------------------------------------------
-- 3. The fuels the catalogue could not name
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.vehicle_catalog_derive_powertrain(
  p_fuel_type text,
  p_engine_type text,
  p_fuel_category text
)
RETURNS TABLE (powertrain text, fuel text, status text)
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT
    r.powertrain,
    r.fuel,
    r.status
  FROM (
    SELECT
      CASE
        WHEN nullif(btrim(coalesce(p_fuel_type, '')), '') IS NULL
          OR p_fuel_type = 'Electric/Hybrid'
          THEN NULL::text
        WHEN p_fuel_type = 'Hybrid(petrol)' AND p_fuel_category = 'Gas'
          THEN NULL::text
        WHEN coalesce(p_engine_type, '') ILIKE '%mild%'
          THEN 'mhev'
        WHEN p_fuel_type = 'Electric'
          THEN 'bev'
        WHEN p_fuel_type = 'Hydrogen' AND coalesce(p_engine_type, '') ILIKE '%fuel cell%'
          THEN 'fcev'
        -- BU-ENG-41: a hydrogen ENGINE (水素エンジン, H2-ICE) is a spark-ignition car whose fuel is hydrogen, so it is
        -- `ice` with fuel `hydrogen` — but only when the engine words say so. A hydrogen car whose engine is not named
        -- stays unproven (NULL / needs_check), never a guess.
        WHEN p_fuel_type = 'Hydrogen'
          AND coalesce(p_engine_type, '') ~* 'hydrogen engine|h2[- ]?ice|combustion|水素エンジン'
          THEN 'ice'
        WHEN p_fuel_type = 'Hydrogen'
          THEN NULL::text
        WHEN p_fuel_type IN ('Hybrid(petrol)', 'Petrol/Electric')
          AND (
            coalesce(p_engine_type, '') ILIKE '%phev%'
            OR coalesce(p_engine_type, '') ILIKE '%plug-in%'
          )
          THEN 'phev'
        WHEN p_fuel_type IN ('Hybrid(petrol)', 'Petrol/Electric')
          AND (
            coalesce(p_engine_type, '') ILIKE '%erev%'
            OR coalesce(p_engine_type, '') ILIKE '%reev%'
            OR coalesce(p_engine_type, '') ILIKE '%range extender%'
          )
          THEN 'erev'
        WHEN p_fuel_type IN ('Hybrid(petrol)', 'Petrol/Electric')
          THEN 'hev'
        WHEN p_fuel_type = 'Hybrid(diesel)'
          THEN 'hev'
        WHEN p_fuel_type = 'Petrol'
          THEN 'ice'
        WHEN p_fuel_type = 'Diesel'
          THEN 'ice'
        WHEN p_fuel_type IN ('CNG', 'CNG/LNG')
          THEN 'ice'
        -- BU-ENG-41: LPG (the JPN Taxi runs an LPG hybrid), and flex-fuel (E85 / E100 / バイオ混合ガソリン). Both are
        -- spark-ignition engines; their own `fuel_type` keeps the book's word.
        WHEN p_fuel_type ~* 'lpg' AND p_fuel_type ~* 'hybrid'
          THEN 'hev'
        WHEN p_fuel_type ~* 'lpg'
          THEN 'ice'
        WHEN p_fuel_type ~* 'e85|e100|flex' AND p_fuel_type ~* 'hybrid'
          THEN 'hev'
        WHEN p_fuel_type ~* 'e85|e100|flex'
          THEN 'ice'
        ELSE NULL::text
      END AS powertrain,
      CASE
        WHEN nullif(btrim(coalesce(p_fuel_type, '')), '') IS NULL
          OR p_fuel_type = 'Electric/Hybrid'
          THEN NULL::text
        WHEN p_fuel_type = 'Hybrid(petrol)' AND p_fuel_category = 'Gas'
          THEN 'petrol'::text
        WHEN coalesce(p_engine_type, '') ILIKE '%mild%'
          THEN CASE WHEN p_fuel_type ILIKE '%diesel%' THEN 'diesel' ELSE 'petrol' END
        WHEN p_fuel_type = 'Electric'
          THEN 'electric'::text
        WHEN p_fuel_type = 'Hydrogen' AND coalesce(p_engine_type, '') ILIKE '%fuel cell%'
          THEN 'hydrogen'::text
        WHEN p_fuel_type = 'Hydrogen'
          THEN 'hydrogen'::text
        WHEN p_fuel_type IN ('Hybrid(petrol)', 'Petrol/Electric', 'Petrol')
          THEN 'petrol'::text
        WHEN p_fuel_type = 'Hybrid(diesel)' OR p_fuel_type = 'Diesel'
          THEN 'diesel'::text
        WHEN p_fuel_type IN ('CNG', 'CNG/LNG')
          THEN 'cng'::text
        -- LPG and flex-fuel are petrol-class spark-ignition fuels: the catalogue's five fuel words have no sixth, and
        -- the car's own fuel_type keeps the book's word (LPG, Petrol/E85).
        WHEN p_fuel_type ~* 'lpg|e85|e100|flex'
          THEN 'petrol'::text
        ELSE NULL::text
      END AS fuel,
      CASE
        WHEN nullif(btrim(coalesce(p_fuel_type, '')), '') IS NULL
          OR p_fuel_type = 'Electric/Hybrid'
          THEN 'needs_check'::text
        WHEN p_fuel_type = 'Hybrid(petrol)' AND p_fuel_category = 'Gas'
          THEN 'needs_check'::text
        WHEN coalesce(p_engine_type, '') ILIKE '%mild%'
          THEN 'derived'::text
        WHEN p_fuel_type = 'Electric'
          THEN 'derived'::text
        WHEN p_fuel_type = 'Hydrogen' AND coalesce(p_engine_type, '') ILIKE '%fuel cell%'
          THEN 'derived'::text
        WHEN p_fuel_type = 'Hydrogen'
          AND coalesce(p_engine_type, '') ~* 'hydrogen engine|h2[- ]?ice|combustion|水素エンジン'
          THEN 'derived'::text
        WHEN p_fuel_type = 'Hydrogen'
          THEN 'needs_check'::text
        WHEN p_fuel_type IN ('Hybrid(petrol)', 'Petrol/Electric', 'Hybrid(diesel)', 'Petrol', 'Diesel', 'CNG', 'CNG/LNG')
          THEN 'derived'::text
        WHEN p_fuel_type ~* 'lpg|e85|e100|flex'
          THEN 'derived'::text
        ELSE 'needs_check'::text
      END AS status
  ) r;
$$;

REVOKE ALL ON FUNCTION public.vehicle_catalog_derive_powertrain(text, text, text)
  FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';


-- ============================================================================
-- Verification (read-only). Every line below must read the stated value; the `do` block raises if one does not.
-- ============================================================================

do $check$
declare
  v_text text;
  v_n integer;
begin
  select count(*) into v_n from public.spec_key where key = 'fc_stack_coolant_capacity_l';
  if v_n <> 1 then raise exception 'CHECK FAILED: fc_stack_coolant_capacity_l is missing.'; end if;

  -- the routing: one function, four figures
  if public.mm_spec_key_for('coolant_capacity_l', 'エンジン') <> 'coolant_capacity_l' then
    raise exception 'CHECK FAILED: a plain coolant line no longer stays coolant_capacity_l.';
  end if;
  if public.mm_spec_key_for('coolant_capacity_l', 'パワーコントロールユニット') <> 'hybrid_coolant_capacity_l' then
    raise exception 'CHECK FAILED: the PCU coolant is not routed to hybrid_coolant_capacity_l.';
  end if;
  if public.mm_spec_key_for('coolant_capacity_l', 'インタークーラー') <> 'intercooler_coolant_capacity_l' then
    raise exception 'CHECK FAILED: the intercooler coolant is not routed to intercooler_coolant_capacity_l.';
  end if;
  if public.mm_spec_key_for('coolant_capacity_l', 'FC スタック') <> 'fc_stack_coolant_capacity_l' then
    raise exception 'CHECK FAILED: the FC stack coolant is not routed to fc_stack_coolant_capacity_l.';
  end if;

  -- the new fuel words
  select powertrain || '/' || fuel into v_text from public.vehicle_catalog_derive_powertrain('LPG', null, 'LPG');
  if v_text <> 'ice/petrol' then raise exception 'CHECK FAILED: LPG derives %, expected ice/petrol.', v_text; end if;
  select powertrain || '/' || fuel into v_text from public.vehicle_catalog_derive_powertrain('Hybrid(LPG)', null, 'Hybrid');
  if v_text <> 'hev/petrol' then raise exception 'CHECK FAILED: an LPG hybrid derives %, expected hev/petrol.', v_text; end if;
  select powertrain || '/' || fuel into v_text from public.vehicle_catalog_derive_powertrain('Petrol/E85', null, 'Gas');
  if v_text <> 'ice/petrol' then raise exception 'CHECK FAILED: E85 derives %, expected ice/petrol.', v_text; end if;
  select powertrain || '/' || fuel into v_text from public.vehicle_catalog_derive_powertrain('Hydrogen', 'Hydrogen Engine', 'Hydrogen');
  if v_text is distinct from 'ice/hydrogen' then raise exception 'CHECK FAILED: a hydrogen engine derives %, expected ice/hydrogen.', v_text; end if;
  -- A hydrogen car whose engine is not named stays unproven (never guessed ice).
  select coalesce(powertrain, 'null') || '/' || status into v_text from public.vehicle_catalog_derive_powertrain('Hydrogen', null, 'Hydrogen');
  if v_text is distinct from 'null/needs_check' then raise exception 'CHECK FAILED: an unnamed hydrogen car derives %, expected null/needs_check.', v_text; end if;

  -- no existing car's derived powertrain changes
  select count(*) into v_n
  from public.vehicle_catalog c
  cross join lateral public.vehicle_catalog_derive_powertrain(c.fuel_type, c.engine_type, c.fuel_category) d
  where c.powertrain_status <> 'confirmed'
    and (c.powertrain is distinct from d.powertrain or c.fuel is distinct from d.fuel);
  if v_n <> 0 then
    raise exception 'CHECK FAILED: % car rows would derive a different powertrain than the one stored.', v_n;
  end if;

  -- every book is dormant for the new gates (0 of N carry a powertrain or a 型式 list)
  select count(*) into v_n from public.maintenance_manual where powertrain is not null or coalesce(cardinality(model_codes), 0) > 0;
  if v_n <> 0 then raise exception 'CHECK FAILED: % books already carry a powertrain / 型式 list.', v_n; end if;

  raise notice 'BU-ENG-41 paste OK: FC-stack coolant key + routing, LPG / flex / hydrogen-engine words, 0 changed car rows, 0 books with a powertrain.';
end;
$check$;

select count(*) filter (where powertrain_status <> 'confirmed') as car_rows_checked,
       count(*) filter (where fuel_type = 'Hydrogen') as hydrogen_rows,
       count(*) filter (where fuel_type ~* 'lpg|e85|e100|flex') as new_fuel_word_rows
from public.vehicle_catalog;

select count(*) as books, count(*) filter (where powertrain is null and coalesce(cardinality(model_codes), 0) = 0) as books_dormant
from public.maintenance_manual;

-- The logbook line (the owner's paste is never recorded by the editor; this is what makes CI's version list match):
INSERT INTO supabase_migrations.schema_migrations (version, name)
VALUES ('20261201021821', 'mm_fuel_cell_coolant_and_powertrain_words')
ON CONFLICT (version) DO NOTHING;

commit;
