-- Step 4d speed fix (R4d-03 / R4d-04), Claude, 3 Dec 2026.
-- After the 4d paste, Dominion's "See what Roam would approve" stopped with "statement timeout".
--   R4d-04: these helpers were SQL functions with SET search_path, which Postgres 17 cannot fold into the caller, so
--           it planned them again on EVERY call (mm_decide_newer_edition alone: about 7 ms a call, 887 calls).
--           They are PL/pgSQL now (same signature, same answer), so each plan is made once per session and reused.
--   R4d-03: mm_decide_classify reads the printed condition words once per value, not once per value and car, and only
--           works a condition out per car when the value prints one (or is a clutch figure). Same verdicts.
--   R4d-05: the other values on the same cars ("claims") are read in stages so no helper runs once per value, car and
--           scope row (363,779 calls for a 240-row batch before); the clash tests meet them in one hash join instead
--           of one scan per value; book-against-book answers are worked out once per pair of books; and the newer-
--           edition question is asked only where a newer edition of the same market prints a different value.
--           Measured on live (read-only, session copies): a 600-row count batch went from over 115 s to about 17 s,
--           with 0 differences from the live answers on three samples (first 60 rows, 60 rows from row 3,000, and
--           every waiting row of the biggest book).
-- No decision changes, so no rule-change row and no new walk.

