-- Step 8 re-check S8-03 (5 Dec), after S8-01 / S8-02 and the owner's Re-check.
--  1. The two petrol-only GE books (41abcf57 / 3ddc0592) had 10 values approved on 4 Dec while the Fit Hybrid (IMA) car
--     02605c92 was still in their scope. Re-check only re-places waiting values, so those 10 stayed on the hybrid car.
--     Each is taken off that car by Step 7's own helper, which puts back what the car had before, writes the history
--     line and keeps the petrol car 73b4244b as it is.
--  2. The 2022+ books (28380c34 / cbf96282, 1,496 cc petrol) never had their engine answered (engine_codes NULL), so
--     every value waited on "which engine". Their one car is L15Z since S8-02, so the engine is answered as L15Z.
-- S8-03: Step 7's helper takes a car off only when the value's own printed words exclude it. Here the car is off the
-- whole book, so this copy skips that one test and keeps everything else (the car gets its own approval line's
-- "before" back, the history line, the decide-again queue).
CREATE OR REPLACE FUNCTION private.mm_wrong_car_remove_book(p_spec_id uuid, p_car_id uuid, p_reason text, p_actor uuid DEFAULT NULL::uuid)
 RETURNS TABLE(removed boolean, restored_table text, restored_value text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r public.maintenance_manual_spec_row%ROWTYPE;
  h record;
  v_car_cond text;
  v_now text;
  v_n integer;
  v_before text;
  v_left uuid[];
  v_put_back boolean := false;
  v_restored text;
  v_parts text[];
  v_size text;
  v_pressure integer;
  v_ref text;
  v_watts text;
  v_pos text;
  v_cond text;
BEGIN
  SELECT * INTO r FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'spec row % not found', p_spec_id;
  END IF;
  IF r.status <> 'active' OR NOT (p_car_id = ANY (r.version_ids)) THEN
    RETURN QUERY SELECT false, NULL::text, NULL::text;
    RETURN;
  END IF;

  -- S8-03: no printed-words test here. The car is off the BOOK (its powertrain / families), not off one phrase:
  -- p_reason says why. Everything below is mm_wrong_car_remove unchanged.

  SELECT a.table_name, a.before, a.after INTO h
  FROM public.dominion_audit_log a
  WHERE a.action = 'spec_approve'
    AND a.after ->> 'spec_row_id' = p_spec_id::text
    AND a.after ->> 'vehicle_catalog_id' = p_car_id::text
  ORDER BY a.id DESC
  LIMIT 1;
  IF h.table_name IS NULL THEN
    RAISE EXCEPTION 'no approval line for value % and car %, so the car''s old value is not known', p_spec_id, p_car_id
      USING HINT = 'The wrong-car pass never guesses: every car gets back its own history line''s before.';
  END IF;

  v_before := h.before ->> 'value';
  v_pos := h.after ->> 'position';
  v_cond := NULLIF(h.after ->> 'condition', '');

  -- --- a catalogue column (oil / coolant / fuel tank), with the stamp the same write made -------------------
  IF h.table_name = 'vehicle_catalog' THEN
    IF (h.before ->> 'column') IS NOT NULL THEN
      EXECUTE format('SELECT %I::text FROM public.vehicle_catalog WHERE id = $1', h.before ->> 'column')
        INTO v_now USING p_car_id;
    END IF;
    IF (h.before ->> 'column') IS NOT NULL
       AND v_now::numeric IS DISTINCT FROM NULLIF(h.after ->> 'value', '')::numeric THEN
      -- The car holds something else now: its figure is kept (the history line still says what came off).
      v_put_back := false;
    ELSIF (h.before ->> 'column') IS NOT NULL THEN
      IF v_before IS NULL THEN
        EXECUTE format('UPDATE public.vehicle_catalog SET %I = NULL WHERE id = $1', h.before ->> 'column')
          USING p_car_id;
      ELSE
        EXECUTE format('UPDATE public.vehicle_catalog SET %I = $1::numeric WHERE id = $2', h.before ->> 'column')
          USING v_before, p_car_id;
      END IF;
      v_put_back := true;
      v_restored := v_before;
    END IF;
    IF v_put_back AND (h.before ->> 'spec_value') IS NOT NULL THEN
      -- The named spec the same write corrected (an older import), put back to what it held.
      UPDATE public.catalog_spec_value s
      SET value = h.before ->> 'spec_value'
      WHERE s.scope = 'variant'
        AND s.spec_key = h.before ->> 'column'
        AND s.vehicle_catalog_id = p_car_id
        AND s.value = h.after ->> 'value';
    ELSIF v_put_back AND (h.before ->> 'column') IS NOT NULL THEN
      -- The approval created the car's "from the maker's book" stamp: it goes with the figure.
      DELETE FROM public.catalog_spec_value s
      WHERE s.scope = 'variant'
        AND s.spec_key = h.before ->> 'column'
        AND s.vehicle_catalog_id = p_car_id
        AND s.trust_route = 'maker_document'
        AND s.value = h.after ->> 'value';
    END IF;

  -- --- a named spec value ------------------------------------------------------------------------------------
  ELSIF h.table_name = 'catalog_spec_value' THEN
    IF (h.before ->> 'spec_key') IS NOT NULL THEN
      IF v_before IS NULL THEN
        DELETE FROM public.catalog_spec_value s
        WHERE s.scope = 'variant'
          AND s.spec_key = h.before ->> 'spec_key'
          AND s.vehicle_catalog_id = p_car_id
          AND s.value = h.after ->> 'value';
      ELSE
        UPDATE public.catalog_spec_value s
        SET value = v_before
        WHERE s.scope = 'variant'
          AND s.spec_key = h.before ->> 'spec_key'
          AND s.vehicle_catalog_id = p_car_id
          AND s.value = h.after ->> 'value';
      END IF;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n > 0 THEN
        v_put_back := true;
        v_restored := v_before;
      END IF;
    END IF;

  -- --- an option figure (its own condition) ------------------------------------------------------------------
  ELSIF h.table_name = 'catalog_spec_value_option' THEN
    IF (h.before ->> 'spec_key') IS NOT NULL AND (h.before ->> 'condition') IS NOT NULL THEN
      IF v_before IS NULL THEN
        DELETE FROM public.catalog_spec_value_option s
        WHERE s.spec_key = h.before ->> 'spec_key'
          AND s.vehicle_catalog_id = p_car_id
          AND s.condition_code = h.before ->> 'condition'
          AND s.value = h.after ->> 'value';
      ELSE
        UPDATE public.catalog_spec_value_option s
        SET value = v_before
        WHERE s.spec_key = h.before ->> 'spec_key'
          AND s.vehicle_catalog_id = p_car_id
          AND s.condition_code = h.before ->> 'condition'
          AND s.value = h.after ->> 'value';
      END IF;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n > 0 THEN
        v_put_back := true;
        v_restored := v_before;
      END IF;
    END IF;

  -- --- a tyre row --------------------------------------------------------------------------------------------
  ELSIF h.table_name = 'vehicle_tyre' THEN
    IF p_car_id IS NOT NULL AND v_pos IS NOT NULL AND (h.after ->> 'size') IS NOT NULL THEN
      DELETE FROM public.vehicle_tyre t
      WHERE t.vehicle_catalog_id = p_car_id AND t.position = v_pos AND t.size = h.after ->> 'size'
        AND t.condition_code IS NOT DISTINCT FROM v_cond
        AND t.manual_id IS NOT DISTINCT FROM NULLIF(h.after ->> 'manual_id', '')::uuid
        AND t.evidence_page IS NOT DISTINCT FROM NULLIF(h.after ->> 'pdf_page', '')::integer;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n > 0 AND v_before IS NOT NULL THEN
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
            VALUES (p_car_id, v_pos, v_size, v_pressure)
            ON CONFLICT (vehicle_catalog_id, position, size) WHERE condition_code IS NULL DO UPDATE
            SET pressure_kpa = EXCLUDED.pressure_kpa;
          ELSE
            INSERT INTO public.vehicle_tyre (vehicle_catalog_id, position, size, pressure_kpa, condition_code)
            VALUES (p_car_id, v_pos, v_size, v_pressure, v_cond)
            ON CONFLICT (vehicle_catalog_id, position, size, condition_code) WHERE condition_code IS NOT NULL DO UPDATE
            SET pressure_kpa = EXCLUDED.pressure_kpa;
          END IF;
          v_restored := v_before;
        END IF;
        v_put_back := true;
      END IF;
    END IF;

  -- --- a bulb row --------------------------------------------------------------------------------------------
  ELSIF h.table_name = 'vehicle_bulb' THEN
    IF p_car_id IS NOT NULL AND v_pos IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.vehicle_bulb b
      WHERE b.vehicle_catalog_id = p_car_id AND b.position = v_pos
        AND b.manual_id IS NOT DISTINCT FROM NULLIF(h.after ->> 'manual_id', '')::uuid
        AND COALESCE(b.bulb_ref, '') = COALESCE(h.after ->> 'bulb_ref', '')
    ) THEN
      IF v_before IS NULL THEN
        DELETE FROM public.vehicle_bulb b
        WHERE b.vehicle_catalog_id = p_car_id AND b.position = v_pos;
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
        WHERE b.vehicle_catalog_id = p_car_id AND b.position = v_pos;
      END IF;
      v_put_back := true;
      v_restored := v_before;
    END IF;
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
    'a value was taken off a car its book does not cover');

  RETURN QUERY SELECT true, h.table_name, v_restored;
