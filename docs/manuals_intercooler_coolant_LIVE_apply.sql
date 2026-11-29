-- PASTE INTO THE SUPABASE SQL EDITOR (project csfllzzastacofsvcdsc), all at once. 29 Nov 2026. No deploy needed.
-- A turbo's intercooler coolant becomes its own figure, and the 3 Japanese C-HR 1.2 turbos are repaired
-- (coolant back to 6.5 L; 1.9 L kept as the intercooler coolant). Same fix as the hybrid coolant.
-- The last statement shows: cars_back_to_6_5 3 | named_copies_fixed 3 | intercooler_figures 3 | history_rows 3.

-- Manuals: a turbo's intercooler coolant is its own figure too (29 Nov 2026, found while checking the C-HR books).
--
-- The C-HR 1.2 turbo books print coolant twice: 6.5 L (2019 book) for the engine and 1.9 L for the intercooler's own
-- circuit. Both were read as "coolant_capacity_l", so approving the 2019 book wrote 6.5 then 1.9 over the 3 Japanese
-- turbos' coolant. Same fix as the hybrid (20261129022825): a coolant line whose remark names the intercooler goes to
-- its own figure, intercooler_coolant_capacity_l. (The one-off repair is in the pasted copy only:
-- docs/manuals_intercooler_coolant_LIVE_apply.sql.)

INSERT INTO public.spec_key (key, label, value_type, unit)
VALUES ('intercooler_coolant_capacity_l', 'Intercooler coolant capacity', 'number', 'L')
ON CONFLICT (key) DO NOTHING;

-- The only writer (body unchanged from 20261129022825 except the intercooler line in the key routing).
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
  v_key text;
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

  -- A hybrid prints two coolant figures: the engine's and the power control unit's (inverter) own circuit. Only the
  -- engine's is "Coolant capacity"; the other is its own figure, never written over it (C-HR 2017 hybrid, 29 Nov).
  v_key := CASE
    WHEN r.key = 'coolant_capacity_l'
         AND COALESCE(r.applies_to, '') ~* 'power control unit|inverter|hybrid system|\mpcu\M'
      THEN 'hybrid_coolant_capacity_l'
    WHEN r.key = 'coolant_capacity_l'
         AND COALESCE(r.applies_to, '') ~* 'intercooler|inter cooler|charge air'
      THEN 'intercooler_coolant_capacity_l'
    ELSE r.key
  END;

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

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261129024832', 'mm_intercooler_coolant_own_figure') ON CONFLICT (version) DO NOTHING;

-- ONE-OFF REPAIR (pasted copy only): the 3 Japanese C-HR 1.2 turbos got the intercooler's 1.9 L over the engine's
-- 6.5 L at 02:07 UTC (2019 book). Put the engine figure back, keep 1.9 L as the intercooler's own figure; History
-- keeps every step.
WITH book AS (
  SELECT m.id, m.title, m.file_key, m.page_offset FROM public.maintenance_manual m WHERE m.id = '192648b3-ff93-41d1-b08b-674a29e21843'
), eng AS (
  SELECT s.* FROM public.maintenance_manual_spec_row s WHERE s.id = '61b5cc8c-33a0-4395-b2b5-e8407b6e4f0f'
), ic AS (
  SELECT s.* FROM public.maintenance_manual_spec_row s WHERE s.id = '9feede76-b8b0-41ad-8df4-0f47e57c689c'
), cars AS (
  SELECT unnest(ARRAY['d3164227-aa28-43ec-9f4d-dd507ccec30a','945784c0-816d-44cf-9efb-7073d1e9ca3b','3a167c66-346f-4122-a957-324a368e0822']::uuid[]) AS id
), col AS (
  UPDATE public.vehicle_catalog vc SET coolant_capacity_l = 6.5
  FROM cars WHERE vc.id = cars.id AND vc.coolant_capacity_l = 1.9
  RETURNING vc.id
), csv_engine AS (
  UPDATE public.catalog_spec_value s SET value = '6.5'
  FROM cars WHERE s.scope = 'variant' AND s.spec_key = 'coolant_capacity_l' AND s.vehicle_catalog_id = cars.id AND s.value = '1.9'
  RETURNING s.vehicle_catalog_id
), csv_ic AS (
  INSERT INTO public.catalog_spec_value (spec_key, scope, vehicle_catalog_id, value, evidence_url, verified_by, verified_at, trust, trust_route, source_note)
  SELECT 'intercooler_coolant_capacity_l', 'variant', cars.id, '1.9', 'r2:private/' || b.file_key, i.verified_by, now(), 'confirmed', 'maker_document',
         format('Read from %s (JP), printed page %s. Intercooler.', b.title, i.evidence_page - COALESCE(b.page_offset, 0))
  FROM cars CROSS JOIN book b CROSS JOIN ic i
  ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant' DO UPDATE SET value = EXCLUDED.value, source_note = EXCLUDED.source_note
  RETURNING vehicle_catalog_id
), hist AS (
  INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  SELECT (SELECT verified_by FROM eng), 'spec_approve', 'vehicle_catalog', col.id::text,
         jsonb_build_object('column', 'coolant_capacity_l', 'value', '1.9'),
         jsonb_build_object('column', 'coolant_capacity_l', 'value', '6.5', 'spec_row_id', (SELECT id FROM eng),
                            'why', 'Repair: 1.9 L is the intercooler; it moved to intercooler_coolant_capacity_l')
  FROM col
  RETURNING 1
)
SELECT (SELECT count(*) FROM col) cars_back_to_6_5, (SELECT count(*) FROM csv_engine) named_copies_fixed,
       (SELECT count(*) FROM csv_ic) intercooler_figures, (SELECT count(*) FROM hist) history_rows;
