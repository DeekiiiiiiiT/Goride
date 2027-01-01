-- A reading taken off a car leaves the car as if that book had never written it.
--
-- The bug: three functions (the two wrong-car removers and the decide undo) each put back only the figure noted in the
-- removed approval's own "before". They never asked which book that earlier figure came from, or whether that book's
-- figure had since been taken off too. So when several books wrote one lamp, tyre or spec one after another:
--   * the earlier figure came back still marked with the removed book, and the earlier book's own removal then no longer
--     recognised it (bulbs and tyres stayed on the car);
--   * taking the books off oldest first brought a figure back that had already been taken off;
--   * a figure two books agree on was taken off although the other book still gives it;
--   * the front / rear tyre size copied from a tyre stayed when the tyre went.
--
-- The fix is one function, private.mm_car_reading_take_off, used by all three: it finds whose reading is on the car now,
-- and walks back through the approval history to the newest book that still gives this car that reading. With none left
-- the car gets back what it held before any book, marked "needs checking", or nothing.

-- ---------------------------------------------------------------------------
-- 1. Reading one approval line of the history
-- ---------------------------------------------------------------------------
-- Which place on the car a line wrote: a column, a spec, an option, one lamp, one tyre size.
CREATE FUNCTION private.mm_line_slot(p_table text, p_before jsonb, p_after jsonb)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $fn$
  SELECT CASE p_table
    WHEN 'vehicle_catalog' THEN COALESCE(p_after ->> 'column', p_before ->> 'column')
    WHEN 'catalog_spec_value' THEN COALESCE(p_after ->> 'spec_key', p_before ->> 'spec_key')
    WHEN 'catalog_spec_value_option' THEN concat(COALESCE(p_after ->> 'spec_key', p_before ->> 'spec_key'), '|',
      COALESCE(p_after ->> 'condition', p_before ->> 'condition'), '|', p_after ->> 'label')
    WHEN 'vehicle_tyre' THEN concat(p_after ->> 'position', '|', p_after ->> 'size', '|', p_after ->> 'condition', '|', p_after ->> 'label')
    WHEN 'vehicle_bulb' THEN concat(p_after ->> 'position', '|', p_after ->> 'label')
  END;
$fn$;

