-- Big manuals: a page that stops the reader is given up after three tries, and the counts come from the database.
-- Fixture data only; the sweep, the counts and the health answer are the real functions. Rolls back.
-- Run with psql -v ON_ERROR_STOP=1 -f supabase/tests/mm_big_manuals_checks.sql
BEGIN;

INSERT INTO public.vehicle_platform (id, code, maker, label)
VALUES
  ('0ff00002-0000-4000-8000-000000000001', 'BIGBOOK-FAMILY', 'BigBook', 'Big book family'),
  ('0ff00002-0000-4000-8000-000000000002', 'BIGBOOK-EXTRA', 'BigBook', 'Only an extra family of a book'),
  ('0ff00002-0000-4000-8000-000000000003', 'BIGBOOK-NONE', 'BigBook', 'No book');

INSERT INTO public.maintenance_manual (id, platform_id, market, make, model, title, file_key, file_sha256, page_count, page_from, page_to, status, doc_type)
SELECT ('0ff00002-0000-4000-8000-00000000010' || n)::uuid, '0ff00002-0000-4000-8000-000000000001', 'JP', 'BigBook', 'Big Book',
       'Big book ' || n, 'manuals/bigbook-' || n || '.pdf', repeat('b' || n::text, 32), 500, 1, 500, 'reading', 'owners_manual'
FROM generate_series(1, 2) n;

UPDATE public.maintenance_manual SET extra_platform_ids = ARRAY['0ff00002-0000-4000-8000-000000000002']::uuid[]
WHERE id = '0ff00002-0000-4000-8000-000000000101';

-- Book 1: page 1 only claimed, page 2 killed once, page 3 killed three times, page 4 still being read.
INSERT INTO public.maintenance_manual_page_job (manual_id, page_no, status, attempts, lease_until)
VALUES
  ('0ff00002-0000-4000-8000-000000000101', 1, 'reading', 0, now() - interval '1 minute'),
  ('0ff00002-0000-4000-8000-000000000101', 2, 'reading', 1, now() - interval '1 minute'),
  ('0ff00002-0000-4000-8000-000000000101', 3, 'reading', 3, now() - interval '1 minute'),
  ('0ff00002-0000-4000-8000-000000000101', 4, 'reading', 3, now() + interval '5 minutes');

DO $$
DECLARE
  v text;
  v_counts jsonb;
  v_n integer;
BEGIN
  PERFORM public.maintenance_manual_sweep_stuck();
  SELECT string_agg(page_no || ':' || status || ':' || COALESCE(round(extract(epoch FROM next_attempt_at - now()) / 60)::text, '-') , ' ' ORDER BY page_no)
  INTO v FROM public.maintenance_manual_page_job WHERE manual_id = '0ff00002-0000-4000-8000-000000000101';
  IF v IS DISTINCT FROM '1:queued:0 2:queued:10 3:failed:0 4:reading:0' THEN RAISE EXCEPTION 'the sweep left: %', v; END IF;
  IF (SELECT error FROM public.maintenance_manual_page_job WHERE manual_id = '0ff00002-0000-4000-8000-000000000101' AND page_no = 3)
     IS DISTINCT FROM 'The reader stopped on this page and gave up after three tries.' THEN
    RAISE EXCEPTION 'the failed page does not say why';
  END IF;

  v_counts := public.maintenance_manual_page_counts(ARRAY['0ff00002-0000-4000-8000-000000000101', '0ff00002-0000-4000-8000-000000000102']::uuid[]);
  IF v_counts <> '{"0ff00002-0000-4000-8000-000000000101": 4}' THEN RAISE EXCEPTION 'the counts are %', v_counts; END IF;
  IF public.maintenance_manual_page_counts('{}') <> '{}' THEN RAISE EXCEPTION 'no books must answer no counts'; END IF;
  IF has_function_privilege('authenticated', 'public.maintenance_manual_page_counts(uuid[])', 'EXECUTE')
     OR has_function_privilege('anon', 'public.maintenance_manual_page_counts(uuid[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'only the server may ask for the counts';
  END IF;

  SELECT string_agg(code, ' ' ORDER BY code) INTO v FROM public.maintenance_manual_families(true, NULL, NULL) WHERE code LIKE 'BIGBOOK-%';
  IF v IS DISTINCT FROM 'BIGBOOK-EXTRA BIGBOOK-FAMILY' THEN RAISE EXCEPTION 'families with a book: %', v; END IF;
  SELECT string_agg(code, ' ' ORDER BY code) INTO v FROM public.maintenance_manual_families(false, NULL, NULL) WHERE code LIKE 'BIGBOOK-%';
  IF v IS DISTINCT FROM 'BIGBOOK-NONE' THEN RAISE EXCEPTION 'families without a book: %', v; END IF;
  SELECT string_agg(code, ' ' ORDER BY code) INTO v FROM public.maintenance_manual_families(NULL, 'only an extra', ARRAY['0ff00002-0000-4000-8000-000000000003']::uuid[]);
  IF v IS DISTINCT FROM 'BIGBOOK-EXTRA BIGBOOK-NONE' THEN RAISE EXCEPTION 'families by search: %', v; END IF;
  SELECT string_agg(code, ' ' ORDER BY code) INTO v FROM public.maintenance_manual_families(true, 'bigbook', NULL);
  IF v IS DISTINCT FROM 'BIGBOOK-EXTRA BIGBOOK-FAMILY' THEN RAISE EXCEPTION 'families with a book, by search: %', v; END IF;
  IF has_function_privilege('authenticated', 'public.maintenance_manual_families(boolean, text, uuid[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'only the server may ask for the families';
  END IF;

  -- The health answer shows the saved number, whatever it is.
  v_n := private.mm_wrong_car_recount();
  IF (SELECT n FROM private.mm_wrong_car_count) IS DISTINCT FROM v_n THEN RAISE EXCEPTION 'the count was not saved'; END IF;
  IF (public.mm_health()->>'wrong_car')::integer IS DISTINCT FROM v_n THEN RAISE EXCEPTION 'the health answer lost its wrong-car number'; END IF;
  UPDATE private.mm_wrong_car_count SET n = 987654 WHERE id = 1;
  IF public.mm_health()->>'wrong_car' IS DISTINCT FROM '987654' THEN RAISE EXCEPTION 'the health answer does not read the saved number'; END IF;

  IF pg_get_functiondef('private.invoke_maintenance_manual_worker()'::regprocedure) NOT LIKE '%private.job_calls%' THEN
    RAISE EXCEPTION 'the reader''s calls are not named';
  END IF;
  IF (SELECT count(*) FROM cron.job WHERE jobname = 'mm-wrong-car-recount') <> 1 THEN RAISE EXCEPTION 'the hourly count is not scheduled'; END IF;
END;
$$;

ROLLBACK;
