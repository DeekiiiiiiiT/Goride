-- Step 7 paste copy (docs/manuals-self-running-audit.md §5). This is the SAME SQL as
-- supabase/migrations/20261204184452_mm_step7_wrong_cars.sql, plus the logbook line at the end (the file in
-- supabase/migrations/ never carries that line: supabase db start records it itself, and CI replays the migrations).
--
-- Paste this FIRST, then docs/manuals_step7_wrong_cars_LIVE_apply.sql (item 4). Then run supabase/tests/mm_step7_CHECK.sql.
-- (Item 2, the turbo-twin car pass, was dropped in Claude's review: R7-02.)

-- Step 7 (docs/manuals-self-running-audit.md §5 "Step 7: the 18 older wrong-car rows", items 1-7), 4 Dec 2026.
--
-- Found by the 5b review: 18 approved values (54 value + car links) sat on cars their own printed words exclude. They
-- are three different things, and Step 7 puts each right:
--
--   A. A real wrong car (5 links): the HiAce / Regius Ace "Rear differential, LSD, FR" and "without LSD, FR" figures
--      were written to 4WD cars.
--   B. Turbo can never be "no" (42 links): "Except turbo" was refused on EVERY car, because the rule could only answer
--      "turbo" or "unknown", never "this car is not turbo".
--   C. A word misread (7 links): "Except EU area: unleaded gasoline only" was read as "except gasoline", "Except
--      2NR-FKE engine, FF" as "except FF", "except 1.5L gasoline FF automatic" as automatic + 2WD + not gasoline.
--
-- Here is what changes:
--
--   * item 1 — TURBO CAN BE "NO". private.mm_condition_state (and conditionState() in specCondition.ts, kept in step)
--     answers: the car's engine type names turbo / twin-turbo = base; it names the car's fuel or power (Petrol,
--     Diesel, Hybrid, Electric, CNG ...) and no charger = other (this car is not turbo); blank, a layout word (V8, W12,
--     Inline-4) or "Supercharged" = option (not proved either way, so the value waits for that car). Claude R7-01.
--     So "Except turbo" is the plain figure of a car recorded non-turbo, and a "turbo" figure is not that car's.
--   * item 2 — DROPPED in Claude's review (R7-02): a blank car beside a recorded Turbo twin is NOT proved non-turbo.
--     Same engine code = same engine (Coaster N04C-VJ, Beetle CBZ 1.2 TSI, Dongfeng DFMA15T are turbo engines), so the
--     twin pass would have written "Petrol" / "Diesel" on turbo cars. A blank car stays unknown: its "except turbo"
--     figure waits until its engine type is filled (mm_car_engine_type_set then re-places the car by itself).
--   * item 3 — "EXCEPT / WITHOUT" READS ONLY ITS OWN PHRASE, in private.mm_spec_condition_for (and conditionOf() in
--     specCondition.ts):
--       - a negation never reaches past , ; : ( ) [ ] { } (a comma, colon or bracket closes its phrase);
--       - "except ... area / region / countries / market" is a note about the book's market, not a car word;
--       - "except" + an engine code (2NR-FKE) or a size (1.5L): the car is excluded only when its own engine code /
--         size matches; a different known one keeps the figure; an unknown one waits;
--       - "except" + several things ("1.5L gasoline FF automatic") excludes only a car that is ALL of them: any one
--         word the car is not keeps the figure, none proved waits. Encoded as one `exc:` part, so one car's answer is
--         still one call (private.mm_condition_for_car_note / mm_condition_for_car_at / mm_spec_condition_of).
--   * item 4 — the 54 links put right: private.mm_wrong_car_remove restores ONE car from its own audit line's "before".
--     The one-time pass is its own live-only paste file, docs/manuals_step7_wrong_cars_LIVE_apply.sql.
--   * item 5 — public.maintenance_manual_car_match_extend refuses a car the words exclude, before it writes anything.
--     The car-match worker treats that answer as done, never as a failed try (maintenance_manual_car_match.ts).
--   * item 6 — public.mm_health() adds "approved values on a car their own words exclude" (wrong_car); the car
--     library's health card shows a line only while it is above 0.
--   * item 7 — one public.mm_decide_rule_change row makes the worker decide every book again under the new reading.
--     Check file: supabase/tests/mm_step7_CHECK.sql. TS tests: packages/vehicle-catalog-core/src/specCondition.test.ts.
--
-- Paste copy (with the logbook line): docs/manuals_step7_LIVE_apply.sql. Data pass (live only, after the rule SQL):
-- docs/manuals_step7_wrong_cars_LIVE_apply.sql (item 4).
--
-- Nothing here reads the ledger. Every rewrite of a live function is byte-identical to what Step 6 left except the
-- lines named above.

-- ---------------------------------------------------------------------------
-- 2. Item 1: turbo can be "no"
-- ---------------------------------------------------------------------------
-- A drive / gearbox / fuel word keeps its Step 4c answer. The turbo word gains the third answer the catalogue already
-- holds: a car whose engine type is filled and names no turbo / twin-turbo / supercharger is NOT a turbo car, so a
-- "turbo" figure is another car's and "except turbo" is this car's plain figure. A blank engine type proves nothing
-- either way, so the value waits for that car (never guessed).
CREATE OR REPLACE FUNCTION private.mm_condition_state(
  p_code text,
  p_drivetrain text,
  p_transmission text,
  p_engine_type text,
  p_fuel text
)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
BEGIN
  -- Claude R4c-01: PL/pgSQL, not SQL: it is called from inside other functions once per value and car, and a nested
  -- SQL function is planned again on every call on Postgres 17 (R4b-02). PL/pgSQL keeps its plan for the session.
  RETURN (
    WITH w AS (
      SELECT lower(concat_ws(' ', p_drivetrain, p_transmission, p_engine_type, p_fuel)) AS d,
             lower(COALESCE(p_transmission, '')) AS t,
             lower(concat_ws(' ', p_engine_type, p_fuel)) AS f,
             lower(COALESCE(p_drivetrain, '')) AS dr,
             -- Step 7 item 1: the engine type ON ITS OWN is the proof (a fuel column saying "Petrol" is not).
             lower(btrim(COALESCE(p_engine_type, ''))) AS et
    ), j AS (
      SELECT
        ((SELECT dr FROM w) ~ '\m(4wd|awd|4x4)\M|four ?wheel') AND ((SELECT dr FROM w) !~ '\m(2wd|fwd|ff|fr|rwd)\M|front ?wheel|rear ?wheel') AS four_only,
        ((SELECT dr FROM w) ~ '\m(2wd|fwd|ff|fr|rwd)\M|front ?wheel|rear ?wheel') AND ((SELECT dr FROM w) !~ '\m(4wd|awd|4x4)\M|four ?wheel') AS two_only,
        -- Claude R4c-02: "has automatic" and "has manual" read the same way, as in conditionState() (TS). The old manual
        -- test missed "4AT" (a digit before AT), so "4AT / MT", "6MT/8AT", "10AT/6MT" (21 live cars) were manual only.
        ((SELECT t FROM w) ~ 'cvt|multi|\d*dct|dsg|(^|[^a-z])\d*at\M|automatic|(^|[^a-z])\d*\s*amt\M')
          AND NOT ((SELECT t FROM w) ~ 'manual|(^|[^a-z])\d*mt\M') AS auto_only,
        ((SELECT t FROM w) ~ 'manual|(^|[^a-z])\d*mt\M')
          AND NOT ((SELECT t FROM w) ~ 'cvt|multi|\d*dct|dsg|(^|[^a-z])\d*at\M|automatic|(^|[^a-z])\d*\s*amt\M') AS manual_only,
        -- Step 7 item 1: a filled engine type that names turbo / twin-turbo / supercharger IS a turbo car; one that names
        -- none of them is NOT a turbo car; a blank one proves nothing.
        (((SELECT et FROM w) ~ '\mturbo') AND ((SELECT et FROM w) !~ '\m(non|no)[ -]?turbo')) AS turbo_named,
        -- Claude review R7-01: only an engine type that names the car's fuel or power (Petrol, Diesel, Hybrid, Electric,
        -- CNG ...) and no charger proves "not turbo"; the catalogue writes "Turbo" for its turbo cars. A layout word
        -- (V8, W12, Inline-4, Flat-6, Skyactiv-G) or "Supercharged" says nothing about a turbo: that car stays unknown.
        ((SELECT et FROM w) ~ '\m(petrol|gasoline|diesel|hybrid|hev|phev|electric|ev|bev|reev|erev|cng|lng|lpg|fuel cell|range extender|pmsm)\M'
          AND (SELECT et FROM w) !~ '\mturbo|supercharg|\m(v|w)\d|inline|flat|boxer') AS engine_typed,
        ((SELECT f FROM w) ~ '\mdiesel\M') AND ((SELECT f FROM w) !~ '\m(gasoline|petrol)\M') AS diesel_only,
        ((SELECT f FROM w) ~ '\m(gasoline|petrol)\M') AND ((SELECT f FROM w) !~ '\mdiesel\M') AS gasoline_only
    )
    SELECT CASE p_code
      WHEN 'drive_4wd' THEN CASE WHEN j.four_only THEN 'base' WHEN j.two_only THEN 'other' ELSE 'option' END
      WHEN 'drive_2wd' THEN CASE WHEN j.two_only THEN 'base' WHEN j.four_only THEN 'other' ELSE 'option' END
      WHEN 'gearbox_automatic' THEN CASE WHEN j.auto_only THEN 'base' WHEN j.manual_only THEN 'other' ELSE 'option' END
      WHEN 'gearbox_manual' THEN CASE WHEN j.manual_only THEN 'base' WHEN j.auto_only THEN 'other' ELSE 'option' END
      WHEN 'turbo' THEN CASE WHEN j.turbo_named THEN 'base' WHEN j.engine_typed THEN 'other' ELSE 'option' END
      WHEN 'fuel_diesel' THEN CASE WHEN j.diesel_only THEN 'base' WHEN j.gasoline_only THEN 'other' ELSE 'option' END
      WHEN 'fuel_gasoline' THEN CASE WHEN j.gasoline_only THEN 'base' WHEN j.diesel_only THEN 'other' ELSE 'option' END
      ELSE 'option'
    END
    FROM j
  );
