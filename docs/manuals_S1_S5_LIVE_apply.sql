-- ============================================================================
-- S1-S5 + CR-06 (3 Dec 2026) - PASTE THIS into the Supabase SQL editor of project csfllzzastacofsvcdsc.
-- Source: supabase/migrations/20261203040303_mm_s1_s5_approve_guard.sql (the block below is that file, unchanged),
-- then the verification reads, then this paste's logbook line (which the committed file must not carry).
--
-- What it changes (schema and functions only - no data):
--   1. S4 / CR-01 + CR-06: public.maintenance_manual_spec_approve refuses - per CAR, not per value - to write a value
--      over a DIFFERENT active value the same book already put on that car + key. The refused car is returned in the
--      new `refused_reason` column ("this book already gives this car 13.2 for coolant_capacity_l; this value is
--      11.2"), the other cars of the value are still written, and nothing is rolled back. Two spellings of one grade
--      ("0W-16" against "Toyota Genuine Motor Oil SP 0W-16") and 4.6 against 4.60 count as the same value (S3).
--   2. CR-06: a car the book does not cover, or one a newer edition already covers, is skipped the same way and
--      returned with its reason. Before this, one refused car lost the value for every car.
--   3. private.mm_spec_value_core(text): the one "is this the same value" rule (S3), used only for that comparison.
--   4. public.mm_draft_books(after, limit): the books whose stored draft values still need placing again, in id order
--      with how many are left - the read the admin route POST /maintenance-manuals/replace-all-drafts walks 20 at a
--      time. Read-only; the placing itself is the edge rule, never SQL.
--
-- Why the function is dropped first: its OUT table gains `refused_reason`, and Postgres cannot change a function's
-- return type in place. The function has no dependants, and the paste re-grants it to service_role only, as before.
-- Tyres are deliberately outside rule 1: a car has a standard size and an optional size at one position (two
-- vehicle_tyre rows), so two sizes there is the catalogue's own shape, not a clash.
--
-- After pasting, the ~18,000 stored values are placed again by the app: the Dominion Manuals tab's
-- "Re-check every book's cars" button walks mm_draft_books 20 books a call until 0 are left.
-- ============================================================================

begin;
-- 74-35 (3 Dec 2026) — docs/manuals-self-running-audit.md step 1, S4 + CR-06: one book, one value per car and key,
-- and one refused car no longer loses the value for every car.
--
-- (a) S4 / CR-01: approval REFUSES to write a value over a DIFFERENT value the same book already put on that car + key,
--     and the error names both values. One book giving one car two figures for one key is the 1,843-pair defect: the
--     second approval used to win silently. Two spellings of one grade ("0W-16" against "Toyota Genuine Motor Oil
--     SP 0W-16") and 4.6 against 4.60 are the SAME value (S3), so the comparison is by the value's core, not its text.
-- (b) CR-06: a car the book does not cover, or one a newer edition already covers, is skipped and returned in the new
--     `refused_reason` column; every other car is still written. Previously the refusal RAISEd inside the car loop, so
--     the whole value was lost for every car.
--
-- The function's body is the live one (pg_get_functiondef checked 3 Dec 2026, version 20261203025843), with the two
-- changes above. The return type gains a column, so the function is dropped and recreated: it has no dependants and is
-- granted to service_role only, exactly as before.
--
-- Tyres are deliberately outside (a): a car has more than one tyre size at one position (the standard size and the
-- optional one are two vehicle_tyre rows), so two sizes there is the catalogue's own shape, not a clash.

-- ---------------------------------------------------------------------------------------------------------------
-- S3: one value's core. The same rule as specValueCore in packages/vehicle-catalog-core/src/manualPlacement.ts — a
-- viscosity grade is the grade, a fuel is its own words, a number is its number, and anything else is its words
-- without the maker's brand and packaging. Used only to compare two values, never to store one.
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.mm_spec_value_core(p_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $fn$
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
    -- a fuel is its own words: "Regular unleaded gasoline" is "Regular unleaded"
    WHEN (SELECT t FROM v) ~ '\m(regular|premium|unleaded|leaded|diesel|electric|hybrid|lpg|e85|e100|cng)\M' THEN
      'fuel:' || array_to_string(ARRAY(
        SELECT w FROM unnest(ARRAY['regular', 'premium', 'unleaded', 'leaded', 'diesel', 'electric', 'hybrid', 'lpg', 'e85', 'e100', 'cng']) AS w
        WHERE (SELECT t FROM v) ~ ('\m' || w || '\M')
      ), ' ')
    ELSE btrim(regexp_replace(
      regexp_replace((SELECT t FROM v), '\m(toyota|genuine|castle|motor oil|engine oil|gear oil|oil|fluid|type|or equivalent)\M', ' ', 'g'),
      '[^a-z0-9]+', ' ', 'g'))
  END
$fn$;

-- ---------------------------------------------------------------------------------------------------------------
-- The approve function. Signature is unchanged; the OUT table gains `refused_reason` (NULL on a written car).
-- ---------------------------------------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.maintenance_manual_spec_approve(uuid, uuid[], uuid);

CREATE FUNCTION public.maintenance_manual_spec_approve(
  p_spec_id uuid,
  p_version_ids uuid[] DEFAULT NULL::uuid[],
  p_actor uuid DEFAULT NULL::uuid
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
  v_new_value := COALESCE(r.value ->> 'value', r.value ->> 'size', r.value ->> 'bulb_ref', '');

  v_printed := r.evidence_page - COALESCE(m.page_offset, 0);
  v_note := format(
    'Read from %s (%s), printed page %s.',
    m.title,
    COALESCE(m.market, 'market unknown'),
    v_printed
  );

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
    -- A car that already holds a DIFFERENT active value from this same book is refused for THIS car only: writing this
    -- one would silently replace the figure the book itself printed (the 1,843-pair defect), and refusing the whole
    -- value would lose every other car of it. Tyres are exempt: two sizes at one position are two vehicle_tyre rows,
    -- which is the catalogue's own shape.
    IF r.kind <> 'tyre' THEN
      v_other_id := NULL;
      v_other_value := NULL;
      SELECT a.id, COALESCE(a.value ->> 'value', a.value ->> 'size', a.value ->> 'bulb_ref', '')
        INTO v_other_id, v_other_value
      FROM public.maintenance_manual_spec_row a
      WHERE a.manual_id = r.manual_id
        AND a.status = 'active'
        AND a.kind = r.kind
        AND a.id <> r.id
        AND public.mm_spec_key_for(a.key, a.applies_to) = v_key
        AND v_id = ANY (a.version_ids)
        AND private.mm_spec_value_core(COALESCE(a.value ->> 'value', a.value ->> 'size', a.value ->> 'bulb_ref', ''))
            <> private.mm_spec_value_core(v_new_value)
      LIMIT 1;
      IF v_other_id IS NOT NULL THEN
        -- CR-06, S4: a refused car, exactly like a car the book does not cover. The other cars are still written.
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

    -- --- bulbs: one row per lamp position -----------------------------------------------------------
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
      WHERE b.vehicle_catalog_id = v_id AND b.position = r.key;

      INSERT INTO public.vehicle_bulb (
        vehicle_catalog_id, position, bulb_ref, wattage_w, is_led, grade_note, source_note,
        evidence_url, manual_id, evidence_page
      ) VALUES (
        v_id,
        r.key,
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
        'position', r.key, 'bulb_ref', v_text,
        'wattage_w', NULLIF(v_watts, ''),
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := NULLIF(concat_ws(' ', NULLIF(v_text, ''), NULLIF(v_watts, '') || ' W'), '');
      changed := v_old IS DISTINCT FROM new_value;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
        jsonb_build_object('position', r.key, 'value', v_old), v_after);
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
    v_written := v_written || v_id;
    RETURN NEXT;
  END LOOP;

  -- The row goes live for the cars actually written. Every car refused (or a value that wrote nothing) leaves it a
  -- draft, so it stays on the check screen with its reasons instead of disappearing as an approved value.
  IF cardinality(v_written) > 0 THEN
    UPDATE public.maintenance_manual_spec_row
    SET status = 'active',
        confidence = 'confirmed',
        version_ids = v_written,
        verified_by = p_actor,
        verified_at = now(),
        updated_at = now()
    WHERE id = p_spec_id;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid) TO service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- S1-S5: the books whose stored draft values must be placed again by the new rule, in id order after a cursor, with
-- how many books are still to do. The admin route POST /maintenance-manuals/replace-all-drafts walks it 20 books a
-- call; the route does the placing (the rule lives in the edge function, not in SQL). Read-only.
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mm_draft_books(p_after uuid DEFAULT NULL, p_limit integer DEFAULT 20)
RETURNS TABLE(manual_id uuid, books_left bigint)
LANGUAGE sql
STABLE
SET search_path TO ''
AS $fn$
  WITH books AS (
    SELECT DISTINCT r.manual_id
    FROM public.maintenance_manual_spec_row r
    WHERE r.status = 'draft'
      AND (p_after IS NULL OR r.manual_id > p_after)
  )
  SELECT b.manual_id, count(*) OVER () AS books_left
  FROM books b
  ORDER BY b.manual_id
  LIMIT greatest(1, least(COALESCE(p_limit, 20), 50))
$fn$;

REVOKE ALL ON FUNCTION public.mm_draft_books(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_draft_books(uuid, integer) TO service_role;

-- The RPC's shape changed (one more column): let PostgREST pick it up.
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- Verify (read-only). Each line answers one question; none of them writes.
-- ============================================================================

-- 1. The approve function is the new one: six columns, the last is refused_reason.
select p.proname, pg_get_function_result(p.oid) as returns
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'maintenance_manual_spec_approve';

-- 2. The one "same value" rule exists (S3), and the batching read exists.
select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where (n.nspname = 'private' and p.proname = 'mm_spec_value_core')
   or (n.nspname = 'public' and p.proname = 'mm_draft_books');

-- 3. Same grade / same fuel / same number count as one value; two different grades do not.
select
  private.mm_spec_value_core('0W-16') = private.mm_spec_value_core('Toyota Genuine Motor Oil SP 0W-16') as same_grade,
  private.mm_spec_value_core('Regular unleaded') = private.mm_spec_value_core('Regular unleaded gasoline') as same_fuel,
  private.mm_spec_value_core('4.6') = private.mm_spec_value_core('4.60') as same_number,
  private.mm_spec_value_core('0W-16') <> private.mm_spec_value_core('0W-20') as other_grade;

-- 4. The batching read: the first book with draft values, and how many books still hold them.
select manual_id, books_left from public.mm_draft_books(null, 1);

-- The logbook line (the owner's paste is never recorded by the editor; this is what makes CI's version list match):
INSERT INTO supabase_migrations.schema_migrations (version, name)
VALUES ('20261203040303', 'mm_s1_s5_approve_guard')
ON CONFLICT (version) DO NOTHING;

commit;
