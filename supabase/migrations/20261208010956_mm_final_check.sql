-- Plan F (8 Dec 2026) — the final checker: every waiting manual value settles itself, the owner confirms nothing.
--
-- docs/manuals-self-running-audit.md §0 "Plan F". The worker's final pass (maintenance_manual_final.ts) uses the book's
-- own printed words (Plan T: printed_text / printed_text_en) to approve, fix, merge or close each waiting value. This
-- file holds its database side:
--   * final_tries on a value (a value the pass could not settle is asked at most twice);
--   * mm_final_log — every decision, dry or real, with the value before and after (undo + review);
--   * mm_final_books_next — the books with values ready for the pass (light: partial index, LIMIT);
--   * mm_final_close / mm_final_fix / mm_final_also_add / mm_final_tried — the only writers the pass uses besides
--     public.maintenance_manual_spec_approve (approvals still go through the one writer, stamped with a decide run);
--   * mm_final_undo — puts a whole run back (approvals through mm_decide_undo, closes / fixes from the log);
--   * one clause in private.invoke_maintenance_manual_worker so a ready book wakes the worker.
-- All service_role only. Never classify in bulk on live (8 Dec: mm_decide_reasons on 60 rows timed out).

ALTER TABLE public.maintenance_manual_spec_row
  ADD COLUMN IF NOT EXISTS final_tries smallint NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS maintenance_manual_spec_row_final_ready_idx
  ON public.maintenance_manual_spec_row (manual_id)
  WHERE status = 'draft' AND final_tries < 2;

CREATE TABLE IF NOT EXISTS public.mm_final_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id uuid NOT NULL,
  mode text NOT NULL CHECK (mode IN ('dry', 'on')),
  manual_id uuid NOT NULL,
  spec_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('approve', 'merge', 'fix', 'close', 'judge', 'tried', 'refused')),
  rule text NOT NULL,
  before jsonb,
  after jsonb,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mm_final_log_run_idx ON public.mm_final_log (run_id);
CREATE INDEX IF NOT EXISTS mm_final_log_spec_idx ON public.mm_final_log (spec_id, mode);
ALTER TABLE public.mm_final_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mm_final_log FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.mm_final_log TO service_role;

-- The books whose waiting values are ready: the book's words are in (or two tries found none), or the value carries a
-- placement note the pass settles. In dry mode a value already judged dry is not offered again.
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

