-- ============================================================================
-- BU-ENG-74 — "Add these cars": the database step behind Dominion's "Cars this book prints" panel
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- SCHEMA: adds one function, public.mm_apply_book_cars (service role only). Changes no table and no data by itself.
-- Same text as supabase/migrations/20261202051743_mm_apply_book_cars.sql, plus the logbook line at the end.
-- Trialled on live 2 Dec 2026 inside a rolled-back block: filled 1, books 1, queued 10, 1 skipped (the car that had
--   changed); afterwards the function did not exist and nothing had changed.
-- After this paste, deploy fleet-ops (audit §0) so the new route POST /maintenance-manuals/book-cars is live.
-- ============================================================================

-- BU-ENG-74 — a book fills in the cars it prints (74-02 / 74-04 / 74-05 / 74-07).
--
-- Dominion's "Cars this book prints" panel reads a book's 型式 table and fluid table in the browser and shows, for each
-- printed car the catalogue already has, the facts the book prints that the car lacks or holds less precisely (market,
-- gearbox, drive, start month, fuel, turbo / hybrid word, body), the build ends the model's next edition proves, and the
-- 型式 codes the book prints. New cars go through the catalogue's own create route (which gives a new 型式 its own
-- family). This function applies the rest in one transaction, the way the BU-ENG-69 pastes did by hand:
--   * every line names the car and the values the panel read (`expect`); a car that changed since is skipped and named,
--     never overwritten;
--   * only the listed facts can be written; a fact is never cleared;
--   * one dominion_audit_log row per car and per book, with the book's page as the proof;
--   * a book's model_codes are set only when it has none, and that model's cars are re-queued so the worker places the
--     book's values again (a car whose facts changed is re-queued by mm_queue_car_match itself).

