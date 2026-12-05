-- Paste into the Supabase SQL editor (GoRide, csfllzzastacofsvcdsc) RIGHT AFTER docs/manuals_step4b_bulbs_LIVE_apply.sql.
-- One block: all or nothing.
begin;

-- R3-12 (3 Dec): after R3-11 the walk passes over books already decided since their pages were last read. When the
-- RULE changes (step 4b: bulbs join the rule) those books must be decided again, or the new rule never reaches them.
-- A rule change is one row here; the walk only passes over books decided after the latest one.

CREATE TABLE IF NOT EXISTS public.mm_decide_rule_change (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  changed_at timestamptz NOT NULL DEFAULT now(),
  note text NOT NULL CHECK (length(btrim(note)) >= 3)
);
ALTER TABLE public.mm_decide_rule_change ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mm_decide_rule_change FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.mm_decide_rule_change TO service_role;
COMMENT ON TABLE public.mm_decide_rule_change IS 'One row each time the decide rule changes; the walk decides again every book decided before the latest row.';

INSERT INTO public.mm_decide_rule_change (note) VALUES ('Step 4b: bulbs join the rule (fixed lamp positions)');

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
        -- R3-12: and decided under TODAY's rule. When the rule changes (bulbs joined, step 4b), every book counts as
        -- not decided again, so the walk decides it under the new rule.
        AND br.decided_at >= COALESCE((SELECT max(rc.changed_at) FROM public.mm_decide_rule_change rc), '-infinity'::timestamptz)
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

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261203175757', 'mm_decide_rule_change') ON CONFLICT (version) DO NOTHING;

commit;

-- Check (should say true, 1):
select pg_get_functiondef('public.mm_decide_apply_books(uuid,uuid,integer,integer,uuid)'::regprocedure) like '%mm_decide_rule_change%' as walk_sees_rule_change,
       (select count(*) from public.mm_decide_rule_change) as rule_changes;
