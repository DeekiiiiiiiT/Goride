-- Step E LIVE apply (paste this whole file into the Supabase SQL editor), 5 Dec 2026.
-- Version: 20261205180408  Name: mm_waiting_stepe_versions
-- The editor never records the migration, so the last line writes the logbook row. Paste it as it is, once.
--
-- What it does (docs/manuals-waiting-to-zero-plan.md �2 E-1 / W-14):
--   * adds maintenance_manual.version_rows_checked_at and version_rows_found (the stamp that stops a re-read);
--   * adds the paced list public.mm_version_books_to_check (the books whose version page has not been read yet);
--   * adds public.mm_version_rows_save (the one write: a version page's rows with their own page) and
--     public.mm_version_rows_checked (the stamp);
--   * adds public.mm_hard_to_read (the values whose reads still differ after the third read).
-- Nothing reads a page, writes a catalogue value or approves anything: the edge does that, and every car still goes
-- through the existing Step B / D adder.
-- Step E (docs/manuals-waiting-to-zero-plan.md §2 E-1 / W-14), 5 Dec 2026.
--
-- E-1 — each book's version page is read ONCE, which is what lets Step D's car adder (D-5) work.
--   The adder reads the book's own 型式 / version rows (`maintenance_manual.type_codes`), but only ONE live book holds
--   any: the rows are saved when a specifications page is read, and most books were read before Step D asked for them.
--   This file adds the bookkeeping the paced pass needs, in the existing shape:
--     * a book's stamp — WHEN its version page was looked for, and HOW MANY rows that read found — so a book that
--       prints no version table is never paid for twice, and the walk resumes where it stopped;
--     * the paced list of books still to look at (a few a call) with the pages the book already marks as
--       specification pages, so a scanned book has a page to read even when its text layer is empty;
--     * the ONE write the pass makes (`mm_version_rows_save`, the same saver Step D uses, so the row shape and the
--       page each row keeps never drift) and the stamp (`mm_version_rows_checked`);
--     * the "Hard to read" list (E-2 / W-14): the values whose reads still differ after the third read, decided by
--       the SAME rule the worker uses (`mm_decide_classify`), never a second copy of the rule.
--   Nothing here reads a page, writes a catalogue value or approves anything: the edge does the reading, and every
--   car a version row adds still goes through the Step B / D adder (`mm_add_missing_cars_from_book`), which stamps
--   `added_from_manual_id` + `added_from_page` — Dominion already shows those as "added from book, page N".

-- ---------------------------------------------------------------------------
-- 1. The book's stamp: checked once, and how many version rows it printed
-- ---------------------------------------------------------------------------
ALTER TABLE public.maintenance_manual
  ADD COLUMN IF NOT EXISTS version_rows_checked_at timestamptz;
ALTER TABLE public.maintenance_manual
  ADD COLUMN IF NOT EXISTS version_rows_found integer;
-- Claude go-live review: a book whose version page could not be read is tried again, but only 3 times. Without this
-- one unreadable book (the first in id order) is picked every minute for ever and the walk never reaches the rest.
ALTER TABLE public.maintenance_manual
  ADD COLUMN IF NOT EXISTS version_rows_tries integer NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.maintenance_manual.version_rows_checked_at IS
  'Step E (E-1): when the book''s version / specifications page was looked for and read. A book with this stamp is never read for version rows again (0 rows means the book prints no version table).';
COMMENT ON COLUMN public.maintenance_manual.version_rows_tries IS
  'Step E (E-1): how many version-page reads of this book failed (nothing read, or the rows not saved). After 3 the book leaves the paced list unstamped, so the walk moves on.';
COMMENT ON COLUMN public.maintenance_manual.version_rows_found IS
  'Step E (E-1): how many 型式 / version rows that one read left on the book. 0 = the book prints no version table; null = not looked at yet.';

-- The paced list and the "Hard to read" list both look for a book with no saved version rows.
CREATE INDEX IF NOT EXISTS maintenance_manual_version_pending_idx
  ON public.maintenance_manual (id)
  WHERE version_rows_checked_at IS NULL;

-- ---------------------------------------------------------------------------
-- 2. The pages a book already marks as its specification pages
-- ---------------------------------------------------------------------------
-- The browser saves the book's own facts at upload (`maintenance_manual.identified`): `facts.specs_pages.value` is the
-- list of specification PDF pages, and the identify answer's `pages` carries the reason each page was suggested. A
-- scanned book has no text layer, so this is the only way the pass finds a version page to read on it. Null, "", 0 and
-- pages outside the book are dropped here, so the caller never asks for a page that cannot exist.
CREATE OR REPLACE FUNCTION private.mm_spec_pages_of_book(
  p_identified jsonb,
  p_page_count integer
)
RETURNS integer[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $fn$
  WITH raw AS (
    SELECT jsonb_array_elements_text(COALESCE(p_identified #> '{facts,specs_pages,value}', '[]'::jsonb)) AS t
    UNION ALL
    SELECT e ->> 'pdf_page'
    FROM jsonb_array_elements(COALESCE(p_identified #> '{answer,pages}', '[]'::jsonb)) e
    WHERE COALESCE(e ->> 'reason', '') ~* 'spec|諸元|仕様|型式'
  ), pages AS (
    SELECT NULLIF(regexp_replace(COALESCE(t, ''), '[^0-9]', '', 'g'), '')::integer AS page
    FROM raw
  )
  SELECT COALESCE(array_agg(DISTINCT p.page ORDER BY p.page), ARRAY[]::integer[])
  FROM pages p
  WHERE p.page IS NOT NULL
    AND p.page >= 1
    AND (p_page_count IS NULL OR p.page <= p_page_count);
$fn$;

COMMENT ON FUNCTION private.mm_spec_pages_of_book(jsonb, integer) IS
  'Step E (E-1): the PDF pages a book already marks as its specification pages (the browser''s specs_pages fact, plus every suggested page whose reason says specification), cleaned to real pages of the book. Empty = the book marks none.';

-- ---------------------------------------------------------------------------
-- 3. The paced list: the books whose version page has not been looked for yet
-- ---------------------------------------------------------------------------
-- One book, or a few, per call: the pass never walks the library in one statement. A book that already holds version
-- rows needs no read (it has what the adder needs), and a book already stamped is done — whether its read found rows or
-- found nothing. `books_left` counts every book this call still has to reach, this call's own books included.
CREATE OR REPLACE FUNCTION public.mm_version_books_to_check(
  p_limit integer DEFAULT 1,
  p_after uuid DEFAULT NULL,
  p_make text DEFAULT NULL,
  p_manual_id uuid DEFAULT NULL
)
RETURNS TABLE (
  manual_id uuid,
  title text,
  make text,
  model text,
  market text,
  doc_type text,
  file_key text,
  page_count integer,
  page_from integer,
  page_offset integer,
  book_pages integer[],
  spec_pages integer[],
  books_left bigint,
  evidence_pages integer[]
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  WITH due AS (
    SELECT m.id,
           m.title,
           m.make,
           m.model,
           m.market,
           m.doc_type,
           m.file_key,
           m.page_count,
           m.page_from,
           m.page_offset,
           COALESCE(m.pages, ARRAY[]::integer[]) AS book_pages,
           private.mm_spec_pages_of_book(m.identified, m.page_count) AS spec_pages
    FROM public.maintenance_manual m
    WHERE m.version_rows_checked_at IS NULL
      AND COALESCE(m.version_rows_tries, 0) < 3
      -- A book that already holds version rows has what the adder needs: no read, no stamp.
      AND COALESCE(jsonb_array_length(
            CASE WHEN jsonb_typeof(m.type_codes) = 'array' THEN m.type_codes ELSE '[]'::jsonb END), 0) = 0
      -- Read books only: a book still being read has no facts yet and is reached after its pages.
      AND m.status IN ('waiting_check', 'checked')
      AND m.doc_type IN ('owners_manual', 'schedule')
      AND m.page_count >= 1
      AND (p_after IS NULL OR m.id > p_after)
      AND (p_make IS NULL OR upper(btrim(COALESCE(m.make, ''))) = upper(btrim(COALESCE(p_make, ''))))
      AND (p_manual_id IS NULL OR m.id = p_manual_id)
  )
  SELECT d.id,
         d.title,
         d.make,
         d.model,
         d.market,
         d.doc_type,
         d.file_key,
         d.page_count,
         d.page_from,
         d.page_offset,
         d.book_pages,
         d.spec_pages,
         (SELECT count(*) FROM due) AS books_left,
         -- Claude review R-E4: the pages the book's own capacity / tyre / fuel figures were read from. A Japanese
         -- book's 主要諸元 table sits in the same 仕様 section, usually at the back, so these pages (and their
         -- neighbours) are where its version table is; the front of the book alone would miss it and stamp the book
         -- "prints none" for good.
         ARRAY(
           SELECT DISTINCT s.evidence_page
           FROM public.maintenance_manual_spec_row s
           WHERE s.manual_id = d.id
             AND s.kind IN ('fluid', 'tyre', 'fuel', 'battery')
             AND s.evidence_page IS NOT NULL
             AND s.evidence_page >= 1
           ORDER BY s.evidence_page
         ) AS evidence_pages
  FROM due d
  ORDER BY d.id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 1), 10));
$fn$;

COMMENT ON FUNCTION public.mm_version_books_to_check(integer, uuid, text, uuid) IS
  'Step E (E-1): the next books (a few a call, id order after the cursor) whose version / specifications page has not been looked for yet, with the pages the book lists and the specification pages it already marks. Never returns a stamped book or one that already holds version rows.';

REVOKE ALL ON FUNCTION public.mm_version_books_to_check(integer, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_version_books_to_check(integer, uuid, text, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 4. The one write: the rows a version page printed, with their page
-- ---------------------------------------------------------------------------
-- The shape is Step D's own (`maintenance_manual_type_codes_save`: code, engine, engine size in cc, drive, gearbox,
-- fuel, page). Nothing about a car is written here: the pass runs the Step B / D adder afterwards, so a version row
-- only ever PROVES a car through the rule that already exists.
CREATE OR REPLACE FUNCTION public.mm_version_rows_save(
  p_manual_id uuid,
  p_page integer,
  p_rows jsonb
)
RETURNS TABLE (rows_added integer, rows_kept integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_added integer;
  v_kept integer;
BEGIN
  v_added := public.maintenance_manual_type_codes_save(
    p_manual_id,
    GREATEST(1, COALESCE(p_page, 1)),
    CASE WHEN jsonb_typeof(COALESCE(p_rows, '[]'::jsonb)) = 'array' THEN COALESCE(p_rows, '[]'::jsonb) ELSE '[]'::jsonb END);

  SELECT COALESCE(jsonb_array_length(
           CASE WHEN jsonb_typeof(m.type_codes) = 'array' THEN m.type_codes ELSE '[]'::jsonb END), 0)
  INTO v_kept
  FROM public.maintenance_manual m
  WHERE m.id = p_manual_id;

  rows_added := COALESCE(v_added, 0);
  rows_kept := COALESCE(v_kept, 0);
  RETURN NEXT;
END;
$fn$;

COMMENT ON FUNCTION public.mm_version_rows_save(uuid, integer, jsonb) IS
  'Step E (E-1): save the 型式 / version rows ONE version page printed on the book (each with its own PDF page), through Step D''s own saver. Returns how many rows were new and how many the book now holds. Writes no car and no value.';

REVOKE ALL ON FUNCTION public.mm_version_rows_save(uuid, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_version_rows_save(uuid, integer, jsonb) TO service_role;

-- ---------------------------------------------------------------------------
-- 5. The stamp: this book's version page has been looked for
-- ---------------------------------------------------------------------------
-- The stamp is written whether the book printed a version table or nothing at all: that is what stops a book that
-- prints none from being paid for on every run. `version_rows_found` is what THIS pass added (0 = nothing printed),
-- while the book's own `type_codes` stay the truth about what it holds. Stamping twice keeps the first time.
CREATE OR REPLACE FUNCTION public.mm_version_rows_checked(
  p_manual_id uuid,
  p_found integer DEFAULT 0
)
RETURNS TABLE (checked_at timestamptz, rows_kept integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_at timestamptz;
  v_kept integer;
BEGIN
  UPDATE public.maintenance_manual m
  SET version_rows_checked_at = COALESCE(m.version_rows_checked_at, now()),
      version_rows_found = GREATEST(0, COALESCE(p_found, 0)),
      updated_at = now()
  WHERE m.id = p_manual_id
  RETURNING m.version_rows_checked_at,
            COALESCE(jsonb_array_length(
              CASE WHEN jsonb_typeof(m.type_codes) = 'array' THEN m.type_codes ELSE '[]'::jsonb END), 0)
  INTO v_at, v_kept;

  checked_at := v_at;
  rows_kept := COALESCE(v_kept, 0);
  RETURN NEXT;
END;
$fn$;

COMMENT ON FUNCTION public.mm_version_rows_checked(uuid, integer) IS
  'Step E (E-1): stamp the book as looked at for its version page (the first stamp is kept) and record how many version rows that read found, 0 included. A stamped book is never read for version rows again.';

REVOKE ALL ON FUNCTION public.mm_version_rows_checked(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_version_rows_checked(uuid, integer) TO service_role;

-- Claude go-live review: one failed try of a book (nothing could be read, or its rows were not saved). The book stays
-- unstamped; after 3 tries it leaves the paced list, so one unreadable book never stops the walk.
CREATE OR REPLACE FUNCTION public.mm_version_rows_try_failed(p_manual_id uuid)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $fn$
  UPDATE public.maintenance_manual m
  SET version_rows_tries = COALESCE(m.version_rows_tries, 0) + 1
  WHERE m.id = p_manual_id
    AND m.version_rows_checked_at IS NULL
  RETURNING m.version_rows_tries;
$fn$;

COMMENT ON FUNCTION public.mm_version_rows_try_failed(uuid) IS
  'Step E (E-1): count one failed version-page try of the book. After 3 the book leaves the paced list (unstamped).';

REVOKE ALL ON FUNCTION public.mm_version_rows_try_failed(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_version_rows_try_failed(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 6. E-2 (W-14): the values whose reads still differ after the third read
-- ---------------------------------------------------------------------------
-- The list a person works through: the values the decide step calls `second_read_disagrees` — every reader's answer is
-- kept on the row and none of them agrees, so the page is hard to read. The code is not copied here: each candidate row
-- is put through `mm_decide_classify`, the same question the worker asks, so this list can never disagree with what the
-- book's own screen says. Candidates are narrowed first by the two saved reads (cheap), then decided (one row at a
-- time, bounded), so the list is a few dozen rows, never a walk of the library.
CREATE OR REPLACE FUNCTION public.mm_hard_to_read(p_limit integer DEFAULT 120)
RETURNS TABLE (
  spec_row_id uuid,
  manual_id uuid,
  platform_id uuid,
  title text,
  make text,
  model text,
  market text,
  kind text,
  spec_key text,
  value_text text,
  reason text,
  evidence_page integer,
  second_read jsonb,
  third_read jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_limit, 120), 400));
  r record;
  d record;
  v_n integer := 0;
BEGIN
  FOR r IN
    SELECT s.id,
           s.manual_id,
           s.kind,
           s.key,
           s.evidence_page,
           s.second_read,
           s.third_read,
           private.mm_spec_value_text(s.kind, s.value) AS value_text,
           m.title,
           m.platform_id,
           m.make,
           m.model,
           m.market
    FROM public.maintenance_manual_spec_row s
    JOIN public.maintenance_manual m ON m.id = s.manual_id
    WHERE s.status = 'draft'
      AND s.second_read IS NOT NULL
      AND s.third_read IS NOT NULL
      -- A third read that agreed proves the value: it is not waiting, so it can never be hard to read.
      AND COALESCE((s.third_read ->> 'agrees')::boolean, true) = false
      AND m.status IN ('waiting_check', 'checked')
    ORDER BY m.id, s.kind, s.key, s.id
    LIMIT v_limit * 3
  LOOP
    EXIT WHEN v_n >= v_limit;

    -- Claude review R-E1: the decide step's own classify for this one row (the rule the worker uses). Not
    -- mm_decide_spec_row: that one also builds the screen sentence, with a newer-edition search per car, and timed out
    -- on live (5 Dec) — up to 3 x 120 of those on every opening of this list would be the Disk IO trouble again.
    SELECT x.code,
           'Every read of this page printed a different figure, or a read found nothing, so a person settles it.'::text AS reason,
           x.spec_key,
           x.value_text
    INTO d
    FROM public.mm_decide_classify(NULL, r.id, NULL, 1) x;

    CONTINUE WHEN d.code IS DISTINCT FROM 'second_read_disagrees';

    spec_row_id := r.id;
    manual_id := r.manual_id;
    platform_id := r.platform_id;
    title := r.title;
    make := r.make;
    model := r.model;
    market := r.market;
    kind := r.kind;
    spec_key := COALESCE(d.spec_key, r.key);
    value_text := COALESCE(d.value_text, r.value_text);
    reason := d.reason;
    evidence_page := r.evidence_page;
    second_read := r.second_read;
    third_read := r.third_read;
    v_n := v_n + 1;
    RETURN NEXT;
  END LOOP;
  RETURN;
END;
$fn$;

COMMENT ON FUNCTION public.mm_hard_to_read(integer) IS
  'Step E (E-2 / W-14): the waiting values the decide step calls second_read_disagrees (all saved reads disagree), with each read kept and the book it is in, so the owner settles them on the book screen beside the page picture. Decided by mm_decide_classify (the worker''s own rule), never by a copy of it.';

REVOKE ALL ON FUNCTION public.mm_hard_to_read(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_hard_to_read(integer) TO service_role;

-- The candidate half of the list: drafts with both reads saved, per book.
CREATE INDEX IF NOT EXISTS maintenance_manual_spec_row_third_read_idx
  ON public.maintenance_manual_spec_row (manual_id, kind, key)
  WHERE status = 'draft' AND second_read IS NOT NULL AND third_read IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 7. The worker wakes for a book whose version page is still to look for (Claude review R-E3)
-- ---------------------------------------------------------------------------
-- Same function as Step 6 (20261204180410_mm_step6_worker_wakes.sql), with one more reason to wake.
CREATE OR REPLACE FUNCTION private.invoke_maintenance_manual_worker()
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'net', 'private'
AS $function$
DECLARE
  secret text;
  req_id bigint;
BEGIN
  -- Nothing to do: no call, no net row. Only a due queued page, a dead lease, a queued car, a stuck upload or (switch
  -- on) a book ready to decide wakes the worker.
  IF NOT EXISTS (
    SELECT 1 FROM public.maintenance_manual_page_job j
    WHERE (j.status = 'queued' AND j.next_attempt_at <= now())
       OR (j.status = 'reading' AND j.lease_until < now())
  ) AND NOT EXISTS (
    SELECT 1 FROM public.maintenance_manual_car_match q WHERE q.attempts < 5
  ) AND NOT EXISTS (
    -- U1 (CR-07): a book still "reading" with no page job at all. It is the only thing that can give it its pages or
    -- stop it, so it must wake the worker. Keep the 15 minutes in step with STUCK_UPLOAD_MINUTES in the worker.
    SELECT 1 FROM public.maintenance_manual m
    WHERE m.status = 'reading'
      AND NOT EXISTS (SELECT 1 FROM public.maintenance_manual_page_job j2 WHERE j2.manual_id = m.id)
      AND COALESCE(m.uploaded_at, m.created_at) < now() - interval '15 minutes'
  ) AND NOT (
    -- R5-01: a read book waiting to be decided. Only with the switch on (the worker decides nothing when it is off).
    -- Same list the worker asks; ~20 ms from memory on 4 Dec (563 books).
    COALESCE((
      SELECT (k.value ->> 'auto_approve')::boolean
      FROM public.kv_store_37f42386 k
      WHERE k.key = 'maintenance_manual:settings'
    ), false)
    AND EXISTS (SELECT 1 FROM public.mm_decide_books_ready(1))
  ) AND NOT (
    -- Step 6 item 1 (Claude review R6-01): a book marked "decide again", or decided under an older rule, wakes the worker
    -- too — else nothing ever decides it by itself. Same switch as above. ~16 ms on live (4 Dec).
    COALESCE((
      SELECT (k.value ->> 'auto_approve')::boolean
      FROM public.kv_store_37f42386 k
      WHERE k.key = 'maintenance_manual:settings'
    ), false)
    AND EXISTS (SELECT 1 FROM public.mm_decide_books_self(1))
  ) AND NOT EXISTS (
    -- Step 6 item 4: an empty page still to measure (free) or to read once more (paid, under the reader's own caps).
    SELECT 1 FROM public.mm_empty_pages_unmeasured(1)
  ) AND NOT EXISTS (
    SELECT 1 FROM public.mm_empty_pages_to_reread(1)
  ) AND NOT (
    -- Step E (Claude review R-E3): a book whose version page has not been looked for yet, with the switch on. Without
    -- this the pass only runs on the 9-minute heartbeat (days for the library); with it, one book a minute.
    COALESCE((
      SELECT (k.value ->> 'auto_approve')::boolean
      FROM public.kv_store_37f42386 k
      WHERE k.key = 'maintenance_manual:settings'
    ), false)
    AND EXISTS (
      SELECT 1 FROM public.maintenance_manual m
      WHERE m.version_rows_checked_at IS NULL
        AND COALESCE(m.version_rows_tries, 0) < 3
        AND m.status IN ('waiting_check', 'checked')
        AND m.doc_type IN ('owners_manual', 'schedule')
        AND m.page_count >= 1
        AND COALESCE(jsonb_array_length(
              CASE WHEN jsonb_typeof(m.type_codes) = 'array' THEN m.type_codes ELSE '[]'::jsonb END), 0) = 0
    )
  ) AND NOT EXISTS (
    -- Step 6 item 3: the health card says "the page reader last ran N minutes ago" after 10 minutes. With nothing to do
    -- the worker would never run, so it is woken at least every 9 minutes and the card stays true.
    SELECT 1 FROM public.mm_worker_heartbeat h
    WHERE h.id = 1 AND (h.ran_at IS NULL OR h.ran_at < now() - interval '9 minutes')
  ) THEN
    RETURN NULL;
  END IF;

  SELECT value INTO secret FROM private.fleet_ops_secrets WHERE name = 'fleet_cron_secret';
  IF secret IS NULL OR length(secret) < 8 THEN
    RAISE EXCEPTION 'fleet_cron_secret missing';
  END IF;

  SELECT net.http_post(
    url := private.maintenance_manual_functions_url('maintenance-manual-worker/run'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Fleet-Cron-Secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) INTO req_id;

  RETURN req_id;
END;
$function$;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261205180408', 'mm_waiting_stepe_versions') ON CONFLICT (version) DO NOTHING;
