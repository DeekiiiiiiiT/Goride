-- "Read again" on a document whose rules were already approved (owner, 28 Nov 2026: the Roomy June 2021 maintenance
-- list). Every new reading of page 5 gave the same task codes as the approved rules, and the insert broke the
-- one-rule-per-code index (mtt_platform_task_code_unique), so the page was retried and would end as failed while
-- the screen showed "Reading".
--
-- 1. maintenance_manual_replace_page_drafts: a row the page already has as an approved (or needs-checking) rule
--    with the SAME numbers is skipped; nothing changed and the approved rule stays in use. A row with DIFFERENT
--    numbers becomes a draft under its own code, with a note saying what the approved rule says, for the owner to
--    compare. Approved rules are still never touched.
-- 2. maintenance_manual_refresh_progress: when reading ends and nothing is left to check (no draft or
--    needs-checking rule, no draft spec) but the document has approved values, it goes back to "checked" instead
--    of waiting for the owner with nothing to do. A first reading that found nothing still waits (honest "0 found").

CREATE OR REPLACE FUNCTION public.maintenance_manual_replace_page_drafts(
  p_manual_id uuid,
  p_page_no integer,
  p_rows jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_manual public.maintenance_manual%ROWTYPE;
  v_inserted integer := 0;
  v_stamp text := to_char(clock_timestamp(), 'YYYYMMDDHH24MISS');
BEGIN
  SELECT * INTO v_manual FROM public.maintenance_manual WHERE id = p_manual_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'manual % not found', p_manual_id;
  END IF;

  IF NOT (p_page_no = ANY (v_manual.pages)) THEN
    RAISE EXCEPTION 'page % outside %', p_page_no, array_to_string(v_manual.pages, ',');
  END IF;

  -- Only this page's drafts. An approved (active) rule is never touched, and neither is
  -- another page's draft.
  DELETE FROM public.maintenance_task_templates t
  WHERE t.manual_id = p_manual_id
    AND t.evidence_page = p_page_no
    AND t.status = 'draft';

  WITH input AS (
    SELECT *
    FROM jsonb_to_recordset(COALESCE(p_rows, '[]'::jsonb)) AS x(
      component_id uuid,
      task_name text,
      task_code text,
      interval_km integer,
      interval_months integer,
      severe_interval_km integer,
      severe_interval_months integer,
      severe_same_as_normal boolean,
      first_interval_km integer,
      first_interval_months integer,
      confidence text,
      draft_note text
    )
  ), matched AS (
    -- The rule this row already is (same family, same code, not retired), if any.
    SELECT
      i.*,
      e.id AS existing_id,
      (
        e.id IS NOT NULL
        AND e.interval_km IS NOT DISTINCT FROM i.interval_km
        AND e.interval_months IS NOT DISTINCT FROM i.interval_months
        AND e.severe_interval_km IS NOT DISTINCT FROM i.severe_interval_km
        AND e.severe_interval_months IS NOT DISTINCT FROM i.severe_interval_months
        AND COALESCE(e.severe_same_as_normal, false) = COALESCE(i.severe_same_as_normal, false)
        AND e.first_interval_km IS NOT DISTINCT FROM i.first_interval_km
        AND e.first_interval_months IS NOT DISTINCT FROM i.first_interval_months
      ) AS same_numbers,
      CASE
        WHEN e.id IS NULL THEN NULL
        ELSE concat_ws(
          ' or ',
          CASE WHEN e.interval_km IS NOT NULL THEN e.interval_km::text || ' km' END,
          CASE WHEN e.interval_months IS NOT NULL THEN e.interval_months::text || ' months' END
        )
      END AS existing_every
    FROM input i
    LEFT JOIN public.maintenance_task_templates e
      ON e.template_scope = 'platform'
     AND e.platform_id = v_manual.platform_id
     AND e.task_code = NULLIF(btrim(i.task_code), '')
     AND e.archived_at IS NULL
     AND e.status <> 'draft'
  ), inserted AS (
    INSERT INTO public.maintenance_task_templates (
      task_name,
      task_code,
      template_scope,
      platform_id,
      component_id,
      interval_km,
      interval_months,
      severe_interval_km,
      severe_interval_months,
      severe_same_as_normal,
      first_interval_km,
      first_interval_months,
      status,
      source_type,
      confidence,
      manual_id,
      evidence_page,
      -- A car-maker part rule must name where it came from (step 1's evidence check). The readable
      -- address is the manual row plus the page; this column names the stored file itself.
      evidence_url,
      applicable_vehicle_classes,
      -- DOC-05: a rule made from a dated document carries that document's years.
      year_from,
      year_to,
      draft_note
    )
    SELECT
      left(COALESCE(NULLIF(btrim(m.task_name), ''), 'Manual row'), 120),
      -- A row that differs from its approved rule gets its own code, so both can stand until the owner decides.
      CASE
        WHEN m.existing_id IS NULL THEN NULLIF(btrim(m.task_code), '')
        ELSE btrim(m.task_code) || '-r' || v_stamp
      END,
      'platform',
      v_manual.platform_id,
      m.component_id,
      m.interval_km,
      m.interval_months,
      m.severe_interval_km,
      m.severe_interval_months,
      COALESCE(m.severe_same_as_normal, false),
      m.first_interval_km,
      m.first_interval_months,
      'draft',
      'maker_manual',
      CASE WHEN m.confidence IN ('likely', 'uncertain', 'confirmed') THEN m.confidence ELSE 'uncertain' END,
      p_manual_id,
      p_page_no,
      'r2:private/' || v_manual.file_key,
      ARRAY['car']::text[],
      v_manual.year_from,
      v_manual.year_to,
      NULLIF(btrim(concat_ws(
        ' ',
        NULLIF(btrim(m.draft_note), ''),
        CASE
          WHEN m.existing_id IS NOT NULL
            THEN 'Read again: this differs from the rule you approved before'
              || CASE WHEN m.existing_every <> '' THEN ' (every ' || m.existing_every || ')' ELSE '' END
              || '. Approve it to use the new figure.'
        END
      )), '')
    FROM matched m
    -- Already approved with the same numbers: nothing new, the approved rule stays in use.
    WHERE NOT m.same_numbers
    RETURNING 1
  )
  SELECT count(*) INTO v_inserted FROM inserted;

  RETURN v_inserted;
END;
$$;

CREATE OR REPLACE FUNCTION public.maintenance_manual_refresh_progress(p_manual_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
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
$$;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261128180348', 'mm_reread_keeps_approved_rules') ON CONFLICT (version) DO NOTHING;
