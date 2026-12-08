-- Plan G (8 Dec 2026): the worker also wakes for a book with waiting service-schedule rules (final_rules) or with
-- versions to add from the book (final_cars), each with auto_approve on and its switch not off. Without this the two
-- passes only run on the 9-minute heartbeat. Rest of the function as in 20261208010956 (Plan F).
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
  -- Nothing to do: no call, no net row. Only a due queued page, a dead lease, a queued car, a stuck upload, a book
  -- queued to be placed again or (switch on) a book ready to decide wakes the worker.
  IF NOT EXISTS (
    SELECT 1 FROM public.maintenance_manual_page_job j
    WHERE (j.status = 'queued' AND j.next_attempt_at <= now())
       OR (j.status = 'reading' AND j.lease_until < now())
  ) AND NOT EXISTS (
    SELECT 1 FROM public.maintenance_manual_car_match q WHERE q.attempts < 5
  ) AND NOT EXISTS (
    -- 7 Dec 2026: a book queued to be placed again. Same filter as public.mm_replace_books_next.
    SELECT 1
    FROM public.mm_replace_book_todo t
    JOIN public.maintenance_manual m ON m.id = t.manual_id
    WHERE t.tries < 3
      AND m.status IN ('waiting_check', 'checked')
      AND NOT EXISTS (
        SELECT 1 FROM public.maintenance_manual_page_job j3
        WHERE j3.manual_id = t.manual_id AND j3.status IN ('queued', 'reading')
      )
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
    -- Plan T (7 Dec 2026): a page whose waiting values still have no printed words. Partial index, a few ms.
    SELECT 1 FROM public.mm_quote_pages_next(1)
  ) AND NOT (
    -- Plan F (8 Dec 2026): a book with values ready for the final checker, with the switch on and the checker not off.
    COALESCE((
      SELECT (k.value ->> 'auto_approve')::boolean
      FROM public.kv_store_37f42386 k
      WHERE k.key = 'maintenance_manual:settings'
    ), false)
    AND COALESCE((
      SELECT k.value ->> 'final_check'
      FROM public.kv_store_37f42386 k
      WHERE k.key = 'maintenance_manual:settings'
    ), 'dry') <> 'off'
    AND EXISTS (SELECT 1 FROM public.mm_final_books_next(1, COALESCE((
      SELECT k.value ->> 'final_check'
      FROM public.kv_store_37f42386 k
      WHERE k.key = 'maintenance_manual:settings'
    ), 'dry')))
  ) AND NOT (
    -- Plan G1 (8 Dec 2026): a book with waiting service-schedule rules for the final checker (switch final_rules).
    COALESCE((
      SELECT (k.value ->> 'auto_approve')::boolean
      FROM public.kv_store_37f42386 k
      WHERE k.key = 'maintenance_manual:settings'
    ), false)
    AND COALESCE((
      SELECT k.value ->> 'final_rules'
      FROM public.kv_store_37f42386 k
      WHERE k.key = 'maintenance_manual:settings'
    ), 'dry') <> 'off'
    AND EXISTS (SELECT 1 FROM public.mm_final_rule_books_next(1, COALESCE((
      SELECT k.value ->> 'final_rules'
      FROM public.kv_store_37f42386 k
      WHERE k.key = 'maintenance_manual:settings'
    ), 'dry')))
  ) AND NOT (
    -- Plan G2 (8 Dec 2026): a book with versions Dominion's car catalogue lacks still to look at (switch final_cars).
    COALESCE((
      SELECT (k.value ->> 'auto_approve')::boolean
      FROM public.kv_store_37f42386 k
      WHERE k.key = 'maintenance_manual:settings'
    ), false)
    AND COALESCE((
      SELECT k.value ->> 'final_cars'
      FROM public.kv_store_37f42386 k
      WHERE k.key = 'maintenance_manual:settings'
    ), 'dry') <> 'off'
    AND EXISTS (SELECT 1 FROM public.mm_final_car_books_next(1, COALESCE((
      SELECT k.value ->> 'final_cars'
      FROM public.kv_store_37f42386 k
      WHERE k.key = 'maintenance_manual:settings'
    ), 'dry')))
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
