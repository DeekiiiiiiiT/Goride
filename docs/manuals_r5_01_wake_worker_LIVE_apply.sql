-- PASTE into the Supabase SQL editor (project csfllzzastacofsvcdsc). Manuals R5-01, 4 Dec 2026.
BEGIN;
-- ============================================================================
-- Manuals R5-01 (4 Dec 2026): a new upload is read but never decided.
--
-- Found on the first hands-off test (Toyota Dyna / Toyoace 2014, uploaded 11:33 UTC): all 7 pages were read by 11:38,
-- 33 values stood as drafts, and nothing decided the book.
--   1. The minute cron only wakes the worker for a page, a car match or a stuck upload. The decide step therefore ran
--      once, in the call that read the last page, and never again.
--   2. In that one call the worker asked mm_decide_books_ready for 2 books, and the list puts the book read LONGEST AGO
--      first. 81 older books were ready, so the 2 oldest were decided and the new book was not.
--
-- The fix:
--   * the cron also wakes the worker while the switch is on and a book is ready to decide (same list the worker asks);
--   * a just-read book comes first in that list, so an upload is decided in the next minute. Books on the second-read
--     list keep their own order after it (oldest decided first, R4e-01).
-- The 81 older ready books are then decided by the worker, 2 a minute, without anyone pressing anything.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.mm_decide_books_ready(p_limit integer DEFAULT 3)
RETURNS TABLE (manual_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  WITH ready AS (
    -- Claude R4e-01: a book still waiting for second reads comes AFTER a book that has just been read, and the one
    -- decided longest ago comes first. Before, these came first and in the same order every call, so a few books whose
    -- reads keep failing (or a spent reader budget) would hand the worker the same books every minute and a new upload
    -- would never be decided.
    SELECT 1 AS priority,
           q.manual_id,
           q.decided_at AS last_page
    FROM public.mm_second_read_book q
    WHERE q.needed > 0
      AND EXISTS (
        SELECT 1 FROM public.maintenance_manual_spec_row s
        WHERE s.manual_id = q.manual_id AND s.status = 'draft'
      )
    UNION ALL
    SELECT 0 AS priority,
           m.id AS manual_id,
           COALESCE(
             (SELECT max(j.finished_at) FROM public.maintenance_manual_page_job j WHERE j.manual_id = m.id),
             '-infinity'::timestamptz
           ) AS last_page
    FROM public.maintenance_manual m
    WHERE EXISTS (SELECT 1 FROM public.maintenance_manual_page_job j WHERE j.manual_id = m.id)
      AND NOT EXISTS (
        SELECT 1 FROM public.maintenance_manual_page_job j
        WHERE j.manual_id = m.id AND j.status IN ('queued', 'reading')
      )
      AND EXISTS (
        SELECT 1 FROM public.maintenance_manual_spec_row s
        WHERE s.manual_id = m.id AND s.status = 'draft'
      )
      AND COALESCE(
            (SELECT max(j.finished_at) FROM public.maintenance_manual_page_job j WHERE j.manual_id = m.id),
            '-infinity'::timestamptz
          ) > COALESCE(
            GREATEST(
              (SELECT max(d.finished_at) FROM public.mm_decide_run d
               WHERE d.manual_id = m.id AND d.mode = 'apply' AND d.stopped IS NULL),
              (SELECT max(b.decided_at) FROM public.mm_decide_book_run b WHERE b.manual_id = m.id)
            ),
            '-infinity'::timestamptz
          )
  )
  SELECT r.manual_id
  FROM ready r
  -- R5-01: among just-read books the NEWEST read comes first, so a new upload is never queued behind older books.
  ORDER BY r.priority,
           CASE WHEN r.priority = 0 THEN r.last_page END DESC,
           r.last_page,
           r.manual_id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 3), 20));
$fn$;

REVOKE ALL ON FUNCTION public.mm_decide_books_ready(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_decide_books_ready(integer) TO service_role;

-- The minute cron. The live body (pg_get_functiondef, 4 Dec 2026) gains exactly one condition.
CREATE OR REPLACE FUNCTION private.invoke_maintenance_manual_worker()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'net', 'private'
AS $$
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
$$;

ALTER FUNCTION private.invoke_maintenance_manual_worker() OWNER TO postgres;
REVOKE ALL ON FUNCTION private.invoke_maintenance_manual_worker() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.invoke_maintenance_manual_worker() TO postgres;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261204114613', 'mm_wake_worker_to_decide') ON CONFLICT (version) DO NOTHING;
COMMIT;
SELECT 'R5-01 applied' AS result;