END;
$function$;

COMMENT ON FUNCTION private.mm_wrong_car_remove_book(uuid, uuid, text, uuid) IS
  'S8-03: mm_wrong_car_remove for a car the value''s BOOK no longer covers (its powertrain or families changed). Same restore, history and decide-again; p_reason is written in the history line.';
REVOKE ALL ON FUNCTION private.mm_wrong_car_remove_book(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_wrong_car_remove_book(uuid, uuid, text, uuid) TO service_role;

select r.id, x.removed, x.restored_table, x.restored_value
from public.maintenance_manual_spec_row r
cross join lateral private.mm_wrong_car_remove_book(r.id, '02605c92-b85d-43c5-a66b-b7b49a6ad513'::uuid, 'the book is petrol-only (S8-01); the Fit Hybrid car is not its car') x
where r.id in ('bc383da0-1c32-4d71-8b43-43e51ee454a1','15e34d4d-04f0-49de-a97f-620efbb4a2ce','744ead76-87b0-4931-a8e0-bc89f12be1b2','a6b2a8d0-f1c3-4333-9af1-a41e4e7442e6','c6ea032e-bf57-4832-9d6e-44c3ca009934','898dd3af-bf25-4acd-b7ad-d6e731c2bf9f','e1aa885d-1a58-4910-8530-97f85134f24a','911a3d0e-61c1-4043-a1a1-b8058bba105b','ad4db708-c106-4478-bd9a-2c977ee7f3c3','fc339385-43d4-4f93-b4d3-1d0b9e735560')
  and r.status = 'active'
  and '02605c92-b85d-43c5-a66b-b7b49a6ad513'::uuid = any (r.version_ids);

update public.maintenance_manual
set engine_codes = array['L15Z']
where id in (select id from public.maintenance_manual where left(id::text,8) in ('28380c34','cbf96282'))
  and engine_codes is null;
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261205010545', 'mm_step8_ge_hybrid_off_and_l15z_books') ON CONFLICT (version) DO NOTHING;
