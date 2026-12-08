-- Plan F fix (8 Dec 2026): the final checker skips values already set aside.
--
-- The first dry run picked up 916 drafts Step 5c had already set aside (a newer edition of the book decides for every
-- one of their cars) and 19 duplicates. They are not "Needs checking". mm_final_books_next now leaves them out, as the
-- worker does (maintenance_manual_final.ts). Same signature, same grants.

CREATE OR REPLACE FUNCTION public.mm_final_books_next(p_limit integer DEFAULT 3, p_mode text DEFAULT 'on')
RETURNS TABLE(manual_id uuid, title text, market text, file_key text, page_offset integer, rows_ready integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  SELECT s.manual_id, m.title, m.market, m.file_key, COALESCE(m.page_offset, 0), count(*)::integer
  FROM public.maintenance_manual_spec_row s
  JOIN public.maintenance_manual m ON m.id = s.manual_id
  WHERE s.status = 'draft'
    AND s.final_tries < 2
    -- 8 Dec: a value already set aside (a newer edition decides its cars, or the same lamp twice) is not waiting.
    AND s.set_aside_kind IS NULL
    -- Only values the pass can act on now (keep the note words in step with closeForNote in maintenance_manual_final.ts):
    -- otherwise a book with nothing to do would wake the worker every minute.
    AND (
      s.printed_text IS NOT NULL
      OR s.printed_tries >= 2
      OR s.draft_note ~* '(covers none of these cars|have no [a-z ]+ version|have no manual gearbox|built inside the book''s years|names the oil brand only|already allowed on|prints this same value as .* elsewhere|names no figure|with no words beside it, and names this car''s own figure)'
    )
    AND m.status IN ('waiting_check', 'checked')
    AND NOT EXISTS (
      SELECT 1 FROM public.maintenance_manual_page_job j
      WHERE j.manual_id = s.manual_id AND j.status IN ('queued', 'reading')
    )
    AND (
      COALESCE(p_mode, 'on') <> 'dry'
      OR NOT EXISTS (SELECT 1 FROM public.mm_final_log l WHERE l.spec_id = s.id AND l.mode = 'dry')
    )
  GROUP BY s.manual_id, m.title, m.market, m.file_key, m.page_offset
  ORDER BY s.manual_id
  LIMIT greatest(1, least(COALESCE(p_limit, 3), 20));
$fn$;
