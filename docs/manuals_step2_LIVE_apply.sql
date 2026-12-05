-- ============================================================================
-- Step 2 / 74-37 (3 Dec 2026) - PASTE THIS into the Supabase SQL editor of project csfllzzastacofsvcdsc.
-- Source: supabase/migrations/20261203060759_mm_step2_dropped_also_upload.sql (the block below is that file,
-- unchanged), then the read-only verification reads, then this paste's logbook line (which the committed file must
-- not carry), then commit.
--
-- What it changes (schema and functions only - no data):
--   1. L1 / CR-03: maintenance_manual_page_job.rows_dropped - the values a page threw away because Roam has no home
--      for them. Written by maintenance_manual_finish_page (one new parameter). A page read before today keeps NULL,
--      which means "not counted"; it is never 0.
--   2. L2 / CR-04: maintenance_manual_spec_approve keeps the maker's other allowed grades. `value` stays ONE grade and
--      source_note gains "Also allowed: 5W-30, 10W-30", in the catalogue-column branch and the catalog_spec_value
--      branch. The S4 per-car refusal and refused_reason are unchanged.
--   3. U1 / CR-07: maintenance_manual_mark_uploaded - ONE call that marks the book uploaded, queues its listed pages
--      and stamps the cars the book added (BU-ENG-36). maintenance_manual_stuck_uploads + maintenance_manual_stop_upload
--      let the worker's next run give a book stuck at "reading" with no page job its pages (its file is in storage) or
--      stop it with a plain reason. maintenance_manual_queue_pages clears rows_dropped on a re-read.
--
-- ORDER: apply this paste FIRST, then deploy the maintenance-manual-worker (and fleet-ops) edge functions. The old
-- worker still works against this schema (the new parameter is optional), but the new worker calls the new functions;
-- deploying it first would make every run fail until the SQL is in.
--
-- Nothing here changes a catalogue value, a manual's status or a page job's state. The Prado 2018 book is handled by
-- the worker's first run after both steps (see the report).
-- ============================================================================

