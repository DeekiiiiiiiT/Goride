-- A page that fails and is tried again now keeps the reason (owner, 28 Nov 2026). Before, the retry saved nothing,
-- so the Roomy June 2021 list showed "Reading" for three tries with no reason, then only "The page could not be read".
--
-- 1. maintenance_manual_page_requeue(p_id, p_next_attempt_at, p_error): the retry with its reason. The two-argument
--    version stays as it is (the worker also uses it to give back a page it never sent, which has no reason).
-- 2. maintenance_manual_finish_page: a page that is read fine clears the reason an earlier try left.

CREATE OR REPLACE FUNCTION public.maintenance_manual_page_requeue(
  p_id uuid,
  p_next_attempt_at timestamptz,
  p_error text
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.maintenance_manual_page_job
  SET status = 'queued',
      lease_until = NULL,
      next_attempt_at = COALESCE(p_next_attempt_at, now()),
      error = COALESCE(NULLIF(btrim(p_error), ''), error),
      updated_at = now()
  WHERE id = p_id;
$$;

REVOKE ALL ON FUNCTION public.maintenance_manual_page_requeue(uuid, timestamptz, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.maintenance_manual_page_requeue(uuid, timestamptz, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_manual_page_requeue(uuid, timestamptz, text) TO service_role;

CREATE OR REPLACE FUNCTION public.maintenance_manual_finish_page(
  p_job_id uuid,
  p_status text,
  p_rows_found integer DEFAULT NULL::integer,
  p_error text DEFAULT NULL::text,
  p_reader text DEFAULT NULL::text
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

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261128180753', 'mm_page_retry_keeps_reason') ON CONFLICT (version) DO NOTHING;
