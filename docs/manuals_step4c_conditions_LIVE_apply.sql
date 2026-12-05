-- ============================================================================
-- Step 4c / G5 + keys PASTE — docs/manuals-self-running-audit.md "Step 4c — the 'unsure' pile is a car-placement pile".
-- Paste this WHOLE file into the GoRide SQL editor (project csfllzzastacofsvcdsc) as one transaction.
-- It is the committed migration supabase/migrations/20261203201219_mm_step4c_conditions.sql, unchanged, plus the
-- read-only checks and the logbook line.
--
-- What it does, in one paste: the fixed condition list (public.spec_condition), the option figures' own table
-- (public.catalog_spec_value_option), a tyre's own condition (vehicle_tyre.condition_code), the ONE mapping from a
-- printed remark onto (condition, with/without) (private.mm_spec_condition_for), the car's own row deciding a drive /
-- gearbox / turbo / fuel word (private.mm_condition_state), the four systems' own keys (C4c-4), the decide rule
-- comparing per car + key + condition (mm_decide_classify / mm_decide_newer_edition), the one writer filing an option
-- figure under its condition (maintenance_manual_spec_approve) and undo putting it back (mm_decide_undo).
--
-- Nothing is deleted: the resolved-key index is rebuilt (R4b-04) and one rule-change row is written (R3-12) so the
-- walk decides every book again under today's rule. Everything at the end is read-only.
-- ============================================================================
-- Step 4c / G5 + keys (3 Dec 2026, 20:12 UTC) — docs/manuals-self-running-audit.md
-- "Step 4c — the 'unsure' pile is a car-placement pile".
--
-- Live 3 Dec after step 4b: 2,559 values wait as "stored as unsure" (confidence = 'uncertain', code `not_sure`).
-- 2,534 of them have NO car ticked and each carries a note saying why; only 27 are "the page was hard to read". They
-- are a car-placement pile, not a reading one. By note (values): A 1,518 option/condition words, C 354 two values from
-- one book, B 270 no key for the system, D 218 car recorded with both gearboxes, F 103 headless repeat, E 55 book
-- variant the catalogue lacks, H 27 hard to read, G 14 book covers none of the cars.
--
-- What this file does, in order:
--   1. public.spec_condition — the fixed list of conditions (code, name, family, the keys it may qualify, sort),
--      seeded from the live words (C4c-1).
--   2. public.catalog_spec_value_option — the option figures, one per car + key + condition. The base figure stays in
--      catalog_spec_value (C4c-2).
--   3. vehicle_tyre.condition_code — a tyre's own condition (the full-load pressure), so no car holds two rows for one
--      position + size (C4c-1/C4c-2).
--   4. private.mm_spec_condition_for(kind, key, applies_to) — the ONE mapping from printed words to (condition,
--      with/without). The same rule lives in packages/vehicle-catalog-core/src/specCondition.ts and the fleet-server
--      copy; a word that maps to nothing returns NULL and the value keeps waiting — never a guess.
--   5. private.mm_condition_state / private.mm_spec_condition_of — the car's own row decides a drive / gearbox
--      / turbo / fuel word (the figure is that car's base); a car recorded with both, or blank, takes it as an option
--      row with that condition (C4c-3).
--   6. public.mm_spec_key_for — the four systems get their own keys (C4c-4): differential_front_oil_capacity_l (+
--      grade), clutch_fluid, transmission_total_capacity_l, transfer_total_capacity_l, power_steering_fluid.
--   7. mm_decide_classify — the rule compares per car + key + condition, and a condition word Roam cannot use on this
--      figure waits as `unknown_condition`, naming the word (C4c-1).
--   8. mm_decide_newer_edition — the same comparison, and the raw-key prefilter learns the new source keys.
--   9. mm_decide_spec_row — the plain sentence for an unknown condition.
--  10. maintenance_manual_spec_approve — the one writer: a base figure to catalog_spec_value (or vehicle_catalog),
--      an option figure to catalog_spec_value_option under its condition, a tyre under its own condition. History and
--      undo as today.
--  11. mm_decide_undo — puts an option row back like every other write.
--  12. The resolved-key index is rebuilt (R4b-04: the new keys change what resolves where) and one
--      public.mm_decide_rule_change row is written (R3-12: without it the walk passes over every book).
--
-- The rule is still ONE read-only function (public.mm_decide_classify) and the only catalogue writer is still
-- public.maintenance_manual_spec_approve.

-- ---------------------------------------------------------------------------
-- 1. The fixed list of conditions (C4c-1)
-- ---------------------------------------------------------------------------
-- Every code below is reached by at least one real printed remark (checked against the live remarks of the 2,559
-- waiting values on 3 Dec). `family` says how the word decides:
--   option — the named figure is an option of the car (a cold-climate coolant, a rear-heater coolant, an LSD
--            differential oil, a full-load tyre pressure). It is stored as an option row and the plain figure stays
--            the base.
--   narrow — the word names a kind of car the catalogue has a column for (drive, gearbox, turbo, fuel). Placement
--            narrows the cars with it; a car recorded with both (or blank) takes the figure as an option row.
CREATE TABLE IF NOT EXISTS public.spec_condition (
  code text PRIMARY KEY,
  name text NOT NULL,
  family text NOT NULL,
  keys text[] NOT NULL,
  sort integer NOT NULL,
  CONSTRAINT spec_condition_code_check CHECK (code ~ '^[a-z][a-z0-9_]*$'),
  CONSTRAINT spec_condition_name_check CHECK (length(btrim(name)) >= 3),
  CONSTRAINT spec_condition_family_check CHECK (family IN ('option', 'narrow')),
  CONSTRAINT spec_condition_keys_check CHECK (cardinality(keys) > 0),
  CONSTRAINT spec_condition_sort_check CHECK (sort >= 0)
);

COMMENT ON TABLE public.spec_condition IS
  'The fixed list of conditions a printed figure can be the option of (C4c-1). One code per real condition; the words that map to it live in private.mm_spec_condition_for. Dominion shows the name under the base figure and on the check screen.';
COMMENT ON COLUMN public.spec_condition.keys IS
  'The spec keys this condition may qualify: "*" = any key, "tyre" = a tyre row, "differential*" = every differential key, else the exact key. A word on any other key maps to nothing and the value keeps waiting.';
COMMENT ON COLUMN public.spec_condition.family IS
  'option: the named figure is an option and is stored in catalog_spec_value_option. narrow: the word names a kind of car; the car''s own row decides base or option (C4c-3).';

ALTER TABLE public.spec_condition ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.spec_condition FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.spec_condition TO service_role;

INSERT INTO public.spec_condition (code, name, family, keys, sort) VALUES
  ('cold_climate', 'Cold climate specification', 'option',
   ARRAY['coolant_capacity_l', 'hybrid_coolant_capacity_l', 'intercooler_coolant_capacity_l',
         'fc_stack_coolant_capacity_l', 'washer_capacity_l', 'washer_fluid', 'battery_jis', 'battery_type'], 10),
  ('rear_heater', 'Rear heater / rear air conditioner', 'option',
   ARRAY['coolant_capacity_l', 'hybrid_coolant_capacity_l', 'intercooler_coolant_capacity_l',
         'fc_stack_coolant_capacity_l'], 20),
  ('rear_wiper', 'Rear wiper', 'option', ARRAY['washer_capacity_l', 'washer_fluid'], 30),
  ('lsd', 'Limited-slip differential', 'option', ARRAY['differential*'], 40),
  ('diff_lock', 'Differential lock', 'option', ARRAY['differential*'], 50),
  ('full_load', 'Full load', 'option', ARRAY['tyre'], 60),
  ('drive_4wd', '4WD', 'narrow', ARRAY['*'], 70),
  ('drive_2wd', '2WD', 'narrow', ARRAY['*'], 80),
  ('gearbox_automatic', 'Automatic gearbox', 'narrow', ARRAY['*'], 90),
  ('gearbox_manual', 'Manual gearbox', 'narrow', ARRAY['*'], 100),
  ('turbo', 'Turbo', 'narrow', ARRAY['*'], 110),
  ('fuel_diesel', 'Diesel', 'narrow', ARRAY['*'], 120),
  ('fuel_gasoline', 'Gasoline', 'narrow', ARRAY['*'], 130)
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name, family = EXCLUDED.family, keys = EXCLUDED.keys, sort = EXCLUDED.sort;

-- ---------------------------------------------------------------------------
-- 2. The option figures (C4c-2)
-- ---------------------------------------------------------------------------
-- One row per car + key + condition: "coolant 7.2 L, cold climate specification". The plain figure stays in
-- catalog_spec_value (one row per car + key), so a car holds its base plus any number of options.
CREATE TABLE IF NOT EXISTS public.catalog_spec_value_option (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spec_key text NOT NULL REFERENCES public.spec_key(key),
  vehicle_catalog_id uuid NOT NULL REFERENCES public.vehicle_catalog(id) ON DELETE CASCADE,
  condition_code text NOT NULL REFERENCES public.spec_condition(code),
  value text NOT NULL,
  evidence_url text,
  verified_by uuid,
  verified_at timestamp with time zone NOT NULL DEFAULT now(),
  trust text NOT NULL DEFAULT 'confirmed',
  trust_route text DEFAULT 'maker_document',
  source_note text,
  CONSTRAINT catalog_spec_value_option_value_check CHECK (length(btrim(value)) >= 1),
  CONSTRAINT catalog_spec_value_option_trust_check CHECK (trust IN ('confirmed', 'needs_checking')),
  CONSTRAINT catalog_spec_value_option_trust_route_check CHECK (trust_route IS NULL OR trust_route IN ('a', 'b', 'c', 'owner_browser', 'maker_document')),
  CONSTRAINT catalog_spec_value_option_evidence_needed CHECK (
    trust = 'needs_checking' OR btrim(COALESCE(evidence_url, '')) <> ''
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS catalog_spec_value_option_car
  ON public.catalog_spec_value_option (spec_key, vehicle_catalog_id, condition_code);
CREATE INDEX IF NOT EXISTS catalog_spec_value_option_key
  ON public.catalog_spec_value_option (spec_key, vehicle_catalog_id);

COMMENT ON TABLE public.catalog_spec_value_option IS
  'An option figure per car + key + condition (C4c-2): the coolant "with rear heater", the differential oil "with LSD", the washer "with rear wiper". The base figure stays in catalog_spec_value; written only by public.maintenance_manual_spec_approve, with history and undo like every other value.';
COMMENT ON COLUMN public.catalog_spec_value_option.condition_code IS
  'Which option this figure is, from public.spec_condition (rear_heater, cold_climate, lsd, diff_lock, rear_wiper, drive_4wd, drive_2wd, gearbox_automatic, gearbox_manual, turbo, fuel_diesel, fuel_gasoline).';

ALTER TABLE public.catalog_spec_value_option ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.catalog_spec_value_option FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.catalog_spec_value_option TO service_role;

-- ---------------------------------------------------------------------------
-- 3. A tyre's own condition: the full-load pressure (C4c-1)
-- ---------------------------------------------------------------------------
ALTER TABLE public.vehicle_tyre ADD COLUMN IF NOT EXISTS condition_code text;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.vehicle_tyre'::regclass
      AND conname = 'vehicle_tyre_condition_code_fkey'
  ) THEN
    ALTER TABLE public.vehicle_tyre
      ADD CONSTRAINT vehicle_tyre_condition_code_fkey
      FOREIGN KEY (condition_code) REFERENCES public.spec_condition(code);
  END IF;
END;
$$;

COMMENT ON COLUMN public.vehicle_tyre.condition_code IS
  'A tyre presssure the book prints for a condition (the full-load figure). NULL is the ordinary pressure. One row per car + position + size + condition.';

-- One row per car + position + size + condition; the plain row keeps the old guarantee (condition_code IS NULL).
CREATE UNIQUE INDEX IF NOT EXISTS vehicle_tyre_condition_key
  ON public.vehicle_tyre (vehicle_catalog_id, "position", size, condition_code)
  WHERE condition_code IS NOT NULL;

-- The old unique constraint named (car, position, size) only, so a full-load pressure could never sit beside the
-- ordinary one. It is replaced by two partial indexes with the same meaning — one for the base rows, one per
-- condition. public.maintenance_manual_spec_approve and public.mm_decide_undo are the only writers of this table.
ALTER TABLE public.vehicle_tyre DROP CONSTRAINT IF EXISTS vehicle_tyre_version_position_size_key;
CREATE UNIQUE INDEX IF NOT EXISTS vehicle_tyre_base_key
  ON public.vehicle_tyre (vehicle_catalog_id, "position", size)
  WHERE condition_code IS NULL;

-- The size the page prints is the ordinary size: a conditioned row never rewrites the car's tyre size spec.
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
  ORDER BY t.is_optional, t.size
  LIMIT 1;
  SELECT t.* INTO v_rear
  FROM public.vehicle_tyre t
  WHERE t.vehicle_catalog_id = p_vehicle_catalog_id
    AND t.position = 'rear'
    AND t.condition_code IS NULL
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
-- 4. The one mapping: printed words -> (condition, with/without) (C4c-1)
-- ---------------------------------------------------------------------------
-- The remarks are read the way every other mapping reads them: lower case, every punctuation mark becomes a space,
-- one space each side, so a whole word is " word ". `mm_spec_condition_for` answers:
--
--   NULL         the remark names no condition Roam records, or it says "without / except" — this is the BASE figure.
--   '<code>'     this figure is the option for that condition.
--   '!<code>'    the remark says "without / except X": the figure is the base one, and the words are recorded.
--   '?<code>'    Roam knows the condition word but it cannot qualify this figure's key (a rear wiper on a tyre): the
--                value keeps waiting with "Roam does not know the condition 'X' for this figure". Never guessed.
--
-- Keep in step with conditionOf() in packages/vehicle-catalog-core/src/specCondition.ts and the fleet-server copy.

-- The keys a code may qualify: "*" any, "tyre" a tyre row, "differential*" every differential key, else exact.
CREATE OR REPLACE FUNCTION private.mm_condition_qualifies(p_code text, p_kind text, p_key text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
AS $function$
BEGIN
  -- Claude R4c-01: PL/pgSQL, not SQL: it is called from inside other functions once per value and car, and a nested
  -- SQL function is planned again on every call on Postgres 17 (R4b-02). PL/pgSQL keeps its plan for the session.
  RETURN (
    SELECT EXISTS (
      SELECT 1
      FROM public.spec_condition c
      CROSS JOIN LATERAL unnest(c.keys) AS k(allowed)
      WHERE c.code OPERATOR(pg_catalog.=) p_code
        AND (
          k.allowed OPERATOR(pg_catalog.=) '*'
          OR (k.allowed OPERATOR(pg_catalog.=) 'tyre' AND p_kind OPERATOR(pg_catalog.=) 'tyre')
          OR (right(k.allowed, 1) OPERATOR(pg_catalog.=) '*'
              AND left(p_key, length(k.allowed) - 1) OPERATOR(pg_catalog.=) left(k.allowed, length(k.allowed) - 1))
          OR k.allowed OPERATOR(pg_catalog.=) p_key
        )
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION private.mm_spec_condition_for(p_kind text, p_key text, p_applies_to text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
BEGIN
  -- Claude R4c-01: PL/pgSQL, not SQL: it is called from inside other functions once per value and car, and a nested
  -- SQL function is planned again on every call on Postgres 17 (R4b-02). PL/pgSQL keeps its plan for the session.
  RETURN (
    WITH t AS (
      SELECT ' ' || btrim(regexp_replace(
               translate(lower(COALESCE(p_applies_to, '')),
                         '—–‐‑−-_(),/+&.:;''’"“”（）[]{}',
                         repeat(' ', 40)),
               '\s+', ' ', 'g')) || ' ' AS p
    ),
    hit AS (
      -- The same order as CONDITION_WORD_RULES: the first rule that appears in the remark wins.
      SELECT 1 AS pri,
             regexp_instr(p, '\m(cold ?climate|cold ?region|cold ?area|cold ?weather|cold ?spec)( specification)?( vehicles?)?\M|寒冷地(仕様|対策)|コールド(ディストリクト|エリア)(仕様)?') AS pos,
             'cold_climate'::text AS code FROM t
      UNION ALL SELECT 2, regexp_instr(p, '\mrear (heater|a c|air conditioner|air conditioning|auto air conditioner|auto air conditioning|automatic air conditioner|automatic air conditioning|cooler)\M|\mrear heater\M|リアヒーター|後席エアコン|リアエアコン|リアオートエアコン'), 'rear_heater' FROM t
      UNION ALL SELECT 3, regexp_instr(p, '\mrear (window )?wiper\M|リヤワイパー|リアワイパー|後方ワイパー'), 'rear_wiper' FROM t
      UNION ALL SELECT 4, regexp_instr(p, '\mdifferential lock\M|\mdiff lock\M|デフロック|差動(装置)?ロック'), 'diff_lock' FROM t
      UNION ALL SELECT 5, regexp_instr(p, '\mlsd\M|limited slip differential|torque ?sensing lsd'), 'lsd' FROM t
      UNION ALL SELECT 6, regexp_instr(p, '\mfull ?load(ed)?\M|\mfully loaded\M|\mladen\M'), 'full_load' FROM t
      -- Claude R4c-06: the same words as CONDITION_WORD_RULES on every key, and a gearbox word before a drive word
      -- ("1.5L gasoline FF automatic" is the automatic's figure). A bare "automatic" on a coolant key is still safe:
      -- "rear automatic air conditioning" is caught first by rear_heater.
      UNION ALL SELECT 7, regexp_instr(p, '\ma t\M|\mautomatic\M|\mcvt\M|\me cvt\M|\mmultidrive\M|\d+ ?speed automatic\M|オートマチック|CVT'), 'gearbox_automatic' FROM t
      UNION ALL SELECT 8, regexp_instr(p, '\mm t\M|\mmanual\M|\d+ ?speed manual\M|\mmt\M|マニュアル|MT'), 'gearbox_manual' FROM t
      UNION ALL SELECT 9, regexp_instr(p, '\m4wd\M|\mawd\M|\m4x4\M|four ?wheel drive|四駆|四輪駆動'), 'drive_4wd' FROM t
      UNION ALL SELECT 10, regexp_instr(p, '\m2wd\M|\mfwd\M|\mff\M|\mf f\M|\mfr\M|\mrwd\M|front ?wheel drive|rear ?wheel drive|二駆|前輪駆動|後輪駆動'), 'drive_2wd' FROM t
      UNION ALL SELECT 11, regexp_instr(p, '\mturbo(charged|charger|charge)?\M|ターボ'), 'turbo' FROM t
      UNION ALL SELECT 12, regexp_instr(p, '\mdiesel\M|ディーゼル|軽油'), 'fuel_diesel' FROM t
      UNION ALL SELECT 13, regexp_instr(p, '\mgasoline\M|\mpetrol\M|\munleaded\M|ガソリン'), 'fuel_gasoline' FROM t
    ),
    first AS (
      SELECT h.code, h.pos, (SELECT t.p FROM t) AS p
      FROM hit h
      WHERE h.pos > 0
      ORDER BY h.pri
      LIMIT 1
    )
    SELECT CASE
      -- "without / except X": the same base figure, and the words are recorded as such. The negation counts only when
      -- it stands next to the word (at most three words between, and never across a comma — the commas are spaces here,
      -- so the words are counted instead).
      WHEN NOT private.mm_condition_qualifies(first.code, p_kind, p_key) THEN '?' || first.code
      WHEN substr(first.p, greatest(1, first.pos - 30), greatest(0, least(30, first.pos - 1)))
           OPERATOR(pg_catalog.~) '\m(except|without|no|not|non)\M( [a-z0-9]+){0,3} $' THEN '!' || first.code
      ELSE first.code
    END
    FROM first
  );
END;
$function$;

COMMENT ON FUNCTION private.mm_spec_condition_for(text, text, text) IS
  'C4c-1: the ONE mapping from a printed remark onto the fixed condition list. NULL = no condition (the base figure), code = the option, !code = "without X" (base), ?code = Roam knows the word but not for this key (the value waits). Mirrored by conditionOf() in packages/vehicle-catalog-core/src/specCondition.ts.';

-- ---------------------------------------------------------------------------
-- 5. The car's own row decides a narrow condition (C4c-3)
-- ---------------------------------------------------------------------------
-- A drive / gearbox / turbo / fuel word narrows by the car's own catalogue row when that row names one figure: the
-- printed figure is that car's base. A car that names the OPPOSITE figure is another car's car and this value is not
-- its figure at all. Only a car recorded with both (or blank) takes it as an option row with that condition. Every
-- other condition is an option of the car, never its base.
--
--   'base'   the car's own row is this very figure: write it to catalog_spec_value (the car's base value)
--   'option' the car is this kind of car: write it to catalog_spec_value_option under this condition
--   'other'  the car's own row names the other figure: this value is not for this car (approve refuses that car)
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
             lower(COALESCE(p_drivetrain, '')) AS dr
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
        ((SELECT f FROM w) ~ '\mturbo') AS turbo_named,
        ((SELECT f FROM w) ~ '\mdiesel\M') AND ((SELECT f FROM w) !~ '\m(gasoline|petrol)\M') AS diesel_only,
        ((SELECT f FROM w) ~ '\m(gasoline|petrol)\M') AND ((SELECT f FROM w) !~ '\mdiesel\M') AS gasoline_only
    )
    SELECT CASE p_code
      WHEN 'drive_4wd' THEN CASE WHEN j.four_only THEN 'base' WHEN j.two_only THEN 'other' ELSE 'option' END
      WHEN 'drive_2wd' THEN CASE WHEN j.two_only THEN 'base' WHEN j.four_only THEN 'other' ELSE 'option' END
      WHEN 'gearbox_automatic' THEN CASE WHEN j.auto_only THEN 'base' WHEN j.manual_only THEN 'other' ELSE 'option' END
      WHEN 'gearbox_manual' THEN CASE WHEN j.manual_only THEN 'base' WHEN j.auto_only THEN 'other' ELSE 'option' END
      WHEN 'turbo' THEN CASE WHEN j.turbo_named THEN 'base' ELSE 'option' END
      WHEN 'fuel_diesel' THEN CASE WHEN j.diesel_only THEN 'base' WHEN j.gasoline_only THEN 'other' ELSE 'option' END
      WHEN 'fuel_gasoline' THEN CASE WHEN j.gasoline_only THEN 'base' WHEN j.diesel_only THEN 'other' ELSE 'option' END
      ELSE 'option'
    END
    FROM j
  );
END;
$function$;

COMMENT ON FUNCTION private.mm_condition_state(text, text, text, text, text) IS
  'C4c-3: what a printed condition word means for ONE car. base = the car''s own row is this figure (write to catalog_spec_value); option = the car is this kind of car (write to catalog_spec_value_option); other = the row names the opposite figure, this value is not for this car.';

-- The option condition a value is for THAT CAR: the words' condition, except where the car's own row decides it (the
-- figure is then the car's base and this answers NULL).
CREATE OR REPLACE FUNCTION private.mm_spec_condition_of(p_kind text, p_key text, p_applies_to text, p_car_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
AS $function$
BEGIN
  -- Claude R4c-01: PL/pgSQL, not SQL: it is called from inside other functions once per value and car, and a nested
  -- SQL function is planned again on every call on Postgres 17 (R4b-02). PL/pgSQL keeps its plan for the session.
  RETURN (
    WITH n AS (
      SELECT private.mm_spec_condition_for(p_kind, p_key, p_applies_to) AS note
    )
    SELECT CASE
      WHEN (SELECT note FROM n) IS NULL OR left((SELECT note FROM n), 1) IN ('!', '?') THEN NULL
      WHEN private.mm_condition_state(
             (SELECT note FROM n),
             vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
             concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel)) = 'option' THEN (SELECT note FROM n)
      ELSE NULL
    END
    FROM public.vehicle_catalog vc
    WHERE vc.id OPERATOR(pg_catalog.=) p_car_id
  );
END;
$function$;

COMMENT ON FUNCTION private.mm_spec_condition_of(text, text, text, uuid) IS
  'C4c-2/C4c-3: the condition an option figure is stored under for ONE car, or NULL when the figure is the car''s base (its own row decides the word, or there is no condition word). The decide rule compares per car + key + condition with this.';

-- ---------------------------------------------------------------------------
-- 6. The four systems get their own keys (C4c-4)
-- ---------------------------------------------------------------------------
-- Before this, a front differential figure waited (Roam's differential key is the rear one), a clutch fluid waited, a
-- gearbox / transfer total (dry) capacity waited, and a power-steering fluid waited — 270 live values. Each is its own
-- system, so each gets its own key rather than being written under another part's key (S2).
INSERT INTO public.spec_key (key, label, value_type, unit) VALUES
  ('differential_front_oil_capacity_l', 'Front differential oil capacity', 'number', 'L'),
  ('differential_front_oil_grade', 'Front differential oil grade', 'text', NULL),
  ('clutch_fluid', 'Clutch fluid', 'text', NULL),
  ('transmission_total_capacity_l', 'Transmission total (dry) capacity', 'number', 'L'),
  ('transfer_total_capacity_l', 'Transfer total (dry) capacity', 'number', 'L'),
  ('power_steering_fluid', 'Power-steering fluid', 'text', NULL)
ON CONFLICT (key) DO UPDATE
SET label = EXCLUDED.label, value_type = EXCLUDED.value_type, unit = EXCLUDED.unit;

INSERT INTO public.mm_spec_range (key, min_value, max_value, unit, note) VALUES
  ('differential_front_oil_capacity_l', 0.2, 3.0, 'L', 'A front differential/diff box holds 0.3-1.5 L; a large one under 3 L. The total (dry) fill is a different key.'),
  ('transmission_total_capacity_l', 1.5, 20.0, 'L', 'A gearbox total (dry) fill: 4-9 L typical, a large truck box up to ~18 L. Always at least the drain figure.'),
  ('transfer_total_capacity_l', 0.5, 5.0, 'L', 'A transfer case total (dry) fill: 1-3 L typical, the largest ~4.5 L. Always at least the drain figure.')
ON CONFLICT (key) DO UPDATE
SET min_value = EXCLUDED.min_value, max_value = EXCLUDED.max_value, unit = EXCLUDED.unit, note = EXCLUDED.note;

CREATE OR REPLACE FUNCTION public.mm_spec_key_for(p_key text, p_applies_to text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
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
    WHEN p_key NOT IN ('power_steering_fluid') AND COALESCE(p_applies_to, '') ~* 'power steering|パワーステアリング'
      THEN 'power_steering_fluid'
    ELSE p_key
  END;
$function$;


-- ---------------------------------------------------------------------------
-- 7. The decide rule compares per car + key + condition (C4c-2)
-- ---------------------------------------------------------------------------
-- Copied from the live function (20261203191600) with exactly these changes:
--   * `cond` — the condition words the page printed (private.mm_spec_condition_for). A value whose word Roam knows but
--     cannot use on its key waits as `unknown_condition`, naming the word (C4c-1).
--   * every comparison is per car + key + CONDITION: two books printing "with rear heater 13.2 L" agree, and a
--     "with" figure never clashes with the plain one (C4c-2).
--   * a car whose own row decides a drive / gearbox / turbo / fuel word is that figure's base; a car recorded with
--     both (or blank) takes it as an option row (C4c-3) — private.mm_spec_condition_of does both.
--   * the catalogue check knows the option table and a tyre's own condition.
-- The return columns are unchanged, so no DROP is needed; R4b-02 (no SET on the per-row helpers) still holds.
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
           (c.ok_position AND c.ok_condition AND c.ok_confidence AND c.ok_car AND c.ok_note AND c.ok_key AND c.ok_covered) AS proved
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
           CASE WHEN s.kind = 'tyre'
                THEN upper(regexp_replace(COALESCE(s.value ->> 'size', ''), '\s+', '', 'g'))
           END AS tyre_size,
           CASE WHEN s.kind = 'tyre'
                THEN NULLIF(regexp_replace(COALESCE(s.value ->> 'pressure_kpa', ''), '[^0-9]', '', 'g'), '')::integer
           END AS tyre_pressure,
           -- C4c-2: the condition is per car — a drive word decides base or option on the car's own row.
           private.mm_spec_condition_of(s.kind, s.key, s.applies_to, vc) AS cond,
           vc AS car
    FROM public.maintenance_manual_spec_row s
    JOIN unnest(s.version_ids) AS vc ON true
    WHERE s.status IN ('draft', 'active')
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
            AND x.cond IS NOT DISTINCT FROM private.mm_spec_condition_of(p.kind, p.key, p.applies_to, x.car)
            AND x.core <> p.core
        )) AS clash_same_book,
        -- G8-1: a tyre clashes only at the SAME size with a DIFFERENT pressure; another size never clashes.
        -- G8-3: an OLDER edition of the same market never decides for this book, so it is not a clash.
        EXISTS (
          SELECT 1 FROM claims x
          WHERE x.manual_id <> p.manual_id
            AND x.kind = p.kind
            AND x.spec_key = p.spec_key
            AND x.car = ANY (p.version_ids)
            AND x.cond IS NOT DISTINCT FROM private.mm_spec_condition_of(p.kind, p.key, p.applies_to, x.car)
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
            AND x.cond IS NOT DISTINCT FROM private.mm_spec_condition_of(p.kind, p.key, p.applies_to, x.car)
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
-- 8. The newer edition, per car + key + condition (C4c-2)
-- ---------------------------------------------------------------------------
-- Copied from the live function (R3-10's fast version) with: the condition compared between the two books for this
-- car, and the raw-key prefilter widened to the keys that now resolve to another key (C4c-4).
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
           private.mm_spec_condition_of(r.kind, r.key, r.applies_to, p_car_id) AS rcond
    FROM public.maintenance_manual_spec_row r
    JOIN public.maintenance_manual m ON m.id = r.manual_id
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
     -- C4c-2: two books compare one condition with the same condition, never an option with the base figure.
     AND private.mm_spec_condition_of(a.kind, a.key, a.applies_to, p_car_id) IS NOT DISTINCT FROM r0.rcond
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
  WHERE public.mm_manual_covers_car(o.id, p_car_id) IS NULL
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
        AND private.mm_spec_condition_of(b.kind, b.key, b.applies_to, p_car_id) IS NOT DISTINCT FROM r0.rcond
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
-- 9. The plain sentence for an unknown condition (C4c-1)
-- ---------------------------------------------------------------------------
-- Copied from the live function with one new branch: `unknown_condition` names the condition word Roam knows but cannot
-- use on this figure's key. The return columns are unchanged, so no DROP is needed.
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
    SELECT sc.name INTO v_cond_name FROM public.spec_condition sc WHERE sc.code = substr(v_cond_note, 2);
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
-- 10. The one writer files an option figure under its condition (C4c-2)
-- ---------------------------------------------------------------------------
-- Copied from the live function with exactly these changes:
--   * v_cond_code — the condition the page printed for this value (private.mm_spec_condition_for), when it is one the
--     key can carry.
--   * per car (C4c-3): the car's own row decides a drive / gearbox / turbo / fuel word. `base` writes the car's base
--     value as today; `option` writes catalog_spec_value_option under the condition; `other` refuses that car (skipped
--     and listed, CR-06) because the figure is another car's.
--   * a tyre's condition is written on the tyre row itself (vehicle_tyre.condition_code, the full-load pressure).
--   * S4(a) compares one condition with the same condition, so a book's "with rear heater" figure never refuses its
--     plain one.
-- The return columns are unchanged.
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
  v_state text;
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
  -- C4c-1: the condition the page printed for this figure. `!x` (without / except) is the base figure, and a bulb's
  -- key is a lamp position, so neither carries an option.
  v_cond_note := private.mm_spec_condition_for(r.kind, r.key, r.applies_to);
  IF v_cond_note IS NOT NULL AND left(v_cond_note, 1) NOT IN ('!', '?') AND r.kind <> 'bulb' THEN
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

    -- C4c-3: the car's own row decides a drive / gearbox / turbo / fuel word. When it names the opposite figure this
    -- value is not that car's, so it is skipped and listed — never written on the wrong car.
    v_state := NULL;
    IF v_cond_code IS NOT NULL THEN
      SELECT private.mm_condition_state(v_cond_code, vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
                                        concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel)),
             NULLIF(btrim(concat_ws(' ', vc.drivetrain, vc.transmission)), '')
        INTO v_state, v_car_words
      FROM public.vehicle_catalog vc WHERE vc.id = v_id;
      v_state := COALESCE(v_state, 'option');
      IF v_state = 'other' THEN
        written_version_id := v_id;
        target_table := NULL;
        old_value := NULL;
        new_value := NULL;
        changed := false;
        refused_reason := format(
          'the catalogue records this car as %s, so the %s figure is another car''s figure',
          COALESCE(v_car_words, 'a different drive or gearbox'), v_cond_code);
        RETURN NEXT;
        CONTINUE;
      END IF;
    END IF;
    v_is_option := (v_cond_code IS NOT NULL AND v_state = 'option');
    v_this_cond := CASE WHEN v_is_option THEN v_cond_code ELSE NULL END;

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
-- 11. Undo puts an option row back (C4c-2)
-- ---------------------------------------------------------------------------
-- Copied from the live function with two changes: the option table is undone like every other write, and a tyre's row
-- is matched and restored with its own condition.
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
    SELECT s.id, s.manual_id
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
        -- C4c-2: the option figure goes back exactly like a base one, under its own condition.
        IF v_car IS NOT NULL AND (h.before ->> 'spec_key') IS NOT NULL AND (h.before ->> 'condition') IS NOT NULL THEN
          IF v_before IS NULL THEN
            DELETE FROM public.catalog_spec_value_option s
            WHERE s.spec_key = h.before ->> 'spec_key'
              AND s.vehicle_catalog_id = v_car
              AND s.condition_code = h.before ->> 'condition'
              AND s.value = h.after ->> 'value';
          ELSE
            UPDATE public.catalog_spec_value_option s
            SET value = v_before
            WHERE s.spec_key = h.before ->> 'spec_key'
              AND s.vehicle_catalog_id = v_car
              AND s.condition_code = h.before ->> 'condition'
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
                ON CONFLICT (vehicle_catalog_id, position, size) WHERE condition_code IS NULL DO UPDATE
                SET pressure_kpa = EXCLUDED.pressure_kpa;
              ELSE
                INSERT INTO public.vehicle_tyre (vehicle_catalog_id, position, size, pressure_kpa, condition_code)
                VALUES (v_car, v_pos, v_size, v_pressure, v_cond)
                ON CONFLICT (vehicle_catalog_id, position, size, condition_code) WHERE condition_code IS NOT NULL DO UPDATE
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
            AND b.manual_id IS NOT DISTINCT FROM NULLIF(h.after ->> 'manual_id', '')::uuid
            AND COALESCE(b.bulb_ref, '') = COALESCE(h.after ->> 'bulb_ref', '')
        ) THEN
          v_kept := v_kept + 1;
        ELSIF v_car IS NOT NULL AND v_pos IS NOT NULL THEN
          IF v_before IS NULL THEN
            DELETE FROM public.vehicle_bulb b
            WHERE b.vehicle_catalog_id = v_car AND b.position = v_pos;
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
            WHERE b.vehicle_catalog_id = v_car AND b.position = v_pos;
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
        updated_at = now()
    WHERE s.id = r.id;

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

REVOKE ALL ON FUNCTION private.mm_condition_qualifies(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_condition_qualifies(text, text, text) TO service_role;
REVOKE ALL ON FUNCTION private.mm_spec_condition_for(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_spec_condition_for(text, text, text) TO service_role;
REVOKE ALL ON FUNCTION private.mm_condition_state(text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_condition_state(text, text, text, text, text) TO service_role;
REVOKE ALL ON FUNCTION private.mm_spec_condition_of(text, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_spec_condition_of(text, text, text, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.mm_spec_key_for(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_spec_key_for(text, text) TO service_role;
REVOKE ALL ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) TO service_role;
REVOKE ALL ON FUNCTION public.mm_decide_newer_edition(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_newer_edition(uuid, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.mm_decide_spec_row(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_spec_row(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid, text, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.mm_decide_undo(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_undo(uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 12. The resolved-key index is rebuilt, and the walk is told the rule changed (R4b-04 / R3-12)
-- ---------------------------------------------------------------------------
-- C4c-4 changes what mm_spec_key_for resolves (a front differential, a total fill, a clutch or power-steering fluid),
-- and mm_spec_key_of is the index's expression: without this REINDEX the index answers the old keys.
DO $$
BEGIN
  IF to_regclass('public.mm_spec_row_resolved_key') IS NOT NULL THEN
    REINDEX INDEX public.mm_spec_row_resolved_key;
    ANALYZE public.maintenance_manual_spec_row;
  END IF;
END;
$$;

-- R3-12: a rule change makes every book count as not decided, so the walk decides it under today's rule. Without this
-- row the walk passes over all 538 books and nothing is decided.
INSERT INTO public.mm_decide_rule_change (note)
VALUES ('Step 4c: conditions are a fixed list and an option figure is its own row (C4c-1..7); four systems got their own keys (front differential, clutch, transmission/transfer total, power steering)');

NOTIFY pgrst, 'reload schema';



-- ----------------------------------------------------------------------------
-- Read-only checks after the paste: every line must be true.
-- ----------------------------------------------------------------------------
select
  (select count(*) from public.spec_condition) as conditions,
  private.mm_spec_condition_for('fluid', 'coolant_capacity_l', 'Gasoline, with rear heater') as with_rear_heater,
  private.mm_spec_condition_for('fluid', 'coolant_capacity_l', 'Gasoline, without rear heater') as without_rear_heater,
  private.mm_spec_condition_for('tyre', 'front', 'With rear wiper, standard tyre') as rear_wiper_on_a_tyre,
  private.mm_spec_condition_for('fluid', 'washer_capacity_l', 'With rear wiper') as rear_wiper_on_the_washer,
  private.mm_condition_state('drive_4wd', '4WD', 'AT', '2TR-FE', 'Diesel') as a_4wd_car,
  private.mm_condition_state('drive_4wd', 'FF', 'AT', '2TR-FE', 'Petrol') as an_ff_car,
  public.mm_spec_key_for('differential_oil_capacity_l', 'Front, 4WD') as front_differential_key,
  public.mm_spec_key_for('brake_fluid', 'Clutch fluid (manual transmission)') as clutch_key,
  public.mm_spec_key_for('transmission_fluid_capacity_l', 'A/T (total capacity)') as total_capacity_key,
  public.mm_spec_key_for('washer_capacity_l', 'Power steering') as power_steering_key,
  (select count(*) from public.spec_key where key in ('differential_front_oil_capacity_l','differential_front_oil_grade','clutch_fluid','transmission_total_capacity_l','transfer_total_capacity_l','power_steering_fluid')) as new_keys,
  (select count(*) from public.mm_spec_range where key in ('differential_front_oil_capacity_l','transmission_total_capacity_l','transfer_total_capacity_l')) as new_ranges,
  to_regclass('public.catalog_spec_value_option') is not null as option_table,
  (select count(*) from public.catalog_spec_value_option) as option_rows,
  (select count(*) from pg_indexes where schemaname='public' and indexname in ('catalog_spec_value_option_car','vehicle_tyre_condition_key','vehicle_tyre_base_key')) as new_indexes,
  to_regprocedure('private.mm_spec_condition_of(text,text,text,uuid)') is not null as condition_of,
  (select count(*) from public.mm_decide_rule_change) as rule_change_rows,
  pg_get_functiondef('public.mm_decide_classify(uuid,uuid,uuid,integer)'::regprocedure) like '%unknown_condition%' as classify_knows_unknown_condition,
  pg_get_functiondef('public.maintenance_manual_spec_approve(uuid,uuid[],uuid,text,uuid)'::regprocedure) like '%catalog_spec_value_option%' as approve_writes_options;

-- The heaviest book's decide step, timed (R3-11 budget: a book must stay under 2 s, the walk under 10 s / 20 s).
with big as (
  select s.manual_id
  from public.maintenance_manual_spec_row s
  where s.status = 'draft'
  group by s.manual_id
  order by count(*) desc
  limit 1
), t0 as (
  select clock_timestamp() as at
), run as (
  select count(*) as values_seen
  from big b, lateral public.mm_decide_classify(b.manual_id, null, null, null) c
)
select (select values_seen from run) as biggest_book_values,
       round(extract(epoch from clock_timestamp() - (select at from t0)) * 1000) as classify_ms;

-- Logbook: record the version (the committed migration must NOT contain this line).
insert into supabase_migrations.schema_migrations (version, name) values ('20261203201219', 'mm_step4c_conditions') on conflict (version) do nothing;

commit;