-- Paste into the Supabase SQL editor, all at once, with nothing highlighted. Part 1 = migration 20261128205204_mm_reread_keeps_approved_specs; part 2 = one-off merge of repeated values; last line = logbook.

-- "Read again" no longer repeats approved specs (owner, 28 Nov 2026).
--
-- A re-read removed only the page's waiting values (right) and then added everything it read again, including
-- values identical to ones already approved, so every approved value came back as a second copy (30 on the 2021
-- Roomy book). Schedule rules were fixed the same way earlier today (20261128180348).
--
-- Now, per value read:
--   the same as one already approved for this book (kind, key, remark, value) → skipped, the approved one stays;
--   read twice on one page                                                    → kept once;
--   different from what was approved for the same item                        → a waiting value with a note.

CREATE OR REPLACE FUNCTION public.maintenance_manual_replace_page_specs(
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
      x.draft_note
    FROM jsonb_to_recordset(COALESCE(p_rows, '[]'::jsonb)) AS x(
      kind text,
      key text,
      value jsonb,
      applies_to text,
      version_ids uuid[],
      confidence text,
      draft_note text
    )
    WHERE lower(btrim(x.kind)) IN ('fluid', 'tyre', 'battery', 'bulb', 'fuel')
      AND btrim(coalesce(x.key, '')) <> ''
  ), once AS (
    -- The same value read twice on one page is one value.
    SELECT DISTINCT ON (kind, key, COALESCE(applies_to, ''), value) *
    FROM input
    ORDER BY kind, key, COALESCE(applies_to, ''), value
  ), matched AS (
    SELECT
      o.*,
      EXISTS (
        SELECT 1 FROM public.maintenance_manual_spec_row a
        WHERE a.manual_id = p_manual_id AND a.status = 'active'
          AND a.kind = o.kind AND a.key = o.key
          AND COALESCE(a.applies_to, '') = COALESCE(o.applies_to, '')
          AND a.value = o.value
      ) AS same_as_approved,
      (
        SELECT string_agg(DISTINCT btrim(concat_ws(' ',
                 COALESCE(a.value ->> 'value', a.value ->> 'size', a.value ->> 'bulb_ref'),
                 a.value ->> 'unit')), ' / ')
        FROM public.maintenance_manual_spec_row a
        WHERE a.manual_id = p_manual_id AND a.status = 'active'
          AND a.kind = o.kind AND a.key = o.key
          AND COALESCE(a.applies_to, '') = COALESCE(o.applies_to, '')
      ) AS approved_text
    FROM once o
  ), inserted AS (
    INSERT INTO public.maintenance_manual_spec_row (
      manual_id, evidence_page, kind, key, value, applies_to, version_ids, status, confidence, draft_note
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
      )), '')
    FROM matched m
    -- Already approved with the same value: nothing new, the approved value stays in use.
    WHERE NOT m.same_as_approved
    RETURNING 1
  )
  SELECT count(*) INTO v_inserted FROM inserted;

  RETURN v_inserted;
END;
$$;

-- One-off: merge the repeated spec values made by earlier "Read again"s. In each group of identical values (same
-- book, kind, item, remark and value), the oldest approved one is kept with the cars of all of them; the copies are
-- removed. A waiting copy of an approved value is removed too. No catalogue value changes (the copies are identical).
WITH grp AS (
  SELECT s.id, s.status, s.created_at, s.version_ids,
         first_value(s.id) OVER w AS keep_id,
         count(*) OVER (PARTITION BY s.manual_id, s.kind, s.key, COALESCE(s.applies_to, ''), s.value) AS n
  FROM public.maintenance_manual_spec_row s
  WHERE s.status IN ('active', 'draft')
  WINDOW w AS (
    PARTITION BY s.manual_id, s.kind, s.key, COALESCE(s.applies_to, ''), s.value
    ORDER BY (s.status = 'active') DESC, s.created_at, s.id
  )
), cars AS (
  SELECT g.keep_id, ARRAY(SELECT DISTINCT v FROM grp g2, unnest(g2.version_ids) v WHERE g2.keep_id = g.keep_id AND g2.status = 'active') AS ids
  FROM grp g
  WHERE g.n > 1 AND g.id = g.keep_id
), keep AS (
  UPDATE public.maintenance_manual_spec_row s
  SET version_ids = c.ids, updated_at = now()
  FROM cars c
  WHERE s.id = c.keep_id AND s.status = 'active' AND cardinality(c.ids) > 0
  RETURNING s.id
)
DELETE FROM public.maintenance_manual_spec_row s
USING grp g
WHERE s.id = g.id AND g.n > 1 AND g.id <> g.keep_id;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261128205204', 'mm_reread_keeps_approved_specs') ON CONFLICT (version) DO NOTHING;
