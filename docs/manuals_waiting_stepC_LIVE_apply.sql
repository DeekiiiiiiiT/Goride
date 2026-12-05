-- Step C paste copy (docs/manuals-waiting-to-zero-plan.md §2 W-04 / W-05 / W-06 / W-07 / W-10 / W-11, 5 Dec 2026). This
-- is the SAME SQL as supabase/migrations/20261205165620_mm_waiting_stepc_placement.sql, plus the logbook line at the end
-- (the file in supabase/migrations/ never carries that line: supabase db start records it itself, and CI replays the
-- migrations).
--
-- Paste it once. Then run supabase/tests/mm_waiting_stepC_CHECK.sql (it always rolls back; expect "STEP C CHECK PASSED").
-- Then, in Dominion → Vehicles → car library, press "Run on everything waiting" (or let the worker decide three books a
-- minute): the decide now keeps BOTH figures of one item, each under the book's own label, and the walk re-keys the
-- figures a page filed under the wrong item as it reaches each book. The one-time re-key pass over the library is
-- PACED — a few books a call, never one statement (the 3 Dec crash):
--
--   -- measure on three books first (each call writes; it approves nothing)
--   select * from public.mm_rekey_wrong_item_rows_books(null, 3, null);
--   -- then carry on from where it says, a few books a call, until done = true
--   select * from public.mm_rekey_wrong_item_rows_books('<next_after>', 3, null);
--
-- Undo of every approval still works: "Undo Roam's approvals from this run" puts back exactly the labelled figure the
-- run wrote.
-- Step C (docs/manuals-waiting-to-zero-plan.md §2 W-04 / W-05 / W-06 / W-07 / W-10 / W-11), 5 Dec 2026.
--
-- Builds on Step B (supabase/migrations/20261205161712_mm_waiting_stepb_cars.sql). The two rebuilt functions
-- (public.mm_decide_classify, private.mm_decide_apply_book) start from that file's text, and
-- public.maintenance_manual_spec_approve / public.mm_decide_undo from Step 5c's
-- (20261204155837_mm_step5c_older_editions.sql). Nothing here reads the Step A file, which is not shipped.
--
-- The owner's rule (unchanged): THE MAKER'S BOOK IS THE ONLY TRUTH. Roam never guesses and never picks one of two
-- printed figures. Step C stops four more kinds of waiting where Roam already holds the figure but could not place it:
--
--   * W-04 — TWO FIGURES TIED TO PRINTED WORDS, BOTH KEPT. A book prints "with rear wiper 2.3 L / without 1.5 L",
--     "standard body / wide body", "with / without door mirror turn signal", "except RC grade", coolant "30% / 50%
--     mix", and tyre tables where one size carries several pressures by load or trim ("light load" / "full load",
--     "laden" / "unladen", "Long van, FR, Just Low…", load index 88H vs 84H). Both books print both rows, so the two
--     figures are not a disagreement, and Roam read them as a clash.
--     Fix: every figure keeps the book's OWN WORDS as its label (`catalog_spec_value_option.label`,
--     `vehicle_tyre.label`, `vehicle_bulb.label`). Both figures go live on the car, each with its label; the car page
--     lists every labelled figure under the item; the car's single catalogue figure is filled only from a figure with
--     NO label, so Roam never picks one. Figures of the same item are compared label to label: same label + different
--     figure = a real clash; different labels = no clash, in one book and across books alike.
--   * W-05 — OIL GRADES ARE COMPARED BY THE GRADE INSIDE THE TEXT. "0W-8; 0W-16, 0W-20, 5W-30 also OK" and
--     "Toyota Genuine Motor Oil SP 0W-16" name grades, not whole products. Two rows of one book whose grade sets
--     overlap are ONE answer (the recommended grade is the value, the rest is its `also` list); a grade set that
--     shares a grade with another book's agrees with it. Only sets that share no grade are two different figures.
--   * W-06 — TWO BULBS FOR ONE LAMP ARE TWO FIGURES. The lamp's own words decide the position, and the words after
--     them ("Halogen headlamp", "LED headlamp", "GX, AX", "— 15X") are the figure's LABEL, never its position — before,
--     "Front fog lamp — with door mirror turn signal" was filed as a turn signal. Low beam / high beam / fog stay
--     separate positions (the beam word of the same lamp still picks the beam). One lamp can hold the halogen and the
--     LED figure at once, each under its label.
--   * W-07 — FIGURES FILED UNDER THE WRONG ITEM. "Power steering" fluid gets its own key and its own capacity key; the
--     rear-motor transaxle gets its own key (it is not the gearbox); a footnote mark (※1, ※2) is not a remark about the
--     car — the reader prompt now replaces it with the footnote's own text, and a mark that is all a page printed names
--     nothing. Existing rows are re-keyed by a one-time PACED pass (a few books a call), then placed again.
--   * W-10 — "FRONT" AND "REAR" ARE POSITIONS, NOT CARS. On washer, differential, tyre and brake figures the position
--     word becomes part of the item (the front washer tank, the rear differential) and is taken out of the remark, so it
--     can never narrow or label the cars.
--   * W-11 — the 20 lamp names the live library waits on as `unknown_lamp` (50 values, 5 Dec) join the fixed lamp list
--     with their own position codes, in the two twins (supabase/functions/_fleet-server/bulb_position.ts and
--     packages/vehicle-catalog-core/src/bulbPosition.ts) and in private.mm_bulb_position_for here.
--
-- Every key is compared with public.mm_spec_key_for / private.mm_spec_key_of and every value with
-- private.mm_spec_value_core, never raw. Approvals still go through public.maintenance_manual_spec_approve with a run
-- id, so "Undo Roam's approvals from this run" keeps working: the label is written into the history row, and Undo puts
-- back exactly that labelled row.
--
-- The paste copy for production is docs/manuals_waiting_stepC_LIVE_apply.sql (plus the logbook line). Check file:
-- supabase/tests/mm_waiting_stepC_CHECK.sql.
--
-- ---------------------------------------------------------------------------
-- 1. The book's own label, on the car (W-04 / W-06)
-- ---------------------------------------------------------------------------
-- One item can now hold several figures, each under the book's own words for it. A figure with no label is the item's
-- plain figure — the one that fills the car's single catalogue figure. The identity of a stored figure is
-- (item, car, condition, label), so two books printing the same label are compared, and two labels never are.
ALTER TABLE public.catalog_spec_value_option ADD COLUMN IF NOT EXISTS label text;
COMMENT ON COLUMN public.catalog_spec_value_option.label IS
  'Step C (W-04): the book''s own words for this figure ("with rear wiper", "LED headlamp", "GX, AX", "light load"), lower-cased and trimmed so two books'' spellings of one label compare as one. NULL = the item''s plain figure. Figures are compared label to label: same label + different figure = a real clash, different labels = no clash.';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.catalog_spec_value_option'::regclass
      AND conname = 'catalog_spec_value_option_label_check'
  ) THEN
    ALTER TABLE public.catalog_spec_value_option
      ADD CONSTRAINT catalog_spec_value_option_label_check
      CHECK (label IS NULL OR length(btrim(label)) >= 1);
  END IF;
END;
$$;
DROP INDEX IF EXISTS public.catalog_spec_value_option_car;
CREATE UNIQUE INDEX IF NOT EXISTS catalog_spec_value_option_car
  ON public.catalog_spec_value_option (spec_key, vehicle_catalog_id, condition_code, COALESCE(label, ''));

ALTER TABLE public.vehicle_tyre ADD COLUMN IF NOT EXISTS label text;
COMMENT ON COLUMN public.vehicle_tyre.label IS
  'Step C (W-04): the book''s own words for this tyre figure (a trim, a load class, a load index: "light load", "full load", "laden", "unladen", "Long van, FR, Just Low"). NULL = the ordinary figure, the only one that can fill the car''s tyre size spec.';
DROP INDEX IF EXISTS public.vehicle_tyre_condition_key;
CREATE UNIQUE INDEX IF NOT EXISTS vehicle_tyre_condition_key
  ON public.vehicle_tyre (vehicle_catalog_id, "position", size, condition_code, COALESCE(label, ''))
  WHERE condition_code IS NOT NULL;
DROP INDEX IF EXISTS public.vehicle_tyre_base_key;
CREATE UNIQUE INDEX IF NOT EXISTS vehicle_tyre_base_key
  ON public.vehicle_tyre (vehicle_catalog_id, "position", size, COALESCE(label, ''))
  WHERE condition_code IS NULL;

ALTER TABLE public.vehicle_bulb ADD COLUMN IF NOT EXISTS label text;
COMMENT ON COLUMN public.vehicle_bulb.label IS
  'Step C (W-06): the book''s own words for this bulb of the lamp ("Halogen headlamp", "LED headlamp", "GX, AX"). NULL = the lamp''s plain figure. One lamp can hold the halogen and the LED figure at once.';
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.vehicle_bulb'::regclass
      AND conname = 'vehicle_bulb_version_position_key'
  ) THEN
    ALTER TABLE public.vehicle_bulb DROP CONSTRAINT vehicle_bulb_version_position_key;
  END IF;
END;
$$;
CREATE UNIQUE INDEX IF NOT EXISTS vehicle_bulb_version_position_key
  ON public.vehicle_bulb (vehicle_catalog_id, "position", COALESCE(label, ''));

