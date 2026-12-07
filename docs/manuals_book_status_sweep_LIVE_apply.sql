-- 7 Dec 2026: books left on "waiting for you" with nothing to check.
--
-- private.mm_book_status_refresh marks a book "checked" when no value waits for a person, but it only runs at the end of
-- a decide pass (and on undo / reject). 93 books whose values were all settled never went through one after that, so the
-- library card said "389 books waiting" when 93 of them had nothing left (found 7 Dec, fixed by hand the same day).
--
-- public.mm_book_status_sweep() runs the same rule for every waiting book that has no draft value at all; the hourly
-- cron job keeps the count true. Cheap: one index-friendly pass over maintenance_manual (~600 rows).

CREATE OR REPLACE FUNCTION public.mm_book_status_sweep()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  r record;
  v_done integer := 0;
BEGIN
  FOR r IN
    SELECT m.id
    FROM public.maintenance_manual m
    WHERE m.status = 'waiting_check'
      AND NOT EXISTS (
        SELECT 1 FROM public.maintenance_manual_spec_row s
        WHERE s.manual_id = m.id AND s.status = 'draft'
          AND COALESCE(s.set_aside_kind, '') NOT IN ('newer_edition', 'duplicate'))
  LOOP
    PERFORM private.mm_book_status_refresh(r.id);
    IF EXISTS (SELECT 1 FROM public.maintenance_manual m2 WHERE m2.id = r.id AND m2.status = 'checked') THEN
      v_done := v_done + 1;
    END IF;
  END LOOP;
  RETURN v_done;
END;
$fn$;

COMMENT ON FUNCTION public.mm_book_status_sweep() IS
  '7 Dec 2026: marks "checked" every waiting book with nothing left for a person (same rule as private.mm_book_status_refresh). Hourly cron mm-book-status-sweep.';

REVOKE ALL ON FUNCTION public.mm_book_status_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_book_status_sweep() TO service_role;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'mm-book-status-sweep';
SELECT cron.schedule('mm-book-status-sweep', '17 * * * *', 'SELECT public.mm_book_status_sweep();');

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261207130849', 'mm_book_status_sweep') ON CONFLICT (version) DO NOTHING;
