-- PASTE INTO THE SUPABASE SQL EDITOR (project csfllzzastacofsvcdsc), all at once. 29 Nov 2026.
-- The book's engine is read from the book: when reading finishes, the engine codes its own values print become
-- the book's engines (never guessed; an answer already given is never changed). Rolled-back live test: C-HR
-- 2017/2019 turbo books -> 8NR-FTS, Roomy owner's manuals -> 1KR-FE + 1KR-VET, books printing none -> still asked.
-- No deploy needed with this one.

-- Manuals: the book's engine is read from the book (owner, 29 Nov 2026: "this is not something I would know").
--
-- When a book finishes reading and its engine was not given at upload, Roam looks at the engine codes the book's
-- own values print ("8NR-FTS", "1KR-FE / 1KR-VET") and keeps the ones the catalogue's cars of that model have.
-- Those become the book's engines, with the note "Read from the book". Nothing is guessed: a book whose values print
-- no engine code keeps it unanswered, and the check screen asks. An answer already given is never changed.

CREATE OR REPLACE FUNCTION public.mm_engine_from_book(p_manual_id uuid)
RETURNS text[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  m public.maintenance_manual%ROWTYPE;
  v_codes text[];
BEGIN
  SELECT * INTO m FROM public.maintenance_manual WHERE id = p_manual_id;
  IF NOT FOUND OR m.engine_codes IS NOT NULL OR m.make IS NULL THEN
    RETURN m.engine_codes;
  END IF;

  -- The catalogue's spelling of every engine code the book's values print, for this make and model only.
  SELECT array_agg(DISTINCT vc.engine_code ORDER BY vc.engine_code) INTO v_codes
  FROM public.vehicle_catalog vc
  WHERE lower(btrim(vc.make)) = lower(btrim(m.make)) AND lower(btrim(vc.model)) = lower(btrim(m.model))
    AND NULLIF(btrim(vc.engine_code), '') IS NOT NULL
    AND regexp_replace(lower(vc.engine_code), '[^a-z0-9]', '', 'g') IN (
      SELECT DISTINCT regexp_replace(lower(x[1]), '[^a-z0-9]', '', 'g')
      FROM public.maintenance_manual_spec_row s,
           regexp_matches(COALESCE(s.applies_to, '') || ' ' || COALESCE(s.value::text, ''), '\m([0-9][A-Za-z]{1,3}-?[A-Za-z]{2,4})\M', 'g') AS x
      WHERE s.manual_id = p_manual_id AND s.status <> 'rejected'
      UNION
      SELECT DISTINCT regexp_replace(lower(x[1]), '[^a-z0-9]', '', 'g')
      FROM public.maintenance_task_templates t,
           regexp_matches(COALESCE(t.applies_to, '') || ' ' || COALESCE(t.task_name, ''), '\m([0-9][A-Za-z]{1,3}-?[A-Za-z]{2,4})\M', 'g') AS x
      WHERE t.manual_id = p_manual_id AND t.archived_at IS NULL
    );

  IF v_codes IS NULL OR cardinality(v_codes) = 0 THEN
    RETURN NULL;
  END IF;

  UPDATE public.maintenance_manual
  SET engine_codes = v_codes,
      engine_note = 'Read from the book: its values print ' || array_to_string(v_codes, ', '),
      updated_at = now()
  WHERE id = p_manual_id AND engine_codes IS NULL;

  INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  VALUES (NULL, 'manual_engine_set', 'maintenance_manual', p_manual_id::text,
          jsonb_build_object('engine_codes', NULL),
          jsonb_build_object('engine_codes', v_codes, 'by', 'read from the book'));
  RETURN v_codes;
END;
$function$;

REVOKE ALL ON FUNCTION public.mm_engine_from_book(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_engine_from_book(uuid) TO service_role;

-- Called when the last page of a book is read (body otherwise unchanged).
CREATE OR REPLACE FUNCTION public.maintenance_manual_refresh_progress(p_manual_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_finished integer := 0;
  v_pending integer := 0;
  v_pages integer[];
  v_status text;
  v_left integer := 0;
  v_approved integer := 0;
BEGIN
  SELECT
    count(*) FILTER (WHERE j.status IN ('done', 'failed', 'skipped')),
    count(*) FILTER (WHERE j.status IN ('queued', 'reading')),
    m.pages,
    m.status
  INTO v_finished, v_pending, v_pages, v_status
  FROM public.maintenance_manual m
  LEFT JOIN public.maintenance_manual_page_job j ON j.manual_id = m.id
  WHERE m.id = p_manual_id
  GROUP BY m.pages, m.status;

  IF v_pages IS NULL THEN
    RETURN;
  END IF;

  -- The whole book is read: its engine comes from its own values when it was not given at upload.
  IF v_pending = 0 THEN
    PERFORM public.mm_engine_from_book(p_manual_id);
  END IF;

  -- What is left for the owner, and what is already in use, from this document.
  SELECT
    (SELECT count(*) FROM public.maintenance_task_templates t
      WHERE t.manual_id = p_manual_id AND t.archived_at IS NULL AND t.status IN ('draft', 'needs_checking'))
    + (SELECT count(*) FROM public.maintenance_manual_spec_row s
      WHERE s.manual_id = p_manual_id AND s.status = 'draft'),
    (SELECT count(*) FROM public.maintenance_task_templates t
      WHERE t.manual_id = p_manual_id AND t.archived_at IS NULL AND t.status = 'active')
    + (SELECT count(*) FROM public.maintenance_manual_spec_row s
      WHERE s.manual_id = p_manual_id AND s.status = 'active')
  INTO v_left, v_approved;

  UPDATE public.maintenance_manual
  SET progress_page = v_pages[LEAST(cardinality(v_pages), GREATEST(1, v_finished))],
      status = CASE
        WHEN v_pending = 0 AND status = 'reading' AND v_left = 0 AND v_approved > 0 THEN 'checked'
        WHEN v_pending = 0 AND status = 'reading' THEN 'waiting_check'
        ELSE status
      END,
      updated_at = now()
  WHERE id = p_manual_id;
END;
$function$;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261129020439', 'mm_engine_read_from_book') ON CONFLICT (version) DO NOTHING;
