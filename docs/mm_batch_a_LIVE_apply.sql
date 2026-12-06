-- 6 Dec 2026 — Batch A (manuals → cars) for live. Paste/run once, top to bottom.
-- 1) A4 the re-place pass (list + 2 functions)   2) A5 unsure pass narrowed (pause kept)
-- 3) fill the re-place list once                 4) one-off: drop the "hard to read" sentence on values a second
--                                                   reader already confirmed (6 rows on 6 Dec)
-- 5) logbook lines.
-- Nothing here touches a live (active) value.

-- ===================== 1) 20261206130705_mm_replace_pass =====================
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

-- ===================== 2) 20261206130816_mm_unsure_hard_to_read_only =====================
-- 6 Dec 2026 — Batch A step A5: the unsure pass reads only pages that were genuinely hard to read.
--
-- Review Round 2 (docs/manuals-car-matching-second-opinion.md): of 940 'uncertain' waiting values only 32 were unsure
-- because the reader found the page hard to read; the rest were unsure because Roam could not place them (no car),
-- which a second read can never fix. And a confirmed value kept its "hard to read" sentence, which the decide step
-- (ok_note) treats as a reason to wait, so a confirmation could never go live.
-- Now:
--   * mm_unsure_pages picks only values whose note says the page was hard to read;
--   * mm_unsure_confirm also removes that sentence, so the decide step can put the value live through its usual tests
--     (it still needs a car, no clash, and every other gate).

CREATE OR REPLACE FUNCTION public.mm_unsure_pages(p_limit integer DEFAULT 2)
RETURNS TABLE(manual_id uuid, evidence_page integer, spec_ids uuid[], pages_left bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  WITH due AS (
    SELECT s.manual_id,
           s.evidence_page,
           array_agg(s.id ORDER BY s.id) AS ids
    FROM public.maintenance_manual_spec_row s
    JOIN public.maintenance_manual m ON m.id = s.manual_id
    LEFT JOIN public.mm_unsure_try t ON t.spec_row_id = s.id
    WHERE s.status = 'draft'
      AND s.confidence = 'uncertain'
      AND s.second_read IS NULL
      AND s.evidence_page IS NOT NULL
      -- 6 Dec A5: only a page the reader itself found hard to read.
      AND s.draft_note LIKE '%The page was hard to read - check this value.%'
      AND COALESCE(t.tries, 0) < 3
      AND m.status IN ('waiting_check', 'checked')
      AND NOT EXISTS (
        SELECT 1 FROM public.maintenance_manual_page_job j
        WHERE j.manual_id = s.manual_id AND j.status IN ('queued', 'reading')
      )
    GROUP BY s.manual_id, s.evidence_page
  )
  SELECT d.manual_id, d.evidence_page, d.ids, (SELECT count(*) FROM due)
  FROM due d
  ORDER BY d.manual_id, d.evidence_page
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 2), 10));
$fn$;

COMMENT ON FUNCTION public.mm_unsure_pages(integer) IS
  '6 Dec A5: the next pages whose values the reader found hard to read and that have no second read yet (at most 10, normally 2), with how many pages are left.';

-- The pause of 6 Dec (EXECUTE revoked from service_role) is kept: CREATE OR REPLACE keeps the grants as they are.
REVOKE ALL ON FUNCTION public.mm_unsure_pages(integer) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.mm_unsure_confirm(
  p_spec_id uuid,
  p_reader text,
  p_value text,
  p_unit text DEFAULT NULL::text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_manual uuid;
BEGIN
  -- Only a value that is still waiting AND still unsure is touched; a second call changes nothing.
  PERFORM 1
  FROM public.maintenance_manual_spec_row
  WHERE id = p_spec_id AND status = 'draft' AND confidence = 'uncertain'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- The agreeing answer is saved exactly as any second read is (same function, same checks).
  PERFORM public.mm_second_read_save(p_spec_id, p_reader, p_value, p_unit, true);

  UPDATE public.maintenance_manual_spec_row
  SET confidence = 'likely',
      second_read = second_read || jsonb_build_object('confirmed_unsure', true),
      -- 6 Dec A5: the page is no longer in doubt, so its "hard to read" sentence goes (every other sentence stays).
      draft_note = NULLIF(
        btrim(regexp_replace(replace(COALESCE(draft_note, ''), 'The page was hard to read - check this value.', ''), '\s{2,}', ' ', 'g')),
        ''
      ),
      updated_at = now()
  WHERE id = p_spec_id
    AND status = 'draft'
    AND confidence = 'uncertain'
  RETURNING manual_id INTO v_manual;

  IF v_manual IS NULL THEN
    RETURN false;
  END IF;

  INSERT INTO public.mm_decide_book_todo (manual_id, wanted_at, reason)
  VALUES (v_manual, clock_timestamp(), 'a second reader confirmed an unsure value; decide the book again')
  ON CONFLICT (manual_id) DO UPDATE
  SET wanted_at = EXCLUDED.wanted_at, reason = EXCLUDED.reason;

  RETURN true;
END;
$fn$;

COMMENT ON FUNCTION public.mm_unsure_confirm(uuid, text, text, text) IS
  '6 Dec A5: a second reader printed the same figure for a hard-to-read value: saves the agreeing second read, marks the value likely, removes the "hard to read" sentence and asks for its book to be decided again.';

REVOKE ALL ON FUNCTION public.mm_unsure_confirm(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_unsure_confirm(uuid, text, text, text) TO service_role;

-- ===================== 3) fill the re-place list once =====================
-- Every checked / waiting book with a waiting value that has no car, or that the clash rule emptied.
INSERT INTO public.mm_replace_book_todo (manual_id, wanted_at, reason)
SELECT DISTINCT s.manual_id, now(), 'Batch A 6 Dec: waiting values with no car (stale placement / clash rule)'
FROM public.maintenance_manual_spec_row s
JOIN public.maintenance_manual m ON m.id = s.manual_id
WHERE s.status = 'draft'
  AND m.status IN ('waiting_check', 'checked')
  AND (COALESCE(cardinality(s.version_ids), 0) = 0 OR s.draft_note LIKE '%so no car is ticked%')
ON CONFLICT (manual_id) DO NOTHING;

-- ===================== 4) one-off clean-up =====================
UPDATE public.maintenance_manual_spec_row
SET draft_note = NULLIF(
      btrim(regexp_replace(replace(COALESCE(draft_note, ''), 'The page was hard to read - check this value.', ''), '\s{2,}', ' ', 'g')),
      ''
    ),
    updated_at = now()
WHERE status = 'draft'
  AND second_read->>'confirmed_unsure' = 'true'
  AND draft_note LIKE '%The page was hard to read - check this value.%';

-- ===================== 5) logbook lines (paste only, never in the committed files) =====================
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261206130705', 'mm_replace_pass') ON CONFLICT (version) DO NOTHING;
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261206130816', 'mm_unsure_hard_to_read_only') ON CONFLICT (version) DO NOTHING;
