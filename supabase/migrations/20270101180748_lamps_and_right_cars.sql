-- Two faults found on the Honda StepWGN books (1 Jan 2027), fixed where they start.
--   1. Lamps Roam had no name for (cornering, accessory, ambient, sub door ...) were thrown out of 60+ books.
--   2. Right figures on wrong cars: four-wheel-drive oils on two-wheel-drive cars, and the sheet of one version of a
--      model (StepWGN Spada) on every version. One test now answers "is this figure that car's?"
--      (private.mm_spec_wrong_car); every path that puts a value on a car asks it.

-- ------------------------------------------------------------------------------------------------ 1. the lamps
-- Same list as BULB_POSITIONS in both bulb position .ts twins. Seven older codes were in the twins only.
INSERT INTO public.bulb_position (code, name, "group", sort) VALUES
  ('front_emergency_flasher', 'Front emergency flashing lamp', 'outside_front', 55),
  ('exterior_lamp', 'Exterior lamp (the book''s own row)', 'outside_front', 70),
  ('side_emergency_flasher', 'Side emergency flashing lamp', 'outside_side', 115),
  ('rear_emergency_flasher', 'Rear emergency flashing lamp', 'outside_rear', 215),
  ('rear_lamp', 'Rear lamp (the book''s own row)', 'outside_rear', 235),
  ('tailgate_guide_lamp', 'Tailgate guide lamp', 'outside_rear', 265),
  ('interior_lamp', 'Interior lamp (the book''s own row)', 'inside', 300),
  ('second_seat_lamp', 'Second seat lamp', 'inside', 325),
  ('third_seat_lamp', 'Third seat lamp', 'inside', 328),
  ('rear_seat_armrest_lamp', 'Rear seat centre armrest lamp', 'inside', 335),
  ('heater_control_panel_lamp', 'Heater control panel lamp', 'inside', 445),
  ('ornament_illumination', 'Ornament illumination', 'inside', 520),
  ('led_illumination', 'LED illumination beam', 'inside', 530),
  ('cornering_lamp', 'Cornering lamp', 'outside_front', 45),
  ('accessory_lamp', 'Accessory lamp', 'outside_front', 65),
  ('outside_handle_lamp', 'Outside door handle lamp', 'outside_side', 150),
  ('slide_door_outer_lamp', 'Slide door outer courtesy lamp', 'outside_side', 160),
  ('second_third_seat_lamp', 'Second and third seat lamp', 'inside', 329),
  ('tailgate_lamp', 'Tailgate lamp', 'inside', 365),
  ('sub_door_lamp', 'Sub door lamp', 'inside', 385),
  ('upper_box_lamp', 'Passenger upper box lamp', 'inside', 405),
  ('center_pocket_lamp', 'Centre pocket lamp', 'inside', 412),
  ('under_tray_lamp', 'Under tray lamp', 'inside', 414),
  ('ambient_lamp', 'Ambient lamp', 'inside', 540)
ON CONFLICT (code) DO NOTHING;