END;
$function$;

COMMENT ON FUNCTION private.mm_condition_state(text, text, text, text, text) IS
  'C4c-3 + Step 7 item 1: what one printed word means for ONE car — base (the car''s own figure), option (the car is this kind, or both/neither), other (the car is the opposite). Turbo: a filled engine type naming turbo is base, a filled one naming none is other, a blank one is option. Mirrored by conditionState() in specCondition.ts.';

-- ---------------------------------------------------------------------------
-- 2a. The one word list (unchanged from Step 5b; the mapping below keeps each pattern as a literal)
-- ---------------------------------------------------------------------------
-- The list moved into a function in Step 5b so the mapping and the leftover-word check read the SAME patterns. The
-- mapping below writes each pattern as a literal (the same 14, in the same order), because a regex given as a literal is
-- compiled once and a regex read from a table is compiled on every call — that is what keeps the decide fast (item 7).
CREATE OR REPLACE FUNCTION private.mm_condition_word_rules()
RETURNS TABLE (pri integer, code text, pat text)
LANGUAGE sql
IMMUTABLE
AS $fn$
  SELECT * FROM (VALUES
    (1, 'cold_climate', '\m(cold ?climate|cold ?region|cold ?area|cold ?weather|cold ?spec)( specification)?( vehicles?)?\M|寒冷地(仕様|対策)|コールド(ディストリクト|エリア)(仕様)?'),
    (2, 'rear_heater', '\mrear (heater|a c|air conditioner|air conditioning|auto air conditioner|auto air conditioning|automatic air conditioner|automatic air conditioning|cooler)\M|\mrear heater\M|リアヒーター|後席エアコン|リアエアコン|リアオートエアコン'),
    (3, 'rear_wiper', '\mrear (window )?wiper\M|リヤワイパー|リアワイパー|後方ワイパー'),
    (4, 'lamp_type', '\mhalogen\M|\mled\M|\mdischarge\M|\mhid\M|\mxenon\M|ハロゲン|キセノン|放電灯'),
    (5, 'diff_lock', '\mdifferential lock\M|\mdiff lock\M|デフロック|差動(装置)?ロック'),
    (6, 'lsd', '\mlsd\M|limited slip differential|torque ?sensing lsd'),
    (7, 'full_load', '\mfull ?load(ed)?\M|\mfully loaded\M|\mladen\M'),
    (8, 'gearbox_automatic', '\ma t\M|\mautomatic\M(?! ?(air|a c))|\mcvt\M|\me cvt\M|\mmultidrive\M|\d+ ?speed automatic\M|オートマチック|CVT'),
    (9, 'gearbox_manual', '\mm t\M|\mmanual\M|\d+ ?speed manual\M|\mmt\M|マニュアル'),
    (10, 'drive_4wd', '\m4wd\M|\mawd\M|\m4x4\M|four ?wheel drive|四駆|四輪駆動'),
    (11, 'drive_2wd', '\m2wd\M|\mfwd\M|\mff\M|\mf f\M|\mfr\M|\mrwd\M|front ?wheel drive|rear ?wheel drive|二駆|前輪駆動|後輪駆動'),
    (12, 'turbo', '\mturbo(charged|charger|charge)?\M|ターボ'),
    (13, 'fuel_diesel', '\mdiesel\M|ディーゼル|軽油'),
    (14, 'fuel_gasoline', '\mgasoline\M|\mpetrol\M|\munleaded\M|ガソリン')
  ) AS h(pri, code, pat);
$fn$;

COMMENT ON FUNCTION private.mm_condition_word_rules() IS
  'Step 5b: the printed words the one condition mapping reads, in the order it reads them. Mirrored by CONDITION_WORD_RULES in packages/vehicle-catalog-core/src/specCondition.ts, and by the literals in private.mm_spec_condition_for.';

