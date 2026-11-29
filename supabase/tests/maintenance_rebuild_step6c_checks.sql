-- Maintenance rebuild step 6c (database only) checks: the page queue reads the oldest book first.
-- docs/manuals-bulk-upload-audit.md, Part A: a batch sends up to 20 books, and the first book sent must become ready
-- first. Fixture data only; every function and constraint is the real one.
-- Run with psql -v ON_ERROR_STOP=1 -f supabase/tests/maintenance_rebuild_step6c_checks.sql
-- Rolls back.

BEGIN;

-- ---------------------------------------------------------------------------
-- Fixtures: one family, three books and their queued pages.
--   A  the oldest book (created 10 minutes ago): 6 pages, all due now.
--   B  the newer book (created 1 minute ago): 6 pages due now, and page 7 not due for an hour.
--   C  a checked book (not reading): 2 pages due now, which must never be claimed.
-- ---------------------------------------------------------------------------
INSERT INTO public.vehicle_platform (id, code, maker, label, parent_id, family_evidence_url)
VALUES ('c6000001-0000-4000-8000-000000000001'::uuid, 'STEP6C-FAMILY', 'StepSixC', 'Step6c family', NULL, NULL)
ON CONFLICT DO NOTHING;

INSERT INTO public.maintenance_manual (
  id, platform_id, market, title, file_key, file_sha256, page_count, page_from, page_to, pages,
  status, doc_type, page_offset, created_at, uploaded_at
) VALUES
  (
    'c6000001-0000-4000-8000-000000000011'::uuid, 'c6000001-0000-4000-8000-000000000001'::uuid,
    'JP', 'Step6c older book', 'manuals/step6c-older.pdf', repeat('c6', 32), 12, 1, 6, ARRAY[1, 2, 3, 4, 5, 6],
    'reading', 'schedule', 0, now() - interval '10 minutes', now() - interval '10 minutes'
  ),
  (
    'c6000001-0000-4000-8000-000000000012'::uuid, 'c6000001-0000-4000-8000-000000000001'::uuid,
    'JP', 'Step6c newer book', 'manuals/step6c-newer.pdf', repeat('c7', 32), 12, 1, 7, ARRAY[1, 2, 3, 4, 5, 6, 7],
    'reading', 'schedule', 0, now() - interval '1 minute', now() - interval '1 minute'
  ),
  (
    'c6000001-0000-4000-8000-000000000013'::uuid, 'c6000001-0000-4000-8000-000000000001'::uuid,
    'JP', 'Step6c checked book', 'manuals/step6c-checked.pdf', repeat('c8', 32), 12, 1, 2, ARRAY[1, 2],
    'checked', 'schedule', 0, now() - interval '20 minutes', now() - interval '20 minutes'
  );

INSERT INTO public.maintenance_manual_page_job (manual_id, page_no, status, next_attempt_at)
SELECT 'c6000001-0000-4000-8000-000000000011'::uuid, p, 'queued', now() - interval '1 minute'
FROM generate_series(1, 6) AS p
ON CONFLICT DO NOTHING;

INSERT INTO public.maintenance_manual_page_job (manual_id, page_no, status, next_attempt_at)
SELECT 'c6000001-0000-4000-8000-000000000012'::uuid, p, 'queued', now() - interval '1 minute'
FROM generate_series(1, 6) AS p
ON CONFLICT DO NOTHING;

-- Not due for an hour: the WHERE condition must keep it out of every round.
INSERT INTO public.maintenance_manual_page_job (manual_id, page_no, status, next_attempt_at)
VALUES ('c6000001-0000-4000-8000-000000000012'::uuid, 7, 'queued', now() + interval '1 hour')
ON CONFLICT DO NOTHING;

-- A checked book is not being read: its pages are never claimed.
INSERT INTO public.maintenance_manual_page_job (manual_id, page_no, status, next_attempt_at)
SELECT 'c6000001-0000-4000-8000-000000000013'::uuid, p, 'queued', now() - interval '1 minute'
FROM generate_series(1, 2) AS p
ON CONFLICT DO NOTHING;

DO $$
DECLARE
  v_older uuid := 'c6000001-0000-4000-8000-000000000011'::uuid;
  v_newer uuid := 'c6000001-0000-4000-8000-000000000012'::uuid;
  v_checked uuid := 'c6000001-0000-4000-8000-000000000013'::uuid;
  v_books uuid[];
  v_pages integer[];
  v_leased integer;
  v_round integer;
