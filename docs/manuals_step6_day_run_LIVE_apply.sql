-- Manuals Step 6, Claude review R6-02 (4 Dec 2026): the worker's day run must be the day's run, not a one-book run.
--
-- mm_decide_run_today took "the newest open worker run that began today". Before Step 6 the worker made one run per
-- book (manual_id set), and three of today's were left open. So after go-live the day's decisions were filed under an
-- old run that belongs to another book (6 books, nothing approved). The day's run is the one with no book
-- (manual_id IS NULL): only that one is reused. A one-book worker run left open is closed here as well, whatever day it
-- began — the worker no longer makes them.

CREATE OR REPLACE FUNCTION public.mm_decide_run_today(p_created_by uuid DEFAULT NULL::uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_day timestamptz;
  v_id uuid;
BEGIN
  v_day := date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';

  -- Two calls in the same second must not make two runs: they wait for each other, and the second finds the first.
  PERFORM pg_advisory_xact_lock(
    hashtextextended('mm_decide_run_today:' || to_char(v_day AT TIME ZONE 'UTC', 'YYYY-MM-DD'), 0)
  );

  -- Yesterday's open run stops at midnight: a run is the day it began on. Claude review: closed FIRST, so an older open
  -- run is closed even when today's run already exists (live had open worker runs from before this step).
  UPDATE public.mm_decide_run d
  SET finished_at = now()
  WHERE d.mode = 'apply'
    AND d.source = 'worker'
    AND d.finished_at IS NULL
    AND d.undone_at IS NULL
    -- Claude review R6-02: a one-book worker run (the old per-book runs) is closed whatever day it began.
    AND (d.started_at < v_day OR d.manual_id IS NOT NULL);

  SELECT d.id INTO v_id
  FROM public.mm_decide_run d
  WHERE d.mode = 'apply'
    AND d.source = 'worker'
    AND d.undone_at IS NULL
    AND d.finished_at IS NULL
    AND d.manual_id IS NULL
    AND d.started_at >= v_day
  ORDER BY d.started_at DESC
  LIMIT 1;

  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  INSERT INTO public.mm_decide_run (mode, source, manual_id, created_by, started_at)
  VALUES ('apply', 'worker', NULL, p_created_by, now())
  RETURNING id INTO v_id;

  -- The run is the day's ("Roam, 4 Dec"): the screen builds that name from started_at, so there is no label column to
  -- keep in step with the day.
  RETURN v_id;
END;
$fn$;


-- Data (live only, R6-02): today's decisions since go-live were filed under the old one-book run 5d75c342 (opened 15:07
-- for another book). The fixed function above closes the leftover one-book runs and opens the day's run; the books
-- decided since 18:00 move into it with their counts. Nothing was approved under the old run (checked: 0 stamps).
DO $$
DECLARE
  v_old uuid := '5d75c342-9910-4688-827c-0cd7a70efba1';
  v_new uuid;
  v_a int; v_w int; v_n int; v_moved int;
BEGIN
  v_new := public.mm_decide_run_today(NULL);
  SELECT COALESCE(sum(b.approved),0), COALESCE(sum(b.waited),0), COALESCE(sum(b.second_reads_needed),0), count(*)
    INTO v_a, v_w, v_n, v_moved
  FROM public.mm_decide_book_run b WHERE b.run_id = v_old AND b.decided_at >= '2026-12-04 18:00+00';
  UPDATE public.mm_decide_book_run b SET run_id = v_new WHERE b.run_id = v_old AND b.decided_at >= '2026-12-04 18:00+00';
  UPDATE public.mm_decide_run r SET approved = r.approved + v_a, waited = r.waited + v_w,
         second_reads_needed = r.second_reads_needed + v_n, set_aside = r.set_aside + o.set_aside
  FROM public.mm_decide_run o WHERE r.id = v_new AND o.id = v_old;
  -- The old run had set nothing aside before 18:00 (read at 18:08): all of it is the day's.
  UPDATE public.mm_decide_run r SET approved = GREATEST(0, r.approved - v_a), waited = GREATEST(0, r.waited - v_w),
         second_reads_needed = GREATEST(0, r.second_reads_needed - v_n), set_aside = 0
  WHERE r.id = v_old;
  RAISE NOTICE 'moved % books into %', v_moved, v_new;
END $$;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261204180947', 'mm_step6_day_run_only') ON CONFLICT (version) DO NOTHING;
