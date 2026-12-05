-- Manuals Step 6, Claude review R6-01 (4 Dec 2026): the worker's wake-up rule did not know Step 6's work.
--
-- The cron job calls private.invoke_maintenance_manual_worker() every minute, and it only calls the worker when there is
-- something to do. Step 6 gave the worker three new jobs (decide marked / older-rule books by itself, measure and re-read
-- empty pages, keep its heartbeat fresh for the health card) but the rule did not ask about any of them: after go-live
-- the worker was not called once, 90 books stayed due, and the card would have said the reader stopped. This adds the
-- three questions (about 22 ms together on live). The rest of the function is the live one, unchanged.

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

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261204180410', 'mm_step6_worker_wakes') ON CONFLICT (version) DO NOTHING;