-- ---------------------------------------------------------------------------
-- 2. The items that were missing: W-07's own keys and W-10's two washer tanks
-- ---------------------------------------------------------------------------
-- "Power steering" fluid is neither a washer fluid nor a transmission fluid, and its CAPACITY is a different figure
-- from the fluid it takes. The rear-motor transaxle is its own part (an e-axle), never the gearbox. The front and rear
-- washer tanks are two tanks, so they are two items.
INSERT INTO public.spec_key (key, label, value_type, unit) VALUES
  ('power_steering_capacity_l', 'Power steering fluid capacity', 'number', 'L'),
  ('rear_motor_transaxle_capacity_l', 'Rear motor transaxle fluid capacity', 'number', 'L'),
  ('rear_motor_transaxle_fluid', 'Rear motor transaxle fluid', 'text', NULL),
  ('washer_front_capacity_l', 'Front washer tank capacity', 'number', 'L'),
  ('washer_rear_capacity_l', 'Rear washer tank capacity', 'number', 'L')
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. W-07 / W-10: the item a figure belongs to, read from the book's own words
-- ---------------------------------------------------------------------------
-- The Step 4d body, with three additions, and nothing else changed. W-07: the power-steering fluid's capacity has its
-- own key, and the rear-motor transaxle does too. W-10: a "Front" / "Rear" washer capacity is the front or the rear tank
-- (a different item), and a front or rear brake figure is that end's own key.
CREATE OR REPLACE FUNCTION public.mm_spec_key_for(p_key text, p_applies_to text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
BEGIN
  -- Claude R4d-04: PL/pgSQL, not SQL, so Postgres 17 plans it once per session instead of on every call.
  RETURN (
    SELECT CASE
      -- BU-ENG-41: the fuel-cell stack's own circuit, printed as `燃料電池 FC スタック … FC クーラント 16.4`.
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
      -- C4c-4: the front differential is a different part from the rear one, and it has its own keys now.
      WHEN p_key IN ('differential_oil_capacity_l', 'differential_oil_grade')
           AND COALESCE(p_applies_to, '') ~* '^\s*(front|フロント)\M|\m(front|フロント)\M'
           AND COALESCE(p_applies_to, '') !~* '\m(rear|リア)\M'
        THEN CASE p_key WHEN 'differential_oil_capacity_l' THEN 'differential_front_oil_capacity_l'
                        ELSE 'differential_front_oil_grade' END
      -- W-07: the rear-motor transaxle is its own part (an e-axle), never the gearbox it shares a key with.
      WHEN p_key ~ 'fluid|oil|grade|capacity'
           AND COALESCE(p_applies_to, '') ~* 'rear[ -]?motor|rear transaxle|リヤモーター|リアモーター|リヤトランスアクスル|リアトランスアクスル'
        THEN CASE WHEN p_key LIKE '%capacity%' THEN 'rear_motor_transaxle_capacity_l'
                  ELSE 'rear_motor_transaxle_fluid' END
      -- C4c-4: the total (dry) fill is a different quantity from the drain figure the capacity key holds.
      WHEN p_key = 'transmission_fluid_capacity_l'
           AND COALESCE(p_applies_to, '') ~* 'total (capacity|fill)|dry (capacity|fill)|overhaul fill'
        THEN 'transmission_total_capacity_l'
      WHEN p_key = 'transfer_oil_capacity_l'
           AND COALESCE(p_applies_to, '') ~* 'total (capacity|fill)|dry (capacity|fill)|overhaul fill'
        THEN 'transfer_total_capacity_l'
      -- C4c-4: clutch fluid and power-steering fluid are neither brake fluid nor washer fluid (nor a transmission fluid,
      -- which is what a "Power steering" row under that key really is).
      WHEN p_key NOT IN ('clutch_fluid') AND COALESCE(p_applies_to, '') ~* '\mclutch\M|クラッチ'
        THEN 'clutch_fluid'
      -- W-07: the power-steering fluid and its capacity are two different figures, each with its own key.
      WHEN p_key ~ 'fluid|oil|grade|capacity|washer'
           AND COALESCE(p_applies_to, '') ~* 'power steering|パワーステアリング'
        THEN CASE WHEN p_key LIKE '%capacity%' THEN 'power_steering_capacity_l' ELSE 'power_steering_fluid' END
      -- W-10: the front and the rear washer tank are two tanks, so each is its own item, never a kind of car.
      WHEN p_key LIKE 'washer%capacity%'
           AND COALESCE(p_applies_to, '') ~* '^[[:space:]]*(front|フロント)([[:space:]]+(washer|tank|capacity|reservoir|fluid|reserve)){0,3}[[:space:]]*$'
        THEN 'washer_front_capacity_l'
      WHEN p_key LIKE 'washer%capacity%'
           AND COALESCE(p_applies_to, '') ~* '^[[:space:]]*(rear|リヤ|リア)([[:space:]]+(washer|tank|capacity|reservoir|fluid|reserve)){0,3}[[:space:]]*$'
        THEN 'washer_rear_capacity_l'
      -- W-10: a front or rear brake figure is that end's own key, exactly like the front differential.
      WHEN p_key IN ('brake_type', 'front_brake_type', 'rear_brake_type')
           AND COALESCE(p_applies_to, '') ~* '^[[:space:]]*(front|フロント)\M'
        THEN 'front_brake_type'
      WHEN p_key IN ('brake_type', 'front_brake_type', 'rear_brake_type')
           AND COALESCE(p_applies_to, '') ~* '^[[:space:]]*(rear|リヤ|リア)\M'
        THEN 'rear_brake_type'
      ELSE p_key
    END
  );
END;
$function$;

COMMENT ON FUNCTION public.mm_spec_key_for(text, text) IS
  'The item a printed figure belongs to. Step C (W-07 / W-10): the power-steering fluid and its capacity, the rear-motor transaxle, the front / rear washer tank and the front / rear brake figures each get their own key.';

-- ---------------------------------------------------------------------------
-- 4. W-10: "Front" / "Rear" belongs to the item, so it never narrows the cars
-- ---------------------------------------------------------------------------
-- The Step 5b helper, widened: the position word a figure's key already carries (the tyre's own front / rear / spare,
-- the front washer tank, the front differential, the rear differential's own key, the front or rear brakes) is taken out
-- of the remark before any other word is read. The word says WHICH PART the figure is for, never WHICH CAR.
CREATE OR REPLACE FUNCTION private.mm_without_tyre_position(p_kind text, p_key text, p_text text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
  v_key text := lower(btrim(COALESCE(p_key, '')));
  v_out text := COALESCE(p_text, '');
  v_derived text;
  v_pos text;
BEGIN
  -- The position the item itself carries (the key's own name says it), or the tyre's own position.
  IF p_kind = 'tyre' AND v_key IN ('front', 'rear', 'spare') THEN
    v_pos := v_key;
  ELSE
    v_derived := lower(COALESCE(public.mm_spec_key_for(v_key, p_text), ''));
    v_pos := CASE
      WHEN v_derived ~ '(^|_)front(_|$)' THEN 'front'
      WHEN v_derived ~ '(^|_)rear(_|$)' THEN 'rear'
      -- the rear differential is the plain differential key: the front one has its own key above.
      WHEN v_derived ~ '^differential_oil' THEN 'rear'
    END;
  END IF;
  IF v_pos IS NULL THEN
    RETURN p_text;
  END IF;
  v_out := regexp_replace(
    v_out,
    '(^|[\s,(/])' || CASE v_pos WHEN 'front' THEN 'front|フロント' WHEN 'rear' THEN 'rear|リヤ|リア' ELSE v_pos END
      || '($|[\s,)/])', ' ', 'gi');
  RETURN NULLIF(btrim(regexp_replace(v_out, '^[\s,;]+|[\s,;]+$|[\s]+', ' ', 'g')), '');
END;
$function$;

COMMENT ON FUNCTION private.mm_without_tyre_position(text, text, text) IS
  'Step 5b item 5 + Step C (W-10): the position word an item already carries (a tyre''s front / rear / spare, the front washer tank, the front or rear differential, the front or rear brakes) is taken out of the printed remark, so it can never narrow or label the cars.';

-- ---------------------------------------------------------------------------
-- 5. W-07: a footnote mark is not a remark about the car
-- ---------------------------------------------------------------------------
-- The Step 5b body, with one addition: a footnote mark (※1, ※2, *1) is removed before the words are read. The reader
-- prompt now replaces a mark with the footnote's own text ("※1: 4WD vehicles" -> "4WD vehicles"); a mark that is all a
-- page printed names nothing, so the figure is the car's plain one instead of waiting on "※1" as an option.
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
BEGIN
  v_out := NULLIF(btrim(regexp_replace(
             regexp_replace(COALESCE(p_applies_to, ''), '※[0-9０-９]*[:：]?|[*＊][0-9０-９]+[:：]?', ' ', 'g'),
             '\s+', ' ', 'g')), '');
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
  'Step 5b item 2 + Step C (W-07): the printed words a figure is read by — the row''s remark, a bulb''s own grade note and printed lamp name — with a footnote mark (※1) removed, because a mark says nothing about the car.';

-- ---------------------------------------------------------------------------
-- 6. W-04 / W-06: the book's own label for a figure, and W-05's grade set
-- ---------------------------------------------------------------------------
-- The words to show and to compare with: lower case, one space between words, no punctuation at either end.
CREATE OR REPLACE FUNCTION private.mm_label_text(p_label text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $fn$
  SELECT NULLIF(btrim(regexp_replace(
           regexp_replace(lower(COALESCE(p_label, '')), '\s+', ' ', 'g'),
           '^[\s,;.:/]+|[\s,;.:/]+$', '', 'g')), '');
$fn$;

COMMENT ON FUNCTION private.mm_label_text(text) IS
  'Step C (W-04): one label''s spelling — lower case, single spaces, nothing at either end — so two books'' spellings of the same words are one label.';

-- The words after the lamp's own name ("Headlamp — Halogen headlamp, low beam"): which bulb, which version, which trim
-- the row is for. They are the figure's LABEL, never its position (W-06).
CREATE OR REPLACE FUNCTION private.mm_lamp_fitting_words(p_printed text, p_applies_to text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $fn$
DECLARE
  v_whole text := btrim(concat_ws(' ', p_printed, p_applies_to));
BEGIN
  IF v_whole !~ '[—–‐‑−]|,' THEN
    RETURN NULL;
  END IF;
  RETURN NULLIF(btrim(regexp_replace(
           regexp_replace(v_whole, '^[^—–‐‑−,]*([—–‐‑−]|,)', ''),
           '^[\s—–‐‑−,]+', '', 'g')), '');
END;
$fn$;

COMMENT ON FUNCTION private.mm_lamp_fitting_words(text, text) IS
  'Step C (W-06): the words after a lamp''s own name ("Halogen headlamp", "GX, AX", "— 15X"). The figure''s label, never its position.';

-- The label of one figure: NULL for the item's plain figure (the one the car's own catalogue figure may hold), the
-- book's own words for an option figure. A bulb always carries the fitting words it prints.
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
  'Step C (W-04 / W-06): the book''s own label for one figure, or NULL for the item''s plain figure. Compared label to label: same label + a different figure is a real clash, different labels are two figures that both go live on the car.';

-- W-05: the viscosity grade inside a printed name ("0W-16", "SAE 5W-30", "JASO GLV-1 0W-8", "0W/20", "85W-140").
CREATE OR REPLACE FUNCTION private.mm_spec_grade_core(p_text text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $fn$
  SELECT m[1] || 'w-' || m[2]
  FROM (SELECT regexp_match(lower(COALESCE(p_text, '')), '([0-9]{1,2})\s*w\s*[-/ ]?\s*([0-9]{1,3})') AS m) s
  WHERE m[1] IS NOT NULL;
$fn$;

COMMENT ON FUNCTION private.mm_spec_grade_core(text) IS
  'Step C (W-05): the viscosity grade printed inside a name ("Toyota Genuine Motor Oil SP 0W-16" -> "0w-16"). NULL when the text prints no grade.';

-- W-05: every grade one figure prints — the recommended one first, then the ones the page allows beside it.
CREATE OR REPLACE FUNCTION private.mm_spec_grade_set(p_value jsonb)
 RETURNS text[]
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $fn$
DECLARE
  v_out text[] := ARRAY[]::text[];
  v_grade text;
  v_item text;
BEGIN
  IF p_value IS NULL THEN
    RETURN ARRAY[]::text[];
  END IF;
  v_grade := private.mm_spec_grade_core(COALESCE(p_value ->> 'value', ''));
  IF v_grade IS NOT NULL THEN
    v_out := v_out || v_grade;
  END IF;
  FOR v_item IN
    SELECT jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(p_value -> 'also') = 'array' THEN p_value -> 'also' ELSE '[]'::jsonb END)
  LOOP
    v_grade := private.mm_spec_grade_core(v_item);
    IF v_grade IS NOT NULL AND NOT (v_grade = ANY (v_out)) THEN
      v_out := v_out || v_grade;
    END IF;
  END LOOP;
  RETURN v_out;
END;
$fn$;

COMMENT ON FUNCTION private.mm_spec_grade_set(jsonb) IS
  'Step C (W-05): every viscosity grade one figure prints (the value''s own grade first, then its `also` list). Two grade sets that share a grade are one answer.';

REVOKE ALL ON FUNCTION private.mm_label_text(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_lamp_fitting_words(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_spec_label_for(text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_spec_grade_core(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_spec_grade_set(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_label_text(text) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_lamp_fitting_words(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_spec_label_for(text, text, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_spec_grade_core(text) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_spec_grade_set(jsonb) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. W-06 / W-11: the lamp position, read from the lamp's own words
-- ---------------------------------------------------------------------------
-- The Step 4b normalisation, unchanged (it is the same four steps as lampText in both bulb_position.ts twins).
CREATE OR REPLACE FUNCTION private.mm_lamp_text(p_printed text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $fn$
  SELECT ' ' || btrim(
         regexp_replace(
           regexp_replace(
             regexp_replace(
               regexp_replace(
                 translate(lower(COALESCE(p_printed, '')),
                           '—–‐‑−-_(),/+&.:;''"（）[]{}',
                           repeat(' ', 24)),
                 '\s+', ' ', 'g'),
               '\mbulb type\M( [a-z0-9/-]*\d[a-z0-9/-]*)?', ' ', 'g'),
             '\m(except|without|if equipped)\M.*$', ' ', 'g'),
           '\s+', ' ', 'g')
       ) || ' ';
$fn$;

COMMENT ON FUNCTION private.mm_lamp_text(text) IS
  'Step 4b / Step C: the printed lamp text as the mapping reads it (kept in step with lampText in both bulb_position.ts twins).';

-- The Step 4b list itself, plus W-11's names. `p` is already normalised by private.mm_lamp_text.
CREATE OR REPLACE FUNCTION private.mm_lamp_position_plain(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $fn$
  WITH q AS (SELECT COALESCE(p, '') AS p, btrim(COALESCE(p, '')) AS w)
  SELECT CASE
    WHEN (SELECT w FROM q) = '' THEN NULL
    -- a stop/tail lamp is its own position, never "stop"
    WHEN (SELECT p FROM q) LIKE '% stop %' AND (SELECT p FROM q) LIKE '% tail %' THEN 'stop_tail'
    -- a turn signal is named by the lamp the row starts with
    WHEN (SELECT p FROM q) LIKE '% turn signal %' THEN
      CASE
        WHEN (SELECT p FROM q) LIKE ' front%' THEN 'front_turn_signal'
        WHEN (SELECT p FROM q) LIKE ' side%' THEN 'side_turn_signal'
        WHEN (SELECT p FROM q) LIKE ' rear%' THEN 'rear_turn_signal'
      END
    -- W-11: the lamp names the live library waits on. Each is the book's own name for a lamp, in its own position.
    WHEN (SELECT p FROM q) LIKE '% emergency flashing %' OR (SELECT p FROM q) LIKE '% emergency flasher %' THEN
      CASE
        WHEN (SELECT p FROM q) LIKE ' front%' THEN 'front_emergency_flasher'
        WHEN (SELECT p FROM q) LIKE ' side%' THEN 'side_emergency_flasher'
        WHEN (SELECT p FROM q) LIKE ' rear%' THEN 'rear_emergency_flasher'
      END
    WHEN (SELECT p FROM q) LIKE '% tailgate guide lamp%' THEN 'tailgate_guide_lamp'
    WHEN (SELECT p FROM q) LIKE '% cargo space%' THEN 'luggage_room_lamp'
    -- the book's own group row for the lamp inside the car ("Interior", "Interior LED lamp"); "Interior — Deck side
    -- lamp" is the deck lamp and is read by the whole name, never by the group word
    WHEN (SELECT w FROM q) IN ('interior', 'interior led lamp') THEN 'interior_lamp'
    WHEN (SELECT w FROM q) IN ('exterior', 'exterior lamp', 'exterior led lamp') THEN 'exterior_lamp'
    WHEN (SELECT p FROM q) LIKE '% led illumination %' THEN 'led_illumination'
    WHEN (SELECT p FROM q) LIKE '% ornament illumination %' OR (SELECT p FROM q) LIKE '% ornament light %' THEN 'ornament_illumination'
    WHEN (SELECT w FROM q) = 'rear lamp' THEN 'rear_lamp'
    WHEN (SELECT p FROM q) LIKE '% rear seat armrest %'
      OR (SELECT p FROM q) LIKE '% rear seat center armrest %'
      OR (SELECT p FROM q) LIKE '% rear seat centre armrest %' THEN 'rear_seat_armrest_lamp'
    WHEN (SELECT w FROM q) IN ('second seat', 'second seat lamp') THEN 'second_seat_lamp'
    WHEN (SELECT w FROM q) IN ('third seat', 'third seat lamp') THEN 'third_seat_lamp'
    WHEN (SELECT p FROM q) LIKE '% heater control panel %' THEN 'heater_control_panel_lamp'
    WHEN (SELECT p FROM q) LIKE '% high mounted %' THEN 'high_mounted_stop'
    WHEN (SELECT p FROM q) LIKE '% back up %'
      OR (SELECT p FROM q) LIKE '% backup %'
      OR (SELECT p FROM q) LIKE '% reverse %' THEN 'back_up_lamp'
    WHEN (SELECT p FROM q) LIKE '% fog %' THEN
      CASE WHEN (SELECT p FROM q) LIKE '% rear %' THEN 'rear_fog' ELSE 'front_fog' END
    WHEN (SELECT p FROM q) LIKE '% licence plate %' OR (SELECT p FROM q) LIKE '% license plate %' THEN 'licence_plate'
    WHEN (SELECT p FROM q) LIKE '% stop %' THEN 'stop_lamp'
    WHEN (SELECT p FROM q) LIKE '% tail %' THEN 'tail_lamp'
    WHEN (SELECT p FROM q) LIKE '% marker %' THEN 'side_marker'
    WHEN (SELECT p FROM q) LIKE '% position %'
      OR (SELECT p FROM q) LIKE '% clearance %'
      OR (SELECT p FROM q) LIKE '% width %' THEN 'front_position'
    WHEN (SELECT p FROM q) LIKE '% headlamp %'
      OR (SELECT p FROM q) LIKE '% headlamps %'
      OR (SELECT p FROM q) LIKE '% headlight %'
      OR (SELECT p FROM q) LIKE '% headlights %' THEN
      CASE
        WHEN ((SELECT p FROM q) LIKE '% low %' OR (SELECT p FROM q) LIKE '% lo %')
         AND ((SELECT p FROM q) LIKE '% high %' OR (SELECT p FROM q) LIKE '% hi %') THEN 'headlamp_low_high'
        WHEN (SELECT p FROM q) LIKE '% low %' OR (SELECT p FROM q) LIKE '% lo %' THEN 'headlamp_low_beam'
        WHEN (SELECT p FROM q) LIKE '% high %' OR (SELECT p FROM q) LIKE '% hi %' THEN 'headlamp_high_beam'
        ELSE 'headlamp_low_high'
      END
    WHEN (SELECT p FROM q) LIKE '% rear wheel %' THEN 'rear_wheel_lamp'
    WHEN (SELECT p FROM q) LIKE '% deck side %' THEN 'deck_side_lamp'
    WHEN (SELECT p FROM q) LIKE '% luggage %'
      OR (SELECT p FROM q) LIKE '% trunk %'
      OR (SELECT p FROM q) LIKE '% back door %' THEN 'luggage_room_lamp'
    WHEN (SELECT p FROM q) LIKE '% vanity %' THEN 'vanity_mirror_lamp'
    WHEN (SELECT p FROM q) LIKE '% door mirror %' OR (SELECT p FROM q) LIKE '%ドアミラー%' THEN 'door_mirror_illumination'
    WHEN (SELECT p FROM q) LIKE '% inside handle %'
      OR (SELECT p FROM q) LIKE '% inside door handle %'
      OR (SELECT p FROM q) LIKE '% interior door handle %' THEN 'inside_handle_illumination'
    WHEN (SELECT p FROM q) LIKE '% door pocket %' THEN 'door_pocket_illumination'
    WHEN (SELECT p FROM q) LIKE '% scuff plate %' THEN 'scuff_plate_illumination'
    WHEN (SELECT p FROM q) LIKE '% footwell %'
      OR (SELECT p FROM q) LIKE '% foot well %'
      OR (SELECT p FROM q) LIKE '% foot light %' THEN 'footwell_illumination'
    WHEN (SELECT p FROM q) LIKE '% instrument panel %' THEN 'instrument_panel_illumination'
    WHEN (SELECT p FROM q) LIKE '% shift %' THEN 'shift_illumination'
    WHEN (SELECT p FROM q) LIKE '% ashtray %' THEN 'ashtray_illumination'
    WHEN (SELECT p FROM q) LIKE '% console %'
      OR (SELECT p FROM q) LIKE '% cup holder %'
      OR (SELECT p FROM q) LIKE '% multi tray %' THEN 'console_illumination'
    WHEN (SELECT p FROM q) LIKE '% glove box %' THEN 'glove_box_lamp'
    WHEN (SELECT p FROM q) LIKE '% step %' THEN 'step_lamp'
    WHEN (SELECT p FROM q) LIKE '% spot%' THEN 'spot_lamp'
    WHEN (SELECT p FROM q) LIKE '% read%' THEN 'reading_lamp'
    WHEN (SELECT p FROM q) LIKE '% door trim %' OR (SELECT p FROM q) LIKE '% courtesy %' THEN 'door_courtesy_lamp'
    -- a room/dome lamp keeps the room lamp position, even when the row names the lamp it is also called
    WHEN (SELECT p FROM q) LIKE ' room%'
      OR (SELECT p FROM q) LIKE ' dome%'
      OR (SELECT p FROM q) LIKE ' large dome%'
      OR (SELECT p FROM q) LIKE ' front room%'
      OR (SELECT p FROM q) LIKE ' rear room%' THEN 'room_lamp'
    WHEN (SELECT p FROM q) LIKE '% personal %' OR (SELECT p FROM q) LIKE '% map %' THEN
      CASE WHEN (SELECT p FROM q) LIKE '% rear %' THEN 'rear_personal_lamp' ELSE 'front_personal_lamp' END
    WHEN (SELECT p FROM q) LIKE '% rear interior %' THEN 'rear_interior_lamp'
    WHEN (SELECT p FROM q) LIKE '% room %'
      OR (SELECT p FROM q) LIKE '% dome %'
      OR (SELECT p FROM q) LIKE '% interior lamp %'
      OR (SELECT p FROM q) LIKE '% interior light %' THEN 'room_lamp'
  END
$fn$;

COMMENT ON FUNCTION private.mm_lamp_position_plain(text) IS
  'Step 4b + Step C (W-11): the fixed lamp list''s mapping from one normalised printed name onto its position code. Kept in step with bulbPositionPlain in both bulb_position.ts twins.';

-- The lamps whose beam variants belong to one lamp: a fitting word may name the beam of the lamp it follows, never
-- another lamp.
CREATE OR REPLACE FUNCTION private.mm_bulb_family(p_code text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $fn$
  SELECT CASE p_code
    WHEN 'headlamp_low_beam' THEN 'headlamp'
    WHEN 'headlamp_high_beam' THEN 'headlamp'
    WHEN 'headlamp_low_high' THEN 'headlamp'
    WHEN 'front_fog' THEN 'fog'
    WHEN 'rear_fog' THEN 'fog'
    WHEN 'front_turn_signal' THEN 'turn_signal'
    WHEN 'side_turn_signal' THEN 'turn_signal'
    WHEN 'rear_turn_signal' THEN 'turn_signal'
    WHEN 'stop_lamp' THEN 'stop_tail'
    WHEN 'tail_lamp' THEN 'stop_tail'
    WHEN 'stop_tail' THEN 'stop_tail'
    ELSE p_code
  END;
$fn$;

COMMENT ON FUNCTION private.mm_bulb_family(text) IS
  'Step C (W-06): the one lamp whose variants these positions are (the headlamp''s beams, the fogs, the turn signals, stop/tail). A fitting word may pick the variant of the lamp it follows, never another lamp.';

-- The position code a printed lamp name maps onto, or NULL when Roam does not know the lamp (W-06).
--
-- The lamp's OWN words come first ("Headlamp — Halogen headlamp, low beam" is a headlamp); the words after them say
-- which bulb or which version of it, and may only pick the beam of the same lamp. Before, the whole name was read in
-- one pass, so "Front fog lamp — with door mirror turn signal" was filed as a turn signal, and "Interior — Deck side
-- lamp" as an interior lamp.
CREATE OR REPLACE FUNCTION private.mm_bulb_position_for(p_key text, p_applies_to text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $fn$
DECLARE
  v_printed text := btrim(concat_ws(' ', p_key, p_applies_to));
  v_head text;
  v_name text;
  v_all text;
BEGIN
  IF v_printed = '' THEN
    RETURN NULL;
  END IF;
  -- A row already filed under the code reads back as itself (the printed "Interior lamp" is the room lamp).
  IF lower(v_printed) = 'interior_lamp' THEN
    RETURN 'interior_lamp';
  END IF;
  v_head := btrim(regexp_replace(v_printed, '([[:space:]]*[—–‐‑−-][[:space:]]*|,[[:space:]]*).*$', ''));
  v_name := private.mm_lamp_position_plain(private.mm_lamp_text(v_head));
  v_all := private.mm_lamp_position_plain(private.mm_lamp_text(v_printed));
  -- The book's own group row ("Interior", "Exterior") is the weakest name there is: when the rest of the row names a
  -- real lamp ("Interior — Deck side lamp right side"), that lamp is the position.
  IF v_name IS NOT NULL AND v_name NOT IN ('interior_lamp', 'exterior_lamp', 'room_lamp') THEN
    IF v_all IS NOT NULL AND private.mm_bulb_family(v_all) = private.mm_bulb_family(v_name) THEN
      RETURN v_all;
    END IF;
    RETURN v_name;
  END IF;
  RETURN COALESCE(v_all, v_name);
END;
$fn$;

COMMENT ON FUNCTION private.mm_bulb_position_for(text, text) IS
  'Step 4b + Step C (W-06 / W-11): the fixed lamp position a printed lamp name maps onto. The lamp''s own words decide the position; the words after them (halogen / LED, a trim) are the figure''s label and may only pick the beam of the same lamp. Kept in step with bulbPosition in both bulb_position.ts twins.';

REVOKE ALL ON FUNCTION private.mm_lamp_text(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_lamp_position_plain(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_bulb_family(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_lamp_text(text) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_lamp_position_plain(text) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_bulb_family(text) TO service_role;

-- ---------------------------------------------------------------------------
-- ---------------------------------------------------------------------------
-- 8. The resolved-key index is rebuilt: it stores these mappings' answers
-- ---------------------------------------------------------------------------
-- (20261203191600_mm_spec_key_index.sql: any change to private.mm_bulb_position_for or public.mm_spec_key_for must be
-- followed by this rebuild, or another book's values for a lamp or an item are looked for in the wrong place.)
REINDEX INDEX public.mm_spec_row_resolved_key;
-- 9. W-04 / W-05 / W-06: the decide rule compares figures by their label and oil grades by their grade
-- ---------------------------------------------------------------------------
-- The Step B body, with three additions and nothing else changed:
--   * every value carries the book's own label (private.mm_spec_label_for) and its grade set (private.mm_spec_grade_set);
--   * a claim only meets a value with the SAME label, in one book and across books (W-04 / W-06);
--   * two grade sets that share a grade are one answer (W-05); only sets that share none are two figures.
-- The catalogue test also reads a tyre and a bulb under the label it holds (a labelled figure already on the car).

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
           -- Step C (W-04 / W-06): the book's own words for this figure when it is ONE OPTION of the item ("with rear
           -- wiper", "LED headlamp", "GX, AX", "light load"), else NULL. Two figures of one item are told apart by it.
           private.mm_spec_label_for(s.kind, s.key, s.applies_to, s.value) AS label,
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
         -- Step 5c item 3: the cars a newer edition decides for - evidence on the row, never written to a car.
         CASE WHEN cardinality(d.covered_cars) > 0 THEN d.covered_cars ELSE NULL END AS newer_edition_car_ids
  FROM decided d
  ORDER BY d.id;
$function$;


COMMENT ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) IS
  'The decide rule (Step 3, 4a-5c, Step B, Step C): one answer per waiting value. Step B (W-15): a claim counts only for a car its own book covers. Step C (W-04 / W-05 / W-06): two figures of one item are told apart by the book''s own label (same label + different figure is a real clash, different labels are no clash), and oil grades are compared by the grades they print (a shared grade is one answer).';

-- ---------------------------------------------------------------------------
-- 10. W-04 / W-06: the one writer keeps the book's own label
-- ---------------------------------------------------------------------------
-- The Step 5c body, with four additions and nothing else changed:
--   * v_label is the book's own words for this figure (NULL for the item's plain figure);
--   * a book's two figures under DIFFERENT labels are no longer refused as "this book already gives this car ...";
--   * the option row, the tyre row and the bulb row each carry the label, and their conflict targets are the labelled
--     identity, so both figures live side by side on the car;
--   * the history row carries the label, so Undo puts back exactly the row an approval wrote.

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
  v_covered uuid[] := ARRAY[]::uuid[];
  v_other_id uuid;
  v_other_value text;
  v_also text;
  v_spec_old text;
  v_pos text;
  v_printed_lamp text;
  v_cond_note text;
  v_cond_code text;
  -- Step C (W-04 / W-06): the book's own label for this figure, when it is one option of the item.
  v_label text;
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
  -- Step C (W-04 / W-06): the book's own words that make this figure the option it is ("with rear wiper", "LED
  -- headlamp", "GX, AX", "light load"). NULL for a plain figure, so a plain figure is the car's own one.
  v_label := private.mm_spec_label_for(r.kind, r.key, r.applies_to, r.value);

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

    -- Step 5c item 3: a car the decide proved a newer edition decides for is never written here, even while that newer
    -- figure is not approved yet. Those cars are already on the row as evidence (newer_edition_car_ids), so this is a
    -- cheap refusal, and it means one writer can never write them, whoever asked.
    IF COALESCE(r.newer_edition_car_ids, ARRAY[]::uuid[]) @> ARRAY[v_id] THEN
      v_covered := v_covered || v_id;
      written_version_id := v_id;
      target_table := NULL;
      old_value := NULL;
      new_value := NULL;
      changed := false;
      refused_reason := 'a newer edition of the same market decides for that car, so this figure is not written there';
      RETURN NEXT;
      CONTINUE;
    END IF;

    v_newer := public.mm_newer_edition_value(r.id, v_id);
    IF v_newer IS NOT NULL THEN
      -- Step 5c item 3: this car belongs to the newer edition. It is evidence on the row, never written.
      v_covered := v_covered || v_id;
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
        -- Step C (W-04): two figures of one item under DIFFERENT printed labels are two figures, not two values for
        -- one car; only the same label with a different figure is a clash this rule refuses.
        AND private.mm_spec_label_for(a.kind, a.key, a.applies_to, a.value) IS NOT DISTINCT FROM v_label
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
      -- 338 fuel-tank cars carried an approved maker figure with no "from the maker's book" stamp - and the car page's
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
        ON CONFLICT (vehicle_catalog_id, position, size, (COALESCE(label, ''))) WHERE condition_code IS NULL DO UPDATE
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
          condition_code, label, source_note, evidence_url, manual_id, evidence_page
        ) VALUES (
          v_id,
          r.key,
          v_text,
          NULLIF(btrim(COALESCE(r.value ->> 'load_speed_index', '')), ''),
          NULLIF(btrim(COALESCE(r.value ->> 'wheel_size', '')), ''),
          NULLIF(btrim(COALESCE(r.value ->> 'pressure_kpa', '')), '')::integer,
          COALESCE((r.value ->> 'is_optional')::boolean, false),
          v_this_cond,
          v_label,
          v_note,
          'r2:private/' || m.file_key,
          m.id,
          r.evidence_page
        )
        ON CONFLICT (vehicle_catalog_id, position, size, condition_code, (COALESCE(label, ''))) WHERE condition_code IS NOT NULL DO UPDATE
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
        -- Step C (W-04): the label the tyre row was written under, so Undo takes exactly that row back.
        'label', v_label,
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
      WHERE b.vehicle_catalog_id = v_id AND b.position = v_pos
        -- Step C (W-06): one lamp can hold the halogen figure AND the LED figure at once, each under its own label.
        AND b.label IS NOT DISTINCT FROM v_label;

      INSERT INTO public.vehicle_bulb (
        vehicle_catalog_id, position, bulb_ref, wattage_w, is_led, grade_note, label, source_note,
        evidence_url, manual_id, evidence_page
      ) VALUES (
        v_id,
        v_pos,
        v_text,
        NULLIF(v_watts, ''),
        COALESCE((r.value ->> 'is_led')::boolean, false),
        NULLIF(btrim(COALESCE(r.value ->> 'grade_note', '')), ''),
        v_label,
        v_note,
        'r2:private/' || m.file_key,
        m.id,
        r.evidence_page
      )
      ON CONFLICT (vehicle_catalog_id, position, (COALESCE(label, ''))) DO UPDATE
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
        -- Step C (W-06): the label (halogen / LED / a trim) the row was written under, so Undo finds that row.
        'label', v_label,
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
      WHERE s.spec_key = v_key AND s.vehicle_catalog_id = v_id AND s.condition_code = v_this_cond
        -- Step C (W-04): the same item under a different label is a different figure, so only this label's row is read.
        AND s.label IS NOT DISTINCT FROM v_label;

      INSERT INTO public.catalog_spec_value_option (
        spec_key, vehicle_catalog_id, condition_code, label, value, evidence_url, verified_by, verified_at,
        trust, trust_route, source_note
      ) VALUES (
        v_key, v_id, v_this_cond, v_label, v_text, 'r2:private/' || m.file_key, p_actor, now(),
        'confirmed', 'maker_document',
        v_note || COALESCE(' ' || NULLIF(btrim(COALESCE(r.value ->> 'note', '')), ''), '') || COALESCE(' ' || v_also, '')
      )
      ON CONFLICT (spec_key, vehicle_catalog_id, condition_code, (COALESCE(label, ''))) DO UPDATE
      SET value = EXCLUDED.value,
          evidence_url = EXCLUDED.evidence_url,
          verified_by = EXCLUDED.verified_by,
          verified_at = EXCLUDED.verified_at,
          trust = EXCLUDED.trust,
          trust_route = EXCLUDED.trust_route,
          source_note = EXCLUDED.source_note;

      v_after := jsonb_build_object(
        'spec_key', v_key, 'condition', v_this_cond, 'label', v_label, 'value', v_text,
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
        -- Step 5c item 2: a live value is never set aside. The mark is cleared, and the car page / count stop saying
        -- "an older edition" about a value that is on the car.
        set_aside_kind = NULL,
        -- Step 5c item 3: the cars the newer edition decides for stay on the row as evidence (they are not in
        -- version_ids any more, so nothing ever writes them). NULL when this value has no such car.
        newer_edition_car_ids = (
          SELECT NULLIF(array_agg(DISTINCT c ORDER BY c), ARRAY[]::uuid[])
          FROM unnest(COALESCE(r.newer_edition_car_ids, ARRAY[]::uuid[]) || v_covered) AS c
          WHERE NOT (c = ANY (v_written))
        ),
        updated_at = now()
    WHERE id = p_spec_id;

    -- Step 5c item 4: the other books of the same market that hold a value for a car this approve just wrote are
    -- decided again, so a set-aside value comes back by itself if this figure is rejected or undone.
    PERFORM public.mm_decide_books_todo_add(
      m.id, r.kind, r.key, r.applies_to, v_written,
      format('approved in %s', COALESCE(NULLIF(btrim(m.title), ''), 'another book')));
  END IF;
END;
$function$;


COMMENT ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid, text, uuid) IS
  'The ONE writer of a maker value: writes only the cars the newer edition does not decide for, keeps those cars in newer_edition_car_ids, clears the set-aside mark, and marks the other books of the same market "to decide" (Step 5c). Step C (W-04 / W-06): every written figure keeps the book''s own label, so one item can hold several figures; the car''s plain figure is written only from a figure with no label.';

REVOKE ALL ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid, text, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 11. W-04 / W-06: Undo takes back exactly the labelled row an approval wrote
-- ---------------------------------------------------------------------------
-- The Step 5c body, with one addition and nothing else changed: the option, tyre and bulb rows are found by their
-- condition AND the label the history row recorded, so one item's two labelled figures are undone one at a time. A
-- history row written before Step C has no label, which reads as NULL — the plain figure — exactly as before.

CREATE OR REPLACE FUNCTION public.mm_decide_undo(p_run_id uuid, p_actor uuid DEFAULT NULL::uuid)
 RETURNS TABLE(rows_returned integer, values_restored integer, values_kept integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r record;
  h record;
  v_rows integer := 0;
  v_vals integer := 0;
  v_kept integer := 0;
  v_now text;
  v_n integer;
  v_before text;
  v_after_value text;
  v_car uuid;
  v_pos text;
  v_size text;
  v_pressure integer;
  v_ref text;
  v_watts text;
  v_parts text[];
  v_cond text;
BEGIN
  PERFORM 1 FROM public.mm_decide_run d
  WHERE d.id = p_run_id AND d.mode = 'apply' AND d.undone_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'that run was not found or has already been undone';
  END IF;

  FOR r IN
    SELECT s.id, s.manual_id, s.kind, s.key, s.applies_to, s.version_ids, s.newer_edition_car_ids
    FROM public.maintenance_manual_spec_row s
    WHERE s.approval_run_id = p_run_id
      AND s.approved_by_rule
      AND s.status = 'active'
    ORDER BY s.id
  LOOP
    FOR h IN
      SELECT a.table_name, a.before, a.after
      FROM public.dominion_audit_log a
      WHERE a.action = 'spec_approve'
        AND a.after ->> 'spec_row_id' = r.id::text
        AND a.after ->> 'manual_id' = r.manual_id::text
      ORDER BY a.id DESC
    LOOP
      v_before := h.before ->> 'value';
      v_car := NULLIF(h.after ->> 'vehicle_catalog_id', '')::uuid;
      v_pos := h.after ->> 'position';
      v_cond := NULLIF(h.after ->> 'condition', '');

      IF h.table_name = 'vehicle_catalog' THEN
        -- A catalogue column (oil / coolant / fuel tank). NULL means the car had nothing there.
        IF (h.before ->> 'column') IS NOT NULL AND v_car IS NOT NULL THEN
          EXECUTE format('SELECT %I::text FROM public.vehicle_catalog WHERE id = $1', h.before ->> 'column')
            INTO v_now USING v_car;
        END IF;
        IF (h.before ->> 'column') IS NOT NULL AND v_car IS NOT NULL
           AND v_now::numeric IS DISTINCT FROM NULLIF(h.after ->> 'value', '')::numeric THEN
          v_kept := v_kept + 1;
        ELSIF (h.before ->> 'column') IS NOT NULL AND v_car IS NOT NULL THEN
          IF v_before IS NULL THEN
            EXECUTE format('UPDATE public.vehicle_catalog SET %I = NULL WHERE id = $1', h.before ->> 'column')
              USING v_car;
          ELSE
            EXECUTE format('UPDATE public.vehicle_catalog SET %I = $1::numeric WHERE id = $2', h.before ->> 'column')
              USING v_before, v_car;
          END IF;
          v_vals := v_vals + 1;
        END IF;
        -- The named spec the same write also corrected (an older import), restored to what it held before.
        IF (h.before ->> 'spec_value') IS NOT NULL AND v_car IS NOT NULL THEN
          UPDATE public.catalog_spec_value s
          SET value = h.before ->> 'spec_value'
          WHERE s.scope = 'variant'
            AND s.spec_key = h.before ->> 'column'
            AND s.vehicle_catalog_id = v_car
            AND s.value = h.after ->> 'value';
          GET DIAGNOSTICS v_n = ROW_COUNT;
          IF v_n > 0 THEN v_vals := v_vals + 1; ELSE v_kept := v_kept + 1; END IF;
        -- Claude review R5c-01: since Step 5a (R5-03) the approve also CREATES the maker stamp when the car had none
        -- (before.spec_value is NULL). Taking the value back removes that stamp too - only when the column really went
        -- back (a figure written since stays, with its stamp).
        ELSIF (h.before ->> 'column') IS NOT NULL AND v_car IS NOT NULL THEN
          EXECUTE format('SELECT %I::text FROM public.vehicle_catalog WHERE id = $1', h.before ->> 'column')
            INTO v_now USING v_car;
          IF v_now::numeric IS DISTINCT FROM NULLIF(h.after ->> 'value', '')::numeric THEN
            DELETE FROM public.catalog_spec_value s
            WHERE s.scope = 'variant'
              AND s.spec_key = h.before ->> 'column'
              AND s.vehicle_catalog_id = v_car
              AND s.trust_route = 'maker_document'
              AND s.value = h.after ->> 'value';
          END IF;
        END IF;

      ELSIF h.table_name = 'catalog_spec_value' THEN
        IF v_car IS NOT NULL AND (h.before ->> 'spec_key') IS NOT NULL THEN
          IF v_before IS NULL THEN
            -- The approval created the row: taking the value back means removing it.
            DELETE FROM public.catalog_spec_value s
            WHERE s.scope = 'variant'
              AND s.spec_key = h.before ->> 'spec_key'
              AND s.vehicle_catalog_id = v_car
              AND s.value = h.after ->> 'value';
          ELSE
            UPDATE public.catalog_spec_value s
            SET value = v_before
            WHERE s.scope = 'variant'
              AND s.spec_key = h.before ->> 'spec_key'
              AND s.vehicle_catalog_id = v_car
              AND s.value = h.after ->> 'value';
          END IF;
          GET DIAGNOSTICS v_n = ROW_COUNT;
          IF v_n > 0 THEN v_vals := v_vals + 1; ELSE v_kept := v_kept + 1; END IF;
        END IF;

      ELSIF h.table_name = 'catalog_spec_value_option' THEN
        -- C4c-2: the option figure goes back exactly like a base one, under its own condition and (Step C) its own
        -- printed label, so one item's two labelled figures are undone one at a time.
        IF v_car IS NOT NULL AND (h.before ->> 'spec_key') IS NOT NULL AND (h.before ->> 'condition') IS NOT NULL THEN
          IF v_before IS NULL THEN
            DELETE FROM public.catalog_spec_value_option s
            WHERE s.spec_key = h.before ->> 'spec_key'
              AND s.vehicle_catalog_id = v_car
              AND s.condition_code = h.before ->> 'condition'
              AND s.label IS NOT DISTINCT FROM NULLIF(h.after ->> 'label', '')
              AND s.value = h.after ->> 'value';
          ELSE
            UPDATE public.catalog_spec_value_option s
            SET value = v_before
            WHERE s.spec_key = h.before ->> 'spec_key'
              AND s.vehicle_catalog_id = v_car
              AND s.condition_code = h.before ->> 'condition'
              AND s.label IS NOT DISTINCT FROM NULLIF(h.after ->> 'label', '')
              AND s.value = h.after ->> 'value';
          END IF;
          GET DIAGNOSTICS v_n = ROW_COUNT;
          IF v_n > 0 THEN v_vals := v_vals + 1; ELSE v_kept := v_kept + 1; END IF;
        END IF;

      ELSIF h.table_name = 'vehicle_tyre' THEN
        v_size := h.after ->> 'size';
        IF v_car IS NOT NULL AND v_pos IS NOT NULL AND v_size IS NOT NULL THEN
          -- The row this approval wrote (that exact size, and its condition, at that position) comes out; then the
          -- old size and pressure the history recorded go back.
          DELETE FROM public.vehicle_tyre t
          WHERE t.vehicle_catalog_id = v_car AND t.position = v_pos AND t.size = v_size
            AND t.condition_code IS NOT DISTINCT FROM v_cond
            -- Step C (W-04): the labelled row this approval wrote, never the item's other labelled figure.
            AND t.label IS NOT DISTINCT FROM NULLIF(h.after ->> 'label', '')
            AND t.manual_id IS NOT DISTINCT FROM NULLIF(h.after ->> 'manual_id', '')::uuid
            AND t.evidence_page IS NOT DISTINCT FROM NULLIF(h.after ->> 'pdf_page', '')::integer;
          GET DIAGNOSTICS v_n = ROW_COUNT;

          IF v_n = 0 THEN
            v_kept := v_kept + 1;
          ELSIF v_before IS NOT NULL THEN
            v_parts := regexp_match(v_before, '^(.*?)\s+(\d+)\s+kPa$');
            IF v_parts IS NULL THEN
              v_size := btrim(v_before);
              v_pressure := NULL;
            ELSE
              v_size := btrim(v_parts[1]);
              v_pressure := v_parts[2]::integer;
            END IF;
            IF v_size <> '' THEN
              IF v_cond IS NULL THEN
                INSERT INTO public.vehicle_tyre (vehicle_catalog_id, position, size, pressure_kpa)
                VALUES (v_car, v_pos, v_size, v_pressure)
                ON CONFLICT (vehicle_catalog_id, position, size, (COALESCE(label, ''))) WHERE condition_code IS NULL DO UPDATE
                SET pressure_kpa = EXCLUDED.pressure_kpa;
              ELSE
                INSERT INTO public.vehicle_tyre (vehicle_catalog_id, position, size, pressure_kpa, condition_code, label)
                VALUES (v_car, v_pos, v_size, v_pressure, v_cond, NULLIF(h.after ->> 'label', ''))
                ON CONFLICT (vehicle_catalog_id, position, size, condition_code, (COALESCE(label, ''))) WHERE condition_code IS NOT NULL DO UPDATE
                SET pressure_kpa = EXCLUDED.pressure_kpa;
              END IF;
            END IF;
          END IF;
          IF v_n > 0 THEN v_vals := v_vals + 1; END IF;
        END IF;

      ELSIF h.table_name = 'vehicle_bulb' THEN
        IF v_car IS NOT NULL AND v_pos IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.vehicle_bulb b
          WHERE b.vehicle_catalog_id = v_car AND b.position = v_pos
            -- Step C (W-06): the row this approval wrote is the one under the same label, never the other one.
            AND b.label IS NOT DISTINCT FROM NULLIF(h.after ->> 'label', '')
            AND b.manual_id IS NOT DISTINCT FROM NULLIF(h.after ->> 'manual_id', '')::uuid
            AND COALESCE(b.bulb_ref, '') = COALESCE(h.after ->> 'bulb_ref', '')
        ) THEN
          v_kept := v_kept + 1;
        ELSIF v_car IS NOT NULL AND v_pos IS NOT NULL THEN
          IF v_before IS NULL THEN
            DELETE FROM public.vehicle_bulb b
            WHERE b.vehicle_catalog_id = v_car AND b.position = v_pos
              AND b.label IS NOT DISTINCT FROM NULLIF(h.after ->> 'label', '');
          ELSE
            v_ref := v_before;
            v_watts := NULL;
            IF v_before ~ '\s+\d+(\.\d+)?\s+W$' THEN
              v_watts := (regexp_match(v_before, '(\d+(?:\.\d+)?)\s+W$'))[1];
              v_ref := btrim(regexp_replace(v_before, '\s*\d+(?:\.\d+)?\s+W$', ''));
            END IF;
            UPDATE public.vehicle_bulb b
            SET bulb_ref = COALESCE(v_ref, ''),
                wattage_w = v_watts
            WHERE b.vehicle_catalog_id = v_car AND b.position = v_pos
              AND b.label IS NOT DISTINCT FROM NULLIF(h.after ->> 'label', '');
          END IF;
          v_vals := v_vals + 1;
        END IF;
      END IF;
    END LOOP;

    UPDATE public.maintenance_manual_spec_row s
    SET status = 'draft',
        confidence = 'likely',
        verified_by = NULL,
        verified_at = NULL,
        approved_by_rule = false,
        approval_reason = NULL,
        approval_run_id = NULL,
        -- Step 5c item 3: the cars the newer edition decided for are back on the value, so it waits for all its cars
        -- again and the decide works the facts out afresh.
        version_ids = (
          SELECT COALESCE(array_agg(DISTINCT c ORDER BY c), ARRAY[]::uuid[])
          FROM unnest(COALESCE(s.version_ids, ARRAY[]::uuid[]) || COALESCE(s.newer_edition_car_ids, ARRAY[]::uuid[])) AS c
        ),
        -- Step 5c item 2: the value is a draft again, so no set-aside mark is carried over; the decide sets it if it
        -- is still true.
        set_aside_kind = NULL,
        newer_edition_car_ids = NULL,
        updated_at = now()
    WHERE s.id = r.id;

    -- Step 5c item 4: the other books of the same market holding a value for these cars are decided again.
    PERFORM public.mm_decide_books_todo_add(
      r.manual_id, r.kind, r.key, r.applies_to,
      COALESCE(r.version_ids, ARRAY[]::uuid[]) || COALESCE(r.newer_edition_car_ids, ARRAY[]::uuid[]),
      'an approval was undone in another book of the same market');
    -- Step 5c item 1: the book has a waiting value again.
    PERFORM private.mm_book_status_refresh(r.manual_id);

    v_rows := v_rows + 1;
  END LOOP;

  UPDATE public.mm_decide_run d
  SET undone_at = now(),
      finished_at = COALESCE(d.finished_at, now())
  WHERE d.id = p_run_id;

  rows_returned := v_rows;
  values_restored := v_vals;
  values_kept := v_kept;
  RETURN NEXT;
END;
$function$;


COMMENT ON FUNCTION public.mm_decide_undo(uuid, uuid) IS
  'Undo everything a decide run did: put every value of the run back to a draft and every catalogue row back. Step 5c also gives the newer-edition cars back to the value. Step C (W-04 / W-06): a labelled figure is taken back by its own label, so one item''s two figures are undone one at a time.';

REVOKE ALL ON FUNCTION public.mm_decide_undo(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_undo(uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 12. W-04: a labelled tyre never becomes the car's own tyre size
-- ---------------------------------------------------------------------------
-- The Step 4c body, with one addition: only the tyre with no label (and no condition) fills the car's size spec, so a
-- trim's or a load's figure, which is one labelled figure of the item, can never overwrite the car's own size.

CREATE OR REPLACE FUNCTION public.mm_manual_bulb_tyre_to_specs(p_vehicle_catalog_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public, pg_temp'
AS $function$
DECLARE
  v_front public.vehicle_tyre%ROWTYPE;
  v_rear public.vehicle_tyre%ROWTYPE;
  v_rows integer := 0;
  v_n integer;
BEGIN
  SELECT t.* INTO v_front
  FROM public.vehicle_tyre t
  WHERE t.vehicle_catalog_id = p_vehicle_catalog_id
    AND t.position = 'front'
    AND t.condition_code IS NULL
    -- Step C (W-04): only the tyre with no label is the car's own size; a trim's or a load's figure is that figure.
    AND t.label IS NULL
  ORDER BY t.is_optional, t.size
  LIMIT 1;
  SELECT t.* INTO v_rear
  FROM public.vehicle_tyre t
  WHERE t.vehicle_catalog_id = p_vehicle_catalog_id
    AND t.position = 'rear'
    AND t.condition_code IS NULL
    AND t.label IS NULL
  ORDER BY t.is_optional, t.size
  LIMIT 1;

  IF v_front.id IS NOT NULL THEN
    INSERT INTO public.catalog_spec_value (spec_key, scope, vehicle_catalog_id, value, evidence_url, trust, trust_route, source_note)
    VALUES ('front_tire_size', 'variant', p_vehicle_catalog_id, v_front.size, v_front.evidence_url, 'confirmed', 'maker_document',
            concat_ws(' ', 'From the tyre table.', v_front.source_note))
    ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant' DO UPDATE
    SET value = EXCLUDED.value, evidence_url = EXCLUDED.evidence_url, source_note = EXCLUDED.source_note
    WHERE public.catalog_spec_value.value IS DISTINCT FROM EXCLUDED.value;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_rows := v_rows + v_n;
  END IF;
  IF v_rear.id IS NOT NULL THEN
    INSERT INTO public.catalog_spec_value (spec_key, scope, vehicle_catalog_id, value, evidence_url, trust, trust_route, source_note)
    VALUES ('rear_tire_size', 'variant', p_vehicle_catalog_id, v_rear.size, v_rear.evidence_url, 'confirmed', 'maker_document',
            concat_ws(' ', 'From the tyre table.', v_rear.source_note))
    ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant' DO UPDATE
    SET value = EXCLUDED.value, evidence_url = EXCLUDED.evidence_url, source_note = EXCLUDED.source_note
    WHERE public.catalog_spec_value.value IS DISTINCT FROM EXCLUDED.value;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_rows := v_rows + v_n;
  END IF;
  RETURN v_rows;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 13. W-07 / W-10: the one-time PACED re-key pass (a few books a call, never one big statement)
-- ---------------------------------------------------------------------------
-- A figure the page filed under the wrong item keeps its printed words, but its item moves: "Power steering" under the
-- washer or transmission key becomes the power-steering fluid's own key (or its capacity), and the rear-motor transaxle's
-- figure leaves the gearbox's key. Only Step C's own items move, so this pass can run again and change nothing.
-- A row whose new key would collide with one the book already holds under that key is left as it is (never a lost row).
CREATE OR REPLACE FUNCTION public.mm_rekey_wrong_item_rows(p_manual_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $fn$
DECLARE
  v_n integer := 0;
BEGIN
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
  RETURN v_n;
END;
$fn$;

COMMENT ON FUNCTION public.mm_rekey_wrong_item_rows(uuid) IS
  'Step C (W-07 / W-10): one book''s figures filed under the wrong item are re-keyed to the item they belong to (the power-steering fluid and its capacity, the rear-motor transaxle, the front / rear washer tank, the front / rear brakes). A row that would collide with one the book already holds is left alone.';

REVOKE ALL ON FUNCTION public.mm_rekey_wrong_item_rows(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_rekey_wrong_item_rows(uuid) TO service_role;

-- The measured, paced batch over the library: a few books a call, the same shape as the decide walk.
CREATE OR REPLACE FUNCTION public.mm_rekey_wrong_item_rows_books(
  p_after uuid DEFAULT NULL::uuid,
  p_book_limit integer DEFAULT 3,
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS TABLE (books_done integer, books_left integer, next_after uuid, rows_rekeyed integer, done boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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
      AND s.kind IN ('fluid', 'fuel')
      AND s.manual_id > COALESCE(p_after, '00000000-0000-0000-0000-000000000000'::uuid)
      AND private.mm_spec_key_of(s.kind, s.key, s.applies_to) IN
          ('power_steering_capacity_l', 'power_steering_fluid',
           'rear_motor_transaxle_capacity_l', 'rear_motor_transaxle_fluid',
           'washer_front_capacity_l', 'washer_rear_capacity_l',
           'front_brake_type', 'rear_brake_type')
      AND private.mm_spec_key_of(s.kind, s.key, s.applies_to) IS DISTINCT FROM s.key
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
      AND s.kind IN ('fluid', 'fuel')
      AND s.manual_id > COALESCE(v_last, p_after, '00000000-0000-0000-0000-000000000000'::uuid)
      AND private.mm_spec_key_of(s.kind, s.key, s.applies_to) IN
          ('power_steering_capacity_l', 'power_steering_fluid',
           'rear_motor_transaxle_capacity_l', 'rear_motor_transaxle_fluid',
           'washer_front_capacity_l', 'washer_rear_capacity_l',
           'front_brake_type', 'rear_brake_type')
      AND private.mm_spec_key_of(s.kind, s.key, s.applies_to) IS DISTINCT FROM s.key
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
  'Step C (W-07 / W-10) over the whole library: a few books a call (three by default, the walk''s own pace), never one big statement. Returns the counts and where to carry on.';

REVOKE ALL ON FUNCTION public.mm_rekey_wrong_item_rows_books(uuid, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_rekey_wrong_item_rows_books(uuid, integer, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 14. The decide on one book: the Step B passes, then the re-key, then the words
-- ---------------------------------------------------------------------------
-- The Step B body, with one addition: the Step C re-key pass before the decide (best-effort, like the car passes), so a
-- figure the page filed under the wrong item is placed under its own item by the same walk, at the walk's own pace.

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
  'One book decided in one transaction: Step B fills the book''s blank car fields (W-03), adds the car versions it prints (W-02) and takes off a car it does not cover (W-15) first — each best-effort — then Step C re-keys the figures the page filed under the wrong item (W-07 / W-10), then the Step 5c decide, the one writer and the book''s mark.';

REVOKE ALL ON FUNCTION private.mm_decide_apply_book(uuid, uuid, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_decide_apply_book(uuid, uuid, integer, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 14b. The two wrong-car removers learn the label (review R-C1)
-- ---------------------------------------------------------------------------
-- They still wrote vehicle_tyre with the old ON CONFLICT targets, which no index matches once section 1 adds the
-- label, and they matched option / tyre / bulb rows without the label, so they could take off or overwrite the other
-- labelled figure. Same bodies as Step 7 / Step 8, with the label from the car's own approval line added to each match.
CREATE OR REPLACE FUNCTION private.mm_wrong_car_remove(
  p_spec_id uuid,
  p_car_id uuid,
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS TABLE (removed boolean, restored_table text, restored_value text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  r public.maintenance_manual_spec_row%ROWTYPE;
  h record;
  v_car_cond text;
  v_now text;
  v_n integer;
  v_before text;
  v_left uuid[];
  v_put_back boolean := false;
  v_restored text;
  v_parts text[];
  v_size text;
  v_pressure integer;
  v_ref text;
  v_watts text;
  v_pos text;
  v_cond text;
BEGIN
  SELECT * INTO r FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'spec row % not found', p_spec_id;
  END IF;
  IF r.status <> 'active' OR NOT (p_car_id = ANY (r.version_ids)) THEN
    RETURN QUERY SELECT false, NULL::text, NULL::text;
    RETURN;
  END IF;

  -- Read the link again with today's rule. Still the car's figure? Then nothing is taken off.
  v_car_cond := private.mm_spec_condition_of(r.kind, r.key, r.applies_to, p_car_id, r.value);
  IF v_car_cond IS DISTINCT FROM '~' THEN
    RETURN QUERY SELECT false, NULL::text, NULL::text;
    RETURN;
  END IF;

  SELECT a.table_name, a.before, a.after INTO h
  FROM public.dominion_audit_log a
  WHERE a.action = 'spec_approve'
    AND a.after ->> 'spec_row_id' = p_spec_id::text
    AND a.after ->> 'vehicle_catalog_id' = p_car_id::text
  ORDER BY a.id DESC
  LIMIT 1;
  IF h.table_name IS NULL THEN
    RAISE EXCEPTION 'no approval line for value % and car %, so the car''s old value is not known', p_spec_id, p_car_id
      USING HINT = 'The wrong-car pass never guesses: every car gets back its own history line''s before.';
  END IF;

  v_before := h.before ->> 'value';
  v_pos := h.after ->> 'position';
  v_cond := NULLIF(h.after ->> 'condition', '');

  -- --- a catalogue column (oil / coolant / fuel tank), with the stamp the same write made -------------------
  IF h.table_name = 'vehicle_catalog' THEN
    IF (h.before ->> 'column') IS NOT NULL THEN
      EXECUTE format('SELECT %I::text FROM public.vehicle_catalog WHERE id = $1', h.before ->> 'column')
        INTO v_now USING p_car_id;
    END IF;
    IF (h.before ->> 'column') IS NOT NULL
       AND v_now::numeric IS DISTINCT FROM NULLIF(h.after ->> 'value', '')::numeric THEN
      -- The car holds something else now: its figure is kept (the history line still says what came off).
      v_put_back := false;
    ELSIF (h.before ->> 'column') IS NOT NULL THEN
      IF v_before IS NULL THEN
        EXECUTE format('UPDATE public.vehicle_catalog SET %I = NULL WHERE id = $1', h.before ->> 'column')
          USING p_car_id;
      ELSE
        EXECUTE format('UPDATE public.vehicle_catalog SET %I = $1::numeric WHERE id = $2', h.before ->> 'column')
          USING v_before, p_car_id;
      END IF;
      v_put_back := true;
      v_restored := v_before;
    END IF;
    IF v_put_back AND (h.before ->> 'spec_value') IS NOT NULL THEN
      -- The named spec the same write corrected (an older import), put back to what it held.
      UPDATE public.catalog_spec_value s
      SET value = h.before ->> 'spec_value'
      WHERE s.scope = 'variant'
        AND s.spec_key = h.before ->> 'column'
        AND s.vehicle_catalog_id = p_car_id
        AND s.value = h.after ->> 'value';
    ELSIF v_put_back AND (h.before ->> 'column') IS NOT NULL THEN
      -- The approval created the car's "from the maker's book" stamp: it goes with the figure.
      DELETE FROM public.catalog_spec_value s
      WHERE s.scope = 'variant'
        AND s.spec_key = h.before ->> 'column'
        AND s.vehicle_catalog_id = p_car_id
        AND s.trust_route = 'maker_document'
        AND s.value = h.after ->> 'value';
    END IF;

  -- --- a named spec value ------------------------------------------------------------------------------------
  ELSIF h.table_name = 'catalog_spec_value' THEN
    IF (h.before ->> 'spec_key') IS NOT NULL THEN
      IF v_before IS NULL THEN
        DELETE FROM public.catalog_spec_value s
        WHERE s.scope = 'variant'
          AND s.spec_key = h.before ->> 'spec_key'
          AND s.vehicle_catalog_id = p_car_id
          AND s.value = h.after ->> 'value';
      ELSE
        UPDATE public.catalog_spec_value s
        SET value = v_before
        WHERE s.scope = 'variant'
          AND s.spec_key = h.before ->> 'spec_key'
          AND s.vehicle_catalog_id = p_car_id
          AND s.value = h.after ->> 'value';
      END IF;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n > 0 THEN
        v_put_back := true;
        v_restored := v_before;
      END IF;
    END IF;

  -- --- an option figure (its own condition) ------------------------------------------------------------------
  ELSIF h.table_name = 'catalog_spec_value_option' THEN
    IF (h.before ->> 'spec_key') IS NOT NULL AND (h.before ->> 'condition') IS NOT NULL THEN
      IF v_before IS NULL THEN
        DELETE FROM public.catalog_spec_value_option s
        WHERE s.spec_key = h.before ->> 'spec_key'
          AND s.vehicle_catalog_id = p_car_id
          AND s.condition_code = h.before ->> 'condition'
          AND s.label IS NOT DISTINCT FROM NULLIF(h.after ->> 'label', '')
          AND s.value = h.after ->> 'value';
      ELSE
        UPDATE public.catalog_spec_value_option s
        SET value = v_before
        WHERE s.spec_key = h.before ->> 'spec_key'
          AND s.vehicle_catalog_id = p_car_id
          AND s.condition_code = h.before ->> 'condition'
          AND s.label IS NOT DISTINCT FROM NULLIF(h.after ->> 'label', '')
          AND s.value = h.after ->> 'value';
      END IF;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n > 0 THEN
        v_put_back := true;
        v_restored := v_before;
      END IF;
    END IF;

  -- --- a tyre row --------------------------------------------------------------------------------------------
  ELSIF h.table_name = 'vehicle_tyre' THEN
    IF p_car_id IS NOT NULL AND v_pos IS NOT NULL AND (h.after ->> 'size') IS NOT NULL THEN
      DELETE FROM public.vehicle_tyre t
      WHERE t.vehicle_catalog_id = p_car_id AND t.position = v_pos AND t.size = h.after ->> 'size'
        AND t.condition_code IS NOT DISTINCT FROM v_cond
        AND t.label IS NOT DISTINCT FROM NULLIF(h.after ->> 'label', '')
        AND t.manual_id IS NOT DISTINCT FROM NULLIF(h.after ->> 'manual_id', '')::uuid
        AND t.evidence_page IS NOT DISTINCT FROM NULLIF(h.after ->> 'pdf_page', '')::integer;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n > 0 AND v_before IS NOT NULL THEN
        v_parts := regexp_match(v_before, '^(.*?)\s+(\d+)\s+kPa$');
        IF v_parts IS NULL THEN
          v_size := btrim(v_before);
          v_pressure := NULL;
        ELSE
          v_size := btrim(v_parts[1]);
          v_pressure := v_parts[2]::integer;
        END IF;
        IF v_size <> '' THEN
          IF v_cond IS NULL THEN
            INSERT INTO public.vehicle_tyre (vehicle_catalog_id, position, size, pressure_kpa, label)
            VALUES (p_car_id, v_pos, v_size, v_pressure, NULLIF(h.after ->> 'label', ''))
            ON CONFLICT (vehicle_catalog_id, position, size, (COALESCE(label, ''))) WHERE condition_code IS NULL DO UPDATE
            SET pressure_kpa = EXCLUDED.pressure_kpa;
          ELSE
            INSERT INTO public.vehicle_tyre (vehicle_catalog_id, position, size, pressure_kpa, condition_code, label)
            VALUES (p_car_id, v_pos, v_size, v_pressure, v_cond, NULLIF(h.after ->> 'label', ''))
            ON CONFLICT (vehicle_catalog_id, position, size, condition_code, (COALESCE(label, ''))) WHERE condition_code IS NOT NULL DO UPDATE
            SET pressure_kpa = EXCLUDED.pressure_kpa;
          END IF;
          v_restored := v_before;
        END IF;
        v_put_back := true;
      END IF;
    END IF;

  -- --- a bulb row --------------------------------------------------------------------------------------------
  ELSIF h.table_name = 'vehicle_bulb' THEN
    IF p_car_id IS NOT NULL AND v_pos IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.vehicle_bulb b
      WHERE b.vehicle_catalog_id = p_car_id AND b.position = v_pos
        AND b.label IS NOT DISTINCT FROM NULLIF(h.after ->> 'label', '')
        AND b.manual_id IS NOT DISTINCT FROM NULLIF(h.after ->> 'manual_id', '')::uuid
        AND COALESCE(b.bulb_ref, '') = COALESCE(h.after ->> 'bulb_ref', '')
    ) THEN
      IF v_before IS NULL THEN
        DELETE FROM public.vehicle_bulb b
        WHERE b.vehicle_catalog_id = p_car_id AND b.position = v_pos
          AND b.label IS NOT DISTINCT FROM NULLIF(h.after ->> 'label', '');
      ELSE
        v_ref := v_before;
        v_watts := NULL;
        IF v_before ~ '\s+\d+(\.\d+)?\s+W$' THEN
          v_watts := (regexp_match(v_before, '(\d+(?:\.\d+)?)\s+W$'))[1];
          v_ref := btrim(regexp_replace(v_before, '\s*\d+(?:\.\d+)?\s+W$', ''));
        END IF;
        UPDATE public.vehicle_bulb b
        SET bulb_ref = COALESCE(v_ref, ''),
            wattage_w = v_watts
        WHERE b.vehicle_catalog_id = p_car_id AND b.position = v_pos
          AND b.label IS NOT DISTINCT FROM NULLIF(h.after ->> 'label', '');
      END IF;
      v_put_back := true;
      v_restored := v_before;
    END IF;
  END IF;

  -- The car leaves the value's car list. A value with no car left is a draft again: the decide places it afresh, so a
  -- figure can never stay "approved" with no car holding it.
  v_left := array_remove(r.version_ids, p_car_id);
  UPDATE public.maintenance_manual_spec_row s
  SET version_ids = v_left,
      status = CASE WHEN cardinality(v_left) = 0 THEN 'draft' ELSE s.status END,
      confidence = CASE WHEN cardinality(v_left) = 0 THEN 'likely' ELSE s.confidence END,
      verified_by = CASE WHEN cardinality(v_left) = 0 THEN NULL ELSE s.verified_by END,
      verified_at = CASE WHEN cardinality(v_left) = 0 THEN NULL ELSE s.verified_at END,
      approved_by_rule = CASE WHEN cardinality(v_left) = 0 THEN false ELSE s.approved_by_rule END,
      approval_reason = CASE WHEN cardinality(v_left) = 0 THEN NULL ELSE s.approval_reason END,
      approval_run_id = CASE WHEN cardinality(v_left) = 0 THEN NULL ELSE s.approval_run_id END,
      set_aside_kind = CASE WHEN cardinality(v_left) = 0 THEN NULL ELSE s.set_aside_kind END,
      updated_at = now()
  WHERE s.id = p_spec_id;

  -- The history line: what came off this car, and what went back.
  INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  VALUES (p_actor, 'manual_wrong_car_removed', 'maintenance_manual_spec_row', p_spec_id::text,
          jsonb_build_object('car_id', p_car_id, 'table', h.table_name,
                             'value', h.after ->> 'value', 'restored', v_restored,
                             'printed', r.applies_to),
          jsonb_build_object('manual_id', r.manual_id, 'kind', r.kind, 'key', r.key,
                             'car_id', p_car_id, 'cars_left', to_jsonb(v_left),
                             'reason', 'the value''s own printed words exclude this car'));

  -- The word's own book is decided again (so another figure can reach a car the words allow), and every other book of
  -- the same market that holds this car and key.
  INSERT INTO public.mm_decide_book_todo (manual_id, wanted_at, reason)
  VALUES (r.manual_id, clock_timestamp(), 'a wrong car was taken off a value; decide the book again')
  ON CONFLICT (manual_id) DO UPDATE
  SET wanted_at = EXCLUDED.wanted_at, reason = EXCLUDED.reason;
  PERFORM public.mm_decide_books_todo_add(
    r.manual_id, r.kind, r.key, r.applies_to, ARRAY[p_car_id],
    'a value was taken off a car its own words exclude');

  RETURN QUERY SELECT true, h.table_name, v_restored;
END;
$fn$;


CREATE OR REPLACE FUNCTION private.mm_wrong_car_remove_book(p_spec_id uuid, p_car_id uuid, p_reason text, p_actor uuid DEFAULT NULL::uuid)
 RETURNS TABLE(removed boolean, restored_table text, restored_value text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r public.maintenance_manual_spec_row%ROWTYPE;
  h record;
  v_car_cond text;
  v_now text;
  v_n integer;
  v_before text;
  v_left uuid[];
  v_put_back boolean := false;
  v_restored text;
  v_parts text[];
  v_size text;
  v_pressure integer;
  v_ref text;
  v_watts text;
  v_pos text;
  v_cond text;
BEGIN
  SELECT * INTO r FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'spec row % not found', p_spec_id;
  END IF;
  IF r.status <> 'active' OR NOT (p_car_id = ANY (r.version_ids)) THEN
    RETURN QUERY SELECT false, NULL::text, NULL::text;
    RETURN;
  END IF;

  -- S8-03: no printed-words test here. The car is off the BOOK (its powertrain / families), not off one phrase:
  -- p_reason says why. Everything below is mm_wrong_car_remove unchanged.

  SELECT a.table_name, a.before, a.after INTO h
  FROM public.dominion_audit_log a
  WHERE a.action = 'spec_approve'
    AND a.after ->> 'spec_row_id' = p_spec_id::text
    AND a.after ->> 'vehicle_catalog_id' = p_car_id::text
  ORDER BY a.id DESC
  LIMIT 1;
  IF h.table_name IS NULL THEN
    RAISE EXCEPTION 'no approval line for value % and car %, so the car''s old value is not known', p_spec_id, p_car_id
      USING HINT = 'The wrong-car pass never guesses: every car gets back its own history line''s before.';
  END IF;

  v_before := h.before ->> 'value';
  v_pos := h.after ->> 'position';
  v_cond := NULLIF(h.after ->> 'condition', '');

  -- --- a catalogue column (oil / coolant / fuel tank), with the stamp the same write made -------------------
  IF h.table_name = 'vehicle_catalog' THEN
    IF (h.before ->> 'column') IS NOT NULL THEN
      EXECUTE format('SELECT %I::text FROM public.vehicle_catalog WHERE id = $1', h.before ->> 'column')
        INTO v_now USING p_car_id;
    END IF;
    IF (h.before ->> 'column') IS NOT NULL
       AND v_now::numeric IS DISTINCT FROM NULLIF(h.after ->> 'value', '')::numeric THEN
      -- The car holds something else now: its figure is kept (the history line still says what came off).
      v_put_back := false;
    ELSIF (h.before ->> 'column') IS NOT NULL THEN
      IF v_before IS NULL THEN
        EXECUTE format('UPDATE public.vehicle_catalog SET %I = NULL WHERE id = $1', h.before ->> 'column')
          USING p_car_id;
      ELSE
        EXECUTE format('UPDATE public.vehicle_catalog SET %I = $1::numeric WHERE id = $2', h.before ->> 'column')
          USING v_before, p_car_id;
      END IF;
      v_put_back := true;
      v_restored := v_before;
    END IF;
    IF v_put_back AND (h.before ->> 'spec_value') IS NOT NULL THEN
      -- The named spec the same write corrected (an older import), put back to what it held.
      UPDATE public.catalog_spec_value s
      SET value = h.before ->> 'spec_value'
      WHERE s.scope = 'variant'
        AND s.spec_key = h.before ->> 'column'
        AND s.vehicle_catalog_id = p_car_id
        AND s.value = h.after ->> 'value';
    ELSIF v_put_back AND (h.before ->> 'column') IS NOT NULL THEN
      -- The approval created the car's "from the maker's book" stamp: it goes with the figure.
      DELETE FROM public.catalog_spec_value s
      WHERE s.scope = 'variant'
        AND s.spec_key = h.before ->> 'column'
        AND s.vehicle_catalog_id = p_car_id
        AND s.trust_route = 'maker_document'
        AND s.value = h.after ->> 'value';
    END IF;

  -- --- a named spec value ------------------------------------------------------------------------------------
  ELSIF h.table_name = 'catalog_spec_value' THEN
    IF (h.before ->> 'spec_key') IS NOT NULL THEN
      IF v_before IS NULL THEN
        DELETE FROM public.catalog_spec_value s
        WHERE s.scope = 'variant'
          AND s.spec_key = h.before ->> 'spec_key'
          AND s.vehicle_catalog_id = p_car_id
          AND s.value = h.after ->> 'value';
      ELSE
        UPDATE public.catalog_spec_value s
        SET value = v_before
        WHERE s.scope = 'variant'
          AND s.spec_key = h.before ->> 'spec_key'
          AND s.vehicle_catalog_id = p_car_id
          AND s.value = h.after ->> 'value';
      END IF;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n > 0 THEN
        v_put_back := true;
        v_restored := v_before;
      END IF;
    END IF;

  -- --- an option figure (its own condition) ------------------------------------------------------------------
  ELSIF h.table_name = 'catalog_spec_value_option' THEN
    IF (h.before ->> 'spec_key') IS NOT NULL AND (h.before ->> 'condition') IS NOT NULL THEN
      IF v_before IS NULL THEN
        DELETE FROM public.catalog_spec_value_option s
        WHERE s.spec_key = h.before ->> 'spec_key'
          AND s.vehicle_catalog_id = p_car_id
          AND s.condition_code = h.before ->> 'condition'
          AND s.label IS NOT DISTINCT FROM NULLIF(h.after ->> 'label', '')
          AND s.value = h.after ->> 'value';
      ELSE
        UPDATE public.catalog_spec_value_option s
        SET value = v_before
        WHERE s.spec_key = h.before ->> 'spec_key'
          AND s.vehicle_catalog_id = p_car_id
          AND s.condition_code = h.before ->> 'condition'
          AND s.label IS NOT DISTINCT FROM NULLIF(h.after ->> 'label', '')
          AND s.value = h.after ->> 'value';
      END IF;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n > 0 THEN
        v_put_back := true;
        v_restored := v_before;
      END IF;
    END IF;

  -- --- a tyre row --------------------------------------------------------------------------------------------
  ELSIF h.table_name = 'vehicle_tyre' THEN
    IF p_car_id IS NOT NULL AND v_pos IS NOT NULL AND (h.after ->> 'size') IS NOT NULL THEN
      DELETE FROM public.vehicle_tyre t
      WHERE t.vehicle_catalog_id = p_car_id AND t.position = v_pos AND t.size = h.after ->> 'size'
        AND t.condition_code IS NOT DISTINCT FROM v_cond
        AND t.label IS NOT DISTINCT FROM NULLIF(h.after ->> 'label', '')
        AND t.manual_id IS NOT DISTINCT FROM NULLIF(h.after ->> 'manual_id', '')::uuid
        AND t.evidence_page IS NOT DISTINCT FROM NULLIF(h.after ->> 'pdf_page', '')::integer;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n > 0 AND v_before IS NOT NULL THEN
        v_parts := regexp_match(v_before, '^(.*?)\s+(\d+)\s+kPa$');
        IF v_parts IS NULL THEN
          v_size := btrim(v_before);
          v_pressure := NULL;
        ELSE
          v_size := btrim(v_parts[1]);
          v_pressure := v_parts[2]::integer;
        END IF;
        IF v_size <> '' THEN
          IF v_cond IS NULL THEN
            INSERT INTO public.vehicle_tyre (vehicle_catalog_id, position, size, pressure_kpa, label)
            VALUES (p_car_id, v_pos, v_size, v_pressure, NULLIF(h.after ->> 'label', ''))
            ON CONFLICT (vehicle_catalog_id, position, size, (COALESCE(label, ''))) WHERE condition_code IS NULL DO UPDATE
            SET pressure_kpa = EXCLUDED.pressure_kpa;
          ELSE
            INSERT INTO public.vehicle_tyre (vehicle_catalog_id, position, size, pressure_kpa, condition_code, label)
            VALUES (p_car_id, v_pos, v_size, v_pressure, v_cond, NULLIF(h.after ->> 'label', ''))
            ON CONFLICT (vehicle_catalog_id, position, size, condition_code, (COALESCE(label, ''))) WHERE condition_code IS NOT NULL DO UPDATE
            SET pressure_kpa = EXCLUDED.pressure_kpa;
          END IF;
          v_restored := v_before;
        END IF;
        v_put_back := true;
      END IF;
    END IF;

  -- --- a bulb row --------------------------------------------------------------------------------------------
  ELSIF h.table_name = 'vehicle_bulb' THEN
    IF p_car_id IS NOT NULL AND v_pos IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.vehicle_bulb b
      WHERE b.vehicle_catalog_id = p_car_id AND b.position = v_pos
        AND b.label IS NOT DISTINCT FROM NULLIF(h.after ->> 'label', '')
        AND b.manual_id IS NOT DISTINCT FROM NULLIF(h.after ->> 'manual_id', '')::uuid
        AND COALESCE(b.bulb_ref, '') = COALESCE(h.after ->> 'bulb_ref', '')
    ) THEN
      IF v_before IS NULL THEN
        DELETE FROM public.vehicle_bulb b
        WHERE b.vehicle_catalog_id = p_car_id AND b.position = v_pos
          AND b.label IS NOT DISTINCT FROM NULLIF(h.after ->> 'label', '');
      ELSE
        v_ref := v_before;
        v_watts := NULL;
        IF v_before ~ '\s+\d+(\.\d+)?\s+W$' THEN
          v_watts := (regexp_match(v_before, '(\d+(?:\.\d+)?)\s+W$'))[1];
          v_ref := btrim(regexp_replace(v_before, '\s*\d+(?:\.\d+)?\s+W$', ''));
        END IF;
        UPDATE public.vehicle_bulb b
        SET bulb_ref = COALESCE(v_ref, ''),
            wattage_w = v_watts
        WHERE b.vehicle_catalog_id = p_car_id AND b.position = v_pos
          AND b.label IS NOT DISTINCT FROM NULLIF(h.after ->> 'label', '');
      END IF;
      v_put_back := true;
      v_restored := v_before;
    END IF;
  END IF;

  -- The car leaves the value's car list. A value with no car left is a draft again: the decide places it afresh, so a
  -- figure can never stay "approved" with no car holding it.
  v_left := array_remove(r.version_ids, p_car_id);
  UPDATE public.maintenance_manual_spec_row s
  SET version_ids = v_left,
      status = CASE WHEN cardinality(v_left) = 0 THEN 'draft' ELSE s.status END,
      confidence = CASE WHEN cardinality(v_left) = 0 THEN 'likely' ELSE s.confidence END,
      verified_by = CASE WHEN cardinality(v_left) = 0 THEN NULL ELSE s.verified_by END,
      verified_at = CASE WHEN cardinality(v_left) = 0 THEN NULL ELSE s.verified_at END,
      approved_by_rule = CASE WHEN cardinality(v_left) = 0 THEN false ELSE s.approved_by_rule END,
      approval_reason = CASE WHEN cardinality(v_left) = 0 THEN NULL ELSE s.approval_reason END,
      approval_run_id = CASE WHEN cardinality(v_left) = 0 THEN NULL ELSE s.approval_run_id END,
      set_aside_kind = CASE WHEN cardinality(v_left) = 0 THEN NULL ELSE s.set_aside_kind END,
      updated_at = now()
  WHERE s.id = p_spec_id;

  -- The history line: what came off this car, and what went back.
  INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  VALUES (p_actor, 'manual_wrong_car_removed', 'maintenance_manual_spec_row', p_spec_id::text,
          jsonb_build_object('car_id', p_car_id, 'table', h.table_name,
                             'value', h.after ->> 'value', 'restored', v_restored,
                             'printed', r.applies_to),
          jsonb_build_object('manual_id', r.manual_id, 'kind', r.kind, 'key', r.key,
                             'car_id', p_car_id, 'cars_left', to_jsonb(v_left),
                             'reason', p_reason));

  -- The word's own book is decided again (so another figure can reach a car the words allow), and every other book of
  -- the same market that holds this car and key.
  INSERT INTO public.mm_decide_book_todo (manual_id, wanted_at, reason)
  VALUES (r.manual_id, clock_timestamp(), 'a wrong car was taken off a value; decide the book again')
  ON CONFLICT (manual_id) DO UPDATE
  SET wanted_at = EXCLUDED.wanted_at, reason = EXCLUDED.reason;
  PERFORM public.mm_decide_books_todo_add(
    r.manual_id, r.kind, r.key, r.applies_to, ARRAY[p_car_id],
    'a value was taken off a car its book does not cover');

  RETURN QUERY SELECT true, h.table_name, v_restored;
END;
$function$;


-- ---------------------------------------------------------------------------
-- 15. The rule change: every book is decided again under the new reading
-- ---------------------------------------------------------------------------
-- The walk passes over a book decided since its pages were last read, so without this row Step C would only reach the
-- books read after it. The re-key pass rides along with the decide (private.mm_decide_apply_book), so the library is
-- re-keyed as the walk reaches each book, a few books a minute.
INSERT INTO public.mm_decide_rule_change (note)
VALUES ('Step C: both figures of one item go live on the car, each under the book''s own label (W-04); oil grades are compared by the grade inside the text (W-05); a bulb''s halogen / LED words are its label and the lamp''s own words pick its position (W-06); the power-steering fluid and the rear-motor transaxle get their own keys and a footnote mark is not a remark (W-07); Front / Rear belong to the item (W-10); and 20 lamp names join the fixed list (W-11)');

NOTIFY pgrst, 'reload schema';

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261205165620', 'mm_waiting_stepc_placement') ON CONFLICT (version) DO NOTHING;