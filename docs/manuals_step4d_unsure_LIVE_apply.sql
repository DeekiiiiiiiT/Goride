-- Step 4d / what is left of the unsure pile after 4c — docs/manuals-self-running-audit.md
-- "Step 4d — what is left of the unsure pile after 4c" (C4c-5..C4c-11). 3 Dec 2026.
--
-- Measured live after walk 2426894e: 1,429 unsure values still have no car. This file builds the seven fixes:
--
--   C4c-5  Two values from one book: a grade the page allows beside the one it recommends ("Also allowed: 5W-30") is the
--          same value printed twice — the row that is only an allowed grade waits, the recommended row keeps its cars
--          and its note lists the other grade (L2 already writes it). With no such mark both keep waiting, as before.
--   C4c-6  Headless repeats: a row whose note says the figure is printed again under another heading is set aside
--          (status rejected, reason "repeat of <row>") when the same core value is already placed for the same kind of
--          figure by a row that has a heading; otherwise it keeps waiting.
--   C4c-7  Screens: Dominion's car page shows an option figure under its base figure and the check screen shows the
--          condition word. No database change (the route reads public.catalog_spec_value_option; the screens are in
--          apps/admin).
--   C4c-8  Two condition words on one figure. The one mapping now reads EVERY word the page printed, not just the first:
--          the words that say which KIND of car the figure is for (drive, gearbox, turbo, fuel) narrow the cars, and the
--          one OPTION word then makes the option row on the cars that are left. At most one option word per value; two
--          keep waiting with a plain note. private.mm_spec_condition_for returns every word joined with "+".
--   C4c-9  Clutch fluid has its cars: a clutch-fluid figure belongs to the book's cars with a manual gearbox — a
--          manual-only car takes it as its base value, a car recorded with both takes it under `gearbox_manual`, an
--          automatic-only car is not its car.
--   C4c-10 Plain reasons: when the car narrowing leaves no car, the note names the word ("The cars this book covers have
--          no diesel version"), never "cannot tell which cars". It still waits.
--   C4c-11 Two old values under the wrong key (a clutch fluid under brake_fluid, a front differential under
--          differential_oil_capacity_l): moved through the one writer (public.maintenance_manual_spec_approve) under
--          their own key, keeping history and a run to undo; the old key's value goes back to what it held before from
--          the history.
--
-- The one mapping is still private.mm_spec_condition_for and the one writer is still public.maintenance_manual_spec_approve.
-- The per-row helpers are PL/pgSQL so Postgres keeps their plan (R4b-02). Every function body below is identical in
-- supabase/migrations/<this file> and docs/manuals_step4d_unsure_LIVE_apply.sql (R4c-06).
--
-- ---------------------------------------------------------------------------
-- 0. The word a plain sentence names (C4c-10)
-- ---------------------------------------------------------------------------
-- "The cars this book covers have no diesel version" needs one plain word per condition. It lives beside the list, so
-- the sentence and the list can never drift apart.
ALTER TABLE public.spec_condition ADD COLUMN IF NOT EXISTS word text;

UPDATE public.spec_condition c
SET word = v.word
FROM (VALUES
  ('cold_climate', 'cold-climate'),
  ('rear_heater', 'rear-heater'),
  ('rear_wiper', 'rear-wiper'),
  ('lsd', 'LSD'),
  ('diff_lock', 'diff-lock'),
  ('full_load', 'full-load'),
  ('drive_4wd', '4WD'),
  ('drive_2wd', '2WD'),
  ('gearbox_automatic', 'automatic'),
  ('gearbox_manual', 'manual'),
  ('turbo', 'turbo'),
  ('fuel_diesel', 'diesel'),
  ('fuel_gasoline', 'gasoline')
) AS v(code, word)
WHERE c.code = v.code;

UPDATE public.spec_condition SET word = code WHERE word IS NULL OR btrim(word) = '';
ALTER TABLE public.spec_condition ALTER COLUMN word SET NOT NULL;

COMMENT ON COLUMN public.spec_condition.word IS
  'C4c-10: the plain word a waiting value names when the cars this book covers are none of this kind ("no diesel version"). Kept beside the list so the sentence and the list never drift apart.';


-- ---------------------------------------------------------------------------
-- 1. The one mapping reads every word the page printed (C4c-8)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.mm_spec_condition_for(p_kind text, p_key text, p_applies_to text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
DECLARE
  -- C4c-8: every word the page printed, not just the first one. A remark can name WHICH KIND OF CAR the figure is for
  -- ("Manual transmission", "4WD", "Diesel") AND WHICH OPTION of that car it is ("with rear heater", "with LSD").
  --
  --   NULL              no condition word, or only "without X" words (the base figure)
  --   'code'            this figure is that option
  --   'a+b'             two words on one figure: the narrowing words first, then the one option word
  --   '?code' / '?a+b'  the value waits: Roam knows the word but cannot use it on this figure's key, or the remark
  --                     names two option words and Roam must not pick one
  --   '!code'           the page said "without / except": that word is the base figure (a narrow word is inverted)
  v_p text;
  v_found integer := 0;
  r record;
  v_unusable text[] := ARRAY[]::text[];
  v_options text[] := ARRAY[]::text[];
  v_narrows text[] := ARRAY[]::text[];
  v_part text;
BEGIN
  v_p := ' ' || btrim(regexp_replace(
           translate(lower(COALESCE(p_applies_to, '')),
                     '—–‐‑−-_(),/+&.:;''’"“”（）[]{}',
                     repeat(' ', 40)),
           '\s+', ' ', 'g')) || ' ';
  IF btrim(v_p) = '' THEN
    RETURN NULL;
  END IF;

  FOR r IN
    WITH found AS (
      -- The same fixed order as CONDITION_WORD_RULES in packages/vehicle-catalog-core/src/specCondition.ts.
      SELECT h.pri, h.code, regexp_instr(v_p, h.pat) AS pos
      FROM (VALUES
        (1, 'cold_climate', '\m(cold ?climate|cold ?region|cold ?area|cold ?weather|cold ?spec)( specification)?( vehicles?)?\M|寒冷地(仕様|対策)|コールド(ディストリクト|エリア)(仕様)?'),
        (2, 'rear_heater', '\mrear (heater|a c|air conditioner|air conditioning|auto air conditioner|auto air conditioning|automatic air conditioner|automatic air conditioning|cooler)\M|\mrear heater\M|リアヒーター|後席エアコン|リアエアコン|リアオートエアコン'),
        (3, 'rear_wiper', '\mrear (window )?wiper\M|リヤワイパー|リアワイパー|後方ワイパー'),
        (4, 'diff_lock', '\mdifferential lock\M|\mdiff lock\M|デフロック|差動(装置)?ロック'),
        (5, 'lsd', '\mlsd\M|limited slip differential|torque ?sensing lsd'),
        (6, 'full_load', '\mfull ?load(ed)?\M|\mfully loaded\M|\mladen\M'),
        -- C4c-8: the lookahead keeps "rear automatic air conditioning" a rear-heater word, not a gearbox word, even
        -- when both words are carried in the same note (a bare "automatic" IS the gearbox: "1NZ-FE, automatic").
        (7, 'gearbox_automatic', '\ma t\M|\mautomatic\M(?! ?(air|a c))|\mcvt\M|\me cvt\M|\mmultidrive\M|\d+ ?speed automatic\M|オートマチック|CVT'),
        (8, 'gearbox_manual', '\mm t\M|\mmanual\M|\d+ ?speed manual\M|\mmt\M|マニュアル'),
        (9, 'drive_4wd', '\m4wd\M|\mawd\M|\m4x4\M|four ?wheel drive|四駆|四輪駆動'),
        (10, 'drive_2wd', '\m2wd\M|\mfwd\M|\mff\M|\mf f\M|\mfr\M|\mrwd\M|front ?wheel drive|rear ?wheel drive|二駆|前輪駆動|後輪駆動'),
        (11, 'turbo', '\mturbo(charged|charger|charge)?\M|ターボ'),
        (12, 'fuel_diesel', '\mdiesel\M|ディーゼル|軽油'),
        (13, 'fuel_gasoline', '\mgasoline\M|\mpetrol\M|\munleaded\M|ガソリン')
      ) AS h(pri, code, pat)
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
    v_found := v_found + 1;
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

  IF v_found = 0 THEN
    RETURN NULL;
  END IF;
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
    v_narrows := ARRAY(SELECT x FROM unnest(v_narrows) AS x WHERE x NOT LIKE '%gearbox_%');
  END IF;
  IF v_narrows @> ARRAY['drive_4wd'] AND v_narrows @> ARRAY['drive_2wd'] THEN
    v_narrows := ARRAY(SELECT x FROM unnest(v_narrows) AS x WHERE x NOT LIKE '%drive_%');
  END IF;
  IF v_narrows @> ARRAY['fuel_diesel'] AND v_narrows @> ARRAY['fuel_gasoline'] THEN
    v_narrows := ARRAY(SELECT x FROM unnest(v_narrows) AS x WHERE x NOT LIKE '%fuel_%');
  END IF;

  v_part := concat_ws('+', NULLIF(array_to_string(v_narrows, '+'), ''), NULLIF(v_options[1], ''));
  IF COALESCE(v_part, '') = '' THEN
    RETURN NULL;
  END IF;
  RETURN v_part;
END;
$function$;


-- ---------------------------------------------------------------------------
-- 2. What a word means for one car, and the clutch-fluid rule (C4c-8 / C4c-9)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.mm_condition_for_car(
  p_kind text,
  p_key text,
  p_applies_to text,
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
  -- C4c-2 / C4c-3 / C4c-8 / C4c-9: the condition ONE car stores this figure under.
  --
  --   NULL      the car's base figure (its own row is this very figure, or the page named an option only as "without X")
  --   'code'    an option row under that condition
  --   '~'       NOT this car's figure at all (the car's own row names the opposite kind)
  --
  -- Every narrowing word ("Manual transmission", "4WD", "Diesel", "Turbo") must not name the opposite for this car, or
  -- the figure is another car's. The option word ("with rear heater", "with LSD") is the condition the figure is stored
  -- under. A car the catalogue only half-names ("AT / MT", blank) takes the figure as an option.
  v_note text;
  v_part text;
  v_code text;
  v_family text;
  v_state text;
  v_narrow_option text;
  v_option text;
  v_has_gearbox boolean := false;
BEGIN
  v_note := private.mm_spec_condition_for(p_kind, p_key, p_applies_to);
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

  -- C4c-9: a clutch-fluid figure belongs to the cars with a manual gearbox. A manual-only car takes it as its base
  -- value, a car recorded with both gearboxes (or none) takes it under `gearbox_manual`, an automatic-only car is not
  -- that figure's car at all.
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


-- ---------------------------------------------------------------------------
-- 3. The condition ONE car stores a figure under (C4c-2 / C4c-3 / C4c-8 / C4c-9)
-- ---------------------------------------------------------------------------
-- The wrapper keeps its 4c signature (kind, key, remark, car) and now answers the same encoded text as
-- private.mm_condition_for_car: NULL = the car's base figure, 'code' = an option row, '~' = not this car's figure.
CREATE OR REPLACE FUNCTION private.mm_spec_condition_of(p_kind text, p_key text, p_applies_to text, p_car_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
AS $function$
DECLARE
  -- Claude R4c-01: PL/pgSQL, not SQL: it is called from inside other functions once per value and car, and a nested
  -- SQL function is planned again on every call on Postgres 17 (R4b-02). PL/pgSQL keeps its plan for the session.
  v text;
BEGIN
  SELECT private.mm_condition_for_car(
           p_kind, p_key, p_applies_to,
           vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
           concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel))
    INTO v
  FROM public.vehicle_catalog vc
  WHERE vc.id OPERATOR(pg_catalog.=) p_car_id;
  RETURN v;
END;
$function$;

COMMENT ON FUNCTION private.mm_spec_condition_of(text, text, text, uuid) IS
  'C4c-2/C4c-3/C4c-9: the condition one car stores a figure under, or NULL for its base value, or ~ when the figure is not that car''s at all. The decide rule compares per car + key + condition with this.';
COMMENT ON FUNCTION private.mm_condition_for_car(text, text, text, text, text, text, text) IS
  'C4c-2/C4c-3/C4c-8/C4c-9: the condition one car stores a figure under, from the car''s own row: NULL the base value, a code an option row, ~ the figure is not that car''s. Mirrored by conditionForCarState() in packages/vehicle-catalog-core/src/specCondition.ts.';


-- ---------------------------------------------------------------------------
-- 4. C4c-6: a headless repeat
-- ---------------------------------------------------------------------------
-- A row whose note says the figure is printed again under another heading has no heading of its own, so Roam cannot tell
-- which cars it is for. When a row of the same book holds the SAME core value for the same kind of figure and has its
-- cars (the headed row), this row is that figure printed once more: it is set aside with the headed row named. When
-- there is no such row it keeps waiting.
CREATE OR REPLACE FUNCTION private.mm_headless_repeat_of(p_spec_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE
AS $function$
DECLARE
  r public.maintenance_manual_spec_row%ROWTYPE;
  v_headed uuid;
BEGIN
  SELECT * INTO r FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF COALESCE(r.draft_note, '') !~* 'prints this figure again under another heading' THEN
    RETURN NULL;
  END IF;
  IF private.mm_spec_value_core(private.mm_spec_value_text(r.kind, r.value)) = '' THEN
    RETURN NULL;
  END IF;
  SELECT o.id INTO v_headed
  FROM public.maintenance_manual_spec_row o
  WHERE o.manual_id = r.manual_id
    AND o.id <> r.id
    AND o.status IN ('draft', 'active')
    AND o.kind = r.kind
    AND private.mm_spec_key_of(o.kind, o.key, o.applies_to) = private.mm_spec_key_of(r.kind, r.key, r.applies_to)
    AND private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value))
        = private.mm_spec_value_core(private.mm_spec_value_text(r.kind, r.value))
    AND cardinality(COALESCE(o.version_ids, ARRAY[]::uuid[])) > 0
  ORDER BY o.id
  LIMIT 1;
  RETURN v_headed;
END;
$function$;

COMMENT ON FUNCTION private.mm_headless_repeat_of(uuid) IS
  'C4c-6: the headed row that already holds this figure for the same kind of value, when this row only repeats it ("printed again under another heading"); NULL otherwise. The paste sets such rows aside with the headed row named.';


-- ---------------------------------------------------------------------------
-- 5. C4c-11: a value that sits under the wrong key is moved through the one writer
-- ---------------------------------------------------------------------------
-- Before Step 4c, a front differential figure was written under `differential_oil_capacity_l` (the rear one) and a
-- clutch fluid under `brake_fluid`: the mapping of that day had no key for either. The mapping has had its own keys
-- since C4c-4, so such a row now resolves to a different key than the one it wrote.
--
-- The move keeps every promise of the one writer:
--   * the value itself is written again by public.maintenance_manual_spec_approve, under its own key, with the run's id
--     in approval_run_id, so public.mm_decide_undo(run) puts it back;
--   * the car's value UNDER THE OLD KEY goes back to what it held before that write (the history's `before`), and the
--     restore is a history line of its own. It is only restored while the catalogue still holds exactly what that write
--     put there AND that write is still the last one for that car and key — a person or a later book is never undone.
CREATE OR REPLACE FUNCTION private.mm_rekey_move(p_spec_id uuid, p_run_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
AS $function$
DECLARE
  r public.maintenance_manual_spec_row%ROWTYPE;
  h record;
  v_new_key text;
  v_old_key text;
  v_now text;
  v_restored integer := 0;
  v_written integer := 0;
BEGIN
  SELECT * INTO r FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'spec row % not found', p_spec_id;
  END IF;
  IF r.status <> 'active' THEN
    RAISE EXCEPTION 'spec row % is not active, so it holds no written value to move', p_spec_id;
  END IF;
  v_new_key := private.mm_spec_key_of(r.kind, r.key, r.applies_to);

  FOR h IN
    SELECT a.id, a.before, a.after
    FROM public.dominion_audit_log a
    WHERE a.action = 'spec_approve'
      AND a.table_name = 'catalog_spec_value'
      AND a.after ->> 'spec_row_id' = r.id::text
      AND a.after ->> 'spec_key' IS NOT NULL
      AND a.after ->> 'spec_key' <> v_new_key
      AND a.after ->> 'vehicle_catalog_id' IS NOT NULL
    ORDER BY a.id DESC
  LOOP
    v_old_key := h.after ->> 'spec_key';
    -- Nothing newer has touched that car + key since: the write being undone is still the last one.
    CONTINUE WHEN h.id <> (
      SELECT max(a2.id)
      FROM public.dominion_audit_log a2
      WHERE a2.action = 'spec_approve'
        AND a2.table_name = 'catalog_spec_value'
        AND a2.after ->> 'spec_key' = v_old_key
        AND a2.after ->> 'vehicle_catalog_id' = h.after ->> 'vehicle_catalog_id'
    );
    SELECT csv.value INTO v_now
    FROM public.catalog_spec_value csv
    WHERE csv.scope = 'variant'
      AND csv.spec_key = v_old_key
      AND csv.vehicle_catalog_id = (h.after ->> 'vehicle_catalog_id')::uuid;
    CONTINUE WHEN v_now IS NULL OR v_now IS DISTINCT FROM (h.after ->> 'value');

    IF (h.before ->> 'value') IS NULL THEN
      DELETE FROM public.catalog_spec_value csv
      WHERE csv.scope = 'variant'
        AND csv.spec_key = v_old_key
        AND csv.vehicle_catalog_id = (h.after ->> 'vehicle_catalog_id')::uuid;
    ELSE
      UPDATE public.catalog_spec_value csv
      SET value = h.before ->> 'value'
      WHERE csv.scope = 'variant'
        AND csv.spec_key = v_old_key
        AND csv.vehicle_catalog_id = (h.after ->> 'vehicle_catalog_id')::uuid;
    END IF;
    -- The restore is its own line in the history, and it names the write it puts back.
    PERFORM public.mm_spec_history(NULL, 'catalog_spec_value', h.after ->> 'vehicle_catalog_id',
      jsonb_build_object('spec_key', v_old_key, 'value', v_now, 'spec_row_id', r.id::text, 'moved_to', v_new_key),
      jsonb_build_object('spec_key', v_old_key, 'value', h.before ->> 'value',
                         'vehicle_catalog_id', h.after ->> 'vehicle_catalog_id',
                         'restored_from_history', h.id, 'moved_to', v_new_key));
    v_restored := v_restored + 1;
  END LOOP;

  -- The value itself, through the one writer, under its own key. It goes back to draft first because a value is only
  -- ever written from a draft (that is the writer's own rule).
  UPDATE public.maintenance_manual_spec_row s
  SET status = 'draft',
      confidence = 'likely',
      verified_by = NULL,
      verified_at = NULL,
      approved_by_rule = false,
      approval_reason = NULL,
      approval_run_id = NULL,
      updated_at = now()
  WHERE s.id = p_spec_id;

  SELECT count(*) INTO v_written
  FROM public.maintenance_manual_spec_approve(
         p_spec_id, r.version_ids, NULL,
         format('Step 4d: moved from %s to %s', COALESCE(v_old_key, r.key), v_new_key), p_run_id) a
  WHERE a.refused_reason IS NULL;

  IF v_written = 0 THEN
    RAISE EXCEPTION 'spec row % could not be written under its own key', p_spec_id;
  END IF;
  RETURN v_restored;
END;
$function$;

COMMENT ON FUNCTION private.mm_rekey_move(uuid, uuid) IS
  'C4c-11: moves one active value that sits under a key the mapping no longer resolves it to onto its own key, through public.maintenance_manual_spec_approve (the run makes it undoable), and puts the car''s old-key value back from the history. Returns how many catalogue values were restored.';


-- ---------------------------------------------------------------------------
-- 6. The decide rule knows the two words, the allowed grades and the clutch rule (C4c-5 / C4c-8 / C4c-9)
-- ---------------------------------------------------------------------------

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
           private.mm_spec_condition_for(s.kind, s.key, s.applies_to) AS cond_note,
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
           ARRAY(SELECT private.mm_condition_for_car(c.kind, c.key, c.applies_to,
                           vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
                           concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel))
                 FROM unnest(c.version_ids) v
                 JOIN public.vehicle_catalog vc ON vc.id = v
                 ORDER BY v) AS car_conds
    FROM checked c
  ),
  scope AS (
    SELECT DISTINCT p.kind, p.spec_key, car
    FROM proved p, unnest(p.version_ids) AS car
  ),
  claims AS (
    SELECT s.id,
           s.manual_id,
           s.kind,
           private.mm_spec_key_of(s.kind, s.key, s.applies_to) AS spec_key,
           private.mm_spec_value_core(private.mm_spec_value_text(s.kind, s.value)) AS core,
           -- C4c-5: the grades the page allows beside the one it recommends ("Also allowed: 5W-30", L2). A row whose
           -- grade is one of them is the same value printed once more, never a second value for the car.
           ARRAY(
             SELECT private.mm_spec_value_core(e)
             FROM jsonb_array_elements_text(
               CASE WHEN jsonb_typeof(s.value -> 'also') = 'array' THEN s.value -> 'also' ELSE '[]'::jsonb END) AS e
           ) AS also_cores,
           CASE WHEN s.kind = 'tyre'
                THEN upper(regexp_replace(COALESCE(s.value ->> 'size', ''), '\s+', '', 'g'))
           END AS tyre_size,
           CASE WHEN s.kind = 'tyre'
                THEN NULLIF(regexp_replace(COALESCE(s.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
           END AS tyre_pressure,
           -- C4c-2 / C4c-8: the condition is per car — the narrowing words filter the car, and the option word is
           -- the condition its figure is stored under. `~` means the figure is not that car's at all, so it never
           -- claims the car (and never clashes with the car's own figure).
           cc.cond AS cond,
           vc AS car
    FROM public.maintenance_manual_spec_row s
    JOIN unnest(s.version_ids) AS vc ON true
    CROSS JOIN LATERAL (SELECT private.mm_spec_condition_of(s.kind, s.key, s.applies_to, vc) AS cond) cc
    WHERE cc.cond IS DISTINCT FROM '~'
      AND s.status IN ('draft', 'active')
      AND s.kind IN ('fluid', 'fuel', 'battery', 'tyre', 'bulb')
      -- R4b-02: only values for the cars this run is about (GIN mm_spec_row_version_ids_gin), never the whole library.
      AND s.version_ids && (SELECT array_agg(DISTINCT sc.car) FROM scope sc)
      AND EXISTS (
        SELECT 1 FROM scope sc
        WHERE sc.car = vc
          AND sc.kind = s.kind
          AND sc.spec_key = private.mm_spec_key_of(s.kind, s.key, s.applies_to)
      )
  ),
  -- G8-3: for each proved value + car, does a NEWER edition of the same market print a different value?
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
    CROSS JOIN LATERAL (SELECT public.mm_decide_newer_edition(pc.id, pc.car) AS title) ne
    GROUP BY pc.id
  ),
  flags AS (
    SELECT p.*,
           COALESCE(n.newer_edition, false) AS newer_edition,
           COALESCE(n.set_aside, false) AS set_aside,
           f.*
    FROM proved p
    LEFT JOIN newer n ON n.row_id = p.id
    LEFT JOIN LATERAL (
      SELECT
        (p.kind <> 'tyre' AND EXISTS (
          SELECT 1 FROM claims x
          WHERE x.id <> p.id
            AND x.manual_id = p.manual_id
            AND x.kind = p.kind
            AND x.spec_key = p.spec_key
            AND x.car = ANY (p.version_ids)
            -- C4c-2: one book's "with rear heater" figure never clashes with its plain one.
            AND x.cond IS NOT DISTINCT FROM p.car_conds[array_position(p.car_ids, x.car)]
            AND x.core <> p.core
            -- C4c-5: a grade the page allows beside this one is the same value, not a second one.
            AND NOT (x.core = ANY (p.also_cores) OR p.core = ANY (x.also_cores))
        )) AS clash_same_book,
        -- G8-1: a tyre clashes only at the SAME size with a DIFFERENT pressure; another size never clashes.
        -- G8-3: an OLDER edition of the same market never decides for this book, so it is not a clash.
        EXISTS (
          SELECT 1 FROM claims x
          WHERE x.manual_id <> p.manual_id
            AND x.kind = p.kind
            AND x.spec_key = p.spec_key
            AND x.car = ANY (p.version_ids)
            AND x.cond IS NOT DISTINCT FROM p.car_conds[array_position(p.car_ids, x.car)]
            AND CASE
              WHEN p.kind = 'tyre' THEN
                x.tyre_size IS NOT DISTINCT FROM p.tyre_size
                AND x.tyre_pressure IS DISTINCT FROM p.tyre_pressure
              ELSE x.core <> p.core
            END
            AND NOT public.mm_decide_older_same_market(x.manual_id, p.manual_id)
        ) AS clash_other_book,
        EXISTS (
          SELECT 1 FROM claims x
          WHERE x.manual_id <> p.manual_id
            AND x.kind = p.kind
            AND x.spec_key = p.spec_key
            AND x.car = ANY (p.version_ids)
            AND x.cond IS NOT DISTINCT FROM p.car_conds[array_position(p.car_ids, x.car)]
            AND CASE
              WHEN p.kind = 'tyre' THEN
                x.tyre_size IS NOT DISTINCT FROM p.tyre_size
                AND x.tyre_pressure IS NOT DISTINCT FROM p.tyre_pressure
              ELSE x.core = p.core
            END
            -- R3-03: a copy of the same edition is the same book, not a second one.
            AND NOT public.mm_decide_same_edition(x.manual_id, p.manual_id)
        ) AS agrees_other_book,
        EXISTS (
          SELECT 1
          FROM unnest(p.version_ids) AS c
          CROSS JOIN LATERAL (SELECT private.mm_spec_condition_of(p.kind, p.key, p.applies_to, c) AS cond) cc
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
        WHEN f.clash_same_book THEN 'same_book'
        WHEN f.newer_edition THEN 'newer_edition'
        WHEN f.clash_other_book THEN 'cross_book'
        WHEN f.has_range AND f.num IS NOT NULL AND NOT f.in_range THEN 'out_of_range'
        WHEN f.agrees_other_book THEN NULL
        WHEN f.agrees_catalogue THEN NULL
        WHEN f.in_range AND f.second_read_agrees IS TRUE THEN NULL
        WHEN f.in_range AND f.second_read_agrees IS FALSE THEN 'second_read_disagrees'
        WHEN f.in_range THEN 'needs_second_read'
        WHEN NOT f.has_range THEN 'no_range'
        WHEN f.num IS NULL THEN 'no_number'
        ELSE 'out_of_range'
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
           WHEN d.code IS NULL AND d.in_range AND d.second_read_agrees IS TRUE THEN 'range_second_read'
           ELSE NULL
         END AS test,
         d.code,
         (d.code = 'needs_second_read') AS needs_second_read,
         (d.code = 'newer_edition' AND d.set_aside) AS set_aside
  FROM decided d
  ORDER BY d.id;
$function$;


-- ---------------------------------------------------------------------------
-- 7. The newer edition compares the same condition, and never a figure that is not the car's
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.mm_decide_newer_edition(p_spec_id uuid, p_car_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH r0 AS MATERIALIZED (
    SELECT r.id, r.kind, r.value, r.key AS rkey_raw, r.applies_to, m.id AS mid, m.market, m.uploaded_at,
           private.mm_spec_key_of(r.kind, r.key, r.applies_to) AS rkey,
           public.mm_edition_date(m.id) AS red,
           private.mm_condition_for_car(r.kind, r.key, r.applies_to,
             vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
             concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel)) AS rcond,
           vc.drivetrain::text AS car_drivetrain,
           vc.transmission::text AS car_transmission,
           vc.engine_type::text AS car_engine,
           concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel) AS car_fuel
    FROM public.maintenance_manual_spec_row r
    JOIN public.maintenance_manual m ON m.id = r.manual_id
    JOIN public.vehicle_catalog vc ON vc.id = p_car_id
    WHERE r.id = p_spec_id
  ),
  cand AS MATERIALIZED (
    SELECT a.manual_id
    FROM r0
    JOIN public.maintenance_manual_spec_row a
      ON a.version_ids @> ARRAY[p_car_id]
     AND a.id <> r0.id
     AND a.manual_id <> r0.mid
     AND a.status IN ('draft', 'active')
     AND a.kind = r0.kind
     -- A resolved key comes from the same raw key, or from one of the raw keys the mapping splits (C4c-4 adds the
     -- differential, transmission / transfer and clutch / power-steering families). A bulb's key is a position code,
     -- which no raw key can equal, so a bulb is found by its resolved key only.
     AND (r0.kind = 'bulb' OR a.key IN (
            r0.rkey, r0.rkey_raw, 'coolant_capacity_l', 'differential_oil_capacity_l', 'differential_oil_grade',
            'transmission_fluid_capacity_l', 'transfer_oil_capacity_l', 'brake_fluid', 'washer_fluid',
            'washer_capacity_l', 'transmission_fluid'))
     AND private.mm_spec_key_of(a.kind, a.key, a.applies_to) = r0.rkey
     -- C4c-2: two books compare one condition with the same condition, never an option with the base figure. Read only
     -- once the row's own key already matches (CASE keeps the order): the per-car read is the costly one.
     AND CASE WHEN private.mm_spec_key_of(a.kind, a.key, a.applies_to) = r0.rkey
              THEN private.mm_condition_for_car(a.kind, a.key, a.applies_to,
                     r0.car_drivetrain, r0.car_transmission, r0.car_engine, r0.car_fuel)
                   IS NOT DISTINCT FROM r0.rcond
              ELSE false END
    WHERE CASE
      WHEN r0.kind = 'tyre' THEN
        upper(regexp_replace(COALESCE(r0.value ->> 'size', ''), '\s+', '', 'g'))
          = upper(regexp_replace(COALESCE(a.value ->> 'size', ''), '\s+', '', 'g'))
        AND NULLIF(regexp_replace(COALESCE(r0.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
            IS DISTINCT FROM
            NULLIF(regexp_replace(COALESCE(a.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
      ELSE
        private.mm_spec_value_core(private.mm_spec_value_text(r0.kind, r0.value))
          <> private.mm_spec_value_core(private.mm_spec_value_text(a.kind, a.value))
    END
  )
  SELECT o.title
  FROM r0
  JOIN (SELECT DISTINCT c.manual_id FROM cand c) a ON true
  JOIN public.maintenance_manual o
    ON o.id = a.manual_id
   AND o.status <> 'rejected'
   AND o.market = r0.market
  WHERE r0.rcond IS DISTINCT FROM '~'
    AND public.mm_manual_covers_car(o.id, p_car_id) IS NULL
    AND (public.mm_edition_date(o.id), o.uploaded_at) > (r0.red, r0.uploaded_at)
    -- R3-03: a copy of this book (same edition date and page count) is not a newer edition.
    AND NOT public.mm_decide_same_edition(o.id, r0.mid)
    -- Claude R3-08: the newer book does not ALSO print this same value for the car.
    AND NOT EXISTS (
      SELECT 1
      FROM public.maintenance_manual_spec_row b
      WHERE b.manual_id = o.id
        AND b.status IN ('draft', 'active')
        AND b.kind = r0.kind
        AND (r0.kind = 'bulb' OR b.key IN (
               r0.rkey, r0.rkey_raw, 'coolant_capacity_l', 'differential_oil_capacity_l', 'differential_oil_grade',
               'transmission_fluid_capacity_l', 'transfer_oil_capacity_l', 'brake_fluid', 'washer_fluid',
            'washer_capacity_l', 'transmission_fluid'))
        AND private.mm_spec_key_of(b.kind, b.key, b.applies_to) = r0.rkey
        AND b.version_ids @> ARRAY[p_car_id]
        AND CASE WHEN private.mm_spec_key_of(b.kind, b.key, b.applies_to) = r0.rkey
                 THEN private.mm_condition_for_car(b.kind, b.key, b.applies_to,
                        r0.car_drivetrain, r0.car_transmission, r0.car_engine, r0.car_fuel)
                      IS NOT DISTINCT FROM r0.rcond
                 ELSE false END
        AND CASE
          WHEN r0.kind = 'tyre' THEN
            upper(regexp_replace(COALESCE(r0.value ->> 'size', ''), '\s+', '', 'g'))
              = upper(regexp_replace(COALESCE(b.value ->> 'size', ''), '\s+', '', 'g'))
            AND NULLIF(regexp_replace(COALESCE(r0.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
                IS NOT DISTINCT FROM
                NULLIF(regexp_replace(COALESCE(b.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
          ELSE
            private.mm_spec_value_core(private.mm_spec_value_text(r0.kind, r0.value))
              = private.mm_spec_value_core(private.mm_spec_value_text(b.kind, b.value))
        END
    )
  ORDER BY public.mm_edition_date(o.id) DESC, o.uploaded_at DESC
  LIMIT 1;
$function$;


-- ---------------------------------------------------------------------------
-- 8. The plain sentence names the condition, and the value that repeats another one (C4c-8)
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
  v_cond_note := private.mm_spec_condition_for(r.kind, r.key, r.applies_to);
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
      reason := 'range + second read';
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
  ELSIF c.code IN ('no_range', 'out_of_range', 'no_number') THEN
    SELECT * INTO v_range FROM public.mm_spec_range gd
    WHERE gd.key = CASE WHEN r.kind = 'tyre' THEN 'tyre_pressure_kpa' ELSE c.spec_key END;
    v_has_range := FOUND;
    IF r.kind = 'bulb' THEN
      -- G9-4: a bulb is approved by a second book or by the car already holding it; a range never decides it.
      reason := format(
        'No other book prints %s with the same bulb for this car, and the car does not hold it yet, so %s waits for a person.',
        COALESCE(NULLIF(private.mm_bulb_position_for(r.key, r.applies_to), ''), v_lamp),
        COALESCE(NULLIF(c.value_text, ''), 'this value'));
    ELSIF c.code = 'no_range' THEN
      reason := format('No second book agrees, the catalogue does not hold it, and %s has no normal range to check it against.', c.spec_key);
    ELSIF c.code = 'no_number' THEN
      reason := format('No second book agrees, the catalogue does not hold it, and "%s" is not a plain number, so no range can check it.', c.value_text);
    ELSE
      reason := format('%s is outside the normal range for %s (%s-%s %s), so it waits for a person even if another book prints it.',
                       c.value_text, c.spec_key, v_range.min_value, v_range.max_value, v_range.unit);
    END IF;
  ELSIF c.code = 'needs_second_read' THEN
    SELECT * INTO v_range FROM public.mm_spec_range gd
    WHERE gd.key = CASE WHEN r.kind = 'tyre' THEN 'tyre_pressure_kpa' ELSE c.spec_key END;
    v_has_range := FOUND;
    reason := format('%s is inside the normal range for %s (%s-%s %s), but no second book agrees and the catalogue does not hold it, so the other reader must read the page again.',
                     c.value_text, c.spec_key,
                     COALESCE(v_range.min_value::text, '?'), COALESCE(v_range.max_value::text, '?'), COALESCE(v_range.unit, ''));
  ELSIF c.code = 'second_read_disagrees' THEN
    reason := format('The other reader read %s on the same page; this value is %s.',
                     COALESCE(NULLIF(r.second_read ->> 'value', ''), 'nothing'), c.value_text);
  ELSE
    reason := format('This value waits for a person (%s).', COALESCE(c.code, 'unknown'));
  END IF;

  RETURN NEXT;
END;
$function$;


-- ---------------------------------------------------------------------------
-- 9. The one writer files a figure under the condition its own car's row gives it
-- ---------------------------------------------------------------------------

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

      UPDATE public.catalog_spec_value s
      SET value = v_text,
          evidence_url = 'r2:private/' || m.file_key,
          verified_by = p_actor,
          verified_at = now(),
          trust = 'confirmed',
          trust_route = 'maker_document',
          source_note = concat_ws(' ', v_note, v_also)
      WHERE s.scope = 'variant' AND s.spec_key = r.key AND s.vehicle_catalog_id = v_id;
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

-- ---------------------------------------------------------------------------
-- 10. Who may call the new helpers
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION private.mm_condition_for_car(text, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_condition_for_car(text, text, text, text, text, text, text) TO service_role;
REVOKE ALL ON FUNCTION private.mm_headless_repeat_of(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_headless_repeat_of(uuid) TO service_role;
REVOKE ALL ON FUNCTION private.mm_rekey_move(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_rekey_move(uuid, uuid) TO service_role;
REVOKE ALL ON FUNCTION private.mm_spec_condition_for(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_spec_condition_of(text, text, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION private.mm_spec_condition_for(text, text, text) TO service_role;
REVOKE ALL ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) TO service_role;
REVOKE ALL ON FUNCTION public.mm_decide_newer_edition(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_newer_edition(uuid, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.mm_decide_spec_row(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_spec_row(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid, text, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 11. C4c-6: the headless repeats are set aside, with the row that already holds the figure named
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
  v_headed uuid;
  v_rows integer := 0;
  v_kept integer := 0;
BEGIN
  FOR r IN
    SELECT s.id
    FROM public.maintenance_manual_spec_row s
    WHERE s.status = 'draft'
      AND COALESCE(s.draft_note, '') ~* 'prints this figure again under another heading'
    ORDER BY s.id
  LOOP
    v_headed := private.mm_headless_repeat_of(r.id);
    IF v_headed IS NULL THEN
      -- No row of this book already holds the same figure for the same kind of value: it keeps waiting (C4c-6).
      v_kept := v_kept + 1;
      CONTINUE;
    END IF;
    -- The same reject the check screen uses (its reason rule, its empty car list). The kind is the list's own "other":
    -- a repeat never comes back when a car is added, and the reason below carries the row that holds the figure.
    PERFORM public.maintenance_manual_spec_reject(r.id, format('repeat of %s', v_headed), NULL);
    UPDATE public.maintenance_manual_spec_row s
    SET set_aside_kind = 'other',
        updated_at = now()
    WHERE s.id = r.id
      AND s.status = 'rejected';
    v_rows := v_rows + 1;
    RAISE NOTICE 'C4c-6: value % set aside as a repeat of %', r.id, v_headed;
  END LOOP;
  RAISE NOTICE 'C4c-6: % repeat rows set aside, % kept waiting', v_rows, v_kept;
END;
$$;

-- ---------------------------------------------------------------------------
-- 12. C4c-11: the values that sit under a key the mapping no longer gives them are moved through the one writer
-- ---------------------------------------------------------------------------
-- One run holds every move, so public.mm_decide_undo(run) puts all of them back. A value is a candidate only when the
-- LAST write to that car + old key was this row's (so a later, genuine write is never undone) and the catalogue still
-- holds what that write put there.
DO $$
DECLARE
  v_run uuid;
  r record;
  v_restored integer := 0;
  v_moved integer := 0;
BEGIN

  -- One pass: the LAST write to each car + key in the history, then the active values whose own key that is not.
  FOR r IN
    WITH last AS (
      SELECT DISTINCT ON (a.after ->> 'spec_key', a.after ->> 'vehicle_catalog_id')
             a.id, a.after ->> 'spec_key' AS written_key, a.after ->> 'vehicle_catalog_id' AS car,
             a.after ->> 'value' AS written_value, a.after ->> 'spec_row_id' AS spec_row
      FROM public.dominion_audit_log a
      WHERE a.action = 'spec_approve'
        AND a.table_name = 'catalog_spec_value'
        -- Only the keys Step 4c split: brake_fluid (clutch), the rear differential keys (front). A value can only sit
        -- under the wrong key through one of these.
        AND a.after ->> 'spec_key' IN ('brake_fluid', 'differential_oil_capacity_l', 'differential_oil_grade')
        AND a.after ->> 'vehicle_catalog_id' IS NOT NULL
        AND a.after ->> 'spec_row_id' IS NOT NULL
      ORDER BY a.after ->> 'spec_key', a.after ->> 'vehicle_catalog_id', a.id DESC
    )
    SELECT DISTINCT s.id
    FROM last l
    JOIN public.maintenance_manual_spec_row s ON s.id = l.spec_row::uuid AND s.status = 'active'
    JOIN public.catalog_spec_value csv
      ON csv.scope = 'variant'
     AND csv.spec_key = l.written_key
     AND csv.vehicle_catalog_id = l.car::uuid
     AND csv.value = l.written_value
    WHERE l.written_key <> private.mm_spec_key_of(s.kind, s.key, s.applies_to)
    ORDER BY s.id
  LOOP
    -- Claude R4d-01: the run is made only when there is something to move, so an empty run never shows on the
    -- "Rule approvals from a run" list with an Undo button.
    IF v_run IS NULL THEN
      SELECT d.id INTO v_run
      FROM public.mm_decide_run d
      WHERE d.source = 'manual'
        AND d.stopped = 'Step 4d: two values under the wrong key'
      ORDER BY d.started_at DESC
      LIMIT 1;
      IF v_run IS NULL THEN
        INSERT INTO public.mm_decide_run (mode, source, stopped, created_by)
        VALUES ('apply', 'manual', 'Step 4d: two values under the wrong key', NULL)
        RETURNING id INTO v_run;
      END IF;
    END IF;
    v_restored := v_restored + private.mm_rekey_move(r.id, v_run);
    v_moved := v_moved + 1;
    RAISE NOTICE 'C4c-11: value % moved onto its own key', r.id;
  END LOOP;

  IF v_run IS NOT NULL THEN
    PERFORM public.mm_decide_run_add(v_run, v_moved, 0, 0, 0, 'Step 4d: values moved onto their own key', true);
  END IF;
  RAISE NOTICE 'C4c-11: % values moved, % catalogue values put back from history', v_moved, v_restored;
END;
$$;

-- ---------------------------------------------------------------------------
-- 13. The walk is told the rule changed, and the API reloads
-- ---------------------------------------------------------------------------
-- R3-12: a rule change makes every book count as not decided, so the walk decides it under today's rule. Without this
-- row the walk passes over every book and nothing is decided.
INSERT INTO public.mm_decide_rule_change (note)
VALUES ('Step 4d (C4c-5..C4c-11): two condition words on one figure (the narrowing word filters the cars, the one option word makes the row), the allowed oil grade is one value not a clash, clutch fluid belongs to the manual cars, a headless repeat is set aside, and a value under a wrong key is moved by the one writer');

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- 14. What this rule costs: classify of the biggest book (R3-11 / R4b-02)
-- ---------------------------------------------------------------------------
-- The walk starts no book after 10 s and stops a book at 20 s, and a new rule must keep one book's classify under 2 s.
-- This measures the book with the most draft values under the rule that is now live, and prints `classify_ms`.
create temp table if not exists pg_temp.step4d_timing (what text, book text, draft_values integer, classify_ms integer);
truncate pg_temp.step4d_timing;

DO $$
DECLARE
  v_manual uuid;
  v_title text;
  v_rows integer;
  v_t0 timestamptz;
  v_ms integer;
BEGIN
  SELECT s.manual_id, count(*) INTO v_manual, v_rows
  FROM public.maintenance_manual_spec_row s
  WHERE s.status = 'draft'
  GROUP BY s.manual_id
  ORDER BY count(*) DESC
  LIMIT 1;
  SELECT m.title INTO v_title FROM public.maintenance_manual m WHERE m.id = v_manual;
  v_t0 := clock_timestamp();
  PERFORM count(*) FROM public.mm_decide_classify(v_manual, NULL, NULL, NULL);
  v_ms := round(extract(epoch FROM (clock_timestamp() - v_t0)) * 1000);
  INSERT INTO pg_temp.step4d_timing VALUES ('classify of the biggest book', v_title, v_rows, v_ms);
  RAISE NOTICE 'step 4d classify_ms: % for % (% draft values)', v_ms, v_title, v_rows;
  IF v_ms >= 2000 THEN
    RAISE WARNING 'Step 4d: classify of the biggest book took % ms, over the 2 s budget (R3-11 / R4b-02).', v_ms;
  END IF;
END;
$$;

SELECT what, book, draft_values, classify_ms FROM pg_temp.step4d_timing;

-- ---------------------------------------------------------------------------
-- The logbook line: the SQL editor never records a paste, so the paste file carries it. Never in the committed file.
-- ---------------------------------------------------------------------------
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261203221723', 'mm_step4d_unsure') ON CONFLICT (version) DO NOTHING;
