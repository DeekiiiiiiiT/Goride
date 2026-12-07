-- Plan T (7 Dec 2026): the book's own words, in English, on every value.
--
-- Most books are Japanese. The check page showed only Roam's English value and a Japanese page picture, and Roam kept
-- no record of the words it read, so a value could not be checked without reading Japanese.
--
--   1. maintenance_manual_spec_row.printed_text / printed_text_en: the exact words the page prints for the value, in
--      the book's language, and those words in English (null when the book is already English). Evidence only: no
--      rule reads them to place, decide or approve a value.
--   2. printed_tries: how many times the one-off pass asked a page for the words of this value (at most 2), so a page
--      the reader cannot answer is never paid for again and again.
--   3. maintenance_manual_page_translation: a page translated on the owner's request, kept so each page is paid once.
--   4. maintenance_manual_replace_page_specs: a new read saves the printed words with the value.
--   5. mm_quote_pages_next / mm_quote_mark_tried / mm_quote_save: the worker's pass that fetches the words for values
--      read before this change. Service role only.
--   6. private.invoke_maintenance_manual_worker: a page still owed its words wakes the worker (same function as before
--      plus one NOT EXISTS clause).

ALTER TABLE public.maintenance_manual_spec_row
  ADD COLUMN IF NOT EXISTS printed_text text,
  ADD COLUMN IF NOT EXISTS printed_text_en text,
  ADD COLUMN IF NOT EXISTS printed_tries smallint NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.maintenance_manual_spec_row.printed_text IS
  'Plan T: the exact words the page prints for this value, in the book''s own language. Evidence for the owner only.';
COMMENT ON COLUMN public.maintenance_manual_spec_row.printed_text_en IS
  'Plan T: printed_text in English. Null when the book is already English.';
COMMENT ON COLUMN public.maintenance_manual_spec_row.printed_tries IS
  'Plan T: how many times the one-off pass asked a page for this value''s printed words (at most 2).';

-- The pass looks only at drafts still owed their words: a small partial index keeps the worker gate cheap.
CREATE INDEX IF NOT EXISTS maintenance_manual_spec_row_printed_owed_idx
  ON public.maintenance_manual_spec_row (manual_id, evidence_page)
  WHERE status = 'draft' AND printed_text IS NULL AND printed_tries < 2;

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Page translations, one per book page
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.maintenance_manual_page_translation (
  manual_id uuid NOT NULL REFERENCES public.maintenance_manual(id) ON DELETE CASCADE,
  page_no integer NOT NULL CHECK (page_no >= 1),
  text_en text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (manual_id, page_no)
);

COMMENT ON TABLE public.maintenance_manual_page_translation IS
  'Plan T: a book page translated into English when the owner pressed "Translate this page". Read and written only by fleet-ops (service role).';