CREATE OR REPLACE FUNCTION private.mm_lamp_position_more(p text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT CASE
    WHEN p LIKE '% cornering %' OR p LIKE '%コーナリング%' THEN 'cornering_lamp'
    WHEN p LIKE '% accessory lamp %' OR p LIKE '% accessory light %' OR p ~ 'アクセサリー(ランプ|ライト)' THEN 'accessory_lamp'
    WHEN p ~ '車[幅暗]灯' THEN 'front_position'
    WHEN p LIKE '%側方灯%' THEN 'side_marker'
    WHEN p LIKE '%アウターカーテ%' OR p LIKE '% slide door outer %' THEN 'slide_door_outer_lamp'
    WHEN p LIKE ' サブドア%' OR p LIKE ' sub door%' THEN 'sub_door_lamp'
    WHEN p ~ '^ スライド(ドア|ア)' OR p LIKE '% slide door %' THEN 'step_lamp'
    WHEN p LIKE ' フロントドア%' OR p LIKE ' front door lamp%' OR p LIKE '%カーテシ%' THEN 'door_courtesy_lamp'
    WHEN p LIKE '% exterior door handle %' OR p LIKE '% outside door handle %' OR p LIKE '% outside handle %' OR p LIKE '%車外ドアハンドル%' THEN 'outside_handle_lamp'
    WHEN p LIKE '%車内ドアハンドル%' THEN 'inside_handle_illumination'
    WHEN p ~ 'カー.スペース' THEN 'luggage_room_lamp'
    WHEN p LIKE '% tailgate %' OR p LIKE '%テールゲート照明%' THEN 'tailgate_lamp'
    WHEN (p LIKE '% second seat %' AND p LIKE '% third seat %') OR p LIKE '% second third seat %' THEN 'second_third_seat_lamp'
    WHEN p LIKE '% foot lamp %' THEN 'footwell_illumination'
    WHEN p LIKE '%コンソールボックス%' THEN 'console_illumination'
    WHEN p LIKE '% upper box %' OR p LIKE '%アッパーボックス%' THEN 'upper_box_lamp'
    WHEN p LIKE '% center pocket %' OR p LIKE '% centre pocket %' OR p LIKE '%センターポケット%' THEN 'center_pocket_lamp'
    WHEN p LIKE '% under tray %' OR p LIKE '%アンダートレイ%' THEN 'under_tray_lamp'
    WHEN p LIKE '% ambient %' OR p LIKE '%アンビエント%' THEN 'ambient_lamp'
  END;
$$;
COMMENT ON FUNCTION private.mm_lamp_position_more(text) IS
  '1 Jan 2027: the last block of bulbPositionPlain in both bulb position .ts twins. Only asked when private.mm_lamp_position_plain knows no lamp, so no lamp already filed moves.';
REVOKE ALL ON FUNCTION private.mm_lamp_position_more(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.mm_bulb_position_for(p_key text, p_applies_to text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO ''
AS $function$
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
  v_head := private.mm_lamp_text(btrim(regexp_replace(v_printed, '([[:space:]]*[—–‐‑−-][[:space:]]*|,[[:space:]]*).*$', '')));
  v_name := COALESCE(private.mm_lamp_position_plain(v_head), private.mm_lamp_position_more(v_head));
  v_all := COALESCE(private.mm_lamp_position_plain(private.mm_lamp_text(v_printed)),
                    private.mm_lamp_position_more(private.mm_lamp_text(v_printed)));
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
$function$;
-- The index keeps the mapping's answers (20261203191600).
REINDEX INDEX public.mm_spec_row_resolved_key;

-- --------------------------------------------------------------------------------- 2. which car a sheet is for
ALTER TABLE public.maintenance_manual_spec_row ADD COLUMN IF NOT EXISTS sheet_cars text[];
COMMENT ON COLUMN public.maintenance_manual_spec_row.sheet_cars IS
  'The car names printed at the head of the sheet(s) that print this figure ("StepWGN Spada"). NULL = not recorded; empty = a sheet that names no car prints it too, so it is every car''s.';

CREATE TABLE IF NOT EXISTS private.mm_model_version (
  make text NOT NULL,
  model text NOT NULL,
  version text NOT NULL,
  words text[] NOT NULL CHECK (cardinality(words) > 0),
  chassis_codes text[] NOT NULL CHECK (cardinality(chassis_codes) > 0),
  other_codes text[] NOT NULL CHECK (cardinality(other_codes) > 0),
  PRIMARY KEY (make, model, version)
);
ALTER TABLE private.mm_model_version ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.mm_model_version FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE private.mm_model_version IS
  'Versions of one model that have their own chassis codes and their own sheets in one manual. chassis_codes = this version only; other_codes = never this version. A code in neither list (RP6-RP8 are sold as both) is never narrowed.';
INSERT INTO private.mm_model_version (make, model, version, words, chassis_codes, other_codes) VALUES
  ('Honda', 'Stepwgn', 'Spada', ARRAY['spada', 'スパーダ'], ARRAY['RK5', 'RK6', 'RP3', 'RP4', 'RP5'], ARRAY['RK1', 'RK2', 'RP1', 'RP2'])
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION private.mm_sheet_names(p_names text[], p_words text[])
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM unnest(p_names) n, unnest(p_words) w
    WHERE strpos(lower(normalize(n, NFKC)), lower(w)) > 0);
$$;
REVOKE ALL ON FUNCTION private.mm_sheet_names(text[], text[]) FROM PUBLIC, anon, authenticated;

-- Why this figure is not that car's, or NULL when nothing says so. It only ever takes away what is proved wrong.
CREATE OR REPLACE FUNCTION private.mm_spec_wrong_car(p_spec_id uuid, p_car_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  r record;
  c record;
  v record;
  v_key text;
  v_words text;
  v_drive text;
  v_front boolean;
BEGIN
  SELECT s.manual_id, s.kind, s.key, s.applies_to, s.value, s.sheet_cars INTO r
  FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id;
  SELECT vc.make, vc.model, vc.chassis_code, vc.drivetrain INTO c
  FROM public.vehicle_catalog vc WHERE vc.id = p_car_id;
  IF r.manual_id IS NULL OR c.make IS NULL THEN
    RETURN NULL;
  END IF;

  -- --- an oil of a part the car does not have -------------------------------------------------------------------
  IF r.kind = 'fluid' AND r.key ~ 'transfer|differential' THEN
    v_key := private.mm_spec_key_of(r.kind, r.key, r.applies_to);
    v_words := normalize(concat_ws(' ', r.applies_to, r.value ->> 'grade_note'), NFKC);
    v_drive := upper(btrim(COALESCE(c.drivetrain, '')));
    -- The row's own words name a two-wheel-drive car or its gearbox: the page means this car.
    IF v_drive IN ('2WD', 'FF', 'FWD', 'FR', 'RWD', 'MR', 'RR')
       AND v_words !~* '(^|[^a-z0-9])(2WD|FF|FWD|front)($|[^a-z0-9])' THEN
      IF v_key LIKE 'transfer%' AND v_words !~* '^\s*manual transmission\s*$' THEN
        RETURN 'that car is two-wheel drive, so it has no transfer';
      END IF;
      IF v_key IN ('differential_oil_capacity_l', 'differential_oil_grade') AND v_drive IN ('2WD', 'FF', 'FWD') THEN
        -- "2WD" alone does not say which wheels: the same model (or the same chassis) recorded as front-wheel drive
        -- does, and so does Honda, whose two-wheel-drive cars are front-wheel drive but for the models named here.
        v_front := v_drive IN ('FF', 'FWD')
          OR (lower(c.make) = 'honda'
              AND c.model !~* '^(s2000|s660|nsx|beat|acty|vamos|street|s500|s600|s800)')
          OR EXISTS (
            SELECT 1 FROM public.vehicle_catalog o
            WHERE lower(o.make) = lower(c.make) AND o.chassis_code = c.chassis_code
              AND upper(btrim(COALESCE(o.drivetrain, ''))) IN ('FF', 'FWD'));
        IF v_front THEN
          RETURN 'that car is front-wheel drive, so it has no rear differential';
        END IF;
      END IF;
    END IF;
  END IF;

  -- --- the sheet of another version of the model -----------------------------------------------------------------
  IF COALESCE(cardinality(r.sheet_cars), 0) = 0 OR NULLIF(btrim(COALESCE(c.chassis_code, '')), '') IS NULL THEN
    RETURN NULL;
  END IF;
  FOR v IN
    SELECT mv.version, mv.words, upper(c.chassis_code) = ANY (mv.chassis_codes) AS mine
    FROM private.mm_model_version mv
    WHERE lower(mv.make) = lower(c.make) AND lower(mv.model) = lower(c.model)
      AND upper(c.chassis_code) = ANY (mv.chassis_codes || mv.other_codes)
  LOOP
    IF v.mine THEN
      IF NOT private.mm_sheet_names(r.sheet_cars, v.words)
         -- A book that prints one sheet for the whole model means every version.
         AND EXISTS (
           SELECT 1 FROM public.maintenance_manual_spec_row o
           WHERE o.manual_id = r.manual_id AND private.mm_sheet_names(o.sheet_cars, v.words)) THEN
        RETURN format('this book has its own sheet for the %s, and this figure is not on it', v.version);
      END IF;
    ELSIF NOT EXISTS (
      SELECT 1 FROM unnest(r.sheet_cars) n WHERE NOT private.mm_sheet_names(ARRAY[n], v.words)) THEN
      RETURN format('only the sheet for the %s prints this figure', v.version);
    END IF;
  END LOOP;
  RETURN NULL;
END;
$function$;
COMMENT ON FUNCTION private.mm_spec_wrong_car(uuid, uuid) IS
  'The one test for "this figure is another car''s": an oil of a part the car does not have, or the sheet of another version of the model. NULL = nothing says so. Asked by approve, the car match, the untick pass and the take-off pass.';
REVOKE ALL ON FUNCTION private.mm_spec_wrong_car(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- The values that can be another car's at all, so the passes below never ask for every value of a book.
CREATE OR REPLACE FUNCTION public.mm_manual_wrong_cars(p_manual_id uuid, p_car_ids uuid[])
RETURNS TABLE(spec_row_id uuid, vehicle_catalog_id uuid, reason text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT x.id, x.car, x.why
  FROM (
    SELECT s.id, u.car, private.mm_spec_wrong_car(s.id, u.car) AS why
    FROM public.maintenance_manual_spec_row s
    CROSS JOIN unnest(p_car_ids) AS u(car)
    WHERE s.manual_id = p_manual_id
      AND (cardinality(s.sheet_cars) > 0 OR (s.kind = 'fluid' AND s.key ~ 'transfer|differential'))
  ) x
  WHERE x.why IS NOT NULL;
$$;
COMMENT ON FUNCTION public.mm_manual_wrong_cars(uuid, uuid[]) IS
  'The values of one book that are not the given cars'' own (private.mm_spec_wrong_car), so placing never puts two versions'' figures on one car.';
REVOKE ALL ON FUNCTION public.mm_manual_wrong_cars(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_manual_wrong_cars(uuid, uuid[]) TO service_role;

-- Approved values come off the cars they do not belong to; each car gets back what still counts.
CREATE OR REPLACE FUNCTION private.mm_take_off_wrong_cars(p_manual_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  w record;
  v_n integer := 0;
BEGIN
  FOR w IN
    SELECT s.id, u.car, private.mm_spec_wrong_car(s.id, u.car) AS why
    FROM public.maintenance_manual_spec_row s
    CROSS JOIN LATERAL unnest(s.version_ids) AS u(car)
    WHERE s.manual_id = p_manual_id AND s.status = 'active'
      AND (cardinality(s.sheet_cars) > 0 OR (s.kind = 'fluid' AND s.key ~ 'transfer|differential'))
  LOOP
    CONTINUE WHEN w.why IS NULL;
    BEGIN
      PERFORM private.mm_wrong_car_remove_book(w.id, w.car, w.why, NULL);
      -- No car of this book is left for it: kept as evidence, never a question to a person. It comes back by itself
      -- when a car it fits is added (the car match reopens "no_car" values).
      UPDATE public.maintenance_manual_spec_row s
      SET status = 'rejected', set_aside_kind = 'no_car',
          reject_reason = left(format('No car in Dominion takes this figure: %s.', w.why), 300), updated_at = now()
      WHERE s.id = w.id AND s.status = 'draft' AND cardinality(s.version_ids) = 0;
      v_n := v_n + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'value % stays on car %: %', w.id, w.car, SQLERRM;
    END;
  END LOOP;
  RETURN v_n;
END;
$function$;
REVOKE ALL ON FUNCTION private.mm_take_off_wrong_cars(uuid) FROM PUBLIC, anon, authenticated;

-- A waiting value that is another version's for every car of its book is set aside with its reason: never a question to
-- a person, never a paid check. The car match brings it back when a car it fits is added.
CREATE OR REPLACE FUNCTION private.mm_set_aside_another_cars(p_manual_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  r record;
  v_cars uuid[];
  v_why text;
  v_n integer := 0;
BEGIN
  SELECT array_agg(DISTINCT u.car) INTO v_cars
  FROM public.maintenance_manual_spec_row s CROSS JOIN LATERAL unnest(s.version_ids) AS u(car)
  WHERE s.manual_id = p_manual_id AND s.status IN ('draft', 'active');
  IF v_cars IS NULL THEN
    RETURN 0;
  END IF;
  FOR r IN
    SELECT s.id, s.status, s.draft_note FROM public.maintenance_manual_spec_row s
    WHERE s.manual_id = p_manual_id AND s.status = 'draft' AND s.confidence <> 'confirmed'
      AND cardinality(s.version_ids) = 0
      AND (cardinality(s.sheet_cars) > 0 OR (s.kind = 'fluid' AND s.key ~ 'transfer|differential'))
  LOOP
    SELECT CASE WHEN bool_and(w.why IS NOT NULL) THEN min(w.why) END INTO v_why
    FROM (SELECT private.mm_spec_wrong_car(r.id, u.car) AS why FROM unnest(v_cars) AS u(car)) w;
    CONTINUE WHEN v_why IS NULL;
    UPDATE public.maintenance_manual_spec_row s
    SET status = 'rejected', set_aside_kind = 'no_car', updated_at = now(),
        reject_reason = left(format('No car in Dominion takes this figure: %s.', v_why), 300)
    WHERE s.id = r.id;
    INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    VALUES (NULL, 'manual_value_set_aside', 'maintenance_manual_spec_row', r.id::text,
            jsonb_build_object('status', r.status, 'draft_note', r.draft_note),
            jsonb_build_object('status', 'rejected', 'set_aside_kind', 'no_car', 'reason', v_why));
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$function$;
REVOKE ALL ON FUNCTION private.mm_set_aside_another_cars(uuid) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------- 3. every path that puts a value on a car asks
-- Each function below is the live one with one line changed. The change is made on the function as it stands, and
-- stops the migration when the line is not there exactly once.
CREATE OR REPLACE FUNCTION pg_temp.mm_patch(p_fn regprocedure, p_old text, p_new text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_def text := replace(pg_get_functiondef(p_fn), E'\r', '');
  v_old text := replace(p_old, E'\r', '');
BEGIN
  IF (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) THEN
    RAISE EXCEPTION 'the line to change in % is not there exactly once: %', p_fn, left(v_old, 80);
  END IF;
  EXECUTE replace(v_def, v_old, replace(p_new, E'\r', ''));
END;
$$;

SELECT pg_temp.mm_patch('public.maintenance_manual_spec_approve(uuid, uuid[], uuid, text, uuid)',
  'v_reason := public.mm_manual_covers_car(m.id, v_id);',
  'v_reason := COALESCE(public.mm_manual_covers_car(m.id, v_id), private.mm_spec_wrong_car(r.id, v_id));');

SELECT pg_temp.mm_patch('public.maintenance_manual_car_match_extend(uuid, uuid)',
  $old$  v_newer := public.mm_newer_edition_value(r.id, p_car_id);$old$,
  $new$  -- "exclude that car" is what the worker reads as an answer, not a failure to try again.
  v_reason := private.mm_spec_wrong_car(r.id, p_car_id);
  IF v_reason IS NOT NULL THEN
    RAISE EXCEPTION 'the words on this page exclude that car: %', v_reason;
  END IF;

  v_newer := public.mm_newer_edition_value(r.id, p_car_id);$new$);

SELECT pg_temp.mm_patch('private.mm_untick_uncovered_cars(uuid)',
  'v_reason := public.mm_manual_covers_car(p_manual_id, c);',
  'v_reason := COALESCE(public.mm_manual_covers_car(p_manual_id, c), private.mm_spec_wrong_car(r.id, c));');
SELECT pg_temp.mm_patch('private.mm_untick_uncovered_cars(uuid)',
  $old$'a car was left off a value outside the book''s dates'$old$,
  $new$'a car was left off a value that is not its own'$new$);

SELECT pg_temp.mm_patch('private.mm_decide_apply_book(uuid, uuid, integer, uuid)',
  $old$      PERFORM private.mm_untick_uncovered_cars(p_manual_id);$old$,
  $new$      PERFORM private.mm_take_off_wrong_cars(p_manual_id);
      PERFORM private.mm_untick_uncovered_cars(p_manual_id);
      PERFORM private.mm_set_aside_another_cars(p_manual_id);$new$);

-- Two sheets that print the same lamp for DIFFERENT cars are not one value twice: the later one is a repeat only when
-- the earlier one is already on all of its cars.
SELECT pg_temp.mm_patch('public.mm_decide_classify(uuid, uuid, uuid, integer)',
  $old$           s.manual_id,
           s.status,
           s.created_at,$old$,
  $new$           s.manual_id,
           s.status,
           s.version_ids,
           s.created_at,$new$);
SELECT pg_temp.mm_patch('public.mm_decide_classify(uuid, uuid, uuid, integer)',
  $old$     AND a.core = b.core
    WHERE b.kind = 'bulb'$old$,
  $new$     AND a.core = b.core
     AND a.version_ids @> b.version_ids
    WHERE b.kind = 'bulb'$new$);

-- --------------------------------------------------------- 4. a figure remembers every sheet that prints it
-- Before, a second sheet printing the same figure was dropped without a trace, so the figure looked like the first
-- sheet's alone.
SELECT pg_temp.mm_patch('public.maintenance_manual_replace_page_specs(uuid, integer, jsonb)',
  $old$      NULLIF(left(btrim(x.printed_text_en), 300), '') AS printed_text_en
    FROM$old$,
  $new$      NULLIF(left(btrim(x.printed_text_en), 300), '') AS printed_text_en,
      NULLIF(x.sheet_cars, ARRAY[]::text[]) AS sheet_cars
    FROM$new$);
SELECT pg_temp.mm_patch('public.maintenance_manual_replace_page_specs(uuid, integer, jsonb)',
  $old$      printed_text_en text
    )$old$,
  $new$      printed_text_en text,
      sheet_cars text[]
    )$new$);
SELECT pg_temp.mm_patch('public.maintenance_manual_replace_page_specs(uuid, integer, jsonb)',
  $old$      printed_text, printed_text_en
    )
    SELECT$old$,
  $new$      printed_text, printed_text_en, sheet_cars
    )
    SELECT$new$);
SELECT pg_temp.mm_patch('public.maintenance_manual_replace_page_specs(uuid, integer, jsonb)',
  $old$      m.printed_text_en
    FROM matched m$old$,
  $new$      m.printed_text_en,
      CASE WHEN k.value IS NULL THEN m.sheet_cars ELSE private.mm_sheet_cars_join(k.sheet_cars, m.sheet_cars, true) END
    FROM matched m
    LEFT JOIN jsonb_to_recordset(v_kept) AS k(kind text, key text, applies_to text, value jsonb, sheet_cars text[])
      ON k.kind = m.kind AND k.key = m.key AND COALESCE(k.applies_to, '') = COALESCE(m.applies_to, '') AND k.value = m.value$new$);
-- The page's waiting figures are deleted and stored again: what the other sheets said about them is kept.
SELECT pg_temp.mm_patch('public.maintenance_manual_replace_page_specs(uuid, integer, jsonb)',
  $old$  v_inserted integer := 0;
$old$,
  $new$  v_inserted integer := 0;
  v_kept jsonb;
$new$);
SELECT pg_temp.mm_patch('public.maintenance_manual_replace_page_specs(uuid, integer, jsonb)',
  $old$  DELETE FROM public.maintenance_manual_spec_row s
$old$,
  $new$  SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', s.kind, 'key', s.key, 'applies_to', s.applies_to,
           'value', s.value, 'sheet_cars', to_jsonb(s.sheet_cars))), '[]'::jsonb) INTO v_kept
  FROM public.maintenance_manual_spec_row s
  WHERE s.manual_id = p_manual_id AND s.evidence_page = p_page_no AND s.status = 'draft';

  DELETE FROM public.maintenance_manual_spec_row s
$new$);
SELECT pg_temp.mm_patch('public.maintenance_manual_replace_page_specs(uuid, integer, jsonb)',
  $old$    ON CONFLICT DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO v_inserted FROM inserted;
$old$,
  $new$    -- Only the sheet's own car name is added to it, and a waiting figure takes that sheet's cars too.
    ON CONFLICT (manual_id, kind, key, COALESCE(applies_to, ''), value) DO UPDATE
    SET sheet_cars = private.mm_sheet_cars_join(old.sheet_cars, EXCLUDED.sheet_cars, old.evidence_page = EXCLUDED.evidence_page),
        version_ids = CASE WHEN old.status = 'draft' AND old.confidence <> 'confirmed'
          THEN ARRAY(SELECT DISTINCT i FROM unnest(old.version_ids || EXCLUDED.version_ids) i ORDER BY i)
          ELSE old.version_ids END,
        updated_at = now()
    WHERE old.sheet_cars IS DISTINCT FROM
      private.mm_sheet_cars_join(old.sheet_cars, EXCLUDED.sheet_cars, old.evidence_page = EXCLUDED.evidence_page)
    RETURNING (xmax = 0) AS is_new, status, set_aside_kind
  ), more_cars AS (
    -- An approved figure (or one no car took) that another sheet prints too: the book's cars are matched again.
    INSERT INTO public.maintenance_manual_car_match (vehicle_catalog_id)
    SELECT vc.id FROM public.vehicle_catalog vc
    WHERE vc.status = 'active'
      AND EXISTS (SELECT 1 FROM inserted i WHERE NOT i.is_new AND (i.status = 'active' OR i.set_aside_kind = 'no_car'))
      AND lower(btrim(vc.make)) = lower(btrim(v_manual.make))
      AND private.mm_same_book_model(v_manual.model, v_manual.models, vc.model)
    ON CONFLICT (vehicle_catalog_id) DO UPDATE SET queued_at = now(), attempts = 0, last_error = NULL
    RETURNING 1
  )
  SELECT count(*) FILTER (WHERE i.is_new) INTO v_inserted FROM inserted i;
$new$);
SELECT pg_temp.mm_patch('public.maintenance_manual_replace_page_specs(uuid, integer, jsonb)',
  'INSERT INTO public.maintenance_manual_spec_row (',
  'INSERT INTO public.maintenance_manual_spec_row AS old (');

CREATE OR REPLACE FUNCTION private.mm_sheet_cars_join(p_old text[], p_new text[], p_same_page boolean)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT CASE
    -- Not recorded: other sheets may print it too, so one page read again never narrows it.
    WHEN p_old IS NULL THEN NULL
    WHEN cardinality(p_old) = 0 THEN p_old
    WHEN p_new IS NULL THEN CASE WHEN p_same_page THEN p_old ELSE ARRAY[]::text[] END
    ELSE ARRAY(SELECT DISTINCT n FROM unnest(p_old || p_new) n ORDER BY n)
  END;
$$;
COMMENT ON FUNCTION private.mm_sheet_cars_join(text[], text[], boolean) IS
  'The car names of a figure once one more sheet prints it. NULL = not recorded; empty = a sheet with no car name prints it, so it is every car''s.';
REVOKE ALL ON FUNCTION private.mm_sheet_cars_join(text[], text[], boolean) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------- 5. the values already in Roam
-- Nothing below matches a row on an empty database.

-- The StepWGN books that print separate sheets, read page by page. Only a figure the other version's sheets do NOT
-- print is named; every other figure stays on all versions.
WITH book(id, rk) AS (VALUES
  ('1ef51ddd-50ef-4f10-860e-9f778657c1cd'::uuid, true),
  ('352609f9-2bd7-4d55-842c-8d40d14e3b0b', true),
  ('4e44422b-e4a5-44fd-96ea-0cd7aebd2847', true),
  ('609ce298-d0be-40f0-957b-8daa149b7779', true),
  ('96471c9b-72f3-4284-9c45-c17b52a64f2c', NULL),
  ('3dfbff9e-33b6-4873-a355-a32ea1b52634', false),
  ('b8f4fbf4-108a-4142-a47a-dd26795c2c14', false)
), named AS (
  SELECT s.id,
         CASE
           -- 17-inch tyres, fog lamps and the accessory lamp are the Spada's alone
           WHEN s.kind = 'tyre' AND s.value ->> 'size' = '205/55R17' THEN 'Stepwgn Spada'
           WHEN s.kind = 'bulb' AND private.mm_bulb_position_for(s.key, s.applies_to) IN ('front_fog', 'accessory_lamp') THEN 'Stepwgn Spada'
           WHEN b.rk AND s.kind = 'bulb' AND private.mm_bulb_position_for(s.key, s.applies_to) = 'front_position'
                AND s.value ->> 'is_led' = 'true' THEN 'Stepwgn Spada'
           -- pages 475 and 476 of the two 2015 books are the Spada's sheet
           WHEN NOT b.rk AND s.evidence_page IN (475, 476) AND s.status = 'rejected' THEN 'Stepwgn Spada'
           -- 15-inch tyres, the halogen low beam and the 5 W position lamp are the plain StepWGN's alone
           WHEN s.kind = 'tyre' AND s.value ->> 'size' IN ('195/65R15', '205/65R15') THEN 'Stepwgn'
           WHEN s.key = 'headlamp_low_beam' AND s.value ->> 'wattage_w' = '55' THEN 'Stepwgn'
           WHEN b.rk IS NOT NULL AND s.key = 'front_position' AND s.value ->> 'wattage_w' = '5' THEN 'Stepwgn'
         END AS sheet
  FROM public.maintenance_manual_spec_row s
  JOIN book b ON b.id = s.manual_id
)
UPDATE public.maintenance_manual_spec_row s
SET sheet_cars = ARRAY[n.sheet], updated_at = now()
FROM named n
WHERE n.id = s.id AND n.sheet IS NOT NULL;

-- Values thrown out only because Roam did not know the lamp, or because it had no way to say "the Spada's sheet".
-- They wait again and go through the same two reads as every other value.
CREATE TEMP TABLE mm_back AS
SELECT s.id, s.manual_id
FROM public.maintenance_manual_spec_row s
WHERE s.status = 'rejected'
  AND ((s.kind = 'bulb'
        AND (s.reject_reason LIKE 'Not approved twice: Roam does not know the lamp%'
             OR (s.reject_reason LIKE 'The book is unclear here%'
                 AND private.mm_lamp_position_plain(private.mm_lamp_text(s.key)) IS NULL))
        AND private.mm_bulb_position_for(s.key, s.applies_to) IS NOT NULL)
       OR (s.sheet_cars = ARRAY['Stepwgn Spada']
           AND (s.reject_reason LIKE 'This page %Spada%' OR s.reject_reason LIKE 'The listed cars do not specify 16-inch%'))
       OR (s.sheet_cars = ARRAY['Stepwgn'] AND s.key = 'front_position'
           AND s.value ->> 'grade_note' IS NULL
           AND s.reject_reason LIKE 'The book prints this value again on another line%'));

INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
SELECT NULL, 'manual_value_reopened', 'maintenance_manual_spec_row', s.id::text,
       jsonb_build_object('status', s.status, 'set_aside_kind', s.set_aside_kind, 'reason', s.reject_reason),
       jsonb_build_object('status', 'draft', 'reason', 'Roam knows this lamp or this sheet now')
FROM public.maintenance_manual_spec_row s JOIN mm_back b ON b.id = s.id;

UPDATE public.maintenance_manual_spec_row s
SET status = 'draft', set_aside_kind = NULL, reject_reason = NULL, approval_run_id = NULL, verified_by = NULL,
    verified_at = NULL, final_tries = 0, updated_at = now(),
    -- Two versions' figures on one car had cost both their cars and their "sure": they get the book's own cars back,
    -- and the decide takes off the ones the sheet is not for.
    version_ids = CASE WHEN cardinality(s.version_ids) > 0 THEN s.version_ids ELSE COALESCE((
      SELECT array_agg(DISTINCT u.car)
      FROM public.maintenance_manual_spec_row o CROSS JOIN LATERAL unnest(o.version_ids) AS u(car)
      WHERE o.manual_id = s.manual_id AND o.status = 'active' AND o.kind IN ('bulb', 'tyre')), ARRAY[]::uuid[]) END,
    confidence = CASE WHEN s.draft_note LIKE '%hard to read%' THEN s.confidence ELSE 'likely' END,
    draft_note = CASE WHEN s.draft_note LIKE '%hard to read%' THEN s.draft_note END
FROM mm_back b WHERE b.id = s.id;

INSERT INTO public.mm_decide_book_todo (manual_id, wanted_at, reason)
SELECT b.manual_id, clock_timestamp(), 'a lamp or a sheet Roam did not know before; decide the book again'
FROM (SELECT DISTINCT manual_id FROM mm_back) b
ON CONFLICT (manual_id) DO UPDATE SET wanted_at = EXCLUDED.wanted_at, reason = EXCLUDED.reason;

-- The same StepWGN sheets mark each tyre size and rear pressure with a footnote, 2WD or 4WD, that the reader dropped:
-- 195/65R15 and a rear 240 kPa are the 2WD cars', 205/65R15 and a rear 260 kPa the 4WD cars'. The words go back on the
-- figure first, so placing keeps to them from now on.
DO $$
DECLARE
  w record;
  v_n integer := 0;
BEGIN
  FOR w IN
    SELECT s.id, x.words, vc.id AS car
    FROM public.maintenance_manual_spec_row s
    CROSS JOIN LATERAL (
      SELECT CASE
        WHEN s.value ->> 'size' = '195/65R15' THEN '2WD'
        WHEN s.value ->> 'size' = '205/65R15' THEN '4WD'
        WHEN s.key = 'rear' AND s.value ->> 'pressure_kpa' = '240' THEN '2WD'
        WHEN s.key = 'transmission_fluid_capacity_l' THEN '2WD'
        WHEN s.key = 'rear' AND s.value ->> 'pressure_kpa' = '260' THEN '4WD'
      END AS words) x
    CROSS JOIN LATERAL unnest(s.version_ids) AS u(car)
    JOIN public.vehicle_catalog vc ON vc.id = u.car AND vc.drivetrain IN ('2WD', '4WD') AND vc.drivetrain <> x.words
    WHERE s.manual_id IN ('1ef51ddd-50ef-4f10-860e-9f778657c1cd', '352609f9-2bd7-4d55-842c-8d40d14e3b0b',
                          '4e44422b-e4a5-44fd-96ea-0cd7aebd2847', '96471c9b-72f3-4284-9c45-c17b52a64f2c',
                          -- this one is a 2WD-only book: it never mentions 4WD, and prints 240 kPa with no mark
                          '609ce298-d0be-40f0-957b-8daa149b7779')
      AND (s.kind = 'tyre' OR (s.key = 'transmission_fluid_capacity_l' AND s.manual_id = '609ce298-d0be-40f0-957b-8daa149b7779'))
      AND s.status = 'active' AND x.words IS NOT NULL
      -- One page's footnote was read as the headlamp it stands under.
      AND (s.applies_to IS NULL OR s.applies_to IN ('halogen bulb', 'discharge headlamp') OR s.key = 'transmission_fluid_capacity_l')
  LOOP
    PERFORM private.mm_wrong_car_remove_book(w.id, w.car, 'the sheet''s footnote gives this figure to the ' || w.words || ' cars only', NULL);
    UPDATE public.maintenance_manual_spec_row SET applies_to = concat_ws(', ', w.words || ' cars', CASE WHEN applies_to = '交換時' THEN applies_to END), updated_at = now()
    WHERE id = w.id AND COALESCE(applies_to, '') NOT LIKE w.words || ' cars%';
    v_n := v_n + 1;
  END LOOP;
  RAISE NOTICE 'taken off % cars of the other drive', v_n;

  -- One line says 260 kPa for the 2WD cars' rear 17-inch tyre where the page prints 240: a misread, set aside. The right
  -- figure is on the same cars from the page before it.
  FOR w IN
    SELECT s.id, u.car
    FROM public.maintenance_manual_spec_row s CROSS JOIN LATERAL unnest(s.version_ids) AS u(car)
    WHERE s.manual_id = '96471c9b-72f3-4284-9c45-c17b52a64f2c' AND s.evidence_page = 269 AND s.kind = 'tyre'
      AND s.key = 'rear' AND s.status = 'active' AND s.applies_to = '2WD'
      AND s.value ->> 'size' = '205/55R17' AND s.value ->> 'pressure_kpa' = '260'
  LOOP
    PERFORM private.mm_wrong_car_remove_book(w.id, w.car, 'the page prints 240 kPa for the 2WD cars, not 260', NULL);
    UPDATE public.maintenance_manual_spec_row
    SET status = 'rejected', set_aside_kind = 'not_printed', updated_at = now(),
        reject_reason = 'The page prints 240 kPa for the 2WD cars, not 260 (checked by eye).'
    WHERE id = w.id AND cardinality(version_ids) = 0;
  END LOOP;
END;
$$;

-- Figures already approved on a car they do not belong to come off it, each with its history line.
DO $$
DECLARE
  m record;
  v_n integer := 0;
BEGIN
  FOR m IN
    SELECT DISTINCT s.manual_id AS id FROM public.maintenance_manual_spec_row s
    WHERE s.status = 'active'
      AND (cardinality(s.sheet_cars) > 0 OR (s.kind = 'fluid' AND s.key ~ 'transfer|differential'))
  LOOP
    v_n := v_n + private.mm_take_off_wrong_cars(m.id);
  END LOOP;
  FOR m IN SELECT DISTINCT b.manual_id AS id FROM mm_back b LOOP
    PERFORM private.mm_book_status_refresh(m.id);
  END LOOP;
  RAISE NOTICE 'taken off % wrong cars', v_n;
END;
$$;

DROP TABLE mm_back;
DROP FUNCTION pg_temp.mm_patch(regprocedure, text, text);
