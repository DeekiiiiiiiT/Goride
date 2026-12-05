-- Paste into the Supabase SQL editor (GoRide, csfllzzastacofsvcdsc). One block: all or nothing. Switch OFF first.
begin;

-- R3-11 (3 Dec): the walk timed out again at book 315 (5,610 values live). Deciding is fast now (0.4-1.7 s a book);
-- WRITING is the cost: ~0.26 s per approval (regression over 193 calls), so a call of three big books (56-77
-- approvals) took 23-29 s and one passed the 30 s statement limit. A call now starts no new book after 10 s and stops
-- approving inside a book at 20 s; the next call carries on with that book. Pressing Run again passes over books
-- already decided since their pages were last read. The rule and the writer are unchanged.

CREATE OR REPLACE FUNCTION private.mm_decide_apply_book(
  p_run_id uuid,
  p_manual_id uuid,
  p_max_rows integer DEFAULT 500,
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS TABLE (approved integer, waited integer, second_reads_needed integer, truncated boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_row record;
  v_approval record;
  v_ids uuid[];
  v_title text;
  v_reason text;
  v_ok boolean;
  v_approved integer := 0;
  v_waited integer := 0;
  v_needed integer := 0;
  v_seen integer := 0;
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_max_rows, 500), 5000));
  v_cut boolean := false;
BEGIN
  FOR v_row IN
    SELECT c.spec_row_id, c.verdict, c.test, c.code, c.set_aside
    FROM public.mm_decide_classify(p_manual_id, NULL, NULL, v_limit) c
    ORDER BY c.spec_row_id
  LOOP
    -- R3-11: stop at 20 s into the statement (limit 30 s) after at least one value; the caller carries on with this
    -- book next time. Values already approved are no longer drafts, so the book always moves forward.
    IF v_seen > 0 AND clock_timestamp() - now() > interval '20 seconds' THEN
      v_cut := true;
      EXIT;
    END IF;
    v_seen := v_seen + 1;

    IF v_row.verdict = 'approve' THEN
      SELECT s.version_ids INTO v_ids
      FROM public.maintenance_manual_spec_row s WHERE s.id = v_row.spec_row_id;

      IF v_row.test = 'second_book' THEN
        SELECT o.title INTO v_title
        FROM public.mm_decide_other_book(ARRAY[v_row.spec_row_id]) o
        LIMIT 1;
        v_reason := 'second book ' || COALESCE(v_title, 'another book');
      ELSIF v_row.test = 'catalogue' THEN
        v_reason := 'catalogue already holds it';
      ELSE
        v_reason := 'range + second read';
      END IF;

      v_ok := false;
      FOR v_approval IN
        SELECT * FROM public.maintenance_manual_spec_approve(
          v_row.spec_row_id, v_ids, p_actor, v_reason, p_run_id
        )
      LOOP
        IF v_approval.refused_reason IS NULL THEN v_ok := true; END IF;
      END LOOP;

      IF v_ok THEN v_approved := v_approved + 1; ELSE v_waited := v_waited + 1; END IF;

    ELSIF v_row.verdict = 'second_read' THEN
      v_needed := v_needed + 1;
    ELSE
      -- G8-3: a newer edition decides for EVERY car this value claims, so the value is set aside there. It is kept
      -- (still a draft, still visible) and the screen shows its reason with both books named.
      IF v_row.code = 'newer_edition' AND COALESCE(v_row.set_aside, false) THEN
        UPDATE public.maintenance_manual_spec_row s
        SET set_aside_kind = 'newer_edition',
            updated_at = now()
        WHERE s.id = v_row.spec_row_id
          AND s.status = 'draft'
          AND s.set_aside_kind IS DISTINCT FROM 'newer_edition';
      END IF;
      v_waited := v_waited + 1;
    END IF;
  END LOOP;

  approved := v_approved;
  waited := v_waited;
  second_reads_needed := v_needed;
  truncated := v_cut OR (v_seen >= v_limit);
  RETURN NEXT;
