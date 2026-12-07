-- Batch C2 (paste into the Supabase SQL editor after the C1 file, all of it, once).
-- Takes a figure off a car when its own words name another frame/body of the same book.

-- Batch C2: an approved figure whose own printed words name a frame / body the book's model-code table prints for OTHER
-- cars ("Super long frame …" on the short-frame GDB100) comes off this car. The car-match worker asks; this function
-- checks the book's words again itself (never trusts the caller), then takes the car off through the same remover the
-- book-scope pass uses (history kept, the car's old value put back, the book decided again).
--
-- The rule is the TS bookDetailNarrow's: the value's words are matched against the phrases the book's cars carry,
-- longest first; a phrase every car carries ("bus") tells no car apart; the cars carrying the MOST of the other phrases
-- are the value's ("Long frame / super long frame" → both frames). A car carrying fewer comes off.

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

  -- The book's cars that carry words from a model-code table: {car id: [flat phrases]}.
  SELECT COALESCE(jsonb_object_agg(c.id::text, to_jsonb(ARRAY(
           SELECT DISTINCT lower(btrim(regexp_replace(x, '[^A-Za-z0-9]+', ' ', 'g')))
           FROM unnest(c.book_details) x
           WHERE length(btrim(regexp_replace(x, '[^A-Za-z0-9]+', ' ', 'g'))) >= 3))), '{}'::jsonb)
  INTO v_cars
  FROM public.vehicle_catalog c
  WHERE (c.book_details_manual_id = r.manual_id OR c.id = ANY (r.version_ids))
    AND COALESCE(cardinality(c.book_details), 0) > 0;

  IF NOT (v_cars ? p_car_id::text) THEN
    -- A car with no words from its book is never taken off by words.
    RETURN QUERY SELECT false, NULL::text, NULL::text;
    RETURN;
  END IF;
  v_car := ARRAY(SELECT jsonb_array_elements_text(v_cars -> p_car_id::text));

  -- The value's words, flat (the TS flatWords): "Super long frame, standard" → " super long frame standard ".
  v_note := ' ' || btrim(regexp_replace(lower(COALESCE(r.applies_to, '')), '[^a-z0-9]+', ' ', 'g')) || ' ';

  FOR v_phrase IN
    SELECT DISTINCT p.v
    FROM jsonb_each(v_cars) e, jsonb_array_elements_text(e.value) p(v)
    ORDER BY length(p.v) DESC, p.v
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

REVOKE ALL ON FUNCTION public.mm_book_words_wrong_car_remove(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_book_words_wrong_car_remove(uuid, uuid) TO service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261206172454', 'mm_book_words_wrong_car') ON CONFLICT (version) DO NOTHING;