CREATE OR REPLACE FUNCTION private.mm_spec_value_text(p_kind text, p_value jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
BEGIN
  -- Claude R4d-04: PL/pgSQL, not SQL, so Postgres 17 plans it once per session instead of on every call.
  RETURN (
    SELECT CASE
      WHEN p_kind = 'tyre' THEN concat_ws(' ', NULLIF(btrim(COALESCE(p_value ->> 'size', '')), ''), NULLIF(btrim(COALESCE(p_value ->> 'pressure_kpa', '')), ''))
      -- G9-3: `watts` and `wattage_w` are one field.
      WHEN p_kind = 'bulb' THEN private.mm_bulb_value_text(p_value ->> 'bulb_ref', COALESCE(p_value ->> 'wattage_w', p_value ->> 'watts'))
      ELSE COALESCE(p_value ->> 'value', '')
    END
  );
END;
$function$;

CREATE OR REPLACE FUNCTION private.mm_spec_value_core(p_value text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
BEGIN
  -- Claude R4d-04: PL/pgSQL, not SQL, so Postgres 17 plans it once per session instead of on every call.
  RETURN (
    WITH v AS (
      SELECT lower(regexp_replace(btrim(COALESCE(p_value, '')), '\s+', ' ', 'g')) AS t
    ), g AS (
      SELECT (regexp_match((SELECT t FROM v), '(\d{1,2})\s*w\s*-\s*(\d{2})'))[1] AS a,
             (regexp_match((SELECT t FROM v), '(\d{1,2})\s*w\s*-\s*(\d{2})'))[2] AS b
    )
    SELECT CASE
      WHEN (SELECT t FROM v) = '' THEN ''
      -- a number is its number: 4.6 and 4.60 are one figure
      WHEN (SELECT t FROM v) ~ '^\d+(\.\d+)?$' THEN trim_scale((SELECT t FROM v)::numeric)::text
      -- a viscosity grade is the grade, whatever the brand printed beside it
      WHEN (SELECT a FROM g) IS NOT NULL THEN (SELECT a FROM g) || 'w-' || (SELECT b FROM g)
      -- a fuel is its own words
      WHEN (SELECT t FROM v) ~ '\m(regular|premium|unleaded|leaded|diesel|electric|hybrid|lpg|e85|e100|cng)\M' THEN
        'fuel:' || array_to_string(ARRAY(
          SELECT w FROM unnest(ARRAY['regular', 'premium', 'unleaded', 'leaded', 'diesel', 'electric', 'hybrid', 'lpg', 'e85', 'e100', 'cng']) AS w
          WHERE (SELECT t FROM v) ~ ('\m' || w || '\M')
        ), ' ')
      ELSE btrim(regexp_replace(
        -- G8-2: the wrapper words go ("Toyota Genuine", "Type", "or equivalent"), then "auto" is read as ATF:
        -- "Toyota Genuine Auto Fluid WS" becomes "atf ws", the same code as "Toyota Genuine ATF WS".
        regexp_replace(
          regexp_replace((SELECT t FROM v), '\m(toyota|genuine|castle|motor oil|engine oil|gear oil|oil|fluid|type|or equivalent)\M', ' ', 'g'),
          '\mauto\M', 'atf', 'g'),
        '[^a-z0-9]+', ' ', 'g'))
    END
  );
END;
$function$;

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
    END
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.mm_edition_date(p_manual_id uuid)
 RETURNS date
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  -- Claude R4d-04: PL/pgSQL, not SQL, so Postgres 17 plans it once per session instead of on every call.
  RETURN (
    SELECT COALESCE(
      m.printed_date,
      CASE WHEN m.year_from IS NOT NULL THEN make_date(m.year_from, COALESCE(m.month_from, 1)::integer, 1) END,
      m.uploaded_at::date
    )
    FROM public.maintenance_manual m
    WHERE m.id = p_manual_id
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.mm_decide_same_edition(p_a uuid, p_b uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  -- Claude R4d-04: PL/pgSQL, not SQL, so Postgres 17 plans it once per session instead of on every call.
  RETURN (
    SELECT COALESCE((
      SELECT public.mm_edition_date(a.id) IS NOT DISTINCT FROM public.mm_edition_date(b.id)
             AND a.page_count = b.page_count
      FROM public.maintenance_manual a, public.maintenance_manual b
      WHERE a.id = p_a AND b.id = p_b
    ), false)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.mm_decide_older_same_market(p_older uuid, p_newer uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  -- Claude R4d-04: PL/pgSQL, not SQL, so Postgres 17 plans it once per session instead of on every call.
  RETURN (
    SELECT EXISTS (
      SELECT 1
      FROM public.maintenance_manual a
      JOIN public.maintenance_manual b ON b.id = p_newer
      WHERE a.id = p_older
        AND a.market IS NOT NULL AND b.market IS NOT NULL
        AND upper(btrim(a.market)) = upper(btrim(b.market))
        AND (public.mm_edition_date(a.id), a.uploaded_at) < (public.mm_edition_date(b.id), b.uploaded_at)
        AND NOT public.mm_decide_same_edition(a.id, b.id)
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.mm_manual_covers_car(p_manual_id uuid, p_car_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  -- Claude R4d-04: PL/pgSQL, not SQL, so Postgres 17 plans it once per session instead of on every call.
  RETURN (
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
      -- BU-ENG-71: every family test is COALESCE(…, false), so a car with no parent family cannot make the gate NULL.
      WHEN COALESCE(cardinality(m.model_codes), 0) > 0
           AND NOT (
             regexp_replace(upper(COALESCE(vc.chassis_code, '')), '[^A-Z0-9]', '', 'g')
               = ANY (ARRAY(SELECT regexp_replace(upper(x), '[^A-Z0-9]', '', 'g') FROM unnest(m.model_codes) x))
             OR COALESCE(vc.platform_id = m.platform_id, false)
             OR COALESCE(p.parent_id = m.platform_id, false)
             OR COALESCE(vc.platform_id = ANY (m.extra_platform_ids), false)
             OR COALESCE(p.parent_id = ANY (m.extra_platform_ids), false)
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
    LEFT JOIN public.vehicle_platform p ON p.id = vc.platform_id
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.mm_decide_newer_edition(p_spec_id uuid, p_car_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  -- Claude R4d-04: PL/pgSQL, not SQL, so Postgres 17 plans it once per session instead of on every call.
  RETURN (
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
    LIMIT 1
  );
END;
$function$;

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
           -- Claude R4d-03: a value that prints no condition word (4 in 5) is every car's plain figure; only a value
           -- with a condition word (or a clutch figure, C4c-9) is worked out per car.
           ARRAY(SELECT CASE
                          WHEN (c.cond_note IS NULL OR left(c.cond_note, 1) = '?')
                               AND c.spec_key IS DISTINCT FROM 'clutch_fluid' THEN NULL
                          ELSE private.mm_condition_for_car(c.kind, c.key, c.applies_to,
                                 vc.drivetrain::text, vc.transmission::text, vc.engine_type::text,
                                 concat_ws(' ', vc.fuel_type, vc.fuel_category, vc.fuel))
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
           s.version_ids,
           s.value,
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
           r.spec_key,
           private.mm_spec_condition_for(r.kind, r.key, r.applies_to) AS note,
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
               ELSE private.mm_spec_condition_of(r.kind, r.key, r.applies_to, c.car)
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
           f.*
    FROM proved p
    LEFT JOIN newer n ON n.row_id = p.id
    LEFT JOIN pairs pr ON pr.row_id = p.id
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

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- The logbook line: the SQL editor never records a paste, so the paste file carries it. Never in the committed file.
-- ---------------------------------------------------------------------------
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261203234339', 'mm_step4d_speed') ON CONFLICT (version) DO NOTHING;
