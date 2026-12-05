-- Paste into the Supabase SQL editor (GoRide, csfllzzastacofsvcdsc). One block: all or nothing.
begin;

-- R3-09 (3 Dec): "Run on everything waiting" failed with: column reference "run_id" is ambiguous.
-- mm_decide_apply_books returns a column called run_id and also writes mm_decide_book_run.run_id
-- (INSERT ... ON CONFLICT (run_id, manual_id)). #variable_conflict use_column makes a bare name inside SQL mean the
-- table column; the returned values are still set by plain assignment. Nothing else changes.

CREATE OR REPLACE FUNCTION public.mm_decide_apply_books(
  p_run_id uuid,
  p_after uuid DEFAULT NULL::uuid,
  p_book_limit integer DEFAULT 3,
  p_row_limit integer DEFAULT 500,
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS TABLE (
  skipped boolean,
  run_id uuid,
  books_done integer,
  books_left integer,
  next_after uuid,
  approved integer,
  waited integer,
  second_reads_needed integer,
  done boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
#variable_conflict use_column
DECLARE
  b record;
  v_counts record;
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_book_limit, 3), 20));
  v_done integer := 0;
  v_approved integer := 0;
  v_waited integer := 0;
  v_needed integer := 0;
  v_last uuid := p_after;
  v_left integer := 0;
  v_finish boolean;
  v_run uuid := p_run_id;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtextextended('maintenance_manual:decide', 0)) THEN
    skipped := true;
    run_id := NULL;
    books_done := 0;
    books_left := 0;
    next_after := p_after;
    approved := 0;
    waited := 0;
    second_reads_needed := 0;
    done := false;
    RETURN NEXT;
    RETURN;
  END IF;

  -- The walk owns its run: on the first call none is passed and it opens ONE for the whole walk (so the undo button
  -- undoes all of it). A call that skipped above never opens one.
  IF v_run IS NULL THEN
    INSERT INTO public.mm_decide_run (mode, source, manual_id, created_by)
    VALUES ('apply', 'bulk', NULL, p_actor)
    RETURNING id INTO v_run;
  END IF;

  FOR b IN
    SELECT d.manual_id, d.books_left
    FROM public.mm_draft_books(p_after, v_limit) d
    ORDER BY d.manual_id
  LOOP
    v_left := b.books_left::integer;
    v_last := b.manual_id;
    v_done := v_done + 1;

    SELECT * INTO v_counts
    FROM private.mm_decide_apply_book(v_run, b.manual_id, p_row_limit, p_actor);

    v_approved := v_approved + COALESCE(v_counts.approved, 0);
    v_waited := v_waited + COALESCE(v_counts.waited, 0);
    v_needed := v_needed + COALESCE(v_counts.second_reads_needed, 0);

    -- A book is "decided" only when nothing in it still waits for a second read: then the worker never redoes it.
    -- A book with a value needing a read is left unrecorded so the worker reads that page.
    IF NOT COALESCE(v_counts.truncated, false) AND COALESCE(v_counts.second_reads_needed, 0) = 0 THEN
      INSERT INTO public.mm_decide_book_run (run_id, manual_id, approved, waited, second_reads_needed)
      VALUES (v_run, b.manual_id, COALESCE(v_counts.approved, 0), COALESCE(v_counts.waited, 0), 0)
      ON CONFLICT (run_id, manual_id) DO UPDATE
      SET decided_at = now(),
          approved = EXCLUDED.approved,
          waited = EXCLUDED.waited,
          second_reads_needed = EXCLUDED.second_reads_needed;
    END IF;
  END LOOP;

  books_left := GREATEST(0, v_left - v_done);
  done := (books_left = 0);
  v_finish := done;

  -- The one run adds this call's counts (R3-01): the whole walk stays ONE undo. mm_decide_run_add raises if the run
  -- was undone or finished meanwhile; the caller then starts a new run next time.
  PERFORM public.mm_decide_run_add(v_run, v_approved, v_waited, 0, v_needed, NULL, v_finish);

  skipped := false;
  run_id := v_run;
  books_done := v_done;
  next_after := v_last;
  approved := v_approved;
  waited := v_waited;
  second_reads_needed := v_needed;
  RETURN NEXT;
END;
$fn$;

COMMENT ON FUNCTION public.mm_decide_apply_books(uuid, uuid, integer, integer, uuid) IS
  'The "Run on everything waiting" walk: a few books a call, one transaction, behind the one decide lock, no second read. Opens the one run on its first call, records each finished book in mm_decide_book_run and adds the counts to that run.';

REVOKE ALL ON FUNCTION public.mm_decide_apply_books(uuid, uuid, integer, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_apply_books(uuid, uuid, integer, integer, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261203153935', 'mm_step3_walk_run_id_fix') ON CONFLICT (version) DO NOTHING;

commit;

-- Check (should say true):
select pg_get_functiondef('public.mm_decide_apply_books(uuid,uuid,integer,integer,uuid)'::regprocedure) like '%variable_conflict use_column%' as walk_fixed;
