-- 7 Dec 2026: Batch C2 never took a single figure off a car.
--
-- public.mm_book_words_wrong_car_remove walked the book's phrases with
--   SELECT DISTINCT p.v ... ORDER BY length(p.v) DESC, p.v
-- Postgres refuses that ("for SELECT DISTINCT, ORDER BY expressions must appear in select list"), so every call failed.
-- The car-match pass logged the error and gave up after 5 tries: 15 Coaster cars and 3 Probox cars sat in
-- maintenance_manual_car_match with that error, and the Coaster 2026 book's short / long frame coolant figures stayed on
-- the super-long Coaster (GDB120) and the short one (GDB100).
--
-- Fix: the distinct phrases are taken first, then sorted (longest first, as before). Nothing else changes.

CREATE OR REPLACE FUNCTION public.mm_book_words_wrong_car_remove(p_spec_id uuid, p_car_id uuid)
 RETURNS TABLE(removed boolean, restored_table text, restored_value text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r public.maintenance_manual_spec_row%ROWTYPE;
  v_cars jsonb;
  v_car text[];
  v_note text;
  v_phrase text;
  v_matched text[] := ARRAY[]::text[];
  v_telling text[];
  v_best integer;
  v_mine integer;
  v_reason text;
BEGIN
  SELECT * INTO r FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id;
  IF NOT FOUND OR r.status <> 'active' OR NOT (p_car_id = ANY (r.version_ids)) THEN
    RETURN QUERY SELECT false, NULL::text, NULL::text;
    RETURN;
  END IF;

  SELECT COALESCE(jsonb_object_agg(c.id::text, to_jsonb(ARRAY(
           SELECT DISTINCT lower(btrim(regexp_replace(x, '[^A-Za-z0-9]+', ' ', 'g')))
           FROM unnest(c.book_details) x
           WHERE length(btrim(regexp_replace(x, '[^A-Za-z0-9]+', ' ', 'g'))) >= 3))), '{}'::jsonb)
  INTO v_cars
  FROM public.vehicle_catalog c
  WHERE (c.book_details_manual_id = r.manual_id OR c.id = ANY (r.version_ids))
    AND COALESCE(cardinality(c.book_details), 0) > 0;

  IF NOT (v_cars ? p_car_id::text) THEN
    RETURN QUERY SELECT false, NULL::text, NULL::text;
    RETURN;
  END IF;
  v_car := ARRAY(SELECT jsonb_array_elements_text(v_cars -> p_car_id::text));

  v_note := ' ' || btrim(regexp_replace(lower(COALESCE(r.applies_to, '')), '[^a-z0-9]+', ' ', 'g')) || ' ';

  -- 7 Dec: distinct first, then longest first (DISTINCT + ORDER BY length() in one SELECT is refused by Postgres).
  FOR v_phrase IN
    SELECT d.v
    FROM (
      SELECT DISTINCT p.v
      FROM jsonb_each(v_cars) e, jsonb_array_elements_text(e.value) p(v)
    ) d
    ORDER BY length(d.v) DESC, d.v
  LOOP
    IF strpos(v_note, ' ' || v_phrase || ' ') > 0 THEN
      v_note := replace(v_note, ' ' || v_phrase || ' ', ' ');
      v_matched := v_matched || v_phrase;
    END IF;
  END LOOP;

  v_telling := ARRAY(
    SELECT m FROM unnest(v_matched) m
    WHERE EXISTS (SELECT 1 FROM jsonb_each(v_cars) e WHERE NOT (e.value ? m))
  );
  IF COALESCE(cardinality(v_telling), 0) = 0 THEN
    RETURN QUERY SELECT false, NULL::text, NULL::text;
    RETURN;
  END IF;

  SELECT max((SELECT count(*) FROM unnest(v_telling) t WHERE e.value ? t))::integer INTO v_best FROM jsonb_each(v_cars) e;
  v_mine := (SELECT count(*) FROM unnest(v_telling) t WHERE t = ANY (v_car))::integer;
  IF v_mine >= v_best THEN
    RETURN QUERY SELECT false, NULL::text, NULL::text;
    RETURN;
  END IF;

  v_reason := format('the value''s words name %s; the book''s model-code table prints this car as %s',
                     array_to_string(v_telling, ', '), array_to_string(v_car, ', '));
  RETURN QUERY SELECT * FROM private.mm_wrong_car_remove_book(p_spec_id, p_car_id, v_reason, NULL);
END;
$function$;

-- Re-try the car matches that failed on the error above (15 Coaster, 3 Probox): the worker picks them up again.
UPDATE public.maintenance_manual_car_match
SET attempts = 0, last_error = NULL
WHERE last_error LIKE '%ORDER BY expressions must appear in select list%';

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261207053140', 'mm_book_words_wrong_car_fix_order') ON CONFLICT (version) DO NOTHING;