begin;
-- 74-37 / step 2 (3 Dec 2026) — docs/manuals-self-running-audit.md §2: L1, L2 and U1.
--
-- L1 (CR-03) — nothing the reader threw away is lost. `parseSpecsPage` counts every value it drops for having no home
--   in Roam (maintenance_manual_specs_prompt.ts), but the page job only kept a row count. `rows_dropped` now holds
--   that count, written by `maintenance_manual_finish_page` through `finishPage`. A page read before this column exists
--   stays NULL — "not counted" — and is never turned into 0: 0 would claim the page was read and lost nothing.
--
-- L2 (CR-04) — the maker's other allowed grades reach the approved value. 1,237 live draft rows carry `value.also`
--   (3 Dec 06:00 UTC); approve kept only `value` and threw the rest away. The value stays ONE grade and the
--   alternatives go into `source_note` as "Also allowed: 5W-30, 10W-30", in both branches that write a note: the
--   catalogue-column branch and the catalog_spec_value branch. The function's body below is the live one
--   (pg_get_functiondef checked 3 Dec 2026, version 20261203040303) with that one change; the S4 per-car refusal,
--   `refused_reason`, and every other line are exactly as live.
--
-- U1 (CR-07) — an upload can no longer sit at "reading" with no page jobs (live: the Prado 2018 book, 0 jobs since
--   1 Dec 22:14):
--   (a) `maintenance_manual_mark_uploaded` is ONE database call that marks the book uploaded (`uploaded_at`), queues
--       every listed page and stamps the cars the book added (BU-ENG-36) in the same transaction. There is no second
--       call to lose: a book that was never marked uploaded was never claimed by the worker.
--   (b) `maintenance_manual_stuck_uploads` finds a book still "reading" with no page job after 15 minutes, and
--       `maintenance_manual_stop_upload` stops it with a plain reason. The worker's next run gives such a book its
--       pages when its file is in storage (the browser's PUT completed), and stops it when the file never arrived.
--   (c) `maintenance_manual_queue_pages` clears `rows_dropped` with `rows_found` on a re-read, so an old count never
--       sits on a page that is being read again.
--
-- Grants are unchanged: service_role only for every function here. The one function whose argument list changed is
-- dropped and recreated; PostgREST is told to reload the schema at the end. The old page rows keep NULL in the new
-- column (no backfill): there is no way to know today what those pages dropped.

-- ---------------------------------------------------------------------------
-- L1. The reader's dropped count on the page job
-- ---------------------------------------------------------------------------
ALTER TABLE public.maintenance_manual_page_job
  ADD COLUMN IF NOT EXISTS rows_dropped integer;

COMMENT ON COLUMN public.maintenance_manual_page_job.rows_dropped IS
  'How many values on this page had no home in Roam and were thrown away (CR-03). NULL = not counted: the page was read before this was recorded. Never 0 for an old page.';

-- A page reached its end state: done, failed (with a plain reason) or skipped. The dropped count is stored with the
-- row count; a failed or skipped page keeps whatever it had.
DROP FUNCTION IF EXISTS public.maintenance_manual_finish_page(uuid, text, integer, text, text);

CREATE OR REPLACE FUNCTION public.maintenance_manual_finish_page(
  p_job_id uuid,
  p_status text,
  p_rows_found integer DEFAULT NULL::integer,
  p_error text DEFAULT NULL::text,
  p_reader text DEFAULT NULL::text,
  p_rows_dropped integer DEFAULT NULL::integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_manual uuid;
BEGIN
  IF p_status NOT IN ('done', 'failed', 'skipped') THEN
    RAISE EXCEPTION 'a page can only finish as done, failed or skipped';
  END IF;

  UPDATE public.maintenance_manual_page_job
  SET status = p_status,
      rows_found = COALESCE(p_rows_found, rows_found),
      -- L1 (CR-03): the values the reader dropped. NULL keeps an old page's "not counted".
      rows_dropped = COALESCE(p_rows_dropped, rows_dropped),
      -- Only a page that was really read has a reader. A failed read keeps whatever it had (null after a requeue).
      reader = CASE
        WHEN p_status = 'done' AND p_reader IN ('deepseek', 'gemini') THEN p_reader
        ELSE reader
      END,
      error = CASE
        WHEN p_status = 'failed'
          THEN COALESCE(NULLIF(btrim(p_error), ''), 'This page could not be read.')
        -- Read fine in the end: the reason an earlier try left no longer applies.
        WHEN p_status = 'done' THEN NULL
        ELSE error
      END,
      lease_until = NULL,
      finished_at = now(),
      updated_at = now()
  WHERE id = p_job_id
  RETURNING manual_id INTO v_manual;

  IF v_manual IS NULL THEN
    RETURN;
  END IF;

  PERFORM public.maintenance_manual_refresh_progress(v_manual);
END;
$$;

REVOKE ALL ON FUNCTION public.maintenance_manual_finish_page(uuid, text, integer, text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_finish_page(uuid, text, integer, text, text, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- U1 (c). Re-queueing a page clears both counts: it has not been read in this round yet
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.maintenance_manual_queue_pages(
  p_manual_id uuid,
  p_pages integer[]
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_manual public.maintenance_manual%ROWTYPE;
  v_bad integer;
  v_count integer := 0;
BEGIN
  SELECT * INTO v_manual FROM public.maintenance_manual WHERE id = p_manual_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'manual % not found', p_manual_id;
  END IF;

  SELECT count(*) INTO v_bad
  FROM unnest(COALESCE(p_pages, ARRAY[]::integer[])) AS p
  WHERE NOT (p = ANY (v_manual.pages));

  IF v_bad > 0 THEN
    RAISE EXCEPTION 'page outside %', array_to_string(v_manual.pages, ',')
      USING HINT = 'Only the pages listed on the manual can be read.';
  END IF;

  INSERT INTO public.maintenance_manual_page_job (manual_id, page_no, status, next_attempt_at)
  SELECT p_manual_id, p, 'queued', now()
  FROM unnest(COALESCE(p_pages, ARRAY[]::integer[])) AS p
  ON CONFLICT (manual_id, page_no) DO UPDATE
  SET status = 'queued',
      attempts = 0,
      error = NULL,
      rows_found = NULL,
      rows_dropped = NULL,
      lease_until = NULL,
      next_attempt_at = now(),
      started_at = NULL,
      finished_at = NULL,
      updated_at = now();

  GET DIAGNOSTICS v_count = ROW_COUNT;

  UPDATE public.maintenance_manual
  SET status = 'reading',
      stop_reason = NULL,
      updated_at = now()
  WHERE id = p_manual_id
    AND status IN ('reading', 'waiting_check', 'checked', 'stopped');

  RETURN v_count;
END;
$$;

-- ---------------------------------------------------------------------------
-- U1 (a). One call marks the book uploaded, queues its pages and stamps the cars it added (BU-ENG-36)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.maintenance_manual_mark_uploaded(
  p_manual_id uuid,
  p_pages integer[] DEFAULT NULL,
  p_added_car_ids uuid[] DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_manual public.maintenance_manual%ROWTYPE;
  v_pages integer[];
  v_bad integer;
  v_count integer := 0;
BEGIN
  SELECT * INTO v_manual FROM public.maintenance_manual WHERE id = p_manual_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'manual % not found', p_manual_id;
  END IF;

  -- Only a book that can be read: never a rejected or navigation book, exactly as queue_pages has it.
  IF v_manual.status NOT IN ('reading', 'waiting_check', 'checked', 'stopped') THEN
    RAISE EXCEPTION 'this book is %, so its pages cannot be queued', v_manual.status;
  END IF;

  -- The pages the upload asked to read. The book's own list is the only truth, exactly as queue_pages has it.
  v_pages := COALESCE(NULLIF(p_pages, ARRAY[]::integer[]), v_manual.pages);
  -- A book marked uploaded with nothing queued is the defect this function exists to remove.
  IF cardinality(v_pages) = 0 THEN
    RAISE EXCEPTION 'a book needs at least one page to read';
  END IF;

  SELECT count(*) INTO v_bad
  FROM unnest(v_pages) AS p
  WHERE NOT (p = ANY (v_manual.pages));

  IF v_bad > 0 THEN
    RAISE EXCEPTION 'page outside %', array_to_string(v_manual.pages, ',')
      USING HINT = 'Only the pages listed on the manual can be read.';
  END IF;

  INSERT INTO public.maintenance_manual_page_job (manual_id, page_no, status, next_attempt_at)
  SELECT p_manual_id, p, 'queued', now()
  FROM unnest(v_pages) AS p
  ON CONFLICT (manual_id, page_no) DO UPDATE
  SET status = 'queued',
      attempts = 0,
      error = NULL,
      rows_found = NULL,
      rows_dropped = NULL,
      lease_until = NULL,
      next_attempt_at = now(),
      started_at = NULL,
      finished_at = NULL,
      updated_at = now();

  GET DIAGNOSTICS v_count = ROW_COUNT;

  -- This UPDATE is the "uploaded": the same call that made the jobs. A browser call lost before it leaves a book
  -- that the worker's sweep can find, never a book that looks busy with nothing queued.
  UPDATE public.maintenance_manual
  SET status = 'reading',
      stop_reason = NULL,
      uploaded_at = now(),
      updated_at = now()
  WHERE id = p_manual_id
    AND status IN ('reading', 'waiting_check', 'checked', 'stopped');

  -- BU-ENG-36: the cars this book added to the catalogue are stamped "added from a manual", once, in this same call.
  -- A book never re-labels a car another book added.
  IF p_added_car_ids IS NOT NULL AND cardinality(p_added_car_ids) > 0 THEN
    UPDATE public.vehicle_catalog
    SET added_from_manual_id = p_manual_id
    WHERE id = ANY (p_added_car_ids)
      AND added_from_manual_id IS NULL;
  END IF;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.maintenance_manual_mark_uploaded(uuid, integer[], uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_mark_uploaded(uuid, integer[], uuid[]) TO service_role;

-- ---------------------------------------------------------------------------
-- U1 (b). A book stuck at "reading" with no page job: found, and stopped with a plain reason
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.maintenance_manual_stuck_uploads(
  p_minutes integer DEFAULT 15,
  p_limit integer DEFAULT 5
)
RETURNS TABLE(manual_id uuid, file_key text, pages integer[], uploaded_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT m.id, m.file_key, m.pages, COALESCE(m.uploaded_at, m.created_at)
  FROM public.maintenance_manual m
  WHERE m.status = 'reading'
    -- Not one page job: the upload's queue call never ran.
    AND NOT EXISTS (
      SELECT 1 FROM public.maintenance_manual_page_job j WHERE j.manual_id = m.id
    )
    -- More than fifteen minutes old, and never a shorter grace window from a caller.
    AND COALESCE(m.uploaded_at, m.created_at)
        < now() - make_interval(mins => GREATEST(COALESCE(p_minutes, 15), 15))
  ORDER BY COALESCE(m.uploaded_at, m.created_at), m.id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 5), 20));
$$;

REVOKE ALL ON FUNCTION public.maintenance_manual_stuck_uploads(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_stuck_uploads(integer, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.maintenance_manual_stop_upload(
  p_manual_id uuid,
  p_reason text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_reason text := COALESCE(NULLIF(btrim(p_reason), ''), 'The upload did not finish. Upload the book again.');
BEGIN
  -- Only a book still waiting for its first page job: this never stops a book that is really being read.
  UPDATE public.maintenance_manual m
  SET status = 'stopped',
      stop_reason = left(v_reason, 500),
      updated_at = now()
  WHERE m.id = p_manual_id
    AND m.status = 'reading'
    AND NOT EXISTS (
      SELECT 1 FROM public.maintenance_manual_page_job j WHERE j.manual_id = m.id
    );

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.maintenance_manual_stop_upload(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_stop_upload(uuid, text) TO service_role;

-- ---------------------------------------------------------------------------
-- U1 (b, wake-up). The minute cron must call the worker for a stuck upload too
-- ---------------------------------------------------------------------------
-- The cron only called the worker when a page was due, a lease had died or a car match was waiting. A book left
-- "reading" with no page job has none of those, so nothing would ever run the sweep above — the Prado 2018 book would
-- still sit there untouched. The live body (pg_get_functiondef, 3 Dec 2026) gains exactly one condition.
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
  -- Nothing to do: no call, no net row. Only a due queued page, a dead lease, a queued car or a stuck upload wakes the
  -- worker.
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

-- ---------------------------------------------------------------------------
-- L2. Approve keeps the maker's other allowed grades, in the note
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.maintenance_manual_spec_approve(
  p_spec_id uuid,
  p_version_ids uuid[] DEFAULT NULL::uuid[],
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS TABLE(written_version_id uuid, target_table text, old_value text, new_value text, changed boolean, refused_reason text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_watts text;
  r public.maintenance_manual_spec_row%ROWTYPE;
  m public.maintenance_manual%ROWTYPE;
  v_ids uuid[];
  v_id uuid;
  v_printed integer;
  v_text text;
  v_old text;
  v_target text;
  v_note text;
  v_before jsonb;
  v_after jsonb;
  v_reason text;
  v_newer text;
  v_key text;
  v_new_value text;
  v_written uuid[] := ARRAY[]::uuid[];
  v_other_id uuid;
  v_other_value text;
  v_also text;
BEGIN
  SELECT * INTO r FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'spec row % not found', p_spec_id;
  END IF;

  SELECT * INTO m FROM public.maintenance_manual mm WHERE mm.id = r.manual_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'manual % not found', r.manual_id;
  END IF;

  IF r.status <> 'draft' THEN
    RAISE EXCEPTION 'this value is already %', r.status
      USING HINT = 'Only a draft can be approved.';
  END IF;

  v_ids := COALESCE(NULLIF(p_version_ids, ARRAY[]::uuid[]), r.version_ids);
  IF v_ids IS NULL OR cardinality(v_ids) = 0 THEN
    RAISE EXCEPTION 'choose at least one version for this value'
      USING HINT = 'A value is written to catalogue versions, never to the whole model.';
  END IF;

  -- Which figure this coolant line is: the engine's, the power control unit's, the intercooler's or the fuel-cell
  -- stack's (BU-ENG-41). Each keeps its own key, so none is ever written over the car's main coolant.
  v_key := public.mm_spec_key_for(r.key, r.applies_to);
  v_new_value := COALESCE(r.value ->> 'value', r.value ->> 'size', r.value ->> 'bulb_ref', '');

  -- L2 (CR-04): the other grades the maker allows. `value` stays one grade; the rest is kept in the note, in the order
  -- the page printed them, without repeating the main grade. NULL when the page printed none.
  IF jsonb_typeof(r.value -> 'also') = 'array' THEN
    SELECT string_agg(btrim(e), ', ' ORDER BY ord)
      INTO v_also
    FROM jsonb_array_elements_text(r.value -> 'also') WITH ORDINALITY AS t(e, ord)
    WHERE btrim(e) <> ''
      AND lower(btrim(e)) <> lower(btrim(v_new_value));
    IF v_also IS NOT NULL THEN
      v_also := 'Also allowed: ' || v_also;
    END IF;
  END IF;

  v_printed := r.evidence_page - COALESCE(m.page_offset, 0);
  v_note := format(
    'Read from %s (%s), printed page %s.',
    m.title,
    COALESCE(m.market, 'market unknown'),
    v_printed
  );

  FOREACH v_id IN ARRAY v_ids LOOP
    -- --- CR-06: a refused car is skipped and reported; it never loses the value for the other cars ------
    v_reason := public.mm_manual_covers_car(m.id, v_id);
    IF v_reason IS NOT NULL THEN
      written_version_id := v_id;
      target_table := NULL;
      old_value := NULL;
      new_value := NULL;
      changed := false;
      refused_reason := v_reason;
      RETURN NEXT;
      CONTINUE;
    END IF;

    v_newer := public.mm_newer_edition_value(r.id, v_id);
    IF v_newer IS NOT NULL THEN
      written_version_id := v_id;
      target_table := NULL;
      old_value := NULL;
      new_value := NULL;
      changed := false;
      refused_reason := format('a newer edition already gives this figure for that car: %s', v_newer);
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- S4 (a): one book, one value per car and key ----------------------------------------------------
    -- A car that already holds a DIFFERENT active value from this same book is refused for THIS car only: writing this
    -- one would silently replace the figure the book itself printed (the 1,843-pair defect), and refusing the whole
    -- value would lose every other car of it. Tyres are exempt: two sizes at one position are two vehicle_tyre rows,
    -- which is the catalogue's own shape.
    IF r.kind <> 'tyre' THEN
      v_other_id := NULL;
      v_other_value := NULL;
      SELECT a.id, COALESCE(a.value ->> 'value', a.value ->> 'size', a.value ->> 'bulb_ref', '')
        INTO v_other_id, v_other_value
      FROM public.maintenance_manual_spec_row a
      WHERE a.manual_id = r.manual_id
        AND a.status = 'active'
        AND a.kind = r.kind
        AND a.id <> r.id
        AND public.mm_spec_key_for(a.key, a.applies_to) = v_key
        AND v_id = ANY (a.version_ids)
        AND private.mm_spec_value_core(COALESCE(a.value ->> 'value', a.value ->> 'size', a.value ->> 'bulb_ref', ''))
            <> private.mm_spec_value_core(v_new_value)
      LIMIT 1;
      IF v_other_id IS NOT NULL THEN
        -- CR-06, S4: a refused car, exactly like a car the book does not cover. The other cars are still written.
        written_version_id := v_id;
        target_table := NULL;
        old_value := NULL;
        new_value := NULL;
        changed := false;
        refused_reason := format(
          'this book already gives this car %s for %s; this value is %s',
          COALESCE(NULLIF(v_other_value, ''), 'an empty value'),
          v_key,
          COALESCE(NULLIF(v_new_value, ''), 'an empty value')
        );
        RETURN NEXT;
        CONTINUE;
      END IF;
    END IF;

    v_old := NULL;
    v_target := NULL;
    v_before := NULL;
    v_after := NULL;
    refused_reason := NULL;

    -- --- a plain catalogue column: oil capacity, coolant capacity, fuel tank -------------------------
    IF r.kind IN ('fluid', 'fuel')
       AND v_key IN ('engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity') THEN
      v_target := 'vehicle_catalog';
      v_text := btrim(COALESCE(r.value ->> 'value', ''));
      IF v_text = '' THEN
        RAISE EXCEPTION 'the value for % is empty', r.key;
      END IF;

      EXECUTE format('SELECT %I::text FROM public.vehicle_catalog WHERE id = $1', r.key)
        INTO v_old USING v_id;
      EXECUTE format('UPDATE public.vehicle_catalog SET %I = $1::numeric WHERE id = $2', r.key)
        USING v_text, v_id;

      v_before := jsonb_build_object('column', r.key, 'value', v_old);
      v_after := jsonb_build_object(
        'column', r.key, 'value', v_text, 'spec_key', r.key,
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := v_text;
      changed := v_old IS DISTINCT FROM v_text;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text, v_before, v_after);

      -- The same value kept as a named spec on this version (an older import) takes the maker's number too.
      UPDATE public.catalog_spec_value s
      SET value = v_text,
          evidence_url = 'r2:private/' || m.file_key,
          verified_by = p_actor,
          verified_at = now(),
          trust = 'confirmed',
          trust_route = 'maker_document',
          -- L2: the other allowed grades stay with it ("Also allowed: 5W-30").
          source_note = concat_ws(' ', v_note, v_also)
      WHERE s.scope = 'variant' AND s.spec_key = r.key AND s.vehicle_catalog_id = v_id;
      v_written := v_written || v_id;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- tyres: one row per position and size -------------------------------------------------------
    IF r.kind = 'tyre' THEN
      v_target := 'vehicle_tyre';
      v_text := btrim(COALESCE(r.value ->> 'size', ''));
      IF v_text = '' OR r.key NOT IN ('front', 'rear', 'spare') THEN
        RAISE EXCEPTION 'a tyre value needs a position (front/rear/spare) and a size';
      END IF;

      SELECT concat_ws(' ', t.size, t.pressure_kpa || ' kPa')
        INTO v_old
      FROM public.vehicle_tyre t
      WHERE t.vehicle_catalog_id = v_id
        AND t.position = r.key
      ORDER BY (t.is_optional = COALESCE((r.value ->> 'is_optional')::boolean, false)) DESC, t.size
      LIMIT 1;

      INSERT INTO public.vehicle_tyre (
        vehicle_catalog_id, position, size, load_speed_index, wheel_size, pressure_kpa, is_optional,
        source_note, evidence_url, manual_id, evidence_page
      ) VALUES (
        v_id,
        r.key,
        v_text,
        NULLIF(btrim(COALESCE(r.value ->> 'load_speed_index', '')), ''),
        NULLIF(btrim(COALESCE(r.value ->> 'wheel_size', '')), ''),
        NULLIF(btrim(COALESCE(r.value ->> 'pressure_kpa', '')), '')::integer,
        COALESCE((r.value ->> 'is_optional')::boolean, false),
        v_note,
        'r2:private/' || m.file_key,
        m.id,
        r.evidence_page
      )
      ON CONFLICT (vehicle_catalog_id, position, size) DO UPDATE
      SET load_speed_index = EXCLUDED.load_speed_index,
          wheel_size = EXCLUDED.wheel_size,
          pressure_kpa = EXCLUDED.pressure_kpa,
          is_optional = EXCLUDED.is_optional,
          source_note = EXCLUDED.source_note,
          evidence_url = EXCLUDED.evidence_url,
          manual_id = EXCLUDED.manual_id,
          evidence_page = EXCLUDED.evidence_page,
          updated_at = now();

      v_after := jsonb_build_object(
        'position', r.key, 'size', v_text,
        'pressure_kpa', r.value ->> 'pressure_kpa',
        'is_optional', COALESCE((r.value ->> 'is_optional')::boolean, false),
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := concat_ws(' ', v_text, COALESCE(r.value ->> 'pressure_kpa', '') || ' kPa');
      changed := true;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
        jsonb_build_object('position', r.key, 'value', v_old), v_after);
      v_written := v_written || v_id;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- bulbs: one row per lamp position -----------------------------------------------------------
    IF r.kind = 'bulb' THEN
      v_target := 'vehicle_bulb';
      v_text := btrim(COALESCE(r.value ->> 'bulb_ref', ''));
      -- 74-32: the word Unknown is not a bulb; a lamp table that prints only watts is stored as its watts (BU-ENG-57).
      IF v_text ~* '^[[:space:]]*unknown[[:space:]]*$' THEN
        v_text := '';
      END IF;
      v_watts := btrim(regexp_replace(COALESCE(r.value ->> 'wattage_w', r.value ->> 'watts', ''), '[[:space:]]*W$', '', 'i'));
      IF v_text = '' AND v_watts = '' AND NOT COALESCE((r.value ->> 'is_led')::boolean, false) THEN
        RAISE EXCEPTION 'a bulb value needs the bulb or the wattage the page prints';
      END IF;

      SELECT NULLIF(concat_ws(' ', NULLIF(b.bulb_ref, ''), b.wattage_w || ' W'), '') INTO v_old
      FROM public.vehicle_bulb b
      WHERE b.vehicle_catalog_id = v_id AND b.position = r.key;

      INSERT INTO public.vehicle_bulb (
        vehicle_catalog_id, position, bulb_ref, wattage_w, is_led, grade_note, source_note,
        evidence_url, manual_id, evidence_page
      ) VALUES (
        v_id,
        r.key,
        v_text,
        NULLIF(v_watts, ''),
        COALESCE((r.value ->> 'is_led')::boolean, false),
        NULLIF(btrim(COALESCE(r.value ->> 'grade_note', '')), ''),
        v_note,
        'r2:private/' || m.file_key,
        m.id,
        r.evidence_page
      )
      ON CONFLICT (vehicle_catalog_id, position) DO UPDATE
      SET bulb_ref = EXCLUDED.bulb_ref,
          wattage_w = EXCLUDED.wattage_w,
          is_led = EXCLUDED.is_led,
          grade_note = EXCLUDED.grade_note,
          source_note = EXCLUDED.source_note,
          evidence_url = EXCLUDED.evidence_url,
          manual_id = EXCLUDED.manual_id,
          evidence_page = EXCLUDED.evidence_page,
          updated_at = now();

      v_after := jsonb_build_object(
        'position', r.key, 'bulb_ref', v_text,
        'wattage_w', NULLIF(v_watts, ''),
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := NULLIF(concat_ws(' ', NULLIF(v_text, ''), NULLIF(v_watts, '') || ' W'), '');
      changed := v_old IS DISTINCT FROM new_value;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
        jsonb_build_object('position', r.key, 'value', v_old), v_after);
      v_written := v_written || v_id;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- everything else is a named spec value on the version ---------------------------------------
    v_target := 'catalog_spec_value';
    v_text := btrim(COALESCE(r.value ->> 'value', ''));
    IF v_text = '' THEN
      RAISE EXCEPTION 'the value for % is empty', v_key;
    END IF;

    SELECT s.value INTO v_old
    FROM public.catalog_spec_value s
    WHERE s.scope = 'variant' AND s.spec_key = v_key AND s.vehicle_catalog_id = v_id;

    INSERT INTO public.catalog_spec_value (
      spec_key, scope, vehicle_catalog_id, value, evidence_url, verified_by, verified_at,
      trust, trust_route, source_note
    ) VALUES (
      v_key, 'variant', v_id, v_text, 'r2:private/' || m.file_key, p_actor, now(),
      'confirmed', 'maker_document',
      -- L2: the page's own note, then the maker's other allowed grades.
      v_note || COALESCE(' ' || NULLIF(btrim(COALESCE(r.value ->> 'note', '')), ''), '') || COALESCE(' ' || v_also, '')
    )
    ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant' DO UPDATE
    SET value = EXCLUDED.value,
        evidence_url = EXCLUDED.evidence_url,
        verified_by = EXCLUDED.verified_by,
        verified_at = EXCLUDED.verified_at,
        trust = EXCLUDED.trust,
        trust_route = EXCLUDED.trust_route,
        source_note = EXCLUDED.source_note;

    v_after := jsonb_build_object(
      'spec_key', v_key, 'value', v_text,
      'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
      'printed_page', v_printed, 'spec_row_id', r.id
    );
    written_version_id := v_id;
    target_table := v_target;
    old_value := v_old;
    new_value := v_text;
    changed := v_old IS DISTINCT FROM v_text;
    PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
      jsonb_build_object('spec_key', v_key, 'value', v_old), v_after);
    v_written := v_written || v_id;
    RETURN NEXT;
  END LOOP;

  -- The row goes live for the cars actually written. Every car refused (or a value that wrote nothing) leaves it a
  -- draft, so it stays on the check screen with its reasons instead of disappearing as an approved value.
  IF cardinality(v_written) > 0 THEN
    UPDATE public.maintenance_manual_spec_row
    SET status = 'active',
        confidence = 'confirmed',
        version_ids = v_written,
        verified_by = p_actor,
        verified_at = now(),
        updated_at = now()
    WHERE id = p_spec_id;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_spec_approve(uuid, uuid[], uuid) TO service_role;

-- The page job gained a column and finish_page a parameter; two functions are new. Let PostgREST pick them up.
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- Verify (read-only). Each line answers one question; none of them writes.
-- ============================================================================

-- 1. The functions are the new ones: finish_page takes six arguments, and the three U1 functions exist.
select p.proname, pg_get_function_identity_arguments(p.oid) as args
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'maintenance_manual_finish_page',
    'maintenance_manual_mark_uploaded',
    'maintenance_manual_stuck_uploads',
    'maintenance_manual_stop_upload'
  )
order by p.proname;

-- 2. rows_dropped exists, is nullable and has NO default: an old page can only be NULL, never 0.
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'maintenance_manual_page_job'
  and column_name = 'rows_dropped';

-- 3. Old pages are "not counted": no done page carries a count or a 0 today.
select
  count(*) filter (where status = 'done') as done_pages,
  count(*) filter (where status = 'done' and rows_dropped is not null) as done_with_a_count,
  count(*) filter (where rows_dropped = 0) as pages_claiming_zero
from public.maintenance_manual_page_job;

-- 4. Books stuck at "reading" with no page job: today only the Prado 2018.
select m.id, m.title, cardinality(m.pages) as pages_listed, m.uploaded_at
from public.maintenance_manual m
where m.status = 'reading'
  and not exists (select 1 from public.maintenance_manual_page_job j where j.manual_id = m.id);

-- 5. Draft rows that will now keep their allowed grades.
select count(*) as draft_rows_with_also
from public.maintenance_manual_spec_row
where status = 'draft' and value ? 'also';

-- 6. Grants: the new and changed functions are service_role only.
select p.proname, r.rolname as granted_to
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
cross join lateral aclexplode(p.proacl) a
join pg_roles r on r.oid = a.grantee
where n.nspname = 'public'
  and p.proname in ('maintenance_manual_finish_page', 'maintenance_manual_mark_uploaded',
                    'maintenance_manual_stuck_uploads', 'maintenance_manual_stop_upload',
                    'maintenance_manual_spec_approve')
order by p.proname, r.rolname;

-- 7. The minute cron wakes the worker for a stuck upload too (otherwise nothing is queued and it never runs).
select position('maintenance_manual_page_job j2' in prosrc) > 0 as cron_wakes_for_a_stuck_upload,
       position('maintenance_manual_car_match q' in prosrc) > 0 as cron_wakes_for_a_car_match
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'private' and p.proname = 'invoke_maintenance_manual_worker';
-- The logbook line (the owner's paste is never recorded by the editor; this is what makes CI's version list match):
INSERT INTO supabase_migrations.schema_migrations (version, name)
VALUES ('20261203060759', 'mm_step2_dropped_also_upload')
ON CONFLICT (version) DO NOTHING;

commit;