ALTER TABLE public.maintenance_manual_page_translation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.maintenance_manual_page_translation FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.maintenance_manual_page_translation TO service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. A new read keeps the printed words (same function as before, two more fields carried through)
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.maintenance_manual_replace_page_specs(p_manual_id uuid, p_page_no integer, p_rows jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_manual public.maintenance_manual%ROWTYPE;
  v_inserted integer := 0;
BEGIN
  SELECT * INTO v_manual FROM public.maintenance_manual WHERE id = p_manual_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'manual % not found', p_manual_id;
  END IF;

  IF NOT (p_page_no = ANY (v_manual.pages)) THEN
    RAISE EXCEPTION 'page % outside %', p_page_no, array_to_string(v_manual.pages, ',');
  END IF;

  -- An approved spec row is a catalogue value now: it is never deleted by a re-read.
  DELETE FROM public.maintenance_manual_spec_row s
  WHERE s.manual_id = p_manual_id
    AND s.evidence_page = p_page_no
    AND s.status = 'draft';

  WITH input AS (
    SELECT
      lower(btrim(x.kind)) AS kind,
      btrim(x.key) AS key,
      COALESCE(x.value, '{}'::jsonb) AS value,
      NULLIF(btrim(x.applies_to), '') AS applies_to,
      COALESCE(x.version_ids, ARRAY[]::uuid[]) AS version_ids,
      x.confidence,
      x.draft_note,
      -- Plan T: the words the page prints, and their English. Evidence only.
      NULLIF(left(btrim(x.printed_text), 300), '') AS printed_text,
      NULLIF(left(btrim(x.printed_text_en), 300), '') AS printed_text_en
    FROM jsonb_to_recordset(COALESCE(p_rows, '[]'::jsonb)) AS x(
      kind text,
      key text,
      value jsonb,
      applies_to text,
      version_ids uuid[],
      confidence text,
      draft_note text,
      printed_text text,
      printed_text_en text
    )
    WHERE lower(btrim(x.kind)) IN ('fluid', 'tyre', 'battery', 'bulb', 'fuel')
      AND btrim(coalesce(x.key, '')) <> ''
  ), once AS (
    SELECT DISTINCT ON (kind, key, COALESCE(applies_to, ''), value) *
    FROM input
    ORDER BY kind, key, COALESCE(applies_to, ''), value
  ), matched AS (
    SELECT
      o.*,
      (
        SELECT string_agg(DISTINCT btrim(concat_ws(' ',
                 COALESCE(a.value ->> 'value', a.value ->> 'size', a.value ->> 'bulb_ref'),
                 a.value ->> 'unit')), ' / ')
        FROM public.maintenance_manual_spec_row a
        WHERE a.manual_id = p_manual_id AND a.status = 'active'
          AND a.kind = o.kind AND a.key = o.key
          AND COALESCE(a.applies_to, '') = COALESCE(o.applies_to, '')
          AND a.value <> o.value
      ) AS approved_text
    FROM once o
  ), inserted AS (
    INSERT INTO public.maintenance_manual_spec_row (
      manual_id, evidence_page, kind, key, value, applies_to, version_ids, status, confidence, draft_note,
      printed_text, printed_text_en
    )
    SELECT
      p_manual_id,
      p_page_no,
      m.kind,
      m.key,
      m.value,
      m.applies_to,
      m.version_ids,
      'draft',
      CASE WHEN m.confidence IN ('likely', 'uncertain', 'confirmed') THEN m.confidence ELSE 'uncertain' END,
      NULLIF(btrim(concat_ws(' ',
        NULLIF(btrim(m.draft_note), ''),
        CASE
          WHEN m.approved_text IS NOT NULL
            THEN 'Read again: this differs from the value you approved before (' || m.approved_text
              || '). Approve it to use the new figure.'
        END
      )), ''),
      m.printed_text,
      m.printed_text_en
    FROM matched m
    -- The book already holds this figure (approved, waiting or left out, on any page): nothing new.
    ON CONFLICT DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO v_inserted FROM inserted;

  RETURN v_inserted;
END;
$function$;

-- ---------------------------------------------------------------------------------------------------------------
-- 5. The one-off pass: pages whose waiting values have no printed words yet
-- ---------------------------------------------------------------------------------------------------------------
-- A book still being read is skipped: its new reads bring their own words.
CREATE OR REPLACE FUNCTION public.mm_quote_pages_next(p_limit integer DEFAULT 3)
 RETURNS TABLE (manual_id uuid, page_no integer, title text, market text, file_key text, page_offset integer, rows_owed integer)
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT s.manual_id, s.evidence_page, m.title, m.market, m.file_key, COALESCE(m.page_offset, 0), count(*)::integer
  FROM public.maintenance_manual_spec_row s
  JOIN public.maintenance_manual m ON m.id = s.manual_id
  WHERE s.status = 'draft'
    AND s.printed_text IS NULL
    AND s.printed_tries < 2
    AND s.evidence_page IS NOT NULL
    AND m.status IN ('waiting_check', 'checked')
    AND NOT EXISTS (
      SELECT 1 FROM public.maintenance_manual_page_job j
      WHERE j.manual_id = s.manual_id AND j.status IN ('queued', 'reading')
    )
  GROUP BY s.manual_id, s.evidence_page, m.title, m.market, m.file_key, m.page_offset
  ORDER BY s.manual_id, s.evidence_page
  LIMIT greatest(1, least(COALESCE(p_limit, 3), 20));
$function$;

-- Recorded BEFORE the read: a page that cannot be answered is asked at most twice.
CREATE OR REPLACE FUNCTION public.mm_quote_mark_tried(p_manual_id uuid, p_page_no integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_n integer;
BEGIN
  UPDATE public.maintenance_manual_spec_row s
  SET printed_tries = s.printed_tries + 1
  WHERE s.manual_id = p_manual_id
    AND s.evidence_page = p_page_no
    AND s.status = 'draft'
    AND s.printed_text IS NULL
    AND s.printed_tries < 2;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

-- [{id, printed, printed_en}]: fills only a value that has no words yet, never an approved value's evidence twice.
CREATE OR REPLACE FUNCTION public.mm_quote_save(p_manual_id uuid, p_rows jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_n integer;
BEGIN
  UPDATE public.maintenance_manual_spec_row s
  SET printed_text = left(btrim(x.printed), 300),
      printed_text_en = NULLIF(left(btrim(COALESCE(x.printed_en, '')), 300), '')
  FROM jsonb_to_recordset(COALESCE(p_rows, '[]'::jsonb)) AS x(id uuid, printed text, printed_en text)
  WHERE s.id = x.id
    AND s.manual_id = p_manual_id
    AND s.printed_text IS NULL
    AND NULLIF(btrim(COALESCE(x.printed, '')), '') IS NOT NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

REVOKE ALL ON FUNCTION public.mm_quote_pages_next(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_quote_pages_next(integer) TO service_role;
REVOKE ALL ON FUNCTION public.mm_quote_mark_tried(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_quote_mark_tried(uuid, integer) TO service_role;
REVOKE ALL ON FUNCTION public.mm_quote_save(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_quote_save(uuid, jsonb) TO service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- 6. The worker gate: a page still owed its words wakes the worker (one clause added, the rest unchanged)
-- ---------------------------------------------------------------------------------------------------------------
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