REVOKE ALL ON FUNCTION private.mm_condition_word_rules() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_condition_word_rules() TO service_role;
-- ---------------------------------------------------------------------------
-- 3. Item 3: "except / without" reads only its own phrase
-- ---------------------------------------------------------------------------
-- The printed remark, one character for one (positions are the printed text's own): lower case, a comma / semicolon /
-- colon / bracket becomes "|" (the end of a phrase), every other punctuation mark a space. A negation's phrase is then
-- cut out by offset, and an engine code is still one token ("2NR-FKE") because the hyphen inside it is kept.
CREATE OR REPLACE FUNCTION private.mm_condition_boundary_text(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $fn$
  SELECT regexp_replace(
           regexp_replace(
             lower(COALESCE(p_text, '')),
             '[,;:()\[\]{}]', '|', 'g'),
           '[—–‐‑−_/+&.''’"“”°%' || chr(9) || chr(10) || chr(13) || '-]', ' ', 'g');
$fn$;

COMMENT ON FUNCTION private.mm_condition_boundary_text(text) IS
  'Step 7 item 3: the printed remark with the same length as the printed text — a comma / semicolon / colon / bracket becomes "|" (a phrase boundary), other punctuation a space. Mirrored by conditionBoundaryText() in specCondition.ts.';

-- One phrase's engine codes and sizes, read from the printed phrase itself (the same engine-code shape the placement
-- rule uses: a letter AND a digit, at least four characters, never a standard or a "4-speed" word).
CREATE OR REPLACE FUNCTION private.mm_condition_exc_keeps_car(
  p_tokens text,
  p_engine_code text,
  p_displacement numeric,
  p_drivetrain text,
  p_transmission text,
  p_engine_type text,
  p_fuel text
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $fn$
-- TRUE when this car is definitely NOT all of the things the phrase excludes, so the figure is still the car's.
-- FALSE when the car is all of them, or when the catalogue cannot prove one of them: either way the figure is not
-- written to this car (an unknown car waits — item 3).
DECLARE
  t text;
  v_kind text;
  v_body text;
  v_state text;
  v_fuel text;
  v_gas boolean;
  v_die boolean;
  v_other boolean;
BEGIN
  IF NULLIF(btrim(COALESCE(p_tokens, '')), '') IS NULL THEN
    RETURN true;
  END IF;
  v_fuel := lower(concat_ws(' ', p_engine_type, p_fuel));
  v_gas := v_fuel ~ '\m(gasoline|petrol)\M';
  v_die := v_fuel ~ '\mdiesel\M';
  v_other := v_fuel ~ '\m(cng|lpg|lng|electric|hydrogen|fuel ?cell)\M';

  FOREACH t IN ARRAY string_to_array(p_tokens, '~') LOOP
    v_kind := substr(t, 1, 2);
    v_body := substr(t, 3);
    IF v_kind = 'e:' THEN
      -- "except 2NR-FKE engine": only a car whose own engine code is that code is excluded.
      IF NULLIF(btrim(COALESCE(p_engine_code, '')), '') IS NOT NULL
         AND regexp_replace(lower(p_engine_code), '[^a-z0-9]', '', 'g') <> v_body THEN
        RETURN true;
      END IF;
    ELSIF v_kind = 's:' THEN
      -- "except 1.5L": only a car whose own displacement is that size is excluded.
      IF p_displacement IS NOT NULL AND p_displacement > 0
         AND abs(p_displacement - v_body::numeric) > 0.05 THEN
        RETURN true;
      END IF;
    ELSIF v_kind = 'c:' THEN
      IF v_body = 'fuel_gasoline' THEN
        IF v_gas AND NOT v_die THEN
          CONTINUE;                                   -- the car IS a gasoline car
        ELSIF (v_die AND NOT v_gas) OR (v_other AND NOT v_gas AND NOT v_die) THEN
          RETURN true;                                -- the car IS a diesel / CNG / electric car
        END IF;
      ELSIF v_body = 'fuel_diesel' THEN
        IF v_die AND NOT v_gas THEN
          CONTINUE;
        ELSIF (v_gas AND NOT v_die) OR (v_other AND NOT v_gas AND NOT v_die) THEN
          RETURN true;
        END IF;
      ELSE
        v_state := private.mm_condition_state(v_body, p_drivetrain, p_transmission, p_engine_type, p_fuel);
        IF v_state = 'other' THEN
          RETURN true;
        END IF;
      END IF;
    END IF;
  END LOOP;
  RETURN false;
END;
$fn$;

COMMENT ON FUNCTION private.mm_condition_exc_keeps_car(text, text, numeric, text, text, text, text) IS
  'Step 7 item 3: what an "except ..." phrase means for one car — TRUE when the car is definitely not ALL of the things the phrase names (so the figure is still its), FALSE when it is all of them or the catalogue cannot prove one (the figure is not written there).';

-- ---------------------------------------------------------------------------
-- 3a. The words that name no car field, read once per remark (Step 7 speed)
-- ---------------------------------------------------------------------------
-- The 5b body asked private.mm_condition_ignored_word once per word, and that function rebuilt its 352-word list on every
-- call. The list is built once here instead: the same words, the same answer, and the 3200 remarks the health card reads
-- go from ~0.4 ms each to well under it.
CREATE OR REPLACE FUNCTION private.mm_condition_late_words(p_kind text, p_key text, p_applies_to text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $fn$
DECLARE
  r record;
  v_text text;
  v_words text[];
  v_word text;
  v_next text;
  v_late text[] := ARRAY[]::text[];
  v_i integer := 1;
  v_n integer;
  v_ignored text[] := ARRAY[
  'vehicle', 'vehicles', 'car', 'cars', 'model', 'models', 'with', 'without', 'equipped', 'equipment',
  'type', 'types', 'for', 'the', 'a', 'an', 'and', 'or', 'all', 'except', 'only', 'grade', 'grades',
  'area', 'countries', 'also', 'including', 'include', 'from', 'than', 'other', 'as', 'per', 'of', 'in',
  'on', 'by', 'at', 'to', 'it', 'its', 'this', 'that', 'these', 'those', 'when', 'where', 'which', 'use',
  'used', 'spec', 'specs', 'more', 'less', 'above', 'below', 'over', 'under', 'engine', 'engines', 'motor',
  'motors', 'transmission', 'transmissions', 'transaxle', 'transaxles', 'gearbox', 'gearboxes',
  'differential', 'differentials', 'diff', 'transfer', 'case', 'propeller', 'shaft', 'driveshaft',
  'radiator', 'cooler', 'intercooler', 'condenser', 'tank', 'filter', 'pump', 'steering', 'brake',
  'brakes', 'clutch', 'clutches', 'washer', 'washers', 'battery', 'batteries', 'tyre', 'tyres', 'tire',
  'tires', 'wheel', 'wheels', 'bulb', 'bulbs', 'lamp', 'lamps', 'light', 'lights', 'unit', 'units',
  'stack', 'pcu', 'inverter', 'module', 'modules', 'system', 'systems', 'shock', 'absorber', 'absorbers',
  'suspension', 'spring', 'springs', 'headlamp', 'headlamps', 'headlight', 'headlights', 'fog', 'turn',
  'signal', 'clearance', 'marker', 'deck', 'stop', 'tail', 'licence', 'license', 'plate', 'personal',
  'map', 'reading', 'interior', 'luggage', 'trunk', 'vanity', 'mirror', 'door', 'doors', 'courtesy',
  'step', 'slide', 'glove', 'box', 'console', 'cup', 'holder', 'illumination', 'ashtray', 'shift',
  'instrument', 'panel', 'footwell', 'scuff', 'inside', 'handle', 'pocket', 'spot', 'mounted', 'beam',
  'beams', 'high', 'low', 'combination', 'meter', 'warning', 'capacity', 'capacities', 'level', 'levels',
  'fluid', 'fluids', 'oil', 'oils', 'coolant', 'coolants', 'grease', 'size', 'sizes', 'pressure',
  'pressures', 'load', 'loads', 'index', 'speed', 'speeds', 'specification', 'specifications', 'refill',
  'drain', 'total', 'fill', 'litre', 'litres', 'liter', 'liters', 'l', 'ml', 'kg', 'kpa', 'psi', 'bar',
  'volt', 'volts', 'voltage', 'amp', 'amps', 'ah', 'watt', 'watts', 'w', 'v', 'approx', 'minimum',
  'maximum', 'min', 'max', 'nominal', 'concentration', 'percent', 'ratio', 'temperature', 'passenger',
  'passengers', 'person', 'persons', 'people', 'seater', 'seat', 'seats', 'jaso', 'api', 'iso', 'din',
  'sae', 'astm', 'mil', 'en', 'acea', 'ilsac', 'dexron', 'mercon', 'atf', 'mtf', 'ws', 'gl', 'dl', 'sp',
  'sn', 'sl', 'sm', 'gf', 'c', 'standard', 'emergency', 'front', 'rear', 'upper', 'lower', 'inner',
  'outer', 'left', 'right', 'back', 'side', 'sides', 'center', 'centre', 'top', 'bottom', 'long', 'short',
  'super', 'normal', 'japan', 'japanese', 'europe', 'european', 'eu', 'e', 'uk', 'usa', 'us', 'u',
  'united', 'kingdom', 'states', 'america', 'american', 'north', 'gcc', 'gulf', 'middle', 'east',
  'australia', 'australian', 'zealand', 'new', 'general', 'export', 'jamaica', 'caribbean', 'union',
  'norway', 'switzerland', 'turkey', 'hybrid', 'hev', 'phev', 'phv', 'plugin', 'plug', 'cng', 'lpg', 'lng',
  'autogas', 'e85', 'e100', 'flex', 'ethanol', 'hydrogen', 'electric', 'fuel', 'cell', '車', '車両', '用',
  '仕様', '装着', '搭載', '系', '付', '無し', 'なし', 'あり', 'のみ', '標準', '除く', '以外', '及び', 'または', 'タイプ', 'グレード', '設定',
  '全車', '該当', '適合'
  ];
BEGIN
  v_text := private.mm_condition_flat_text(private.mm_without_tyre_position(p_kind, p_key, p_applies_to));
  FOR r IN SELECT w.pat FROM private.mm_condition_word_rules() w ORDER BY w.pri LOOP
    v_text := regexp_replace(v_text, r.pat, ' ', 'g');
  END LOOP;
  v_words := regexp_split_to_array(btrim(regexp_replace(v_text, '\s+', ' ', 'g')), ' ');
  v_n := COALESCE(cardinality(v_words), 0);
  WHILE v_i <= v_n LOOP
    v_word := v_words[v_i];
    v_next := CASE WHEN v_i < v_n THEN v_words[v_i + 1] ELSE '' END;
    IF v_word = '' THEN
      v_i := v_i + 1;
      CONTINUE;
    END IF;
    -- A printed engine code's half ("1NZ-FE" reaches here as "1nz fe"): letters then a digit, and its short suffix.
    IF v_word ~ '^[a-z]{0,4}[0-9][a-z0-9]*$' THEN
      IF v_next ~ '^[a-z]{1,4}$' AND NOT (v_next = ANY (v_ignored)) THEN
        v_i := v_i + 2;
      ELSE
        v_i := v_i + 1;
      END IF;
      CONTINUE;
    END IF;
    IF NOT (v_word = ANY (v_ignored)) THEN
      v_late := v_late || v_word;
    END IF;
    v_i := v_i + 1;
  END LOOP;
  RETURN array_to_string(v_late, ' ');
END;
$fn$;

COMMENT ON FUNCTION private.mm_condition_late_words(text, text, text) IS
  'Step 5b item 4 + Step 7: the words a remark prints that name no car field (a body, a grade, a load, a tyre type, equipment). Mirrored by conditionLateWords() in specCondition.ts. The ignored list is built once per call, not once per word.';

REVOKE ALL ON FUNCTION private.mm_condition_late_words(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_condition_late_words(text, text, text) TO service_role;
-- The one mapping, Step 7 edition (item 3 on top of 5b's four additions).
--
--   NULL              no condition word, or only "without X" words (the base figure)
--   'code'            this figure is that option
--   'a+b'             two words on one figure: the narrowing words first, then the one option word
--   '?code' / '?a+b'  the value waits: Roam knows the word but cannot use it on this figure's key, or the remark names
--                     two option words and Roam must not pick one
--   '!code'           the page said "without / except": that word is the base figure (a narrow word is inverted)
--   '...+exc:<tokens>' the page said "except" a phrase that names more than one thing (an engine code, a size, or two
--                     or more words): only a car that is ALL of them is excluded, decided per car (one call)
CREATE OR REPLACE FUNCTION private.mm_spec_condition_for(p_kind text, p_key text, p_applies_to text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
DECLARE
  v_raw text;
  v_b text;
  v_pri integer[] := ARRAY[]::integer[];
  v_code text[] := ARRAY[]::text[];
  v_pos integer[] := ARRAY[]::integer[];
  v_fam text[] := ARRAY[]::text[];
  v_use boolean[] := ARRAY[]::boolean[];
  v_consumed boolean[] := ARRAY[]::boolean[];
  v_negated boolean[] := ARRAY[]::boolean[];
  v_unusable text[] := ARRAY[]::text[];
  v_options text[] := ARRAY[]::text[];
  v_narrows text[] := ARRAY[]::text[];
  v_exc text[] := ARRAY[]::text[];
  v_part text;
  v_n integer;
  r record;
  n record;
  i integer;
  v_start integer;
  v_stop integer;
  v_phrase text;
  v_pflat text;
  v_conds text[];
  v_engines text[];
  v_sizes text[];
  v_word text;
  v_clean text;
  v_comp text;
BEGIN
  v_raw := private.mm_without_tyre_position(p_kind, p_key, p_applies_to);
  v_b := private.mm_condition_boundary_text(v_raw);
  IF btrim(v_b) = '' THEN
    RETURN NULL;
  END IF;

  -- One hit per word of the list, at its first printed position. The patterns are the same 14 as
  -- private.mm_condition_word_rules (same order, same words) written as literals here: a literal regex is compiled once
  -- per session, a regex read from a row is compiled on every call, and this runs on every value and car.
  FOR r IN
    WITH t AS (SELECT v_b AS p),
    hit AS (
      SELECT 1 AS pri, 'cold_climate'::text AS code,
             regexp_instr(p, '\m(cold ?climate|cold ?region|cold ?area|cold ?weather|cold ?spec)( specification)?( vehicles?)?\M|寒冷地(仕様|対策)|コールド(ディストリクト|エリア)(仕様)?') AS pos FROM t
      UNION ALL SELECT 2, 'rear_heater', regexp_instr(p, '\mrear (heater|a c|air conditioner|air conditioning|auto air conditioner|auto air conditioning|automatic air conditioner|automatic air conditioning|cooler)\M|\mrear heater\M|リアヒーター|後席エアコン|リアエアコン|リアオートエアコン') FROM t
      UNION ALL SELECT 3, 'rear_wiper', regexp_instr(p, '\mrear (window )?wiper\M|リヤワイパー|リアワイパー|後方ワイパー') FROM t
      UNION ALL SELECT 4, 'lamp_type', regexp_instr(p, '\mhalogen\M|\mled\M|\mdischarge\M|\mhid\M|\mxenon\M|ハロゲン|キセノン|放電灯') FROM t
      UNION ALL SELECT 5, 'diff_lock', regexp_instr(p, '\mdifferential lock\M|\mdiff lock\M|デフロック|差動(装置)?ロック') FROM t
      UNION ALL SELECT 6, 'lsd', regexp_instr(p, '\mlsd\M|limited slip differential|torque ?sensing lsd') FROM t
      UNION ALL SELECT 7, 'full_load', regexp_instr(p, '\mfull ?load(ed)?\M|\mfully loaded\M|\mladen\M') FROM t
      UNION ALL SELECT 8, 'gearbox_automatic', regexp_instr(p, '\ma t\M|\mautomatic\M(?! ?(air|a c))|\mcvt\M|\me cvt\M|\mmultidrive\M|\d+ ?speed automatic\M|オートマチック|CVT') FROM t
      UNION ALL SELECT 9, 'gearbox_manual', regexp_instr(p, '\mm t\M|\mmanual\M|\d+ ?speed manual\M|\mmt\M|マニュアル') FROM t
      UNION ALL SELECT 10, 'drive_4wd', regexp_instr(p, '\m4wd\M|\mawd\M|\m4x4\M|four ?wheel drive|四駆|四輪駆動') FROM t
      UNION ALL SELECT 11, 'drive_2wd', regexp_instr(p, '\m2wd\M|\mfwd\M|\mff\M|\mf f\M|\mfr\M|\mrwd\M|front ?wheel drive|rear ?wheel drive|二駆|前輪駆動|後輪駆動') FROM t
      UNION ALL SELECT 12, 'turbo', regexp_instr(p, '\mturbo(charged|charger|charge)?\M|ターボ') FROM t
      UNION ALL SELECT 13, 'fuel_diesel', regexp_instr(p, '\mdiesel\M|ディーゼル|軽油') FROM t
      UNION ALL SELECT 14, 'fuel_gasoline', regexp_instr(p, '\mgasoline\M|\mpetrol\M|\munleaded\M|ガソリン') FROM t
    )
    SELECT h.pri, h.code, h.pos, sc.family
    FROM hit h
    JOIN public.spec_condition sc ON sc.code = h.code
    WHERE h.pos > 0
    ORDER BY h.pri
  LOOP
    v_pri := v_pri || r.pri;
    v_code := v_code || r.code;
    v_pos := v_pos || r.pos;
    v_fam := v_fam || r.family;
    v_use := v_use || private.mm_condition_qualifies(r.code, p_kind, p_key);
  END LOOP;
  v_n := COALESCE(cardinality(v_code), 0);
  v_consumed := ARRAY(SELECT false FROM generate_series(1, GREATEST(v_n, 1)));
  v_negated := ARRAY(SELECT false FROM generate_series(1, GREATEST(v_n, 1)));

  -- Step 7 item 3: every "except / without / no / not / non" owns the phrase that follows it, and that phrase ends at
  -- the next comma, semicolon, colon or bracket. Nothing outside the phrase is changed by it.
  FOR n IN
    SELECT x.pos AS s, x.pos + length(x.word) AS e
    FROM (
      SELECT regexp_instr(v_b, '\m(except|without|no|not|non)\M', 1, g.i::integer) AS pos,
             (regexp_match(substr(v_b, regexp_instr(v_b, '\m(except|without|no|not|non)\M', 1, g.i::integer)),
                           '^\m(except|without|no|not|non)\M'))[1] AS word
      FROM generate_series(1, (SELECT count(*) FROM regexp_matches(v_b, '\m(except|without|no|not|non)\M', 'g'))) AS g(i)
    ) x
    WHERE x.pos > 0 AND x.word IS NOT NULL
    ORDER BY x.pos
  LOOP
    v_start := n.e;
    v_stop := strpos(substr(v_b, v_start), '|');
    IF v_stop = 0 THEN
      v_stop := length(v_b) + 1;
    ELSE
      v_stop := v_start + v_stop - 1;
    END IF;
    v_phrase := substr(v_raw, v_start, v_stop - v_start);
    v_pflat := private.mm_condition_flat_text(v_phrase);

    -- "except ... area / region / countries / market" is a note about the book's market (the market gate decides), not
    -- a word about the car — unless the word is the cold-climate rule's own ("cold region specification").
    IF v_pflat ~ '\m(area|areas|region|regions|countries|country|market|markets)\M'
       AND NOT EXISTS (SELECT 1 FROM private.mm_condition_word_rules() w
                       WHERE w.code = 'cold_climate' AND v_pflat ~ w.pat) THEN
      CONTINUE;
    END IF;

    v_conds := ARRAY[]::text[];
    FOR i IN 1..v_n LOOP
      IF v_pos[i] >= v_start AND v_pos[i] < v_stop AND NOT v_consumed[i] AND NOT v_negated[i] THEN
        v_conds := v_conds || v_code[i];
      END IF;
    END LOOP;

    -- "without differential lock and LSD" is one phrase about one part: the differential lock's base figure.
    IF cardinality(v_conds) = 2 AND v_conds @> ARRAY['diff_lock', 'lsd'] THEN
      FOR i IN 1..v_n LOOP
        IF v_pos[i] >= v_start AND v_pos[i] < v_stop AND v_code[i] IN ('diff_lock', 'lsd') THEN
          IF v_code[i] = 'diff_lock' AND NOT v_negated[i] THEN
            v_negated[i] := true;
          ELSE
            v_consumed[i] := true;
          END IF;
        END IF;
      END LOOP;
      CONTINUE;
    END IF;

    -- The printed phrase's engine codes and sizes.
    v_engines := ARRAY[]::text[];
    IF v_phrase ~ '[0-9]' THEN
      FOR v_word IN SELECT x FROM regexp_split_to_table(v_phrase, '[\s,;:/()\[\]]+') AS x LOOP
        v_clean := regexp_replace(btrim(v_word), '^[^A-Za-z0-9]+|[^A-Za-z0-9]+$', '', 'g');
        v_comp := lower(regexp_replace(v_clean, '[^A-Za-z0-9]', '', 'g'));
        IF length(v_comp) >= 4 AND v_comp ~ '[a-z]' AND v_comp ~ '[0-9]'
           AND v_clean !~* '^(en|iso|din|jis|sae|astm|mil|jaso|api)[0-9]'
           AND v_clean !~* '^[0-9]+[- ]?(speed|seater|seat|door|doors|wd|person|persons|passenger|passengers)$'
           AND NOT (v_comp = ANY (v_engines)) THEN
          v_engines := v_engines || v_comp;
        END IF;
      END LOOP;
    END IF;
    v_sizes := ARRAY[]::text[];
    FOR v_word IN SELECT (regexp_matches(v_phrase, '\m([0-9]+(?:\.[0-9]+)?) ?(?:l|litre|litres|liter|liters)\M', 'gi'))[1] LOOP
      v_sizes := v_sizes || (v_word::numeric)::text;
    END LOOP;
    FOR v_word IN SELECT (regexp_matches(v_phrase, '\m([0-9]{3,5}) ?cc\M', 'gi'))[1] LOOP
      v_sizes := v_sizes || (v_word::numeric / 1000)::text;
    END LOOP;

    IF cardinality(v_conds) = 0 AND cardinality(v_engines) = 0 AND cardinality(v_sizes) = 0 THEN
      CONTINUE;
    END IF;

    IF cardinality(v_conds) >= 2 OR cardinality(v_engines) > 0 OR cardinality(v_sizes) > 0 THEN
      -- More than one thing: only a car that is ALL of them is excluded (item 3). The words inside the phrase are the
      -- phrase's, never this figure's own narrowing words, so they are taken out of the note.
      FOR i IN 1..v_n LOOP
        IF v_pos[i] >= v_start AND v_pos[i] < v_stop THEN
          v_consumed[i] := true;
        END IF;
      END LOOP;
      FOR i IN 1..cardinality(v_conds) LOOP
        v_exc := v_exc || ('c:' || v_conds[i]);
      END LOOP;
      FOR i IN 1..cardinality(v_engines) LOOP
        v_exc := v_exc || ('e:' || v_engines[i]);
      END LOOP;
      FOR i IN 1..cardinality(v_sizes) LOOP
        v_exc := v_exc || ('s:' || v_sizes[i]);
      END LOOP;
    ELSE
      -- One word: it is the base figure's word ("without LSD", "except cold climate specification").
      FOR i IN 1..v_n LOOP
        IF v_pos[i] >= v_start AND v_pos[i] < v_stop AND NOT v_consumed[i] AND NOT v_negated[i] THEN
          v_negated[i] := true;
          EXIT;
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  FOR i IN 1..v_n LOOP
    IF v_consumed[i] THEN
      CONTINUE;
    END IF;
    IF NOT v_use[i] THEN
      v_unusable := v_unusable || v_code[i];
      CONTINUE;
    END IF;
    v_part := (CASE WHEN v_negated[i] THEN '!' ELSE '' END) || v_code[i];
    IF v_fam[i] = 'option' THEN
      v_options := v_options || v_part;
    ELSE
      v_narrows := v_narrows || v_part;
    END IF;
  END LOOP;

  -- A word Roam knows but cannot use on this figure's key: the value waits, and the note names the word(s).
  IF cardinality(v_unusable) > 0 THEN
    RETURN '?' || array_to_string(v_unusable, '+');
  END IF;
  -- "Differential lock and LSD" is one phrase about one part, so that pair is read as the differential lock alone.
  IF cardinality(v_options) = 2
     AND ltrim(v_options[1], '!') = 'diff_lock' AND ltrim(v_options[2], '!') = 'lsd' THEN
    v_options := ARRAY[v_options[1]];
  END IF;
  -- Two option words on one figure: Roam must not pick one (C4c-8).
  IF cardinality(v_options) > 1 THEN
    RETURN '?' || array_to_string(ARRAY(SELECT ltrim(x, '!') FROM unnest(v_options) AS x), '+');
  END IF;
  -- Two narrow words that contradict each other ("A/T … M/T") narrow nothing: the car cannot be both.
  IF v_narrows @> ARRAY['gearbox_automatic'] AND v_narrows @> ARRAY['gearbox_manual'] THEN
    v_narrows := ARRAY(SELECT x FROM unnest(v_narrows) AS x WHERE x NOT LIKE '%gearbox\_%');
  END IF;
  IF v_narrows @> ARRAY['drive_4wd'] AND v_narrows @> ARRAY['drive_2wd'] THEN
    v_narrows := ARRAY(SELECT x FROM unnest(v_narrows) AS x WHERE x NOT LIKE '%drive\_%');
  END IF;
  IF v_narrows @> ARRAY['fuel_diesel'] AND v_narrows @> ARRAY['fuel_gasoline'] THEN
    v_narrows := ARRAY(SELECT x FROM unnest(v_narrows) AS x WHERE x NOT LIKE '%fuel\_%');
  END IF;

  v_part := concat_ws('+', NULLIF(array_to_string(v_narrows, '+'), ''), NULLIF(v_options[1], ''));

  -- Step 5b item 4: the words the list cannot map are the option the page prints, never a reason to wait. They only
  -- become the option when the page named no option word of its own; a "without / except" remark keeps the base meaning.
  IF COALESCE(v_options[1], '') = ''
     AND v_b !~ '\m(except|without|no|not|non)\M'
     AND COALESCE(private.mm_condition_late_words(p_kind, p_key, p_applies_to), '') <> '' THEN
    v_part := concat_ws('+', NULLIF(v_part, ''), 'printed_option');
  END IF;

  -- Step 7 item 3: the "except ..." phrase, for the car-by-car answer below.
  IF cardinality(v_exc) > 0 THEN
    v_part := concat_ws('+', NULLIF(v_part, ''),
                        'exc:' || array_to_string(ARRAY(SELECT DISTINCT x FROM unnest(v_exc) AS x ORDER BY x), '~'));
  END IF;

  RETURN NULLIF(v_part, '');
END;
$function$;

COMMENT ON FUNCTION private.mm_spec_condition_for(text, text, text) IS
  'C4c-1 + Step 5b + Step 7 item 3: the ONE mapping from a printed remark onto the fixed condition list. NULL = no condition (the base figure), code = the option, !code = "without X" (base), ?code = Roam knows the word but not for this key (the value waits), printed_option = the words name an option the list does not record, exc:<tokens> = "except" a phrase of an engine code / a size / several words (decided per car). Mirrored by conditionOf() in packages/vehicle-catalog-core/src/specCondition.ts.';

-- The same mapping, reading a bulb's own printed note too (item 2 of Step 5b). The value is the row's `value` jsonb;
-- every caller that has the row passes it, so a bulb's "12V (gasoline/LPG)" narrows the cars like its label does.
CREATE OR REPLACE FUNCTION private.mm_spec_condition_for(p_kind text, p_key text, p_applies_to text, p_value jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $fn$
BEGIN
  RETURN private.mm_spec_condition_for(p_kind, p_key,
    private.mm_condition_remark(p_kind, p_applies_to, p_value));
END;
$fn$;

COMMENT ON FUNCTION private.mm_spec_condition_for(text, text, text, jsonb) IS
  'Step 5b item 2: the one mapping, reading a bulb''s printed grade note and lamp name as part of its remark.';

-- ---------------------------------------------------------------------------
-- 4. What a word means for one car (items 1 and 3)
-- ---------------------------------------------------------------------------
-- The 4d body, unchanged except that the note is given (never read twice), an `exc:` phrase is answered first, and a
-- part that is not in the fixed list (the `exc:` part) is never read as a condition.
CREATE OR REPLACE FUNCTION private.mm_condition_for_car_note(
  p_note text,
  p_spec_key text,
  p_engine_code text,
  p_displacement numeric,
  p_drivetrain text,
  p_transmission text,
  p_engine_type text,
  p_fuel text
)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
DECLARE
  v_part text;
  v_code text;
  v_family text;
  v_state text;
  v_narrow_option text;
  v_option text;
  v_has_gearbox boolean := false;
BEGIN
  -- Step 7 item 3: "except" a phrase of several things or of an engine code / size. TRUE means the car is definitely
  -- not all of them (the figure is its); FALSE means it is all of them, or the catalogue cannot prove one, so the
  -- figure is not written there.
  IF p_note LIKE '%exc:%' THEN
    FOR v_part IN SELECT x FROM unnest(string_to_array(COALESCE(p_note, ''), '+')) AS x WHERE x LIKE 'exc:%' LOOP
      IF NOT private.mm_condition_exc_keeps_car(substr(v_part, 5), p_engine_code, p_displacement,
                                                p_drivetrain, p_transmission, p_engine_type, p_fuel) THEN
        RETURN '~';
      END IF;
    END LOOP;
  END IF;

  -- A "?" note is a value that waits, and a remark with no condition word names no condition: both fall through to the
  -- clutch-fluid rule below (a clutch figure belongs to the manual cars whether or not the page named a condition).
  IF p_note IS NOT NULL AND left(p_note, 1) <> '?' THEN
  FOREACH v_part IN ARRAY string_to_array(p_note, '+') LOOP
    IF v_part LIKE 'exc:%' THEN
      CONTINUE;
    END IF;
    v_code := ltrim(v_part, '!');
    SELECT c.family INTO v_family FROM public.spec_condition c WHERE c.code = v_code;
    IF v_family IS NULL THEN
      CONTINUE;
    END IF;
    IF v_family = 'option' THEN
      v_option := v_part;
      CONTINUE;
    END IF;
    IF v_code LIKE 'gearbox\_%' THEN
      v_has_gearbox := true;
    END IF;
    v_state := private.mm_condition_state(v_code, p_drivetrain, p_transmission, p_engine_type, p_fuel);
    IF left(v_part, 1) = '!' THEN
      -- Step 7 item 1: "except turbo" on a car recorded NON-turbo is that car's plain figure (the state is other, so the
      -- inversion makes it base). A car whose engine type is blank is unknown, so it still waits.
      v_state := CASE v_state WHEN 'base' THEN 'other' WHEN 'other' THEN 'base' ELSE 'other' END;
    END IF;
    IF v_state = 'other' THEN
      RETURN '~';
    END IF;
    IF v_state = 'option' AND v_narrow_option IS NULL THEN
      v_narrow_option := v_code;
    END IF;
  END LOOP;
  END IF;

  IF v_option IS NOT NULL THEN
    -- "Without / except X" is the car's plain figure (C4c-1); only a plain word makes an option row.
    RETURN CASE WHEN left(v_option, 1) = '!' THEN NULL ELSE v_option END;
  END IF;

  -- C4c-9: a clutch-fluid figure belongs to the cars with a manual gearbox. A manual-only car takes it as its base value,
  -- a car recorded with both gearboxes (or none) takes it under `gearbox_manual`, an automatic-only car is not that
  -- figure's car at all.
  IF NOT v_has_gearbox AND p_spec_key = 'clutch_fluid' THEN
    v_state := private.mm_condition_state('gearbox_manual', p_drivetrain, p_transmission, p_engine_type, p_fuel);
    IF v_state = 'other' THEN
      RETURN '~';
    ELSIF v_state = 'base' THEN
      RETURN NULL;
    ELSE
      RETURN 'gearbox_manual';
    END IF;
  END IF;

  RETURN v_narrow_option;
END;
$function$;

COMMENT ON FUNCTION private.mm_condition_for_car_note(text, text, text, numeric, text, text, text, text) IS
  'C4c-3/C4c-8/C4c-9 + Step 5b + Step 7 item 3: the condition one car stores a note under, given the mapped note. NULL the base value, a code an option row, ~ the figure is not that car''s. Mirrored by conditionForCarState() in specCondition.ts.';

CREATE OR REPLACE FUNCTION private.mm_condition_for_car(
  p_kind text,
  p_key text,
  p_applies_to text,
  p_drivetrain text,
  p_transmission text,
  p_engine_type text,
  p_fuel text,
  p_value jsonb
)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
BEGIN
  -- No car row here, so an engine code or a size cannot be proved: an "except" phrase of that kind waits for the car.
  RETURN private.mm_condition_for_car_note(
    private.mm_spec_condition_for(p_kind, p_key, p_applies_to, p_value),
    private.mm_spec_key_of(p_kind, p_key, p_applies_to),
    NULL, NULL, p_drivetrain, p_transmission, p_engine_type, p_fuel);
END;
$function$;

CREATE OR REPLACE FUNCTION private.mm_condition_for_car(
  p_kind text, p_key text, p_applies_to text, p_drivetrain text, p_transmission text, p_engine_type text, p_fuel text
)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $fn$
BEGIN
  -- The caller has no row value: the remark is the page's own note only (a bulb read this way has no lamp type).
  RETURN private.mm_condition_for_car(p_kind, p_key, p_applies_to, p_drivetrain, p_transmission, p_engine_type, p_fuel,
    NULL::jsonb);
END;
$fn$;

COMMENT ON FUNCTION private.mm_condition_for_car(text, text, text, text, text, text, text, jsonb) IS
  'C4c-3/C4c-8/C4c-9 + Step 5b: the condition one car stores a figure under, from the car''s own coarse words and the value''s own printed note. NULL the base value, a code an option row, ~ the figure is not that car''s. Mirrored by conditionForCarState() in specCondition.ts.';

-- The same answer for a car the caller only has the id of (the decide rule, the approve, the clean-up): the car's own
-- row supplies the engine code and displacement an "except" phrase is proved against.
CREATE OR REPLACE FUNCTION private.mm_condition_for_car_at(
  p_kind text,
  p_key text,
  p_applies_to text,
  p_car_id uuid,
  p_value jsonb
)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path = ''
AS $function$
DECLARE
  v record;
BEGIN
  SELECT vc.drivetrain::text AS dr,
         vc.transmission::text AS tr,
         vc.engine_type::text AS et,
         concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel) AS fuel,
         vc.engine_code::text AS ec,
         vc.engine_displacement_l AS disp
    INTO v
  FROM public.vehicle_catalog vc
  WHERE vc.id = p_car_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN private.mm_condition_for_car_note(
    private.mm_spec_condition_for(p_kind, p_key, p_applies_to, p_value),
    private.mm_spec_key_of(p_kind, p_key, p_applies_to),
    v.ec, v.disp, v.dr, v.tr, v.et, v.fuel);
END;
$function$;

COMMENT ON FUNCTION private.mm_condition_for_car_at(text, text, text, uuid, jsonb) IS
  'Step 7 item 3: one car''s answer from its own catalogue row (engine code and displacement included), so an "except" phrase of several things is answered in one call.';

CREATE OR REPLACE FUNCTION private.mm_spec_condition_of(p_kind text, p_key text, p_applies_to text, p_car_id uuid, p_value jsonb)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path = ''
AS $function$
BEGIN
  RETURN private.mm_condition_for_car_at(p_kind, p_key, p_applies_to, p_car_id, p_value);
END;
$function$;

CREATE OR REPLACE FUNCTION private.mm_spec_condition_of(p_kind text, p_key text, p_applies_to text, p_car_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path = ''
AS $function$
BEGIN
  RETURN private.mm_condition_for_car_at(p_kind, p_key, p_applies_to, p_car_id, NULL::jsonb);
END;
$function$;

COMMENT ON FUNCTION private.mm_spec_condition_of(text, text, text, uuid, jsonb) IS
  'C4c-2/C4c-3/C4c-9 + Step 5b + Step 7: the condition one car stores a figure under, or NULL for its base value, or ~ when the figure is not that car''s at all. The decide rule, the one writer and the clean-up compare per car + key + condition with this, reading the car''s own engine code and displacement.';

REVOKE ALL ON FUNCTION private.mm_condition_boundary_text(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_condition_exc_keeps_car(text, text, numeric, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_condition_for_car_note(text, text, text, numeric, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_condition_for_car_at(text, text, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_condition_boundary_text(text) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_condition_exc_keeps_car(text, text, numeric, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_condition_for_car_note(text, text, text, numeric, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_condition_for_car_at(text, text, text, uuid, jsonb) TO service_role;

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

-- ---------------------------------------------------------------------------
-- 5. Item 5: the car-match extend obeys the words
-- ---------------------------------------------------------------------------
-- maintenance_manual_car_match_extend writes the value through the one writer, which already skips a car the printed
-- words exclude (~) — but then it still added that car to the value's car list. It now refuses such a car before it
-- writes anything, like the newer-edition refusal, and names why. The car-match worker treats that answer as done
-- (the car's figure is simply not this value's), never as a failed try.
CREATE OR REPLACE FUNCTION public.maintenance_manual_car_match_extend(
  p_spec_id uuid,
  p_car_id uuid
)
RETURNS TABLE (written_version_id uuid, target_table text, old_value text, new_value text, changed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  r public.maintenance_manual_spec_row%ROWTYPE;
  m public.maintenance_manual%ROWTYPE;
  v_reason text;
  v_newer text;
  v_car_cond text;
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

  IF r.status <> 'active' THEN
    RAISE EXCEPTION 'only an approved value can reach one more car: this value is %', r.status
      USING HINT = 'A waiting value is placed by the book check screen; this path only extends an approval.';
  END IF;

  -- Already on the car: nothing to do (a retry of a write the worker never saw the answer to lands here).
  IF p_car_id = ANY (r.version_ids) THEN
    RETURN;
  END IF;

  v_reason := public.mm_manual_covers_car(m.id, p_car_id);
  IF v_reason IS NOT NULL THEN
    RAISE EXCEPTION 'this book does not cover that car: %', v_reason
      USING HINT = 'A value can only be written to a car the book is for (its model, its dates, its engine, its market).';
  END IF;

  -- Step 7 item 5: the printed words themselves say whether this figure is the car's. "Except turbo" on a turbo car,
  -- "LSD, FR" on a 4WD car: the value is another car's, so the car never joins the list.
  v_car_cond := private.mm_spec_condition_of(r.kind, r.key, r.applies_to, p_car_id, r.value);
  IF v_car_cond = '~' THEN
    SELECT NULLIF(btrim(concat_ws(' ', vc.drivetrain, vc.transmission)), '') INTO v_car_words
    FROM public.vehicle_catalog vc WHERE vc.id = p_car_id;
    RAISE EXCEPTION 'the words on this value exclude that car: the catalogue records it as %s, so the %s figure is another car''s figure',
      COALESCE(v_car_words, 'a different drive or gearbox'), r.key
      USING HINT = 'A value only reaches the cars its own printed words allow.';
  END IF;

  v_newer := public.mm_newer_edition_value(r.id, p_car_id);
  IF v_newer IS NOT NULL THEN
    RAISE EXCEPTION 'a newer edition already gives this figure for that car: %', v_newer
      USING HINT = 'The newest edition that covers a car wins; this older book stays as evidence.';
  END IF;

  -- The one writer does the writing, so the car gets exactly what approving the value would give it: the same
  -- covers-car check, the same newer-edition rule, the same history. It also writes the row's own state, which is put
  -- back to what the owner approved below. Nothing can be left half-done: this whole function is one transaction.
  -- The actor is the person who approved the reading (a real user, as the row's own column requires); mm.audit_by
  -- makes the history line the worker's, so History never says the approver wrote the car.
  UPDATE public.maintenance_manual_spec_row SET status = 'draft' WHERE id = p_spec_id;

  PERFORM set_config('mm.audit_by', 'car-match: ' || COALESCE(m.title, 'a manual'), true);
  RETURN QUERY
    SELECT w.written_version_id, w.target_table, w.old_value, w.new_value, w.changed
    FROM public.maintenance_manual_spec_approve(p_spec_id, ARRAY[p_car_id], r.verified_by) AS w;
  PERFORM set_config('mm.audit_by', '', true);

  UPDATE public.maintenance_manual_spec_row
  SET status = 'active',
      confidence = r.confidence,
      verified_by = r.verified_by,
      verified_at = r.verified_at,
      version_ids = r.version_ids || ARRAY[p_car_id],
      -- R5-08: the approve call above cleared the rule link (no rule reason was passed). Put back the row's own link,
      -- so "Undo Roam's approvals from this run" still finds a value that later reached one more car, and undoes that
      -- car too (undo walks every history line of the value).
      approved_by_rule = r.approved_by_rule,
      approval_reason = r.approval_reason,
      approval_run_id = r.approval_run_id,
      updated_at = now()
  WHERE id = p_spec_id;
END;
$function$;

COMMENT ON FUNCTION public.maintenance_manual_car_match_extend(uuid, uuid) IS
  'Extends an already-approved manual value to one more car in one transaction: refuses a car the printed words exclude (Step 7 item 5) and a car a newer edition decides for, writes the value as approving does, adds the car to version_ids, keeps status / verified_by / verified_at / confidence and the rule link (R5-08), and records the worker in History.';

REVOKE ALL ON FUNCTION public.maintenance_manual_car_match_extend(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_car_match_extend(uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 6. Item 4's one per-link step: a car taken off a value gets its own history line's "before" back
-- ---------------------------------------------------------------------------
-- The one-time pass that runs this over the live wrong-car links is docs/manuals_step7_wrong_cars_LIVE_apply.sql.
-- Nothing here guesses an old value: a car with no approval line of its own stops the pass with the reason.
--
--   * the car's own audit line ("spec_approve", this value, this car) supplies `before`, the value the car held;
--   * the table that was written decides how it goes back, exactly as mm_decide_undo puts a run back: a catalogue
--     column and its stamp, a named value, an option, a tyre, a bulb;
--   * the car leaves the value's car list; a value with no car left is a draft again (the decide places it afresh);
--   * a history line `manual_wrong_car_removed` says what came off and what went back;
--   * the value's book is marked "decide again" (so another of its figures can reach the car the words allow).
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
          AND s.value = h.after ->> 'value';
      ELSE
        UPDATE public.catalog_spec_value_option s
        SET value = v_before
        WHERE s.spec_key = h.before ->> 'spec_key'
          AND s.vehicle_catalog_id = p_car_id
          AND s.condition_code = h.before ->> 'condition'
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
            INSERT INTO public.vehicle_tyre (vehicle_catalog_id, position, size, pressure_kpa)
            VALUES (p_car_id, v_pos, v_size, v_pressure)
            ON CONFLICT (vehicle_catalog_id, position, size) WHERE condition_code IS NULL DO UPDATE
            SET pressure_kpa = EXCLUDED.pressure_kpa;
          ELSE
            INSERT INTO public.vehicle_tyre (vehicle_catalog_id, position, size, pressure_kpa, condition_code)
            VALUES (p_car_id, v_pos, v_size, v_pressure, v_cond)
            ON CONFLICT (vehicle_catalog_id, position, size, condition_code) WHERE condition_code IS NOT NULL DO UPDATE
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
        AND b.manual_id IS NOT DISTINCT FROM NULLIF(h.after ->> 'manual_id', '')::uuid
        AND COALESCE(b.bulb_ref, '') = COALESCE(h.after ->> 'bulb_ref', '')
    ) THEN
      IF v_before IS NULL THEN
        DELETE FROM public.vehicle_bulb b
        WHERE b.vehicle_catalog_id = p_car_id AND b.position = v_pos;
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
        WHERE b.vehicle_catalog_id = p_car_id AND b.position = v_pos;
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

COMMENT ON FUNCTION private.mm_wrong_car_remove(uuid, uuid, uuid) IS
  'Step 7 item 4: takes one car off an approved value its own printed words exclude, putting back exactly what the car had before (its own approval line''s "before"), removing the car from the value''s list, writing the history line manual_wrong_car_removed and marking the book "decide again". Never guesses an old value.';

REVOKE ALL ON FUNCTION private.mm_wrong_car_remove(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_wrong_car_remove(uuid, uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. Item 6: the one health answer the card reads, now with the wrong-car line
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.mm_health()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  WITH books AS (
    SELECT count(*) FILTER (WHERE m.status = 'waiting_check') AS waiting,
           count(*) FILTER (WHERE m.status = 'checked') AS checked,
           count(*) FILTER (WHERE m.status = 'reading') AS reading
    FROM public.maintenance_manual m
    WHERE m.status <> 'rejected'
  ),
  to_decide AS (
    SELECT count(*) AS n,
           min(b.due_at) AS oldest_at,
           count(*) FILTER (WHERE b.why = 'marked') AS marked,
           count(*) FILTER (WHERE b.why = 'older_rule') AS older_rule
    FROM public.mm_decide_books_self(NULL) b
  ),
  page_counts AS (
    SELECT count(*) FILTER (WHERE j.status = 'failed') AS failed,
           count(*) FILTER (WHERE j.status = 'reading'
                              AND COALESCE(j.started_at, j.lease_until) < now() - interval '30 minutes') AS stuck,
           count(*) FILTER (WHERE j.status = 'queued') AS queued,
           count(*) FILTER (WHERE j.status = 'done' AND COALESCE(j.rows_found, 0) = 0) AS empty,
           count(*) FILTER (WHERE j.status = 'done' AND COALESCE(j.rows_found, 0) = 0
                              AND j.figure_words IS TRUE) AS empty_words,
           count(*) FILTER (WHERE j.status = 'done' AND COALESCE(j.rows_found, 0) = 0
                              AND j.figure_words IS TRUE AND j.empty_reread_at IS NOT NULL) AS maybe_missed
    FROM public.maintenance_manual_page_job j
    JOIN public.maintenance_manual m ON m.id = j.manual_id
    WHERE m.status <> 'rejected'
  ),
  failed_books AS (
    SELECT COALESCE(jsonb_agg(jsonb_build_object('manual_id', f.manual_id, 'title', f.title, 'pages', f.pages)
                              ORDER BY f.pages DESC), '[]'::jsonb) AS list
    FROM (
      SELECT j.manual_id, m.title, count(*) AS pages
      FROM public.maintenance_manual_page_job j
      JOIN public.maintenance_manual m ON m.id = j.manual_id
      WHERE j.status = 'failed' AND m.status <> 'rejected'
      GROUP BY j.manual_id, m.title
      ORDER BY count(*) DESC, j.manual_id
      LIMIT 3
    ) f
  ),
  stuck_books AS (
    SELECT COALESCE(jsonb_agg(jsonb_build_object('manual_id', f.manual_id, 'title', f.title, 'pages', f.pages)
                              ORDER BY f.pages DESC), '[]'::jsonb) AS list
    FROM (
      SELECT j.manual_id, m.title, count(*) AS pages
      FROM public.maintenance_manual_page_job j
      JOIN public.maintenance_manual m ON m.id = j.manual_id
      WHERE j.status = 'reading'
        AND COALESCE(j.started_at, j.lease_until) < now() - interval '30 minutes'
        AND m.status <> 'rejected'
      GROUP BY j.manual_id, m.title
      ORDER BY count(*) DESC, j.manual_id
      LIMIT 3
    ) f
  ),
  beat AS (
    SELECT h.ran_at, h.stopped FROM public.mm_worker_heartbeat h WHERE h.id = 1
  ),
  last_run AS (
    SELECT d.id, d.source, d.started_at, d.finished_at, d.stopped, d.approved, d.waited, d.undone_at
    FROM public.mm_decide_run d
    WHERE d.mode = 'apply'
    ORDER BY d.started_at DESC
    LIMIT 1
  ),
  stalled AS (
    SELECT count(*) AS n FROM public.maintenance_manual_car_match q WHERE q.attempts >= 5
  ),
  caps AS (
    SELECT split_part(k.key, ':', 2) AS provider,
           NULLIF(k.value ->> 'dailyBudgetUSD', '')::numeric AS cap,
           COALESCE((k.value ->> 'hardStop')::boolean, true) AS hard_stop
    FROM public.kv_store_37f42386 k
    WHERE k.key IN ('api_budget:gemini', 'api_budget:deepseek')
  ),
  spend AS (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'provider', s.provider,
             'pages', s.pages,
             'usd', round(s.usd, 4),
             'cap_usd', CASE WHEN s.cap IS NULL OR s.cap <= 0 THEN NULL ELSE s.cap END,
             'hard_stop', COALESCE(s.hard_stop, false)
           ) ORDER BY s.usd DESC, s.provider), '[]'::jsonb) AS list
    FROM (
      SELECT u.provider, u.pages, u.usd, c.cap, c.hard_stop
      FROM public.mm_second_read_spend u
      LEFT JOIN caps c ON c.provider = u.provider
      WHERE u.day = (now() AT TIME ZONE 'UTC')::date
    ) s
  ),
  cnt AS (
    SELECT c.counted_at,
           c.rows_counted,
           c.would_approve,
           c.waiting,
           c.set_aside,
           COALESCE((
             SELECT jsonb_agg(jsonb_build_object('code', t.code, 'values', t.n) ORDER BY t.n DESC)
             FROM (
               SELECT e.key AS code, (e.value::numeric) AS n
               FROM jsonb_each_text(c.by_code) e
               ORDER BY (e.value::numeric) DESC
               LIMIT 3
             ) t
           ), '[]'::jsonb) AS top
    FROM public.mm_decide_count c
    ORDER BY c.counted_at DESC, c.id
    LIMIT 1
  ),
  -- Step 7 item 6: approved values sitting on a car their own printed words exclude. Only a value whose words can
  -- exclude a car is read (a narrowing word, a negation or an "except" phrase), the note is mapped once per value, and
  -- the per-car answer comes from the car's own row. Should be 0 after the wrong-car clean-up.
  wrong_cars AS MATERIALIZED (
    -- The remark is mapped ONCE for every distinct kind / key / remark / value that can exclude a car (523 remarks on
    -- live instead of 3,214 rows), so this line costs the card a fraction of a second. Only a value whose words name a
    -- kind of car (a narrowing word) or say "except / without" can exclude one; an option word never can.
    WITH keys AS MATERIALIZED (
      SELECT DISTINCT r.kind, r.key, r.applies_to, r.value
      FROM public.maintenance_manual_spec_row r
      WHERE r.status = 'active'
        AND (r.applies_to ~* '\m(except|without|non|not|no|4wd|awd|4x4|2wd|fwd|ff|fr|rwd|automatic|manual|cvt|multidrive|a/t|m/t|mt|turbo|diesel|gasoline|petrol|unleaded)\M'
             OR r.key ILIKE '%clutch%')
    ),
    notes AS MATERIALIZED (
      SELECT k.kind, k.key, k.applies_to, k.value,
             private.mm_spec_condition_for(k.kind, k.key, k.applies_to, k.value) AS note
      FROM keys k
    )
    SELECT count(*) AS n
    FROM public.maintenance_manual_spec_row s
    JOIN notes x
      ON x.kind = s.kind
     AND x.key = s.key
     AND x.applies_to IS NOT DISTINCT FROM s.applies_to
     AND x.value IS NOT DISTINCT FROM s.value
    CROSS JOIN LATERAL unnest(s.version_ids) AS c(car_id)
    JOIN public.vehicle_catalog vc ON vc.id = c.car_id
    WHERE s.status = 'active'
      AND (x.note ~ '(^|\+)(!?)(drive_|gearbox_|turbo|fuel_)|(^|\+)exc:'
           OR private.mm_spec_key_of(s.kind, s.key, s.applies_to) = 'clutch_fluid')
      AND private.mm_condition_for_car_note(
            x.note, private.mm_spec_key_of(s.kind, s.key, s.applies_to),
            vc.engine_code::text, vc.engine_displacement_l,
            vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
            concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel)) = '~'
  )
  SELECT jsonb_build_object(
    'generated_at', now(),
    'books', jsonb_build_object(
      'waiting', COALESCE((SELECT b.waiting FROM books b), 0),
      'checked', COALESCE((SELECT b.checked FROM books b), 0),
      'reading', COALESCE((SELECT b.reading FROM books b), 0)
    ),
    'to_decide', jsonb_build_object(
      'count', COALESCE((SELECT t.n FROM to_decide t), 0),
      'oldest_at', (SELECT t.oldest_at FROM to_decide t),
      'marked', COALESCE((SELECT t.marked FROM to_decide t), 0),
      'older_rule', COALESCE((SELECT t.older_rule FROM to_decide t), 0)
    ),
    'pages', jsonb_build_object(
      'failed', COALESCE((SELECT p.failed FROM page_counts p), 0),
      'stuck', COALESCE((SELECT p.stuck FROM page_counts p), 0),
      'queued', COALESCE((SELECT p.queued FROM page_counts p), 0),
      'empty', COALESCE((SELECT p.empty FROM page_counts p), 0),
      'empty_with_figure_words', COALESCE((SELECT p.empty_words FROM page_counts p), 0),
      'maybe_missed', COALESCE((SELECT p.maybe_missed FROM page_counts p), 0),
      'failed_books', (SELECT f.list FROM failed_books f),
      'stuck_books', (SELECT f.list FROM stuck_books f)
    ),
    'worker', jsonb_build_object(
      'last_ran_at', (SELECT b.ran_at FROM beat b),
      'stopped', (SELECT b.stopped FROM beat b)
    ),
    'last_run', (
      SELECT jsonb_build_object(
        'id', r.id, 'source', r.source, 'started_at', r.started_at, 'finished_at', r.finished_at,
        'stopped', r.stopped, 'approved', r.approved, 'waited', r.waited, 'undone_at', r.undone_at)
      FROM last_run r
    ),
    'car_match_stalled', COALESCE((SELECT s.n FROM stalled s), 0),
    'wrong_car', COALESCE((SELECT w.n FROM wrong_cars w), 0),
    'second_read', (SELECT s.list FROM spend s),
    'count', (
      SELECT jsonb_build_object(
        'at', c.counted_at, 'rows', c.rows_counted, 'would_approve', c.would_approve,
        'waiting', c.waiting, 'set_aside', c.set_aside, 'top', c.top)
      FROM cnt c
    )
  );
$fn$;

COMMENT ON FUNCTION public.mm_health() IS
  'Step 6 item 3 + Step 7 item 6: every number the car library''s health card shows, in one read-only answer — including wrong_car, the approved values sitting on a car their own printed words exclude (0 after the Step 7 clean-up). No row sums anywhere else, no walk, no model call.';

REVOKE ALL ON FUNCTION public.mm_health() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_health() TO service_role;

-- ---------------------------------------------------------------------------
-- 8. Item 3's rule change: every book is decided again under the new reading
-- ---------------------------------------------------------------------------
-- Step 6's worker decides the books marked "an older rule" by itself, three a minute, so the library re-reads the new
-- rule with no button press.
INSERT INTO public.mm_decide_rule_change (note)
VALUES ('Step 7: turbo can be "no", and "except / without" reads only its own phrase (an engine code, a size, or a list of things)');

NOTIFY pgrst, 'reload schema';


INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261204184452', 'mm_step7_wrong_cars') ON CONFLICT (version) DO NOTHING;