-- One spelling of a figure, so 3.70 and 3.7 compare equal.
CREATE FUNCTION private.mm_plain_figure(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $fn$
  SELECT CASE
    WHEN btrim(p_text) ~ '^[0-9]+(\.[0-9]+)?$' THEN trim_scale(btrim(p_text)::numeric)::text
    ELSE NULLIF(btrim(p_text), '')
  END;
$fn$;

-- The reading a line wrote, spelled exactly as the next approval notes it in its "before". p_value is the book value's
-- own figure: the oldest bulb lines did not note the watts.
CREATE FUNCTION private.mm_line_text(p_table text, p_after jsonb, p_value jsonb)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $fn$
  SELECT CASE p_table
    WHEN 'vehicle_tyre' THEN
      NULLIF(concat_ws(' ', p_after ->> 'size', NULLIF(btrim(COALESCE(p_after ->> 'pressure_kpa', '')), '') || ' kPa'), '')
    WHEN 'vehicle_bulb' THEN
      NULLIF(concat_ws(' ', NULLIF(p_after ->> 'bulb_ref', ''),
        NULLIF(btrim(regexp_replace(COALESCE(p_after ->> 'wattage_w', p_value ->> 'wattage_w', p_value ->> 'watts', ''), '[[:space:]]*W$', '', 'i')), '') || ' W'), '')
    ELSE private.mm_plain_figure(p_after ->> 'value')
  END;
$fn$;

REVOKE ALL ON FUNCTION private.mm_line_slot(text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_plain_figure(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.mm_line_text(text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Putting a book's approved reading back on a car, whole: figure, book and page
-- ---------------------------------------------------------------------------
-- The same words and fields public.maintenance_manual_spec_approve writes. It writes no approval line: the reading was
-- approved before, and that line is still its history.
CREATE FUNCTION private.mm_car_reading_write(p_line_id bigint)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  l record;
  r public.maintenance_manual_spec_row%ROWTYPE;
  m public.maintenance_manual%ROWTYPE;
  v_car uuid;
  v_key text;
  v_cond text;
  v_label text;
  v_url text;
  v_note text;
  v_printed text;
  v_also text;
  v_text text;
BEGIN
  SELECT a.table_name, a.row_id, a.before, a.after INTO STRICT l
  FROM public.dominion_audit_log a WHERE a.id = p_line_id AND a.action = 'spec_approve';
  SELECT * INTO STRICT r FROM public.maintenance_manual_spec_row s WHERE s.id = (l.after ->> 'spec_row_id')::uuid;
  SELECT * INTO STRICT m FROM public.maintenance_manual mm WHERE mm.id = r.manual_id;
  v_car := l.row_id::uuid;
  v_cond := NULLIF(l.after ->> 'condition', '');
  v_label := NULLIF(l.after ->> 'label', '');
  v_url := 'r2:private/' || m.file_key;

  v_note := format('Read from %s (%s), printed page %s.', m.title, COALESCE(m.market, 'market unknown'),
                   r.evidence_page - COALESCE(m.page_offset, 0));
  IF r.kind = 'bulb' THEN
    v_note := v_note || format(' Printed as "%s".', COALESCE(NULLIF(btrim(COALESCE(r.value ->> 'printed_name', '')), ''), r.key));
  ELSE
    v_printed := private.mm_spec_condition_for(r.kind, r.key, r.applies_to);
    IF v_printed IS NOT NULL AND left(v_printed, 1) <> '?' THEN
      v_note := v_note || format(' Printed as "%s".', btrim(COALESCE(r.applies_to, '')));
    END IF;
  END IF;

  IF l.table_name = 'vehicle_tyre' THEN
    UPDATE public.vehicle_tyre t
    SET load_speed_index = NULLIF(btrim(COALESCE(r.value ->> 'load_speed_index', '')), ''),
        wheel_size = NULLIF(btrim(COALESCE(r.value ->> 'wheel_size', '')), ''),
        pressure_kpa = NULLIF(btrim(COALESCE(r.value ->> 'pressure_kpa', '')), '')::integer,
        is_optional = COALESCE((r.value ->> 'is_optional')::boolean, false),
        source_note = v_note, evidence_url = v_url, manual_id = m.id, evidence_page = r.evidence_page, updated_at = now()
    WHERE t.vehicle_catalog_id = v_car AND t.position = l.after ->> 'position' AND t.size = l.after ->> 'size'
      AND t.condition_code IS NOT DISTINCT FROM v_cond AND t.label IS NOT DISTINCT FROM v_label;
    RETURN private.mm_line_text(l.table_name, l.after, r.value);
  END IF;

  IF l.table_name = 'vehicle_bulb' THEN
    UPDATE public.vehicle_bulb b
    SET bulb_ref = CASE WHEN r.value ->> 'bulb_ref' ~* '^[[:space:]]*unknown[[:space:]]*$' THEN ''
                        ELSE btrim(COALESCE(r.value ->> 'bulb_ref', '')) END,
        wattage_w = NULLIF(btrim(regexp_replace(COALESCE(r.value ->> 'wattage_w', r.value ->> 'watts', ''), '[[:space:]]*W$', '', 'i')), ''),
        is_led = COALESCE((r.value ->> 'is_led')::boolean, false),
        grade_note = NULLIF(btrim(COALESCE(r.value ->> 'grade_note', '')), ''),
        source_note = v_note, evidence_url = v_url, manual_id = m.id, evidence_page = r.evidence_page, updated_at = now()
    WHERE b.vehicle_catalog_id = v_car AND b.position = l.after ->> 'position' AND b.label IS NOT DISTINCT FROM v_label;
    RETURN private.mm_line_text(l.table_name, l.after, r.value);
  END IF;

  -- A figure: the car's own column with its stamp, a named spec, or an option.
  v_text := btrim(r.value ->> 'value');
  IF l.table_name <> 'vehicle_catalog' THEN
    v_note := v_note || COALESCE(' ' || NULLIF(btrim(COALESCE(r.value ->> 'note', '')), ''), '');
  END IF;
  IF jsonb_typeof(r.value -> 'also') = 'array' THEN
    SELECT string_agg(btrim(e), ', ' ORDER BY ord) INTO v_also
    FROM jsonb_array_elements_text(r.value -> 'also') WITH ORDINALITY AS t(e, ord)
    WHERE btrim(e) <> '' AND lower(btrim(e)) <> lower(v_text);
    v_note := v_note || COALESCE(' Also allowed: ' || v_also, '');
  END IF;

  IF l.table_name = 'catalog_spec_value_option' THEN
    UPDATE public.catalog_spec_value_option s
    SET value = v_text, evidence_url = v_url, verified_by = r.verified_by, verified_at = COALESCE(r.verified_at, now()),
        trust = 'confirmed', trust_route = 'maker_document', source_note = v_note
    WHERE s.vehicle_catalog_id = v_car AND s.spec_key = COALESCE(l.after ->> 'spec_key', l.before ->> 'spec_key')
      AND s.condition_code = v_cond AND s.label IS NOT DISTINCT FROM v_label;
    RETURN v_text;
  END IF;

  v_key := private.mm_line_slot(l.table_name, l.before, l.after);
  INSERT INTO public.catalog_spec_value AS s (
    spec_key, scope, vehicle_catalog_id, value, evidence_url, verified_by, verified_at, trust, trust_route, source_note
  ) VALUES (
    v_key, 'variant', v_car, v_text, v_url, r.verified_by, COALESCE(r.verified_at, now()), 'confirmed', 'maker_document', v_note
  )
  ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant' DO UPDATE
  SET value = EXCLUDED.value, evidence_url = EXCLUDED.evidence_url, verified_by = EXCLUDED.verified_by,
      verified_at = EXCLUDED.verified_at, trust = EXCLUDED.trust, trust_route = EXCLUDED.trust_route,
      source_note = EXCLUDED.source_note
  WHERE (s.value, s.evidence_url, s.source_note, s.trust) IS DISTINCT FROM (EXCLUDED.value, EXCLUDED.evidence_url, EXCLUDED.source_note, EXCLUDED.trust);
  -- Last, so nothing the stamp's own triggers do to the car's column outlives it.
  IF l.table_name = 'vehicle_catalog' THEN
    EXECUTE format('UPDATE public.vehicle_catalog SET %1$I = $1::numeric WHERE id = $2 AND %1$I IS DISTINCT FROM $1::numeric', v_key)
      USING v_text, v_car;
  END IF;
  RETURN v_text;
END;
$fn$;

COMMENT ON FUNCTION private.mm_car_reading_write(bigint) IS
  'Puts the reading of one past approval back on its car, whole: the figure, its book and its page. For private.mm_car_reading_take_off.';
REVOKE ALL ON FUNCTION private.mm_car_reading_write(bigint) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Taking one reading off one car
-- ---------------------------------------------------------------------------
-- The caller first takes the car off the value (version_ids, or back to a draft), so the value no longer counts.
-- taken = false: nothing came off. someone_else says whether the car holds another reading there, which is left alone.
CREATE FUNCTION private.mm_car_reading_take_off(p_line_id bigint)
RETURNS TABLE (taken boolean, restored text, someone_else boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  l record;
  w record;
  o record;
  v_spec uuid;
  v_car uuid;
  v_slot text;
  v_pos text;
  v_size text;
  v_cond text;
  v_label text;
  v_cur record;
  v_now text;
  v_before text;
  v_same boolean;
  v_parts text[];
  v_url text;
  v_restored text;
  v_raw text;
  v_raw_stamp text;
  v_back boolean := false;
  v_undone CONSTANT text := 'Put back when a manual''s value was undone';
BEGIN
  SELECT a.id, a.table_name, a.row_id, a.before, a.after INTO l
  FROM public.dominion_audit_log a WHERE a.id = p_line_id AND a.action = 'spec_approve';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'approval line % not found', p_line_id;
  END IF;
  v_spec := (l.after ->> 'spec_row_id')::uuid;
  v_car := l.row_id::uuid;
  v_slot := private.mm_line_slot(l.table_name, l.before, l.after);
  v_pos := l.after ->> 'position';
  v_size := l.after ->> 'size';
  v_cond := NULLIF(l.after ->> 'condition', '');
  v_label := NULLIF(l.after ->> 'label', '');

  -- --- what the car holds there now ----------------------------------------------------------------------------
  IF l.table_name = 'vehicle_tyre' THEN
    SELECT NULL::text AS text, t.manual_id, t.evidence_url, NULL::text AS trust, NULL::text AS trust_route INTO v_cur
    FROM public.vehicle_tyre t
    WHERE t.vehicle_catalog_id = v_car AND t.position = v_pos AND t.size = v_size
      AND t.condition_code IS NOT DISTINCT FROM v_cond AND t.label IS NOT DISTINCT FROM v_label
    FOR UPDATE;
  ELSIF l.table_name = 'vehicle_bulb' THEN
    SELECT b.bulb_ref AS text, b.manual_id, b.evidence_url, NULL::text AS trust, NULL::text AS trust_route INTO v_cur
    FROM public.vehicle_bulb b
    WHERE b.vehicle_catalog_id = v_car AND b.position = v_pos AND b.label IS NOT DISTINCT FROM v_label
    FOR UPDATE;
  ELSIF l.table_name = 'catalog_spec_value_option' THEN
    SELECT private.mm_plain_figure(s.value) AS text, NULL::uuid AS manual_id, s.evidence_url, s.trust, s.trust_route INTO v_cur
    FROM public.catalog_spec_value_option s
    WHERE s.vehicle_catalog_id = v_car AND s.spec_key = COALESCE(l.after ->> 'spec_key', l.before ->> 'spec_key')
      AND s.condition_code = v_cond AND s.label IS NOT DISTINCT FROM v_label
    FOR UPDATE;
  ELSIF l.table_name = 'catalog_spec_value' THEN
    SELECT private.mm_plain_figure(s.value) AS text, NULL::uuid AS manual_id, s.evidence_url, s.trust, s.trust_route INTO v_cur
    FROM public.catalog_spec_value s
    WHERE s.scope = 'variant' AND s.vehicle_catalog_id = v_car AND s.spec_key = v_slot
    FOR UPDATE;
  ELSIF l.table_name = 'vehicle_catalog' THEN
    EXECUTE format('SELECT %I::text FROM public.vehicle_catalog WHERE id = $1 FOR UPDATE', v_slot) INTO v_now USING v_car;
    IF v_now IS NULL THEN
      RETURN QUERY SELECT false, NULL::text, false;
      RETURN;
    END IF;
    SELECT private.mm_plain_figure(v_now) AS text, NULL::uuid AS manual_id, s.evidence_url, s.trust, s.trust_route INTO v_cur
    FROM (SELECT 1) AS one
    LEFT JOIN public.catalog_spec_value s ON s.scope = 'variant' AND s.vehicle_catalog_id = v_car AND s.spec_key = v_slot;
  ELSE
    RAISE EXCEPTION 'approval line % wrote an unknown table %', p_line_id, l.table_name;
  END IF;
  IF NOT FOUND THEN
    RETURN QUERY SELECT false, NULL::text, false;
    RETURN;
  END IF;

  -- --- whose reading is it: this value's, or a value that still gives it to this car ------------------------------
  SELECT x.* INTO o
  FROM (
    SELECT a.id, a.before, s.id AS spec_id, m.file_key,
           COALESCE('r2:private/' || m.file_key = v_cur.evidence_url, false) AS same_file,
           private.mm_line_text(a.table_name, a.after, s.value) AS text,
           (a.after ->> 'pdf_page') AS page
    FROM public.dominion_audit_log a
    JOIN public.maintenance_manual_spec_row s ON s.id = (a.after ->> 'spec_row_id')::uuid
    JOIN public.maintenance_manual m ON m.id = s.manual_id
    WHERE a.action = 'spec_approve' AND a.table_name = l.table_name AND a.row_id = l.row_id
      AND private.mm_line_slot(a.table_name, a.before, a.after) = v_slot
      AND (s.id = v_spec OR (s.status = 'active' AND v_car = ANY (s.version_ids)))
      AND CASE l.table_name
        WHEN 'vehicle_tyre' THEN s.manual_id = v_cur.manual_id
        WHEN 'vehicle_bulb' THEN s.manual_id = v_cur.manual_id AND COALESCE(a.after ->> 'bulb_ref', '') = v_cur.text
        ELSE private.mm_line_text(a.table_name, a.after, s.value) = v_cur.text
      END
  ) x
  ORDER BY x.same_file DESC, x.id DESC
  LIMIT 1;
  IF o.id IS NULL OR o.spec_id <> v_spec
     -- The same figure, confirmed since from somewhere else: that source keeps it.
     OR (v_cur.trust = 'confirmed' AND v_cur.trust_route IS DISTINCT FROM 'maker_document' AND NOT o.same_file) THEN
    RETURN QUERY SELECT false, NULL::text, true;
    RETURN;
  END IF;
  v_url := 'r2:private/' || o.file_key;

  -- --- back through the history: what was there before this reading, and does it still count -----------------------
  w := o;
  LOOP
    v_raw := NULLIF(btrim(w.before ->> 'value'), '');
    v_raw_stamp := NULLIF(btrim(w.before ->> 'spec_value'), '');
    v_before := CASE WHEN l.table_name IN ('vehicle_tyre', 'vehicle_bulb') THEN v_raw ELSE private.mm_plain_figure(v_raw) END;
    -- A tyre's "before" is whichever tyre the car had in that position, so it may speak of another size or label.
    v_same := l.table_name <> 'vehicle_tyre' OR v_before IS NULL OR (
      regexp_replace(v_before, '\s+\d+\s+kPa$', '') = v_size
      AND NOT EXISTS (
        SELECT 1 FROM public.vehicle_tyre t
        WHERE t.vehicle_catalog_id = v_car AND t.position = v_pos AND t.size = v_size
          AND t.condition_code IS NOT DISTINCT FROM v_cond AND t.label IS DISTINCT FROM v_label
          AND concat_ws(' ', t.size, t.pressure_kpa || ' kPa') = v_before)
      -- That other label's tyre may have changed or come off since: its approval still tells.
      AND NOT EXISTS (
        SELECT 1 FROM public.dominion_audit_log a
        WHERE a.action = 'spec_approve' AND a.table_name = l.table_name AND a.row_id = l.row_id AND a.id < w.id
          AND a.after ->> 'position' = v_pos AND a.after ->> 'size' = v_size
          AND NULLIF(a.after ->> 'condition', '') IS NOT DISTINCT FROM v_cond
          AND NULLIF(a.after ->> 'label', '') IS DISTINCT FROM v_label
          AND private.mm_line_text(a.table_name, a.after, NULL) = v_before));

    SELECT x.id, x.before, x.live INTO w
    FROM (
      SELECT a.id, a.before, private.mm_line_text(a.table_name, a.after, s.value) AS text,
             COALESCE(s.id <> v_spec AND s.status = 'active' AND v_car = ANY (s.version_ids), false) AS live
      FROM public.dominion_audit_log a
      LEFT JOIN public.maintenance_manual_spec_row s ON s.id = (a.after ->> 'spec_row_id')::uuid
      WHERE a.action = 'spec_approve' AND a.table_name = l.table_name AND a.row_id = l.row_id AND a.id < w.id
        AND private.mm_line_slot(a.table_name, a.before, a.after) = v_slot
    ) x
    WHERE NOT v_same OR x.text IS NOT DISTINCT FROM v_before OR (x.live AND v_before IS NULL)
    ORDER BY x.live DESC, x.id DESC
    LIMIT 1;
    EXIT WHEN NOT FOUND;
    IF w.live THEN
      v_restored := private.mm_car_reading_write(w.id);
      v_back := true;
      EXIT;
    END IF;
  END LOOP;

  -- --- no book gives it any more: what the car held before the books, or nothing ------------------------------------
  IF NOT v_back THEN
    v_restored := CASE WHEN v_same THEN v_raw END;
    IF l.table_name = 'vehicle_tyre' THEN
      IF v_restored IS NULL THEN
        DELETE FROM public.vehicle_tyre t
        WHERE t.vehicle_catalog_id = v_car AND t.position = v_pos AND t.size = v_size
          AND t.condition_code IS NOT DISTINCT FROM v_cond AND t.label IS NOT DISTINCT FROM v_label;
      ELSE
        UPDATE public.vehicle_tyre t
        SET pressure_kpa = (regexp_match(v_restored, '\s+(\d+)\s+kPa$'))[1]::integer, load_speed_index = NULL, wheel_size = NULL,
            source_note = v_undone, evidence_url = NULL, manual_id = NULL, evidence_page = NULL
        WHERE t.vehicle_catalog_id = v_car AND t.position = v_pos AND t.size = v_size
          AND t.condition_code IS NOT DISTINCT FROM v_cond AND t.label IS NOT DISTINCT FROM v_label;
      END IF;

    ELSIF l.table_name = 'vehicle_bulb' THEN
      IF v_restored IS NULL THEN
        DELETE FROM public.vehicle_bulb b
        WHERE b.vehicle_catalog_id = v_car AND b.position = v_pos AND b.label IS NOT DISTINCT FROM v_label;
      ELSE
        v_parts := regexp_match(v_restored, '^(?:(.*)\s+)?(\S+)\s+W$');
        UPDATE public.vehicle_bulb b
        SET bulb_ref = CASE WHEN v_parts IS NULL THEN v_restored ELSE btrim(COALESCE(v_parts[1], '')) END,
            wattage_w = v_parts[2], is_led = (v_restored ~* '^LED\M'), grade_note = NULL,
            source_note = v_undone, evidence_url = NULL, manual_id = NULL, evidence_page = NULL
        WHERE b.vehicle_catalog_id = v_car AND b.position = v_pos AND b.label IS NOT DISTINCT FROM v_label;
      END IF;

    ELSIF l.table_name = 'catalog_spec_value_option' THEN
      IF v_restored IS NULL THEN
        DELETE FROM public.catalog_spec_value_option s
        WHERE s.vehicle_catalog_id = v_car AND s.spec_key = COALESCE(l.after ->> 'spec_key', l.before ->> 'spec_key')
          AND s.condition_code = v_cond AND s.label IS NOT DISTINCT FROM v_label;
      ELSE
        UPDATE public.catalog_spec_value_option s
        SET value = v_restored, evidence_url = NULL, verified_by = NULL, trust = 'needs_checking', trust_route = NULL, source_note = v_undone
        WHERE s.vehicle_catalog_id = v_car AND s.spec_key = COALESCE(l.after ->> 'spec_key', l.before ->> 'spec_key')
          AND s.condition_code = v_cond AND s.label IS NOT DISTINCT FROM v_label;
      END IF;

    ELSE
      -- A named spec, or the stamp beside the car's own column. The stamp is only touched while it holds this reading.
      IF l.table_name = 'catalog_spec_value' THEN
        v_raw_stamp := v_raw;
      END IF;
      IF v_raw_stamp IS NULL THEN
        DELETE FROM public.catalog_spec_value s
        WHERE s.scope = 'variant' AND s.vehicle_catalog_id = v_car AND s.spec_key = v_slot
          AND private.mm_plain_figure(s.value) = v_cur.text;
      ELSE
        UPDATE public.catalog_spec_value s
        SET value = v_raw_stamp, evidence_url = NULL, verified_by = NULL, trust = 'needs_checking', trust_route = NULL,
            trust_set_by = 'import', source_note = v_undone
        WHERE s.scope = 'variant' AND s.vehicle_catalog_id = v_car AND s.spec_key = v_slot
          AND private.mm_plain_figure(s.value) = v_cur.text;
      END IF;
      -- Last: the stamp's own triggers also write the car's column.
      IF l.table_name = 'vehicle_catalog' THEN
        EXECUTE format('UPDATE public.vehicle_catalog SET %I = $1::numeric WHERE id = $2', v_slot) USING v_restored, v_car;
      END IF;
    END IF;
  END IF;

  -- --- the car's front / rear tyre size is copied from its plain tyre: the copy follows it ---------------------------
  IF l.table_name = 'vehicle_tyre' AND v_pos IN ('front', 'rear') AND v_cond IS NULL AND v_label IS NULL THEN
    IF NOT v_back AND v_restored IS NOT NULL THEN
      UPDATE public.catalog_spec_value s
      SET evidence_url = NULL, trust = 'needs_checking', trust_route = NULL, trust_set_by = 'import', source_note = v_undone
      WHERE s.scope = 'variant' AND s.vehicle_catalog_id = v_car AND s.spec_key = v_pos || '_tire_size'
        AND s.source_note LIKE 'From the tyre table.%' AND s.evidence_url = v_url AND s.value = v_size;
    ELSE
      DELETE FROM public.catalog_spec_value s
      WHERE s.scope = 'variant' AND s.vehicle_catalog_id = v_car AND s.spec_key = v_pos || '_tire_size'
        AND s.source_note LIKE 'From the tyre table.%' AND s.evidence_url = v_url;
    END IF;
    PERFORM public.mm_manual_bulb_tyre_to_specs(v_car);
  END IF;

  RETURN QUERY SELECT true, v_restored, false;
END;
$fn$;

COMMENT ON FUNCTION private.mm_car_reading_take_off(bigint) IS
  'Takes the reading of one approval off its car: the newest book that still gives the car that reading gets its place back, whole; with none left the car gets what it held before any book (needs checking), or nothing. Used by the wrong-car removers and the decide undo.';
REVOKE ALL ON FUNCTION private.mm_car_reading_take_off(bigint) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. The three functions that take readings off use it
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.mm_wrong_car_remove_book(p_spec_id uuid, p_car_id uuid, p_reason text, p_actor uuid DEFAULT NULL::uuid)
 RETURNS TABLE(removed boolean, restored_table text, restored_value text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r public.maintenance_manual_spec_row%ROWTYPE;
  h record;
  v_left uuid[];
  v_restored text;
BEGIN
  SELECT * INTO r FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'spec row % not found', p_spec_id;
  END IF;
  IF r.status <> 'active' OR NOT (p_car_id = ANY (r.version_ids)) THEN
    RETURN QUERY SELECT false, NULL::text, NULL::text;
    RETURN;
  END IF;

  -- No test here: the caller says why the car is off this value (its book does not cover it, or its words exclude it).

  SELECT a.id, a.table_name, a.after INTO h
  FROM public.dominion_audit_log a
  WHERE a.action = 'spec_approve'
    AND a.after ->> 'spec_row_id' = p_spec_id::text
    AND a.after ->> 'vehicle_catalog_id' = p_car_id::text
  ORDER BY a.id DESC
  LIMIT 1;
  IF h.id IS NULL THEN
    RAISE EXCEPTION 'no approval line for value % and car %, so the car''s old value is not known', p_spec_id, p_car_id
      USING HINT = 'The wrong-car pass never guesses: every car gets back its own history line''s before.';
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

  -- The value no longer counts for this car, so its reading comes off and whatever still counts goes back.
  SELECT t.restored INTO v_restored FROM private.mm_car_reading_take_off(h.id) t;

  -- The history line: what came off this car, and what went back.
  INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  VALUES (p_actor, 'manual_wrong_car_removed', 'maintenance_manual_spec_row', p_spec_id::text,
          jsonb_build_object('car_id', p_car_id, 'table', h.table_name,
                             'value', h.after ->> 'value', 'restored', v_restored,
                             'printed', r.applies_to),
          jsonb_build_object('manual_id', r.manual_id, 'kind', r.kind, 'key', r.key,
                             'car_id', p_car_id, 'cars_left', to_jsonb(v_left),
                             'reason', p_reason));

  -- The word's own book is decided again (so another figure can reach a car the words allow), and every other book of
  -- the same market that holds this car and key.
  INSERT INTO public.mm_decide_book_todo (manual_id, wanted_at, reason)
  VALUES (r.manual_id, clock_timestamp(), 'a wrong car was taken off a value; decide the book again')
  ON CONFLICT (manual_id) DO UPDATE
  SET wanted_at = EXCLUDED.wanted_at, reason = EXCLUDED.reason;
  PERFORM public.mm_decide_books_todo_add(
    r.manual_id, r.kind, r.key, r.applies_to, ARRAY[p_car_id],
    'a value was taken off a car it does not belong to');

  RETURN QUERY SELECT true, h.table_name, v_restored;
END;
$function$;

-- The same removal, for a value whose own printed words exclude the car.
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
BEGIN
  SELECT * INTO r FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'spec row % not found', p_spec_id;
  END IF;
  -- Read the link again with today's rule. Still the car's figure? Then nothing is taken off.
  IF private.mm_spec_condition_of(r.kind, r.key, r.applies_to, p_car_id, r.value) IS DISTINCT FROM '~' THEN
    RETURN QUERY SELECT false, NULL::text, NULL::text;
    RETURN;
  END IF;
  RETURN QUERY
  SELECT * FROM private.mm_wrong_car_remove_book(p_spec_id, p_car_id, 'the value''s own printed words exclude this car', p_actor);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.mm_decide_undo(p_run_id uuid, p_actor uuid DEFAULT NULL::uuid)
 RETURNS TABLE(rows_returned integer, values_restored integer, values_kept integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r record;
  v_rows integer := 0;
  v_vals integer := 0;
  v_kept integer := 0;
  v_ids uuid[];
BEGIN
  PERFORM 1 FROM public.mm_decide_run d
  WHERE d.id = p_run_id AND d.mode = 'apply' AND d.undone_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'that run was not found or has already been undone';
  END IF;

  SELECT COALESCE(array_agg(s.id ORDER BY s.id), ARRAY[]::uuid[]) INTO v_ids
  FROM public.maintenance_manual_spec_row s
  WHERE s.approval_run_id = p_run_id
    AND s.approved_by_rule
    AND s.status = 'active';
  v_rows := cardinality(v_ids);

  -- Every value of the run goes back to a draft first, so none of them still counts when a reading looks for the book
  -- that gives it.
  UPDATE public.maintenance_manual_spec_row s
  SET status = 'draft',
      confidence = 'likely',
      verified_by = NULL,
      verified_at = NULL,
      approved_by_rule = false,
      approval_reason = NULL,
      approval_run_id = NULL,
      -- Step 5c item 3: the cars the newer edition decided for are back on the value, so it waits for all its cars
      -- again and the decide works the facts out afresh.
      version_ids = (
        SELECT COALESCE(array_agg(DISTINCT c ORDER BY c), ARRAY[]::uuid[])
        FROM unnest(COALESCE(s.version_ids, ARRAY[]::uuid[]) || COALESCE(s.newer_edition_car_ids, ARRAY[]::uuid[])) AS c
      ),
      -- Step 5c item 2: the value is a draft again, so no set-aside mark is carried over; the decide sets it if it
      -- is still true.
      set_aside_kind = NULL,
      newer_edition_car_ids = NULL,
      updated_at = now()
  WHERE s.id = ANY (v_ids);

  -- Their readings come off the cars. Counted by place: a lamp two books of the run wrote is one value put back.
  WITH lines AS MATERIALIZED (
    SELECT DISTINCT ON (s.id, p.place) a.id, p.place
    FROM public.maintenance_manual_spec_row s
    JOIN public.dominion_audit_log a ON a.after ->> 'spec_row_id' = s.id::text AND a.action = 'spec_approve'
    CROSS JOIN LATERAL (SELECT concat_ws('|', a.table_name, a.row_id, private.mm_line_slot(a.table_name, a.before, a.after)) AS place) p
    WHERE s.id = ANY (v_ids)
      AND a.after ->> 'manual_id' = s.manual_id::text
    ORDER BY s.id, p.place, a.id DESC
  ), places AS (
    SELECT bool_or(t.taken) AS taken, bool_or(t.someone_else) AS someone_else
    FROM lines l
    CROSS JOIN LATERAL private.mm_car_reading_take_off(l.id) t
    GROUP BY l.place
  )
  SELECT count(*) FILTER (WHERE p.taken), count(*) FILTER (WHERE NOT p.taken AND p.someone_else)
    INTO v_vals, v_kept
  FROM places p;

  FOR r IN
    SELECT s.id, s.manual_id, s.kind, s.key, s.applies_to, s.version_ids
    FROM public.maintenance_manual_spec_row s
    WHERE s.id = ANY (v_ids)
    ORDER BY s.id
  LOOP
    -- Step 5c item 4: the other books of the same market holding a value for these cars are decided again.
    PERFORM public.mm_decide_books_todo_add(
      r.manual_id, r.kind, r.key, r.applies_to, r.version_ids,
      'an approval was undone in another book of the same market');
    -- Step 5c item 1: the book has a waiting value again.
    PERFORM private.mm_book_status_refresh(r.manual_id);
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

-- ---------------------------------------------------------------------------
-- 5. The readings the old removal left under the wrong book
-- ---------------------------------------------------------------------------
-- A lamp or tyre that is right, but marked with a book whose value was taken off this car while another book still gives
-- exactly that reading: it gets that book and page.
DO $do$
DECLARE
  v_line bigint;
  v_n integer := 0;
BEGIN
  FOR v_line IN
    WITH shown AS (
      SELECT 'vehicle_bulb' AS tbl, b.vehicle_catalog_id AS car, b.manual_id, concat(b.position, '|', b.label) AS slot,
             NULLIF(concat_ws(' ', NULLIF(b.bulb_ref, ''), b.wattage_w || ' W'), '') AS text
      FROM public.vehicle_bulb b WHERE b.manual_id IS NOT NULL
      UNION ALL
      SELECT 'vehicle_tyre', t.vehicle_catalog_id, t.manual_id, concat(t.position, '|', t.size, '|', t.condition_code, '|', t.label),
             concat_ws(' ', t.size, t.pressure_kpa || ' kPa')
      FROM public.vehicle_tyre t WHERE t.manual_id IS NOT NULL
    )
    SELECT (
      SELECT a.id
      FROM public.dominion_audit_log a
      JOIN public.maintenance_manual_spec_row s ON s.id = (a.after ->> 'spec_row_id')::uuid
      WHERE a.action = 'spec_approve' AND a.table_name = w.tbl AND a.row_id = w.car::text
        AND private.mm_line_slot(a.table_name, a.before, a.after) = w.slot
        AND s.status = 'active' AND w.car = ANY (s.version_ids)
        AND private.mm_line_text(a.table_name, a.after, s.value) = w.text
      ORDER BY a.id DESC LIMIT 1)
    FROM shown w
    WHERE NOT EXISTS (
      SELECT 1 FROM public.maintenance_manual_spec_row s
      WHERE s.manual_id = w.manual_id AND s.status = 'active' AND w.car = ANY (s.version_ids)
        AND s.kind = CASE w.tbl WHEN 'vehicle_bulb' THEN 'bulb' ELSE 'tyre' END)
  LOOP
    IF v_line IS NOT NULL THEN
      PERFORM private.mm_car_reading_write(v_line);
      v_n := v_n + 1;
    END IF;
  END LOOP;
  RAISE NOTICE 'readings given back to the book that still gives them: %', v_n;
END;
$do$;
