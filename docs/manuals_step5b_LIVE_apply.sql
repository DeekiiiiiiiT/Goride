-- Step 5b (docs/manuals-self-running-audit.md §5 "Step 5b", items 1-7), 4 Dec 2026.
--
-- The owner's rule: THE MAKER'S BOOK IS THE ONLY SOURCE OF TRUTH. A value waits only because the page may have been read
-- wrong or because it is unclear which car it is for — never because Roam doubts the maker. Step 5b stops the biggest
-- remaining cause of waiting: 761 values named a word Roam's condition list did not know ("With rear wiper", "Long van,
-- Just Low", "Dynamic Torque Control 4WD", "with LSD, wide body"), and 340 more were the two figures a book then printed
-- for one car. Here is what changes:
--
--   * item 1 — an EMPTY engine_type is filled from public.engine_family's own fuel when the car's engine code names one
--     family exactly (dashes and case ignored). Stamped engine_type_source = 'engine_family', evidence = the family code,
--     logged in dominion_audit_log. An owner's or a book's value is never overwritten, and the code alone never says
--     diesel (public.mm_car_engine_type_set now takes the source; 'engine_family' joins its allowed sources).
--   * item 2 — a bulb's own printed note (its `grade_note` / `printed_name`, "12V (gasoline/LPG)", "24V (diesel)",
--     "halogen", "LED", "discharge") is read exactly like the row's `applies_to`: the fuel word narrows the cars and a new
--     option `lamp_type` keeps the lamp type. Two rows of one lamp that read the same after that are ONE value: the second
--     is set aside as a duplicate naming the first (`set_aside_kind = 'duplicate'`), never approved twice.
--   * item 3 — an `option` word is an option on ANY key. "With rear wiper" printed on a tyre pressure, "LSD equipped" on a
--     gearbox figure: the figure is kept as that option instead of waiting. Narrowing words (2WD / 4WD / gearbox / turbo /
--     fuel) keep narrowing exactly as before.
--   * item 4 — a word the list cannot map to a car field (a body, a grade, a load, a frame, a payload, a tyre type, a piece
--     of equipment) is the OPTION the page prints, not a reason to wait: the value goes on every car the rest of the remark
--     places, under a new option `printed_option`, with the printed words kept beside it. A narrowing word in the same
--     remark still narrows first ("Long van, FR, Just Low, full load" → the FR cars, option full_load). The plain car
--     column (`vehicle_catalog.*_capacity*`) and its catalog_spec_value stamp are written only from a value with no option
--     words, so an option can never become a car's own figure. A "without / except" remark keeps waiting: which cars lack
--     the thing is not proved, so the car is unclear (rule 1).
--   * item 5 — the position word a tyre row's label repeats from its own key ("Front" on tyre:front, "Rear, normal" on
--     tyre:rear) is dropped before any other word is read: the key already says which wheel the figure is for.
--   * item 6 — two figures for one key that read the same after items 2-5 are one value (item 2's duplicate); two figures
--     under DIFFERENT options are both kept, as they already were.
--   * item 7 — private.mm_spec_condition_for and packages/vehicle-catalog-core/src/specCondition.ts stay in step (same
--     branches, same order), and one public.mm_decide_rule_change row makes the walk decide every book again.
--
-- Nothing here reads the ledger, and nothing here is applied to a car without a proof. Everything that writes is a
-- per-row helper with `SET search_path = ''`; every write is logged in dominion_audit_log.
--
-- Paste copy (with the logbook line): docs/manuals_step5b_LIVE_apply.sql. One-time data pass:
-- docs/manuals_step5b_data_LIVE_apply.sql. Check file: supabase/tests/mm_step5b_CHECK.sql.
--
-- ---------------------------------------------------------------------------
-- 1. The condition list: two new options, and an option word on any key (items 2-4)
-- ---------------------------------------------------------------------------
-- `lamp_type` is the lamp type a bulb table prints beside its wattage; `printed_option` is the option the page names in
-- its own words, when those words are not a condition Roam records. Both are `option`: the figure is kept beside the
-- car's plain one, never instead of it.
INSERT INTO public.spec_condition (code, name, family, keys, sort, word) VALUES
  ('lamp_type', 'Lamp type (halogen / LED / discharge)', 'option', ARRAY['*'], 35, 'lamp-type'),
  ('printed_option', 'The option the page prints by name', 'option', ARRAY['*'], 65, 'printed-option')
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name, family = EXCLUDED.family, keys = EXCLUDED.keys, sort = EXCLUDED.sort, word = EXCLUDED.word;

-- Step 5b item 3: an option word is an option on any key the book prints it on. Before, a rear wiper was only a washer
-- option and an LSD only a differential one, so the same word on a tyre or a gearbox figure made the value wait (108
-- values on 4 Dec: "With / without rear wiper" on tyre and fuel-tank figures, "LSD" on gearbox figures).
UPDATE public.spec_condition
SET keys = ARRAY['*']
WHERE family = 'option'
  AND keys IS DISTINCT FROM ARRAY['*'];

COMMENT ON COLUMN public.spec_condition.keys IS
  'The spec keys this condition may qualify: "*" = any key, "tyre" = a tyre row, "differential*" = every differential key, else the exact key. Step 5b: every option carries "*", because an option word is an option on any key the book prints it on.';
COMMENT ON TABLE public.spec_condition IS
  'The fixed list of conditions a printed figure can be the option of (C4c-1, Step 5b). One code per real condition; the words that map to it live in private.mm_condition_word_rules. Dominion shows the name under the base figure and on the check screen.';

-- ---------------------------------------------------------------------------
-- 2. The one list of word rules, in one place (item 7)
-- ---------------------------------------------------------------------------
-- The same fixed order as CONDITION_WORD_RULES in packages/vehicle-catalog-core/src/specCondition.ts. The mapping reads
-- them in this order, and the leftover check below takes them out in the same order, so the two can never drift apart.
CREATE OR REPLACE FUNCTION private.mm_condition_word_rules()
RETURNS TABLE (pri integer, code text, pat text)
LANGUAGE sql
IMMUTABLE
AS $fn$
  -- The same fixed order as CONDITION_WORD_RULES in packages/vehicle-catalog-core/src/specCondition.ts.
  SELECT * FROM (VALUES
    (1, 'cold_climate', '\m(cold ?climate|cold ?region|cold ?area|cold ?weather|cold ?spec)( specification)?( vehicles?)?\M|寒冷地(仕様|対策)|コールド(ディストリクト|エリア)(仕様)?'),
    (2, 'rear_heater', '\mrear (heater|a c|air conditioner|air conditioning|auto air conditioner|auto air conditioning|automatic air conditioner|automatic air conditioning|cooler)\M|\mrear heater\M|リアヒーター|後席エアコン|リアエアコン|リアオートエアコン'),
    (3, 'rear_wiper', '\mrear (window )?wiper\M|リヤワイパー|リアワイパー|後方ワイパー'),
    -- Step 5b item 2: the lamp type a bulb table prints beside its figure.
    (4, 'lamp_type', '\mhalogen\M|\mled\M|\mdischarge\M|\mhid\M|\mxenon\M|ハロゲン|キセノン|放電灯'),
    (5, 'diff_lock', '\mdifferential lock\M|\mdiff lock\M|デフロック|差動(装置)?ロック'),
    (6, 'lsd', '\mlsd\M|limited slip differential|torque ?sensing lsd'),
    (7, 'full_load', '\mfull ?load(ed)?\M|\mfully loaded\M|\mladen\M'),
    -- C4c-8: the lookahead keeps "rear automatic air conditioning" a rear-heater word, not a gearbox word, even when both
    -- words are carried in the same note (a bare "automatic" IS the gearbox: "1NZ-FE, automatic").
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
  'Step 5b: the printed words the one condition mapping reads, in the order it reads them. Mirrored by CONDITION_WORD_RULES in packages/vehicle-catalog-core/src/specCondition.ts.';

REVOKE ALL ON FUNCTION private.mm_condition_word_rules() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_condition_word_rules() TO service_role;

-- ---------------------------------------------------------------------------
-- 3. The remark a bulb is read by, and the position word a tyre repeats (items 2 and 5)
-- ---------------------------------------------------------------------------
-- Step 5b item 2: a bulb's own printed note is part of its remark. The book prints one lamp per system ("12V
-- (gasoline/LPG)", "24V (diesel)") and per lamp type (halogen / LED / discharge), so those words narrow the cars and name
-- the lamp's option exactly like the row's label does. Mirrors placingRemark() in manual_placement.ts: one printed phrase
-- once.
CREATE OR REPLACE FUNCTION private.mm_condition_remark(p_kind text, p_applies_to text, p_value jsonb)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $fn$
DECLARE
  v_out text := NULLIF(btrim(COALESCE(p_applies_to, '')), '');
  v_grade text;
  v_name text;
BEGIN
  IF p_kind IS DISTINCT FROM 'bulb' OR p_value IS NULL THEN
    RETURN NULLIF(btrim(COALESCE(p_applies_to, '')), '');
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
  RETURN v_out;
END;
$fn$;

COMMENT ON FUNCTION private.mm_condition_remark(text, text, jsonb) IS
  'Step 5b item 2: the remark a value is read by — the page''s own note, plus a bulb''s printed grade note and printed lamp name. Mirrors placingRemark() in manual_placement.ts.';

-- Step 5b item 5: the position word a tyre row's label repeats from its own key ("Front" on tyre:front, "Rear, normal" on
-- tyre:rear) names the row, never a car: it is dropped before any other word is read. Mirrors withoutOwnTyrePosition()
-- and withoutTyrePositionWord() in the edge.
CREATE OR REPLACE FUNCTION private.mm_without_tyre_position(p_kind text, p_key text, p_text text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $fn$
DECLARE
  v_key text := lower(btrim(COALESCE(p_key, '')));
BEGIN
  IF p_kind IS DISTINCT FROM 'tyre' OR v_key NOT IN ('front', 'rear', 'spare') THEN
    RETURN p_text;
  END IF;
  RETURN NULLIF(btrim(regexp_replace(
           regexp_replace(COALESCE(p_text, ''), '(^|[\s,(/])' || v_key || '($|[\s,)/])', ' ', 'gi'),
           '^[\s,;]+|[\s,;]+$|[\s]+', ' ', 'g')), '');
END;
$fn$;

-- The mapped text: lower case, punctuation to spaces, one space each side. The same translate list as conditionText() in
-- specCondition.ts (the degree and per-cent signs included, so "-35°C" and "50%" never look like words).
CREATE OR REPLACE FUNCTION private.mm_condition_flat_text(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $fn$
  SELECT ' ' || btrim(regexp_replace(
           translate(lower(COALESCE(p_text, '')),
                     '—–‐‑−-_(),/+&.:;''’"“”（）[]{}°%',
                     repeat(' ', 44)),
           '\s+', ' ', 'g')) || ' ';
$fn$;

-- ---------------------------------------------------------------------------
-- 4. Item 4: the words a remark prints that name no car field (the option the page prints)
-- ---------------------------------------------------------------------------
-- The same words as CONDITION_IGNORED_WORDS in packages/vehicle-catalog-core/src/specCondition.ts: a part of the car, a
-- figure and its unit, where on the car a part is, an engine code's two halves, a market, a fuel or car kind the
-- placement rule reads on its own, a printed number, and the book's own Japanese filler. A word that is NOT here and is
-- not a condition word is the page's own name for the option.
CREATE OR REPLACE FUNCTION private.mm_condition_ignored_word(p_word text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $fn$
DECLARE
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
-- 352 words
BEGIN
  RETURN p_word = ANY (v_ignored);
END;
$fn$;

-- What a remark leaves after every word the rule can read has been taken out. Empty means the remark names only the car
-- it is for (or nothing at all), so the figure is not an option of the car by its wording.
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
      IF v_next ~ '^[a-z]{1,4}$' AND NOT private.mm_condition_ignored_word(v_next) THEN
        v_i := v_i + 2;
      ELSE
        v_i := v_i + 1;
      END IF;
      CONTINUE;
    END IF;
    IF NOT private.mm_condition_ignored_word(v_word) THEN
      v_late := v_late || v_word;
    END IF;
    v_i := v_i + 1;
  END LOOP;
  RETURN array_to_string(v_late, ' ');
END;
$fn$;

COMMENT ON FUNCTION private.mm_condition_late_words(text, text, text) IS
  'Step 5b item 4: the words a remark prints that name no car field (a body, a grade, a load, a tyre type, equipment). Mirrored by conditionLateWords() in specCondition.ts.';

REVOKE ALL ON FUNCTION private.mm_condition_remark(text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_without_tyre_position(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_condition_flat_text(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_condition_ignored_word(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_condition_late_words(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_condition_remark(text, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_without_tyre_position(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_condition_flat_text(text) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_condition_ignored_word(text) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_condition_late_words(text, text, text) TO service_role;

-- ---------------------------------------------------------------------------
-- 5. The one mapping, rewritten (items 2-5)
-- ---------------------------------------------------------------------------
-- The same answer as C4c-1 and C4c-8, with Step 5b's four additions:
--
--   NULL              no condition word, or only "without X" words (the base figure)
--   'code'            this figure is that option
--   'a+b'             two words on one figure: the narrowing words first, then the one option word
--   '?code' / '?a+b'  the value waits: Roam knows the word but cannot use it on this figure's key, or the remark names
--                     two option words and Roam must not pick one
--   '!code'           the page said "without / except": that word is the base figure (a narrow word is inverted)
--
-- Step 5b: the lamp type is a word like any other (item 2); the tyre row's own position word is dropped (item 5); and the
-- words left over that name no car field make the figure `printed_option` (item 4), unless the page named an option word
-- of its own or said "without / except" one.
CREATE OR REPLACE FUNCTION private.mm_spec_condition_for(p_kind text, p_key text, p_applies_to text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
DECLARE
  v_p text;
  r record;
  v_unusable text[] := ARRAY[]::text[];
  v_options text[] := ARRAY[]::text[];
  v_narrows text[] := ARRAY[]::text[];
  v_part text;
BEGIN
  v_p := private.mm_condition_flat_text(private.mm_without_tyre_position(p_kind, p_key, p_applies_to));
  IF btrim(v_p) = '' THEN
    RETURN NULL;
  END IF;

  FOR r IN
    WITH found AS (
      SELECT h.pri, h.code, regexp_instr(v_p, h.pat) AS pos
      FROM private.mm_condition_word_rules() h
      WHERE regexp_instr(v_p, h.pat) > 0
    ),
    neg AS (
      -- Every "without / except / no / not / non" with the position just after it.
      SELECT x.pos AS s, x.pos + length(x.word) AS e
      FROM (
        SELECT regexp_instr(v_p, '\m(except|without|no|not|non)\M', 1, g.i::integer) AS pos,
               (regexp_match(substr(v_p, regexp_instr(v_p, '\m(except|without|no|not|non)\M', 1, g.i::integer)),
                             '^\m(except|without|no|not|non)\M'))[1] AS word
        FROM generate_series(1, (SELECT count(*) FROM regexp_matches(v_p, '\m(except|without|no|not|non)\M', 'g'))) AS g(i)
      ) x
      WHERE x.pos > 0 AND x.word IS NOT NULL
    )
    SELECT f.pri, f.code, f.pos, sc.family,
           private.mm_condition_qualifies(f.code, p_kind, p_key) AS usable,
           -- One negation belongs to the CLOSEST word after it (at most three words between), never across another
           -- word: "without rear heater, A/T" negates the rear heater and leaves the A/T word alone.
           EXISTS (
             SELECT 1 FROM neg n
             WHERE n.e <= f.pos
               AND (SELECT count(*) FROM regexp_matches(substr(v_p, n.e, f.pos - n.e), '[a-z0-9]+', 'g')) <= 3
               AND NOT EXISTS (SELECT 1 FROM found f2 WHERE f2.pos > n.e AND f2.pos < f.pos)
           ) AS negated
    FROM found f
    JOIN public.spec_condition sc ON sc.code = f.code
    ORDER BY f.pri
  LOOP
    IF NOT r.usable THEN
      v_unusable := v_unusable || r.code;
      CONTINUE;
    END IF;
    IF r.family = 'option' THEN
      v_options := v_options || ((CASE WHEN r.negated THEN '!' ELSE '' END) || r.code);
    ELSE
      v_narrows := v_narrows || ((CASE WHEN r.negated THEN '!' ELSE '' END) || r.code);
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
  -- become the option when the page named no option word of its own; a "without / except" remark keeps the base meaning
  -- (and its placement rule keeps waiting on it: which cars lack the thing is not proved).
  IF COALESCE(v_options[1], '') = ''
     AND v_p !~ '\m(except|without|no|not|non)\M'
     AND COALESCE(private.mm_condition_late_words(p_kind, p_key, p_applies_to), '') <> '' THEN
    v_part := concat_ws('+', NULLIF(v_part, ''), 'printed_option');
  END IF;

  RETURN NULLIF(v_part, '');
END;
$function$;

COMMENT ON FUNCTION private.mm_spec_condition_for(text, text, text) IS
  'C4c-1 + Step 5b: the ONE mapping from a printed remark onto the fixed condition list. NULL = no condition (the base figure), code = the option, !code = "without X" (base), ?code = Roam knows the word but not for this key (the value waits), printed_option = the words name an option the list does not record. Mirrored by conditionOf() in packages/vehicle-catalog-core/src/specCondition.ts.';

-- The same mapping, reading a bulb's own printed note too (item 2). The value is the row's `value` jsonb; every caller that
-- has the row passes it, so a bulb's "12V (gasoline/LPG)" narrows the cars like its label does.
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
-- 6. What a word means for one car — now with the bulb's note (items 2 and 3)
-- ---------------------------------------------------------------------------
-- The 4d body, unchanged except that the note it starts from is the value's own remark.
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
DECLARE
  v_note text;
  v_part text;
  v_code text;
  v_family text;
  v_state text;
  v_narrow_option text;
  v_option text;
  v_has_gearbox boolean := false;
BEGIN
  v_note := private.mm_spec_condition_for(p_kind, p_key, p_applies_to, p_value);
  -- A "?" note is a value that waits, and a remark with no condition word names no condition: both fall through to the
  -- clutch-fluid rule below (a clutch figure belongs to the manual cars whether or not the page named a condition).
  IF v_note IS NOT NULL AND left(v_note, 1) <> '?' THEN
  FOREACH v_part IN ARRAY string_to_array(v_note, '+') LOOP
    v_code := ltrim(v_part, '!');
    SELECT c.family INTO v_family FROM public.spec_condition c WHERE c.code = v_code;
    IF v_family = 'option' THEN
      v_option := v_part;
      CONTINUE;
    END IF;
    IF v_code LIKE 'gearbox\_%' THEN
      v_has_gearbox := true;
    END IF;
    v_state := private.mm_condition_state(v_code, p_drivetrain, p_transmission, p_engine_type, p_fuel);
    IF left(v_part, 1) = '!' THEN
      -- "except turbo" on a car the catalogue never says is turbo is not proved either: the option slot names the kind,
      -- so it cannot hold the opposite figure. The value waits for that car instead of being guessed.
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
  IF NOT v_has_gearbox
     AND private.mm_spec_key_of(p_kind, p_key, p_applies_to) = 'clutch_fluid' THEN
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
  'C4c-3/C4c-8/C4c-9 + Step 5b: the condition one car stores a figure under, from the car''s own row and the value''s own printed note. NULL the base value, a code an option row, ~ the figure is not that car''s. Mirrored by conditionForCarState() in specCondition.ts.';

-- The wrapper keeps its 4c signature (kind, key, remark, car) and answers the same encoded text; the Step 5b overload
-- takes the row's value so a bulb's note is read.
CREATE OR REPLACE FUNCTION private.mm_spec_condition_of(p_kind text, p_key text, p_applies_to text, p_car_id uuid, p_value jsonb)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
AS $function$
DECLARE
  v text;
BEGIN
  SELECT private.mm_condition_for_car(
           p_kind, p_key, p_applies_to,
           vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
           concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel),
           p_value)
    INTO v
  FROM public.vehicle_catalog vc
  WHERE vc.id OPERATOR(pg_catalog.=) p_car_id;
  RETURN v;
END;
$function$;

CREATE OR REPLACE FUNCTION private.mm_spec_condition_of(p_kind text, p_key text, p_applies_to text, p_car_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
AS $function$
BEGIN
  RETURN private.mm_spec_condition_of(p_kind, p_key, p_applies_to, p_car_id, NULL::jsonb);
END;
$function$;

COMMENT ON FUNCTION private.mm_spec_condition_of(text, text, text, uuid, jsonb) IS
  'C4c-2/C4c-3/C4c-9 + Step 5b: the condition one car stores a figure under, or NULL for its base value, or ~ when the figure is not that car''s at all. The decide rule compares per car + key + condition with this, reading a bulb''s printed note.';

REVOKE ALL ON FUNCTION private.mm_spec_condition_for(text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_condition_for_car(text, text, text, text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_spec_condition_of(text, text, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_spec_condition_for(text, text, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_condition_for_car(text, text, text, text, text, text, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_spec_condition_of(text, text, text, uuid, jsonb) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. The decide rule: the same value is read with the bulb's note, and two words for one lamp are one value (item 2)
-- ---------------------------------------------------------------------------
-- The 4e walk, unchanged in every branch and in the same order, with three Step 5b changes:
--   * every per-value and per-car condition is worked out from the row's own value, so a bulb's "12V (gasoline/LPG)" and
--     "24V (diesel)" narrow the cars (item 2);
--   * two rows of one lamp that read the same after that (same position, same condition, same figure) are ONE value: the
--     later row is set aside as a duplicate naming the earlier one, never approved a second time (item 2);
--   * nothing else moves: the maker's book is still the truth, and the range is still information only.
CREATE OR REPLACE FUNCTION public.mm_decide_classify(p_manual_id uuid DEFAULT NULL::uuid, p_spec_id uuid DEFAULT NULL::uuid, p_after uuid DEFAULT NULL::uuid, p_limit integer DEFAULT NULL::integer)
 RETURNS TABLE(spec_row_id uuid, manual_id uuid, kind text, spec_key text, value_text text, evidence_page integer, verdict text, test text, code text, needs_second_read boolean, set_aside boolean)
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
                          ELSE private.mm_condition_for_car(c.kind, c.key, c.applies_to,
                                 vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
                                 concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel), c.value)
                        END
                 FROM unnest(c.version_ids) v
                 JOIN public.vehicle_catalog vc ON vc.id = v
                 ORDER BY v) AS car_conds
    FROM checked c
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
  -- Claude R4d-05: every proved value meets the other values on its own cars in ONE hash join (kind, key, car), never
  -- one scan of every claim per value. Same three tests as before, same answers.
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
    WHERE p.proved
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
  proved_cars AS (
    SELECT p.id, p.version_ids, p.kind, p.spec_key, p.manual_id, p.core, p.tyre_size, p.tyre_pressure, c AS car
    FROM proved p, unnest(p.version_ids) AS c
    WHERE p.proved
  ),
  newer AS (
    SELECT pc.id AS row_id,
           bool_or(ne.title IS NOT NULL) AS newer_edition,
           COALESCE(bool_and(ne.title IS NOT NULL), false) AS set_aside
    FROM proved_cars pc
    -- Claude R4d-05: a newer edition can only set a value aside for a car when a newer edition of the same market prints
    -- a DIFFERENT value for that car, key and condition. Only those cars ask the full edition question.
    CROSS JOIN LATERAL (
      SELECT CASE
               WHEN pc.kind NOT IN ('fluid', 'fuel', 'battery', 'tyre', 'bulb')
                    OR (pc.id, pc.car) IN (SELECT dv.row_id, dv.car FROM differs dv)
                 THEN public.mm_decide_newer_edition(pc.id, pc.car)
             END AS title) ne
    GROUP BY pc.id
  ),
  flags AS (
    SELECT p.*,
           COALESCE(n.newer_edition, false) AS newer_edition,
           COALESCE(n.set_aside, false) AS set_aside,
           ld.first_id AS duplicate_of,
           f.*
    FROM proved p
    LEFT JOIN newer n ON n.row_id = p.id
    LEFT JOIN pairs pr ON pr.row_id = p.id
    LEFT JOIN lamp_dupes ld ON ld.row_id = p.id
    LEFT JOIN LATERAL (
      SELECT
        COALESCE(pr.clash_same_book, false) AS clash_same_book,
        COALESCE(pr.clash_other_book, false) AS clash_other_book,
        COALESCE(pr.agrees_other_book, false) AS agrees_other_book,
        EXISTS (
          SELECT 1
          FROM unnest(p.version_ids) AS c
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
        WHEN f.newer_edition THEN 'newer_edition'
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
         ((d.code = 'newer_edition' AND d.set_aside) OR d.code = 'duplicate_row') AS set_aside
  FROM decided d
  ORDER BY d.id;
$function$;

COMMENT ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) IS
  'The decide rule (Step 3, 4a-4e, 5b): one answer per waiting value. Step 5b reads a bulb''s printed note, and sets a lamp''s duplicate row aside instead of approving it twice.';

REVOKE ALL ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) TO service_role;

-- The reason a value is set aside is a fixed type, not only a sentence (mm_car_matches_books.sql). Step 5b adds the
-- duplicate lamp.
ALTER TABLE public.maintenance_manual_spec_row DROP CONSTRAINT IF EXISTS maintenance_manual_spec_row_set_aside_kind_check;
ALTER TABLE public.maintenance_manual_spec_row
  ADD CONSTRAINT maintenance_manual_spec_row_set_aside_kind_check
  CHECK (set_aside_kind IS NULL OR set_aside_kind IN ('no_car', 'newer_edition', 'not_printed', 'duplicate', 'other'));

COMMENT ON COLUMN public.maintenance_manual_spec_row.set_aside_kind IS
  'Why a value is set aside, as a fixed type: no_car, newer_edition, not_printed, duplicate (Step 5b: the same lamp, the same words and the same figure as an earlier row of this book), other.';

-- ---------------------------------------------------------------------------
-- 8. One book decided in one transaction: a duplicate lamp is set aside, not approved a second time (item 2)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.mm_decide_apply_book(
  p_run_id uuid,
  p_manual_id uuid,
  p_max_rows integer DEFAULT 500,
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS TABLE (approved integer, waited integer, second_reads_needed integer, truncated boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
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
  v_seen integer := 0;
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_max_rows, 500), 5000));
  v_cut boolean := false;
BEGIN
  FOR v_row IN
    SELECT c.spec_row_id, c.verdict, c.test, c.code, c.set_aside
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

    IF v_row.verdict = 'approve' THEN
      SELECT s.version_ids INTO v_ids
      FROM public.maintenance_manual_spec_row s WHERE s.id = v_row.spec_row_id;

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
      -- G8-3: a newer edition decides for EVERY car this value claims, so the value is set aside there. It is kept
      -- (still a draft, still visible) and the screen shows its reason with both books named.
      IF v_row.code = 'newer_edition' AND COALESCE(v_row.set_aside, false) THEN
        UPDATE public.maintenance_manual_spec_row s
        SET set_aside_kind = 'newer_edition',
            updated_at = now()
        WHERE s.id = v_row.spec_row_id
          AND s.status = 'draft'
          AND s.set_aside_kind IS DISTINCT FROM 'newer_edition';
      END IF;
      -- Step 5b item 2: the same lamp, the same words and the same figure as an earlier row of this book are ONE value.
      -- The earlier row keeps it; this one is set aside as a duplicate and is never approved twice.
      IF v_row.code = 'duplicate_row' AND COALESCE(v_row.set_aside, false) THEN
        UPDATE public.maintenance_manual_spec_row s
        SET set_aside_kind = 'duplicate',
            updated_at = now()
        WHERE s.id = v_row.spec_row_id
          AND s.status = 'draft'
          AND s.set_aside_kind IS DISTINCT FROM 'duplicate';
      END IF;
      v_waited := v_waited + 1;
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
  END IF;

  approved := v_approved;
  waited := v_waited;
  second_reads_needed := v_needed;
  truncated := v_cut OR (v_seen >= v_limit);
  RETURN NEXT;
END;
$fn$;

REVOKE ALL ON FUNCTION private.mm_decide_apply_book(uuid, uuid, integer, uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 9. The plain sentence a person reads for one value (item 2: the duplicate lamp)
-- ---------------------------------------------------------------------------
-- The same answer as public.mm_decide_classify, asked about one row, plus the words a person reads. Step 5b adds the
-- duplicate-lamp sentence and reads a bulb's own printed note when it names the condition.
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
  ELSIF c.code = 'second_read_disagrees' THEN
    reason := format('The other reader read %s on the same page; this value is %s.',
                     COALESCE(NULLIF(r.second_read ->> 'value', ''), 'nothing'), c.value_text);
  ELSE
    reason := format('This value waits for a person (%s).', COALESCE(c.code, 'unknown'));
  END IF;

  RETURN NEXT;
END;
$function$;

COMMENT ON FUNCTION public.mm_decide_spec_row(uuid) IS
  'The plain sentence a person reads for one waiting value (mm_decide_classify + the words). Step 5b adds the duplicate lamp sentence.';

REVOKE ALL ON FUNCTION public.mm_decide_spec_row(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_spec_row(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 10. Item 1: the fuel an engine family already proves, for a car with no engine_type
-- ---------------------------------------------------------------------------
-- The filled value is a PROOF, so it says how it was set: 'engine_family' joins the sources 5a allowed. An owner's answer
-- and a book's own row keep their value; the engine code alone never says diesel.
ALTER TABLE public.vehicle_catalog DROP CONSTRAINT IF EXISTS vehicle_catalog_engine_type_source_check;
ALTER TABLE public.vehicle_catalog
  ADD CONSTRAINT vehicle_catalog_engine_type_source_check
  CHECK (engine_type_source IS NULL OR engine_type_source IN ('manual', 'owner', 'import', 'engine_family'));

COMMENT ON COLUMN public.vehicle_catalog.engine_type_source IS
  'How engine_type was set: manual (a maker''s book row printed the engine code AND its fuel), engine_family (Step 5b: public.engine_family.fuel_type for the car''s exact engine code), owner, or import. NULL = never proven.';

-- The one writer, now told which proof it is writing. Everything else about it is Step 5a's: an EMPTY engine_type only,
-- an owner's answer never touched, one before/after row in dominion_audit_log, and the car queued so its book's waiting
-- values are placed again.
DROP FUNCTION IF EXISTS public.mm_car_engine_type_set(uuid, text, text, uuid, uuid);

CREATE OR REPLACE FUNCTION public.mm_car_engine_type_set(
  p_car_id uuid,
  p_engine_type text,
  p_evidence text,
  p_manual_id uuid DEFAULT NULL::uuid,
  p_actor uuid DEFAULT NULL::uuid,
  p_source text DEFAULT 'manual'::text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_type text := left(btrim(COALESCE(p_engine_type, '')), 60);
  v_evidence text := left(btrim(COALESCE(p_evidence, '')), 500);
  v_source text := CASE WHEN p_source IN ('manual', 'engine_family') THEN p_source ELSE 'manual' END;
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
        engine_type_source = v_source,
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
          jsonb_build_object('engine_type', v_type, 'engine_type_source', v_source,
                             'engine_type_evidence', v_evidence, 'engine_type_set_at', now(),
                             'manual_id', p_manual_id));

  -- The turbo / hybrid / diesel word changes which of the book's values fit the car, so it is placed again.
  INSERT INTO public.maintenance_manual_car_match (vehicle_catalog_id)
  VALUES (p_car_id)
  ON CONFLICT (vehicle_catalog_id) DO UPDATE
  SET queued_at = now(), attempts = 0, last_error = NULL;

  RETURN true;
END;
$fn$;

COMMENT ON FUNCTION public.mm_car_engine_type_set(uuid, text, text, uuid, uuid, text) IS
  'Step 5a item 3 + Step 5b item 1: fill an EMPTY engine_type from a proof (manual = a book row that printed the engine code and its fuel; engine_family = public.engine_family.fuel_type for the car''s exact engine code) — stamped with the proof, an existing value never changed.';

-- One car: the fuel the engine family it names already holds, or false. The match is EXACT (dashes and case ignored) and
-- one family only: a code two families share, or a family that prints no fuel, proves nothing.
CREATE OR REPLACE FUNCTION public.mm_car_engine_type_from_family(p_car_id uuid, p_actor uuid DEFAULT NULL::uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_car public.vehicle_catalog%ROWTYPE;
  v_code text;
  v_mine text;
  v_family_code text;
  v_fuel text;
  v_families integer;
BEGIN
  SELECT * INTO v_car FROM public.vehicle_catalog vc WHERE vc.id = p_car_id;
  IF NOT FOUND OR v_car.merged_into_id IS NOT NULL OR COALESCE(v_car.status, 'active') <> 'active' THEN
    RETURN false;
  END IF;
  IF NULLIF(btrim(COALESCE(v_car.engine_type, '')), '') IS NOT NULL OR v_car.engine_type_source = 'owner' THEN
    RETURN false;
  END IF;

  v_code := regexp_replace(lower(COALESCE(v_car.engine_code, '')), '[^a-z0-9]', '', 'g');
  IF v_code = '' THEN
    RETURN false;
  END IF;

  SELECT count(*) INTO v_families
  FROM public.engine_family ef
  WHERE regexp_replace(lower(COALESCE(ef.code, '')), '[^a-z0-9]', '', 'g') = v_code;
  IF v_families <> 1 THEN
    RETURN false;
  END IF;

  SELECT ef.code, ef.fuel_type INTO v_family_code, v_fuel
  FROM public.engine_family ef
  WHERE regexp_replace(lower(COALESCE(ef.code, '')), '[^a-z0-9]', '', 'g') = v_code;
  IF NULLIF(btrim(COALESCE(v_fuel, '')), '') IS NULL THEN
    RETURN false;
  END IF;

  RETURN public.mm_car_engine_type_set(
    p_car_id,
    btrim(v_fuel),
    format('engine family %s (public.engine_family.fuel_type)', left(COALESCE(v_family_code, v_car.engine_code), 40)),
    NULL, p_actor, 'engine_family');
END;
$fn$;

COMMENT ON FUNCTION public.mm_car_engine_type_from_family(uuid, uuid) IS
  'Step 5b item 1: one car''s empty engine_type, from the one engine family its engine code names exactly and the fuel that family prints. Never over an owner''s or a book''s value. Keep in step with engineTypeFromFamily() in maintenance_manual_decide.ts.';

-- Every car in the library with no engine_type: the one-time data pass (docs/manuals_step5b_data_LIVE_apply.sql) and the
-- decide pass both walk the library with this. Returns how many cars it filled.
CREATE OR REPLACE FUNCTION public.mm_fill_engine_types_from_families(
  p_actor uuid DEFAULT NULL::uuid,
  p_limit integer DEFAULT NULL::integer
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_n integer := 0;
  v_car uuid;
BEGIN
  FOR v_car IN
    SELECT vc.id
    FROM public.vehicle_catalog vc
    WHERE COALESCE(vc.status, 'active') = 'active'
      AND vc.merged_into_id IS NULL
      AND NULLIF(btrim(COALESCE(vc.engine_type, '')), '') IS NULL
      AND vc.engine_type_source IS DISTINCT FROM 'owner'
      AND regexp_replace(lower(COALESCE(vc.engine_code, '')), '[^a-z0-9]', '', 'g') <> ''
    ORDER BY vc.id
    LIMIT CASE WHEN p_limit IS NULL THEN NULL ELSE GREATEST(1, p_limit) END
  LOOP
    IF public.mm_car_engine_type_from_family(v_car, p_actor) THEN
      v_n := v_n + 1;
    END IF;
  END LOOP;
  RETURN v_n;
END;
$fn$;

COMMENT ON FUNCTION public.mm_fill_engine_types_from_families(uuid, integer) IS
  'Step 5b item 1, for the whole library: every car with no engine_type whose engine code names one engine family exactly takes that family''s fuel, through the one writer, logged. Returns how many cars it filled.';

REVOKE ALL ON FUNCTION public.mm_car_engine_type_set(uuid, text, text, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_car_engine_type_from_family(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_fill_engine_types_from_families(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_car_engine_type_set(uuid, text, text, uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_car_engine_type_from_family(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_fill_engine_types_from_families(uuid, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 11. Item 7: the rule changed, so every book is decided again
-- ---------------------------------------------------------------------------
-- A book is decided again only when it was decided after the latest row here (public.mm_decide_apply_books). Without this
-- row the walk would pass over the books already decided, and the words Step 5b now understands would never reach their
-- waiting values.
INSERT INTO public.mm_decide_rule_change (note)
VALUES ('Step 5b: the words a book prints that Roam could not map are the option it names (never a wait), a bulb''s printed note narrows its cars, a tyre''s own position word is dropped, and a duplicate lamp row is set aside instead of approved twice — so every book is decided again');

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- The logbook line. It goes ONLY in this paste copy, never in the migration file: the CLI records each version
-- itself, and a duplicate key breaks CI's replay.
-- ---------------------------------------------------------------------------
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261204140932', 'mm_step5b_condition_words') ON CONFLICT (version) DO NOTHING;