CREATE OR REPLACE FUNCTION public.mm_apply_book_cars(p_lines jsonb, p_books jsonb, p_actor uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_reason text := left(btrim(COALESCE(p_reason, '')), 300);
  v_line jsonb;
  v_book jsonb;
  v_car public.vehicle_catalog%ROWTYPE;
  v_manual public.maintenance_manual%ROWTYPE;
  v_id uuid;
  v_key text;
  v_set jsonb;
  v_expect jsonb;
  v_now_value text;
  v_changed boolean;
  v_before jsonb;
  v_after jsonb;
  v_codes text[];
  v_filled integer := 0;
  v_books_set integer := 0;
  v_queued integer := 0;
  v_n integer;
  v_skipped jsonb := '[]'::jsonb;
  v_allowed text[] := ARRAY['market', 'transmission', 'drivetrain', 'production_start_month', 'production_end_year',
                            'production_end_month', 'fuel_category', 'fuel_type', 'engine_type', 'body_type'];
  v_ints text[] := ARRAY['production_start_month', 'production_end_year', 'production_end_month'];
BEGIN
  IF jsonb_typeof(COALESCE(p_lines, '[]'::jsonb)) <> 'array' OR jsonb_typeof(COALESCE(p_books, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'lines and books must be lists';
  END IF;

  -- The cars' facts.
  FOR v_line IN SELECT * FROM jsonb_array_elements(COALESCE(p_lines, '[]'::jsonb)) LOOP
    v_id := NULLIF(v_line ->> 'car_id', '')::uuid;
    v_set := COALESCE(v_line -> 'set', '{}'::jsonb);
    v_expect := COALESCE(v_line -> 'expect', '{}'::jsonb);
    SELECT * INTO v_car FROM public.vehicle_catalog WHERE id = v_id FOR UPDATE;
    IF NOT FOUND OR v_car.merged_into_id IS NOT NULL OR v_car.status IS DISTINCT FROM 'active' THEN
      v_skipped := v_skipped || jsonb_build_object('car_id', v_id, 'why', 'the car is no longer in the catalogue');
      CONTINUE;
    END IF;
    IF jsonb_typeof(v_set) <> 'object' OR v_set = '{}'::jsonb THEN CONTINUE; END IF;

    -- Every fact to set must be one the panel may write, and the car must still hold what the panel read.
    v_changed := false;
    FOR v_key IN SELECT jsonb_object_keys(v_set) LOOP
      IF NOT v_key = ANY (v_allowed) THEN
        RAISE EXCEPTION 'the panel cannot write %', v_key;
      END IF;
      IF v_set ->> v_key IS NULL OR btrim(v_set ->> v_key) = '' THEN
        RAISE EXCEPTION 'a fact is never cleared (%)', v_key;
      END IF;
      EXECUTE format('SELECT ($1).%I::text', v_key) INTO v_now_value USING v_car;
      IF v_expect ? v_key AND (v_now_value IS DISTINCT FROM (v_expect ->> v_key)) THEN
        v_changed := true;
      END IF;
    END LOOP;
    IF v_changed THEN
      v_skipped := v_skipped || jsonb_build_object('car_id', v_id, 'why', 'the car changed since the book was read');
      CONTINUE;
    END IF;

    v_before := to_jsonb(v_car);
    FOR v_key IN SELECT jsonb_object_keys(v_set) LOOP
      IF v_key = ANY (v_ints) THEN
        EXECUTE format('UPDATE public.vehicle_catalog SET %I = $1::integer, updated_at = now() WHERE id = $2', v_key)
          USING (v_set ->> v_key), v_id;
      ELSE
        EXECUTE format('UPDATE public.vehicle_catalog SET %I = $1, updated_at = now() WHERE id = $2', v_key)
          USING btrim(v_set ->> v_key), v_id;
      END IF;
    END LOOP;
    IF v_set ? 'market' THEN
      UPDATE public.vehicle_catalog
      SET market = upper(btrim(v_set ->> 'market')), market_source = 'manual', market_set_by = p_actor, market_set_at = now(),
          market_evidence = left(COALESCE(NULLIF(btrim(v_line ->> 'evidence'), ''), v_reason), 500)
      WHERE id = v_id;
    END IF;
    SELECT to_jsonb(vc) INTO v_after FROM public.vehicle_catalog vc WHERE vc.id = v_id;
    INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    VALUES (p_actor, 'mm_book_cars_fill', 'vehicle_catalog', v_id::text, v_before,
            v_after || jsonb_build_object('_set', v_set, '_evidence', v_line ->> 'evidence', '_why', NULLIF(v_reason, '')));
    v_filled := v_filled + 1;
  END LOOP;

  -- The books' own 型式 codes (only a book that has none), and that model's cars re-queued.
  FOR v_book IN SELECT * FROM jsonb_array_elements(COALESCE(p_books, '[]'::jsonb)) LOOP
    v_id := NULLIF(v_book ->> 'manual_id', '')::uuid;
    SELECT array_agg(DISTINCT upper(btrim(x))) INTO v_codes
    FROM jsonb_array_elements_text(COALESCE(v_book -> 'model_codes', '[]'::jsonb)) x
    WHERE btrim(x) <> '';
    SELECT * INTO v_manual FROM public.maintenance_manual WHERE id = v_id FOR UPDATE;
    IF NOT FOUND OR COALESCE(cardinality(v_codes), 0) = 0 THEN CONTINUE; END IF;
    IF COALESCE(cardinality(v_manual.model_codes), 0) > 0 THEN CONTINUE; END IF;
    UPDATE public.maintenance_manual SET model_codes = v_codes, updated_at = now() WHERE id = v_id;
    INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    VALUES (p_actor, 'mm_book_cars_codes', 'maintenance_manual', v_id::text,
            jsonb_build_object('model_codes', v_manual.model_codes),
            jsonb_build_object('model_codes', v_codes, '_evidence', v_book ->> 'evidence', '_why', NULLIF(v_reason, '')));
    INSERT INTO public.maintenance_manual_car_match (vehicle_catalog_id)
    SELECT vc.id FROM public.vehicle_catalog vc
    WHERE lower(btrim(vc.make)) = lower(btrim(v_manual.make)) AND lower(btrim(vc.model)) = lower(btrim(v_manual.model))
      AND vc.merged_into_id IS NULL
    ON CONFLICT (vehicle_catalog_id) DO UPDATE SET queued_at = now(), attempts = 0, last_error = NULL;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_queued := v_queued + v_n;
    v_books_set := v_books_set + 1;
  END LOOP;

  RETURN jsonb_build_object('filled', v_filled, 'books', v_books_set, 'queued', v_queued, 'skipped', v_skipped);
END;
$function$;

REVOKE ALL ON FUNCTION public.mm_apply_book_cars(jsonb, jsonb, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_apply_book_cars(jsonb, jsonb, uuid, text) TO service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261202051743', 'mm_apply_book_cars') ON CONFLICT (version) DO NOTHING;
