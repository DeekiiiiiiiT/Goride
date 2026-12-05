-- ============================================================================
-- Step 4b / G9 = CR-05 PASTE — docs/manuals-self-running-audit.md "Step 4b — bulbs get a fixed list of positions".
-- Paste this WHOLE file into the GoRide SQL editor (project csfllzzastacofsvcdsc) as one transaction.
-- It is the committed migration supabase/migrations/20261203172734_mm_step4b_bulbs.sql, unchanged, plus the
-- read-only checks and the logbook line.
--
-- What it does, in one paste: the fixed lamp-position list (public.bulb_position), the one mapping from a printed lamp
-- name onto a code (private.mm_bulb_position_for), a bulb's value in one shape (bulb ref + watts), bulbs joining the
-- decide rule (mm_decide_classify), the one writer filing a bulb under its code (vehicle_bulb.position = code, the
-- printed name in source_note), and the 240 existing vehicle_bulb rows re-keyed onto codes (newest book wins, the
-- other row recorded in history).
--
-- Nothing deletes a car's bulb value silently: a merged-away row is written to history first, and every check at the
-- end is read-only. The walk's 10 s / 20 s budget (R3-11) is untouched.
-- ============================================================================

begin;
-- Step 4b / G9 = CR-05 (3 Dec 2026, 17:27 UTC) — docs/manuals-self-running-audit.md
-- "Step 4b — bulbs get a fixed list of positions".
--
-- Live 3 Dec: 3,956 bulb values wait, the biggest pile, every one because the rule refuses `kind = 'bulb'` outright
-- (`ok_kind` in mm_decide_classify). What the books print is the same few dozen lamps under 402 different position
-- names ("Headlamp", "Headlamp — Halogen headlamp-equipped vehicles", "Headlamp low beam", "Rear turn signal — Bulb
-- type"…), and the 240 vehicle_bulb rows the owner approved by hand sit under 48 such names, unique per
-- (car, position) — so two spellings of one lamp give one car two rows.
--
-- What this file does, in order:
--   1. public.bulb_position — the fixed list (code, name, group, sort), seeded from the real printed names.
--   2. private.mm_bulb_position_for(key, applies_to) — the ONE mapping: a printed lamp name onto one position code.
--      The same rule lives in packages/vehicle-catalog-core/src/bulbPosition.ts and the fleet-server copy; a name that
--      maps to nothing returns NULL and the value waits — never a guess.
--   3. private.mm_bulb_value_text / private.mm_spec_value_text — a bulb's value is one shape: [bulb ref] [watts],
--      with `watts` and `wattage_w` read as one field.
--   4. private.mm_spec_key_of — the key a value is compared by. For a bulb: its position code, or the printed name
--      when Roam does not know the lamp.
--   5. mm_decide_classify — bulbs stop being refused and go through the same tests as every other value. Without a
--      position code a bulb waits with reason `unknown_lamp` ("Roam does not know the lamp 'X'").
--   6. mm_decide_newer_edition — finds bulb candidates by position code (the raw-key prefilter cannot match a code).
--   7. mm_decide_spec_row — the plain sentence for an unknown lamp and for a bulb that only lacks evidence.
--   8. maintenance_manual_spec_approve — writes vehicle_bulb under the position code, the printed name in source_note,
--      through the same one writer, history and undo as today.
--   9. The 240 existing car rows are re-keyed onto codes here (newest book wins; the other row is recorded in
--      history, never deleted silently).
--
-- The rule is still ONE read-only function (public.mm_decide_classify) and the only catalogue writer is still
-- public.maintenance_manual_spec_approve.

-- ---------------------------------------------------------------------------
-- 1. The fixed list of lamp positions (G9-1)
-- ---------------------------------------------------------------------------
-- Every code below is reached by at least one real printed name (checked against the 402 live names and the 48
-- vehicle_bulb positions on 3 Dec). `"group"` is quoted because GROUP is a reserved word in SQL.
CREATE TABLE IF NOT EXISTS public.bulb_position (
  code text PRIMARY KEY,
  name text NOT NULL,
  "group" text NOT NULL,
  sort integer NOT NULL,
  CONSTRAINT bulb_position_code_check CHECK (code ~ '^[a-z][a-z0-9_]*$'),
  CONSTRAINT bulb_position_name_check CHECK (length(btrim(name)) >= 3),
  CONSTRAINT bulb_position_group_check CHECK ("group" IN ('outside_front', 'outside_rear', 'outside_side', 'inside')),
  CONSTRAINT bulb_position_sort_check CHECK (sort >= 0)
);

COMMENT ON TABLE public.bulb_position IS
  'The fixed list of lamp positions a bulb value is filed under (G9-1). One code per real lamp; a combined lamp keeps its own code (stop/tail is not stop). Dominion shows the group (outside front / outside side / outside rear / inside) and the printed name under the row.';
COMMENT ON COLUMN public.bulb_position.code IS
  'What is written to vehicle_bulb.position and is the spec key of a bulb value (via private.mm_spec_key_of).';
COMMENT ON COLUMN public.bulb_position."group" IS
  'outside_front / outside_side / outside_rear / inside — the headings Dominion groups the list by.';

ALTER TABLE public.bulb_position ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bulb_position FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.bulb_position TO service_role;

INSERT INTO public.bulb_position (code, name, "group", sort) VALUES
  ('headlamp_low_beam',              'Headlamp low beam',                    'outside_front', 10),
  ('headlamp_high_beam',             'Headlamp high beam',                   'outside_front', 20),
  ('headlamp_low_high',              'Headlamp low/high beam (one bulb)',    'outside_front', 30),
  ('front_fog',                      'Front fog lamp',                       'outside_front', 40),
  ('front_turn_signal',              'Front turn signal',                    'outside_front', 50),
  ('front_position',                 'Front position / clearance lamp',      'outside_front', 60),
  ('side_turn_signal',               'Side turn signal',                     'outside_side', 110),
  ('side_marker',                    'Side marker lamp',                     'outside_side', 120),
  ('rear_wheel_lamp',                'Rear wheel lamp',                      'outside_side', 130),
  ('deck_side_lamp',                 'Deck side lamp',                       'outside_side', 140),
  ('rear_turn_signal',               'Rear turn signal',                     'outside_rear', 210),
  ('stop_lamp',                      'Stop lamp',                            'outside_rear', 220),
  ('tail_lamp',                      'Tail lamp',                            'outside_rear', 230),
  ('stop_tail',                      'Stop / tail lamp',                     'outside_rear', 240),
  ('high_mounted_stop',              'High mounted stop lamp',               'outside_rear', 250),
  ('back_up_lamp',                   'Back-up lamp',                         'outside_rear', 260),
  ('rear_fog',                       'Rear fog lamp',                        'outside_rear', 270),
  ('licence_plate',                  'Licence plate lamp',                   'outside_rear', 280),
  ('room_lamp',                      'Room lamp',                            'inside', 310),
  ('front_personal_lamp',            'Front personal / map lamp',            'inside', 320),
  ('rear_personal_lamp',             'Rear personal lamp',                   'inside', 330),
  ('reading_lamp',                   'Reading lamp',                         'inside', 340),
  ('rear_interior_lamp',             'Rear interior lamp',                   'inside', 350),
  ('luggage_room_lamp',              'Luggage room / trunk lamp',            'inside', 360),
  ('vanity_mirror_lamp',             'Vanity mirror lamp',                   'inside', 370),
  ('door_courtesy_lamp',             'Door courtesy lamp',                   'inside', 380),
  ('step_lamp',                      'Step / slide door step lamp',          'inside', 390),
  ('glove_box_lamp',                 'Glove box lamp',                       'inside', 400),
  ('console_illumination',           'Console / cup holder illumination',    'inside', 410),
  ('ashtray_illumination',           'Ashtray illumination',                 'inside', 420),
  ('door_mirror_illumination',       'Door mirror illumination',             'inside', 430),
  ('shift_illumination',             'Shift illumination',                   'inside', 440),
  ('instrument_panel_illumination',  'Instrument panel illumination',        'inside', 450),
  ('footwell_illumination',          'Footwell illumination',                'inside', 460),
  ('scuff_plate_illumination',       'Scuff plate illumination',             'inside', 470),
  ('inside_handle_illumination',     'Inside handle illumination',           'inside', 480),
  ('door_pocket_illumination',       'Door pocket illumination',             'inside', 490),
  ('spot_lamp',                      'Spot lamp',                            'inside', 500)
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name,
    "group" = EXCLUDED."group",
    sort = EXCLUDED.sort;

-- ---------------------------------------------------------------------------
-- 2. The one mapping: a printed lamp name onto one position code (G9-2)
-- ---------------------------------------------------------------------------
-- The printed name is read in four steps, then matched:
--   a. lower case, every dash and every punctuation mark (the underscore included) becomes a space;
--   b. spaces collapse (so a whole word is `' word '`);
--   c. a printed bulb type inside the name ("Bulb type: H4", "…（バルブタイプ：H4）") goes, with the bulb code it names —
--      that is the bulb, not the lamp;
--   d. everything from "except" / "without" / "if equipped" on goes — those say which version or which other lamp the
--      row is about, never which lamp this is.
-- Every fitting word ("Halogen headlamp", "Discharge headlamp", "-equipped vehicles", "LED headlamp", "GR SPORT",
-- "Diesel") is left in the text but never decides anything: the lamp and the beam do.
--
-- A combined lamp keeps its own code: stop + tail is `stop_tail`, never `stop`. A turn signal is the lamp the row
-- starts with ("Side turn signal — Front/side turn signal/hazard" is the side one).
--
-- The underscore is a separator too, so a position CODE reads back as itself (`headlamp_low_beam` -> the same code).
-- That makes the mapping idempotent: the reader may store either the printed words or the code, and a row that is
-- already filed under a code is never mistaken for a lamp Roam does not know.
--
-- KEEP IN SYNC WITH bulbPosition() in packages/vehicle-catalog-core/src/bulbPosition.ts and
-- supabase/functions/_fleet-server/bulb_position.ts. The shared table of real spellings is asserted in
-- supabase/tests/mm_step4b_bulbs_CHECK.sql.
CREATE OR REPLACE FUNCTION private.mm_bulb_position_for(p_key text, p_applies_to text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $fn$
  -- A plain-substring matcher (LIKE) and translate() are used on purpose: this runs once per candidate lamp on
  -- every value the decide step looks at, so the letters are normalised in three C-speed passes and never through a
  -- regular expression unless a regular expression is needed.
  WITH c AS (
    SELECT ' ' || btrim(
           regexp_replace(
             regexp_replace(
               regexp_replace(
                 regexp_replace(
                   translate(lower(concat_ws(' ', p_key, p_applies_to)),
                             '—–‐‑−-_(),/+&.:;''"（）[]{}',
                             repeat(' ', 24)),
                   '\s+', ' ', 'g'),
                 -- the bulb type inside the name, and the bulb code it names: "bulb type h4"
                 '\mbulb type\M( [a-z0-9/-]*\d[a-z0-9/-]*)?', ' ', 'g'),
               -- a condition on the lamp, not the lamp
               '\m(except|without|if equipped)\M.*$', ' ', 'g'),
             '\s+', ' ', 'g')
         ) || ' ' AS p
  ), q AS (
    SELECT p, btrim(p) AS w FROM c
  )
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
COMMENT ON FUNCTION private.mm_bulb_position_for(text, text) IS
  'G9-2: the one mapping from a printed lamp name onto a position code in public.bulb_position, or NULL when Roam does not know the lamp (the value then waits, never guessed). Fitting words (Halogen, Discharge, -equipped vehicles, except LED type) never pick the position. Keep in step with bulbPosition() in packages/vehicle-catalog-core/src/bulbPosition.ts and supabase/functions/_fleet-server/bulb_position.ts.';

REVOKE ALL ON FUNCTION private.mm_bulb_position_for(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_bulb_position_for(text, text) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. A bulb's value in one shape: [bulb ref] [watts] (G9-3)
-- ---------------------------------------------------------------------------
-- `watts` and `wattage_w` are one field (the reader used to write either), and a printed "60/55W" is its number. Two
-- books printing "H4 60/55" and "H4 60/55 W" are one value.
CREATE OR REPLACE FUNCTION private.mm_bulb_value_text(p_ref text, p_watts text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $fn$
  SELECT btrim(concat_ws(' ',
    NULLIF(btrim(COALESCE(p_ref, '')), ''),
    NULLIF(btrim(regexp_replace(COALESCE(p_watts, ''), '[[:space:]]*[wW]$', '', 'g')), '')));
$fn$;

COMMENT ON FUNCTION private.mm_bulb_value_text(text, text) IS
  'G9-3: a bulb value as one text: the bulb number then the watts ("H4 60/55", "W5W 5", "LED"). Used to compare a book value with a car''s vehicle_bulb row and with a second book.';

REVOKE ALL ON FUNCTION private.mm_bulb_value_text(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_bulb_value_text(text, text) TO service_role;

CREATE OR REPLACE FUNCTION private.mm_spec_value_text(p_kind text, p_value jsonb)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $fn$
  SELECT CASE
    WHEN p_kind = 'tyre' THEN concat_ws(' ', NULLIF(btrim(COALESCE(p_value ->> 'size', '')), ''), NULLIF(btrim(COALESCE(p_value ->> 'pressure_kpa', '')), ''))
    -- G9-3: `watts` and `wattage_w` are one field.
    WHEN p_kind = 'bulb' THEN private.mm_bulb_value_text(p_value ->> 'bulb_ref', COALESCE(p_value ->> 'wattage_w', p_value ->> 'watts'))
    ELSE COALESCE(p_value ->> 'value', '')
  END;
$fn$;

COMMENT ON FUNCTION private.mm_spec_value_text(text, jsonb) IS
  'The words a value is shown and compared by: a tyre by size + pressure, a bulb by bulb number + watts (G9-3: watts = wattage_w), everything else its value. Keep in step with valueText in packages/vehicle-catalog-core/src/manualPlacement.ts and supabase/functions/_fleet-server/manual_placement.ts.';

-- ---------------------------------------------------------------------------
-- 4. The key a value is compared by: a bulb's key is its position code (G9-2/G9-3)
-- ---------------------------------------------------------------------------
-- Everything else keeps public.mm_spec_key_for (which splits the coolant circuits and the differentials). A bulb
-- Roam does not know keeps its printed name as the key, so it is stored, shown and waits under that name.
CREATE OR REPLACE FUNCTION private.mm_spec_key_of(p_kind text, p_key text, p_applies_to text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $fn$
  SELECT CASE
    WHEN p_kind = 'bulb' THEN COALESCE(private.mm_bulb_position_for(p_key, p_applies_to), p_key)
    ELSE public.mm_spec_key_for(p_key, p_applies_to)
  END;
$fn$;

COMMENT ON FUNCTION private.mm_spec_key_of(text, text, text) IS
  'The key a value is grouped and compared by: for a bulb its position code (or the printed name when Roam does not know the lamp), otherwise public.mm_spec_key_for.';

REVOKE ALL ON FUNCTION private.mm_spec_key_of(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_spec_key_of(text, text, text) TO service_role;

-- ---------------------------------------------------------------------------
-- 5. Bulbs join the rule (G9-4)
-- ---------------------------------------------------------------------------
-- Return columns are unchanged, so the function is replaced in place.
CREATE OR REPLACE FUNCTION public.mm_decide_classify(
  p_manual_id uuid DEFAULT NULL::uuid,
  p_spec_id uuid DEFAULT NULL::uuid,
  p_after uuid DEFAULT NULL::uuid,
  p_limit integer DEFAULT NULL::integer
)
RETURNS TABLE (
  spec_row_id uuid,
  manual_id uuid,
  kind text,
  spec_key text,
  value_text text,
  evidence_page integer,
  verdict text,
  test text,
  code text,
  needs_second_read boolean,
  set_aside boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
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
           (c.ok_position AND c.ok_confidence AND c.ok_car AND c.ok_note AND c.ok_key AND c.ok_covered) AS proved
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
           vc AS car
    FROM public.maintenance_manual_spec_row s
    JOIN unnest(s.version_ids) AS vc ON true
    WHERE s.status IN ('draft', 'active')
      -- G9-4: bulbs are in, so a second book can agree with this one lamp for lamp and bulb for bulb.
      AND s.kind IN ('fluid', 'fuel', 'battery', 'tyre', 'bulb')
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
          WHERE CASE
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
$fn$;

COMMENT ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) IS
  'The decide step (G1/G7/G8/G9), read-only: per draft value, approve with the test that passed, wait with its reason, or second_read; set_aside says the whole value was set aside because a newer edition decides for every car it claims. A bulb with no position code waits with unknown_lamp.';

REVOKE ALL ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_classify(uuid, uuid, uuid, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 6. The newer-edition test finds bulb candidates by position code (G9-4 + G8-3)
-- ---------------------------------------------------------------------------
-- Body is R3-10's (20261203155206) with one change: its candidate prefilter compared the RAW keys
-- (`a.key IN (r0.rkey, 'coolant_capacity_l')`), which can never match a bulb — a bulb's key is now its position code
-- while `a.key` is the printed name. A bulb is therefore found by its resolved key alone (the version_ids index still
-- starts the search); everything else keeps the raw-key prefilter, which is exact because mm_spec_key_of only splits
-- coolant lines and differentials.
CREATE OR REPLACE FUNCTION public.mm_decide_newer_edition(p_spec_id uuid, p_car_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  WITH r0 AS MATERIALIZED (
    SELECT r.id, r.kind, r.value, m.id AS mid, m.market, m.uploaded_at,
           private.mm_spec_key_of(r.kind, r.key, r.applies_to) AS rkey,
           public.mm_edition_date(m.id) AS red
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
     -- A resolved key comes from the same raw key, or from coolant_capacity_l (mm_spec_key_for only splits that one).
     -- A bulb's key is a position code, which no raw key can equal, so a bulb is found by its resolved key only.
     AND (r0.kind = 'bulb' OR a.key IN (r0.rkey, 'coolant_capacity_l'))
     AND private.mm_spec_key_of(a.kind, a.key, a.applies_to) = r0.rkey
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
        AND (r0.kind = 'bulb' OR b.key IN (r0.rkey, 'coolant_capacity_l'))
        AND private.mm_spec_key_of(b.kind, b.key, b.applies_to) = r0.rkey
        AND b.version_ids @> ARRAY[p_car_id]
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
$fn$;

COMMENT ON FUNCTION public.mm_decide_newer_edition(uuid, uuid) IS
  'G8-3/G9-4: the newer edition (same market, covers the car, draft or active) that prints a DIFFERENT value for this kind+key, or NULL. A bulb is compared by its position code and its bulb + watts; a tyre only differs at the same size with another pressure (G8-1).';

REVOKE ALL ON FUNCTION public.mm_decide_newer_edition(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_newer_edition(uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. The plain sentence: an unknown lamp, and a bulb that only lacks evidence
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mm_decide_spec_row(p_spec_id uuid)
RETURNS TABLE (
  verdict text,
  test text,
  code text,
  reason text,
  needs_second_read boolean,
  spec_key text,
  value_text text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
#variable_conflict use_column
DECLARE
  r public.maintenance_manual_spec_row%ROWTYPE;
  c record;
  v_book text;
  v_other_value text;
  v_range public.mm_spec_range%ROWTYPE;
  v_has_range boolean;
  v_lamp text;
BEGIN
  SELECT * INTO r FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'spec row % not found', p_spec_id;
  END IF;

  v_lamp := COALESCE(NULLIF(btrim(r.key), ''), 'this lamp');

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
$fn$;

COMMENT ON FUNCTION public.mm_decide_spec_row(uuid) IS
  'The decide step for one value: approve with the test that passed, wait with a plain reason, or second_read. Read-only; the catalogue is written only by maintenance_manual_spec_approve. An unknown lamp says which printed lamp Roam could not place.';

REVOKE ALL ON FUNCTION public.mm_decide_spec_row(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_spec_row(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 8. The one writer files a bulb under its position code (G9-4)
-- ---------------------------------------------------------------------------
-- Body is step 3's (20261203070119) with four additions and nothing else:
--   * `v_pos` — the position code the printed lamp maps onto, resolved once, before the car loop;
--   * a car is refused (not the whole value) when Roam does not know the lamp, exactly like a car the book does not
--     cover, so the row stays a draft and keeps its reason on the check screen;
--   * vehicle_bulb is written under `position = v_pos`, and `source_note` keeps the printed lamp name;
--   * the S4 clash test compares values by private.mm_spec_value_text, so a bulb's watts are part of its value.
-- History, undo (mm_decide_undo reads after.position), the per-car refused list and the rule stamp are unchanged.
CREATE OR REPLACE FUNCTION public.maintenance_manual_spec_approve(
  p_spec_id uuid,
  p_version_ids uuid[] DEFAULT NULL::uuid[],
  p_actor uuid DEFAULT NULL::uuid,
  p_rule_reason text DEFAULT NULL::text,
  p_rule_run uuid DEFAULT NULL::uuid
)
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
  -- is its position code.
  v_key := private.mm_spec_key_of(r.kind, r.key, r.applies_to);
  v_new_value := private.mm_spec_value_text(r.kind, r.value);
  -- G9-4: the lamp position this row is filed under (NULL when Roam does not know the printed lamp).
  v_pos := private.mm_bulb_position_for(r.key, r.applies_to);
  -- The words the page printed, kept beside the code as evidence: the reader's own field when it set one (G9-3), the
  -- row's key otherwise.
  v_printed_lamp := COALESCE(NULLIF(btrim(COALESCE(r.value ->> 'printed_name', '')), ''), r.key);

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

    -- --- S4 (a): one book, one value per car and key ----------------------------------------------------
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

COMMENT ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid, text, uuid) IS
  'The one catalogue writer. A bulb is filed under its position code in public.bulb_position (G9-4), with the printed lamp name in source_note and the fitting words in grade_note; a lamp Roam does not know is refused per car, so the value stays a draft with its reason.';

REVOKE ALL ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid, text, uuid) TO service_role;


-- ---------------------------------------------------------------------------
-- 9. The 240 existing car rows move onto the codes (G9-5)
-- ---------------------------------------------------------------------------
-- One function does the re-key so the CHECK file can prove it on a fixture car (and roll it back): a car never holds
-- two rows for one lamp. Where two old rows on one car become one position, the row the NEWEST book printed is kept
-- (edition date, then upload time, then when the row was written) and the other is recorded in history through
-- mm_spec_history — "history + undo as today" — and only then removed. Nothing is deleted silently, and mm_decide_undo
-- passes these lines over (they carry no spec_row_id).
CREATE OR REPLACE FUNCTION private.mm_bulb_rekey(p_car_id uuid DEFAULT NULL)
RETURNS TABLE (rekeyed integer, merged integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_rekeyed integer := 0;
  v_merged integer := 0;
  v_history integer := 0;
BEGIN
  PERFORM set_config('mm.audit_by', 'bulb re-key (G9-5)', true);

  -- 1. Every merged-away row leaves a history line naming both spellings and the row that was kept.
  PERFORM public.mm_spec_history(
            NULL,
            'vehicle_bulb',
            r.vehicle_catalog_id::text,
            jsonb_build_object('position', r.printed, 'bulb_ref', r.bulb_ref, 'wattage_w', r.wattage_w, 'is_led', r.is_led),
            jsonb_build_object(
              'position', r.code,
              'bulb_ref', r.bulb_ref,
              'wattage_w', r.wattage_w,
              'merged_into', k.kept_id,
              'kept_printed_name', k.kept_printed,
              'kept_edition', k.kept_edition,
              'vehicle_catalog_id', r.vehicle_catalog_id,
              'note', format('Two spellings of one lamp on one car: "%s" became the same position as "%s"; the newest book''s row was kept.', r.printed, k.kept_printed)
            )
          )
  FROM (
    SELECT k2.id, k2.vehicle_catalog_id, k2.printed, k2.bulb_ref, k2.wattage_w, k2.is_led, k2.code,
           row_number() OVER (
             PARTITION BY k2.vehicle_catalog_id, k2.code
             ORDER BY k2.edition DESC, k2.uploaded_at DESC, k2.created_at DESC, k2.id
           ) AS rank
    FROM (
      SELECT b.id, b.vehicle_catalog_id, b.position AS printed, b.bulb_ref, b.wattage_w, b.is_led,
             private.mm_bulb_position_for(b.position, NULL) AS code,
             COALESCE(public.mm_edition_date(b.manual_id), '0001-01-01'::date) AS edition,
             COALESCE((SELECT mm.uploaded_at FROM public.maintenance_manual mm WHERE mm.id = b.manual_id), '-infinity'::timestamptz) AS uploaded_at,
             b.created_at
      FROM public.vehicle_bulb b
      WHERE (p_car_id IS NULL OR b.vehicle_catalog_id = p_car_id)
    ) k2
    WHERE k2.code IS NOT NULL
  ) r
  JOIN (
    SELECT k3.vehicle_catalog_id, k3.code, k3.id AS kept_id, k3.printed AS kept_printed, k3.edition AS kept_edition,
           row_number() OVER (
             PARTITION BY k3.vehicle_catalog_id, k3.code
             ORDER BY k3.edition DESC, k3.uploaded_at DESC, k3.created_at DESC, k3.id
           ) AS rank
    FROM (
      SELECT b.id, b.vehicle_catalog_id, b.position AS printed,
             private.mm_bulb_position_for(b.position, NULL) AS code,
             COALESCE(public.mm_edition_date(b.manual_id), '0001-01-01'::date) AS edition,
             COALESCE((SELECT mm.uploaded_at FROM public.maintenance_manual mm WHERE mm.id = b.manual_id), '-infinity'::timestamptz) AS uploaded_at,
             b.created_at
      FROM public.vehicle_bulb b
      WHERE (p_car_id IS NULL OR b.vehicle_catalog_id = p_car_id)
    ) k3
    WHERE k3.code IS NOT NULL
  ) k ON k.vehicle_catalog_id = r.vehicle_catalog_id AND k.code = r.code AND k.rank = 1
  WHERE r.rank > 1;
  GET DIAGNOSTICS v_history = ROW_COUNT;

  -- 2. The row that stays takes the code. (A merged-away row's printed name never equals a code, so this cannot
  --    collide with it; the unique key is (vehicle_catalog_id, position).)
  UPDATE public.vehicle_bulb b
  SET position = r.code,
      updated_at = now()
  FROM (
    SELECT k4.id, k4.code,
           row_number() OVER (
             PARTITION BY k4.vehicle_catalog_id, k4.code
             ORDER BY k4.edition DESC, k4.uploaded_at DESC, k4.created_at DESC, k4.id
           ) AS rank
    FROM (
      SELECT b.id, b.vehicle_catalog_id, b.position,
             private.mm_bulb_position_for(b.position, NULL) AS code,
             COALESCE(public.mm_edition_date(b.manual_id), '0001-01-01'::date) AS edition,
             COALESCE((SELECT mm.uploaded_at FROM public.maintenance_manual mm WHERE mm.id = b.manual_id), '-infinity'::timestamptz) AS uploaded_at,
             b.created_at
      FROM public.vehicle_bulb b
      WHERE (p_car_id IS NULL OR b.vehicle_catalog_id = p_car_id)
    ) k4
    WHERE k4.code IS NOT NULL
  ) r
  WHERE r.rank = 1
    AND b.id = r.id
    AND b.position <> r.code;
  GET DIAGNOSTICS v_rekeyed = ROW_COUNT;

  -- 3. The merged-away rows go, now that history holds them.
  DELETE FROM public.vehicle_bulb b
  USING (
    SELECT k5.id,
           row_number() OVER (
             PARTITION BY k5.vehicle_catalog_id, k5.code
             ORDER BY k5.edition DESC, k5.uploaded_at DESC, k5.created_at DESC, k5.id
           ) AS rank
    FROM (
      SELECT b.id, b.vehicle_catalog_id,
             private.mm_bulb_position_for(b.position, NULL) AS code,
             COALESCE(public.mm_edition_date(b.manual_id), '0001-01-01'::date) AS edition,
             COALESCE((SELECT mm.uploaded_at FROM public.maintenance_manual mm WHERE mm.id = b.manual_id), '-infinity'::timestamptz) AS uploaded_at,
             b.created_at
      FROM public.vehicle_bulb b
      WHERE (p_car_id IS NULL OR b.vehicle_catalog_id = p_car_id)
    ) k5
    WHERE k5.code IS NOT NULL
  ) r
  WHERE r.rank > 1
    AND b.id = r.id;
  -- Claude: GET DIAGNOSTICS takes a plain variable (an expression does not compile); merged = rows removed, each
  -- of which got its history line above.
  GET DIAGNOSTICS v_merged = ROW_COUNT;
  IF v_merged <> v_history THEN
    RAISE EXCEPTION 'bulb re-key: % rows removed but % history lines written', v_merged, v_history;
  END IF;

  PERFORM set_config('mm.audit_by', '', true);

  rekeyed := v_rekeyed;
  merged := v_merged;
  RETURN NEXT;
END;
$fn$;

COMMENT ON FUNCTION private.mm_bulb_rekey(uuid) IS
  'G9-5: moves vehicle_bulb rows onto their position codes; where two rows on one car become one lamp the newest book''s row is kept and the other is recorded in history (mm_spec_history) before it is removed. One car when p_car_id is given, every car otherwise. Idempotent.';

REVOKE ALL ON FUNCTION private.mm_bulb_rekey(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_bulb_rekey(uuid) TO service_role;

-- The paste re-keys the 240 live rows (28 cars had two spellings of one lamp).
SELECT private.mm_bulb_rekey();

NOTIFY pgrst, 'reload schema';

-- ----------------------------------------------------------------------------
-- Read-only checks after the paste: every line must be true.
-- ----------------------------------------------------------------------------
select
  (select count(*) from public.bulb_position) as lamp_positions,
  (select count(*) from public.bulb_position where "group" not in ('outside_front','outside_rear','outside_side','inside')) as bad_groups,
  private.mm_bulb_position_for('Headlamp — Halogen headlamp', null) as headlamp,
  private.mm_bulb_position_for('Headlamp low beam', null) as headlamp_low,
  private.mm_bulb_position_for('Stop/tail lamp', null) as stop_tail,
  private.mm_bulb_position_for('Rear turn signal — Bulb type', null) as rear_turn,
  private.mm_bulb_position_for('Interior', null) is null as group_word_is_unknown,
  private.mm_bulb_position_for('headlamp_low_beam', null) = 'headlamp_low_beam' as a_code_reads_back_as_itself,
  (select count(*) from public.vehicle_bulb where position not in (select code from public.bulb_position)) as rows_not_on_a_code,
  (select count(*) from (select vehicle_catalog_id, position from public.vehicle_bulb group by 1,2 having count(*) > 1) x) as cars_with_two_rows_for_one_lamp,
  private.mm_spec_value_text('bulb', '{"bulb_ref":"H4","wattage_w":"60/55W"}'::jsonb) = private.mm_spec_value_text('bulb', '{"bulb_ref":"H4","watts":"60/55"}'::jsonb) as bulb_value_one_shape,
  pg_get_functiondef('public.mm_decide_classify(uuid,uuid,uuid,integer)'::regprocedure) like '%unknown_lamp%' as classify_knows_unknown_lamp,
  to_regprocedure('private.mm_bulb_rekey(uuid)') is not null as rekey_function;

-- Logbook: record the version (the committed migration must NOT contain this line).
insert into supabase_migrations.schema_migrations (version, name) values ('20261203172734', 'mm_step4b_bulbs') on conflict (version) do nothing;

commit;