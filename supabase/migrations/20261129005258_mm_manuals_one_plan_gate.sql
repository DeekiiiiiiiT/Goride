-- Manuals section, one plan — Release A in the database (docs/manuals-section-full-review.md §15 steps 3–5).
-- 29 Nov 2026.
--
-- 1. ONE gate for "does this book cover this car" (review 3.3/3.4): mm_manual_covers_car. Same make + model (every
--    family of it — the C-HR's 7 flat families included, review 3.1), inside the book's dates, and — once the owner
--    has said which engine the book is for — that engine. Used by the only writer (spec_approve) and by
--    maintenance_manual_fits_car (sharing, counts, verification).
-- 2. Newest edition wins (review 4.3): spec_approve refuses a value when a NEWER edition of the same market already
--    gave this figure for this car, and says which book. Older editions stay as evidence.
-- 3. "Verified" is honest (review 0.5 / 9.2): a car is verified only when a covering book gives every figure the
--    catalogue needs; otherwise it is "partly", with how many of how many.
-- 4. The two fit functions are not callable by signed-in users (review 12.1).

-- 1. The gate -------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.mm_manual_covers_car(p_manual_id uuid, p_car_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- NULL = the book covers the car; otherwise why not, in plain words.
  SELECT CASE
    WHEN m.id IS NULL THEN 'the manual was not found'
    WHEN vc.id IS NULL THEN 'the car was not found'
    WHEN m.make IS NOT NULL
         AND NOT (lower(btrim(vc.make)) = lower(btrim(m.make)) AND lower(btrim(vc.model)) = lower(btrim(m.model)))
      THEN 'it is another model'
    WHEN m.make IS NULL
         AND NOT (vc.platform_id = m.platform_id OR p.parent_id = m.platform_id
                  OR vc.platform_id = ANY (m.extra_platform_ids) OR p.parent_id = ANY (m.extra_platform_ids))
      THEN 'it is not in the book''s families'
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
    ELSE NULL
  END
  FROM (SELECT 1) one
  LEFT JOIN public.maintenance_manual m ON m.id = p_manual_id
  LEFT JOIN public.vehicle_catalog vc ON vc.id = p_car_id
  LEFT JOIN public.vehicle_platform p ON p.id = vc.platform_id;
$$;

REVOKE ALL ON FUNCTION public.mm_manual_covers_car(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_manual_covers_car(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.maintenance_manual_fits_car(p_manual_id uuid, p_catalog_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.mm_manual_covers_car(p_manual_id, p_catalog_id) IS NULL;
$$;

REVOKE ALL ON FUNCTION public.maintenance_manual_fits_car(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_fits_car(uuid, uuid) TO service_role;
DO $$
BEGIN
  IF to_regprocedure('public.maintenance_rule_fits_car(text, uuid, uuid)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.maintenance_rule_fits_car(text, uuid, uuid) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.maintenance_rule_fits_car(text, uuid, uuid) TO service_role;
  END IF;
END $$;

-- 2. Editions ---------------------------------------------------------------------------------------------------

-- A book's edition date: the printed date, else the first build month it covers, else when it was uploaded.
CREATE OR REPLACE FUNCTION public.mm_edition_date(p_manual_id uuid)
RETURNS date
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    m.printed_date,
    CASE WHEN m.year_from IS NOT NULL THEN make_date(m.year_from, COALESCE(m.month_from, 1)::integer, 1) END,
    m.uploaded_at::date
  )
  FROM public.maintenance_manual m
  WHERE m.id = p_manual_id;
$$;

-- The title of a newer edition (same market, covers the car) that already gives this figure for this car, or NULL.
CREATE OR REPLACE FUNCTION public.mm_newer_edition_value(p_spec_id uuid, p_car_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT o.title
  FROM public.maintenance_manual_spec_row r
  JOIN public.maintenance_manual m ON m.id = r.manual_id
  JOIN public.maintenance_manual_spec_row a
    ON a.status = 'active' AND a.kind = r.kind AND a.key = r.key AND p_car_id = ANY (a.version_ids)
   AND a.manual_id <> r.manual_id
  JOIN public.maintenance_manual o ON o.id = a.manual_id AND o.status <> 'rejected' AND o.market = m.market
  WHERE r.id = p_spec_id
    AND public.mm_manual_covers_car(o.id, p_car_id) IS NULL
    AND (public.mm_edition_date(o.id), o.uploaded_at) > (public.mm_edition_date(m.id), m.uploaded_at)
  ORDER BY public.mm_edition_date(o.id) DESC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.mm_edition_date(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_newer_edition_value(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_edition_date(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_newer_edition_value(uuid, uuid) TO service_role;

-- The only writer, now behind the gate and the edition rule (body otherwise unchanged from 20261127210227).
CREATE OR REPLACE FUNCTION public.maintenance_manual_spec_approve(
  p_spec_id uuid,
  p_version_ids uuid[] DEFAULT NULL::uuid[],
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS TABLE(written_version_id uuid, target_table text, old_value text, new_value text, changed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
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

  v_printed := r.evidence_page - COALESCE(m.page_offset, 0);
  v_note := format(
    'Read from %s (%s), printed page %s.',
    m.title,
    COALESCE(m.market, 'market unknown'),
    v_printed
  );

  FOREACH v_id IN ARRAY v_ids LOOP
    v_reason := public.mm_manual_covers_car(m.id, v_id);
    IF v_reason IS NOT NULL THEN
      RAISE EXCEPTION 'this book does not cover that car: %', v_reason
        USING HINT = 'A value can only be written to a car the book is for (its model, its dates, its engine).';
    END IF;

    v_newer := public.mm_newer_edition_value(r.id, v_id);
    IF v_newer IS NOT NULL THEN
      RAISE EXCEPTION 'a newer edition already gives this figure for that car: %', v_newer
        USING HINT = 'The newest edition that covers a car wins; this older book stays as evidence.';
    END IF;

    v_old := NULL;
    v_target := NULL;
    v_before := NULL;
    v_after := NULL;

    -- --- a plain catalogue column: oil capacity, coolant capacity, fuel tank -------------------------
    IF r.kind IN ('fluid', 'fuel')
       AND r.key IN ('engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity') THEN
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
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- bulbs: one row per lamp position -----------------------------------------------------------
    IF r.kind = 'bulb' THEN
      v_target := 'vehicle_bulb';
      v_text := btrim(COALESCE(r.value ->> 'bulb_ref', ''));
      IF v_text = '' THEN
        RAISE EXCEPTION 'a bulb value needs the bulb the page prints';
      END IF;

      SELECT b.bulb_ref INTO v_old
      FROM public.vehicle_bulb b
      WHERE b.vehicle_catalog_id = v_id AND b.position = r.key;

      INSERT INTO public.vehicle_bulb (
        vehicle_catalog_id, position, bulb_ref, wattage_w, is_led, grade_note, source_note,
        evidence_url, manual_id, evidence_page
      ) VALUES (
        v_id,
        r.key,
        v_text,
        NULLIF(btrim(COALESCE(r.value ->> 'wattage_w', '')), ''),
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
        'wattage_w', r.value ->> 'wattage_w',
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := v_text;
      changed := v_old IS DISTINCT FROM v_text;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
        jsonb_build_object('position', r.key, 'value', v_old), v_after);
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- everything else is a named spec value on the version ---------------------------------------
    v_target := 'catalog_spec_value';
    v_text := btrim(COALESCE(r.value ->> 'value', ''));
    IF v_text = '' THEN
      RAISE EXCEPTION 'the value for % is empty', r.key;
    END IF;

    SELECT s.value INTO v_old
    FROM public.catalog_spec_value s
    WHERE s.scope = 'variant' AND s.spec_key = r.key AND s.vehicle_catalog_id = v_id;

    INSERT INTO public.catalog_spec_value (
      spec_key, scope, vehicle_catalog_id, value, evidence_url, verified_by, verified_at,
      trust, trust_route, source_note
    ) VALUES (
      r.key, 'variant', v_id, v_text, 'r2:private/' || m.file_key, p_actor, now(),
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
      'spec_key', r.key, 'value', v_text,
      'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
      'printed_page', v_printed, 'spec_row_id', r.id
    );
    written_version_id := v_id;
    target_table := v_target;
    old_value := v_old;
    new_value := v_text;
    changed := v_old IS DISTINCT FROM v_text;
    PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
      jsonb_build_object('spec_key', r.key, 'value', v_old), v_after);
    RETURN NEXT;
  END LOOP;

  UPDATE public.maintenance_manual_spec_row
  SET status = 'active',
      confidence = 'confirmed',
      version_ids = v_ids,
      verified_by = p_actor,
      verified_at = now(),
      updated_at = now()
  WHERE id = p_spec_id;
END;
$function$;

-- 3. Honest "verified" --------------------------------------------------------------------------------------------

-- The printed figures a car needs before Roam calls it verified by a manual.
CREATE OR REPLACE FUNCTION public.mm_needed_spec_keys()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT ARRAY[
    'fluid:engine_oil_capacity_l', 'fluid:engine_oil_grade', 'fluid:coolant_capacity_l', 'fluid:brake_fluid',
    'fluid:transmission_fluid', 'fuel:fuel_tank_capacity', 'fuel:fuel_grade', 'tyre:front', 'tyre:rear'
  ];
$$;

DROP FUNCTION IF EXISTS public.catalog_verification(uuid[]);
CREATE FUNCTION public.catalog_verification(p_ids uuid[])
RETURNS TABLE(vehicle_catalog_id uuid, status text, manuals jsonb, fields jsonb, coverage jsonb)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH cars AS (
    SELECT vc.id, vc.added_from_manual_id
    FROM public.vehicle_catalog vc
    WHERE vc.id = ANY (p_ids)
  ), vals AS (
    -- Only values from a book that still covers the car count (a book the gate now refuses proves nothing).
    SELECT c.id AS car_id, m.id AS manual_id, m.title, m.checked_at, s.kind, s.key,
           s.evidence_page - COALESCE(m.page_offset, 0) AS printed_page
    FROM cars c
    JOIN public.maintenance_manual_spec_row s ON s.status = 'active' AND c.id = ANY (s.version_ids)
    JOIN public.maintenance_manual m ON m.id = s.manual_id AND m.status <> 'rejected'
    WHERE public.mm_manual_covers_car(m.id, c.id) IS NULL
  ), have AS (
    SELECT c.id AS car_id,
           ARRAY(SELECT DISTINCT v.kind || ':' || v.key FROM vals v WHERE v.car_id = c.id
                 AND v.kind || ':' || v.key = ANY (public.mm_needed_spec_keys())) AS keys
    FROM cars c
  )
  SELECT
    c.id,
    CASE
      WHEN cardinality(h.keys) = cardinality(public.mm_needed_spec_keys()) THEN 'verified'
      WHEN EXISTS (SELECT 1 FROM vals v WHERE v.car_id = c.id) THEN 'partly'
      WHEN c.added_from_manual_id IS NOT NULL THEN 'added_from_manual'
      ELSE 'unverified'
    END,
    COALESCE((
      SELECT jsonb_agg(DISTINCT jsonb_build_object('id', v.manual_id, 'title', v.title, 'checked_at', v.checked_at))
      FROM vals v WHERE v.car_id = c.id
    ), '[]'::jsonb),
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object('kind', v.kind, 'key', v.key, 'manual_id', v.manual_id, 'title', v.title, 'printed_page', v.printed_page)
                       ORDER BY v.kind, v.key)
      FROM vals v WHERE v.car_id = c.id
    ), '[]'::jsonb),
    jsonb_build_object(
      'have', cardinality(h.keys),
      'need', cardinality(public.mm_needed_spec_keys()),
      'missing', to_jsonb(ARRAY(SELECT k FROM unnest(public.mm_needed_spec_keys()) k WHERE NOT k = ANY (h.keys)))
    )
  FROM cars c
  JOIN have h ON h.car_id = c.id;
$function$;

REVOKE ALL ON FUNCTION public.catalog_verification(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalog_verification(uuid[]) TO service_role;

CREATE OR REPLACE FUNCTION public.catalog_verification_summary()
RETURNS TABLE(models_total integer, models_verified integer, versions_total integer, versions_verified integer, versions_with_note integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH proven AS (
    -- Verified = a covering book gives every needed figure (mm_needed_spec_keys), not just one.
    SELECT v AS id
    FROM public.maintenance_manual_spec_row s
    JOIN public.maintenance_manual m ON m.id = s.manual_id AND m.status <> 'rejected'
    CROSS JOIN LATERAL unnest(s.version_ids) AS v
    WHERE s.status = 'active'
      AND s.kind || ':' || s.key = ANY (public.mm_needed_spec_keys())
      AND public.mm_manual_covers_car(m.id, v) IS NULL
    GROUP BY v
    HAVING count(DISTINCT s.kind || ':' || s.key) = cardinality(public.mm_needed_spec_keys())
  ), noted AS (
    -- Cars of a note's own model that get at least one of its approved rules.
    SELECT DISTINCT vc.id
    FROM public.maintenance_task_templates t
    JOIN public.maintenance_manual m ON m.id = t.manual_id AND m.status <> 'rejected'
    JOIN public.vehicle_catalog vc ON lower(btrim(vc.make)) = lower(btrim(m.make)) AND lower(btrim(vc.model)) = lower(btrim(m.model))
    JOIN public.vehicle_platform p ON p.id = vc.platform_id
    WHERE t.status = 'active' AND t.archived_at IS NULL AND t.template_scope = 'platform'
      AND t.platform_id IN (vc.platform_id, COALESCE(p.parent_id, p.id))
      AND public.maintenance_rule_fits_car(t.task_name, t.manual_id, vc.id)
  ), cars AS (
    SELECT vc.id, lower(btrim(vc.make)) || '|' || lower(btrim(vc.model)) AS model_key,
           (p.id IS NOT NULL) AS ok, (n.id IS NOT NULL) AS has_note
    FROM public.vehicle_catalog vc
    LEFT JOIN proven p ON p.id = vc.id
    LEFT JOIN noted n ON n.id = vc.id
    WHERE vc.make IS NOT NULL AND vc.model IS NOT NULL
  )
  SELECT
    count(DISTINCT model_key)::integer,
    count(DISTINCT model_key) FILTER (WHERE ok)::integer,
    count(*)::integer,
    count(*) FILTER (WHERE ok)::integer,
    count(*) FILTER (WHERE has_note)::integer
  FROM cars;
$function$;
