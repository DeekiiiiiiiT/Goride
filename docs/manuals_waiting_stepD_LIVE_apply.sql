-- ============================================================================
-- Step D (W-08, W-09 + the book's own version table) — PASTE-READY copy for production.
--
-- Apply this ONCE in the Supabase SQL editor on the GoRide project, after Step B and Step C are applied. Nothing here
-- touches live data until a decide runs: the re-key pass and the decide ride the paced walk ("Run on everything
-- waiting"), a few books a minute.
--
-- Source: supabase/migrations/20261205173020_mm_waiting_stepd_reading.sql (identical body). The last line records the
-- migration in the logbook; it is NOT in the committed file.
-- ============================================================================

-- Step D (docs/manuals-waiting-to-zero-plan.md §2 W-08 / W-09, and the book's own version table), 5 Dec 2026.
--
-- Builds on Step B (supabase/migrations/20261205161712_mm_waiting_stepb_cars.sql) and Step C
-- (supabase/migrations/20261205165620_mm_waiting_stepc_placement.sql), both reviewed and not yet live. Every function
-- rebuilt here starts from the newest of those two files: public.mm_decide_classify / private.mm_decide_apply_book /
-- public.mm_rekey_wrong_item_rows from Step C, public.mm_add_missing_cars_from_book from Step B,
-- public.maintenance_manual_type_codes_save from Step 5a (20261204120747), public.mm_decide_spec_row from Step 5b
-- (20261204140932), and public.mm_second_read_save from Step 3 (20261203070119). Nothing here reads the Step A file,
-- which is not shipped.
--
-- The owner's rule (unchanged): THE MAKER'S BOOK IS THE ONLY TRUTH. Step D stops the "waiting" that comes from READING
-- and from words that are not versions:
--   * D-1 (W-08) — a page with a tyre / capacity / bulb table is read by DeepSeek from the PICTURE (the one-page PDF,
--     with the page's own text added as help), and both prompts ask for each table row WHOLE (size + load + pressure,
--     lamp + bulb ref + watts), with the table's legend letters resolved from the legend, never returned as a bulb ref.
--   * D-2 — the second read compares LIKE WITH LIKE: the same item (same resolved key, same label and printed remark,
--     same tyre size). Another size's row or the base figure is never "the other answer"; a reader that printed no row
--     is saved as "not found", not as a disagreement.
--   * D-3 — when the two readers still disagree (or one found nothing) the page is read a THIRD time (DeepSeek on the
--     picture). 2 of 3 reads agreeing proves the value; otherwise it waits for a person with all three answers stored.
--   * D-4 (W-09) — a fluid is compared by its type word + product code (TC, FE, TE, WS, LX, DW-1 …), so "CVT Fluid
--     TC or FE" agrees with "CVT Fluid TC" and "e-Transaxle Fluid TE" with "e-Axle Fluid TE"; two different codes, or
--     two different words with no code, still disagree. (Edge side, next to secondReadMatch.)
--   * D-5 — the book's printed version rows (型式 / chassis type, engine code, engine SIZE, drive, gearbox, fuel) are
--     the book's own kind of row (maintenance_manual.type_codes), saved with their page and never approved onto a car
--     as a figure. Step B's car adder uses the SAME printed row's engine for a 4WD / manual version; that lifts R-B2
--     only where a row exists, and without one R-B2 still adds nothing.
--   * D-6 — words that are not versions: a tyre size in applies_to is not a car condition (on a tyre row its own size
--     is nothing; on another row it is the figure's label), "including X L reserve tank" is the value's note, and
--     "at change" / "drain" / "refill" stay labels. Existing waiting rows are fixed by the SAME paced re-key pass.
--
-- Safety: the third read obeys the same guards and caps as the second read (checkGuardsFor, maxSecondReads, deadline,
-- noteSecondReadSpend), and every approval still goes through public.maintenance_manual_spec_approve with the run id,
-- so "Undo Roam's approvals from this run" puts every approval back. One book is still decided in one transaction.
--
-- The paste copy for production is docs/manuals_waiting_stepD_LIVE_apply.sql (plus the logbook line). Check file:
-- supabase/tests/mm_waiting_stepD_CHECK.sql.
--
-- ---------------------------------------------------------------------------
-- 1. D-3: the third read saved on the row
-- ---------------------------------------------------------------------------

ALTER TABLE public.maintenance_manual_spec_row ADD COLUMN IF NOT EXISTS third_read jsonb;

COMMENT ON COLUMN public.maintenance_manual_spec_row.third_read IS
  'Step D (D-3): what the THIRD read of the page printed for this value — {reader, value, unit, agrees, at}. value NULL = the reader printed no row for this item (not a disagreement). Saved beside second_read so the screen can show all three answers.';

CREATE OR REPLACE FUNCTION public.mm_second_read_save(
  p_spec_id uuid,
  p_reader text,
  p_value text,
  p_unit text DEFAULT NULL::text,
  p_agrees boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_reader text := lower(btrim(COALESCE(p_reader, '')));
BEGIN
  IF v_reader NOT IN ('deepseek', 'gemini') THEN
    RAISE EXCEPTION 'the second read must come from deepseek or gemini, not %', COALESCE(NULLIF(v_reader, ''), 'nobody');
  END IF;

  UPDATE public.maintenance_manual_spec_row
  SET second_read = jsonb_build_object(
        'reader', v_reader,
        -- Step D (D-2): a NULL value means "this reader printed no row for this item" — not found, never a
        -- disagreement with another size's or another figure's row.
        'value', NULLIF(btrim(COALESCE(p_value, '')), ''),
        'unit', NULLIF(btrim(COALESCE(p_unit, '')), ''),
        'agrees', COALESCE(p_agrees, false),
        'at', now()
      ),
      -- A new second answer makes any older third answer stale: the third read is asked again from it.
      third_read = NULL,
      updated_at = now()
  WHERE id = p_spec_id
    AND status = 'draft';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'only a waiting value can take a second read';
  END IF;
END;
$fn$;

COMMENT ON FUNCTION public.mm_second_read_save(uuid, text, text, text, boolean) IS
  'G7 + Step D (D-2): records what the other reader read for this value on the same page (value NULL = it printed no row, "not found"), and clears any stale third answer.';

REVOKE ALL ON FUNCTION public.mm_second_read_save(uuid, text, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_second_read_save(uuid, text, text, text, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.mm_third_read_save(
  p_spec_id uuid,
  p_reader text,
  p_value text,
  p_unit text DEFAULT NULL::text,
  p_agrees boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_reader text := lower(btrim(COALESCE(p_reader, '')));
BEGIN
  IF v_reader NOT IN ('deepseek', 'gemini') THEN
    RAISE EXCEPTION 'the third read must come from deepseek or gemini, not %', COALESCE(NULLIF(v_reader, ''), 'nobody');
  END IF;

  UPDATE public.maintenance_manual_spec_row
  SET third_read = jsonb_build_object(
        'reader', v_reader,
        'value', NULLIF(btrim(COALESCE(p_value, '')), ''),
        'unit', NULLIF(btrim(COALESCE(p_unit, '')), ''),
        'agrees', COALESCE(p_agrees, false),
        'at', now()
      ),
      updated_at = now()
  WHERE id = p_spec_id
    AND status = 'draft';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'only a waiting value can take a third read';
  END IF;
END;
$fn$;

COMMENT ON FUNCTION public.mm_third_read_save(uuid, text, text, text, boolean) IS
  'Step D (D-3): records what the third read (DeepSeek on the page''s picture) printed for this value. value NULL = it printed no row. agrees = it read this row''s own value, so 2 of 3 reads prove it.';

REVOKE ALL ON FUNCTION public.mm_third_read_save(uuid, text, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_third_read_save(uuid, text, text, text, boolean) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. D-6: the words that are not versions — a tyre size, and a reserve tank
-- ---------------------------------------------------------------------------
-- A tyre size printed in applies_to ("175/65R15 84S", "4WD 185/55R16.83V タイヤ装備車") names a wheel, never a car
-- version. On a tyre row a size equal to the row's OWN size is not a condition at all; on any other row it is the
-- figure's label (Step C), never a car version. A refill note ("including 0.40 L reserve tank") belongs to the value's
-- note, not to the cars.
CREATE OR REPLACE FUNCTION private.mm_tyre_size_text(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $fn$
  -- The size without its load / speed index: 185/55R16.83V and 185/55R16 83V are the wheel 185/55R16.
  SELECT upper(COALESCE(m[1], '') || m[2] || '/' || m[3] || COALESCE(m[4], 'R') || m[5])
  FROM (SELECT regexp_match(
          upper(COALESCE(p_text, '')),
          '(T?)([0-9]{3})[[:space:]]*/[[:space:]]*([0-9]{2})[[:space:]]*(ZR|R|D)?[[:space:].]*([0-9]{2})') AS m) s
  WHERE m[2] IS NOT NULL;
$fn$;

COMMENT ON FUNCTION private.mm_tyre_size_text(text) IS
  'D-6: the tyre size printed in a remark, normalised to size only ("185/55R16.83V" -> "185/55R16"). NULL when the remark prints no size, so a size is never read as a car version.';

CREATE OR REPLACE FUNCTION private.mm_without_tyre_size(p_text text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO ''
AS $fn$
DECLARE
  v_out text := COALESCE(p_text, '');
BEGIN
  -- The size and its load / speed index ("175/65R15 84S", "185/55R16.83V"), then the word "tyre" that names the same
  -- wheel ("タイヤ装備車" / "tyres"): none of them says which car the figure is for.
  v_out := regexp_replace(v_out,
    'T?[0-9]{3}[[:space:]]*/[[:space:]]*[0-9]{2}[[:space:]]*(ZR|R|D)?[[:space:].]*[0-9]{2}([[:space:].]*[0-9]{2,3})?([[:space:].]*[A-Z]{1,2})?',
    ' ', 'gi');
  v_out := regexp_replace(v_out, '\m(tyres?|tires?)\M|タイヤ(装備車)?', ' ', 'gi');
  RETURN NULLIF(btrim(regexp_replace(v_out, '^[\s,;]+|[\s,;]+$|[\s]+', ' ', 'g')), '');
END;
$fn$;

COMMENT ON FUNCTION private.mm_without_tyre_size(text) IS
  'D-6: a remark with the tyre size (and the word tyre that names the same wheel) taken out, so the size can never narrow or label a car.';

CREATE OR REPLACE FUNCTION private.mm_reserve_tank_note(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $fn$
  -- The refill note a capacity row prints beside the figure: "including 0.40 L reserve tank". It is the value's note.
  SELECT btrim(m[1])
  FROM (SELECT regexp_match(COALESCE(p_text, ''), '(incl(?:uding|\.)[^,;()]*reserve tank[^,;()]*)', 'i') AS m) s
  WHERE m[1] IS NOT NULL;
$fn$;

COMMENT ON FUNCTION private.mm_reserve_tank_note(text) IS
  'D-6: the "including X L reserve tank" note a capacity row prints; it goes into the value''s note, never into the cars.';

REVOKE ALL ON FUNCTION private.mm_tyre_size_text(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_without_tyre_size(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_reserve_tank_note(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_tyre_size_text(text) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_without_tyre_size(text) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_reserve_tank_note(text) TO service_role;

-- ---------------------------------------------------------------------------
-- 2b. D-6: a tyre size or a refill note is never a condition on the cars
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.mm_condition_remark(p_kind text, p_applies_to text, p_value jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
  v_out text;
  v_grade text;
  v_name text;
  v_size text;
  v_own text;
BEGIN
  v_out := NULLIF(btrim(regexp_replace(
             regexp_replace(COALESCE(p_applies_to, ''), '※[0-9０-９]*[:：]?|[*＊][0-9０-９]+[:：]?', ' ', 'g'),
             '\s+', ' ', 'g')), '');
  -- D-6: a refill note is the value's note, never a condition on the cars.
  v_out := NULLIF(btrim(regexp_replace(
             regexp_replace(COALESCE(v_out, ''), '\(?\s*(incl(?:uding|\.)[^,;()]*reserve tank[^,;()]*)\)?', ' ', 'gi'),
             '^[\s,;]+|[\s,;]+$', '', 'g')), '');
  -- D-6: a tyre size names a wheel, never a car version. On a tyre row it is dropped only when it is the row's OWN size
  -- (a table row that repeated its size as a remark); on any other row it is never a condition at all.
  v_size := private.mm_tyre_size_text(v_out);
  IF v_size IS NOT NULL THEN
    v_own := upper(regexp_replace(COALESCE(p_value ->> 'size', ''), '\s+', '', 'g'));
    IF p_kind IS DISTINCT FROM 'tyre' OR position(v_size in v_own) > 0 THEN
      v_out := private.mm_without_tyre_size(v_out);
    END IF;
  END IF;
  IF p_kind IS DISTINCT FROM 'bulb' OR p_value IS NULL THEN
    RETURN v_out;
  END IF;
  v_grade := NULLIF(btrim(COALESCE(p_value ->> 'grade_note', '')), '');
  v_name := NULLIF(btrim(COALESCE(p_value ->> 'printed_name', '')), '');
  IF v_grade IS NOT NULL AND lower(v_grade) IS DISTINCT FROM lower(COALESCE(v_out, '')) THEN
    v_out := concat_ws(', ', v_out, v_grade);
  END IF;
  IF v_name IS NOT NULL
     AND lower(v_name) IS DISTINCT FROM lower(COALESCE(v_out, ''))
     AND lower(v_name) IS DISTINCT FROM lower(COALESCE(v_grade, '')) THEN
    v_out := concat_ws(', ', v_out, v_name);
  END IF;
  RETURN NULLIF(btrim(regexp_replace(COALESCE(v_out, ''), '\s+', ' ', 'g')), '');
END;
$function$;

COMMENT ON FUNCTION private.mm_condition_remark(text, text, jsonb) IS
  'Step 5b item 2 + Step C (W-07) + Step D (D-6): the printed words a figure is read by — the row''s remark, a bulb''s own grade note and printed lamp name — with a footnote mark (※1) and a refill note ("including 0.40 L reserve tank") removed, and a tyre size kept out of the cars (on a tyre row only when it is the row''s own size).';

CREATE OR REPLACE FUNCTION private.mm_spec_label_for(p_kind text, p_key text, p_applies_to text, p_value jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $fn$
DECLARE
  v_remark text;
  v_cond text;
  v_parts text[];
  v_last text;
  v_size text;
  v_drain text;
BEGIN
  -- W-06: a bulb's label is the words that say which bulb or which version of that lamp it is. A bulb never carries a
  -- condition of its own, so this is the only thing that tells "Halogen headlamp" from "LED headlamp" on one lamp.
  IF p_kind = 'bulb' THEN
    -- The words after the lamp's own name: "Headlamp — LED headlamp, low beam" is a label, the grade note beside it
    -- ("12V (gasoline, LPG)") is not — two readings of ONE lamp that differ only in that note are the same figure.
    v_remark := COALESCE(
      NULLIF(btrim(COALESCE(p_value ->> 'printed_name', '')), ''),
      p_key);
    RETURN private.mm_label_text(private.mm_lamp_fitting_words(v_remark, p_applies_to));
  END IF;

  -- D-6: on a row that is not a tyre, a tyre size printed in the remark is the figure's LABEL (one size's figure is
  -- not another size's figure), never a car version.
  IF p_kind IS DISTINCT FROM 'tyre' THEN
    v_size := private.mm_tyre_size_text(p_applies_to);
    IF v_size IS NOT NULL THEN
      RETURN private.mm_label_text(v_size);
    END IF;
  END IF;

  -- D-6: "at change" / "drain" / "refill" are different figures of one part, so they are its labels, never conditions.
  v_drain := (regexp_match(COALESCE(p_applies_to, ''), '\m(at change|drain(?:ed|age)?|refill)\M|交換時|ドレン|補充時', 'i'))[1];
  IF v_drain IS NOT NULL THEN
    RETURN private.mm_label_text(v_drain);
  END IF;

  v_remark := private.mm_condition_remark(p_kind, p_applies_to, p_value);
  IF COALESCE(v_remark, '') = '' THEN
    RETURN NULL;
  END IF;
  v_cond := private.mm_spec_condition_for(p_kind, p_key, p_applies_to, p_value);
  IF v_cond IS NULL OR left(v_cond, 1) IN ('?', '~') THEN
    RETURN NULL;
  END IF;
  v_parts := regexp_split_to_array(v_cond, '\+');
  v_last := v_parts[cardinality(v_parts)];
  -- "without / except X" ('!lsd') and a narrow word ('drive_2wd') are the car's PLAIN figure, never an option: only a
  -- word from the option family of public.spec_condition makes this figure one option of the item.
  IF left(v_last, 1) = '!' THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.spec_condition sc
    WHERE sc.code = v_last AND sc.family = 'option'
  ) THEN
    RETURN NULL;
  END IF;
  -- W-10: the position word the item already carries is not part of the label either.
  RETURN private.mm_label_text(private.mm_without_tyre_position(p_kind, p_key, v_remark));
END;
$fn$;

COMMENT ON FUNCTION private.mm_spec_label_for(text, text, text, jsonb) IS
  'Step C (W-04 / W-06) + Step D (D-6): the book''s own label for one figure, or NULL for the item''s plain figure. A tyre size on a non-tyre row and the drain words ("at change" / "drain" / "refill") are labels, never car conditions.';

-- ---------------------------------------------------------------------------
-- 3. D-5: the book's version rows keep the engine size they print
-- ---------------------------------------------------------------------------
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

    v_key := v_code || '|' || COALESCE(v_engine, '') || '|' || COALESCE(v_drive, '');
    IF v_key = ANY (v_seen) THEN CONTINUE; END IF;
    v_seen := v_seen || v_key;

    v_kept := v_kept || jsonb_build_object(
      'code', v_code,
      'engine', v_engine,
      'engine_cc', v_engine_cc,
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
  'Step 5a item 2 + Step D (D-5): keep the 型式 / version rows a page printed on the book (code, engine code, engine SIZE in cc, drive, gearbox, fuel, with the PDF page), and give a book whose cover prints no model code the codes its own rows print. Returns how many rows were new.';

-- ---------------------------------------------------------------------------
-- 3b. D-5: the car adder uses the SAME printed version row's engine
-- ---------------------------------------------------------------------------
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
      -- Step D (D-5): when the version row printed the engine size, that size is the car's (the catalogue's engine
      -- lookup below no longer overrides it).
      'engine_displacement_cc', COALESCE(v_code_cc, v_tpl_row.engine_displacement_cc),
      'engine_displacement_l', CASE WHEN v_code_cc IS NOT NULL THEN round(v_code_cc / 1000.0, 1)
                                    ELSE v_tpl_row.engine_displacement_l END,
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
          -- Step D (D-5): the printed version row's own size wins over the catalogue's engine record.
          'engine_displacement_cc', to_jsonb(COALESCE(v_code_cc, v_engine_row.engine_displacement_cc)),
          'engine_displacement_l', CASE WHEN v_code_cc IS NOT NULL THEN to_jsonb(round(v_code_cc / 1000.0, 1))
                                        ELSE to_jsonb(v_engine_row.engine_displacement_l) END,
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
                 private.mm_book_fuel_word(vr ->> 'fuel') AS fuel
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
             AND lower(v_ver_fuel) IS DISTINCT FROM private.mm_car_fuel_kind(v_tpl_row.fuel_type, v_tpl_row.fuel_category, v_tpl_row.fuel) THEN
            v_over := v_over || jsonb_build_object(
              'fuel_type', v_ver_fuel, 'fuel_category', NULL, 'fuel', NULL, 'engine_type', v_ver_fuel);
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
$fn$;

COMMENT ON FUNCTION public.mm_add_missing_cars_from_book(uuid, uuid, integer) IS
  'Step B (W-02) + Step D (D-5): for one book, add the car versions the book prints (its 型式 / version rows, its values'' words, its page engine sizes, a printed load class) that no car the book covers has. A 4WD / manual version is added with the engine, chassis type, gearbox and fuel the SAME printed version row names (this is the only place R-B2 is lifted); a blank field is still filled only from a row naming the car''s own chassis type. Stamped added_from_manual_id + added_from_page, capped per book.';

-- ---------------------------------------------------------------------------
-- 4. D-6: the one-time PACED re-key pass, now also fixing a tyre size and a refill note
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mm_rekey_wrong_item_rows(p_manual_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $fn$
DECLARE
  v_n integer := 0;
  v_fix integer := 0;
BEGIN
  -- Step C (W-07 / W-10): the item a figure belongs to, moved to the key it really belongs to.
  WITH wanted AS (
    SELECT s.id,
           private.mm_spec_key_of(s.kind, s.key, s.applies_to) AS new_key
    FROM public.maintenance_manual_spec_row s
    WHERE s.manual_id = p_manual_id
      AND s.status = 'draft'
      AND s.kind IN ('fluid', 'fuel')
  )
  UPDATE public.maintenance_manual_spec_row s
  SET key = w.new_key,
      updated_at = now()
  FROM wanted w
  WHERE s.id = w.id
    AND s.key IS DISTINCT FROM w.new_key
    AND w.new_key IN ('power_steering_capacity_l', 'power_steering_fluid',
                      'rear_motor_transaxle_capacity_l', 'rear_motor_transaxle_fluid',
                      'washer_front_capacity_l', 'washer_rear_capacity_l',
                      'front_brake_type', 'rear_brake_type')
    AND NOT EXISTS (
      SELECT 1 FROM public.maintenance_manual_spec_row o
      WHERE o.manual_id = s.manual_id
        AND o.kind = s.kind
        AND o.key = w.new_key
        AND COALESCE(o.applies_to, '') = COALESCE(s.applies_to, '')
        AND o.value = s.value
        AND o.id <> s.id);
  GET DIAGNOSTICS v_n = ROW_COUNT;

  -- Step D (D-6): a refill note ("including 0.40 L reserve tank") belongs to the value's note, not to the cars. The row
  -- keeps its value; only the words move.
  WITH wanted AS (
    SELECT s.id,
           private.mm_reserve_tank_note(s.applies_to) AS note,
           NULLIF(btrim(regexp_replace(regexp_replace(s.applies_to, '\(?\s*(incl(?:uding|\.)[^,;()]*reserve tank[^,;()]*)\)?', ' ', 'gi'), '^[\s,;]+|[\s,;]+$', '', 'g')), '') AS new_applies,
           jsonb_set(s.value, '{note}',
             to_jsonb(btrim(concat_ws(' ', NULLIF(btrim(COALESCE(s.value ->> 'note', '')), ''), private.mm_reserve_tank_note(s.applies_to)))),
             true) AS new_value
    FROM public.maintenance_manual_spec_row s
    WHERE s.manual_id = p_manual_id
      AND s.status = 'draft'
      AND s.applies_to IS NOT NULL
      AND private.mm_reserve_tank_note(s.applies_to) IS NOT NULL
  )
  UPDATE public.maintenance_manual_spec_row s
  SET applies_to = w.new_applies,
      value = w.new_value,
      updated_at = now()
  FROM wanted w
  WHERE s.id = w.id
    AND NOT EXISTS (
      SELECT 1 FROM public.maintenance_manual_spec_row o
      WHERE o.manual_id = s.manual_id
        AND o.kind = s.kind
        AND o.key = s.key
        AND COALESCE(o.applies_to, '') = COALESCE(w.new_applies, '')
        AND o.value = w.new_value
        AND o.id <> s.id);
  GET DIAGNOSTICS v_fix = ROW_COUNT;
  v_n := v_n + v_fix;

  -- Step D (D-6): on a TYRE row, a size printed in applies_to that is the row's OWN size is not a condition ("front
  -- 195/65R15, 195/65R15"). It is taken out. On any other row the size stays in the remark as the figure's label (Step
  -- C) and the helpers never read it as a car condition, so those rows need no rewrite.
  WITH wanted AS (
    SELECT s.id,
           private.mm_without_tyre_size(s.applies_to) AS new_applies
    FROM public.maintenance_manual_spec_row s
    WHERE s.manual_id = p_manual_id
      AND s.status = 'draft'
      AND s.kind = 'tyre'
      AND s.applies_to IS NOT NULL
      AND private.mm_tyre_size_text(s.applies_to) IS NOT NULL
      AND position(
            private.mm_tyre_size_text(s.applies_to)
            in upper(regexp_replace(COALESCE(s.value ->> 'size', ''), '\s+', '', 'g'))) > 0
  )
  UPDATE public.maintenance_manual_spec_row s
  SET applies_to = w.new_applies,
      updated_at = now()
  FROM wanted w
  WHERE s.id = w.id
    AND NOT EXISTS (
      SELECT 1 FROM public.maintenance_manual_spec_row o
      WHERE o.manual_id = s.manual_id
        AND o.kind = s.kind
        AND o.key = s.key
        AND COALESCE(o.applies_to, '') = COALESCE(w.new_applies, '')
        AND o.value = s.value
        AND o.id <> s.id);
  GET DIAGNOSTICS v_fix = ROW_COUNT;
  v_n := v_n + v_fix;

  RETURN v_n;
END;
$fn$;

COMMENT ON FUNCTION public.mm_rekey_wrong_item_rows(uuid) IS
  'Step C (W-07 / W-10) + Step D (D-6): one book''s figures filed under the wrong item are re-keyed to the item they belong to, a refill note ("including X L reserve tank") moves into the value''s note, and a tyre row''s own size leaves its remark. A row that would collide with one the book already holds is left alone.';

CREATE OR REPLACE FUNCTION public.mm_rekey_wrong_item_rows_books(
  p_after uuid DEFAULT NULL::uuid,
  p_book_limit integer DEFAULT 3,
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS TABLE (books_done integer, books_left integer, next_after uuid, rows_rekeyed integer, done boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_book_limit, 3), 10));
  b record;
  v_done integer := 0;
  v_rows integer := 0;
  v_last uuid := p_after;
  v_left integer := 0;
BEGIN
  FOR b IN
    SELECT DISTINCT s.manual_id
    FROM public.maintenance_manual_spec_row s
    WHERE s.status = 'draft'
      AND s.manual_id > COALESCE(p_after, '00000000-0000-0000-0000-000000000000'::uuid)
      AND (
        -- Step C (W-07 / W-10): a figure under the wrong item.
        (s.kind IN ('fluid', 'fuel')
         AND private.mm_spec_key_of(s.kind, s.key, s.applies_to) IN
             ('power_steering_capacity_l', 'power_steering_fluid',
              'rear_motor_transaxle_capacity_l', 'rear_motor_transaxle_fluid',
              'washer_front_capacity_l', 'washer_rear_capacity_l',
              'front_brake_type', 'rear_brake_type')
         AND private.mm_spec_key_of(s.kind, s.key, s.applies_to) IS DISTINCT FROM s.key)
        -- Step D (D-6): a refill note on the cars.
        OR (s.applies_to IS NOT NULL AND private.mm_reserve_tank_note(s.applies_to) IS NOT NULL)
        -- Step D (D-6): a tyre row repeating its own size in the remark (cheap prefilter, then the size itself).
        OR (s.kind = 'tyre'
            AND s.applies_to ~ '[0-9]{3}[[:space:]]*/[[:space:]]*[0-9]{2}'
            AND private.mm_tyre_size_text(s.applies_to) IS NOT NULL
            AND position(
                  private.mm_tyre_size_text(s.applies_to)
                  in upper(regexp_replace(COALESCE(s.value ->> 'size', ''), '\s+', '', 'g'))) > 0)
      )
    ORDER BY s.manual_id
    LIMIT v_limit
  LOOP
    v_rows := v_rows + public.mm_rekey_wrong_item_rows(b.manual_id);
    v_done := v_done + 1;
    v_last := b.manual_id;
  END LOOP;

  SELECT count(*)::integer INTO v_left
  FROM (
    SELECT DISTINCT s.manual_id
    FROM public.maintenance_manual_spec_row s
    WHERE s.status = 'draft'
      AND s.manual_id > COALESCE(v_last, p_after, '00000000-0000-0000-0000-000000000000'::uuid)
      AND (
        (s.kind IN ('fluid', 'fuel')
         AND private.mm_spec_key_of(s.kind, s.key, s.applies_to) IN
             ('power_steering_capacity_l', 'power_steering_fluid',
              'rear_motor_transaxle_capacity_l', 'rear_motor_transaxle_fluid',
              'washer_front_capacity_l', 'washer_rear_capacity_l',
              'front_brake_type', 'rear_brake_type')
         AND private.mm_spec_key_of(s.kind, s.key, s.applies_to) IS DISTINCT FROM s.key)
        OR (s.applies_to IS NOT NULL AND private.mm_reserve_tank_note(s.applies_to) IS NOT NULL)
        OR (s.kind = 'tyre'
            AND s.applies_to ~ '[0-9]{3}[[:space:]]*/[[:space:]]*[0-9]{2}'
            AND private.mm_tyre_size_text(s.applies_to) IS NOT NULL
            AND position(
                  private.mm_tyre_size_text(s.applies_to)
                  in upper(regexp_replace(COALESCE(s.value ->> 'size', ''), '\s+', '', 'g'))) > 0)
      )
  ) q;

  books_done := v_done;
  books_left := v_left;
  next_after := v_last;
  rows_rekeyed := v_rows;
  done := v_left = 0;
  RETURN NEXT;
END;
$fn$;

COMMENT ON FUNCTION public.mm_rekey_wrong_item_rows_books(uuid, integer, uuid) IS
  'Step C (W-07 / W-10) + Step D (D-6) over the whole library: a few books a call (three by default, the walk''s own pace), never one big statement. Returns the counts and where to carry on.';

-- ---------------------------------------------------------------------------
-- 5. D-2 / D-3: the decide reads the second answer like with like, and the third read decides
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.mm_decide_classify(uuid, uuid, uuid, integer);

-- Step D: the third read's own answer is on the row (D-3), and the item's label and printed remark are returned so the
-- second / third read in the edge can compare like with like (D-2).
CREATE OR REPLACE FUNCTION public.mm_decide_classify(p_manual_id uuid DEFAULT NULL::uuid, p_spec_id uuid DEFAULT NULL::uuid, p_after uuid DEFAULT NULL::uuid, p_limit integer DEFAULT NULL::integer)
 RETURNS TABLE(spec_row_id uuid, manual_id uuid, kind text, spec_key text, value_text text, evidence_page integer, verdict text, test text, code text, needs_second_read boolean, set_aside boolean, set_aside_kind text, newer_edition_car_ids uuid[], needs_third_read boolean, spec_label text, applies_note text, tyre_size text)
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
           s.third_read,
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
           -- Step C (W-04 / W-06): the book's own words for this figure when it is ONE OPTION of the item ("with rear
           -- wiper", "LED headlamp", "GX, AX", "light load"), else NULL. Two figures of one item are told apart by it.
           private.mm_spec_label_for(s.kind, s.key, s.applies_to, s.value) AS label,
           -- Step D (D-2): the printed remark as the Step C helpers read it, so the second / third read compares the
           -- SAME item (same label, same remark), never raw text.
           private.mm_condition_remark(s.kind, s.applies_to, s.value) AS applies_note,
           -- Step C (W-05): the viscosity grades this row prints, the recommended one first; empty when it prints none.
           private.mm_spec_grade_set(s.value) AS grades,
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
           private.mm_spec_key_of(s.kind, s.key, s.applies_to) AS spec_key,
           -- Step C: the book's own words for an option figure, read once per value like the key.
           private.mm_spec_label_for(s.kind, s.key, s.applies_to, s.value) AS label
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
           r.label,
           private.mm_spec_grade_set(r.value) AS grades,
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
    SELECT r.id, r.manual_id, r.kind, r.spec_key, r.label, r.grades, r.core, r.also_cores, r.tyre_size, r.tyre_pressure,
           -- C4c-2 / C4c-8: the condition is per car - the narrowing words filter the car, and the option word is
           -- the condition its figure is stored under. `~` means the figure is not that car's at all, so it never
           -- claims the car (and never clashes with the car's own figure). A value that prints no condition word (or
           -- only one Roam cannot use) is the car's plain figure, except a clutch figure (C4c-9) - R4d-03.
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
       -- Step C (W-04): two figures of the same item are told apart by the book's own label for them.
       AND x.label IS NOT DISTINCT FROM p.label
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
     -- Step C (W-04): only a figure with the same label is the same item's figure.
     AND x.label IS NOT DISTINCT FROM p.label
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
  -- one scan of every claim per value. Same three tests as before, same answers - but Step 5c item 3 leaves out the cars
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
             -- Step C (W-05): two oil-grade rows of one book whose grade sets overlap are ONE answer (the page prints
             -- a recommended grade plus the ones it allows); only sets that share no grade are a real second figure.
             AND NOT (p.kind <> 'tyre' AND p.grades && x.grades)
           ) AS clash_same_book,
           -- G8-1: a tyre clashes only at the SAME size with a DIFFERENT pressure; another size never clashes.
           -- G8-3: an OLDER edition of the same market never decides for this book, so it is not a clash.
           bool_or(
             x.manual_id <> p.manual_id
             AND CASE
               WHEN p.kind = 'tyre' THEN
                 x.tyre_size IS NOT DISTINCT FROM p.tyre_size
                 AND x.tyre_pressure IS DISTINCT FROM p.tyre_pressure
               ELSE x.core <> p.core AND NOT (p.grades && x.grades)
             END
             AND NOT COALESCE(bp.x_older, false)
           ) AS clash_other_book,
           bool_or(
             x.manual_id <> p.manual_id
             AND CASE
               WHEN p.kind = 'tyre' THEN
                 x.tyre_size IS NOT DISTINCT FROM p.tyre_size
                 AND x.tyre_pressure IS NOT DISTINCT FROM p.tyre_pressure
               -- Step C (W-05): two grade sets that share a grade are the same answer, whatever brand each printed.
               ELSE x.core = p.core OR (p.kind <> 'tyre' AND p.grades && x.grades)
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
     -- Step C (W-04): "with rear wiper" and "without rear wiper" are two figures, told apart by their own words.
     AND x.label IS NOT DISTINCT FROM p.label
    LEFT JOIN book_pairs bp ON bp.this_book = p.manual_id AND bp.other_book = x.manual_id
    LEFT JOIN cars_scope cs ON cs.id = p.id
    WHERE p.proved
      AND NOT (u.car = ANY (cs.covered_cars))
    GROUP BY p.id
  ),
  -- Step 5b item 2: two rows of ONE lamp that read the same after the reading (same position, same condition words, same
  -- figure) are one value, not two. The later row is the duplicate and names the earlier one - which may already have been
  -- approved, so the earlier row is read from the table, not only from this batch.
  lamp_rows AS MATERIALIZED (
    SELECT s.id,
           s.manual_id,
           s.status,
           s.created_at,
           private.mm_bulb_position_for(s.key, s.applies_to) AS lamp_position,
           private.mm_spec_condition_for(s.kind, s.key, s.applies_to, s.value) AS cond_note,
           -- Step C (W-04 / W-06): the book's own label, so two rows of one lamp with different labels are two figures.
           private.mm_spec_label_for(s.kind, s.key, s.applies_to, s.value) AS label,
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
     -- Step C (W-06): "Halogen" and "LED" are two figures of one lamp, never a duplicate of each other.
     AND a.label IS NOT DISTINCT FROM b.label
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
            -- Step C (W-04): a tyre lives in its own table with its own condition and label, so it is looked up
            -- there first — a labelled or full-load pressure is the same row, never an option of a named spec.
            WHEN p.kind = 'tyre' THEN
              EXISTS (
                SELECT 1 FROM public.vehicle_tyre t
                WHERE t.vehicle_catalog_id = c
                  AND t.position = p.key
                  AND t.condition_code IS NOT DISTINCT FROM cc.cond
                  AND t.label IS NOT DISTINCT FROM p.label
                  AND upper(regexp_replace(t.size, '\s+', '', 'g')) IS NOT DISTINCT FROM p.tyre_size
                  AND t.pressure_kpa IS NOT DISTINCT FROM p.tyre_pressure
              )
            -- C4c-2: an option figure is checked against the car's option row, never against its base value.
            WHEN cc.cond IS NOT NULL THEN
              EXISTS (
                SELECT 1 FROM public.catalog_spec_value_option o
                WHERE o.spec_key = p.spec_key
                  AND o.vehicle_catalog_id = c
                  AND o.condition_code = cc.cond
                  -- Step C (W-04): the car already holds this very labelled figure.
                  AND o.label IS NOT DISTINCT FROM p.label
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
            -- G9-4: the car already holds this very bulb, under the position code and the same label (W-06).
            WHEN p.kind = 'bulb' THEN
              EXISTS (
                SELECT 1 FROM public.vehicle_bulb vb
                WHERE vb.vehicle_catalog_id = c
                  AND vb.position = p.spec_key
                  AND vb.label IS NOT DISTINCT FROM p.label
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
        -- Step D (D-2): "not found" is not a disagreement. A saved second / third read with no value means the reader
        -- printed no row for this item; a saved read with a value that differs is a real disagreement.
        CASE
          WHEN p.second_read IS NULL THEN false
          ELSE NULLIF(btrim(COALESCE(p.second_read ->> 'value', '')), '') IS NOT NULL
        END AS second_read_found,
        CASE
          WHEN p.second_read IS NULL THEN NULL
          WHEN COALESCE((p.second_read ->> 'agrees')::boolean, false) THEN true
          ELSE false
        END AS second_read_agrees,
        -- Step D (D-3): the third read, saved on the row, decides by majority: it approves only by agreeing with this
        -- row's own value, so the row's figure is proved by two reads and never overwritten.
        CASE
          WHEN p.third_read IS NULL THEN NULL
          WHEN COALESCE((p.third_read ->> 'agrees')::boolean, false) THEN true
          ELSE false
        END AS third_read_agrees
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
        -- (inside or outside the range alike).
        WHEN f.second_read_agrees IS TRUE THEN NULL
        -- Step D (D-3): the two readers did not agree (a different figure, or no row at all), so the page is read a
        -- third time before a person is asked.
        WHEN f.second_read IS NOT NULL AND f.third_read IS NULL THEN 'needs_third_read'
        -- Step D (D-3): the third read agrees with this row's own value: 2 of the 3 reads now print it, so it is proved.
        WHEN f.third_read_agrees IS TRUE THEN NULL
        -- Step D (D-3): all three reads differ, or two of them printed nothing: the value waits for a person. The stored
        -- second / third answers are kept on the row so the screen shows all three.
        WHEN f.second_read IS NOT NULL AND f.third_read IS NOT NULL THEN 'second_read_disagrees'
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
           WHEN d.code = 'needs_third_read' THEN 'third_read'
           ELSE 'wait'
         END AS verdict,
         CASE
           WHEN d.code IS NULL AND d.agrees_other_book THEN 'second_book'
           WHEN d.code IS NULL AND d.agrees_catalogue THEN 'catalogue'
           -- Step 4e: two readers agreed on the same page. The name no longer says "range": the range has nothing to
           -- do with it, and a value the range does not know is approved the same way.
           WHEN d.code IS NULL AND d.second_read_agrees IS TRUE THEN 'second_read'
           -- Step D (D-3): the third read agreed with the row's own value.
           WHEN d.code IS NULL AND d.third_read_agrees IS TRUE THEN 'third_read'
           ELSE NULL
         END AS test,
         d.code,
         (d.code IN ('needs_second_read', 'needs_third_read')) AS needs_second_read,
         -- G8-3: a newer edition decides for every car this value claims. Step 5b item 2: a duplicate lamp is set aside
         -- too, naming the row that keeps the value.
         COALESCE((d.code = 'newer_edition' AND d.newer_all) OR d.code = 'duplicate_row', false) AS set_aside,
         -- Step 5c items 1-2: the fixed type the screens count and show (NULL = not set aside).
         CASE
           WHEN d.code = 'newer_edition' AND d.newer_all THEN 'newer_edition'
           WHEN d.code = 'duplicate_row' THEN 'duplicate'
           ELSE NULL
         END AS set_aside_kind,
         -- Step 5c item 3: the cars a newer edition decides for - evidence on the row, never written to a car.
         CASE WHEN cardinality(d.covered_cars) > 0 THEN d.covered_cars ELSE NULL END AS newer_edition_car_ids,
         -- Step D (D-2 / D-3): the third read is still owed for this value, and the item's own label and printed
         -- remark so the edge compares like with like.
         (d.code = 'needs_third_read') AS needs_third_read,
         d.label AS spec_label,
         d.applies_note,
         d.tyre_size
  FROM decided d
  ORDER BY d.id;
$function$;

REVOKE ALL ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) TO service_role;

COMMENT ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) IS
  'The decide rule (Step 3, 4a-5c, Step B, Step C, Step D): one answer per waiting value. Step D (D-2): a saved second answer with no value is "not found", never a disagreement; the item''s own label and printed remark are returned so the reads compare like with like. Step D (D-3): a value whose two readers did not agree waits for a THIRD read, and 2 of 3 agreeing reads prove it.';

-- ---------------------------------------------------------------------------
-- 6. D-3: the apply counts a value waiting for its third read with the second reads
-- ---------------------------------------------------------------------------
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
  -- Step C (W-07 / W-10): a figure the page filed under the wrong item (power steering, the rear-motor transaxle, a
  -- front / rear washer tank) is re-keyed first, so this decide places it under its own item. A few books a call is the
  -- walk's own pace; the one-time pass over the library is public.mm_rekey_wrong_item_rows_books.
  BEGIN
    PERFORM public.mm_rekey_wrong_item_rows(p_manual_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Step C re-key pass failed for book %: %', p_manual_id, SQLERRM;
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
      ELSIF v_row.test = 'third_read' THEN
        -- Step D (D-3): the third read of the page printed this row's own value, so two of three reads agree.
        v_reason := 'third read';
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

    ELSIF v_row.verdict IN ('second_read', 'third_read') THEN
      -- Step D (D-3): a value whose third read is still owed is the same kind of wait as a second read, and both go
      -- through the same paced "Do the second reads" path and its spend guards.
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
  'One book decided in one transaction: Step B fills the book''s blank car fields (W-03), adds the car versions it prints (W-02, using a printed version row''s engine where one exists — D-5) and takes off a car it does not cover (W-15) first — each best-effort — then the Step C / D re-key (W-07 / W-10 / D-6), then the Step 5c decide, the one writer and the book''s mark. A value waiting for its third read (D-3) is counted with the second reads, so the same paced path reads it.';

-- ---------------------------------------------------------------------------
-- 7. D-3: the sentence a person reads names the third answer
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mm_decide_spec_row(p_spec_id uuid)
 RETURNS TABLE(verdict text, test text, code text, reason text, needs_second_read boolean, spec_key text, value_text text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE
  r public.maintenance_manual_spec_row%ROWTYPE;
  c record;
  v_book text;
  v_other_value text;
  v_range public.mm_spec_range%ROWTYPE;
  v_has_range boolean;
  v_lamp text;
  v_cond_note text;
  v_cond_name text;
BEGIN
  SELECT * INTO r FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'spec row % not found', p_spec_id;
  END IF;

  v_lamp := COALESCE(NULLIF(btrim(r.key), ''), 'this lamp');
  v_cond_note := private.mm_spec_condition_for(r.kind, r.key, r.applies_to, r.value);
  IF v_cond_note IS NOT NULL AND left(v_cond_note, 1) = '?' THEN
    -- C4c-8: the note can name more than one word ("?lsd+diff_lock": two option words, so Roam must not pick one).
    SELECT string_agg(sc.name, ' / ' ORDER BY t.ord) INTO v_cond_name
    FROM unnest(string_to_array(substr(v_cond_note, 2), '+')) WITH ORDINALITY AS t(code, ord)
    JOIN public.spec_condition sc ON sc.code = t.code;
  END IF;

  IF r.status <> 'draft' THEN
    verdict := 'wait';
    test := NULL;
    code := 'not_draft';
    reason := format('This value is already %s.', r.status);
    needs_second_read := false;
    spec_key := private.mm_spec_key_of(r.kind, r.key, r.applies_to);
    value_text := private.mm_spec_value_text(r.kind, r.value);
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT * INTO c FROM public.mm_decide_classify(NULL, p_spec_id, NULL, NULL);
  IF NOT FOUND THEN
    verdict := 'wait';
    test := NULL;
    code := 'not_found';
    reason := 'This value is no longer waiting.';
    needs_second_read := false;
    spec_key := private.mm_spec_key_of(r.kind, r.key, r.applies_to);
    value_text := private.mm_spec_value_text(r.kind, r.value);
    RETURN NEXT;
    RETURN;
  END IF;

  verdict := c.verdict;
  test := c.test;
  code := c.code;
  needs_second_read := c.needs_second_read;
  spec_key := c.spec_key;
  value_text := c.value_text;

  IF c.verdict = 'approve' THEN
    IF c.test = 'second_book' THEN
      SELECT mm2.title INTO v_book
      FROM public.maintenance_manual_spec_row o
      JOIN public.maintenance_manual mm2 ON mm2.id = o.manual_id
      WHERE o.manual_id <> r.manual_id
        AND o.status IN ('draft', 'active')
        AND o.kind = r.kind
        AND private.mm_spec_key_of(o.kind, o.key, o.applies_to) = c.spec_key
        AND o.version_ids && r.version_ids
        AND private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value))
            = private.mm_spec_value_core(c.value_text)
        AND NOT public.mm_decide_same_edition(o.manual_id, r.manual_id)
      ORDER BY mm2.title
      LIMIT 1;
      reason := format('second book %s', COALESCE(v_book, 'another book'));
    ELSIF c.test = 'catalogue' THEN
      reason := 'catalogue already holds it';
    ELSIF c.test = 'third_read' THEN
      -- Step D (D-3): the third read of the page printed this row's own value, so two of the three reads agree.
      reason := 'third read';
    ELSE
      -- Step 4e: the two readers read the same page the same way. The range has nothing to do with it.
      reason := 'second read';
    END IF;
    RETURN NEXT;
    RETURN;
  END IF;

  IF c.code = 'unknown_lamp' THEN
    -- G9-2: never guess a lamp. The value is kept and waits under the words the page printed.
    reason := format('Roam does not know the lamp ''%s''.', left(v_lamp, 160))
      || ' A bulb is filed under a fixed list of lamp positions, so this value waits for a person instead of being guessed onto a lamp.';
  ELSIF c.code = 'unknown_condition' THEN
    -- C4c-1: never guess a condition. The value is kept and waits under the words the page printed.
    reason := format('Roam does not know the condition ''%s'' for this figure.', COALESCE(v_cond_name, substr(COALESCE(v_cond_note, ''), 2)))
      || ' A condition is filed under a fixed list and only on the figures it can qualify, so this value waits for a person instead of being guessed.';
  ELSIF c.code = 'not_sure' THEN
    reason := 'This value was stored as unsure, so it waits for a person.';
  ELSIF c.code = 'no_car' THEN
    reason := 'No car is proved for this value.';
  ELSIF c.code = 'waits_note' THEN
    reason := format('The note on this value says a person must choose its cars: %s', left(COALESCE(r.draft_note, ''), 200));
  ELSIF c.code = 'bad_key' THEN
    reason := 'This tyre value has no valid position (front / rear / spare).';
  ELSIF c.code = 'not_covered' THEN
    reason := 'This book does not cover any of the cars ticked for this value.';
  ELSIF c.code = 'duplicate_row' THEN
    -- Step 5b item 2: one lamp, one figure, one value. The earlier row keeps it; this one is set aside.
    reason := format(
      'This row is the same lamp (%s), the same words and the same figure (%s) as an earlier row of this book, so the two are ONE value. The earlier row keeps it and this row is set aside as a duplicate; it is never approved a second time.',
      COALESCE(NULLIF(private.mm_bulb_position_for(r.key, r.applies_to), ''), v_lamp),
      COALESCE(NULLIF(c.value_text, ''), 'empty'));
  ELSIF c.code = 'same_book' THEN
    SELECT mm2.title, private.mm_spec_value_text(o.kind, o.value) INTO v_book, v_other_value
    FROM public.maintenance_manual_spec_row o
    JOIN public.maintenance_manual mm2 ON mm2.id = o.manual_id
    WHERE o.manual_id = r.manual_id
      AND o.id <> r.id
      AND o.status IN ('draft', 'active')
      AND o.kind = r.kind
      AND private.mm_spec_key_of(o.kind, o.key, o.applies_to) = c.spec_key
      AND o.version_ids && r.version_ids
      AND private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value))
          <> private.mm_spec_value_core(c.value_text)
      -- C4c-5: a grade the page allows beside this one is the same value, not a second one.
      AND NOT (private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value)) = ANY (
        ARRAY(SELECT private.mm_spec_value_core(e)
              FROM jsonb_array_elements_text(
                CASE WHEN jsonb_typeof(r.value -> 'also') = 'array' THEN r.value -> 'also' ELSE '[]'::jsonb END) AS e)))
    ORDER BY o.id
    LIMIT 1;
    reason := format('This book also prints %s for %s, so one car would get two figures; this value is %s.',
                     COALESCE(NULLIF(v_other_value, ''), 'another value'), c.spec_key, COALESCE(NULLIF(c.value_text, ''), 'empty'));
  ELSIF c.code = 'newer_edition' THEN
    SELECT mm2.title, private.mm_spec_value_text(o.kind, o.value) INTO v_book, v_other_value
    FROM unnest(r.version_ids) AS car
    JOIN public.maintenance_manual_spec_row o
      ON o.status IN ('draft', 'active')
     AND o.kind = r.kind
     AND private.mm_spec_key_of(o.kind, o.key, o.applies_to) = c.spec_key
     AND o.manual_id <> r.manual_id
     AND car = ANY (o.version_ids)
     AND private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value))
         <> private.mm_spec_value_core(c.value_text)
    JOIN public.maintenance_manual mm2 ON mm2.id = o.manual_id AND mm2.status <> 'rejected'
    JOIN public.maintenance_manual m ON m.id = r.manual_id AND m.market = mm2.market
    WHERE public.mm_manual_covers_car(mm2.id, car) IS NULL
      AND (public.mm_edition_date(mm2.id), mm2.uploaded_at) > (public.mm_edition_date(m.id), m.uploaded_at)
      AND NOT public.mm_decide_same_edition(mm2.id, m.id)
      AND mm2.title = public.mm_decide_newer_edition(r.id, car)
    ORDER BY public.mm_edition_date(mm2.id) DESC, mm2.uploaded_at DESC
    LIMIT 1;
    reason := format(
      'The newer edition %s gives %s for this car, so it decides there; this value is set aside for that car and kept here, with both books named.',
      COALESCE(v_book, 'of this book'),
      COALESCE(NULLIF(v_other_value, ''), 'another value'));
  ELSIF c.code = 'cross_book' THEN
    SELECT mm2.title, private.mm_spec_value_text(o.kind, o.value) INTO v_book, v_other_value
    FROM public.maintenance_manual_spec_row o
    JOIN public.maintenance_manual mm2 ON mm2.id = o.manual_id
    WHERE o.manual_id <> r.manual_id
      AND o.status IN ('draft', 'active')
      AND o.kind = r.kind
      AND private.mm_spec_key_of(o.kind, o.key, o.applies_to) = c.spec_key
      AND o.version_ids && r.version_ids
      AND private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value))
          <> private.mm_spec_value_core(c.value_text)
    ORDER BY mm2.title
    LIMIT 1;
    reason := format('Another book disagrees: %s gives %s for %s, this book gives %s. Different markets never decide for each other, so it waits for a person.',
                     COALESCE(v_book, 'another book'),
                     COALESCE(NULLIF(v_other_value, ''), 'another value'),
                     c.spec_key,
                     COALESCE(NULLIF(c.value_text, ''), 'empty'));
  ELSIF c.code = 'needs_second_read' THEN
    SELECT * INTO v_range FROM public.mm_spec_range gd
    WHERE gd.key = CASE WHEN r.kind = 'tyre' THEN 'tyre_pressure_kpa' ELSE c.spec_key END;
    v_has_range := FOUND;
    -- Step 4e: "out_of_range", "no_range" and "no_number" are no longer answers of the rule, so the last wait with a
    -- reading doubt is this one, inside or outside the range alike.
    IF r.kind = 'bulb' THEN
      -- G9-4: a bulb is approved by a second book, by the car already holding it, or by a second read that agrees.
      reason := format(
        'No other book prints %s with the same bulb for this car and the car does not hold it yet, so the other reader must read the page again.',
        COALESCE(NULLIF(private.mm_bulb_position_for(r.key, r.applies_to), ''), v_lamp))
        || format(' This value is %s.', COALESCE(NULLIF(c.value_text, ''), 'empty'));
    ELSE
      reason := format(
        'No other book prints %s for this car and the catalogue does not hold it, so the other reader must read the page again.',
        COALESCE(NULLIF(c.value_text, ''), 'this value'));
      IF v_has_range AND private.mm_spec_number(r.kind, r.value) IS NOT NULL
         AND public.mm_spec_outside_range(r.kind, c.spec_key, private.mm_spec_number(r.kind, r.value)) THEN
        -- Information, never a reason to wait: the maker's book prints a figure Roam's range did not expect.
        reason := reason || format(' It is outside Roam''s normal range for %s (%s-%s %s), and the maker''s book still prints it.',
                                   c.spec_key, v_range.min_value, v_range.max_value, v_range.unit);
      END IF;
    END IF;
  ELSIF c.code = 'needs_third_read' THEN
    -- Step D (D-3): the two readers printed a different figure (or one printed no row), so the page is read a third
    -- time before this value is offered to a person.
    reason := format(
      'The two readers did not print the same %s for this item (%s / %s), so the page must be read a third time.',
      COALESCE(NULLIF(c.spec_key, ''), 'value'),
      COALESCE(NULLIF(r.second_read ->> 'value', ''), 'no row'),
      COALESCE(NULLIF(c.value_text, ''), 'empty'));
  ELSIF c.code = 'second_read_disagrees' THEN
    IF r.third_read IS NOT NULL THEN
      -- Step D (D-3): all three answers are on the row; the person sees every one of them.
      reason := format('The other reader read %s and a third read of the page read %s; this value is %s. All three reads differ, so a person must choose.',
                       COALESCE(NULLIF(r.second_read ->> 'value', ''), 'nothing'),
                       COALESCE(NULLIF(r.third_read ->> 'value', ''), 'nothing'),
                       c.value_text);
    ELSE
      reason := format('The other reader read %s on the same page; this value is %s.',
                       COALESCE(NULLIF(r.second_read ->> 'value', ''), 'nothing'), c.value_text);
    END IF;
  ELSE
    reason := format('This value waits for a person (%s).', COALESCE(c.code, 'unknown'));
  END IF;

  RETURN NEXT;
END;
$function$;

COMMENT ON FUNCTION public.mm_decide_spec_row(uuid) IS
  'The plain sentence a person reads for one waiting value (mm_decide_classify + the words). Step D (D-3) adds the third-read sentence and names all three answers when they differ.';

-- ---------------------------------------------------------------------------
-- 8. The rule change: every book is decided again under the new reading
-- ---------------------------------------------------------------------------
-- The walk passes over a book decided since its pages were last read, so without this row Step D would only reach books
-- read after it. The re-key pass rides along with the decide, a few books a minute.
INSERT INTO public.mm_decide_rule_change (note)
VALUES ('Step D: a table page is read from the picture by both readers (W-08); the second read compares the same item only, a reader that printed no row is "not found", and a third read decides (D-2 / D-3); the same fluid spelled two ways agrees (W-09); the book''s printed version rows carry the engine size and the car adder uses that same row''s engine (D-5); a tyre size and a refill note are not car versions (D-6)');

NOTIFY pgrst, 'reload schema';

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261205173020', 'mm_waiting_stepd_reading') ON CONFLICT (version) DO NOTHING;