END;
$fn$;

REVOKE ALL ON FUNCTION private.mm_decide_apply_book(uuid, uuid, integer, uuid) FROM PUBLIC, anon, authenticated;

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
  v_prev uuid := p_after;
  v_worked integer := 0;
  v_cut boolean := false;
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

  -- R3-11: a call keeps well inside the 30 s statement limit. Each approval writes ~0.26 s (car checks, history,
  -- catalogue), so three big books could pass 30 s. A call starts no new book after 10 s; inside a book
  -- private.mm_decide_apply_book stops at 20 s and says so (truncated), and the next call carries on with THAT book
  -- (its approved values are no longer drafts, so it always moves forward).
  -- A book already decided since its pages were last read (mm_decide_book_run) is passed over, so pressing Run again
  -- does not redo the books an earlier walk finished.
  FOR b IN
    SELECT d.manual_id, d.books_left
    FROM public.mm_draft_books(p_after, 50) d
    ORDER BY d.manual_id
  LOOP
    v_left := b.books_left::integer;
    EXIT WHEN v_worked >= v_limit;
    EXIT WHEN v_worked > 0 AND clock_timestamp() - now() > interval '10 seconds';

    IF EXISTS (
      SELECT 1
      FROM public.mm_decide_book_run br
      WHERE br.manual_id = b.manual_id
        AND br.decided_at >= COALESCE(
          (SELECT max(j.finished_at) FROM public.maintenance_manual_page_job j WHERE j.manual_id = b.manual_id),
          '-infinity'::timestamptz)
    ) THEN
      v_done := v_done + 1;
      v_prev := b.manual_id;
      v_last := b.manual_id;
      CONTINUE;
    END IF;

    v_worked := v_worked + 1;

    SELECT * INTO v_counts
    FROM private.mm_decide_apply_book(v_run, b.manual_id, p_row_limit, p_actor);

    v_approved := v_approved + COALESCE(v_counts.approved, 0);
    v_waited := v_waited + COALESCE(v_counts.waited, 0);
    v_needed := v_needed + COALESCE(v_counts.second_reads_needed, 0);

    -- Only when this call moved the book forward (approved something), so a book can never repeat for ever.
    IF COALESCE(v_counts.truncated, false) AND COALESCE(v_counts.approved, 0) > 0 THEN
      -- Stopped inside this book: the next call starts just before it. The zero uuid sorts before every book.
      v_cut := true;
      v_last := COALESCE(v_prev, '00000000-0000-0000-0000-000000000000'::uuid);
      EXIT;
    END IF;

    v_done := v_done + 1;
    v_prev := b.manual_id;
    v_last := b.manual_id;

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
  done := (books_left = 0 AND NOT v_cut);
  v_finish := done;

  -- The one run adds this call's counts (R3-01): the whole walk stays ONE undo. mm_decide_run_add raises if the run
  -- was undone or finished meanwhile; the caller then starts a new run next time.
  PERFORM public.mm_decide_run_add(v_run, v_approved, v_waited, 0, v_needed, NULL, v_finish);

  skipped := false;
  run_id := v_run;
  -- The screen stops when a call reports no book: a call that stopped inside a book still counts it as worked on.
  books_done := GREATEST(v_done, CASE WHEN v_cut THEN 1 ELSE 0 END);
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

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261203165412', 'mm_walk_time_budget') ON CONFLICT (version) DO NOTHING;

commit;

-- Check (both should say true):
select pg_get_functiondef('public.mm_decide_apply_books(uuid,uuid,integer,integer,uuid)'::regprocedure) like '%10 seconds%' as walk_budget,
       pg_get_functiondef('private.mm_decide_apply_book(uuid,uuid,integer,uuid)'::regprocedure) like '%20 seconds%' as book_budget;
