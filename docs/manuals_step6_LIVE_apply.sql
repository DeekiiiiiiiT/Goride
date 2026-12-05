-- ============================================================================
-- Step 6 — "Roam runs itself + one health card" (docs/manuals-self-running-audit.md §5, "Step 6").
--
-- The owner's goal (3 Dec): "i should just upload a manual and my app can literally handle it". Until now two things
-- still needed a person: pressing **Run on everything waiting**, and asking someone "is everything good?".
--
-- Measured on live (4 Dec 17:26 UTC): 98 books marked "decide again" that nothing decides (oldest 16:44); 449 books
-- waiting for the owner / 115 checked; 4,486 pages read / 1,244 read with nothing found (28%, 556 books); 174 decide
-- runs in 24 h, 17 stopped early; no email service in the app.
--
--   * item 1 — THE WORKER DECIDES BY ITSELF. Every minute, after its page reads, the worker decides a few books with
--     the walk's own per-book decide (public.mm_decide_apply_book), so the ONE decide lock is shared with
--     "Run on everything waiting" and the two can never run together. The order is fixed below
--     (public.mm_decide_books_self): books another book asked for first (mm_decide_book_todo, Step 5c item 4), then
--     books decided under an older rule, oldest first. It starts at 3 books a minute (maintenance_manual_decide.ts,
--     DECIDE_SELF_BOOKS). DB LOAD: the walk's own measured cost is ~175 ms of database work per book (R3-06, 4 Dec),
--     so one worker run is at most 3 × 175 ms ≈ 0.5 s plus the small list query — and the decide lock means the two
--     never add up. Each book is ONE call capped at 200 values (mm_decide_apply_book's p_max_rows), so a 500-value
--     book is finished over three runs rather than in one 20 s statement. The live cost of
--     public.mm_decide_books_self(3) is measured with `SET track_functions='all'` +
--     pg_stat_get_xact_function_total_time in the same editor call (the recipe in §6 of the audit doc); raise the pace
--     only after that number is on the table.
--   * item 2 — ONE RUN PER UTC DAY. public.mm_decide_run_today answers with today's worker run ("Roam, 4 Dec"), making
--     it when there is none and closing yesterday's at midnight, so the run list and its
--     "Undo Roam's approvals from this run" stay short. A button press keeps its own run (source bulk / manual).
--   * item 3 — ONE HEALTH CARD. public.mm_health answers every number the card needs, read-only and under 2 s, so the
--     edge function adds nothing up. The card itself is Dominion → Vehicles → car library, above Roam's rule.
--   * item 4 — PAGES READ WITH NOTHING FOUND. A done page with 0 values whose own text prints figure words is read once
--     more by the other reader; if still empty it is listed on the book page as "maybe missed" with a Read again
--     button. The text test and the second read go through the SAME provider guards (daily / monthly cap) as every
--     other read. The measurement lands on the page job (`figure_words`), so the count is a fact, not a guess.
--   * item 5 — no decision changes here: mm_decide_classify is NOT touched, and NO mm_decide_rule_change row is added
--     (the decide rule did not change). The rule-change mechanism item 1 reads is the existing one.
--
-- Check file: supabase/tests/mm_step6_CHECK.sql (one transaction, rolled back). Paste copy with the logbook line:
-- docs/manuals_step6_LIVE_apply.sql.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. One decide run per UTC day for the worker (item 2)
-- ---------------------------------------------------------------------------
-- The worker's approvals join ONE run a day, so "Undo Roam's approvals from this run" is one row a day instead of the
-- 174 small rows the worker made in 24 h before this step. The first call of the day makes the run; every later call
-- finds it. A run left open at midnight is closed (a run belongs to the day it began on), and a run the owner undid is
-- never reused: the next call makes a fresh one for the rest of that day.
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
    AND d.started_at < v_day;

  SELECT d.id INTO v_id
  FROM public.mm_decide_run d
  WHERE d.mode = 'apply'
    AND d.source = 'worker'
    AND d.undone_at IS NULL
    AND d.finished_at IS NULL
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

COMMENT ON FUNCTION public.mm_decide_run_today(uuid) IS
  'Step 6 item 2: today''s worker decide run (UTC). Makes it when there is none, closes yesterday''s, and never reuses a run the owner undid. The label "Roam, 4 Dec" is built by the screen from started_at.';

REVOKE ALL ON FUNCTION public.mm_decide_run_today(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_run_today(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Which books the worker decides by itself, and in what order (item 1)
-- ---------------------------------------------------------------------------
-- The same book checks the walk uses: its pages have finished, it still holds a waiting value, and it is not rejected.
-- The order is the owner's: a book another book's change asked for comes first (marked "to decide", oldest ask first);
-- then the books decided under an older rule, the one decided longest ago first. A book whose pages still wait for a
-- SECOND READ is left out: that is the decide step's own work (it may spend a model call), so the light self-decide
-- never takes it and then sees it again a minute later.
--
-- p_limit NULL answers every due book (the health card's count and oldest); the worker always passes a number.
CREATE OR REPLACE FUNCTION public.mm_decide_books_self(p_limit integer DEFAULT 3)
RETURNS TABLE (manual_id uuid, why text, due_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  WITH pages AS (
    SELECT j.manual_id,
           max(j.finished_at) AS last_page,
           count(*) FILTER (WHERE j.status IN ('queued', 'reading')) AS open_jobs
    FROM public.maintenance_manual_page_job j
    GROUP BY j.manual_id
  ),
  decided AS (
    SELECT b.manual_id, max(b.decided_at) AS at
    FROM public.mm_decide_book_run b
    GROUP BY b.manual_id
  ),
  waiting AS (
    SELECT s.manual_id, count(*) AS drafts
    FROM public.maintenance_manual_spec_row s
    WHERE s.status = 'draft'
    GROUP BY s.manual_id
  ),
  marked AS (
    SELECT t.manual_id, min(t.wanted_at) AS wanted_at
    FROM public.mm_decide_book_todo t
    GROUP BY t.manual_id
  ),
  rule AS (
    SELECT max(rc.changed_at) AS at
    FROM public.mm_decide_rule_change rc
  ),
  due AS (
    -- Another book of the same market changed a value for one of this book's cars (Step 5c item 4).
    SELECT m.id AS manual_id,
           'marked'::text AS why,
           mk.wanted_at AS due_at,
           0 AS priority,
           mk.wanted_at AS order_at
    FROM public.maintenance_manual m
    JOIN marked mk ON mk.manual_id = m.id
    JOIN pages p ON p.manual_id = m.id
    JOIN waiting w ON w.manual_id = m.id
    WHERE m.status <> 'rejected'
      AND p.open_jobs = 0
    UNION ALL
    -- Decided under an older rule (or never decided since its pages finished): the walk would decide it again.
    SELECT m.id,
           'older_rule'::text,
           r.at,
           1,
           COALESCE(d.at, p.last_page)
    FROM public.maintenance_manual m
    JOIN pages p ON p.manual_id = m.id
    JOIN waiting w ON w.manual_id = m.id
    LEFT JOIN decided d ON d.manual_id = m.id
    CROSS JOIN rule r
    WHERE m.status <> 'rejected'
      AND p.open_jobs = 0
      AND p.last_page IS NOT NULL
      AND COALESCE(d.at, '-infinity'::timestamptz) < COALESCE(r.at, '-infinity'::timestamptz)
      AND NOT EXISTS (SELECT 1 FROM marked mk2 WHERE mk2.manual_id = m.id)
      AND NOT EXISTS (
        SELECT 1 FROM public.mm_second_read_book q
        WHERE q.manual_id = m.id AND q.needed > 0
      )
  )
  SELECT d.manual_id, d.why, d.due_at
  FROM due d
  ORDER BY d.priority, d.order_at, d.manual_id
  LIMIT CASE WHEN p_limit IS NULL THEN NULL ELSE GREATEST(1, LEAST(p_limit, 50)) END;
$fn$;

COMMENT ON FUNCTION public.mm_decide_books_self(integer) IS
  'Step 6 item 1: the books the worker decides by itself. Marked "to decide" first (oldest ask first), then books decided under an older rule (the one decided longest ago first). Books whose pages still wait for a second read are left to the decide step.';

REVOKE ALL ON FUNCTION public.mm_decide_books_self(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_books_self(integer) TO service_role;

-- One book the worker decided by itself is "decided": recorded like the walk records it, and its "to decide" mark is
-- cleared. Called only for a book the call saw whole (a truncated book is carried on next time).
CREATE OR REPLACE FUNCTION public.mm_decide_book_done(
  p_run_id uuid,
  p_manual_id uuid,
  p_approved integer DEFAULT 0,
  p_waited integer DEFAULT 0
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  INSERT INTO public.mm_decide_book_run (run_id, manual_id, approved, waited, second_reads_needed, decided_at)
  VALUES (p_run_id, p_manual_id, GREATEST(0, COALESCE(p_approved, 0)), GREATEST(0, COALESCE(p_waited, 0)), 0, now())
  ON CONFLICT (run_id, manual_id) DO UPDATE
  SET decided_at = now(),
      approved = EXCLUDED.approved,
      waited = EXCLUDED.waited,
      second_reads_needed = 0;

  DELETE FROM public.mm_decide_book_todo t WHERE t.manual_id = p_manual_id;
END;
$fn$;

COMMENT ON FUNCTION public.mm_decide_book_done(uuid, uuid, integer, integer) IS
  'Step 6 item 1: records a book as decided by the worker (same row the walk writes) and clears its "to decide" mark.';

REVOKE ALL ON FUNCTION public.mm_decide_book_done(uuid, uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_book_done(uuid, uuid, integer, integer) TO service_role;

-- The decide step already runs the worker (new uploads and second reads); it makes the same record, so a book it
-- decided is never re-decided by the self-decide a minute later.
CREATE OR REPLACE FUNCTION public.mm_decide_book_mark(
  p_run_id uuid,
  p_manual_id uuid,
  p_approved integer DEFAULT 0,
  p_waited integer DEFAULT 0,
  p_second_reads_needed integer DEFAULT 0
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  INSERT INTO public.mm_decide_book_run (run_id, manual_id, approved, waited, second_reads_needed, decided_at)
  VALUES (p_run_id, p_manual_id, GREATEST(0, COALESCE(p_approved, 0)), GREATEST(0, COALESCE(p_waited, 0)),
          GREATEST(0, COALESCE(p_second_reads_needed, 0)), now())
  ON CONFLICT (run_id, manual_id) DO UPDATE
  SET decided_at = now(),
      approved = EXCLUDED.approved,
      waited = EXCLUDED.waited,
      second_reads_needed = EXCLUDED.second_reads_needed;

  DELETE FROM public.mm_decide_book_todo t WHERE t.manual_id = p_manual_id;
END;
$fn$;

COMMENT ON FUNCTION public.mm_decide_book_mark(uuid, uuid, integer, integer, integer) IS
  'Step 6 item 1: the decide step''s own record of a decided book (it may still need a second read; that list is kept by the decide itself). Clears the book''s "to decide" mark.';

REVOKE ALL ON FUNCTION public.mm_decide_book_mark(uuid, uuid, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_book_mark(uuid, uuid, integer, integer, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. The worker's heartbeat: "it ran at X, and it stopped because Y" (item 3)
-- ---------------------------------------------------------------------------
-- One row, written at the end of every worker run. The health card needs one fact it never had: when the reading
-- worker last finished, and in what state. Reading it is one row, never a log sum.
CREATE TABLE IF NOT EXISTS public.mm_worker_heartbeat (
  id integer PRIMARY KEY,
  ran_at timestamptz,
  stopped text,
  pages_read integer NOT NULL DEFAULT 0,
  pages_failed integer NOT NULL DEFAULT 0,
  CONSTRAINT mm_worker_heartbeat_one_row CHECK (id = 1)
);

COMMENT ON TABLE public.mm_worker_heartbeat IS
  'Step 6 item 3: the reading worker''s last finished run (one row). ran_at = when it finished; stopped = the code it stopped on ("budget", "time", "storage") or NULL when it finished its work.';

INSERT INTO public.mm_worker_heartbeat (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.mm_worker_heartbeat ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mm_worker_heartbeat FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.mm_worker_heartbeat TO service_role;

CREATE OR REPLACE FUNCTION public.mm_worker_beat(
  p_stopped text DEFAULT NULL::text,
  p_pages_read integer DEFAULT 0,
  p_pages_failed integer DEFAULT 0
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $fn$
  INSERT INTO public.mm_worker_heartbeat (id, ran_at, stopped, pages_read, pages_failed)
  VALUES (1, now(), NULLIF(btrim(COALESCE(p_stopped, '')), ''), GREATEST(0, COALESCE(p_pages_read, 0)),
          GREATEST(0, COALESCE(p_pages_failed, 0)))
  ON CONFLICT (id) DO UPDATE
  SET ran_at = EXCLUDED.ran_at,
      stopped = EXCLUDED.stopped,
      pages_read = EXCLUDED.pages_read,
      pages_failed = EXCLUDED.pages_failed;
$fn$;

COMMENT ON FUNCTION public.mm_worker_beat(text, integer, integer) IS
  'Step 6 item 3: the worker says it finished a run, and how. One row; nothing to sum.';

REVOKE ALL ON FUNCTION public.mm_worker_beat(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_worker_beat(text, integer, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 4. What today's second reads cost (item 3's spend line, item 4's cap)
-- ---------------------------------------------------------------------------
-- The provider's own usage log is per provider and per day, not per purpose, and summing its rows on every card load
-- would be the "sum rows in the edge function" the ledger rules forbid. So every read the decide step pays for a
-- second time adds its own small figure here: pages × the reader's price per page (manualPageReadCostUSD, the same
-- estimate the provider log uses). One upsert per page, one row per provider per day.
CREATE TABLE IF NOT EXISTS public.mm_second_read_spend (
  day date NOT NULL,
  provider text NOT NULL,
  pages integer NOT NULL DEFAULT 0,
  usd numeric NOT NULL DEFAULT 0,
  PRIMARY KEY (day, provider)
);

COMMENT ON TABLE public.mm_second_read_spend IS
  'Step 6 items 3-4: what the second reads cost, per UTC day and reader (pages × the reader''s price per page). The health card compares it with the day''s budget cap; it is never a sum of provider rows.';

ALTER TABLE public.mm_second_read_spend ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mm_second_read_spend FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.mm_second_read_spend TO service_role;

CREATE OR REPLACE FUNCTION public.mm_second_read_spend_add(
  p_provider text,
  p_usd numeric,
  p_pages integer DEFAULT 1
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_provider text := lower(btrim(COALESCE(p_provider, '')));
BEGIN
  IF v_provider = '' THEN
    RETURN;
  END IF;
  INSERT INTO public.mm_second_read_spend AS s (day, provider, pages, usd)
  VALUES ((now() AT TIME ZONE 'UTC')::date, v_provider, GREATEST(0, COALESCE(p_pages, 1)),
          GREATEST(0, COALESCE(p_usd, 0)))
  ON CONFLICT (day, provider) DO UPDATE
  SET pages = s.pages + EXCLUDED.pages,
      usd = s.usd + EXCLUDED.usd;
END;
$fn$;

COMMENT ON FUNCTION public.mm_second_read_spend_add(text, numeric, integer) IS
  'Step 6: one page read a second time adds its cost to today''s (UTC) figure for that reader.';

REVOKE ALL ON FUNCTION public.mm_second_read_spend_add(text, numeric, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_second_read_spend_add(text, numeric, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 5. Pages read with nothing found (item 4)
-- ---------------------------------------------------------------------------
-- A page read fine but with 0 values may have been missed. The page's own text decides whether that is plausible:
-- a text with no figure word at all (a drawing, a blank page, a table of contents) is not a miss. The measurement and
-- the one second read are recorded on the page job, so the count on the card is a fact and a page is read twice once.
ALTER TABLE public.maintenance_manual_page_job
  ADD COLUMN IF NOT EXISTS figure_words boolean,
  ADD COLUMN IF NOT EXISTS empty_reread_at timestamptz,
  ADD COLUMN IF NOT EXISTS empty_reread_reader text;

COMMENT ON COLUMN public.maintenance_manual_page_job.figure_words IS
  'Step 6 item 4: TRUE when the page''s own text prints a figure word (capacity, L, kPa, W, SAE, a bulb code…). NULL = not measured yet; FALSE = measured and it prints none (a drawing or a blank page: not a miss).';
COMMENT ON COLUMN public.maintenance_manual_page_job.empty_reread_at IS
  'Step 6 item 4: when the other reader read this empty page once more. One attempt per page; NULL = not tried yet.';
COMMENT ON COLUMN public.maintenance_manual_page_job.empty_reread_reader IS
  'Step 6 item 4: which reader made that second attempt.';

-- The measurement. Only a page that is really empty is measured, so an old page that was re-read since can never be
-- marked as a miss.
CREATE OR REPLACE FUNCTION public.mm_page_empty_measure(p_job_id uuid, p_figure_words boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_rows integer;
BEGIN
  UPDATE public.maintenance_manual_page_job j
  SET figure_words = p_figure_words
  WHERE j.id = p_job_id
    AND j.status = 'done'
    AND COALESCE(j.rows_found, 0) = 0
    AND j.figure_words IS DISTINCT FROM p_figure_words;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$fn$;

COMMENT ON FUNCTION public.mm_page_empty_measure(uuid, boolean) IS
  'Step 6 item 4: records whether an empty page''s own text prints a figure word.';

REVOKE ALL ON FUNCTION public.mm_page_empty_measure(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_page_empty_measure(uuid, boolean) TO service_role;

-- The attempt is recorded BEFORE the read, so a page that fails to read is never paid for twice: one attempt per page.
CREATE OR REPLACE FUNCTION public.mm_page_empty_reread(p_job_id uuid, p_reader text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_rows integer;
BEGIN
  UPDATE public.maintenance_manual_page_job j
  SET empty_reread_at = now(),
      empty_reread_reader = NULLIF(lower(btrim(COALESCE(p_reader, ''))), '')
  WHERE j.id = p_job_id
    AND j.status = 'done'
    AND COALESCE(j.rows_found, 0) = 0
    AND j.empty_reread_at IS NULL;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$fn$;

COMMENT ON FUNCTION public.mm_page_empty_reread(uuid, text) IS
  'Step 6 item 4: marks the one second read of an empty page (before it is read, so a failure is never retried forever).';

REVOKE ALL ON FUNCTION public.mm_page_empty_reread(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_page_empty_reread(uuid, text) TO service_role;

-- The pages the worker still has to measure (its own text: no model call).
CREATE OR REPLACE FUNCTION public.mm_empty_pages_unmeasured(p_limit integer DEFAULT 40)
RETURNS SETOF public.maintenance_manual_page_job
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT j.*
  FROM public.maintenance_manual_page_job j
  JOIN public.maintenance_manual m ON m.id = j.manual_id
  WHERE j.status = 'done'
    AND COALESCE(j.rows_found, 0) = 0
    AND j.figure_words IS NULL
    AND m.status <> 'rejected'
    AND COALESCE(m.doc_type, 'schedule') <> 'navigation'
  ORDER BY j.manual_id, j.page_no
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 40), 200));
$fn$;

COMMENT ON FUNCTION public.mm_empty_pages_unmeasured(integer) IS
  'Step 6 item 4: empty pages whose own text has not been checked for figure words yet.';

REVOKE ALL ON FUNCTION public.mm_empty_pages_unmeasured(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_empty_pages_unmeasured(integer) TO service_role;

-- The pages that print figure words and have not been read a second time yet.
CREATE OR REPLACE FUNCTION public.mm_empty_pages_to_reread(p_limit integer DEFAULT 2)
RETURNS SETOF public.maintenance_manual_page_job
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT j.*
  FROM public.maintenance_manual_page_job j
  JOIN public.maintenance_manual m ON m.id = j.manual_id
  WHERE j.status = 'done'
    AND COALESCE(j.rows_found, 0) = 0
    AND j.figure_words IS TRUE
    AND j.empty_reread_at IS NULL
    AND m.status <> 'rejected'
    AND COALESCE(m.doc_type, 'schedule') <> 'navigation'
  ORDER BY j.manual_id, j.page_no
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 2), 20));
$fn$;

COMMENT ON FUNCTION public.mm_empty_pages_to_reread(integer) IS
  'Step 6 item 4: empty pages that print figure words and have not been read once more by the other reader.';

REVOKE ALL ON FUNCTION public.mm_empty_pages_to_reread(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_empty_pages_to_reread(integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 6. The count's last answer, so the card can name the top reasons without counting again (item 3)
-- ---------------------------------------------------------------------------
-- Counting the reasons over every waiting value takes seconds (measured 6.5-6.9 s per 200 values on 4 Dec), so the
-- card never counts. "Count again" saves its finished answer here, and the card reads the last one (with its time).
CREATE TABLE IF NOT EXISTS public.mm_decide_count (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  counted_at timestamptz NOT NULL DEFAULT now(),
  counted_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  rows_counted integer NOT NULL DEFAULT 0,
  would_approve integer NOT NULL DEFAULT 0,
  waiting integer NOT NULL DEFAULT 0,
  set_aside integer NOT NULL DEFAULT 0,
  by_code jsonb NOT NULL DEFAULT '{}'::jsonb
);

COMMENT ON TABLE public.mm_decide_count IS
  'Step 6 item 3: the last finished "Count again" answer (how many values wait and why), so the health card needs no count of its own. Kept to the newest 20.';

CREATE INDEX IF NOT EXISTS mm_decide_count_at_idx ON public.mm_decide_count (counted_at DESC);

ALTER TABLE public.mm_decide_count ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mm_decide_count FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.mm_decide_count TO service_role;

CREATE OR REPLACE FUNCTION public.mm_decide_count_save(
  p_rows integer,
  p_would_approve integer,
  p_waiting integer,
  p_set_aside integer,
  p_by_code jsonb,
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.mm_decide_count
    (counted_by, rows_counted, would_approve, waiting, set_aside, by_code)
  VALUES (p_actor, GREATEST(0, COALESCE(p_rows, 0)), GREATEST(0, COALESCE(p_would_approve, 0)),
          GREATEST(0, COALESCE(p_waiting, 0)), GREATEST(0, COALESCE(p_set_aside, 0)),
          COALESCE(p_by_code, '{}'::jsonb))
  RETURNING id INTO v_id;

  DELETE FROM public.mm_decide_count c
  WHERE c.id NOT IN (
    SELECT n.id FROM public.mm_decide_count n ORDER BY n.counted_at DESC, n.id LIMIT 20
  );

  RETURN v_id;
END;
$fn$;

COMMENT ON FUNCTION public.mm_decide_count_save(integer, integer, integer, integer, jsonb, uuid) IS
  'Step 6 item 3: saves one finished count (its totals and the reason codes), keeping the newest 20.';

REVOKE ALL ON FUNCTION public.mm_decide_count_save(integer, integer, integer, integer, jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_count_save(integer, integer, integer, integer, jsonb, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. The one health answer the card reads (item 3)
-- ---------------------------------------------------------------------------
-- Every number the card shows, in one read-only call: no count of spec rows, no walk, no model. STABLE, so Postgres
-- refuses any write in it. It is the card's single source: the edge function passes it on and adds nothing up.
CREATE OR REPLACE FUNCTION public.mm_health()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  WITH books AS (
    SELECT count(*) FILTER (WHERE m.status = 'waiting_check') AS waiting,
           count(*) FILTER (WHERE m.status = 'checked') AS checked,
           count(*) FILTER (WHERE m.status = 'reading') AS reading
    FROM public.maintenance_manual m
    WHERE m.status <> 'rejected'
  ),
  to_decide AS (
    SELECT count(*) AS n,
           min(b.due_at) AS oldest_at,
           count(*) FILTER (WHERE b.why = 'marked') AS marked,
           count(*) FILTER (WHERE b.why = 'older_rule') AS older_rule
    FROM public.mm_decide_books_self(NULL) b
  ),
  page_counts AS (
    SELECT count(*) FILTER (WHERE j.status = 'failed') AS failed,
           count(*) FILTER (WHERE j.status = 'reading'
                              AND COALESCE(j.started_at, j.lease_until) < now() - interval '30 minutes') AS stuck,
           count(*) FILTER (WHERE j.status = 'queued') AS queued,
           count(*) FILTER (WHERE j.status = 'done' AND COALESCE(j.rows_found, 0) = 0) AS empty,
           count(*) FILTER (WHERE j.status = 'done' AND COALESCE(j.rows_found, 0) = 0
                              AND j.figure_words IS TRUE) AS empty_words,
           count(*) FILTER (WHERE j.status = 'done' AND COALESCE(j.rows_found, 0) = 0
                              AND j.figure_words IS TRUE AND j.empty_reread_at IS NOT NULL) AS maybe_missed
    FROM public.maintenance_manual_page_job j
    JOIN public.maintenance_manual m ON m.id = j.manual_id
    WHERE m.status <> 'rejected'
  ),
  failed_books AS (
    SELECT COALESCE(jsonb_agg(jsonb_build_object('manual_id', f.manual_id, 'title', f.title, 'pages', f.pages)
                              ORDER BY f.pages DESC), '[]'::jsonb) AS list
    FROM (
      SELECT j.manual_id, m.title, count(*) AS pages
      FROM public.maintenance_manual_page_job j
      JOIN public.maintenance_manual m ON m.id = j.manual_id
      WHERE j.status = 'failed' AND m.status <> 'rejected'
      GROUP BY j.manual_id, m.title
      ORDER BY count(*) DESC, j.manual_id
      LIMIT 3
    ) f
  ),
  stuck_books AS (
    SELECT COALESCE(jsonb_agg(jsonb_build_object('manual_id', f.manual_id, 'title', f.title, 'pages', f.pages)
                              ORDER BY f.pages DESC), '[]'::jsonb) AS list
    FROM (
      SELECT j.manual_id, m.title, count(*) AS pages
      FROM public.maintenance_manual_page_job j
      JOIN public.maintenance_manual m ON m.id = j.manual_id
      WHERE j.status = 'reading'
        AND COALESCE(j.started_at, j.lease_until) < now() - interval '30 minutes'
        AND m.status <> 'rejected'
      GROUP BY j.manual_id, m.title
      ORDER BY count(*) DESC, j.manual_id
      LIMIT 3
    ) f
  ),
  beat AS (
    SELECT h.ran_at, h.stopped FROM public.mm_worker_heartbeat h WHERE h.id = 1
  ),
  last_run AS (
    SELECT d.id, d.source, d.started_at, d.finished_at, d.stopped, d.approved, d.waited, d.undone_at
    FROM public.mm_decide_run d
    WHERE d.mode = 'apply'
    ORDER BY d.started_at DESC
    LIMIT 1
  ),
  stalled AS (
    SELECT count(*) AS n FROM public.maintenance_manual_car_match q WHERE q.attempts >= 5
  ),
  caps AS (
    SELECT split_part(k.key, ':', 2) AS provider,
           NULLIF(k.value ->> 'dailyBudgetUSD', '')::numeric AS cap,
           COALESCE((k.value ->> 'hardStop')::boolean, true) AS hard_stop
    FROM public.kv_store_37f42386 k
    WHERE k.key IN ('api_budget:gemini', 'api_budget:deepseek')
  ),
  spend AS (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'provider', s.provider,
             'pages', s.pages,
             'usd', round(s.usd, 4),
             'cap_usd', CASE WHEN s.cap IS NULL OR s.cap <= 0 THEN NULL ELSE s.cap END,
             'hard_stop', COALESCE(s.hard_stop, false)
           ) ORDER BY s.usd DESC, s.provider), '[]'::jsonb) AS list
    FROM (
      SELECT u.provider, u.pages, u.usd, c.cap, c.hard_stop
      FROM public.mm_second_read_spend u
      LEFT JOIN caps c ON c.provider = u.provider
      WHERE u.day = (now() AT TIME ZONE 'UTC')::date
    ) s
  ),
  cnt AS (
    SELECT c.counted_at,
           c.rows_counted,
           c.would_approve,
           c.waiting,
           c.set_aside,
           COALESCE((
             SELECT jsonb_agg(jsonb_build_object('code', t.code, 'values', t.n) ORDER BY t.n DESC)
             FROM (
               SELECT e.key AS code, (e.value::numeric) AS n
               FROM jsonb_each_text(c.by_code) e
               ORDER BY (e.value::numeric) DESC
               LIMIT 3
             ) t
           ), '[]'::jsonb) AS top
    FROM public.mm_decide_count c
    ORDER BY c.counted_at DESC, c.id
    LIMIT 1
  )
  SELECT jsonb_build_object(
    'generated_at', now(),
    'books', jsonb_build_object(
      'waiting', COALESCE((SELECT b.waiting FROM books b), 0),
      'checked', COALESCE((SELECT b.checked FROM books b), 0),
      'reading', COALESCE((SELECT b.reading FROM books b), 0)
    ),
    'to_decide', jsonb_build_object(
      'count', COALESCE((SELECT t.n FROM to_decide t), 0),
      'oldest_at', (SELECT t.oldest_at FROM to_decide t),
      'marked', COALESCE((SELECT t.marked FROM to_decide t), 0),
      'older_rule', COALESCE((SELECT t.older_rule FROM to_decide t), 0)
    ),
    'pages', jsonb_build_object(
      'failed', COALESCE((SELECT p.failed FROM page_counts p), 0),
      'stuck', COALESCE((SELECT p.stuck FROM page_counts p), 0),
      'queued', COALESCE((SELECT p.queued FROM page_counts p), 0),
      'empty', COALESCE((SELECT p.empty FROM page_counts p), 0),
      'empty_with_figure_words', COALESCE((SELECT p.empty_words FROM page_counts p), 0),
      'maybe_missed', COALESCE((SELECT p.maybe_missed FROM page_counts p), 0),
      'failed_books', (SELECT f.list FROM failed_books f),
      'stuck_books', (SELECT f.list FROM stuck_books f)
    ),
    'worker', jsonb_build_object(
      'last_ran_at', (SELECT b.ran_at FROM beat b),
      'stopped', (SELECT b.stopped FROM beat b)
    ),
    'last_run', (
      SELECT jsonb_build_object(
        'id', r.id, 'source', r.source, 'started_at', r.started_at, 'finished_at', r.finished_at,
        'stopped', r.stopped, 'approved', r.approved, 'waited', r.waited, 'undone_at', r.undone_at)
      FROM last_run r
    ),
    'car_match_stalled', COALESCE((SELECT s.n FROM stalled s), 0),
    'second_read', (SELECT s.list FROM spend s),
    'count', (
      SELECT jsonb_build_object(
        'at', c.counted_at, 'rows', c.rows_counted, 'would_approve', c.would_approve,
        'waiting', c.waiting, 'set_aside', c.set_aside, 'top', c.top)
      FROM cnt c
    )
  );
$fn$;

COMMENT ON FUNCTION public.mm_health() IS
  'Step 6 item 3: every number the car library''s health card shows, in one read-only answer. No row sums anywhere else, no walk, no model call.';

REVOKE ALL ON FUNCTION public.mm_health() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_health() TO service_role;

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- The logbook line. It goes ONLY in this paste copy, never in the migration file: the CLI records each version
-- itself, and a duplicate key breaks CI's replay.
-- ---------------------------------------------------------------------------
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261204173301', 'mm_step6_runs_itself') ON CONFLICT (version) DO NOTHING;