-- 6 Dec 2026 — Batch A step A4: the re-place pass.
--
-- Three review rounds (docs/manuals-car-matching-second-opinion.md) found most waiting values with no car were placed
-- against a book or a car list that has since changed, or emptied by the clash rule that now reads the book's own
-- words. This list lets the minute worker place such books again, 2 books a minute, with today's rules:
--   * only WAITING values are touched (retickDrafts selects and updates status = 'draft' only; the owner's own ticks
--     are frozen); nothing live on a car changes;
--   * no page is read and no model is called;
--   * the try is counted when the book is picked, BEFORE the work (a run that dies still counts); after 3 tries a book
--     is left alone;
--   * when a book's values changed, the book is handed to the decide step (mm_decide_book_todo), which puts values
--     live only through its usual tests.
-- The list is filled once by hand (see the paste file), never by a scan every minute.

-- ---------------------------------------------------------------------------
-- 1. The list
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mm_replace_book_todo (
  manual_id uuid PRIMARY KEY REFERENCES public.maintenance_manual (id) ON DELETE CASCADE,
  wanted_at timestamptz NOT NULL DEFAULT now(),
  reason text,
  tries integer NOT NULL DEFAULT 0,
  last_try_at timestamptz,
  last_result jsonb
);

COMMENT ON TABLE public.mm_replace_book_todo IS
  '6 Dec: books whose waiting values the worker places again (2 a minute). The try is counted when picked; the row is deleted when done.';

ALTER TABLE public.mm_replace_book_todo ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mm_replace_book_todo FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.mm_replace_book_todo TO service_role;

-- ---------------------------------------------------------------------------
-- 2. The next books (counts the try before the work)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mm_replace_books_next(p_limit integer DEFAULT 2)
RETURNS TABLE(manual_id uuid, tries integer, books_left bigint)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $fn$
  WITH pick AS (
    SELECT t.manual_id
    FROM public.mm_replace_book_todo t
    JOIN public.maintenance_manual m ON m.id = t.manual_id
    WHERE t.tries < 3
      AND m.status IN ('waiting_check', 'checked')
      -- A book still being read is placed after its pages.
      AND NOT EXISTS (
        SELECT 1 FROM public.maintenance_manual_page_job j
        WHERE j.manual_id = t.manual_id AND j.status IN ('queued', 'reading')
      )
    ORDER BY t.wanted_at, t.manual_id
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 2), 10))
    FOR UPDATE OF t SKIP LOCKED
  ),
  up AS (
    UPDATE public.mm_replace_book_todo t
    SET tries = t.tries + 1,
        last_try_at = now()
    FROM pick
    WHERE t.manual_id = pick.manual_id
    RETURNING t.manual_id, t.tries
  )
  SELECT up.manual_id, up.tries,
         (SELECT count(*) FROM public.mm_replace_book_todo WHERE mm_replace_book_todo.tries < 3)
  FROM up;
$fn$;

COMMENT ON FUNCTION public.mm_replace_books_next(integer) IS
  '6 Dec: the next books to place again (normally 2, at most 10). Counts one try on each before the work; returns how many books are left.';

REVOKE ALL ON FUNCTION public.mm_replace_books_next(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_replace_books_next(integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. A book is done (or failed)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mm_replace_book_done(
  p_manual_id uuid,
  p_changed integer,
  p_error text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  IF p_error IS NOT NULL THEN
    -- Kept on the list: the try is already counted, and after 3 the book is left alone.
    UPDATE public.mm_replace_book_todo
    SET last_result = jsonb_build_object('error', left(p_error, 500), 'at', now())
    WHERE manual_id = p_manual_id;
    RETURN false;
  END IF;

  DELETE FROM public.mm_replace_book_todo WHERE manual_id = p_manual_id;

  -- Values changed: the decide step looks at the book again (it picks marked books itself, a few a minute).
  IF COALESCE(p_changed, 0) > 0 THEN
    INSERT INTO public.mm_decide_book_todo (manual_id, wanted_at, reason)
    VALUES (p_manual_id, clock_timestamp(), 'its waiting values were placed again; decide the book again')
    ON CONFLICT (manual_id) DO UPDATE
    SET wanted_at = EXCLUDED.wanted_at, reason = EXCLUDED.reason;
  END IF;
  RETURN true;
END;
$fn$;

COMMENT ON FUNCTION public.mm_replace_book_done(uuid, integer, text) IS
  '6 Dec: the re-place pass finished a book: removes it from the list and, when values changed, asks for the book to be decided again. With p_error the book stays on the list.';

REVOKE ALL ON FUNCTION public.mm_replace_book_done(uuid, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_replace_book_done(uuid, integer, text) TO service_role;