BEGIN
  -- -------------------------------------------------------------------------
  -- 1. Three pages a round, oldest book first: A pages 1–3, then A 4–6, then B 1–3, then B 4–6.
  -- -------------------------------------------------------------------------
  FOR v_round IN 1..4 LOOP
    SELECT array_agg(manual_id ORDER BY page_no), array_agg(page_no ORDER BY page_no)
    INTO v_books, v_pages
    FROM public.maintenance_manual_claim_pages(3, 180);

    IF array_length(v_pages, 1) IS DISTINCT FROM 3 THEN
      RAISE EXCEPTION 'step6c round %: expected 3 pages, got %', v_round, v_pages;
    END IF;
    IF v_books[1] IS DISTINCT FROM v_books[2] OR v_books[2] IS DISTINCT FROM v_books[3] THEN
      RAISE EXCEPTION 'step6c round %: a round mixed two books: %', v_round, v_books;
    END IF;
    IF v_round <= 2 AND v_books[1] IS DISTINCT FROM v_older THEN
      RAISE EXCEPTION 'step6c round %: the second book was claimed before the first books pages were done: %', v_round, v_books[1];
    END IF;
    IF v_round > 2 AND v_books[1] IS DISTINCT FROM v_newer THEN
      RAISE EXCEPTION 'step6c round %: expected the newer book, got %', v_round, v_books[1];
    END IF;
    IF v_books[1] = v_checked THEN
      RAISE EXCEPTION 'step6c round %: a checked book was read', v_round;
    END IF;

    IF v_round = 1 AND v_pages IS DISTINCT FROM ARRAY[1, 2, 3] THEN
      RAISE EXCEPTION 'step6c: the first round must take pages 1,2,3 of the oldest book, got %', v_pages;
    END IF;
    IF v_round = 2 AND v_pages IS DISTINCT FROM ARRAY[4, 5, 6] THEN
      RAISE EXCEPTION 'step6c: the second round must finish the oldest book (4,5,6), got %', v_pages;
    END IF;
    IF v_round = 3 AND v_pages IS DISTINCT FROM ARRAY[1, 2, 3] THEN
      RAISE EXCEPTION 'step6c: the third round must start the newer book (1,2,3), got %', v_pages;
    END IF;
    IF v_round = 4 AND v_pages IS DISTINCT FROM ARRAY[4, 5, 6] THEN
      RAISE EXCEPTION 'step6c: the fourth round must finish the newer book (4,5,6), got %', v_pages;
    END IF;
  END LOOP;

  RAISE NOTICE 'check_1_oldest_book_first: A 1-3, A 4-6, B 1-3, B 4-6, three a round';

  -- -------------------------------------------------------------------------
  -- 2. Every claimed page holds a live lease (so a second run cannot take it).
  -- -------------------------------------------------------------------------
  SELECT count(*) INTO v_leased
  FROM public.maintenance_manual_page_job
  WHERE manual_id IN (v_older, v_newer)
    AND status = 'reading'
    AND lease_until IS NOT NULL
    AND lease_until > now();
  IF v_leased <> 12 THEN
    RAISE EXCEPTION 'step6c: expected 12 leased pages, got %', v_leased;
  END IF;

  -- -------------------------------------------------------------------------
  -- 3. The WHERE conditions are kept: a page not yet due, and a checked book, are never claimed.
  -- -------------------------------------------------------------------------
  SELECT array_agg(manual_id), array_agg(page_no)
  INTO v_books, v_pages
  FROM public.maintenance_manual_claim_pages(20, 180);
  IF v_books IS NOT NULL THEN
    RAISE EXCEPTION 'step6c: a not-yet-due page or a checked book was claimed: % / %', v_books, v_pages;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.maintenance_manual_page_job
    WHERE manual_id = v_newer AND page_no = 7 AND status <> 'queued'
  ) THEN
    RAISE EXCEPTION 'step6c: the page due in an hour was claimed';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.maintenance_manual_page_job
    WHERE manual_id = v_checked AND status <> 'queued'
  ) THEN
    RAISE EXCEPTION 'step6c: a checked books page was claimed';
  END IF;

  RAISE NOTICE 'check_2_queue_conditions: leases held, not-due page and checked book never claimed';
END $$;

-- ---------------------------------------------------------------------------
-- 4. The function's signature, security and grants are unchanged.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_def text;
  v_service boolean;
  v_anon boolean;
BEGIN
  SELECT pg_get_functiondef('public.maintenance_manual_claim_pages(integer, integer)'::regprocedure) INTO v_def;
  IF position('SKIP LOCKED' IN v_def) = 0 THEN
    RAISE EXCEPTION 'step6c: SKIP LOCKED is missing from maintenance_manual_claim_pages';
  END IF;
  IF position('m.created_at' IN v_def) = 0 THEN
    RAISE EXCEPTION 'step6c: the claim order does not use m.created_at';
  END IF;
  IF position('j.page_no' IN v_def) = 0 THEN
    RAISE EXCEPTION 'step6c: the claim order does not use j.page_no';
  END IF;
  IF position('SECURITY DEFINER' IN upper(v_def)) = 0 THEN
    RAISE EXCEPTION 'step6c: maintenance_manual_claim_pages is no longer SECURITY DEFINER';
  END IF;

  v_service := has_function_privilege('service_role', 'public.maintenance_manual_claim_pages(integer, integer)', 'EXECUTE');
  v_anon := has_function_privilege('anon', 'public.maintenance_manual_claim_pages(integer, integer)', 'EXECUTE');
  IF NOT v_service THEN
    RAISE EXCEPTION 'step6c: service_role lost EXECUTE on maintenance_manual_claim_pages';
  END IF;
  IF v_anon THEN
    RAISE EXCEPTION 'step6c: anon can execute maintenance_manual_claim_pages';
  END IF;

  RAISE NOTICE 'check_3_function_shape: SKIP LOCKED, oldest-book order, service_role only';
END $$;

ROLLBACK;