-- Close one waiting value (never deleted: rejected with its kind and reason, stamped with the run for undo).
CREATE OR REPLACE FUNCTION public.mm_final_close(p_spec_id uuid, p_kind text, p_reason text, p_run_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_n integer;
BEGIN
  IF p_kind NOT IN ('no_car', 'duplicate', 'other', 'newer_edition', 'not_printed') THEN
    RAISE EXCEPTION 'unknown close kind %', p_kind;
  END IF;
  IF length(btrim(COALESCE(p_reason, ''))) < 10 THEN
    RAISE EXCEPTION 'a close needs a reason';
  END IF;
  UPDATE public.maintenance_manual_spec_row
  SET status = 'rejected',
      set_aside_kind = p_kind,
      reject_reason = left(btrim(p_reason), 500),
      approval_run_id = p_run_id,
      verified_at = now(),
      updated_at = now()
  WHERE id = p_spec_id AND status = 'draft';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n = 1;
END;
$fn$;

-- Change one waiting value to what the book prints. Returns the value before (null when nothing changed).
CREATE OR REPLACE FUNCTION public.mm_final_fix(p_spec_id uuid, p_value jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_old jsonb;
BEGIN
  IF p_value IS NULL OR jsonb_typeof(p_value) <> 'object' THEN
    RAISE EXCEPTION 'a fixed value must be an object';
  END IF;
  SELECT s.value INTO v_old FROM public.maintenance_manual_spec_row s
  WHERE s.id = p_spec_id AND s.status = 'draft' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  UPDATE public.maintenance_manual_spec_row SET value = p_value, updated_at = now() WHERE id = p_spec_id;
  RETURN v_old;
END;
$fn$;

-- One printed line that names two allowed values: the second goes in the first's "also" list.
CREATE OR REPLACE FUNCTION public.mm_final_also_add(p_spec_id uuid, p_also text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_old jsonb;
  v_also jsonb;
BEGIN
  IF length(btrim(COALESCE(p_also, ''))) = 0 THEN
    RETURN NULL;
  END IF;
  SELECT s.value INTO v_old FROM public.maintenance_manual_spec_row s
  WHERE s.id = p_spec_id AND s.status IN ('draft', 'active') FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  v_also := CASE WHEN jsonb_typeof(v_old -> 'also') = 'array' THEN v_old -> 'also' ELSE '[]'::jsonb END;
  IF v_also @> to_jsonb(btrim(p_also)) THEN
    RETURN v_old;
  END IF;
  UPDATE public.maintenance_manual_spec_row
  SET value = jsonb_set(COALESCE(v_old, '{}'::jsonb), '{also}', v_also || to_jsonb(btrim(p_also))), updated_at = now()
  WHERE id = p_spec_id;
  RETURN v_old;
END;
$fn$;

-- A value the pass looked at and could not settle: one try used (at most two).
CREATE OR REPLACE FUNCTION public.mm_final_tried(p_ids uuid[])
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  WITH u AS (
    UPDATE public.maintenance_manual_spec_row
    SET final_tries = final_tries + 1
    WHERE id = ANY (COALESCE(p_ids, '{}'::uuid[])) AND status = 'draft'
    RETURNING 1
  )
  SELECT count(*)::integer FROM u;
$fn$;

-- Puts a whole final run back: its approvals (mm_decide_undo), its closes, its fixes and "also" additions.
CREATE OR REPLACE FUNCTION public.mm_final_undo(p_run_id uuid, p_actor uuid DEFAULT NULL::uuid)
RETURNS TABLE(approvals_undone integer, reopened integer, values_restored integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  l record;
  v_approvals integer := 0;
  v_reopened integer := 0;
  v_restored integer := 0;
BEGIN
  IF EXISTS (SELECT 1 FROM public.mm_decide_run d WHERE d.id = p_run_id AND d.undone_at IS NULL) THEN
    SELECT u.rows_returned INTO v_approvals FROM public.mm_decide_undo(p_run_id, p_actor) u;
  END IF;

  UPDATE public.maintenance_manual_spec_row s
  SET status = 'draft', set_aside_kind = NULL, reject_reason = NULL, approval_run_id = NULL, verified_at = NULL,
      updated_at = now()
  WHERE s.approval_run_id = p_run_id
    AND s.status = 'rejected'
    AND EXISTS (
      SELECT 1 FROM public.mm_final_log x
      WHERE x.run_id = p_run_id AND x.spec_id = s.id AND x.mode = 'on' AND x.action IN ('close', 'merge', 'judge')
    );
  GET DIAGNOSTICS v_reopened = ROW_COUNT;

  FOR l IN
    SELECT x.spec_id, x.before
    FROM public.mm_final_log x
    WHERE x.run_id = p_run_id AND x.mode = 'on' AND x.before ? 'value' AND jsonb_typeof(x.before -> 'value') = 'object'
    ORDER BY x.id DESC
  LOOP
    UPDATE public.maintenance_manual_spec_row SET value = l.before -> 'value', updated_at = now() WHERE id = l.spec_id;
    v_restored := v_restored + 1;
  END LOOP;

  approvals_undone := COALESCE(v_approvals, 0);
  reopened := v_reopened;
  values_restored := v_restored;
  RETURN NEXT;
END;
$fn$;

REVOKE ALL ON FUNCTION public.mm_final_books_next(integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_final_close(uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_final_fix(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_final_also_add(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_final_tried(uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mm_final_undo(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_final_books_next(integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_final_close(uuid, text, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_final_fix(uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_final_also_add(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_final_tried(uuid[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.mm_final_undo(uuid, uuid) TO service_role;

-- The worker gate: unchanged from 20261207225840 except the Plan F clause.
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
